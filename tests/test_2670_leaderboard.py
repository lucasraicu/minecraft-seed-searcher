"""C2: change-driven leaderboard publishing and the rescore rebuild (small K, full tracker).

Every scenario is compared with an uninterrupted reference run: top50.json, reserves.json,
the selection file and the ordered top_candidates rows. Runtime metrics (timings, pids, RSS)
and the score-revision label are removed before comparing; nothing else is.
"""
import copy
import json
import sqlite3
import time
from types import SimpleNamespace

import pytest

from scripts.build_blueprint_batch import build
from seed_search.realm import native_batch
from seed_search.realm.config import dynamic_v3_blueprint_config
from seed_search.realm.native_batch import METRICS, Prototype, run_native_scan
from seed_search.realm.reports import rescore
from seed_search.realm.store import RealmStore
from seed_search.realm.top_tracker import Top50Tracker, replay_committed

# Index order is chosen so that, with top_k=2 (two winners plus two reserves), the scan
# fills the board, then sees a non-candidate, a candidate below the cutoff, a reserve-only
# change and a winner change. Scores (26.70 / 26.52): 444/419, 393, 434, 359, 349, 370, 458.
SEEDS = ['0', '-7149491891033172604', '-8282482395026432135', '7408231549408194287',
         '-4244002382487708455', '1', '2193657833129296644', '836108021475490257',
         '-7600317637986329002', '2']
NON_CANDIDATES = {'0', '1', '2'}
TOP_K = 2
FILES = ('top50.json', 'reserves.json', 'top50.json.selection.json')


@pytest.fixture(scope='module')
def native_build(tmp_path_factory):
    path = tmp_path_factory.mktemp('leaderboard-native')
    build(path)
    return path


def _cfg():
    cfg = dynamic_v3_blueprint_config()
    cfg['search']['sequence'] = 'manifest'
    cfg['search']['manifest_seeds'] = list(SEEDS)
    return cfg


def _alt_policy(cfg):
    """A rescore policy that changes only the weights a rescore may change."""
    policy = copy.deepcopy(cfg)
    policy['scoring']['geometry_weight'] = .7
    policy['scoring']['biome_fit_weight'] = .2
    return policy


def _strip(value):
    if isinstance(value, dict):
        return {k: _strip(v) for k, v in value.items() if k not in METRICS and k != 'score_revision'}
    if isinstance(value, list):
        return [_strip(v) for v in value]
    return value


def _published(run):
    out = {name: _strip(json.loads((run/name).read_text())) for name in FILES}
    with sqlite3.connect(run/'realm.sqlite') as db:
        out['sql'] = [(rank, seed, score, _strip(json.loads(result))) for rank, seed, score, result in
                      db.execute('SELECT rank,seed,score,result FROM top_candidates ORDER BY rank')]
    return out


def _coverage(run):
    with sqlite3.connect(run/'realm.sqlite') as db:
        rows = db.execute('SELECT start,end,status FROM ranges ORDER BY start').fetchall()
    assert all(status == 'complete' for _, _, status in rows)
    assert all(rows[i][1] == rows[i + 1][0] for i in range(len(rows) - 1))
    return int(rows[0][0]), int(rows[-1][1])


def _replayed(run):
    with RealmStore(run, resume=True) as store:
        selection = store.get_state('top_selection')
        tracker = Top50Tracker(capacity=selection['candidate_capacity'], winner_limit=selection['top_k'],
                               reserve_policy=selection)
        replay_committed(tracker, store.db)
    return tracker


class _Spy:
    """Counts publishes and records the cutoff passed to each native sweep."""

    def __init__(self, monkeypatch):
        self.publishes, self.cutoffs = [], []
        publish, sweep = Top50Tracker.publish, Prototype.sweep
        spy = self

        def counted_publish(tracker, path, db, *, force=False):
            dirty = tracker.dirty
            wrote = publish(tracker, path, db, force=force)
            spy.publishes.append((force, dirty, wrote))
            return wrote

        def recorded_sweep(prototype, seeds, threads=1, **kwargs):
            spy.cutoffs.append(kwargs.get('cutoff_score'))
            return sweep(prototype, seeds, threads, **kwargs)

        monkeypatch.setattr(Top50Tracker, 'publish', counted_publish)
        monkeypatch.setattr(Prototype, 'sweep', recorded_sweep)

    @property
    def writes(self):
        return sum(wrote for _, _, wrote in self.publishes)


