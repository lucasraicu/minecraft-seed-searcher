"""Step 4: ordered history, durable store, recovery, isolation and export."""
import json
import os
import sqlite3

import numpy as np
import pytest

from seed_search.clustering import boards as B, calibrate, guard, policy as P, runs, sampling as S, store
from conftest import SCAN_END, SMALL_CAP, new_scan


def events(path):
    conn = sqlite3.connect(path / 'raw.sqlite')
    try:
        return (conn.execute('SELECT * FROM events ORDER BY seq').fetchall(),
                conn.execute('SELECT ref, board, idx, low32, entry, data FROM evidence ORDER BY ref').fetchall())
    finally:
        conn.close()


def spec(low32, key):
    return {'board': 'rare', 'low32': low32, 'key': key, 'distance': 0, 'x': 0, 'z': 0, 'grid': 0, 'index': low32}


def test_capacity_two_transitions():
    board = B.Board('rare', 2)
    log = []
    for ref, (low, key) in enumerate([(1, 10), (2, 20), (3, 30)], 1):
        log += [(e['kind'], e['old_ref'], e['new_ref']) for e in board.insert(spec(low, key), ref)]
    leaders = [new for kind, _, new in log if kind == 'leader']
    cutoffs = [new for kind, _, new in log if kind == 'cutoff']
    assert leaders == [1, 2, 3] and cutoffs == [1, 2]
    assert ('evict', 1, 3) in log and board.refs == [3, 2]
    # a worse entrant is not admitted, so it leaves no trace
    assert not board.admits(spec(4, 15))
    assert board.admits(spec(4, 25))


def test_modes_give_identical_history(ext, runs_root, cal_runs, reference_scan, monkeypatch):
    """Exhaustive, local and adaptive (committing every batch, so snapshots tighten early) give the
    same events, evidence and selection; adaptive does less work."""
    ref_path, ref_export = reference_scan
    monkeypatch.setattr(store, 'COMMIT_SECONDS', 0.0)
    work = {}
    for mode in ('local', 'exhaustive', 'adaptive'):
        path = new_scan(ext, runs_root, f'mode-{mode}', mode=mode)
        with store.Scan(path, ext) as scan:
            assert scan.run(workers=4, batch=200) == 'complete'
            work[mode] = dict(scan.counters)
        assert events(path) == events(ref_path)
        assert store.export(path, ext)['selection_digest'] == ref_export['selection_digest']
    assert work['exhaustive']['regions'] == SCAN_END * 788
    assert work['adaptive']['regions'] < work['local']['regions'] <= work['exhaustive']['regions']
    assert work['adaptive']['exact_centers'] < work['local']['exact_centers']
    assert ref_export['complete'] and ref_export['fixture'] and not ref_export['production_eligible']


def test_trial_profile_local_vs_adaptive(ext, runs_root, cal_runs):
    digests = []
    for mode in ('local', 'adaptive'):
        path = new_scan(ext, runs_root, f'trial-{mode}', profile='trial', mode=mode, end=512)
        with store.Scan(path, ext) as scan:
            scan.run(workers=2, batch=64)
        digests.append((events(path), store.export(path, ext)['selection_digest']))
    assert digests[0] == digests[1]


def test_controls_are_lowest_hashes(reference_scan):
    path, out = reference_scan
    low = S.low32_range('ascending', 0, SCAN_END)
    want = sorted((S.control_hash(7, int(l)), int(l)) for l in low)[:P.CONTROL_CAPACITY]
    assert [(int(c['hash'], 16), c['low32']) for c in out['controls']] == want
    assert all('numerator' in c and 'contributions' in c for c in out['controls'])


class Crash(Exception):
    pass


@pytest.mark.parametrize('where,nth', [('before_commit', 3), ('inside_commit', 3), ('after_commit', 3),
                                       ('inside_commit', 1)])
def test_interrupt_and_resume(ext, runs_root, cal_runs, reference_scan, monkeypatch, where, nth):
    monkeypatch.setattr(store, 'COMMIT_SECONDS', 0.0)
    path = new_scan(ext, runs_root, f'crash-{where.replace("_", "-")}-{nth}')
    seen = {'n': 0}

    def hook(name):
        if name == where:
            seen['n'] += 1
            if seen['n'] == nth:
                raise Crash(where)
    with pytest.raises(Crash):
        with store.Scan(path, ext, hook=hook) as scan:
            scan.run(workers=4, batch=128)
    st = store.status(path)
    assert st['status'] == 'failed'
    committed = (nth - 1 if where != 'after_commit' else nth) * 128
    assert st['cursor'] == committed
    with store.Scan(path, ext) as scan:
        assert scan.run(workers=2, batch=96) == 'complete'     # different scheduling on resume
    assert events(path) == events(reference_scan[0])
    assert store.export(path, ext)['selection_digest'] == reference_scan[1]['selection_digest']


