import json
import sqlite3
from contextlib import closing

import pytest

from seed_search.realm.leaderboard import install
from seed_search.realm.reserve import selection_policy
from seed_search.realm.store import index_key
from seed_search.web import parallel_sweep


CFG = {'search': {'top_k': 50}}
BUILD = {'extension_sha256': 'test-native', 'runtime_sha256': 'test-openmp'}


def checkpoint(path, first, end, completed, rankings, *, ranges=None):
    path.mkdir(exist_ok=True)
    with closing(sqlite3.connect(path / 'realm.sqlite')) as db, db:
        db.executescript("""
            CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE ranges(start TEXT, end TEXT, status TEXT);
            CREATE TABLE candidates(id TEXT PRIMARY KEY, idx TEXT, seed TEXT, qualification TEXT, result TEXT);
        """)
        identity = dict(start_index=first, count=end-first, native_build='/test/build',
                        native=BUILD, config=CFG, retention={'mode': 'survivors'})
        meta = dict(identity=identity, completed_seeds=completed, top_selection=selection_policy(50))
        db.executemany('INSERT INTO meta VALUES (?,?)', ((k, json.dumps(v)) for k,v in meta.items()))
        spans = [(first, first+completed)] if ranges is None else ranges
        db.executemany('INSERT INTO ranges VALUES (?, ?, ?)',
                       [(index_key(lo), index_key(hi), 'complete') for lo,hi in spans])
        for index, seed, score, radial in rankings:
            candidate = dict(id=f'{seed}:{radial}:0', seed=str(seed), qualification='PREDICTED',
                             screening_revision='dynamic-envelope-2048-v3', evaluation_center=[radial, 0],
                             baseline_score_observed=score, radial_key=radial, origin_distance_squared=radial**2)
            db.execute('INSERT INTO candidates VALUES (?, ?, ?, ?, ?)',
                       (candidate['id'], index_key(index), candidate['seed'], 'PREDICTED', json.dumps(candidate)))
        db.commit()
        install(db)


def create_split(path):
    return parallel_sweep.create(path, first=100, count=300, completed=100, batch=10,
                                 cfg=CFG, build='/test/build', original=True, native=BUILD)


def test_split_keeps_frozen_prefix_and_merges_100_unique_seeds(tmp_path):
    original = [(i, i, 500, i-100) for i in range(100, 150)]
    left = [(i, i, 500, i-200) for i in range(200, 275)]
    right = [(i, i, 600, i-300) for i in range(300, 330)]
    # One input has two centers. Keep only its better center.
    right += [(300, 300, 599, 100)]
    checkpoint(tmp_path, 100, 400, 100, original)
    before = (tmp_path / 'realm.sqlite').read_bytes()
    plan = create_split(tmp_path)
    assert plan['ranges'] == [[200, 300], [300, 400]]
    checkpoint(tmp_path / 'half-1', 200, 300, 100, left)
    checkpoint(tmp_path / 'half-2', 300, 400, 100, right)
    assert parallel_sweep.progress(tmp_path, plan, verify_coverage=True) == (300, 156)
    policy, primary, primary_count, reserve_count = parallel_sweep.leaderboard(tmp_path, plan)
    _, reserve, _, _ = parallel_sweep.leaderboard(tmp_path, plan, view='reserve')
    top = primary + reserve
    assert (primary_count, reserve_count) == (50, 50)
    prefix_order = [seed for rank in range(35) for seed in (rank+100, rank+200)]
    assert [int(record[0]) for record in top] == list(range(300, 330)) + prefix_order
    assert policy['top_k'] == 50 and len(top) == 100
    assert parallel_sweep.leaderboard(tmp_path, plan, view='reserve', offset=4, limit=1)[1] == reserve[4:5]
    assert parallel_sweep.candidate_source(tmp_path, plan, '300:0:0')[0] == tmp_path / 'half-2'
    assert (tmp_path / 'realm.sqlite').read_bytes() == before
    with closing(sqlite3.connect(tmp_path / 'realm.sqlite')) as db, db:
        db.execute("UPDATE meta SET value='110' WHERE key='completed_seeds'")
    with pytest.raises(ValueError, match='differ'):
        parallel_sweep.progress(tmp_path, plan)


def test_split_rejects_gapped_original_coverage(tmp_path):
    checkpoint(tmp_path, 100, 400, 100, [], ranges=[(100, 149), (150, 201)])
    with pytest.raises(ValueError, match='gap'):
        create_split(tmp_path)
    assert not (tmp_path / parallel_sweep.MANIFEST).exists()


@pytest.mark.parametrize('start,end,batch,expected', [
    (3, 4, 16, [[3, 4]]),
    (3, 6, 16, [[3, 4], [4, 6]]),
    (3, 36, 16, [[3, 19], [19, 36]]),
])
def test_partition_boundaries(start, end, batch, expected):
    assert parallel_sweep.partition(start, end, batch) == expected


def test_retry_empty_child_keeps_abandoned_files(tmp_path):
    half = tmp_path / 'half-1'
    half.mkdir()
    with closing(sqlite3.connect(half / 'realm.sqlite')) as db:
        db.execute('CREATE TABLE meta(key TEXT, value TEXT)')
    plan = dict(config={'search': {'max_misses': 0}}, build='/test/build', batch=10)
    command = parallel_sweep._command(half, (100, 200), plan, tmp_path / 'policy.json', 17)
    assert 'scan' in command and command[command.index('--native-threads')+1] == '17'
    assert not half.exists()
    assert len(list(tmp_path.glob('.uninitialized-half-1-*/realm.sqlite'))) == 1
