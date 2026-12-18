"""Phase 3 schedule validator: synthetic plans only, no evaluator builds or seed searches."""
import copy
import tempfile
from pathlib import Path

import numpy as np
import pytest

from seed_search.clustering import campaign as C, phase3_schedule as Q, sampling as S

POOL, FAMILIES, DEPTH, BLOCKS = 200, 20, 64, 6
KEYS = {'draw': 0xB0B, 'slot': 0x51D7}
POOL_KEY = 0x2670F3
SMALL_CAPS = {'layouts': BLOCKS * POOL, 'scheduled': BLOCKS * 3 * FAMILIES * DEPTH, 'replay': 10 ** 9,
              'polish': 10 ** 6}


def specs(blocks=BLOCKS):
    return [{'order': 'permutation', 'key': POOL_KEY, 'start': b * POOL, 'end': (b + 1) * POOL} for b in range(blocks)]


def scores_for(spec, *, none_every=7):
    """W10 and R10 correlated (shared families), coarse values (ties), some infeasible for R10."""
    pool = [int(x) for x in Q.pool_low32(spec)]
    w = {low: float(S.mix64(low) % 13) for low in pool}
    r = {low: (None if i % none_every == 0 else w[low] + float(S.mix64(low ^ 99) % 3)) for i, low in enumerate(pool)}
    return {'w10': w, 'r10': r}


def plan_and_scores(blocks=BLOCKS):
    sp = specs(blocks)
    scores = [scores_for(s) for s in sp]
    plan = Q.make_plan(sp, scores, keys=KEYS, families=FAMILIES, depth=DEPTH, pool_size=POOL)
    return plan, scores


def validate(plan, scores=None, **kw):
    kw.setdefault('caps', SMALL_CAPS)
    kw.setdefault('expected_blocks', BLOCKS)
    return Q.validate_plan(plan, scores=scores, **kw)


def refreeze(plan):
    plan['budget'] = Q.budget(plan)
    plan['digest'] = Q.plan_digest(plan)
    return plan


@pytest.fixture(scope='module')
def built():
    return plan_and_scores()


def test_valid_plan_is_deterministic_and_passes(built):
    plan, scores = built
    again, _ = plan_and_scores()
    assert again['digest'] == plan['digest']
    report = validate(plan, scores)
    assert report['ok'], report['problems']
    assert report['shared_families'] > 0 and report['duplicate_full_seeds'] == 0
    assert report['orders'] == {'.'.join(o): 1 for o in Q.ORDERS}
    assert report['budget']['scheduled'] == BLOCKS * 3 * FAMILIES * DEPTH
    # Without scores the selections are still checked for internal consistency.
    assert validate(plan)['ok']


def test_production_budget_matches_the_authorised_caps():
    plan = {'arms': list(Q.ARMS), 'blocks': [None] * Q.BLOCKS, 'families': Q.FAMILIES, 'depth': Q.DEPTH,
            'pool_size': Q.POOL, 'verification': Q.VERIFICATION}
    assert Q.budget(plan) == {'campaigns': 72, **Q.AUTHORISED}


def test_shared_family_keeps_all_labels_and_disjoint_seeds(built):
    plan, _ = built
    for b in plan['blocks']:
        uses = {}
        for arm in Q.ARMS:
            for slot, u in enumerate(b['units'][arm]):
                uses.setdefault(u['low32'], []).append((arm, slot, u))
        for low, group in uses.items():
            arms = [Q.LABELS[a] for a, _, _ in group]
            assert all([lb['arm'] for lb in u['labels']] == arms for _, _, u in group)
            assert len({slot for _, slot, _ in group}) == len(group)          # never the same slot
            seeds = np.concatenate([Q._unit_seeds(u, DEPTH) for _, _, u in group])
            assert len(np.unique(seeds)) == len(seeds)


def test_top_selection_tie_rule_and_undersupply():
    top, info = Q.select_top({5: 1.0, 3: 2.0, 9: 2.0, 1: None, 7: 1.0}, 3)
    assert top == [3, 9, 5] and info['tie_at_boundary'] and info['eligible'] == 4
    assert Q.select_top({'4294967295': 1.0, '0': 1.0}, 1)[0] == [0]
    with pytest.raises(Q.ScheduleError, match='stop'):
        Q.select_top({1: None, 2: 3.0}, 2)
    with pytest.raises(Q.ScheduleError):
        Q.select_top({1: float('nan')}, 1)


def test_uniform_draw_ignores_scores_and_is_uniform():
    pool = np.arange(10, dtype=np.uint64) + np.uint64(1 << 31)
    counts = np.zeros(10, int)
    for key in range(4000):
        counts[int(Q.draw_uniform(pool, key, 1)[0] - (1 << 31))] += 1
    assert counts.min() > 320 and counts.max() < 480          # 400 expected, about 4.7 sd margin
    plan, scores = plan_and_scores(1)
    other = [{'w10': {k: -v for k, v in s['w10'].items()}, 'r10': s['r10']} for s in scores]
    replan = Q.make_plan(specs(1), other, keys=KEYS, families=FAMILIES, depth=DEPTH, pool_size=POOL)
    assert {u['low32'] for u in replan['blocks'][0]['units']['b']} == {u['low32'] for u in plan['blocks'][0]['units']['b']}


