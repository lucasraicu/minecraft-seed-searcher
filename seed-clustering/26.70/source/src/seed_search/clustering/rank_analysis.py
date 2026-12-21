"""Statistical gates, paired bootstrap, economics, and held-out policy analysis for Bedrock 26.70.

Implements the frozen Ranked-Family Plan and Decision rules using standard library + NumPy only:
- Paired whole-pair bootstrap using random.Random(267003).choices, 100,000 replicates,
  nearest-rank lower percentile (sorted index 2499), zero-denominator draws set to 0.0.
- Strict guards against missing data, nonpositive denominators, unresolved >=600 declines,
  ordinal leakage outside [65536, 1048576), and mixing historical controls with fresh passes.
- Phase 5 pilot screen & three cost perspectives (selection, ranking amortization, break-even reuse).
- Phase 7A rank-band direction check (top 2 bands vs bottom 2 bands).
- Phase 6 full-scan economic hurdle B / (B - R) against both uniform and pilot inventory, plus
  exact one-sided Clopper-Pearson reject-audit upper bound.
- Phase 7B paired held-out pool comparison (incremental & whole-policy CPU yield, shared work
  charged once in experiment totals and fairly per policy, IPW population estimates).
- Phase 8 strategy recommendation with mandatory production_action = False.
"""
from __future__ import annotations

import math
import random
from typing import Mapping, Sequence

import numpy as np

BOOTSTRAP_SEED = 267003
BOOTSTRAP_DRAWS = 100_000
BOOTSTRAP_ALPHA = 0.025
BOOTSTRAP_LOWER_INDEX = 2499  # ceil(0.025 * 100_000) - 1

PILOT_PAIRS = 32
HELDOUT_POOLS = 32
THRESHOLDS = (500, 550, 600, 650, 700, 766)
PRIMARY_THRESHOLD = 550
HARM_THRESHOLD = 600

BAND_NAMES = ('257-838', '839-8388', '8389-83886', '83887-419430')
TOP_BANDS = ('257-838', '839-8388')
BOTTOM_BANDS = ('8389-83886', '83887-419430')

HELDOUT_MIN_ORDINAL = 65_536
HELDOUT_MAX_ORDINAL = 1_048_576
POLICIES = ('structural_rank', 'challenger', 'best_score')


def _is_strict_int(value: object) -> bool:
    return isinstance(value, (int, np.integer)) and not isinstance(value, bool)


def _positive_finite(value: object, name: str) -> float:
    if not isinstance(value, (int, float, np.integer, np.floating)) or isinstance(value, bool):
        raise ValueError(f'{name} must be a positive finite number')
    val = float(value)
    if not math.isfinite(val) or val <= 0.0:
        raise ValueError(f'{name} must be > 0 and finite, got {value!r}')
    return val


def _nonneg_finite(value: object, name: str) -> float:
    if not isinstance(value, (int, float, np.integer, np.floating)) or isinstance(value, bool):
        raise ValueError(f'{name} must be a non-negative finite number')
    val = float(value)
    if not math.isfinite(val) or val < 0.0:
        raise ValueError(f'{name} must be >= 0 and finite, got {value!r}')
    return val


def _nonneg_int(value: object, name: str) -> int:
    if not _is_strict_int(value) or int(value) < 0:
        raise ValueError(f'{name} must be a non-negative integer, got {value!r}')
    return int(value)


def _nearest_rank_index(draws: int, q: float) -> int:
    if draws <= 0:
        raise ValueError('draws must be positive')
    if not 0.0 < q < 1.0:
        raise ValueError('q must be in (0, 1)')
    idx = math.ceil(q * draws) - 1
    return min(max(idx, 0), draws - 1)


# ---- Paired bootstrap & sensitivity helpers -----------------------------------------------------

def paired_block_bootstrap(
    num_hits: Sequence[int],
    num_cpu: Sequence[float],
    den_hits: Sequence[int],
    den_cpu: Sequence[float],
    *,
    seed: int = BOOTSTRAP_SEED,
    draws: int = BOOTSTRAP_DRAWS,
    alpha: float = BOOTSTRAP_ALPHA,
) -> dict[str, object]:
    """Paired ratio-of-totals bootstrap using random.Random(seed).choices.

    Zero-denominator draws are set to 0.0. Nonpositive observed denominator sets
    observed_ratio=None and inconclusive=True (cannot pass).
    """
    n = len(num_hits)
    if n == 0 or not (len(num_cpu) == len(den_hits) == len(den_cpu) == n):
        raise ValueError('All paired vectors must be non-empty and equal length')
    if not _is_strict_int(seed) or int(seed) < 0:
        raise ValueError('seed must be a non-negative integer')
    if not _is_strict_int(draws) or int(draws) <= 0:
        raise ValueError('draws must be a positive integer')
    if not 0.0 < alpha < 0.5:
        raise ValueError('alpha must be in (0, 0.5)')

    nh = [_nonneg_int(x, 'num_hits') for x in num_hits]
    nc = [_positive_finite(x, 'num_cpu') for x in num_cpu]
    dh = [_nonneg_int(x, 'den_hits') for x in den_hits]
    dc = [_positive_finite(x, 'den_cpu') for x in den_cpu]

    obs_num_hits = sum(nh)
    obs_num_cpu = math.fsum(nc)
    obs_den_hits = sum(dh)
    obs_den_cpu = math.fsum(dc)

    num_rate = obs_num_hits / obs_num_cpu
    den_rate = obs_den_hits / obs_den_cpu
    inconclusive = obs_den_hits <= 0
    observed_ratio = None if inconclusive else (num_rate / den_rate)

    rng = random.Random(int(seed))
    choices = rng.choices
    idx_pop = range(n)
    ratios: list[float] = []
    zero_den_draws = 0

    for _ in range(int(draws)):
        idxs = choices(idx_pop, k=n)
        d_h = sum(dh[i] for i in idxs)
        n_h = sum(nh[i] for i in idxs)
        d_c = math.fsum(dc[i] for i in idxs)
        n_c = math.fsum(nc[i] for i in idxs)
        if d_h <= 0:
            zero_den_draws += 1
            ratios.append(0.0)
        else:
            ratios.append((n_h / n_c) / (d_h / d_c))

    ratios.sort()
    lo_idx = _nearest_rank_index(int(draws), alpha)
    hi_idx = _nearest_rank_index(int(draws), 1.0 - alpha)

    return {
        'pairs': n,
        'seed': int(seed),
        'draws': int(draws),
        'alpha': float(alpha),
        'lower_index': lo_idx,
        'upper_index': hi_idx,
        'observed_num_hits': obs_num_hits,
        'observed_num_cpu': obs_num_cpu,
        'observed_den_hits': obs_den_hits,
        'observed_den_cpu': obs_den_cpu,
        'observed_num_rate': num_rate,
        'observed_den_rate': den_rate,
        'observed_ratio': observed_ratio,
        'lower_bound': ratios[lo_idx],
        'upper_bound': ratios[hi_idx],
        'zero_denominator_draws': zero_den_draws,
        'zero_denominator_fraction': zero_den_draws / float(draws),
        'inconclusive': inconclusive,
    }


