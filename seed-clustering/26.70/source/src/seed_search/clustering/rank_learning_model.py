"""Development-only Poisson trend and k=3 promotion challenger for Bedrock 26.70.

Implements the frozen Phase 7A learning specification using standard library + NumPy only:
- Leakage-guarded training restricted to fresh Phase 7A ranked development prefixes (including zeros).
- Keeps 8,192-deep pilot extremes as a separate development diagnostic, never mixed into the fit.
- Exposure-offset Poisson MLE: log(mu_i) = a + b * x_i with nonnegative slope b >= 0 on a
  consistent centered key scale x_i = (detailed_key_i - key_center) / key_scale.
- Support clamping to [support_min_key, support_max_key] with explicit lower/upper clamp fractions.
- Trains on verified >=500 density; evaluates predicted vs observed >=550 calibration separately.
- Conditional fits are unweighted; inclusion probabilities are used only for supported population
  rate estimates.
- Prespecified k=3 Gamma-Poisson challenger scoring:
    ((h + 3) / (n + 3 / mu)) / unit_cpu_per_upper
  with deterministic tie-breaking (structural rank, then ascending unsigned low32) and automatic
  fallback to structural rank when the development fit is sparse or unstable.
"""
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
import math
from typing import Mapping, Sequence

import numpy as np

from . import campaign as C

PROMOTION_K = 3
KEY_SCALE = 1_000_000.0
INT32_MIN = -(1 << 31)
DEFAULT_MIN_EVENTS = 10
DEFAULT_MAX_SLOPE_SE = 5.0
_M32 = 0xFFFFFFFF


def _is_strict_int(value: object) -> bool:
    return isinstance(value, (int, np.integer)) and not isinstance(value, bool)


def _positive_finite(value: object, name: str) -> float:
    if not isinstance(value, (int, float, np.integer, np.floating)) or isinstance(value, bool):
        raise ValueError(f'{name} must be a positive finite number')
    out = float(value)
    if not math.isfinite(out) or out <= 0.0:
        raise ValueError(f'{name} must be > 0 and finite, got {value!r}')
    return out


def _validate_dev_rows(
    rows: Sequence[Mapping[str, object]],
    *,
    forbidden_low32: set[int] | None = None,
) -> list[dict[str, object]]:
    """Validate fresh 7A ranked prefix rows and reject leakage, controls, or missing fields."""
    if not isinstance(rows, Sequence) or len(rows) == 0:
        raise ValueError('Training rows must be a non-empty sequence')
    forbidden = {int(x) & _M32 for x in (forbidden_low32 or ())}
    seen_families: set[int] = set()
    cleaned: list[dict[str, object]] = []

    for idx, row in enumerate(rows):
        if not isinstance(row, Mapping):
            raise ValueError(f'Row {idx} must be a mapping')
        stage = row.get('stage', '7A')
        if stage != '7A':
            raise ValueError(f'Leakage guard: row {idx} has stage={stage!r}, expected "7A"')
        if bool(row.get('is_control', False)):
            raise ValueError(f'Leakage guard: row {idx} is a uniform control, excluded from ranked fit')
        if bool(row.get('is_holdout', False)):
            raise ValueError(f'Leakage guard: row {idx} is marked holdout')
        if bool(row.get('is_pilot_extreme', False)):
            raise ValueError(f'Leakage guard: row {idx} is a pilot extreme, keep separate from 7A fit')

        low32_raw = row.get('low32')
        if not _is_strict_int(low32_raw):
            raise ValueError(f'Row {idx} missing integer low32')
        low32 = int(low32_raw) & _M32
        if low32 in forbidden:
            raise ValueError(f'Leakage guard: low32={low32} overlaps forbidden/holdout set')
        if low32 in seen_families:
            raise ValueError(f'Duplicate training family low32={low32}')
        seen_families.add(low32)

        key_raw = row.get('detailed_key')
        if not _is_strict_int(key_raw):
            raise ValueError(f'Row {idx} missing integer detailed_key')
        detailed_key = int(key_raw)
        if detailed_key <= INT32_MIN:
            raise ValueError(f'Row {idx} has infeasible/missing detailed_key={detailed_key}')

        n_raw = row.get('n_uppers')
        if not _is_strict_int(n_raw) or int(n_raw) <= 0:
            raise ValueError(f'Row {idx} n_uppers must be a positive integer')
        n_uppers = int(n_raw)

        h500_raw = row.get('hits_500')
        if not _is_strict_int(h500_raw) or int(h500_raw) < 0:
            raise ValueError(f'Row {idx} hits_500 must be a non-negative integer')
        hits_500 = int(h500_raw)

        h550_raw = row.get('hits_550', 0)
        if not _is_strict_int(h550_raw) or int(h550_raw) < 0:
            raise ValueError(f'Row {idx} hits_550 must be a non-negative integer')
        hits_550 = int(h550_raw)

        cpu_hours = None
        if 'cpu_hours' in row and row['cpu_hours'] is not None:
            cpu_hours = _positive_finite(row['cpu_hours'], f'row {idx} cpu_hours')

        rank_raw = row.get('structural_rank')
        if rank_raw is not None and (not _is_strict_int(rank_raw) or int(rank_raw) <= 0):
            raise ValueError(f'Row {idx} structural_rank must be a positive integer')

        cleaned.append(
            {
                'low32': low32,
                'detailed_key': detailed_key,
                'n_uppers': n_uppers,
                'hits_500': hits_500,
                'hits_550': hits_550,
                'cpu_hours': cpu_hours,
                'structural_rank': int(rank_raw) if rank_raw is not None else None,
            }
        )
    return cleaned