def test_full_disk_leaves_cursor(ext, runs_root, cal_runs, reference_scan, monkeypatch):
    monkeypatch.setattr(store, 'COMMIT_SECONDS', 0.0)
    path = new_scan(ext, runs_root, 'disk-full')

    def hook(name):
        if name == 'inside_commit' and scan.cursor > 256:
            raise sqlite3.OperationalError('database or disk is full')
    with pytest.raises(sqlite3.OperationalError):
        with store.Scan(path, ext, hook=hook) as scan:
            scan.run(workers=4, batch=128)
    assert store.status(path)['cursor'] == 256
    with store.Scan(path, ext) as scan:
        scan.run(workers=4, batch=128)
    assert store.export(path, ext)['selection_digest'] == reference_scan[1]['selection_digest']


def test_pause_limit_and_resume(ext, runs_root, cal_runs, reference_scan):
    path = new_scan(ext, runs_root, 'paused')
    with store.Scan(path, ext) as scan:
        assert scan.run(workers=4, batch=128, limit=300) == 'paused'
    st = store.status(path)
    assert (st['status'], st['cursor'], st['writer_active']) == ('paused', 300, False)
    out = store.export(path, ext)
    assert not out['complete'] and out['coverage']['cursor'] == 300
    runs.request_pause(path)
    with store.Scan(path, ext) as scan:                         # a fresh run() clears an old request
        assert scan.run(workers=4, batch=128, stop=lambda: scan.cursor >= 700) == 'paused'
    assert store.status(path)['reason'] == 'stopped by signal'
    with store.Scan(path, ext) as scan:
        assert scan.run(workers=4) == 'complete'
    assert store.export(path, ext)['selection_digest'] == reference_scan[1]['selection_digest']


def test_single_writer(ext, runs_root, cal_runs):
    path = new_scan(ext, runs_root, 'locked', end=64)
    with store.Scan(path, ext):
        assert runs.lock_held(path)
        with pytest.raises(runs.RunError, match='Another clustering writer'):
            with store.Scan(path, ext):
                pass
    assert not runs.lock_held(path)


def test_corrupt_table_refused(ext, runs_root, cal_runs):
    bad = calibrate.create_run('cal-bad', ext, 'initial', root=runs_root, method='random-window', order='ascending',
                               sample_key=0, center_key=0x5eed, start=16384, count=256, threads=2, test_only=True)[0]
    keys = dict(np.load(bad / 'table.npz'))
    keys['rare'] = keys['rare'].copy()
    keys['rare'][0] += 1
    np.savez(bad / 'table.npz', **keys)
    with pytest.raises(ValueError, match='digest mismatch'):
        store.create('uses-bad-table', ext=ext, table_run='cal-bad', profile='initial', order='ascending', key=None,
                     start=0, end=64, mode='local', control_key=7, capacity=SMALL_CAP, root=runs_root)
    assert not (runs_root / 'uses-bad-table').exists()


def test_corrupt_identity_and_cross_run_resume(ext, runs_root, cal_runs):
    a = new_scan(ext, runs_root, 'ident-a', end=128)
    b = new_scan(ext, runs_root, 'ident-b', end=128, profile='trial')
    conn = sqlite3.connect(a / 'raw.sqlite')
    conn.execute("UPDATE meta SET value = replace(value, '\"overall_gate\":4', '\"overall_gate\":3') WHERE key = 'identity'")
    conn.commit()
    conn.close()
    with pytest.raises(store.StoreError, match='incompatible identity'):
        with store.Scan(a, ext):
            pass
    os.replace(b / 'raw.sqlite', b / 'raw.sqlite.moved')
    c = new_scan(ext, runs_root, 'ident-c', end=128)
    os.replace(c / 'raw.sqlite', b / 'raw.sqlite')               # another run's database under b
    with pytest.raises(store.StoreError, match='incompatible identity'):
        with store.Scan(b, ext):
            pass


