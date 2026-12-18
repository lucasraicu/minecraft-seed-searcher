"""Phase 3 structure-viability ranking (R_struct) over 62x62 grid windows."""

from functools import lru_cache
import math

import numpy as np

GRID_N = 62
GRID_ORIGIN = -976
GRID_STEP = 32
OW_HALF = 1024
NETHER_HALF_SCALED = 4096

# Fixed kind -> (viability p, base count, point LUT)
KIND_SPECS = {
    1: (0.449, 1, (0, 20, 40, 50)),
    2: (0.085, 1, (0, 25, 40, 50)),
    3: (0.437, 6, (0, 10, 20, 30, 40, 50)),
    4: (0.096, 2, (0, 20, 40, 55, 65)),
    5: (0.972, 2, (0, 20, 35, 50)),
    6: (1.0, 1, (0, 20, 35, 50)),
    7: (1.0, 8, (0, 5, 10, 15, 20)),
    8: (0.18, 4, (0, 5, 10, 15, 20)),
}

_OW_LO_OFFSET = -OW_HALF - GRID_ORIGIN + GRID_STEP  # -16
_OW_HI_OFFSET = OW_HALF - GRID_ORIGIN  # 2000
_NETHER_LO_OFFSET = -NETHER_HALF_SCALED - GRID_ORIGIN + GRID_STEP  # -3088
_NETHER_HI_OFFSET = NETHER_HALF_SCALED - GRID_ORIGIN  # 5072
_STRIDE = GRID_N + 1
_DIFF_LEN = _STRIDE * _STRIDE


@lru_cache(maxsize=None)
def _expected_points(kind: int, n: int) -> float:
    """Return E[LUT[clip(Binomial(n, p) - base, 0, last)]] for a given kind and start count."""
    p, base, lut = KIND_SPECS[kind]
    last = len(lut) - 1
    if n <= base:
        return float(lut[0])
    if p >= 1.0:
        idx = min(max(n - base, 0), last)
        return float(lut[idx])
    if p <= 0.0:
        return float(lut[0])

    if n <= 200:
        q = 1.0 - p
        total = 0.0
        for k in range(n + 1):
            prob = math.comb(n, k) * (p ** k) * (q ** (n - k))
            idx = k - base
            if idx < 0:
                idx = 0
            elif idx > last:
                idx = last
            total += prob * lut[idx]
        return total

    log_p = math.log(p)
    log_q = math.log1p(-p)
    log_n_fact = math.lgamma(n + 1)
    limit = base + last
    prob_below = 0.0
    total = 0.0
    for k in range(limit):
        log_prob = (
            log_n_fact
            - math.lgamma(k + 1)
            - math.lgamma(n - k + 1)
            + k * log_p
            + (n - k) * log_q
        )
        prob = math.exp(log_prob)
        prob_below += prob
        idx = k - base
        if idx < 0:
            idx = 0
        total += prob * lut[idx]
    prob_ge = max(0.0, 1.0 - prob_below)
    total += prob_ge * lut[last]
    return total