@dataclass(frozen=True)
class FrozenPoissonChallenger:
    """Immutable fitted Phase 7A challenger model, safe to carry into Phase 7B."""

    a: float | None
    b: float | None
    key_center: float
    key_scale: float
    support_min_key: int
    support_max_key: int
    unit_cpu_per_upper: float
    k_prior: int
    n_families: int
    total_uppers: int
    total_hits_500: int
    total_hits_550: int
    observed_550_to_500_ratio: float | None
    slope_se: float | None
    clamped_to_zero_slope: bool
    stable: bool
    fallback_to_structural_rank: bool
    stability_reasons: tuple[str, ...]
    train_clamp_fractions: dict[str, float]
    model_digest: str

    def predict_clamped(self, detailed_key: int) -> tuple[float, str | None]:
        """Return (mu_500, clamp_side) where clamp_side is 'low', 'high', or None."""
        if not self.stable or self.a is None or self.b is None:
            raise RuntimeError('Cannot predict rate from an unstable challenger fit')
        k = int(detailed_key)
        clamp = None
        if k < self.support_min_key:
            k = self.support_min_key
            clamp = 'low'
        elif k > self.support_max_key:
            k = self.support_max_key
            clamp = 'high'
        x = (float(k) - self.key_center) / self.key_scale
        eta = self.a + self.b * x
        return math.exp(eta), clamp

    def clamp_report(self, keys: Sequence[int]) -> dict[str, float]:
        """Report counts and fractions clamped at either end for a collection of keys."""
        n = len(keys)
        if n == 0:
            return {'count': 0, 'low_fraction': 0.0, 'high_fraction': 0.0, 'total_clamped_fraction': 0.0}
        low = sum(1 for k in keys if int(k) < self.support_min_key)
        high = sum(1 for k in keys if int(k) > self.support_max_key)
        return {
            'count': n,
            'low_count': low,
            'high_count': high,
            'low_fraction': low / n,
            'high_fraction': high / n,
            'total_clamped_fraction': (low + high) / n,
        }

    def score_family(
        self,
        *,
        low32: int,
        detailed_key: int,
        hits_500: int,
        n_uppers: int,
        structural_rank: int | None = None,
        unit_cpu_per_upper: float | None = None,
    ) -> dict[str, object]:
        """Compute k=3 challenger score ((h + k) / (n + k/mu)) / unit_cost for one visited family.

        If the model is unstable, leaves structural rank in place. Never promotes on a record score alone.
        """
        uid = int(low32) & _M32
        if not _is_strict_int(hits_500) or int(hits_500) < 0:
            raise ValueError('hits_500 must be a non-negative integer')
        if not _is_strict_int(n_uppers) or int(n_uppers) < 0:
            raise ValueError('n_uppers must be a non-negative integer')
        unit_cost = (
            self.unit_cpu_per_upper
            if unit_cpu_per_upper is None
            else _positive_finite(unit_cpu_per_upper, 'unit_cpu_per_upper')
        )
        tie_rank = int(structural_rank) if structural_rank is not None else -int(detailed_key)

        if not self.stable or self.fallback_to_structural_rank:
            return {
                'low32': uid,
                'used_challenger': False,
                'mu_500': None,
                'posterior_rate_500': None,
                'score': None,
                'clamp_side': None,
                'sort_key': (0, tie_rank, uid),
            }

        mu, clamp_side = self.predict_clamped(int(detailed_key))
        h = float(int(hits_500))
        n = float(int(n_uppers))
        k = float(self.k_prior)
        posterior_rate = (h + k) / (n + k / mu)
        score = posterior_rate / unit_cost
        return {
            'low32': uid,
            'used_challenger': True,
            'mu_500': mu,
            'posterior_rate_500': posterior_rate,
            'score': score,
            'clamp_side': clamp_side,
            'sort_key': (-score, tie_rank, uid),
        }

    def rank_candidates(
        self,
        candidates: Sequence[Mapping[str, object]],
        *,
        unit_cpu_per_upper: float | None = None,
    ) -> list[dict[str, object]]:
        """Rank visited families by the k=3 challenger (or structural rank on instability)."""
        scored = [
            self.score_family(
                low32=int(c['low32']),
                detailed_key=int(c['detailed_key']),
                hits_500=int(c['hits_500']),
                n_uppers=int(c['n_uppers']),
                structural_rank=c.get('structural_rank'),
                unit_cpu_per_upper=(
                    c.get('unit_cpu_per_upper')
                    if c.get('unit_cpu_per_upper') is not None
                    else unit_cpu_per_upper
                ),
            )
            for c in candidates
        ]
        scored.sort(key=lambda item: item['sort_key'])
        return scored

    def to_dict(self) -> dict[str, object]:
        return {
            'a': self.a,
            'b': self.b,
            'key_center': self.key_center,
            'key_scale': self.key_scale,
            'support_min_key': self.support_min_key,
            'support_max_key': self.support_max_key,
            'unit_cpu_per_upper': self.unit_cpu_per_upper,
            'k_prior': self.k_prior,
            'n_families': self.n_families,
            'total_uppers': self.total_uppers,
            'total_hits_500': self.total_hits_500,
            'total_hits_550': self.total_hits_550,
            'observed_550_to_500_ratio': self.observed_550_to_500_ratio,
            'slope_se': self.slope_se,
            'clamped_to_zero_slope': self.clamped_to_zero_slope,
            'stable': self.stable,
            'fallback_to_structural_rank': self.fallback_to_structural_rank,
            'stability_reasons': list(self.stability_reasons),
            'train_clamp_fractions': dict(self.train_clamp_fractions),
            'model_digest': self.model_digest,
        }


