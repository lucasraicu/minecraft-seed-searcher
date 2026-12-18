"""Schedule and persistence checks. No predictor evaluation or placement queries."""
import json

import numpy as np
import pytest

from seed_search.clustering import campaign as C, sampling as S, siblings as H


def test_all_top_bits_and_signed_parent():
    parent = -(1 << 63) + (123 << 32) + 42
    units, _ = H.plan([parent, parent + (1 << 48)], 48, 65536, 7)
    assert len(units) == 1
    values = C.unit_seeds(units[0], 0, 65536)
    assert np.all((values & ((1 << 48) - 1)) == (parent & ((1 << 48) - 1)))
    assert np.array_equal(np.sort(values >> 48), np.arange(65536))
    assert parent in values.view(np.int64)
    with pytest.raises(ValueError):
        H.plan([parent], 48, 65537, 7)


def test_exclude_multiple_48bit_groups():
    parents = [0, 3 << 32, -1 << 32]
    capacity = 65536 * (65536 - 3)
    units, _ = H.plan(parents, 32, capacity, 23)
    assert len(units) == 1
    unit = units[0]
    for i in [0, 65530, 9_999_900, capacity - 100]:
        seeds = C.unit_seeds(unit, i, i + 100)
        assert len(set(seeds)) == 100
        assert not set(map(int, (seeds >> 32) & 65535)) & {0, 3, 65535}
        assert np.array_equal(seeds, np.r_[C.unit_seeds(unit, i, i + 19),
                                           C.unit_seeds(unit, i + 19, i + 100)])
    raw = S.full_seeds(0, unit['offset'], unit['stride'], 0, 131072)
    valid = raw[~np.isin((raw >> 32) & 65535, [0, 3, 65535])]
    assert np.array_equal(C.unit_seeds(unit, 0, len(valid)), valid)
    with pytest.raises(ValueError):
        H.plan(parents, 32, capacity + 1, 23)


@pytest.mark.parametrize('bad', [[], ['1', 1], [True], ['001'], [2**63], [-2**63-1],
                                 [{'seed': '15', 'low32': 0}]])
def test_bad_parent(tmp_path, bad):
    p = tmp_path / 'wrong.json'
    p.write_text(json.dumps(bad))
    with pytest.raises(ValueError):
        H.parents_from_file(p)


@pytest.mark.parametrize('bits', [32, 48])
def test_interrupted_campaign_and_parent_accounting(runs_root, bits):
    low = 123
    h, _ = C.family_schedule(29, low)
    parent = S.signed(((h & 65535) << 48) | low)
    units, source = H.plan([parent, -1], bits, 21, 29)
    ev = C.SyntheticEvaluator(rate=1)
    path = C.create(f'parents-{bits}', preset='historical-siblings-v1', units=units, source=source,
                    evaluator=ev, key=29, root=runs_root, fixture=True, rounds=[(2, 0, 21)])
    with C.Campaign(path, ev) as c:
        assert c.run(workers=1, limit=19) == 'paused'
    with C.Campaign(path, ev) as c:
        assert c.run(workers=1) == 'complete'
        assert c.reevaluate(64)['reevaluated_seeds'] == 42
        assert c.polish() == 'polished'
    v = C.verify(path)
    assert v['results'] == C.status(path)['polished'] == 42
    assert v['families'][0]['new_sibling_hits'] == (20 if bits == 48 else 21)
    assert v['families'][0]['parent_hits'] == ([str(parent)] if bits == 48 else [])
    with C.connect(path / 'campaign.sqlite') as db:
        db.execute("UPDATE units SET labels='[]' WHERE pos=0")
    with pytest.raises(ValueError, match='parent labels'):
        C.verify(path)


def test_invalid_trial_counts():
    _, receipt = C.SyntheticEvaluator(rate=1).evaluate(np.array([1], dtype=np.uint64), 0)
    del receipt['verdicts']
    counts = dict.fromkeys(H.TRACE_NAMES, 0)
    receipt['trial_chambers'] = counts
    counts['skipped'] = 1
    assert C.receipt_problem(receipt, [[0, 1, 1]], 0, 1, [0], trace=True)
    counts.update(skipped=0, some_cell_passed=1)
    assert C.receipt_problem(receipt, [[0, 1, 1]], 0, 1, [0], trace=True) is None
