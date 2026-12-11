import hashlib
import json
from pathlib import Path
import sqlite3

import pytest

from seed_search.profile import active_profile
from seed_search.realm.cli import load
from seed_search.realm.polish import polish
from scripts.merge_runs import SCHEMA_SCRIPT
from seed_search.realm.leaderboard import install


@pytest.mark.parametrize("aggregate", [False, True])
def test_standalone_polish_preserves_input(tmp_path, aggregate):
    cfg = load(profile="dynamic2048")
    identity = dict(config=cfg, top_selection=dict(candidate_capacity=2))
    seed = "-8282482395026432135"
    raw = dict(seed=seed, id=seed, evaluation_center=[-56,-640],
               baseline_score_observed=393, radial_key=830461648, qualification='PREDICTED')
    with sqlite3.connect(tmp_path / 'realm.sqlite') as db:
        db.executescript(SCHEMA_SCRIPT)
        if aggregate:
            db.execute("insert into meta values ('aggregate_contract',?)", (json.dumps('aggregate-leaderboard-v1'),))
            db.execute("insert into merged_source_runs values ('s',?,'local')", (json.dumps(identity),))
            db.execute("insert into candidates values (?, '1416783', ?, 'PREDICTED', ?)", (seed,seed,json.dumps(raw)))
            db.commit()
            install(db)
        else:
            db.execute("insert into meta values ('identity',?)", (json.dumps(identity),))
            for name, value in [('top50.json',[dict(index=1416783,seed=seed,anchors=[raw])]), ('reserves.json',[]),
                                ('top50.json.selection.json',dict(primary_count=1,reserve_count=0))]:
                (tmp_path / name).write_text(json.dumps(value))
    inputs = list(tmp_path.iterdir())
    def hashes():
        return {p.name: hashlib.sha256(p.read_bytes()).digest() for p in inputs}
    before = hashes()
    result = polish(tmp_path, tmp_path / 'polished.json')
    assert hashes() == before
    record, = result['records']
    assert record['raw_rank'] == 1 and record['seed'] == seed
    if active_profile() == 'bedrock-26.70':
        assert record['anchors'][0]['evaluation_center'] == [56,-640]
        assert record['anchors'][0]['baseline_score_observed'] == 396


def test_polish_refuses_failed_native_pipeline(tmp_path):
    database = tmp_path / 'realm.sqlite'
    with sqlite3.connect(database) as db:
        db.executescript(SCHEMA_SCRIPT)
        state = {'error': 'final leaderboard publication failed'}
        db.execute("insert into meta values ('native_pipeline', ?)", (json.dumps(state),))
    output = tmp_path / 'polished.json'
    with pytest.raises(ValueError, match='Resume the run before polishing'):
        polish(tmp_path, output)
    assert not output.exists()


def test_polish_refuses_the_pre_mansion_rule_2670_checkpoint(tmp_path):
    if active_profile() != 'bedrock-26.70':
        pytest.skip('26.70 Mansion rule only')
    cfg = load(profile='dynamic2048')
    cfg['structures'].pop('mansion_rule')
    database = tmp_path / 'realm.sqlite'
    with sqlite3.connect(database) as db:
        db.executescript(SCHEMA_SCRIPT)
        db.execute("insert into meta values ('identity', ?)", (json.dumps(dict(config=cfg)),))
    for name, value in (
        ('top50.json', []),
        ('reserves.json', []),
        ('top50.json.selection.json', dict(primary_count=0, reserve_count=0)),
    ):
        (tmp_path / name).write_text(json.dumps(value))
    before = {p.name:p.read_bytes() for p in tmp_path.iterdir()}
    with pytest.raises(ValueError, match="requires structures.mansion_rule 'game_viability'"):
        polish(tmp_path, tmp_path / 'polished.json')
    assert {p.name:p.read_bytes() for p in tmp_path.iterdir()} == before