def _leave_one_pair_sensitivity(
    pair_ids: Sequence[int | str],
    num_hits: Sequence[int],
    num_cpu: Sequence[float],
    den_hits: Sequence[int],
    den_cpu: Sequence[float],
) -> dict[str, object]:
    n = len(pair_ids)
    if n <= 1:
        return {'min_ratio': None, 'max_ratio': None, 'per_pair': []}
    tot_nh, tot_nc = sum(num_hits), sum(num_cpu)
    tot_dh, tot_dc = sum(den_hits), sum(den_cpu)
    entries = []
    finite_ratios = []
    for i, pid in enumerate(pair_ids):
        rem_dh = tot_dh - den_hits[i]
        rem_dc = tot_dc - den_cpu[i]
        rem_nh = tot_nh - num_hits[i]
        rem_nc = tot_nc - num_cpu[i]
        if rem_dh <= 0 or rem_dc <= 0.0 or rem_nc <= 0.0:
            ratio = None
        else:
            ratio = (rem_nh / rem_nc) / (rem_dh / rem_dc)
            finite_ratios.append(ratio)
        entries.append({'dropped_pair': pid, 'ratio': ratio})
    return {
        'min_ratio': min(finite_ratios) if finite_ratios else None,
        'max_ratio': max(finite_ratios) if finite_ratios else None,
        'per_pair': entries,
    }


def _concentration_summary(block_hits: Sequence[int], family_hits: Mapping[int, int] | None = None) -> dict[str, object]:
    total = sum(block_hits)
    sorted_blk = sorted(block_hits, reverse=True)
    out: dict[str, object] = {
        'total_hits': total,
        'nonzero_blocks': sum(1 for c in block_hits if c > 0),
        'max_block_hits': sorted_blk[0] if sorted_blk else 0,
        'top1_block_share': (sorted_blk[0] / total) if total > 0 else 0.0,
        'top3_block_share': (sum(sorted_blk[:3]) / total) if total > 0 else 0.0,
    }
    if family_hits is not None:
        pos_fams = [c for c in family_hits.values() if c > 0]
        fam_total = sum(pos_fams)
        max_fam = max(pos_fams) if pos_fams else 0
        out['distinct_successful_families'] = len(pos_fams)
        out['max_family_hits'] = max_fam
        out['max_family_share'] = (max_fam / fam_total) if fam_total > 0 else 0.0
    return out


# ---- Row validation & arm summaries -------------------------------------------------------------

def _extract_threshold_counts(row: Mapping[str, object], idx: int) -> dict[int, int]:
    """Extract threshold hit counts (>=500..>=766) from explicit `counts` dict or `scores` list."""
    if 'counts' in row and row['counts'] is not None:
        cdict = row['counts']
        if not isinstance(cdict, Mapping):
            raise ValueError(f'Row {idx} counts must be a mapping')
        out = {}
        for t in THRESHOLDS:
            val = cdict.get(t, cdict.get(str(t)))
            if val is None:
                raise ValueError(f'Row {idx} counts missing threshold {t}')
            out[t] = _nonneg_int(val, f'row {idx} counts[{t}]')
        return out
    if 'scores' in row and row['scores'] is not None:
        scores = row['scores']
        if not isinstance(scores, Sequence) or isinstance(scores, (str, bytes)):
            raise ValueError(f'Row {idx} scores must be a sequence of ints')
        ints = []
        for s in scores:
            if not _is_strict_int(s):
                raise ValueError(f'Row {idx} scores must contain ints')
            ints.append(int(s))
        return {t: sum(1 for s in ints if s >= t) for t in THRESHOLDS}
    raise ValueError(f'Row {idx} must provide either counts or scores')