def _scan(run, native_build, **kwargs):
    options = dict(count=len(SEEDS), native_threads=1, native_batch_size=1, retention='survivors',
                   top_k=TOP_K, native_build=native_build)
    options.update(kwargs)
    return run_native_scan(_cfg(), run, **options)


@pytest.fixture(scope='module')
def reference(tmp_path_factory, native_build):
    """Uninterrupted scan, then the same run rescored with the alternative policy."""
    run = tmp_path_factory.mktemp('leaderboard-reference')/'run'
    result = _scan(run, native_build)
    scanned = _published(run)
    with sqlite3.connect(run/'realm.sqlite') as db:
        seeds = {seed for (seed,) in db.execute('SELECT seed FROM candidates')}
    with RealmStore(run, resume=True) as store:
        rescore(store, _alt_policy(_cfg()))
    return {'run': run, 'result': result, 'scanned': scanned, 'rescored': _published(run), 'candidates': seeds}


# Tracker units, synthetic records ------------------------------------------------------

def _record(seed, score, radial=0, cid=None):
    return {'seed': seed, 'anchors': [{
        'id': cid or f'c{seed}', 'seed': seed, 'qualification': 'PREDICTED', 'baseline_score_observed': score,
        'radial_key': radial, 'origin_distance_squared': 0, 'evaluation_center': [0, 0], 'deficit_categories': []}]}


def _tracker(tmp_path):
    selection = {'top_k': 2, 'candidate_capacity': 4, 'reserve_factor': 2, 'historically_complete': True}
    tracker = Top50Tracker(capacity=4, winner_limit=2, reserve_policy=selection)
    return tracker, str(tmp_path/'top50.json'), sqlite3.connect(tmp_path/'t.sqlite')


def _files(tmp_path):
    return {name: (tmp_path/name).read_bytes() for name in FILES}


def test_tracker_starts_dirty_and_publishes_only_after_a_change(tmp_path):
    tracker, path, db = _tracker(tmp_path)
    assert tracker.dirty
    assert tracker.publish(path, db) and not tracker.dirty and tracker.publishes == 1
    assert json.loads((tmp_path/'top50.json').read_text()) == []
    for _ in range(3):  # several progress ticks without a change
        assert not tracker.publish(path, db)
    assert tracker.publishes == 1
    assert tracker.publish(path, db, force=True) and tracker.publishes == 2


def test_tracker_change_signal_cases(tmp_path):
    tracker, path, db = _tracker(tmp_path)
    for seed, score in (('1', 50), ('2', 40), ('3', 30), ('4', 20)):
        assert tracker.observe(_record(seed, score))
    tracker.publish(path, db)
    before = _files(tmp_path)
    # Below the cutoff: rejected, no change.
    assert not tracker.observe(_record('5', 10))
    assert not tracker.dirty
    # Equal key for a held seed: ignored, even with different details.
    same = _record('2', 40)
    same['anchors'][0]['note'] = 'detail only'
    assert not tracker.observe(same) and not tracker.dirty
    # Worse record for a held seed: ignored.
    assert not tracker.observe(_record('2', 35)) and not tracker.dirty
    # Reserve-only change: a new third place evicts the fourth; winners unchanged.
    assert tracker.observe(_record('6', 25)) and tracker.dirty
    tracker.publish(path, db)
    after = _files(tmp_path)
    assert after['top50.json'] == before['top50.json']
    assert after['reserves.json'] != before['reserves.json']
    assert [r['seed'] for r in json.loads(after['reserves.json'])] == ['3', '6']
    # Better record for a held seed (a reserve): replaced in place.
    assert tracker.observe(_record('6', 45)) and tracker.dirty
    tracker.publish(path, db)
    assert [r['seed'] for r in tracker.top_records()] == ['1', '6', '2', '3']
    # Eviction by a new leader; the evicted seed cannot come back with the same record.
    assert tracker.observe(_record('7', 99))
    assert '3' not in [r['seed'] for r in tracker.top_records()]
    assert not tracker.observe(_record('3', 30))
    assert tracker.cutoff_score() == 40