def codes(report):
    return set(report['problem_counts'])


def test_edit_without_refreezing_is_detected(built):
    plan = copy.deepcopy(built[0])
    plan['blocks'][0]['units']['b'][0]['stride'] += 2
    assert 'digest' in codes(validate(plan, built[1]))


@pytest.mark.parametrize('tamper, expected', [
    ('overlapping-pools', {'pool-overlap'}),
    ('b-not-drawn', {'b-draw'}),
    ('w10-not-top', {'selection'}),
    ('label-dropped', {'labels'}),
    ('pairing', {'pairing'}),
    ('same-schedule', {'duplicate-seed', 'determinism'}),
    ('unbalanced-orders', {'order'}),
])
def test_tampering_is_reported(built, tamper, expected):
    plan, scores = copy.deepcopy(built[0]), copy.deepcopy(built[1])
    b0 = plan['blocks'][0]
    if tamper == 'overlapping-pools':
        plan['blocks'][1]['pool'] = dict(b0['pool'])
    elif tamper == 'b-not-drawn':
        chosen = {u['low32'] for u in b0['units']['b']}
        b0['units']['b'][0]['low32'] = next(int(x) for x in Q.pool_low32(b0['pool']) if int(x) not in chosen)
    elif tamper == 'w10-not-top':
        chosen = {u['low32'] for u in b0['units']['w10']}
        spare = min((l for l in scores[0]['w10'] if l not in chosen), key=lambda l: scores[0]['w10'][l])
        b0['units']['w10'][0]['low32'] = spare
    elif tamper == 'label-dropped':
        b0['units']['r10'][3]['labels'] = b0['units']['r10'][3]['labels'][:-1] or [{'arm': 'B', 'rank': 1}]
    elif tamper == 'pairing':
        b0['units']['w10'][2]['stride'] ^= 2
    elif tamper == 'same-schedule':
        uses = {}
        for arm in Q.ARMS:
            for slot, u in enumerate(b0['units'][arm]):
                uses.setdefault(u['low32'], []).append(slot)
        a, b = next(s for s in uses.values() if len(s) > 1)[:2]
        b0['schedules'][b] = list(b0['schedules'][a])
        for arm in Q.ARMS:
            b0['units'][arm][b]['offset'], b0['units'][arm][b]['stride'] = b0['schedules'][a]
    elif tamper == 'unbalanced-orders':
        plan['blocks'][1]['order'] = list(b0['order'])
    report = validate(refreeze(plan), scores)
    assert not report['ok'] and expected <= codes(report), report['problems'][:3]


def test_caps_and_undersupply_are_reported(built):
    plan, scores = built
    assert 'cap' in codes(validate(plan, scores, caps={'scheduled': 1}))
    starved = copy.deepcopy(scores)
    starved[0]['r10'] = {k: None for k in starved[0]['r10']}
    assert 'undersupply' in codes(validate(plan, starved))
    with pytest.raises(Q.ScheduleError, match='stop'):
        Q.make_plan(specs(1), starved[:1], keys=KEYS, families=FAMILIES, depth=DEPTH, pool_size=POOL)


def seeds_np(first, end, run_key):
    """Independent copy of realm.native_batch.seeds_np (that module needs the built extension)."""
    m = (1 << 64) - 1
    out = []
    for i in range(first, end):
        z = (i + run_key) & m
        z = ((z ^ (z >> 30)) * 0xBF58476D1CE4E5B9) & m
        z = ((z ^ (z >> 27)) * 0x94D049BB133111EB) & m
        out.append(z ^ (z >> 31))
    return np.array(out, dtype=np.uint64)


def test_permutation_inverse_and_progression_hits_are_exact():
    key = 0x534F4C2670A1
    seeds = seeds_np(1000, 1500, key)
    assert np.array_equal(Q.invert_permutation(seeds) - np.uint64(key), np.arange(1000, 1500, dtype=np.uint64))
    h, d = 0xFFFFFFF0, 0x9E3779B9
    uppers = np.arange(0, 5000, dtype=np.uint64) * np.uint64(0x2545F491) & np.uint64(S.M32)
    brute = set(int(x) for x in S.uppers(h, d, 100, 2100))
    assert np.array_equal(Q.progression_hits(h, d, 100, 2100, uppers), np.array([int(u) in brute for u in uppers]))
    assert Q.progression_hits(h, d, 100, 2100, S.uppers(h, d, 0, 4096)).sum() == 2000