def _validate_arm_rows(
    rows: Sequence[Mapping[str, object]],
    *,
    pair_key: str = 'block',
    expected_count: int | None = None,
) -> tuple[list[int], dict[int, dict[str, object]]]:
    if not isinstance(rows, Sequence) or len(rows) == 0:
        raise ValueError('Arm rows must be a non-empty sequence')
    by_pair: dict[int, dict[str, object]] = {}
    for idx, row in enumerate(rows):
        if not isinstance(row, Mapping):
            raise ValueError(f'Row {idx} must be a mapping')
        if not bool(row.get('integrity_ok', True)):
            raise ValueError(f'Integrity check failed at row {idx} ({pair_key}={row.get(pair_key)!r})')
        if _nonneg_int(row.get('pending_verifications', 0), f'row {idx} pending_verifications') > 0:
            raise ValueError(f'Row {idx} has pending verifications')
        if _nonneg_int(row.get('missing_charges', 0), f'row {idx} missing_charges') > 0:
            raise ValueError(f'Row {idx} has missing CPU charges')

        pid_raw = row.get(pair_key)
        if not _is_strict_int(pid_raw):
            raise ValueError(f'Row {idx} missing integer {pair_key}')
        pid = int(pid_raw)
        if pid in by_pair:
            raise ValueError(f'Duplicate {pair_key}={pid}')

        if 'cpu_hours' in row and row['cpu_hours'] is not None:
            cpu_hours = _positive_finite(row['cpu_hours'], f'row {idx} cpu_hours')
        elif 'cpu_seconds' in row and row['cpu_seconds'] is not None:
            cpu_hours = _positive_finite(row['cpu_seconds'], f'row {idx} cpu_seconds') / 3600.0
        else:
            raise ValueError(f'Row {idx} missing cpu_hours / cpu_seconds')

        wall_hours = None
        if 'wall_hours' in row and row['wall_hours'] is not None:
            wall_hours = _positive_finite(row['wall_hours'], f'row {idx} wall_hours')
        elif 'wall_seconds' in row and row['wall_seconds'] is not None:
            wall_hours = _positive_finite(row['wall_seconds'], f'row {idx} wall_seconds') / 3600.0

        evaluated = _nonneg_int(row.get('evaluated', row.get('scheduled', 0)), f'row {idx} evaluated')
        if evaluated <= 0:
            raise ValueError(f'Row {idx} evaluated/scheduled must be positive')

        counts = _extract_threshold_counts(row, idx)
        qualifiers = _nonneg_int(row.get('qualifiers', len(row.get('scores', ()))), f'row {idx} qualifiers')
        max_score = row.get('max_score')
        if max_score is not None and not _is_strict_int(max_score):
            raise ValueError(f'Row {idx} max_score must be an integer or None')
        if max_score is None and isinstance(row.get('scores'), Sequence) and len(row['scores']) > 0:
            max_score = max(int(s) for s in row['scores'])

        polished_max = row.get('polished_max_score')
        polished_ge766 = _nonneg_int(row.get('polished_ge766', 0), f'row {idx} polished_ge766')

        by_pair[pid] = {
            'pair_id': pid,
            'cpu_hours': cpu_hours,
            'wall_hours': wall_hours,
            'evaluated': evaluated,
            'counts': counts,
            'qualifiers': qualifiers,
            'max_score': int(max_score) if max_score is not None else None,
            'polished_max_score': int(polished_max) if polished_max is not None else None,
            'polished_ge766': polished_ge766,
            'top32_ge550': _nonneg_int(row.get('top32_ge550', 0), f'row {idx} top32_ge550'),
            'structure_sum': (
                _nonneg_finite(row['structure_sum'], f'row {idx} structure_sum')
                if row.get('structure_sum') is not None
                else (
                    float(sum(row['structure_points']))
                    if row.get('structure_points') is not None
                    else None
                )
            ),
            'family_hits_550': row.get('family_hits_550'),
        }

    pair_ids = sorted(by_pair)
    if expected_count is not None and len(pair_ids) != expected_count:
        raise ValueError(f'Expected {expected_count} pairs, got {len(pair_ids)}')
    return pair_ids, by_pair


def summarize_arm_blocks(
    rows: Sequence[Mapping[str, object]],
    *,
    pair_key: str = 'block',
    expected_count: int | None = None,
    label: str | None = None,
) -> dict[str, object]:
    """Summarize pre-polish and polished metrics across blocks/pools for one arm."""
    pair_ids, by_pair = _validate_arm_rows(rows, pair_key=pair_key, expected_count=expected_count)
    total_cpu = sum(by_pair[p]['cpu_hours'] for p in pair_ids)
    walls = [by_pair[p]['wall_hours'] for p in pair_ids]
    total_wall = sum(w for w in walls if w is not None) if all(w is not None for w in walls) else None
    total_eval = sum(by_pair[p]['evaluated'] for p in pair_ids)
    total_qual = sum(by_pair[p]['qualifiers'] for p in pair_ids)

    counts = {str(t): sum(by_pair[p]['counts'][t] for p in pair_ids) for t in THRESHOLDS}
    per_cpu_hour = {k: v / total_cpu for k, v in counts.items()}
    per_million = {k: (v * 1_000_000.0) / total_eval for k, v in counts.items()}

    max_scores = [by_pair[p]['max_score'] for p in pair_ids if by_pair[p]['max_score'] is not None]
    pol_max_scores = [by_pair[p]['polished_max_score'] for p in pair_ids if by_pair[p]['polished_max_score'] is not None]

    struct_sums = [by_pair[p]['structure_sum'] for p in pair_ids]
    mean_struct = (
        (sum(s for s in struct_sums if s is not None) / total_qual)
        if total_qual > 0 and all(s is not None for s in struct_sums)
        else None
    )

    fam_hits: dict[int, int] = {}
    has_fam = True
    for p in pair_ids:
        fh = by_pair[p]['family_hits_550']
        if fh is None:
            has_fam = False
            break
        for fid, cnt in fh.items():
            fam_hits[int(fid)] = fam_hits.get(int(fid), 0) + int(cnt)

    block_550 = [by_pair[p]['counts'][PRIMARY_THRESHOLD] for p in pair_ids]
    conc = _concentration_summary(block_550, fam_hits if has_fam else None)

    return {
        'label': label,
        'pairs': len(pair_ids),
        'pair_ids': pair_ids,
        'evaluated': total_eval,
        'cpu_hours': total_cpu,
        'wall_hours': total_wall,
        'qualifiers': total_qual,
        'qualifiers_per_million': (total_qual * 1_000_000.0) / total_eval,
        'counts': counts,
        'per_cpu_hour': per_cpu_hour,
        'per_million': per_million,
        'max_prepolish_score': max(max_scores) if max_scores else None,
        'polished_separate': {
            'max_score': max(pol_max_scores) if pol_max_scores else None,
            'ge766': sum(by_pair[p]['polished_ge766'] for p in pair_ids),
        },
        'mean_structure_points': mean_struct,
        'top32_ge550': sum(by_pair[p]['top32_ge550'] for p in pair_ids),
        'concentration_ge550': conc,
    }


def _evaluate_ge600_harm(
    pair_ids: Sequence[int | str],
    num_600: Sequence[int],
    num_cpu: Sequence[float],
    den_600: Sequence[int],
    den_cpu: Sequence[float],
    *,
    ge600_resolved: bool,
    seed: int,
    draws: int,
) -> dict[str, object]:
    boot = paired_block_bootstrap(num_600, num_cpu, den_600, den_cpu, seed=seed, draws=draws)
    l1o = _leave_one_pair_sensitivity(pair_ids, num_600, num_cpu, den_600, den_cpu)
    num_total = sum(num_600)
    den_total = sum(den_600)
    sparse_warning = num_total < 5 or den_total < 5 or boot['zero_denominator_draws'] > 0
    decline = boot['observed_ratio'] is not None and boot['observed_ratio'] < 1.0
    # Treat an unresolved >=600 decline conservatively; sparse uncertainty is always surfaced.
    unresolved_decline = bool(decline and not ge600_resolved)
    return {
        **boot,
        'sparse_uncertainty': sparse_warning,
        'decline_observed': decline,
        'resolved_by_review': bool(ge600_resolved),
        'unresolved_decline_blocks': unresolved_decline,
        'leave_one_pair_sensitivity': l1o,
    }