def _solve_poisson_nonnegative_slope(
    x: np.ndarray,
    n: np.ndarray,
    y: np.ndarray,
) -> tuple[float, float, float | None, bool]:
    """Fit Poisson log(mu) = a + b*x with exposure n and constraint b >= 0.

    Returns (a, b, se_b, clamped_to_zero).
    """
    sum_y = float(np.sum(y))
    sum_n = float(np.sum(n))
    target_wx = float(np.sum(y * x)) / sum_y

    # Check gradient at b = 0: E_w(0)[x] vs E_y[x]
    mean_x_0 = float(np.sum(n * x)) / sum_n
    if mean_x_0 >= target_wx:
        a = math.log(sum_y / sum_n)
        b = 0.0
        # Evaluate Fisher info at (a, 0) for diagnostic SE
        lam = n * math.exp(a)
        i00 = float(np.sum(lam))
        i01 = float(np.sum(lam * x))
        i11 = float(np.sum(lam * x * x))
        det = i00 * i11 - i01 * i01
        se_b = math.sqrt(i00 / det) if det > 1e-18 else None
        return a, b, se_b, True

    def grad_and_hess(b_val: float) -> tuple[float, float, float]:
        bx = b_val * x
        m = float(np.max(bx))
        w_unnorm = n * np.exp(bx - m)
        w_sum = float(np.sum(w_unnorm))
        w = w_unnorm / w_sum
        ex = float(np.sum(w * x))
        var_x = float(np.sum(w * (x - ex) ** 2))
        a_val = math.log(sum_y) - (m + math.log(w_sum))
        return ex - target_wx, var_x, a_val

    # Bracket root on [0, hi]
    lo = 0.0
    hi = 1.0
    while hi < 100.0:
        g_hi, _, _ = grad_and_hess(hi)
        if g_hi >= 0.0:
            break
        lo = hi
        hi *= 2.0

    b = 0.5 * (lo + hi)
    a = 0.0
    for _ in range(80):
        g, h, a = grad_and_hess(b)
        if abs(g) <= 1e-12:
            break
        if g < 0.0:
            lo = b
        else:
            hi = b
        if h > 1e-15:
            cand = b - g / h
            b = cand if (lo < cand < hi) else 0.5 * (lo + hi)
        else:
            b = 0.5 * (lo + hi)
        if hi - lo <= 1e-13 * max(1.0, abs(b)):
            break

    _, _, a = grad_and_hess(b)
    lam = n * np.exp(a + b * x)
    i00 = float(np.sum(lam))
    i01 = float(np.sum(lam * x))
    i11 = float(np.sum(lam * x * x))
    det = i00 * i11 - i01 * i01
    se_b = math.sqrt(i00 / det) if det > 1e-18 else None
    return a, b, se_b, False


