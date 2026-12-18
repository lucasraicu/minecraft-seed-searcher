"""Statistical checkpoint review for Phase 3 clustering runs."""
import math

import numpy as np

ARMS = ('b', 'w10', 'r10')
BASELINE_ARM = 'b'
CHALLENGERS = ('w10', 'r10')
BLOCK_RANGE = range(24)
SCHEDULED_SEEDS_PER_BLOCK = 8192000
THRESHOLDS = (550, 600, 625, 650, 700, 725, 750, 766)
PRIMARY_THRESHOLD = 550
LOWER_QUANTILE = 0.025
MIN_ADVANCE_RATIO = 1.25
MIN_ADVANCE_LOWER_BOUND = 1.0
REQUIRED_ROW_KEYS = frozenset({
    'block',
    'arm',
    'scheduled',
    'cpu_seconds',
    'wall_seconds',
    'scores',
    'structure_points',
})
_BOOTSTRAP_BATCH_SIZE = 50000


def _is_strict_int(value):
    return isinstance(value, (int, np.integer)) and not isinstance(value, bool)


def _positive_finite_float(value, field_name):
    if not isinstance(value, (int, float, np.integer, np.floating)) or isinstance(value, bool):
        raise ValueError(f'{field_name} must be a positive finite number')
    result = float(value)
    if not math.isfinite(result) or result <= 0.0:
        raise ValueError(f'{field_name} must be > 0 and finite')
    return result


def _validate_int_list(value, field_name):
    if not isinstance(value, list):
        raise ValueError(f'{field_name} must be a list of integers')
    out = []
    for item in value:
        if not _is_strict_int(item):
            raise ValueError(f'{field_name} elements must be integers')
        out.append(int(item))
    return out


def _validate_and_group_rows(rows):
    if not isinstance(rows, list) or not rows:
        raise ValueError('rows must be a non-empty list of dicts')

    by_block = {}
    for index, row in enumerate(rows):
        if not isinstance(row, dict):
            raise ValueError(f'row {index} must be a dict')
        missing = REQUIRED_ROW_KEYS - row.keys()
        if missing:
            raise ValueError(f'row {index} missing required keys: {sorted(missing)}')

        block = row['block']
        if not _is_strict_int(block) or int(block) not in BLOCK_RANGE:
            raise ValueError(f'row {index} block must be an int in 0..23')
        block = int(block)

        arm = row['arm']
        if not isinstance(arm, str) or arm not in ARMS:
            raise ValueError(f'row {index} arm must be one of {ARMS}')

        scheduled = row['scheduled']
        if not _is_strict_int(scheduled) or int(scheduled) != SCHEDULED_SEEDS_PER_BLOCK:
            raise ValueError(f'row {index} scheduled must be int {SCHEDULED_SEEDS_PER_BLOCK}')

        cpu_seconds = _positive_finite_float(row['cpu_seconds'], f'row {index} cpu_seconds')
        wall_seconds = _positive_finite_float(row['wall_seconds'], f'row {index} wall_seconds')
        scores = _validate_int_list(row['scores'], f'row {index} scores')
        structure_points = _validate_int_list(row['structure_points'], f'row {index} structure_points')
        if len(scores) != len(structure_points):
            raise ValueError(
                f'row {index} scores and structure_points must have equal length'
            )

        block_arms = by_block.setdefault(block, {})
        if arm in block_arms:
            raise ValueError(f'duplicate entry for block={block}, arm={arm!r}')

        block_arms[arm] = {
            'scheduled': int(scheduled),
            'cpu_seconds': cpu_seconds,
            'wall_seconds': wall_seconds,
            'scores': scores,
            'structure_points': structure_points,
        }

    block_ids = sorted(by_block)
    expected_arms = set(ARMS)
    for block in block_ids:
        present = set(by_block[block])
        if present != expected_arms:
            missing_arms = sorted(expected_arms - present)
            raise ValueError(f'incomplete triplet for block {block}: missing {missing_arms}')

    return block_ids, by_block