# ---- Phase 5: Pilot screen & three cost reports -------------------------------------------------

def analyze_pilot(
    ranked_rows: Sequence[Mapping[str, object]],
    control_rows: Sequence[Mapping[str, object]],
    *,
    ranking_cpu_hours: float,
    uniform_draw_cpu_hours: float = 0.0,
    unused_comparable_families: int = 0,
    batch_families: int = 8192,
    expected_pairs: int = PILOT_PAIRS,
    ge600_resolved: bool = False,
    historical_control_rows: Sequence[Mapping[str, object]] | None = None,
    seed: int = BOOTSTRAP_SEED,
    draws: int = BOOTSTRAP_DRAWS,
) -> dict[str, object]:
    """Run Phase 5 paired pilot analysis, three cost checks, and 7A screening gate."""
    r_cpu = _nonneg_finite(ranking_cpu_hours, 'ranking_cpu_hours')
    u_draw_cpu = _nonneg_finite(uniform_draw_cpu_hours, 'uniform_draw_cpu_hours')
    unused_fams = _nonneg_int(unused_comparable_families, 'unused_comparable_families')
    batch_f = _nonneg_int(batch_families, 'batch_families')
    if batch_f <= 0:
        raise ValueError('batch_families must be positive')

    r_ids, r_by = _validate_arm_rows(ranked_rows, pair_key='block', expected_count=expected_pairs)
    c_ids, c_by = _validate_arm_rows(control_rows, pair_key='block', expected_count=expected_pairs)
    if r_ids != c_ids:
        raise ValueError('Ranked and control block IDs do not match')

    ranked_summary = summarize_arm_blocks(ranked_rows, pair_key='block', expected_count=expected_pairs, label='ranked')
    control_summary = summarize_arm_blocks(control_rows, pair_key='block', expected_count=expected_pairs, label='control')

    r_550 = [r_by[b]['counts'][PRIMARY_THRESHOLD] for b in r_ids]
    c_550 = [c_by[b]['counts'][PRIMARY_THRESHOLD] for b in c_ids]
    r_600 = [r_by[b]['counts'][HARM_THRESHOLD] for b in r_ids]
    c_600 = [c_by[b]['counts'][HARM_THRESHOLD] for b in c_ids]
    r_cpu_sf = [r_by[b]['cpu_hours'] for b in r_ids]
    c_cpu_sf = [c_by[b]['cpu_hours'] for b in c_ids]

    # 1. Selection only (search + finish CPU)
    sf_boot = paired_block_bootstrap(r_550, r_cpu_sf, c_550, c_cpu_sf, seed=seed, draws=draws)
    sf_l1o = _leave_one_pair_sensitivity(r_ids, r_550, r_cpu_sf, c_550, c_cpu_sf)

    # 2. Including one-time ranking/inventory CPU spread evenly across the blocks
    r_cpu_incl = [cpu + (r_cpu / len(r_ids)) for cpu in r_cpu_sf]
    c_cpu_incl = [cpu + (u_draw_cpu / len(c_ids)) for cpu in c_cpu_sf]
    incl_boot = paired_block_bootstrap(r_550, r_cpu_incl, c_550, c_cpu_incl, seed=seed, draws=draws)

    # 3. Could reuse pay? n * (H/u - C) > R
    H = sum(r_550)
    C = sum(r_cpu_sf)
    u = control_summary['per_cpu_hour'][str(PRIMARY_THRESHOLD)]
    if u <= 0.0 or (H / u - C) <= 0.0:
        break_even_n = None
        feasible_unused = False
    else:
        gain_per_batch = (H / u) - C
        break_even_n = math.floor(r_cpu / gain_per_batch) + 1
        feasible_unused = unused_fams >= break_even_n * batch_f

    ge600 = _evaluate_ge600_harm(
        r_ids, r_600, r_cpu_sf, c_600, c_cpu_sf, ge600_resolved=ge600_resolved, seed=seed, draws=draws
    )

    struct_shift = None
    if ranked_summary['mean_structure_points'] is not None and control_summary['mean_structure_points'] is not None:
        struct_shift = ranked_summary['mean_structure_points'] - control_summary['mean_structure_points']

    screen_reasons: list[str] = []
    if sf_boot['inconclusive']:
        screen_reasons.append('nonpositive observed fresh control >=550 count')
    if sf_boot['lower_bound'] <= 1.0:
        screen_reasons.append(f'paired 2.5th percentile {sf_boot["lower_bound"]:.4f} <= 1.0')
    if ge600['unresolved_decline_blocks']:
        screen_reasons.append('unresolved >=600 decline')

    screen_passed = len(screen_reasons) == 0
    safeguard_2x = bool(
        screen_passed and sf_boot['observed_ratio'] is not None and sf_boot['observed_ratio'] >= 2.0
    )

    # Historical control sensitivity ONLY (never alters fresh pass/fail)
    hist_sensitivity = None
    if historical_control_rows is not None:
        hist_summary = summarize_arm_blocks(historical_control_rows, pair_key='block', label='historical_control')
        h_rate = hist_summary['per_cpu_hour'][str(PRIMARY_THRESHOLD)]
        r_rate = ranked_summary['per_cpu_hour'][str(PRIMARY_THRESHOLD)]
        hist_sensitivity = {
            'sensitivity_only': True,
            'affects_primary_gate': False,
            'historical_control': hist_summary,
            'ranked_vs_historical_rate_ratio': (r_rate / h_rate) if h_rate > 0.0 else None,
        }

    return {
        'pairs': len(r_ids),
        'fresh_only': True,
        'arms': {'ranked': ranked_summary, 'control': control_summary},
        'cost_questions': {
            'does_selection_work': {
                'ranked_ge550_per_cpu_hour': sf_boot['observed_num_rate'],
                'control_ge550_per_cpu_hour': sf_boot['observed_den_rate'],
                'ratio': sf_boot['observed_ratio'],
                'lower_bound': sf_boot['lower_bound'],
                'upper_bound': sf_boot['upper_bound'],
                'zero_denominator_draws': sf_boot['zero_denominator_draws'],
                'inconclusive': sf_boot['inconclusive'],
                'leave_one_pair_sensitivity': sf_l1o,
            },
            'did_pilot_pay_for_ranking': {
                'ranking_cpu_hours': r_cpu,
                'uniform_draw_cpu_hours': u_draw_cpu,
                'ranked_ge550_per_cpu_hour': incl_boot['observed_num_rate'],
                'control_ge550_per_cpu_hour': incl_boot['observed_den_rate'],
                'ratio': incl_boot['observed_ratio'],
                'lower_bound': incl_boot['lower_bound'],
                'upper_bound': incl_boot['upper_bound'],
                'ranked_wall_hours': ranked_summary['wall_hours'],
                'control_wall_hours': control_summary['wall_hours'],
            },
            'could_reuse_pay': {
                'scenario_assumption': 'Assumes comparable yield across unused batches of equal rank',
                'H_ranked_hits': H,
                'C_ranked_search_finish_cpu_hours': C,
                'R_inventory_cpu_hours': r_cpu,
                'u_uniform_hits_per_cpu_hour': u,
                'smallest_integer_batches_n': break_even_n,
                'unused_comparable_families': unused_fams,
                'batch_families': batch_f,
                'unused_inventory_sufficient': feasible_unused,
            },
        },
        'diagnostics': {
            'mean_structure_shift': struct_shift,
            'ranked_top32_ge550': ranked_summary['top32_ge550'],
            'control_top32_ge550': control_summary['top32_ge550'],
            'ge600_review': ge600,
        },
        'pilot_screen_passed': screen_passed,
        'screen_failure_reasons': screen_reasons,
        'pilot_2x_safeguard_passed': safeguard_2x,
        'historical_sensitivity': hist_sensitivity,
        'production_action': False,
    }