def fit_poisson_challenger(
    rows: Sequence[Mapping[str, object]],
    *,
    unit_cpu_per_upper: float | None = None,
    key_center: float | None = None,
    key_scale: float = KEY_SCALE,
    min_events: int = DEFAULT_MIN_EVENTS,
    max_slope_se: float = DEFAULT_MAX_SLOPE_SE,
    forbidden_low32: set[int] | None = None,
) -> FrozenPoissonChallenger:
    """Fit exposure-offset Poisson trend on fresh 7A ranked prefixes and freeze the model.

    If `unit_cpu_per_upper` is omitted, it is computed from summed `cpu_hours / n_uppers` across
    the training rows (which must then provide `cpu_hours`).
    """
    cleaned = _validate_dev_rows(rows, forbidden_low32=forbidden_low32)
    scale = _positive_finite(key_scale, 'key_scale')

    keys = np.array([r['detailed_key'] for r in cleaned], dtype=np.float64)
    n = np.array([r['n_uppers'] for r in cleaned], dtype=np.float64)
    y500 = np.array([r['hits_500'] for r in cleaned], dtype=np.float64)
    y550 = np.array([r['hits_550'] for r in cleaned], dtype=np.float64)

    total_uppers = int(np.sum(n))
    total_hits_500 = int(np.sum(y500))
    total_hits_550 = int(np.sum(y550))

    if unit_cpu_per_upper is not None:
        unit_cost = _positive_finite(unit_cpu_per_upper, 'unit_cpu_per_upper')
    else:
        cpus = [r['cpu_hours'] for r in cleaned]
        if any(c is None for c in cpus):
            raise ValueError('Provide unit_cpu_per_upper or cpu_hours on every training row')
        unit_cost = float(sum(cpus)) / float(total_uppers)

    center = float(np.mean(keys)) if key_center is None else float(key_center)
    if not math.isfinite(center):
        raise ValueError('key_center must be finite')

    support_min = int(np.min(keys))
    support_max = int(np.max(keys))
    x = (keys - center) / scale
    ratio_550 = (float(total_hits_550) / float(total_hits_500)) if total_hits_500 > 0 else None

    reasons: list[str] = []
    a_val: float | None = None
    b_val: float | None = None
    se_b: float | None = None
    clamped_zero = False

    if len(cleaned) < 2:
        reasons.append('fewer than 2 training families')
    if float(np.ptp(keys)) <= 0.0:
        reasons.append('zero variance in detailed_key')
    if total_hits_500 == 0:
        reasons.append('zero verified >=500 events in training set')
    elif total_hits_500 < min_events:
        reasons.append(f'sparse >=500 events ({total_hits_500} < min_events={min_events})')

    if not reasons:
        a_val, b_val, se_b, clamped_zero = _solve_poisson_nonnegative_slope(x, n, y500)
        if not (math.isfinite(a_val) and math.isfinite(b_val)):
            reasons.append('non-finite Poisson MLE parameters')
        if se_b is None or not math.isfinite(se_b):
            reasons.append('singular Fisher information')
        elif se_b > max_slope_se:
            reasons.append(f'slope standard error {se_b:.3f} exceeds max_slope_se={max_slope_se}')

    stable = len(reasons) == 0
    payload = {
        'a': a_val,
        'b': b_val,
        'key_center': center,
        'key_scale': scale,
        'support_min_key': support_min,
        'support_max_key': support_max,
        'unit_cpu_per_upper': unit_cost,
        'k_prior': PROMOTION_K,
        'n_families': len(cleaned),
        'total_uppers': total_uppers,
        'total_hits_500': total_hits_500,
        'total_hits_550': total_hits_550,
        'stable': stable,
    }
    digest = hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(',', ':')).encode()).hexdigest()

    return FrozenPoissonChallenger(
        a=a_val,
        b=b_val,
        key_center=center,
        key_scale=scale,
        support_min_key=support_min,
        support_max_key=support_max,
        unit_cpu_per_upper=unit_cost,
        k_prior=PROMOTION_K,
        n_families=len(cleaned),
        total_uppers=total_uppers,
        total_hits_500=total_hits_500,
        total_hits_550=total_hits_550,
        observed_550_to_500_ratio=ratio_550,
        slope_se=se_b,
        clamped_to_zero_slope=clamped_zero,
        stable=stable,
        fallback_to_structural_rank=not stable,
        stability_reasons=tuple(reasons),
        train_clamp_fractions={'low_fraction': 0.0, 'high_fraction': 0.0, 'total_clamped_fraction': 0.0},
        model_digest=digest,
    )


