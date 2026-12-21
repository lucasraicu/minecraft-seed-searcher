"""Ranked campaign adapters, disjoint Phase 5/7A/7B rosters, parent-bound continuations, timing and debits."""
from contextlib import closing, contextmanager
import json
import math
import os
import random
import time
from types import SimpleNamespace
from pathlib import Path

import numpy as np

from . import batch, campaign as C, fresh, policy as P, rank_inventory as RI, rank_storage as RS, runs, sampling as S

PRESET_PILOT = 'ranked-pilot-2670-v1'
PRESET_7A = 'ranked-7a-2670-v1'
PRESET_7B_PREFIX = 'ranked-7b-prefix-2670-v1'
PRESET_7B_EXT = 'ranked-7b-ext-2670-v1'
RANKED_PRESETS = C.RANKED_PRESETS

PHASE5_VERIFICATION_CAP = 210_000
STAGE_VERIFICATION_CAP = 420_000
POLISH_CAP = 100
DEFAULT_PILOT_BANDS = ((257, 838), (839, 8388), (8389, 83886), (83887, 419430))


class RankedScheduleError(ValueError):
    pass


def collect_exclusions(root, *, include_fixtures=False, skip_run_ids=()):
    """Collect whole-family exclusions and permutation intervals under `root` plus exposure.json.gz.

    Uses batch.exclusions (narrow LIVE_PRESETS allowlist) so legacy and ranked reservations stay unified.
    """
    return batch.exclusions(root, include_fixtures=include_fixtures, skip_run_ids=skip_run_ids)


def _select_with_perm_filter(candidates, need, slot_key, start_ord, depth, compiled_perms, *, extra_exclude=()):
    """Select `need` families in frozen `candidates` order, refilling on archived permutation overlap."""
    excl = set(extra_exclude)
    chosen, replaced = [], []
    for low in candidates:
        low_i = int(low) & S.M32
        if low_i in excl:
            continue
        h, d = C.family_schedule(slot_key, low_i)
        if compiled_perms[0] is not None and fresh.interval_hits_permutations(
            low_i, h, d, start_ord, start_ord + depth, compiled=compiled_perms
        ):
            replaced.append(low_i)
            continue
        chosen.append({'low32': low_i, 'offset': h, 'stride': d})
        if len(chosen) == need:
            return chosen, replaced
    raise RankedScheduleError(f'Shortfall: needed {need} eligible families, found {len(chosen)}')


def plan_pilot_blocks(
    score_fn,
    *,
    start=RI.PILOT_SCAN_START,
    n_blocks=32,
    block_size=RI.DEFAULT_BLOCK_SIZE,
    picks_per_block=256,
    depth=8192,
    pass_fraction=0.05,
    key=RI.DEFAULT_KEY,
    draw_key=267005,
    slot_key=267051,
    excluded=(),
    permutations=(),
    variant='base',
    origin=-976,
    threads=1,
    allow_reference_range=False,
):
    """Build 32 disjoint pilot blocks: 256 score-blind controls + 256 non-control ranked picks per block."""
    if not allow_reference_range and start < RI.PILOT_SCAN_START:
        raise RankedScheduleError(f'Pilot scan must start at >= {RI.PILOT_SCAN_START} (2^24)')
    if n_blocks <= 0 or picks_per_block <= 0 or block_size < 2 * picks_per_block:
        raise RankedScheduleError('Invalid pilot block dimensions')
    compiled = fresh.compile_permutations(permutations)
    current_excluded = {int(x) & S.M32 for x in excluded}
    cursor = int(start)
    blocks = []

    for b in range(n_blocks):
        blk_start = cursor
        lows, cursor, skipped = fresh.scan_block(key, block_size, current_excluded, start=cursor)


        # 1. Score-blind uniform controls first (independent control_hash order).
        hashes = S.control_hashes(draw_key ^ b, lows)
        ctrl_order = lows[np.lexsort((lows.astype(np.uint64), hashes))]
        ctrl_units, ctrl_repl = _select_with_perm_filter(
            ctrl_order, picks_per_block, slot_key ^ b, 0, depth, compiled
        )
        ctrl_set = {u['low32'] for u in ctrl_units}

        # 2. Two-pass ranking on the block without expanding every candidate into upper halves.
        prelim_keys, _ = RI._invoke_score(
            score_fn, lows, detailed=False, threads=threads, origin=origin, variant=variant, diagnostics=False
        )
        keep_n = max(picks_per_block, math.ceil(len(lows) * pass_fraction))
        sel_idx, sel_info = RS.select_original_keys(lows, prelim_keys, keep_n)
        surv_lows = lows[sel_idx]
        det_keys, _ = RI._invoke_score(
            score_fn, surv_lows, detailed=True, threads=threads, origin=origin, variant=variant, diagnostics=False
        )
        rank_idx, det_info = RS.select_original_keys(surv_lows, det_keys, len(surv_lows))
        ordered_surv_lows = surv_lows[rank_idx].tolist()
        ordered_det_keys = det_keys[rank_idx].tolist()
        key_by_low = dict(zip(ordered_surv_lows, ordered_det_keys))

        ranked_units, ranked_repl = _select_with_perm_filter(
            ordered_surv_lows, picks_per_block, slot_key ^ b, 0, depth, compiled, extra_exclude=ctrl_set
        )
        for rank_1, u in enumerate(ranked_units, 1):
            u['kind'] = 'family'
            u['detailed_key'] = int(key_by_low[u['low32']])
            u['labels'] = [{'arm': 'ranked', 'block': b, 'block_rank': rank_1,
                            'detailed_key': u['detailed_key']}]
        for rank_1, u in enumerate(ctrl_units, 1):
            u['kind'] = 'family'
            u['labels'] = [{'arm': 'control', 'block': b, 'control_rank': rank_1}]

        order = ['ranked', 'control'] if b % 2 == 0 else ['control', 'ranked']
        blocks.append({
            'block': b,
            'scan_start': blk_start,
            'scan_end': cursor,
            'skipped_excluded': skipped,
            'block_size': int(block_size),
            'shortlist_digest': P.digest(ordered_surv_lows),
            'shortlist_count': len(ordered_surv_lows),
            'shortlist_keys': {str(l): int(k) for l, k in zip(ordered_surv_lows, ordered_det_keys)},
            'order': order,
            'control_replacements': ctrl_repl,
            'ranked_replacements': ranked_repl,
            'pass1_boundary_key': sel_info['boundary_key'],
            'pass2_boundary_key': det_info['boundary_key'],
            'units': {'ranked': ranked_units, 'control': ctrl_units},
        })

    plan = {
        'schema': 'ranked-pilot-plan-v1',
        'preset': PRESET_PILOT,
        'key': str(int(key)),
        'draw_key': str(int(draw_key)),
        'slot_key': str(int(slot_key)),
        'start': int(start),
        'end': int(cursor),
        'n_blocks': n_blocks,
        'block_size': int(block_size),
        'picks_per_block': int(picks_per_block),
        'depth': int(depth),
        'pass_fraction': float(pass_fraction),
        'variant': variant,
        'origin': int(origin),
        'exclusions_digest': P.digest(sorted(current_excluded)),
        'excluded': sorted(current_excluded),
        'blocks': blocks,
    }
    plan['digest'] = P.digest({k: v for k, v in plan.items() if k != 'digest'})
    return plan