# ---- Phase 7A: Rank-band direction check --------------------------------------------------------

def analyze_band_direction(
    band_rows: Mapping[str, Sequence[Mapping[str, object]]],
    *,
    control_rows: Sequence[Mapping[str, object]] | None = None,
    expected_pairs: int = PILOT_PAIRS,
    seed: int = BOOTSTRAP_SEED,
    draws: int = BOOTSTRAP_DRAWS,
) -> dict[str, object]:
    """Summarize each 7A rank band and check top-2 bands vs bottom-2 bands paired across blocks."""
    missing_bands = [b for b in BAND_NAMES if b not in band_rows]
    if missing_bands:
        raise ValueError(f'Missing required 7A rank bands: {missing_bands}')

    band_summaries: dict[str, object] = {}
    band_parsed: dict[str, tuple[list[int], dict[int, dict[str, object]]]] = {}
    for b in BAND_NAMES:
        ids, by_b = _validate_arm_rows(band_rows[b], pair_key='block', expected_count=expected_pairs)
        band_parsed[b] = (ids, by_b)
        band_summaries[b] = summarize_arm_blocks(band_rows[b], pair_key='block', expected_count=expected_pairs, label=b)

    ref_ids = band_parsed[BAND_NAMES[0]][0]
    for b in BAND_NAMES[1:]:
        if band_parsed[b][0] != ref_ids:
            raise ValueError(f'Band {b!r} block IDs differ from {BAND_NAMES[0]!r}')

    top_hits = [
        sum(band_parsed[b][1][blk]['counts'][PRIMARY_THRESHOLD] for b in TOP_BANDS)
        for blk in ref_ids
    ]
    top_cpu = [
        sum(band_parsed[b][1][blk]['cpu_hours'] for b in TOP_BANDS)
        for blk in ref_ids
    ]
    bot_hits = [
        sum(band_parsed[b][1][blk]['counts'][PRIMARY_THRESHOLD] for b in BOTTOM_BANDS)
        for blk in ref_ids
    ]
    bot_cpu = [
        sum(band_parsed[b][1][blk]['cpu_hours'] for b in BOTTOM_BANDS)
        for blk in ref_ids
    ]

    boot = paired_block_bootstrap(top_hits, top_cpu, bot_hits, bot_cpu, seed=seed, draws=draws)
    l1o = _leave_one_pair_sensitivity(ref_ids, top_hits, top_cpu, bot_hits, bot_cpu)

    ctrl_summary = None
    if control_rows is not None:
        ctrl_summary = summarize_arm_blocks(
            control_rows, pair_key='block', expected_count=expected_pairs, label='7A_uniform_control'
        )

    passed = (not boot['inconclusive']) and (boot['lower_bound'] > 1.0)
    return {
        'pairs': len(ref_ids),
        'bands': band_summaries,
        'uniform_control': ctrl_summary,
        'top2_vs_bottom2': {
            **boot,
            'leave_one_pair_sensitivity': l1o,
        },
        'band_direction_passed': passed,
        'cannot_justify_extrapolation_alone': True,
    }


# ---- Phase 6: Reject audit & full-scan economic case --------------------------------------------

def _binom_upper_tail_prob(k: int, n: int, p: float) -> float:
    """Compute P(Binomial(n, p) <= k) stably in log-space without scipy."""
    if p <= 0.0:
        return 1.0
    if p >= 1.0:
        return 1.0 if k >= n else 0.0
    log_p = math.log(p)
    log_q = math.log1p(-p)
    log_nf = math.lgamma(n + 1)
    log_terms = [
        log_nf - math.lgamma(j + 1) - math.lgamma(n - j + 1) + j * log_p + (n - j) * log_q
        for j in range(k + 1)
    ]
    m = max(log_terms)
    return min(1.0, math.exp(m) * sum(math.exp(lt - m) for lt in log_terms))