def _summarize_arm(arm, block_ids, by_block):
    total_scheduled = 0
    total_cpu_seconds = 0.0
    total_wall_seconds = 0.0
    hard_pass_count = 0
    structure_sum = 0
    threshold_counts = {t: 0 for t in THRESHOLDS}

    ge_primary_per_block = np.empty(len(block_ids), dtype=np.int64)
    cpu_hours_per_block = np.empty(len(block_ids), dtype=np.float64)

    for idx, block in enumerate(block_ids):
        entry = by_block[block][arm]
        total_scheduled += entry['scheduled']
        total_cpu_seconds += entry['cpu_seconds']
        total_wall_seconds += entry['wall_seconds']
        scores = entry['scores']
        hard_pass_count += len(scores)
        structure_sum += sum(entry['structure_points'])

        ge_primary = 0
        for score in scores:
            if score >= PRIMARY_THRESHOLD:
                ge_primary += 1
            for t in THRESHOLDS:
                if score >= t:
                    threshold_counts[t] += 1

        ge_primary_per_block[idx] = ge_primary
        cpu_hours_per_block[idx] = entry['cpu_seconds'] / 3600.0

    total_cpu_hours = total_cpu_seconds / 3600.0
    total_wall_hours = total_wall_seconds / 3600.0

    counts_json = {}
    per_cpu_hour_json = {}
    per_seed_json = {}
    for t in THRESHOLDS:
        key = str(t)
        c = int(threshold_counts[t])
        counts_json[key] = c
        per_cpu_hour_json[key] = float(c / total_cpu_hours)
        per_seed_json[key] = float(c / total_scheduled)

    mean_structure = (
        float(structure_sum / hard_pass_count) if hard_pass_count > 0 else None
    )

    summary = {
        'blocks': len(block_ids),
        'scheduled_seeds': int(total_scheduled),
        'cpu_seconds': float(total_cpu_seconds),
        'cpu_hours': float(total_cpu_hours),
        'wall_seconds': float(total_wall_seconds),
        'wall_hours': float(total_wall_hours),
        'avg_cpu_seconds_per_seed': float(total_cpu_seconds / total_scheduled),
        'avg_wall_seconds_per_seed': float(total_wall_seconds / total_scheduled),
        'hard_pass_count': int(hard_pass_count),
        'mean_structure_points': mean_structure,
        'counts': counts_json,
        'per_cpu_hour': per_cpu_hour_json,
        'per_seed': per_seed_json,
    }
    return summary, ge_primary_per_block, cpu_hours_per_block


def _bootstrap_paired_ratios(arm_vectors, n_blocks, *, seed, draws):
    rng = np.random.default_rng(seed)
    all_ratios = {c: np.empty(draws, dtype=np.float64) for c in CHALLENGERS}
    zero_baseline_draws = 0

    b_counts_vec, b_hours_vec = arm_vectors[BASELINE_ARM]

    offset = 0
    while offset < draws:
        batch = min(_BOOTSTRAP_BATCH_SIZE, draws - offset)
        idx = rng.integers(0, n_blocks, size=(batch, n_blocks))

        b_counts = b_counts_vec[idx].sum(axis=1)
        b_hours = b_hours_vec[idx].sum(axis=1)
        zero_mask = b_counts == 0
        nonzero_mask = ~zero_mask
        zero_baseline_draws += int(np.count_nonzero(zero_mask))

        b_rates = np.zeros(batch, dtype=np.float64)
        b_rates[nonzero_mask] = b_counts[nonzero_mask] / b_hours[nonzero_mask]

        for challenger in CHALLENGERS:
            c_counts_vec, c_hours_vec = arm_vectors[challenger]
            c_counts = c_counts_vec[idx].sum(axis=1)
            c_hours = c_hours_vec[idx].sum(axis=1)
            c_rates = c_counts / c_hours

            ratios = np.zeros(batch, dtype=np.float64)
            ratios[nonzero_mask] = c_rates[nonzero_mask] / b_rates[nonzero_mask]
            all_ratios[challenger][offset:offset + batch] = ratios

        offset += batch

    return all_ratios, zero_baseline_draws