def test_scalar_cutoff_requires_best_tier():
    tracker = Top50Tracker(capacity=1)
    pending = {**_record('1', 500), 'ranking_tier': 1}
    assert tracker.observe(pending)
    assert tracker.cutoff_score() is None
    assert tracker.observe(_record('2', 100))
    assert tracker.cutoff_score() == 100


def test_failed_publish_stays_dirty(tmp_path, monkeypatch):
    tracker, path, db = _tracker(tmp_path)
    tracker.observe(_record('1', 50))

    def broken(*args, **kwargs):
        raise OSError('injected SQL failure')

    monkeypatch.setattr(tracker, 'flush', broken)
    with pytest.raises(OSError, match='injected'):
        tracker.publish(path, db)
    assert tracker.dirty and tracker.publishes == 0
    monkeypatch.undo()
    assert tracker.publish(path, db) and not tracker.dirty


# Native scans ------------------------------------------------------------------------------

def test_reference_scenario_and_counted_writes(tmp_path, native_build, monkeypatch, reference):
    assert reference['candidates'] >= set(SEEDS) - NON_CANDIDATES - {'2193657833129296644'}
    assert not reference['candidates'] & NON_CANDIDATES
    monkeypatch.setattr(native_batch, 'PROGRESS_SECONDS', 0)
    monkeypatch.setattr(native_batch, 'LEADERBOARD_PUBLISH_SECONDS', 0)
    spy = _Spy(monkeypatch)
    ticks = []
    result = _scan(tmp_path/'run', native_build, progress=ticks.append)
    assert _published(tmp_path/'run') == reference['scanned']
    assert _coverage(tmp_path/'run') == (0, len(SEEDS))
    # Startup (forced), one write per batch that changed the board (four to fill it,
    # the reserve-only change and the new leader), then the forced final publish.
    assert spy.publishes[0] == (True, True, True) and spy.publishes[-1][0] is True
    assert spy.writes == 1 + 6 + 1 == result['leaderboard_publishes']
    unchanged = [p for p in spy.publishes if not p[2]]
    assert len(unchanged) >= 3  # ticks after the non-candidates and the pruned seed
    assert len(ticks) == len(SEEDS)
    # The board fills at index 4, so later sweeps get a cutoff (index 7 rises to 370).
    assert spy.cutoffs[:2] == [None, None] and spy.cutoffs[-1] is not None


def test_publish_interval_leaves_progress_and_final_board_unchanged(tmp_path, native_build, monkeypatch):
    now = 0
    complete = RealmStore.complete_prepared
    publish = Top50Tracker.publish
    writes = []

    def tick_after_commit(store, *args, **kwargs):
        nonlocal now
        result = complete(store, *args, **kwargs)
        now += 10
        return result

    def record_publish(tracker, path, db, *, force=False):
        wrote = publish(tracker, path, db, force=force)
        if wrote:
            writes.append((now, force))
        return wrote

    monkeypatch.setattr(native_batch, 'time', SimpleNamespace(
        perf_counter=lambda: now, process_time=time.process_time,
    ))
    monkeypatch.setattr(RealmStore, 'complete_prepared', tick_after_commit)
    monkeypatch.setattr(Top50Tracker, 'publish', record_publish)

    periodic_writes = {}
    boards = {}
    for interval in (10, 60):
        now = 0
        writes.clear()
        ticks = []
        monkeypatch.setattr(native_batch, 'LEADERBOARD_PUBLISH_SECONDS', interval)
        run = tmp_path / str(interval)
        _scan(run, native_build, progress=lambda status: ticks.append(now))
        assert ticks == list(range(10, 10 * len(SEEDS) + 1, 10))
        assert writes[0] == (0, True)
        assert writes[-1] == (10 * len(SEEDS), True)
        periodic_writes[interval] = [when for when, forced in writes if not forced]
        boards[interval] = _published(run)

    assert boards[10] == boards[60]
    if _cfg()['game']['target_version'] == '26.70':
        assert periodic_writes[60] == [60]
        assert len(periodic_writes[10]) > len(periodic_writes[60])
    else:
        assert periodic_writes[60] == periodic_writes[10]