def reject_audit_upper_bound(
    n_sampled: int,
    n_exceedances: int,
    *,
    total_rejected: int | None = None,
    confidence: float = 0.95,
) -> dict[str, object]:
    """One-sided Clopper-Pearson upper bound on first-pass reject miss fraction."""
    n = _nonneg_int(n_sampled, 'n_sampled')
    k = _nonneg_int(n_exceedances, 'n_exceedances')
    if n <= 0 or k > n:
        raise ValueError(f'Require 0 <= n_exceedances <= n_sampled and n_sampled > 0, got k={k}, n={n}')
    if not 0.5 <= confidence < 1.0:
        raise ValueError('confidence must be in [0.5, 1.0)')
    alpha = 1.0 - confidence

    if k == n:
        p_upper = 1.0
    elif k == 0:
        p_upper = 1.0 - (alpha ** (1.0 / n))
    else:
        lo, hi = k / n, 1.0
        for _ in range(80):
            mid = 0.5 * (lo + hi)
            if _binom_upper_tail_prob(k, n, mid) > alpha:
                lo = mid
            else:
                hi = mid
        p_upper = hi

    implied_misses = (p_upper * int(total_rejected)) if total_rejected is not None else None
    return {
        'n_sampled': n,
        'n_exceedances': k,
        'confidence': float(confidence),
        'upper_miss_fraction': p_upper,
        'total_rejected': total_rejected,
        'implied_max_misses': implied_misses,
        'establishes_global_top10_recall': False,
    }


def evaluate_scan_economics(
    *,
    pilot_result: Mapping[str, object],
    band_result: Mapping[str, object],
    qualification_gates: Mapping[str, bool],
    budget_b_cpu_hours: float,
    scan_cost_r_cpu_hours: float,
    lower_lift_vs_uniform: float,
    lower_lift_vs_inventory: float,
    capped_band_yield_ratio: float,
    break_even_gains: Sequence[float] = (1.25, 1.5, 2.0, 3.0),
    storage_capacity_ok: bool = True,
) -> dict[str, object]:
    """Evaluate Phase 6 full-scan gates and B / (B - R) economic hurdles."""
    B = _positive_finite(budget_b_cpu_hours, 'budget_b_cpu_hours')
    R = _positive_finite(scan_cost_r_cpu_hours, 'scan_cost_r_cpu_hours')
    g_uni = _nonneg_finite(lower_lift_vs_uniform, 'lower_lift_vs_uniform')
    g_inv = _nonneg_finite(lower_lift_vs_inventory, 'lower_lift_vs_inventory')
    cap_ratio = _nonneg_finite(capped_band_yield_ratio, 'capped_band_yield_ratio')

    required_tech = (
        'linux_qualification',
        'two_pass_speed_ge_100k',
        'two_pass_recall_ge_244_of_256',
        'storage_recovery',
    )
    missing_tech = [k for k in required_tech if k not in qualification_gates]
    if missing_tech:
        raise ValueError(f'Missing required qualification_gates keys: {missing_tech}')

    reasons: list[str] = []
    if not bool(pilot_result.get('pilot_screen_passed')):
        reasons.append('pilot 7A screen did not pass')
    if not bool(pilot_result.get('pilot_2x_safeguard_passed')):
        reasons.append('pilot >=2x point-yield safeguard did not pass')
    if not bool(band_result.get('band_direction_passed')):
        reasons.append('7A band direction check did not pass')
    for k in required_tech:
        if not bool(qualification_gates[k]):
            reasons.append(f'qualification gate {k!r} failed')
    if not bool(storage_capacity_ok):
        reasons.append('insufficient storage capacity')

    hurdle = (B / (B - R)) if B > R else math.inf
    if B <= R:
        reasons.append(f'budget B ({B:.3f}) <= scan cost R ({R:.3f})')

    # Never rely on unmeasured extreme-rank lift: cap vs uniform at observed fresh band support
    capped_g_uni = min(g_uni, cap_ratio)
    if capped_g_uni <= hurdle:
        reasons.append(f'capped lower yield vs uniform ({capped_g_uni:.4f}) <= hurdle ({hurdle:.4f})')
    if g_inv <= hurdle:
        reasons.append(f'lower yield vs best remaining pilot inventory ({g_inv:.4f}) <= hurdle ({hurdle:.4f})')

    break_even_budgets = {}
    for g in break_even_gains:
        gf = float(g)
        if gf <= 1.0:
            raise ValueError('break_even_gains must all exceed 1.0')
        break_even_budgets[str(g)] = R * gf / (gf - 1.0)

    return {
        'authorize_full_scan': len(reasons) == 0,
        'failure_reasons': reasons,
        'budget_b_cpu_hours': B,
        'scan_cost_r_cpu_hours': R,
        'required_hurdle_ratio': hurdle,
        'capped_lower_lift_vs_uniform': capped_g_uni,
        'lower_lift_vs_inventory': g_inv,
        'capped_band_yield_ratio': cap_ratio,
        'break_even_budgets_cpu_hours': break_even_budgets,
        'production_action': False,
    }


# ---- Phase 7B: Paired held-out pool policy analysis ---------------------------------------------