def _window_counts(xs: np.ndarray, zs: np.ndarray, *, nether: bool) -> np.ndarray | None:
    """Compute (62, 62) per-center point counts using a 2D difference array."""
    if xs.size == 0:
        return None
    if nether:
        xs = 8 * xs
        zs = 8 * zs
        lo_off = _NETHER_LO_OFFSET
        hi_off = _NETHER_HI_OFFSET
    else:
        lo_off = _OW_LO_OFFSET
        hi_off = _OW_HI_OFFSET

    i_lo = np.clip((xs + lo_off) // GRID_STEP, 0, GRID_N)
    i_hi = np.clip((xs + hi_off) // GRID_STEP + 1, 0, GRID_N)
    j_lo = np.clip((zs + lo_off) // GRID_STEP, 0, GRID_N)
    j_hi = np.clip((zs + hi_off) // GRID_STEP + 1, 0, GRID_N)

    keep = (i_lo < i_hi) & (j_lo < j_hi)
    if not np.any(keep):
        return None

    i_lo = i_lo[keep]
    i_hi = i_hi[keep]
    j_lo = j_lo[keep]
    j_hi = j_hi[keep]

    pos = np.bincount(i_lo * _STRIDE + j_lo, minlength=_DIFF_LEN) + np.bincount(
        i_hi * _STRIDE + j_hi, minlength=_DIFF_LEN
    )
    neg = np.bincount(i_lo * _STRIDE + j_hi, minlength=_DIFF_LEN) + np.bincount(
        i_hi * _STRIDE + j_lo, minlength=_DIFF_LEN
    )
    diff = (pos - neg).reshape(_STRIDE, _STRIDE)
    return diff.cumsum(axis=0).cumsum(axis=1)[:GRID_N, :GRID_N]


def structure_score(positions) -> float | None:
    """Compute max expected structure score across valid 62x62 grid windows, or None if infeasible."""
    arr = np.asarray(positions, dtype=np.int64)
    if arr.size == 0:
        return None
    if arr.ndim != 2 or arr.shape[1] != 4:
        raise ValueError("positions must be a sequence of (kind, x, z, flags) rows")

    kinds = arr[:, 0]
    if (
        np.count_nonzero(kinds == 0) < 1
        or np.count_nonzero(kinds == 5) < 2
        or np.count_nonzero(kinds == 6) < 1
    ):
        return None

    xs = arr[:, 1]
    zs = arr[:, 2]

    counts0 = _window_counts(xs[kinds == 0], zs[kinds == 0], nether=False)
    if counts0 is None:
        return None
    counts5 = _window_counts(xs[kinds == 5], zs[kinds == 5], nether=True)
    if counts5 is None:
        return None
    counts6 = _window_counts(xs[kinds == 6], zs[kinds == 6], nether=True)
    if counts6 is None:
        return None

    valid = (counts0 >= 1) & (counts5 >= 2) & (counts6 >= 1)
    n_valid = int(np.count_nonzero(valid))
    if n_valid == 0:
        return None

    total = np.zeros(n_valid, dtype=np.float64)
    for kind, (_, base, lut) in KIND_SPECS.items():
        if kind == 5:
            counts = counts5
        elif kind == 6:
            counts = counts6
        else:
            mask = kinds == kind
            if not np.any(mask):
                continue
            counts = _window_counts(xs[mask], zs[mask], nether=False)
            if counts is None:
                continue

        c_valid = counts[valid]
        max_c = int(c_valid.max())
        if max_c <= base and lut[0] == 0:
            continue
        if max_c <= 512:
            exp_lut = np.array(
                [_expected_points(kind, n) for n in range(max_c + 1)],
                dtype=np.float64,
            )
            total += exp_lut[c_valid]
        else:
            uniq, inv = np.unique(c_valid, return_inverse=True)
            exp_lut = np.array(
                [_expected_points(kind, int(n)) for n in uniq],
                dtype=np.float64,
            )
            total += exp_lut[inv]

    return float(np.max(total))


def select_top(scores, count: int) -> list[int]:
    """Select top `count` feasible low32s sorted by descending score then ascending unsigned low32."""
    if count < 0:
        raise ValueError("count must be non-negative")
    candidates = []
    for low32, score in scores.items():
        if score is None:
            continue
        score_f = float(score)
        if math.isnan(score_f):
            raise ValueError(f"NaN score for low32 {low32!r}")
        candidates.append((score_f, int(low32) & 0xFFFFFFFF))

    if len(candidates) < count:
        raise ValueError(
            f"Undersupply: requested {count} candidates, but only {len(candidates)} feasible"
        )
    if count == 0:
        return []

    candidates.sort(key=lambda item: (-item[0], item[1]))
    return [low32 for _, low32 in candidates[:count]]
