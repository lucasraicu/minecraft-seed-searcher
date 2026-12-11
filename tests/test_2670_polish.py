from contextlib import closing
import hashlib
import json
import sqlite3

import pytest

from seed_search.profile import active_profile
from seed_search.realm.cli import load
from seed_search.realm.leaderboard import install
from seed_search.realm.polish import polish, population
from seed_search.realm.reserve import selection_policy
from seed_search.realm.store import RealmStore
from seed_search.realm.top_tracker import Top50Tracker
from scripts.merge_runs import SCHEMA_SCRIPT


def _record(index, seed, score, *, center=(0, 0), radial_key=0):
    seed = str(seed)
    raw = dict(seed=seed, id=f'{seed}:{center[0]}:{center[1]}', stronghold=list(center),
               evaluation_center=list(center), baseline_score_observed=score, radial_key=radial_key,
               qualification='PREDICTED')
    return dict(index=index, seed=seed, anchors=[raw])


def _standalone(path, cfg, records, *, top_k=2, total=None, historical=False):
    identity = dict(config=cfg, execution='native')
    if not historical:
        identity['top_selection'] = selection_policy(top_k)
    start = records[0]['index'] if records else 0
    end = start + len(records)
    with RealmStore(path, identity) as store:
        store.configure_range(start, end if total is None else start + total, max(1, len(records)))
        if records:
            assert store.claim_range('test') == (start, end)
            store.complete_range(start, end, records)
        store.set_state('native_pipeline', dict(top_k=top_k, interrupted=False, error=None))


def test_polish_rejects_mixed_completed_revision(tmp_path):
    from seed_search.realm.store import canonical
    cfg = load(profile='dynamic2048')
    _standalone(tmp_path, cfg, [_record(10, 200, 350)])
    policy_hash = hashlib.sha256(canonical(cfg).encode()).hexdigest()
    revision = {'id': '1-' + policy_hash[:16], 'status': 'complete', 'phase': 'complete',
                'policy': cfg, 'policy_sha256': policy_hash}
    with sqlite3.connect(tmp_path / 'realm.sqlite') as db:
        db.executemany('INSERT INTO meta VALUES (?,?)', [('score_policy', canonical(cfg)),
                                                         ('rescore_revision', canonical(revision))])
    with pytest.raises(ValueError, match='Mixed candidate score revisions'):
        population(tmp_path)


def _cache(path, records):
    selection = selection_policy(1)
    tracker = Top50Tracker(capacity=2, winner_limit=1, reserve_policy=selection)
    for record in records:
        tracker.observe(record)
    with closing(sqlite3.connect(path / 'realm.sqlite')) as db:
        tracker.publish(str(path / 'top50.json'), db)


def _hashes(path):
    return {p.name: hashlib.sha256(p.read_bytes()).digest() for p in path.iterdir()}


@pytest.mark.parametrize("aggregate", [False, True])
def test_standalone_polish_preserves_input(tmp_path, aggregate):
    cfg = load(profile="dynamic2048")
    identity = dict(config=cfg, top_selection=selection_policy(1))
    seed = "-8282482395026432135"
    index = 1416783
    original = _record(index, seed, 393, center=(-56, -640), radial_key=830461648)
    if aggregate:
        raw = original['anchors'][0]
        with closing(sqlite3.connect(tmp_path / 'realm.sqlite')) as db:
            db.executescript(SCHEMA_SCRIPT)
            db.execute("insert into meta values ('aggregate_contract',?)", (json.dumps('aggregate-leaderboard-v1'),))
            db.execute("insert into meta values ('campaign',?)", ('campaign-hash',))
            db.execute("insert into merged_source_runs values ('s',?,'local')", (json.dumps(identity),))
            db.execute("insert into candidates values (?, ?, ?, 'PREDICTED', ?)", (raw['id'], str(index), seed, json.dumps(raw)))
            db.commit()
            install(db)
    else:
        _standalone(tmp_path, cfg, [original], top_k=1)
    before = _hashes(tmp_path)
    output = tmp_path / 'polished.json'
    result = polish(tmp_path, output)
    assert json.loads(output.read_text())['records'][0]['seed'] == seed
    after = _hashes(tmp_path)
    del after['polished.json']
    assert after == before
    record, = result['records']
    assert record['raw_rank'] == 1 and record['seed'] == seed
    assert record['raw_center'] == [-56, -640]
    assert record['raw_score'] == 393 and record['raw_radial_key'] == 830461648
    if active_profile() == 'bedrock-26.70':
        assert record['anchors'][0]['evaluation_center'] == [56, -640]
        assert record['anchors'][0]['baseline_score_observed'] == 396