def test_prior_exposure_is_reported(built):
    plan, scores = built
    u = plan['blocks'][2]['units']['r10'][5]
    seed = Q._unit_seeds(u, DEPTH)[7]
    ex = Q.Exposure()
    ex.add_family(u['low32'], u['offset'], u['stride'], 10, 20, 'old/b-9')
    x = int(Q.invert_permutation(np.array([seed], dtype=np.uint64))[0])
    ex.add_permutation((x - 5) & S.M64, 0, 10, 'old/a-0')
    ex.forbid([plan['blocks'][4]['units']['b'][0]['low32']], 'historical family')
    report = validate(plan, scores, prior=ex)
    assert {'prior-family', 'prior-seed'} <= codes(report)
    assert report['prior_permutation_hits'] == 1
    messages = [p['message'] for p in report['problems'] if p['code'] == 'prior-seed']
    assert any('10 full seeds already evaluated in old/b-9' in m for m in messages)
    assert any('excluded: historical family' in p['message'] for p in report['problems'])
    assert validate(plan, scores, prior=Q.Exposure())['ok']


def make_campaign(root, plan, name, ev, *, run_limit=None):
    arm, block = name.rsplit('-', 1)
    units = [dict(kind='family', **u) for u in copy.deepcopy(plan['blocks'][int(block)]['units'][arm])]
    path = C.create(name, preset='phase3-test', units=units, source={'fixture': True, 'plan': plan['digest']},
                    evaluator=ev, key=0, root=root, rounds=[(plan['families'], 0, plan['depth'])], fixture=True)
    if run_limit != 0:
        with C.Campaign(path, ev) as c:
            c.run(workers=1, limit=run_limit)
    return path


def test_progress_restart_and_exposure_from_real_fixture_campaigns(built):
    plan, scores = built
    ev = C.SyntheticEvaluator()
    seq = Q.sequence(plan)
    C.runs.check_root(C.runs.RUNS_ROOT).mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=C.runs.RUNS_ROOT) as tmp:
        root = Path(tmp) / 'runs'
        assert Q.check_progress(plan, {})['next'] == seq[0]
        first = make_campaign(root, plan, seq[0], ev)
        second = make_campaign(root, plan, seq[1], ev, run_limit=5 * DEPTH + 3)
        states = {seq[0]: Q.read_state(first), seq[1]: Q.read_state(second)}
        progress = Q.check_progress(plan, states)
        assert progress['ok'], progress['problems']
        assert progress == {**progress, 'completed': 1, 'next': seq[1], 'resume_partial': True,
                            'evaluated_seeds': FAMILIES * DEPTH + 5 * DEPTH + 3}
        assert progress['remaining_seeds'] == Q.budget(plan)['scheduled'] - progress['evaluated_seeds']
        # A campaign created out of order, and a stored unit that drifted from the plan.
        later = make_campaign(root, plan, seq[3], ev, run_limit=0)
        states[seq[3]] = Q.read_state(later)
        states[seq[0]]['units'][0]['stride'] += 2
        bad = Q.check_progress(plan, states)
        assert {'out-of-order', 'unit-drift'} <= set(bad['problem_counts'])
        # Campaign databases read back as prior exposure: the plan now overlaps itself.
        ex = Q.Exposure.from_campaigns([first, second])
        assert sum(e[3] - e[2] for v in ex.families.values() for e in v) == FAMILIES * DEPTH + 5 * DEPTH + 3
        report = validate(plan, scores, prior=ex)
        assert report['problem_counts']['prior-seed'] == FAMILIES + 6     # 5 full units and one partial


def test_fresh_pools_skip_only_prior_exposure(built):
    plan, _ = built
    taken = [u['low32'] for u in plan['blocks'][0]['units']['b'][:5]]
    ex = Q.Exposure()
    ex.forbid(taken[:2], 'historical family')
    for low in taken[2:]:
        ex.add_family(low, 1, 3, 0, 10, 'old/b-1')
    spec = Q.fresh_pool_spec('permutation', POOL_KEY, 0, POOL, ex, step=37)
    pool = [int(x) for x in Q.pool_low32(spec)]
    assert spec['skip'] == sorted(taken) and spec['end'] == POOL + 5 and len(pool) == POOL
    assert not set(pool) & set(taken)
    specs_ = [spec] + [Q.fresh_pool_spec('permutation', POOL_KEY, spec['end'] + (b - 1) * POOL, POOL, ex)
                       for b in range(1, BLOCKS)]
    scores = [scores_for(s) for s in specs_]
    fresh = Q.make_plan(specs_, scores, keys=KEYS, families=FAMILIES, depth=DEPTH, pool_size=POOL)
    assert validate(fresh, scores, prior=ex)['ok']
    assert 'skip-unjustified' in codes(validate(fresh, scores, prior=Q.Exposure()))
    assert 'prior-family' in codes(validate(plan, None, prior=ex))