def summarize(rows, *, seed=267003, draws=100000):
    """Compute Phase 3 statistical checkpoint summary across paired arm triplets."""
    if not _is_strict_int(seed) or int(seed) < 0:
        raise ValueError('seed must be a non-negative integer')
    if not _is_strict_int(draws) or int(draws) <= 0:
        raise ValueError('draws must be a positive integer')
    seed = int(seed)
    draws = int(draws)

    block_ids, by_block = _validate_and_group_rows(rows)
    n_blocks = len(block_ids)

    arms_summary = {}
    arm_vectors = {}
    for arm in ARMS:
        summary, counts_vec, hours_vec = _summarize_arm(arm, block_ids, by_block)
        arms_summary[arm] = summary
        arm_vectors[arm] = (counts_vec, hours_vec)

    all_ratios, zero_baseline_draws = _bootstrap_paired_ratios(
        arm_vectors, n_blocks, seed=seed, draws=draws
    )

    baseline = arms_summary[BASELINE_ARM]
    baseline_count = baseline['counts'][str(PRIMARY_THRESHOLD)]
    baseline_rate = baseline['per_cpu_hour'][str(PRIMARY_THRESHOLD)]
    baseline_mean_struct = baseline['mean_structure_points']
    zero_baseline_overall = baseline_count == 0

    comparisons = {}
    advancing_arms = []
    for challenger in CHALLENGERS:
        ch = arms_summary[challenger]
        ch_count = ch['counts'][str(PRIMARY_THRESHOLD)]
        ch_rate = ch['per_cpu_hour'][str(PRIMARY_THRESHOLD)]
        ch_mean_struct = ch['mean_structure_points']

        ratio = None if zero_baseline_overall else float(ch_rate / baseline_rate)
        lower_bound = float(np.quantile(all_ratios[challenger], LOWER_QUANTILE))

        if ch_mean_struct is not None and baseline_mean_struct is not None:
            mean_structure_shift = float(ch_mean_struct - baseline_mean_struct)
        else:
            mean_structure_shift = None

        advance = (
            not zero_baseline_overall
            and ratio is not None
            and ratio >= MIN_ADVANCE_RATIO
            and lower_bound > MIN_ADVANCE_LOWER_BOUND
            and mean_structure_shift is not None
            and mean_structure_shift > 0.0
        )
        if advance:
            advancing_arms.append(challenger)

        comparisons[challenger] = {
            'challenger': challenger,
            'baseline': BASELINE_ARM,
            'metric': '>=550_per_cpu_hour',
            'challenger_count_ge_550': int(ch_count),
            'baseline_count_ge_550': int(baseline_count),
            'challenger_per_cpu_hour': float(ch_rate),
            'baseline_per_cpu_hour': float(baseline_rate),
            'ratio': ratio,
            'lower_bound': lower_bound,
            'quantile': LOWER_QUANTILE,
            'zero_baseline_overall': zero_baseline_overall,
            'inconclusive': zero_baseline_overall,
            'zero_baseline_draws': int(zero_baseline_draws),
            'zero_baseline_draw_fraction': float(zero_baseline_draws / draws),
            'mean_structure_shift': mean_structure_shift,
            'advance_to_confirmation': bool(advance),
        }

    return {
        'blocks': block_ids,
        'triplet_count': n_blocks,
        'seed': seed,
        'draws': draws,
        'thresholds': list(THRESHOLDS),
        'alpha': LOWER_QUANTILE,
        'advancement_criteria': {
            'min_ratio': MIN_ADVANCE_RATIO,
            'min_lower_bound_exclusive': MIN_ADVANCE_LOWER_BOUND,
            'require_positive_mean_structure_shift': True,
            'require_conclusive_baseline': True,
        },
        'arms': arms_summary,
        'comparisons': comparisons,
        'advance_to_confirmation': bool(advancing_arms),
        'advancing_arms': advancing_arms,
        'production_action': False,
    }