def test_interrupted_resume_equals_reference(tmp_path, native_build, monkeypatch, reference):
    run = tmp_path/'run'
    _scan(run, native_build, stop_after=6)
    prefix = _replayed(run)
    spy = _Spy(monkeypatch)
    _scan(run, native_build, resume=True)
    assert spy.cutoffs[0] == prefix.cutoff_score() is not None
    assert _published(run) == reference['scanned']
    assert _coverage(run) == (0, len(SEEDS))


@pytest.mark.parametrize('failure', ['final-sql', 'tick-json'])
def test_partial_publish_is_reported_and_repaired_on_resume(tmp_path, native_build, monkeypatch, reference, failure):
    run = tmp_path/'run'
    calls = {'n': 0}
    if failure == 'final-sql':
        flush = Top50Tracker.flush

        def broken_flush(tracker, db, table_name='top_candidates'):
            calls['n'] += 1
            if calls['n'] == 2:  # startup, then the final publish (no progress ticks)
                raise OSError('injected SQL failure')
            return flush(tracker, db, table_name)

        monkeypatch.setattr(Top50Tracker, 'flush', broken_flush)
        with pytest.raises(OSError, match='injected'):
            _scan(run, native_build)
    else:
        monkeypatch.setattr(native_batch, 'PROGRESS_SECONDS', 0)
        monkeypatch.setattr(native_batch, 'LEADERBOARD_PUBLISH_SECONDS', 0)
        save = Top50Tracker.save_to_json

        def broken_save(tracker, path):
            calls['n'] += 1
            save(tracker, path)
            if calls['n'] == 4:  # third change: all JSON written, SQL not
                raise OSError('injected failure after JSON')

        monkeypatch.setattr(Top50Tracker, 'save_to_json', broken_save)
        with pytest.raises(OSError, match='injected'):
            _scan(run, native_build, progress=lambda status: None)
    with sqlite3.connect(run/'realm.sqlite') as db:
        state = json.loads(db.execute("SELECT value FROM meta WHERE key='native_pipeline'").fetchone()[0])
    assert 'injected' in state['error']
    monkeypatch.undo()
    _scan(run, native_build, resume=True)
    assert _published(run) == reference['scanned']
    assert _coverage(run) == (0, len(SEEDS))


def test_rescore_rebuild_keeps_the_scan_leaderboard(reference):
    """Rescoring with the scan's own policy or new weights leaves every published row equal."""
    assert reference['rescored'] == reference['scanned']
    run = reference['run']
    selection = json.loads((run/'top50.json.selection.json').read_text())
    assert (selection['top_k'], selection['candidate_capacity']) == (TOP_K, 2*TOP_K)
    assert len(json.loads((run/'reserves.json').read_text())) == TOP_K
    with sqlite3.connect(run/'realm.sqlite') as db:
        assert db.execute('SELECT count(*) FROM top_candidates').fetchone()[0] == 2*TOP_K
        revision = json.loads(db.execute("SELECT value FROM meta WHERE key='rescore_revision'").fetchone()[0])
    assert revision['status'] == 'complete'
    # The rebuilt records carry the new revision, with the scan's seed-row wrapper.
    leader = json.loads((run/'top50.json').read_text())[0]
    assert leader['anchors'][0]['score_revision'] == revision['id'] and 'index' in leader


def test_rescore_then_resume_keeps_the_scan_cutoff(tmp_path, native_build, monkeypatch, reference):
    run = tmp_path/'run'
    _scan(run, native_build, stop_after=6)
    before = _replayed(run)
    scanned_prefix = _published(run)
    with RealmStore(run, resume=True) as store:
        rescore(store, _alt_policy(_cfg()))
    after = _replayed(run)
    assert after.cutoff_key() == before.cutoff_key() and after.cutoff_score() is not None
    assert [r['anchors'][0]['id'] for r in after.top_records()] == [r['anchors'][0]['id'] for r in before.top_records()]
    assert _published(run) == scanned_prefix
    spy = _Spy(monkeypatch)
    _scan(run, native_build, resume=True)
    assert spy.cutoffs[0] == before.cutoff_score()
    with RealmStore(run, resume=True) as store:  # the CLI reapplies the saved reporting policy
        rescore(store, store.get_state('score_policy'))
    assert _published(run) == reference['rescored']
    assert _coverage(run) == (0, len(SEEDS))