def validate_pilot_plan(plan, *, excluded=(), permutations=()):
    """Verify disjointness across all blocks/arms and against excluded/permutations."""
    if plan.get('digest') != P.digest({k: v for k, v in plan.items() if k != 'digest'}):
        raise RankedScheduleError('Pilot plan digest mismatch')
    excl = {int(x) & S.M32 for x in excluded}
    compiled = fresh.compile_permutations(permutations)
    depth = int(plan['depth'])
    seen = set()
    first_counts = {'ranked': 0, 'control': 0}
    if (len(plan['blocks']) != plan['n_blocks'] or depth <= 0 or
            plan['exclusions_digest'] != P.digest(sorted(excl)) or plan['excluded'] != sorted(excl)):
        raise RankedScheduleError('Pilot dimensions or frozen exclusions changed')
    cursor = plan['start']
    for index, b in enumerate(plan['blocks']):
        expected_order = ['ranked', 'control'][::1 if index % 2 == 0 else -1]
        if (b['block'] != index or b['order'] != expected_order or b['scan_start'] != cursor or
                b['block_size'] != plan['block_size'] or
                b['scan_end'] != cursor + b['block_size'] + b['skipped_excluded']):
            raise RankedScheduleError('Invalid pilot block boundaries or order')
        cursor = b['scan_end']
        first_counts[b['order'][0]] += 1
        for arm in ('ranked', 'control'):
            if len(b['units'][arm]) != plan['picks_per_block']:
                raise RankedScheduleError('Invalid pilot arm size')
            for u in b['units'][arm]:
                low = int(u['low32'])
                if not 0 <= low <= S.M32 or (u['offset'], u['stride']) != C.family_schedule(
                        int(plan['slot_key']) ^ index, low):
                    raise RankedScheduleError('Pilot schedule drift')
                if low in seen:
                    raise RankedScheduleError(f'Duplicate family {low} across pilot plan')
                if low in excl:
                    raise RankedScheduleError(f'Family {low} overlaps external exclusions')
                if compiled[0] is not None and fresh.interval_hits_permutations(
                    low, u['offset'], u['stride'], 0, depth, compiled=compiled
                ):
                    raise RankedScheduleError(f'Family {low} overlaps archived permutation')
                seen.add(low)
    if cursor != plan['end']:
        raise RankedScheduleError('Invalid pilot end cursor')
    if len(plan['blocks']) % 2 == 0 and first_counts['ranked'] != first_counts['control']:
        raise RankedScheduleError('Pilot arm alternation is not balanced')
    return {'ok': True, 'total_families_per_arm': len(seen) // 2, 'alternation': first_counts}


def create_pilot_campaigns(
    pilot_plan,
    *,
    ranked_run_id,
    control_run_id,
    evaluator,
    root=runs.RUNS_ROOT,
    fixture=None,
    include_fixtures=False,
    hook=None,
):
    """Under writer lock, validate both disjoint schedules and create both arm campaigns (or recover missing arm)."""
    root = runs.check_root(root)
    root.mkdir(parents=True, exist_ok=True)
    hook = hook or (lambda name: None)
    depth = int(pilot_plan['depth'])
    key = int(pilot_plan['key'])

    def arm_units(arm):
        out = []
        for b in pilot_plan['blocks']:
            for u in b['units'][arm]:
                out.append({'kind': 'family', 'low32': u['low32'], 'offset': u['offset'],
                            'stride': u['stride'], 'labels': u['labels']})
        return out

    with runs.writer_lock(root):
        r_path = runs.run_path(ranked_run_id, root)
        c_path = runs.run_path(control_run_id, root)
        r_exists = r_path.exists()
        c_exists = c_path.exists()
        skip_ids = []
        if r_exists:
            skip_ids.append(ranked_run_id)
        if c_exists:
            skip_ids.append(control_run_id)

        excluded, perms = collect_exclusions(root, include_fixtures=include_fixtures, skip_run_ids=skip_ids)
        validate_pilot_plan(pilot_plan, excluded=excluded, permutations=perms)

        def verify_existing(path, arm):
            with C.Campaign(path, None) as c:
                if c.identity.get('preset') != PRESET_PILOT:
                    raise RankedScheduleError(f'{path.name}: unexpected preset {c.identity.get("preset")}')
                if c.identity.get('source', {}).get('plan_digest') != pilot_plan['digest']:
                    raise RankedScheduleError(f'{path.name}: plan digest mismatch')
                expected_u = arm_units(arm)
                actual_u = [{'kind': u['kind'], 'low32': u['low32'], 'offset': u['offset'],
                             'stride': u['stride'], 'labels': u['labels']}
                            for _, u in sorted(c.units.items())]
                if actual_u != expected_u:
                    raise RankedScheduleError(f'{path.name}: stored units differ from pilot plan')

        if r_exists:
            verify_existing(r_path, 'ranked')
        if c_exists:
            verify_existing(c_path, 'control')

        created = []
        for arm, rid, exists, p in (('ranked', ranked_run_id, r_exists, r_path),
                                    ('control', control_run_id, c_exists, c_path)):
            if exists:
                continue
            units = arm_units(arm)
            src = {
                'phase': 'phase5',
                'arm': arm,
                'plan_digest': pilot_plan['digest'],
                'n_blocks': pilot_plan['n_blocks'],
                'picks_per_block': pilot_plan['picks_per_block'],
                'fixture': bool(fixture or evaluator.identity.get('synthetic')),
            }
            created_path = C.create(
                rid, preset=PRESET_PILOT, units=units, source=src, evaluator=evaluator, key=key,
                root=root, fixture=fixture, rounds=[(len(units), 0, depth)], explicit_ok=True,
            )
            created.append(str(created_path))
            hook(f'after_create_{arm}')
        return {'ranked_path': r_path, 'control_path': c_path, 'created': created}


def run_pilot_block(
    pilot_plan,
    block_idx,
    *,
    ranked_path,
    control_path,
    evaluator,
    workers=1,
    timing_recorder=None,
    stop=lambda: False,
):
    """Run one pilot block in its counterbalanced arm order, pausing cleanly at the block boundary."""
    root = Path(ranked_path).parent
    if (Path(control_path).parent != root or not 0 <= block_idx < pilot_plan['n_blocks']
            or P.digest({k: v for k, v in pilot_plan.items() if k != 'digest'}) != pilot_plan['digest']):
        raise RankedScheduleError('Invalid pilot pair, block or digest')
    with runs.writer_lock(root):
        return _run_locked(pilot_plan, block_idx, ranked_path, control_path, evaluator, workers, timing_recorder, stop)


def _run_locked(pilot_plan, block_idx, ranked_path, control_path, evaluator, workers, timing_recorder, stop):
    block = pilot_plan['blocks'][block_idx]
    n_blocks = pilot_plan['n_blocks']
    picks = pilot_plan['picks_per_block']
    depth = pilot_plan['depth']
    is_last = block_idx == n_blocks - 1
    target_end_seeds = (block_idx + 1) * picks * depth
    paths = {'ranked': Path(ranked_path), 'control': Path(control_path)}
    results = {}

    for arm, path in paths.items():
        with C.Campaign(path, evaluator) as c:
            src = c.identity['source']
            done = c.conn.execute('SELECT COALESCE(SUM(inputs), 0) FROM receipts').fetchone()[0]
            if (src.get('arm') != arm or src.get('plan_digest') != pilot_plan['digest']
                    or not target_end_seeds - picks * depth <= done <= target_end_seeds):
                raise RankedScheduleError('Pilot pair mismatch or skipped boundary')
    for arm in block['order']:
        cpath = paths[arm]
        with C.Campaign(cpath, evaluator) as c:
            evaluated = c.conn.execute('SELECT COALESCE(SUM(inputs), 0) FROM receipts').fetchone()[0]
            remaining_for_block = target_end_seeds - evaluated
            if remaining_for_block <= 0:
                results[arm] = 'already_at_boundary'
                continue
            limit = None if is_last else remaining_for_block
            if timing_recorder is not None:
                with timing_recorder.window(cpath.name, 'phase5', f'block_{block_idx}', arm, is_shared=True):
                    state = c.run(workers=workers, stop=stop, limit=limit)
            else:
                state = c.run(workers=workers, stop=stop, limit=limit)
            results[arm] = state
            if c.conn.execute('SELECT COALESCE(SUM(inputs), 0) FROM receipts').fetchone()[0] != target_end_seeds:
                break
    return results


# ---- Phase 7A: Band-learning roster -----------------------------------------------------------
def plan_7a_roster(
    pilot_plan,
    *,
    per_group=30,
    bands=DEFAULT_PILOT_BANDS,
    depth=65536,
    draw_key=267070,
    slot_key=267071,
    excluded=(),
    permutations=(),
):
    """Sample 30 uniform controls + 30 per rank band per pilot block from unused pilot families before outcomes."""
    if len(bands) != 4:
        raise RankedScheduleError('Phase 7A requires exactly 4 rank bands')
    for i, (lo, hi) in enumerate(bands):
        if lo < 1 or hi < lo or (i > 0 and lo <= bands[i - 1][1]):
            raise RankedScheduleError(f'Invalid or overlapping band bounds {bands}')
    last_hi = bands[-1][1]
    max_within_5pct = math.ceil(pilot_plan['block_size'] * 0.05)
    if last_hi > max_within_5pct:
        raise RankedScheduleError(f'Last band upper bound {last_hi} exceeds 5% retention limit {max_within_5pct}')

    excl = {int(x) & S.M32 for x in excluded}
    for b in pilot_plan['blocks']:
        for arm in ('ranked', 'control'):
            excl.update(u['low32'] for u in b['units'][arm])
    compiled = fresh.compile_permutations(permutations)

    units = []
    block_records = []
    for b in pilot_plan['blocks']:
        b_idx = b['block']
        shortlist = sorted(map(int, b['shortlist_keys']), key=lambda x: (-b['shortlist_keys'][str(x)], x))
        if P.digest(shortlist) != b['shortlist_digest']:
            raise RankedScheduleError('Shortlist digest mismatch')
        # Build eligible pool in shortlist order (1-indexed original detailed ranks).
        # Note: shortlist is already ordered by detailed_key desc, low32 asc.
        unused_ranked = [(rank1, low) for rank1, low in enumerate(shortlist, 1) if low not in excl]
        # Draw from all unused pilot families, including pass-one rejects.
        original, end, _ = fresh.scan_block(int(pilot_plan['key']), b['block_size'],
                                            pilot_plan['excluded'], start=b['scan_start'])
        if end != b['scan_end'] or P.digest(pilot_plan['excluded']) != pilot_plan['exclusions_digest']:
            raise RankedScheduleError('Pilot universe drift')
        unused_lows = original[~np.isin(original, np.fromiter(excl, dtype=np.uint32))]
        if len(unused_lows) < per_group:
            raise RankedScheduleError(f'Block {b_idx} shortfall for 7A controls')

        # 1. Uniform controls first.
        hashes = S.control_hashes(draw_key ^ b_idx, unused_lows)
        ctrl_order = unused_lows[np.lexsort((unused_lows.astype(np.uint64), hashes))]
        ctrl_units, _ = _select_with_perm_filter(ctrl_order, per_group, slot_key ^ b_idx, 0, depth, compiled)
        ctrl_set = {u['low32'] for u in ctrl_units}
        excl.update(ctrl_set)

        p_ctrl = per_group / len(unused_lows)
        for idx_c, u in enumerate(ctrl_units, 1):
            units.append({
                'kind': 'family',
                'low32': u['low32'],
                'offset': u['offset'],
                'stride': u['stride'],
                'labels': [{'phase': '7A', 'block': b_idx, 'stratum': 'control', 'rank': idx_c,
                            'inclusion_prob': p_ctrl, 'joint_prob': p_ctrl}],
            })

        # 2. Four fixed rank bands without replacement (excluding chosen controls).
        rng = random.Random(draw_key ^ (b_idx * 1009 + 7))
        band_meta = []
        for band_idx, (lo_r, hi_r) in enumerate(bands, 1):
            eligible_in_band = [(r1, low) for r1, low in unused_ranked if lo_r <= r1 <= hi_r and low not in excl]
            if len(eligible_in_band) < per_group:
                raise RankedScheduleError(
                    f'Block {b_idx} band {band_idx} [{lo_r}, {hi_r}] shortfall: {len(eligible_in_band)} < {per_group}'
                )
            # Filter against permutations in a deterministic shuffled order so there's no shortfall bias.
            shuffled = list(eligible_in_band)
            rng.shuffle(shuffled)
            picked, _ = _select_with_perm_filter(
                [low for _, low in shuffled], per_group, slot_key ^ b_idx ^ (band_idx << 16), 0, depth, compiled
            )
            rank_lookup = dict((low, r1) for r1, low in eligible_in_band)
            p_band = per_group / len(eligible_in_band)
            p_joint = p_band * (1.0 - p_ctrl)
            for u in picked:
                low = u['low32']
                excl.add(low)
                r1 = rank_lookup[low]
                units.append({
                    'kind': 'family',
                    'low32': low,
                    'offset': u['offset'],
                    'stride': u['stride'],
                    'labels': [{'phase': '7A', 'block': b_idx, 'stratum': f'band_{band_idx}',
                                'orig_rank': r1, 'detailed_key': b['shortlist_keys'][str(low)],
                                'inclusion_prob': p_band, 'joint_prob': p_joint}],
                })
            band_meta.append({'band': band_idx, 'bounds': [lo_r, hi_r], 'eligible': len(eligible_in_band),
                              'picked': per_group, 'inclusion_prob': p_band, 'joint_prob': p_joint})
        block_records.append({'block': b_idx, 'control_eligible': len(unused_lows), 'bands': band_meta})

    roster = {
        'schema': 'ranked-7a-roster-v1',
        'preset': PRESET_7A,
        'depth': int(depth),
        'per_group': int(per_group),
        'bands': [list(x) for x in bands],
        'pilot_plan_digest': pilot_plan['digest'],
        'units': units,
        'blocks': block_records,
    }
    roster['digest'] = P.digest({k: v for k, v in roster.items() if k != 'digest'})
    return roster


def create_7a_campaign(roster, *, run_id, evaluator, key=RI.DEFAULT_KEY, root=runs.RUNS_ROOT,
                       fixture=None, include_fixtures=False):
    root = runs.check_root(root)
    root.mkdir(parents=True, exist_ok=True)
    with runs.writer_lock(root):
        excluded, perms = collect_exclusions(root, include_fixtures=include_fixtures)
        compiled = fresh.compile_permutations(perms)
        depth = int(roster['depth'])
        for u in roster['units']:
            if u['low32'] in excluded:
                raise RankedScheduleError(f'7A unit {u["low32"]} already reserved/excluded')
            if compiled[0] is not None and fresh.interval_hits_permutations(
                u['low32'], u['offset'], u['stride'], 0, depth, compiled=compiled
            ):
                raise RankedScheduleError(f'7A unit {u["low32"]} hits archived permutation')
        src = {'phase': 'phase7A', 'roster_digest': roster['digest'],
               'pilot_plan_digest': roster['pilot_plan_digest'],
               'fixture': bool(fixture or evaluator.identity.get('synthetic'))}
        return C.create(
            run_id, preset=PRESET_7A, units=roster['units'], source=src, evaluator=evaluator, key=key,
            root=root, fixture=fixture, rounds=[(len(roster['units']), 0, depth)], explicit_ok=True,
        )


# ---- Phase 7B: Disjoint test pools and exact parent-bound continuations -----------------------
def plan_7b_prefixes(
    ranked_pool,
    *,
    control_pool,
    n_pools=32,
    controls_per_pool=10,
    top_per_pool=16,
    mid_per_pool=80,
    top_pool_size=512,
    mid_end=16384,
    depth=65536,
    draw_key=267072,
    slot_key=267073,
    excluded=(),
    permutations=(),
    pass1_reject_set=(),
):
    """Build 32 disjoint Phase 7B prefix pools from eligible ranked and control families."""
    excl = {int(x) & S.M32 for x in excluded}
    compiled = fresh.compile_permutations(permutations)
    reject_set = {int(x) & S.M32 for x in pass1_reject_set}

    # Precheck the complete potential interval before any prefix exposure.
    maximum_depth = max(depth, 1 << 20)
    # 1. Sample controls first without reference to rank.
    rng = random.Random(draw_key)
    ctrl_candidates = [int(x) & S.M32 for x in control_pool if (int(x) & S.M32) not in excl]
    if len(set(ctrl_candidates)) != len(ctrl_candidates):
        raise RankedScheduleError('Duplicate control candidates')
    rng.shuffle(ctrl_candidates)
    total_ctrl = n_pools * controls_per_pool
    ctrl_units, _ = _select_with_perm_filter(ctrl_candidates, total_ctrl, slot_key, 0, maximum_depth, compiled)
    excl.update(u['low32'] for u in ctrl_units)

    # 2. Eligible ranked pool (tuples or dicts of (low32, detailed_key)).
    elig_ranked = []
    for item in ranked_pool:
        low, dk = (item['low32'], item['detailed_key']) if isinstance(item, dict) else item
        low_i = int(low) & S.M32
        if low_i not in excl:
            elig_ranked.append((low_i, int(dk)))
    if len(dict(elig_ranked)) != len(elig_ranked):
        raise RankedScheduleError('Duplicate ranked candidates')
    elig_ranked.sort(key=lambda t: (-t[1], t[0]))

    need_top = n_pools * top_per_pool
    need_mid = n_pools * mid_per_pool
    if len(elig_ranked) < need_top + need_mid:
        raise RankedScheduleError(f'Phase 7B shortfall: {len(elig_ranked)} < {need_top + need_mid}')

    top_slice = list(elig_ranked[:top_pool_size])
    mid_slice = list(elig_ranked[top_pool_size:mid_end])
    if len(top_slice) < need_top or len(mid_slice) < need_mid:
        raise RankedScheduleError('Phase 7B top or mid stratum shortfall')
    rng.shuffle(top_slice)
    rng.shuffle(mid_slice)

    top_units, _ = _select_with_perm_filter(
        [l for l, _ in top_slice], need_top, slot_key ^ 1, 0, maximum_depth, compiled
    )
    mid_units, _ = _select_with_perm_filter(
        [l for l, _ in mid_slice], need_mid, slot_key ^ 2, 0, maximum_depth, compiled,
        extra_exclude={u['low32'] for u in top_units}
    )
    dk_map = dict(elig_ranked)

    units = []
    pools_meta = []
    for p_idx in range(n_pools):
        p_ctrls = ctrl_units[p_idx * controls_per_pool:(p_idx + 1) * controls_per_pool]
        p_tops = top_units[p_idx * top_per_pool:(p_idx + 1) * top_per_pool]
        p_mids = mid_units[p_idx * mid_per_pool:(p_idx + 1) * mid_per_pool]
        p_ctrl_prob = controls_per_pool / len(ctrl_candidates)
        p_top_prob = top_per_pool / len(top_slice)
        p_mid_prob = mid_per_pool / len(mid_slice)
        for u in p_ctrls:
            units.append({
                'kind': 'family', 'low32': u['low32'], 'offset': u['offset'], 'stride': u['stride'],
                'labels': [{'phase': '7B-prefix', 'pool': p_idx, 'stratum': 'control',
                            'inclusion_prob': p_ctrl_prob, 'pass1_reject': u['low32'] in reject_set}],
            })
        for stratum, grp, prob in (('top', p_tops, p_top_prob), ('mid', p_mids, p_mid_prob)):
            for u in grp:
                units.append({
                    'kind': 'family', 'low32': u['low32'], 'offset': u['offset'], 'stride': u['stride'],
                    'labels': [{'phase': '7B-prefix', 'pool': p_idx, 'stratum': stratum,
                                'detailed_key': dk_map[u['low32']], 'inclusion_prob': prob}],
                })
        pools_meta.append({'pool': p_idx, 'controls': len(p_ctrls), 'top': len(p_tops), 'mid': len(p_mids)})

    roster = {
        'schema': 'ranked-7b-prefix-roster-v1',
        'preset': PRESET_7B_PREFIX,
        'n_pools': n_pools,
        'depth': int(depth),
        'controls_per_pool': controls_per_pool,
        'top_per_pool': top_per_pool,
        'mid_per_pool': mid_per_pool,
        'pools': pools_meta,
        'units': units,
    }
    roster['digest'] = P.digest({k: v for k, v in roster.items() if k != 'digest'})
    return roster


def create_7b_prefix_campaign(roster, *, run_id, evaluator, key=RI.DEFAULT_KEY, root=runs.RUNS_ROOT,
                              fixture=None, include_fixtures=False):
    root = runs.check_root(root)
    root.mkdir(parents=True, exist_ok=True)
    with runs.writer_lock(root):
        excluded, perms = collect_exclusions(root, include_fixtures=include_fixtures)
        compiled = fresh.compile_permutations(perms)
        depth = int(roster['depth'])
        for u in roster['units']:
            if u['low32'] in excluded:
                raise RankedScheduleError(f'7B prefix unit {u["low32"]} already reserved/excluded')
            if compiled[0] is not None and fresh.interval_hits_permutations(
                u['low32'], u['offset'], u['stride'], 0, depth, compiled=compiled
            ):
                raise RankedScheduleError(f'7B prefix unit {u["low32"]} hits archived permutation')
        src = {'phase': 'phase7B-prefix', 'roster_digest': roster['digest'],
               'fixture': bool(fixture or evaluator.identity.get('synthetic'))}
        return C.create(
            run_id, preset=PRESET_7B_PREFIX, units=roster['units'], source=src, evaluator=evaluator, key=key,
            root=root, fixture=fixture, rounds=[(len(roster['units']), 0, depth)], explicit_ok=True,
        )


def pick_7b_continuations(
    prefix_campaign_path,
    *,
    challenger_fn,
    k_per_policy=4,
    target_ranked_ext=14,
    controls_ext=2,
    draw_key=267074,
):
    """Freeze Phase 7B continuation picks from a completed & verified prefix campaign."""
    prefix_campaign_path = Path(prefix_campaign_path)
    if not (prefix_campaign_path / 'finished.json').is_file():
        raise RankedScheduleError('Cannot pick 7B continuations before prefix verification (finished.json) completes')

    with closing(C.connect(prefix_campaign_path / 'campaign.sqlite', readonly=True)) as conn:
        m = C.meta(conn)
        if m.get('status') != 'complete':
            raise RankedScheduleError('Prefix campaign status is not complete')
        ident = json.loads(m['identity'])
        if ident.get('preset') != PRESET_7B_PREFIX:
            raise RankedScheduleError('Parent campaign must have preset ranked-7b-prefix-2670-v1')
        units = {
            pos: {'pos': pos, 'low32': low32, 'offset': offset, 'stride': stride, 'labels': json.loads(lb)}
            for pos, _k, low32, offset, stride, _rk, lb in conn.execute('SELECT * FROM units ORDER BY pos')
        }
        rnd_end = ident['rounds'][0][2]
        pools = {}
        for pos, u in units.items():
            lb = u['labels'][0]
            p_idx = lb['pool']
            pools.setdefault(p_idx, {'control': [], 'ranked': []})
            row_m = C.metrics(conn, pos, u['low32'], 1)
            item = {
                'pos': pos,
                'low32': u['low32'],
                'offset': u['offset'],
                'stride': u['stride'],
                'stratum': lb['stratum'],
                'detailed_key': lb.get('detailed_key'),
                'metrics': row_m,
                'challenger_score': None,
            }
            if lb['stratum'] == 'control':
                pools[p_idx]['control'].append(item)
            else:
                pools[p_idx]['ranked'].append(item)

    rng = random.Random(draw_key)
    selected_units = []
    pool_summaries = []
    for p_idx in sorted(pools):
        grp = pools[p_idx]
        ranked_items = grp['ranked']
        ctrl_items = grp['control']
        if len(ctrl_items) < controls_ext or len(ranked_items) < target_ranked_ext:
            raise RankedScheduleError(f'Pool {p_idx} has insufficient items for continuation picks')

        # 1. Structural rank order
        by_struct = sorted(ranked_items, key=lambda x: (-x['detailed_key'], x['low32']))[:k_per_policy]
        # 2. Challenger order (injected model_fn)
        ch_scores = challenger_fn(ranked_items)
        for item in ranked_items:
            item['challenger_score'] = float(ch_scores[item['pos']])
        by_challenger = sorted(ranked_items, key=lambda x: (-x['challenger_score'], x['low32']))[:k_per_policy]
        # 3. Existing best-score order (campaign.promotion_key)
        by_best = sorted(ranked_items, key=lambda x: C.promotion_key(x['metrics']))[:k_per_policy]

        policy_sets = {
            'structural': [x['pos'] for x in by_struct],
            'challenger': [x['pos'] for x in by_challenger],
            'best_score': [x['pos'] for x in by_best],
        }
        union_pos = set(policy_sets['structural']) | set(policy_sets['challenger']) | set(policy_sets['best_score'])
        passed_over = [x for x in ranked_items if x['pos'] not in union_pos]
        need_passed = max(0, target_ranked_ext - len(union_pos))
        if len(passed_over) < need_passed:
            raise RankedScheduleError(f'Pool {p_idx} insufficient passed-over ranked families')
        chosen_passed = rng.sample(passed_over, need_passed)
        passed_prob = need_passed / len(passed_over) if passed_over else 1.0
        chosen_ctrls = rng.sample(ctrl_items, controls_ext)
        ctrl_prob = controls_ext / len(ctrl_items)

        by_pos = {x['pos']: x for x in ranked_items}
        for pos in sorted(union_pos):
            x = by_pos[pos]
            policies = [name for name, plist in policy_sets.items() if pos in plist]
            selected_units.append({
                'kind': 'family', 'low32': x['low32'], 'offset': x['offset'], 'stride': x['stride'],
                'parent_pos': pos,
                'labels': [{'phase': '7B-ext', 'pool': p_idx, 'stratum': 'union', 'policies': policies,
                            'inclusion_prob': 1.0}],
            })
        for x in chosen_passed:
            selected_units.append({
                'kind': 'family', 'low32': x['low32'], 'offset': x['offset'], 'stride': x['stride'],
                'parent_pos': x['pos'],
                'labels': [{'phase': '7B-ext', 'pool': p_idx, 'stratum': 'passed_over',
                            'inclusion_prob': passed_prob}],
            })
        for x in chosen_ctrls:
            selected_units.append({
                'kind': 'family', 'low32': x['low32'], 'offset': x['offset'], 'stride': x['stride'],
                'parent_pos': x['pos'],
                'labels': [{'phase': '7B-ext', 'pool': p_idx, 'stratum': 'control',
                            'inclusion_prob': ctrl_prob}],
            })
        pool_summaries.append({
            'pool': p_idx, 'union_size': len(union_pos), 'passed_over_sampled': need_passed,
            'passed_over_prob': passed_prob, 'controls_sampled': controls_ext, 'policies': policy_sets,
        })

    manifest = {
        'schema': 'ranked-7b-pick-manifest-v1',
        'parent_run_id': prefix_campaign_path.name,
        'parent_identity_digest': m['identity_digest'],
        'parent_cursor': int(rnd_end),
        'units': selected_units,
        'pools': pool_summaries,
    }
    manifest['digest'] = P.digest({k: v for k, v in manifest.items() if k != 'digest'})
    return manifest


def create_parent_bound_continuation(
    parent_campaign_path,
    pick_manifest,
    *,
    run_id,
    cont_start,
    cont_end,
    evaluator,
    stage_budget,
    root=runs.RUNS_ROOT,
    fixture=None,
    include_fixtures=False,
):
    """Create one writer-locked parent-bound continuation over [cont_start, cont_end) with strict guards."""
    parent_campaign_path = Path(parent_campaign_path)
    root = runs.check_root(root)
    root.mkdir(parents=True, exist_ok=True)
    if type(cont_start) is not int or type(cont_end) is not int or not 0 < cont_start < cont_end <= (1 << 32):
        raise RankedScheduleError('Continuation interval must satisfy 0 < cont_start < cont_end <= 2^32')
    expected_digest = P.digest({k: v for k, v in pick_manifest.items() if k != 'digest'})
    if pick_manifest.get('digest') != expected_digest:
        raise RankedScheduleError('Pick manifest digest mismatch')

    units = pick_manifest['units']
    needed_evals = len(units) * (cont_end - cont_start)
    if needed_evals > int(stage_budget):
        raise RankedScheduleError(f'Continuation requires {needed_evals} evaluations, exceeding budget {stage_budget}')

    with runs.writer_lock(root):
        if runs.run_path(run_id, root).exists():
            raise RankedScheduleError(f'Continuation run {run_id} already exists')

        # Refuse duplicate continuation for the same parent + pick manifest.
        for p in sorted(root.iterdir()):
            if not p.is_dir() or p.name.startswith('.') or p.is_symlink():
                continue
            _, info = runs.open_run(p.name, root=root)
            if info.get('preset') == PRESET_7B_EXT:
                with closing(C.connect(p / 'campaign.sqlite', readonly=True)) as db:
                    src = json.loads(C.meta(db)['identity']).get('source', {})
                    if src.get('parent_run_id') == parent_campaign_path.name and \
                            src.get('pick_manifest_digest') == pick_manifest['digest']:
                        raise RankedScheduleError(f'Parent {parent_campaign_path.name} already has continuation {p.name}')

        if not (parent_campaign_path / 'finished.json').is_file():
            raise RankedScheduleError('Parent campaign must finish stock verification before continuation')

        with C.Campaign(parent_campaign_path, None) as parent:
            parent_meta = C.meta(parent.conn)
            if parent_meta.get('status') != 'complete':
                raise RankedScheduleError('Parent campaign must be complete')
            if parent_meta['identity_digest'] != pick_manifest['parent_identity_digest']:
                raise RankedScheduleError('Parent identity digest differs from pick manifest')
            if parent_campaign_path.name != pick_manifest['parent_run_id']:
                raise RankedScheduleError('Parent run_id differs from pick manifest')
            if P.canonical(parent.identity['evaluator']) != P.canonical(evaluator.identity):
                raise RankedScheduleError('Continuation evaluator differs from parent evaluator')
            parent_end = parent.identity['rounds'][-1][2]
            if cont_start != parent_end:
                raise RankedScheduleError(f'Continuation start {cont_start} != parent committed cursor {parent_end}')
            cov = dict(parent.conn.execute('SELECT pos, cursor FROM coverage WHERE round = ?',
                                           (len(parent.identity['rounds']),)).fetchall())
            for u in units:
                p_unit = parent.units.get(u['parent_pos'])
                if p_unit is None:
                    raise RankedScheduleError(f'Missing parent unit pos {u["parent_pos"]}')
                if (p_unit['low32'], p_unit['offset'], p_unit['stride']) != (u['low32'], u['offset'], u['stride']):
                    raise RankedScheduleError(f'Schedule mismatch against parent unit {u["parent_pos"]}')
                if cov.get(u['parent_pos']) != cont_start:
                    raise RankedScheduleError(f'Parent unit {u["parent_pos"]} cursor {cov.get(u["parent_pos"])} != {cont_start}')
            parent_key = int(parent.identity['key'])

        # Recheck external reservations (excluding the bound parent itself!) and permutation intervals.
        excluded, perms = collect_exclusions(root, include_fixtures=include_fixtures,
                                             skip_run_ids=(parent_campaign_path.name,))
        compiled = fresh.compile_permutations(perms)
        for u in units:
            if u['low32'] in excluded:
                raise RankedScheduleError(f'Continuation unit {u["low32"]} overlaps external/historical reservation')
            if compiled[0] is not None and fresh.interval_hits_permutations(
                u['low32'], u['offset'], u['stride'], cont_start, cont_end, compiled=compiled
            ):
                raise RankedScheduleError(f'Continuation unit {u["low32"]} hits prior permutation interval')

        clean_units = [{'kind': 'family', 'low32': u['low32'], 'offset': u['offset'],
                        'stride': u['stride'], 'labels': u['labels']} for u in units]
        src = {
            'phase': 'phase7B-ext',
            'parent_run_id': parent_campaign_path.name,
            'parent_identity_digest': pick_manifest['parent_identity_digest'],
            'parent_cursor': cont_start,
            'pick_manifest_digest': pick_manifest['digest'],
            'fixture': bool(fixture or evaluator.identity.get('synthetic')),
        }
        return C.create(
            run_id, preset=PRESET_7B_EXT, units=clean_units, source=src, evaluator=evaluator, key=parent_key,
            root=root, fixture=fixture, rounds=[(len(clean_units), cont_start, cont_end)], explicit_ok=True,
        )


# ---- Timing capture & repeated finish guard ---------------------------------------------------
class TimingRecorder:
    """Durable disjoint timing logger isolating strata and policy membership."""

    def __init__(self, log_path):
        self.log_path = Path(log_path)
        RI.check_ranked_root(self.log_path.parent)
        self.log_path.parent.mkdir(parents=True, exist_ok=True)
        self._active = False
        self._seq = sum(1 for _ in self.log_path.read_text().splitlines()) if self.log_path.is_file() else 0

    @contextmanager
    def window(self, campaign_id, stage, stratum, policy_member, *, unit_pos=None, is_shared=True, notes=None):
        if self._active:
            raise RankedScheduleError('Concurrent overlapping CPU timing window refused')
        self._active = True
        self._seq += 1
        wid = f'{campaign_id}:{stage}:{self._seq}'
        w0, c0 = time.monotonic(), time.process_time()
        try:
            yield wid
        finally:
            w1, c1 = time.monotonic(), time.process_time()
            self._active = False
            rec = {
                'window_id': wid,
                'pid': os.getpid(),
                'campaign_id': campaign_id,
                'stage': stage,
                'stratum': stratum,
                'policy_member': policy_member,
                'unit_pos': unit_pos,
                'start_ts': w0,
                'end_ts': w1,
                'wall_seconds': max(0.0, w1 - w0),
                'cpu_seconds': max(0.0, c1 - c0),
                'is_shared': bool(is_shared),
                'notes': notes,
            }
            with open(self.log_path, 'a') as f:
                f.write(P.canonical(rec) + '\n')
                f.flush()
                os.fsync(f.fileno())


def finish_ranked(
    campaign_path,
    stock,
    *,
    receipts,
    replay_cap,
    polish_cap,
    replay_allowance,
    evaluator=None,
    stop=lambda: False,
):
    """Verify stock receipts/qualifiers and polish with budget debits and repeated-finish guard."""
    campaign_path = Path(campaign_path)
    if polish_cap > POLISH_CAP:
        raise RankedScheduleError(f'polish_cap {polish_cap} exceeds {POLISH_CAP}')
    _, info = runs.open_run(campaign_path.name, 'campaign', root=campaign_path.parent)
    if info.get('preset') not in RANKED_PRESETS:
        raise RankedScheduleError(f'finish_ranked only accepts ranked presets, got {info.get("preset")!r}')
    args = SimpleNamespace(
        receipts=receipts,
        replay_cap=replay_cap,
        polish_cap=polish_cap,
        replay_allowance=replay_allowance,
    )
    ev = evaluator if evaluator is not None else C.evaluator_for(info['evaluator'])
    with C.Campaign(campaign_path, ev) as c:
        res = batch.finish(c, stock, args, stop)
        runs.atomic_write(campaign_path / 'finished.json', P.canonical(res) + '\n')
        return res