@pytest.mark.parametrize(('key', 'state', 'message'), [
    ('native_pipeline', {'error': 'final leaderboard publication failed'}, 'Resume the run before polishing'),
    ('native_pipeline', {'error': ''}, 'Resume the run before polishing'),
    ('native_pipeline', {'interrupted': True}, 'Resume the run before polishing'),
    ('native_pipeline', None, 'completion was not recorded'),
    ('rescore_revision', {'status': 'running'}, 'Resume rescore before polishing'),
])
def test_polish_refuses_unfinished_run(tmp_path, key, state, message):
    _standalone(tmp_path, load(profile='dynamic2048'), [_record(10, 200, 350)])
    output = tmp_path / 'polished.json'
    with closing(sqlite3.connect(tmp_path / 'realm.sqlite')) as db:
        with db:
            db.execute('INSERT OR REPLACE INTO meta VALUES (?, ?)', (key, json.dumps(state)))
        assert (tmp_path / 'realm.sqlite-wal').stat().st_size > 0
        with pytest.raises(ValueError, match=message):
            polish(tmp_path, output)
    assert not output.exists()


@pytest.mark.parametrize('publication', ['missing', 'partial', 'stale_same_size'])
def test_polish_refuses_incomplete_coverage_independent_of_cache(tmp_path, publication):
    records = [_record(10, 200, 350), _record(11, 300, 340)]
    _standalone(tmp_path, load(profile='dynamic2048'), records, top_k=1, total=3)
    if publication != 'missing':
        _cache(tmp_path, [_record(20, 400, 500), _record(21, 500, 400)])
    if publication == 'partial':
        (tmp_path / 'reserves.json').unlink()
    output = tmp_path / 'polished.json'
    with pytest.raises(ValueError, match='Incomplete scan coverage'):
        polish(tmp_path, output)
    assert not output.exists()


def test_polish_checks_range_intervals_even_when_completed_count_matches(tmp_path):
    _standalone(tmp_path, load(profile='dynamic2048'), [_record(10, 200, 350)], total=2)
    with closing(sqlite3.connect(tmp_path / 'realm.sqlite')) as db, db:
        db.execute("UPDATE meta SET value='2' WHERE key='completed_seeds'")
    output = tmp_path / 'polished.json'
    with pytest.raises(ValueError, match='Incomplete scan coverage'):
        polish(tmp_path, output)
    assert not output.exists()


def test_polish_population_replays_complete_run_with_same_size_stale_cache(tmp_path):
    best = _record(10, 200, 350, center=(8, 0), radial_key=30)
    other_anchor = _record(10, 200, 350, center=(-8, 0), radial_key=40)['anchors'][0]
    reserve = _record(11, 300, 350, radial_key=50)
    following = _record(12, 400, 340)
    _standalone(tmp_path, load(profile='dynamic2048'), [
        {**best, 'anchors': [other_anchor, *best['anchors']]}, reserve, following,
    ], top_k=1)
    _cache(tmp_path, [_record(20, 500, 500), _record(21, 600, 400)])
    before = _hashes(tmp_path)
    _, _, records = population(tmp_path / 'realm.sqlite')
    assert records == [best, reserve]
    assert _hashes(tmp_path) == before


@pytest.mark.parametrize(('top_k', 'historical', 'selected'), [(0, False, 0), (1, True, 1), (60, False, 100)])
def test_polish_population_respects_saved_capacity(tmp_path, top_k, historical, selected):
    cfg = load(profile='dynamic2048')
    records = [_record(index, index, 600 - index) for index in range(101)]
    _standalone(tmp_path, cfg, records, top_k=top_k, historical=historical)
    _, _, chosen = population(tmp_path)
    assert chosen == records[:selected]


def test_polish_refuses_the_pre_mansion_rule_2670_checkpoint(tmp_path):
    if active_profile() != 'bedrock-26.70':
        pytest.skip('26.70 Mansion rule only')
    cfg = load(profile='dynamic2048')
    cfg['structures'].pop('mansion_rule')
    _standalone(tmp_path, cfg, [], top_k=0)
    before = _hashes(tmp_path)
    with pytest.raises(ValueError, match="requires structures.mansion_rule 'game_viability'"):
        polish(tmp_path, tmp_path / 'polished.json')
    assert _hashes(tmp_path) == before