def calibration_550(
    model: FrozenPoissonChallenger,
    rows: Sequence[Mapping[str, object]],
) -> dict[str, object]:
    """Compare predicted >=550 (from >=500 model * observed_550_to_500_ratio) against observed >=550."""
    if not rows:
        raise ValueError('rows must be non-empty')
    if not model.stable or model.observed_550_to_500_ratio is None:
        return {
            'stable': False,
            'count': len(rows),
            'observed_550': sum(int(r.get('hits_550', 0)) for r in rows),
            'predicted_550': None,
            'ratio_obs_to_pred': None,
            'clamp_report': model.clamp_report([int(r['detailed_key']) for r in rows]),
        }

    pred_500 = 0.0
    obs_500 = 0
    obs_550 = 0
    keys = []
    for r in rows:
        k = int(r['detailed_key'])
        n = int(r['n_uppers'])
        if n <= 0:
            raise ValueError('n_uppers must be positive')
        mu, _ = model.predict_clamped(k)
        pred_500 += n * mu
        obs_500 += int(r['hits_500'])
        obs_550 += int(r['hits_550'])
        keys.append(k)

    pred_550 = pred_500 * model.observed_550_to_500_ratio
    ratio = (obs_550 / pred_550) if pred_550 > 0.0 else None
    return {
        'stable': True,
        'count': len(rows),
        'observed_500': obs_500,
        'predicted_500': pred_500,
        'observed_550': obs_550,
        'predicted_550': pred_550,
        'ratio_obs_to_pred': ratio,
        'clamp_report': model.clamp_report(keys),
    }