def test_top_k_zero_has_no_leaderboard_to_rebuild(tmp_path, native_build):
    run = tmp_path/'run'
    _scan(run, native_build, top_k=0)
    assert not any((run/name).exists() for name in FILES)
    with RealmStore(run, resume=True) as store:
        rescore(store, _alt_policy(_cfg()))
    assert not any((run/name).exists() for name in FILES)


@pytest.mark.skipif(dynamic_v3_blueprint_config()['game']['target_version'] != '26.70',
                    reason='Frozen M2 26.70 score and radial keys')
@pytest.mark.parametrize('retention', ['survivors', 'full'])
def test_resumed_live_cutoff_matches_frozen_m2_ranking(tmp_path, native_build, monkeypatch, retention):
    # After the first invocation both slots are occupied. The last seed must replace
    # the reserve on radial distance even though it ties the admission score.
    leader = '-7600317637986329002'
    first_reserve = '-8282482395026432135'
    below = '2193657833129296644'
    better_reserve = '-5372765600968863012'
    seeds = [leader, first_reserve, below, better_reserve]
    cfg = _cfg()
    cfg['search'].update(manifest_seeds=seeds, top_k=1)
    run = tmp_path / retention
    options = dict(native_build=native_build, native_threads=1, native_batch_size=1,
                   retention=retention, max_misses=0)
    run_native_scan(cfg, run, len(seeds), stop_after=2, **options)
    spy = _Spy(monkeypatch)
    run_native_scan(cfg, run, len(seeds), resume=True, **options)
    assert spy.cutoffs == ([393, 393] if retention == 'survivors' else [None, None])
    assert _coverage(run) == (0, 4)
    board = _published(run)
    assert [r['seed'] for r in board['top50.json']] == [leader]
    reserve, = board['reserves.json']
    assert reserve['seed'] == better_reserve
    assert reserve['anchors'][0]['radial_key'] == 799118801
    with sqlite3.connect(run / 'realm.sqlite') as db:
        kept = dict(db.execute("SELECT seed,json_extract(result,'$.baseline_score_observed') FROM candidates"))
    expected = {leader:458, first_reserve:393, better_reserve:393}
    if retention == 'full':
        expected[below] = 349
    assert kept == expected


def test_failed_rescore_publication_resumes_same_revision(tmp_path, native_build, monkeypatch):
    run = tmp_path / 'run'
    _scan(run, native_build)
    policy = _alt_policy(_cfg())
    with RealmStore(run, resume=True) as store:
        with monkeypatch.context() as patch:
            def fail(tracker, db):
                raise OSError('injected leaderboard publication failure')
            patch.setattr(Top50Tracker, 'flush', fail)
            with pytest.raises(OSError, match='publication failure'):
                rescore(store, policy)
        pending = store.get_state('rescore_revision')
        assert (pending['status'], pending['phase']) == ('running', 'publish')
        assert store.db.execute('SELECT count(*) FROM candidate_leaderboard_view').fetchone() == (0,)
        result = rescore(store, pending['policy'])
        assert result['score_revision'] == pending['id']
        assert store.get_state('rescore_revision')['status'] == 'complete'
    assert _published(run)['reserves.json']


def test_dashboard_finds_real_partial_v3_checkpoint(tmp_path, native_build, monkeypatch):
    from seed_search.realm.cli import make_identity
    from seed_search.web import server
    cfg = _cfg()
    run = tmp_path / 'web-sweep-20261211-010203-abcdef12'
    run_native_scan(cfg, run, 3, native_build=native_build, native_threads=1,
                    native_batch_size=1, retention='survivors', stop_after=1,
                    identity=make_identity(cfg, 3, 0))
    monkeypatch.setattr(server, 'RUNS_DIR', tmp_path)
    monkeypatch.setattr(server, 'DEFAULT_NATIVE_BUILD', native_build)
    manager = server.SweepManager()
    row, = manager.list_runs()['runs']
    assert (row['runId'], row['completedSeeds'], row['resumable']) == (run.name, 1, True)
    with sqlite3.connect(run / 'realm.sqlite') as db:
        db.execute('''UPDATE meta SET value=json_set(value,'$.center_refinement','obsolete')
                      WHERE key='identity' ''')
    with pytest.raises(ValueError, match='computation identity changed'):
        manager._saved_run(run.name)