def analyze_heldout_pools(
    pool_rows: Sequence[Mapping[str, object]],
    *,
    expected_pools: int = HELDOUT_POOLS,
    min_ordinal: int = HELDOUT_MIN_ORDINAL,
    max_ordinal: int = HELDOUT_MAX_ORDINAL,
    ge600_resolved: bool = False,
    seed: int = BOOTSTRAP_SEED,
    draws: int = BOOTSTRAP_DRAWS,
) -> dict[str, object]:
    """Paired analysis of held-out Phase 7B pools across structural_rank, challenger, best_score.

    Each pool row contains:
    - `pool`: int pool ID
    - `integrity_ok`: bool (default True; False raises)
    - `shared_unique_cpu_hours`: actual CPU charged once for unique extended families in this pool
    - `shared_unique_evaluations`: actual unique continuation evaluations in this pool
    - `ordinals_start`, `ordinals_end`: verified to lie within [min_ordinal, max_ordinal)
    - `policies`: mapping policy_name -> {
          'incremental_hits_550', 'incremental_hits_600', 'incremental_cpu_hours',
          'prefix_hits_550', 'prefix_hits_600', 'prefix_cpu_hours',
          'picks': set/list of family IDs
      }
    - Optional `passed_over`: list of {'hits_550': int, 'evaluated': int, 'inclusion_prob': float}
    """
    if not isinstance(pool_rows, Sequence) or len(pool_rows) == 0:
        raise ValueError('pool_rows must be non-empty')

    seen_pools: set[int] = set()
    by_pool: dict[int, Mapping[str, object]] = {}
    total_unique_cpu = 0.0
    total_unique_evals = 0

    for idx, row in enumerate(pool_rows):
        if not bool(row.get('integrity_ok', True)):
            raise ValueError(f'Held-out pool row {idx} failed integrity check')
        pid = row.get('pool')
        if not _is_strict_int(pid):
            raise ValueError(f'Row {idx} missing integer pool ID')
        pid = int(pid)
        if pid in seen_pools:
            raise ValueError(f'Duplicate held-out pool={pid}')
        seen_pools.add(pid)

        # Leakage guard: strictly enforce [65,536, 1,048,576) continuation ordinals
        ord_a = row.get('ordinals_start', min_ordinal)
        ord_b = row.get('ordinals_end', max_ordinal)
        if not (_is_strict_int(ord_a) and _is_strict_int(ord_b)):
            raise ValueError(f'Pool {pid} ordinal bounds must be ints')
        if int(ord_a) < min_ordinal or int(ord_b) > max_ordinal or int(ord_a) >= int(ord_b):
            raise ValueError(
                f'Leakage guard: pool {pid} ordinals [{ord_a}, {ord_b}) outside [{min_ordinal}, {max_ordinal})'
            )

        total_unique_cpu += _positive_finite(row['shared_unique_cpu_hours'], f'pool {pid} shared_unique_cpu_hours')
        total_unique_evals += _nonneg_int(row.get('shared_unique_evaluations', 0), f'pool {pid} shared_unique_evaluations')

        policies = row.get('policies')
        if not isinstance(policies, Mapping) or any(p not in policies for p in POLICIES):
            raise ValueError(f'Pool {pid} missing required policies {POLICIES}')
        by_pool[pid] = row

    if expected_pools is not None and len(seen_pools) != expected_pools:
        raise ValueError(f'Expected {expected_pools} held-out pools, got {len(seen_pools)}')

    pool_ids = sorted(by_pool)

    # Extract per-policy incremental and whole-policy vectors
    inc_550: dict[str, list[int]] = {p: [] for p in POLICIES}
    inc_600: dict[str, list[int]] = {p: [] for p in POLICIES}
    inc_cpu: dict[str, list[float]] = {p: [] for p in POLICIES}
    whole_550: dict[str, list[int]] = {p: [] for p in POLICIES}
    whole_600: dict[str, list[int]] = {p: [] for p in POLICIES}
    whole_cpu: dict[str, list[float]] = {p: [] for p in POLICIES}

    disagreement_counts = {'challenger_vs_structural_rank': 0, 'best_score_vs_structural_rank': 0}
    disagree_hits = {
        'challenger_only_550': 0,
        'rank_only_vs_challenger_550': 0,
        'challenger_only_cpu': 0.0,
        'rank_only_vs_challenger_cpu': 0.0,
    }
    ipw_hits_550 = 0.0
    ipw_evals = 0.0
    ipw_count = 0

    for pid in pool_ids:
        row = by_pool[pid]
        pols = row['policies']
        for p in POLICIES:
            pd = pols[p]
            ih550 = _nonneg_int(pd['incremental_hits_550'], f'pool {pid} {p} incremental_hits_550')
            ih600 = _nonneg_int(pd['incremental_hits_600'], f'pool {pid} {p} incremental_hits_600')
            icpu = _positive_finite(pd['incremental_cpu_hours'], f'pool {pid} {p} incremental_cpu_hours')
            ph550 = _nonneg_int(pd.get('prefix_hits_550', 0), f'pool {pid} {p} prefix_hits_550')
            ph600 = _nonneg_int(pd.get('prefix_hits_600', 0), f'pool {pid} {p} prefix_hits_600')
            pcpu = _nonneg_finite(pd.get('prefix_cpu_hours', 0.0), f'pool {pid} {p} prefix_cpu_hours')
            inc_550[p].append(ih550)
            inc_600[p].append(ih600)
            inc_cpu[p].append(icpu)
            whole_550[p].append(ih550 + ph550)
            whole_600[p].append(ih600 + ph600)
            whole_cpu[p].append(icpu + pcpu)

        picks_rk = set(pols['structural_rank'].get('picks', ()))
        picks_ch = set(pols['challenger'].get('picks', ()))
        picks_bs = set(pols['best_score'].get('picks', ()))
        disagreement_counts['challenger_vs_structural_rank'] += len(picks_ch ^ picks_rk)
        disagreement_counts['best_score_vs_structural_rank'] += len(picks_bs ^ picks_rk)

        if 'disagreement_challenger_only_550' in row:
            disagree_hits['challenger_only_550'] += _nonneg_int(row['disagreement_challenger_only_550'], 'disagree ch 550')
            disagree_hits['rank_only_vs_challenger_550'] += _nonneg_int(row['disagreement_rank_only_550'], 'disagree rk 550')
            disagree_hits['challenger_only_cpu'] += _nonneg_finite(row.get('disagreement_challenger_only_cpu', 0.0), 'disagree ch cpu')
            disagree_hits['rank_only_vs_challenger_cpu'] += _nonneg_finite(row.get('disagreement_rank_only_cpu', 0.0), 'disagree rk cpu')

        for po in row.get('passed_over', ()):
            pi = float(po['inclusion_prob'])
            if not math.isfinite(pi) or pi <= 0.0 or pi > 1.0:
                raise ValueError(f'Pool {pid} passed_over invalid inclusion_prob={pi!r}')
            w = 1.0 / pi
            ipw_hits_550 += w * _nonneg_int(po['hits_550'], 'passed_over hits_550')
            ipw_evals += w * _nonneg_int(po['evaluated'], 'passed_over evaluated')
            ipw_count += 1

    policy_summaries = {}
    for p in POLICIES:
        tot_i550 = sum(inc_550[p])
        tot_icpu = sum(inc_cpu[p])
        tot_w550 = sum(whole_550[p])
        tot_wcpu = sum(whole_cpu[p])
        policy_summaries[p] = {
            'incremental_hits_550': tot_i550,
            'incremental_hits_600': sum(inc_600[p]),
            'incremental_cpu_hours': tot_icpu,
            'incremental_550_per_cpu_hour': tot_i550 / tot_icpu,
            'whole_hits_550': tot_w550,
            'whole_hits_600': sum(whole_600[p]),
            'whole_cpu_hours': tot_wcpu,
            'whole_550_per_cpu_hour': tot_w550 / tot_wcpu,
            'concentration_incremental_550': _concentration_summary(inc_550[p]),
        }

    def compare_pair(a: str, b: str) -> dict[str, object]:
        inc_boot = paired_block_bootstrap(inc_550[a], inc_cpu[a], inc_550[b], inc_cpu[b], seed=seed, draws=draws)
        whole_boot = paired_block_bootstrap(whole_550[a], whole_cpu[a], whole_550[b], whole_cpu[b], seed=seed, draws=draws)
        harm = _evaluate_ge600_harm(
            pool_ids, inc_600[a], inc_cpu[a], inc_600[b], inc_cpu[b], ge600_resolved=ge600_resolved, seed=seed, draws=draws
        )
        l1o = _leave_one_pair_sensitivity(pool_ids, inc_550[a], inc_cpu[a], inc_550[b], inc_cpu[b])
        return {
            'incremental': {**inc_boot, 'leave_one_pool_sensitivity': l1o},
            'whole_policy': whole_boot,
            'ge600_review': harm,
        }

    comparisons = {
        'challenger_vs_structural_rank': compare_pair('challenger', 'structural_rank'),
        'best_score_vs_structural_rank': compare_pair('best_score', 'structural_rank'),
        'challenger_vs_best_score': compare_pair('challenger', 'best_score'),
    }

    ch_vs_rk = comparisons['challenger_vs_structural_rank']
    challenger_beats_rank = (
        not ch_vs_rk['incremental']['inconclusive']
        and ch_vs_rk['incremental']['lower_bound'] > 1.0
        and not ch_vs_rk['ge600_review']['unresolved_decline_blocks']
    )

    return {
        'pools': len(pool_ids),
        'experiment_unique_cpu_hours': total_unique_cpu,
        'experiment_unique_evaluations': total_unique_evals,
        'policies': policy_summaries,
        'comparisons': comparisons,
        'disagreements': {
            **disagreement_counts,
            **disagree_hits,
        },
        'passed_over_ipw': {
            'rows': ipw_count,
            'weighted_hits_550': ipw_hits_550,
            'weighted_evaluated': ipw_evals,
            'rate_per_seed': (ipw_hits_550 / ipw_evals) if ipw_evals > 0.0 else None,
        },
        'challenger_beats_structural_rank': challenger_beats_rank,
        'production_action': False,
    }