def evaluate_pilot_diagnostic(
    model: FrozenPoissonChallenger,
    pilot_rows: Sequence[Mapping[str, object]],
) -> dict[str, object]:
    """Separate development diagnostic on 8,192-deep pilot extremes (never mixed into 7A fit)."""
    if not pilot_rows:
        raise ValueError('pilot_rows must be non-empty')
    cal = calibration_550(model, pilot_rows)
    total_uppers = sum(int(r['n_uppers']) for r in pilot_rows)
    return {
        'diagnostic_only': True,
        'excluded_from_fit': True,
        'total_uppers': total_uppers,
        **cal,
    }


def population_rate_estimate(
    rows: Sequence[Mapping[str, object]],
    *,
    hit_field: str = 'hits_550',
) -> dict[str, object]:
    """Inverse-probability-weighted population hit rate across supported strata."""
    if not rows:
        raise ValueError('rows must be non-empty')
    weighted_hits = 0.0
    weighted_uppers = 0.0
    weights = []
    for idx, r in enumerate(rows):
        pi_raw = r.get('inclusion_prob')
        if pi_raw is None:
            raise ValueError(f'Row {idx} missing inclusion_prob for population estimate')
        pi = float(pi_raw)
        if not math.isfinite(pi) or pi <= 0.0 or pi > 1.0:
            raise ValueError(f'Row {idx} inclusion_prob must be in (0, 1], got {pi_raw!r}')
        n = int(r['n_uppers'])
        if n <= 0:
            raise ValueError(f'Row {idx} n_uppers must be positive')
        h = int(r[hit_field])
        if h < 0:
            raise ValueError(f'Row {idx} {hit_field} must be non-negative')
        w = 1.0 / pi
        weights.append(w)
        weighted_hits += w * h
        weighted_uppers += w * n

    w_arr = np.asarray(weights, dtype=np.float64)
    ess = float((np.sum(w_arr) ** 2) / np.sum(w_arr ** 2))
    return {
        'hit_field': hit_field,
        'n_rows': len(rows),
        'weighted_hits': weighted_hits,
        'weighted_uppers': weighted_uppers,
        'rate_per_upper': weighted_hits / weighted_uppers,
        'effective_sample_size': ess,
    }


def select_best_score_picks(
    families: Sequence[Mapping[str, object]],
    k: int,
) -> list[int]:
    """Select top `k` low32 IDs using campaign.promotion_key (best-score-first order)."""
    if k < 0 or k > len(families):
        raise ValueError(f'k={k} out of range for {len(families)} families')
    records = []
    for idx, f in enumerate(families):
        low32 = int(f['low32']) & _M32
        rec = {
            'pos': int(f.get('pos', idx)),
            'low32': low32,
            'best_score': int(f.get('best_score', C.NO_SCORE)),
            'n750': int(f.get('n750', 0)),
            'n700': int(f.get('n700', 0)),
            'n650': int(f.get('n650', 0)),
            'total': int(f.get('total', 0)),
            'viable_types': int(f.get('viable_types', 0)),
            'biome_ids': int(f.get('biome_ids', 0)),
        }
        records.append(rec)
    records.sort(key=C.promotion_key)
    return [int(r['low32']) for r in records[:k]]