def test_tampered_history_detected(ext, runs_root, cal_runs):
    path = new_scan(ext, runs_root, 'tamper', end=256)
    with store.Scan(path, ext) as scan:
        scan.run(workers=4, batch=128)
    conn = sqlite3.connect(path / 'raw.sqlite')
    conn.execute("DELETE FROM events WHERE seq = (SELECT MAX(seq) FROM events WHERE kind = 'leader')")
    conn.commit()
    conn.close()
    with pytest.raises(store.StoreError):
        with store.Scan(path, ext):
            pass


def test_export_atomic_and_digest(ext, reference_scan, monkeypatch):
    path, out = reference_scan
    good = (path / 'raw-selection.json').read_bytes()
    assert store.read_export(path)['selection_digest'] == out['selection_digest']
    with pytest.raises(store.StoreError, match='fixture'):
        store.read_export(path, allow_fixture=False)

    def broken(src, dst):
        raise OSError('simulated crash during export')
    monkeypatch.setattr(runs.os, 'replace', broken)
    with pytest.raises(OSError):
        store.export(path, ext)
    monkeypatch.undo()
    assert (path / 'raw-selection.json').read_bytes() == good
    assert not [p for p in path.iterdir() if p.name.endswith('.tmp')]
    data = json.loads(good)
    data['boards']['overall'][0]['numerator'] += 1
    (path / 'raw-selection.json').write_text(json.dumps(data))
    with pytest.raises(store.StoreError, match='selection digest'):
        store.read_export(path)
    assert store.export(path, ext)['selection_digest'] == out['selection_digest']
    assert (path / 'raw-selection.json').read_bytes() == good


def test_evidence_matches_oracle_and_diversity(reference_scan):
    _, out = reference_scan
    for board, entries in out['boards'].items():
        assert len(entries) == SMALL_CAP[board]
        assert len({e['low32'] for e in entries}) == len(entries)
        for e in entries:
            assert e['provenance'] == 'vendor-reference-positions+python-oracle'
            assert e['opportunities']['shared_slots'] >= sum(e['alloc'])
    top = out['boards']['overall'][0]
    assert abs(sum(c['weighted'] for c in top['contributions'].values()) - top['score']) < 1e-9
    assert set(out['diversity']['boards']) == set(P.BOARDS)


def test_paths_and_environment(tmp_path, runs_root):
    for bad in ('../escape', 'a/b', '', 'UPPER', '.hidden'):
        with pytest.raises(runs.RunError):
            runs.run_path(bad, runs_root)
    with pytest.raises(runs.RunError):
        runs.check_root(runs.ROOT.parent / 'runs')
    with pytest.raises(runs.RunError):
        runs.check_root(runs.ROOT / 'tmp-runs')
    target = runs_root / 'real-dir'
    target.mkdir()
    (runs_root / 'linked').symlink_to(target)
    with pytest.raises(runs.RunError, match='symlink'):
        runs.run_path('linked', runs_root)
    with pytest.raises(runs.RunError, match='already exists'):
        runs.create('real-dir', 'raw-scan', fixture=True, root=runs_root)
    report = guard.environment(strict=False)
    assert report['problems'] == [] and report['isolated_flag']
    original = guard.original_activity()
    assert original['state'] in ('idle', 'active', 'unknown')


def test_refusals(ext, runs_root, cal_runs):
    with pytest.raises(store.StoreError, match='positive integer'):
        store.create('zero-cap', ext=ext, table_run='cal-initial', profile='initial', order='ascending', key=None,
                     start=0, end=64, mode='local', control_key=7, capacity={**SMALL_CAP, 'rare': 0}, root=runs_root)
    with pytest.raises(store.StoreError, match='calibrated for'):
        store.create('wrong-profile', ext=ext, table_run='cal-initial', profile='trial', order='ascending', key=None,
                     start=0, end=64, mode='local', control_key=7, root=runs_root)
    with pytest.raises(store.StoreError, match='pruning flags'):
        store.create('ex-flags', ext=ext, table_run='cal-initial', profile='initial', order='ascending', key=None,
                     start=0, end=64, mode='exhaustive', flags=('region_skip',), control_key=7, capacity=SMALL_CAP,
                     root=runs_root)
    with pytest.raises(store.StoreError, match='Scan range'):
        store.create('empty', ext=ext, table_run='cal-initial', profile='initial', order='ascending', key=None,
                     start=5, end=5, mode='local', control_key=7, capacity=SMALL_CAP, root=runs_root)