# ---- Phase 8: Strategy recommendation & sample-size helper --------------------------------------

def poisson_required_events_per_arm(lift: float, *, z_alpha: float = 1.96, z_beta: float = 0.842) -> float:
    """Independent Poisson event-count approximation 2*(z_alpha + z_beta)^2 / log(lift)^2."""
    if lift <= 1.0:
        raise ValueError('lift must be > 1.0')
    return 2.0 * ((z_alpha + z_beta) ** 2) / (math.log(lift) ** 2)


def recommend_strategy(
    *,
    pilot_result: Mapping[str, object],
    band_result: Mapping[str, object] | None = None,
    scan_result: Mapping[str, object] | None = None,
    heldout_result: Mapping[str, object] | None = None,
    verified_record_found: bool = False,
    fixed_ten_evidence: Mapping[str, object] | None = None,
) -> dict[str, object]:
    """Synthesize Phase 8 strategy recommendation (0, 1, 2, or 3) with mandatory Phase 8 stop."""
    if verified_record_found:
        return {
            'recommended_strategy': 0,
            'strategy_name': 'Stop (verified >=766 goal achieved)',
            'strongest_alternative': 'Hold',
            'production_action': False,
            'requires_explicit_user_approval': True,
        }

    pilot_ok = bool(pilot_result.get('pilot_screen_passed'))
    pay_for_ranking = pilot_result.get('cost_questions', {}).get('did_pilot_pay_for_ranking', {})
    net_lb = pay_for_ranking.get('lower_bound')
    if not pilot_ok:
        return {
            'recommended_strategy': 0,
            'strategy_name': 'Uniform baseline (pilot screen failed or inconclusive)',
            'strongest_alternative': 'Hold / revisit ranking features',
            'production_action': False,
            'requires_explicit_user_approval': True,
        }

    if heldout_result and bool(heldout_result.get('challenger_beats_structural_rank')):
        return {
            'recommended_strategy': 3,
            'strategy_name': 'Progressive (bounded validation of cuts 512->32->10)',
            'strongest_alternative': 'Strategy 1 (Broad ranked)',
            'production_action': False,
            'requires_explicit_user_approval': True,
        }

    if fixed_ten_evidence and bool(fixed_ten_evidence.get('deep_beats_breadth')) and bool(
        fixed_ten_evidence.get('eligibility_proven')
    ):
        return {
            'recommended_strategy': 2,
            'strategy_name': 'Fixed ten',
            'strongest_alternative': 'Strategy 1 (Broad ranked)',
            'production_action': False,
            'requires_explicit_user_approval': True,
        }

    scan_ok = bool(scan_result and scan_result.get('authorize_full_scan'))
    if (net_lb is not None and net_lb > 1.0) or scan_ok:
        return {
            'recommended_strategy': 1,
            'strategy_name': 'Broad ranked',
            'strongest_alternative': 'Strategy 0 (Uniform) or Strategy 3 (Progressive) if bounded test passes',
            'production_action': False,
            'requires_explicit_user_approval': True,
        }

    return {
        'recommended_strategy': 0,
        'strategy_name': 'Uniform baseline (hold ranked production pending cost-inclusive payback)',
        'strongest_alternative': 'Strategy 1 (Broad ranked on matched breadth-vs-depth tranche)',
        'production_action': False,
        'requires_explicit_user_approval': True,
    }
