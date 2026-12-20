from types import SimpleNamespace

import numpy as np
import pytest
from seed_search.clustering import batch, campaign as C, fresh, release as R, runs, sampling as S


def test_history_688_exact_origin_distance():
    # Frozen Mac record, including both serialized copies of the distance.
    seed = np.array([1940944353873572298], dtype=np.uint64)
    records, _ = C.FullEvaluator('reference-omp', 1).evaluate(seed, 286634723)
    (offset, _, record), = records
    assert offset == 0
    anchor = record['anchors'][0]
    assert anchor['evaluation_center'] == [-728, 784]
    assert anchor['baseline_score_observed'] == 578
    for fields in (anchor, anchor['ranking']):
        assert fields['origin_distance_squared'] == 1144640
        assert fields['origin_distance'] == 1069.878497774397


def test_selector_spans_many_chunks(monkeypatch):
    monkeypatch.setattr(fresh, 'CHUNK_SEEDS', 8)
    expected = S.low32_range('permutation', 0, 23, 7).tolist()
    got = fresh.plan(7, 22, 4, 88, {expected[2]}, [[17, 0, 1]])
    assert [x['low32'] for x in got] == expected[:2] + expected[3:]


def test_unrelated_checkout_and_symlinks_refused(runs_root):
    with pytest.raises(runs.RunError):
        runs.check_root(runs.ROOT.parents[2] / 'runs')
    escape = runs_root / 'linked-parent'
    escape.symlink_to(runs.ROOT)
    with pytest.raises(runs.RunError):
        runs.check_root(escape / 'data')


def test_two_reserved_schedules_do_not_overlap(runs_root):
    root = runs_root / 'test-reserved'
    root.mkdir()
    ev = C.FullEvaluator('upper')
    result = []
    for run in ('first','second'):
        a = SimpleNamespace(run=run, key=7, families=7, depth=64, budget=448)
        p = batch.create(a, ev, root, 'fixture')
        with C.Campaign(p, ev) as c:
            result.append({u['low32'] for u in c.units.values()})
            assert not c.conn.execute('SELECT COUNT(*) FROM receipts').fetchone()[0]
        with pytest.raises(ValueError):
            batch.create(a, ev, root, 'fixture')
    assert not result[0] & result[1]


def test_pause_resume_stock_final_and_export_recovery(runs_root, monkeypatch):
    ev = C.SyntheticEvaluator(rate=2, empty=[2])
    p = C.create('release-test', preset=batch.PRESET, units=[dict(kind='family',low32=i) for i in (1,2)],
                 evaluator=ev, key=12, root=runs_root, rounds=[(2,0,16)], source={}, fixture=True)
    with C.Campaign(p, ev) as c:
        assert c.run(workers=1,limit=5) == 'paused'
    with C.Campaign(p, ev) as c:
        assert c.run(workers=1) == 'complete'
        stock = C.SyntheticEvaluator(rate=2, empty=[2])
        stock.name = 'reference-omp'
        stock.identity.update(evaluator=stock.name, synthetic=False)
        args = SimpleNamespace(polish_cap=100, replay_cap=64, receipts=1)
        out = batch.finish(c, stock, args, lambda: False)
        assert out['scheduled'] == 32 and 0 < out['polish'] == out['stock']['qualifiers']
        (p / 'polished.json').unlink()
        monkeypatch.setattr(ev, 'polish', lambda *a: pytest.fail('duplicate polish'))
        assert c.polish() == 'already polished'
        assert R.sha(p / 'polished.json') == out['export_sha256']


def test_polish_times_only():
    r = {'native_work': {'biome_points': {'seconds': 4.0, 'count': 9}}, 'anchors': [{'score': 765}]}
    assert R.polish_view(r) == {'native_work': {'biome_points': {'count': 9}}, 'anchors': [{'score': 765}]}
    assert 'seconds' in r['native_work']['biome_points']
