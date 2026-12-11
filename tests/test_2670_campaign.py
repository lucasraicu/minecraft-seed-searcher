"""Exercise the actual generated worker and merger on known nonempty intervals."""
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
from types import SimpleNamespace

import pytest
from seed_search.profile import active_profile
from seed_search.realm import campaign_manifest, cli
from seed_search.realm.cli import load
from scripts.merge_runs import merge_runs
from scripts.shard_campaign import partition_campaign, generate_scripts

pytestmark = pytest.mark.skipif(active_profile() != 'bedrock-26.70', reason='26.70 rehearsal baselines')


def run(script, **env):
    return subprocess.run(['bash', str(script)], env={**os.environ, 'PYTHON': sys.executable, **env},
                          capture_output=True, text=True)


def candidates(directory):
    with sqlite3.connect(directory / 'realm.sqlite') as db:
        return {(int(seed), tuple(a['evaluation_center']), a['baseline_score_observed'], a['radial_key'])
                for seed, raw in db.execute('select seed,result from candidates') for a in [json.loads(raw)]}


@pytest.mark.parametrize('start,count,k', [(1416782, 2, 50), (16520635, 6705, 1)])
def test_partition_matches_single(tmp_path, start, count, k):
    cfg = load(profile='dynamic2048')
    cfg['search']['top_k'] = k
    config = tmp_path / 'config.json'
    config.write_text(json.dumps(cfg))
    for n in (1, 2):
        root = tmp_path / str(n)
        shards = partition_campaign(count, n, threads=2, start_offset=start, config=str(config),
                                    output_dir_pattern=str(root / 'node-{node_id}'))
        for script in generate_scripts(shards, root):
            proc = run(script)
            assert proc.returncode == 0, proc.stderr
        manifest = root / 'campaign.json'
        sources = [Path(s.output_dir) for s in shards]
        merged = merge_runs(sources, root / 'merged', manifest=manifest)
        assert merged['total_seeds_scanned'] == count
        if n == 2:
            for invalid in ([sources[0]], [sources[0], sources[0]]):
                with pytest.raises(ValueError):
                    merge_runs(invalid, root / 'invalid', manifest=manifest)
    rows = candidates(tmp_path / '1/node-0')
    assert rows == candidates(tmp_path / '2/merged')
    if k == 50:
        assert rows == {(-8282482395026432135, (-56,-640), 393, 830461648)}
    else:
        assert len(json.loads((tmp_path / '1/node-0/reserves.json').read_text())) == 1
        assert len(rows) == 2


def test_preflight_refuses_before_output(tmp_path):
    shards = partition_campaign(1, 1, threads=2, output_dir_pattern=str(tmp_path / 'node-{node_id}'))
    script, = generate_scripts(shards, tmp_path)
    manifest = tmp_path / 'campaign.json'
    original = json.loads(manifest.read_text())
    for field, value in [('profile', 'bedrock-26.52'), ('release', {}), ('python_abi', 'wrong')]:
        manifest.write_text(json.dumps({**original, field: value}))
        assert run(script).returncode
        assert not Path(shards[0].output_dir).exists()
    manifest.write_text(json.dumps(original))
    # A worker wrapper which quietly dispatches a different interpreter must fail.
    shim = tmp_path / 'python-wrapper'
    import shlex
    shim.write_text(f'#!/bin/sh\nexec {shlex.quote(sys.executable)} "$@"\n')
    shim.chmod(0o755)
    assert 'Wrong Python interpreter' in run(script, PYTHON=str(shim)).stderr
    assert run(script, CHECKOUT=str(tmp_path)).returncode
    assert not Path(shards[0].output_dir).exists()


def test_merge_rejects_modified_source(tmp_path):
    shards = partition_campaign(4, 1, threads=1, output_dir_pattern=str(tmp_path / 'node-{node_id}'))
    script, = generate_scripts(shards, tmp_path)
    assert run(script).returncode == 0
    source = Path(shards[0].output_dir)
    manifest = tmp_path / 'campaign.json'
    with sqlite3.connect(source / 'realm.sqlite') as db:
        # Overlapping individually valid receipts still have the right union.
        row = db.execute("select * from ranges").fetchone()
        db.execute("insert into ranges values(?,?,?,?,?,?)", (f'{1:020d}', *row[1:]))
        db.commit()
        with pytest.raises(ValueError, match='overlapping'):
            merge_runs([source], tmp_path / 'out', manifest=manifest)
        db.execute('delete from ranges where start=?', (f'{1:020d}',))
        db.execute("update ranges set end=?", (f'{3:020d}',))
        db.commit()
        with pytest.raises(ValueError, match='Incomplete'):
            merge_runs([source], tmp_path / 'out', manifest=manifest)
        db.execute("update ranges set end=?", (f'{4:020d}',))
        ident = json.loads(db.execute("select value from meta where key='identity'").fetchone()[0])
        ident['native']['bedrock_profile'] = 'bedrock-26.52'
        db.execute("update meta set value=? where key='identity'", (json.dumps(ident),))
        db.commit()
        with pytest.raises(ValueError, match='identity'):
            merge_runs([source], tmp_path / 'out', manifest=manifest)


@pytest.mark.parametrize('output_state', ['new', 'existing', 'diagnostic'])
def test_refused_scan_cleans_up_only_its_empty_output(tmp_path, monkeypatch, output_state):
    output = tmp_path / 'node-0'
    shards = partition_campaign(1, 1, threads=1, output_dir_pattern=str(tmp_path / 'node-{node_id}'))
    generate_scripts(shards, tmp_path)
    if output_state == 'existing':
        output.mkdir()

    def refuse(argv):
        assert (output / 'campaign-launch.json').is_file()
        if output_state == 'diagnostic':
            (output / 'diagnostic.txt').write_text('scan refused')
        raise SystemExit(2)

    monkeypatch.setattr(cli, 'main', refuse)
    monkeypatch.setenv('PYTHON', sys.executable)
    args = SimpleNamespace(manifest=tmp_path / 'campaign.json', output=output, node=0,
                           start_index=0, count=1, sequence='permutation', low32=0,
                           native_build=shards[0].native_build, threads=1, batch_size=16384)
    with pytest.raises(SystemExit) as error:
        campaign_manifest.launch(args)
    assert error.value.code == 2
    assert not (output / 'campaign-launch.json').exists()
    assert output.exists() == (output_state != 'new')
    if output_state == 'diagnostic':
        assert (output / 'diagnostic.txt').read_text() == 'scan refused'
