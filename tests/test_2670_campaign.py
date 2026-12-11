"""Exercise the actual generated worker and merger on known nonempty intervals."""
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
from types import SimpleNamespace

import pytest
from seed_search import _blueprint_batch, _native
from seed_search.profile import active_profile
from seed_search.realm import campaign_manifest, cli
from seed_search.realm.cli import load
from seed_search.realm.native_identity import compiled_ice_veto
from seed_search.realm.reserve import selection_policy
from seed_search.realm.runner import _seed
from seed_search.realm.store import RealmStore, canonical, index_key
from scripts.merge_runs import merge_runs
from scripts.shard_campaign import build_merge_command, partition_campaign, generate_scripts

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
        merged = merge_runs(sources, root / 'merged', manifest=manifest, verify_scan_digests=True)
        assert merged['total_seeds_scanned'] == count
        if n == 2:
            for invalid in ([sources[0]], [sources[0], sources[0]]):
                with pytest.raises(ValueError):
                    merge_runs(invalid, root / 'invalid', manifest=manifest)
    # Changing a score keeps the seed, candidate count and both copies of the receipt digest.
    populated = next(source for source in sources if candidates(source))
    with sqlite3.connect(populated / 'realm.sqlite') as db:
        assert db.execute("UPDATE candidates SET result=json_set(result,'$.baseline_score_observed',9999)").rowcount
    command = build_merge_command(shards, master_output=str(tmp_path / 'corrupt'), manifest=manifest)
    proc = subprocess.run(['bash', '-c', command], env={**os.environ, 'PYTHON': sys.executable},
                          capture_output=True, text=True)
    assert proc.returncode != 0
    assert 'original scan digest' in proc.stderr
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


def test_campaign_records_actual_compiled_ice_veto_and_rejects_mismatched_worker(monkeypatch):
    cfg = load(profile='dynamic2048')
    expected = {'shipwreck': {'radius': 20, 'min_y': 4}, 'monument': {'radius': 28, 'min_y': -4}}
    assert compiled_ice_veto(_native.ffi, _native.lib) == expected
    assert campaign_manifest.checked_runtime(cfg, None, 1)['ice_caves_veto'] == expected

    class DifferentVeto:
        def __getattr__(self, name):
            return getattr(_blueprint_batch.lib, name)

        def ss_ice_veto_parameters(self, shipwreck_radius, shipwreck_min_y, monument_radius, monument_min_y):
            _blueprint_batch.lib.ss_ice_veto_parameters(shipwreck_radius, shipwreck_min_y,
                                                       monument_radius, monument_min_y)
            shipwreck_radius[0] += 4

    worker = SimpleNamespace(__file__=_blueprint_batch.__file__, ffi=_blueprint_batch.ffi, lib=DifferentVeto())
    monkeypatch.setattr(campaign_manifest, '_blueprint_batch', worker)
    with pytest.raises(ValueError, match='veto parameters differ'):
        campaign_manifest.checked_runtime(cfg, None, 1)


def _saved_evidence(db, cfg, idx):
    seed = str(_seed(idx, cfg['search']))
    cid = f'{seed}:0:0'
    seed_result = {'index': idx, 'seed': seed, 'anchor_ids': [cid]}
    candidate = {'id': cid, 'index': idx, 'seed': seed, 'qualification': 'PREDICTED',
                 'baseline_score_observed': 31}
    db.execute('INSERT INTO seeds VALUES (?,?,?)', (index_key(idx), seed, canonical(seed_result)))
    db.execute('INSERT INTO candidates VALUES (?,?,?,?,?)', (
        cid, index_key(idx), seed, candidate['qualification'], canonical(candidate)))


@pytest.fixture
def saved_campaign(tmp_path):
    """Two tiny persisted shards, independent of which seeds survive a live scan."""
    cfg = load(profile='dynamic2048')
    native = {'bedrock_profile': 'bedrock-26.70', 'record_computation_identity': {'sha256': {'bridge.c': 'fixture'}},
              'policy_sha256': 'fixture', 'ice_caves_veto': compiled_ice_veto(_native.ffi, _native.lib)}
    retention = {'mode': 'survivors', 'max_misses': cfg['search']['max_misses']}
    selection = selection_policy(cfg['search'].get('top_k', 0))
    identity = {'config': cfg, 'native': native, 'retention': retention, 'top_selection': selection,
                'center_refinement': 'native-grid-16-local-8-v1'}
    campaign = {'version': 1, 'profile': native['bedrock_profile'], 'config': cfg,
                'expected_native': campaign_manifest.portable(native), 'partition': [[0, 1], [1, 2]]}
    manifest = tmp_path / 'manifest.json'
    manifest.write_text(canonical(campaign))
    sources = [tmp_path / 's0', tmp_path / 's1']
    for idx, source in enumerate(sources):
        with RealmStore(source, identity=identity) as store:
            store.set_state('native_pipeline', {'interrupted': False, 'error': None})
            store.set_state('top_selection', selection)
            store.configure_range(idx, idx + 1)
            assert store.claim_range('fixture') == (idx, idx + 1)
            digest = 'a' * 64
            receipt = {'version': 'native-retention-receipt-v1', 'start': idx, 'end': idx + 1,
                       'retention': retention, 'inputs': 1, 'retained_inputs': 1, 'retained_anchors': 1,
                       'discovered_anchors': 1, 'input_decisions_sha256': 'b' * 64}
            with store.db:
                store.db.execute("UPDATE ranges SET status='complete',digest=?", (digest,))
                store.db.execute('INSERT INTO retention_receipts VALUES (?,?,?,?)',
                                 (index_key(idx), index_key(idx + 1), canonical(receipt), digest))
                _saved_evidence(store.db, cfg, idx)
                store._set('completed_seeds', 1)
                store._set('counts', {'scanned_inputs': 1, 'retained_inputs': 1, 'retained_anchors': 1,
                                      'discarded_inputs': 0, 'discovered_anchors': 1})
        (source / 'campaign-launch.json').write_text(canonical({'campaign': campaign_manifest.digest(campaign),
                                                                'node': idx}))
    return sources, manifest, cfg


@pytest.mark.parametrize(('edit', 'error'), [
    ("UPDATE meta SET value=json_set(value,'$.reserve_factor',1) WHERE key='top_selection'", 'candidate selection'),
    ("UPDATE meta SET value=json_remove(value,'$.center_refinement') WHERE key='identity'", 'center refinement'),
    ("UPDATE meta SET value=json_set(value,'$.error','failed final publish') WHERE key='native_pipeline'", 'final pipeline'),
    ('DELETE FROM retention_receipts', 'Missing retention receipt'),
    ("UPDATE retention_receipts SET digest=substr(digest,1,63)||'b'", 'Invalid retention receipt'),
    ("UPDATE retention_receipts SET receipt=json_set(receipt,'$.retained_anchors',2,'$.discovered_anchors',2)",
     'evidence counts differ'),
    ('DELETE FROM candidates', 'Missing retained candidate'),
    ('DELETE FROM seeds', 'Candidate evidence has no retained seed'),
])
def test_merge_checks_each_range_receipt_and_evidence(saved_campaign, tmp_path, edit, error):
    sources, manifest, _ = saved_campaign
    with sqlite3.connect(sources[0] / 'realm.sqlite') as db:
        db.execute(edit)
    with pytest.raises(ValueError, match=error):
        merge_runs(sources, tmp_path / 'merged', manifest=manifest)


def test_merge_refuses_retained_evidence_outside_its_shard(saved_campaign, tmp_path):
    sources, manifest, cfg = saved_campaign
    with sqlite3.connect(sources[0] / 'realm.sqlite') as db:
        _saved_evidence(db, cfg, 1)
    with pytest.raises(ValueError, match='outside completed range coverage'):
        merge_runs(sources, tmp_path / 'merged', manifest=manifest)


def test_merge_rejects_different_compiled_model_with_the_same_source_hashes(saved_campaign, tmp_path):
    sources, manifest, _ = saved_campaign
    with sqlite3.connect(sources[0] / 'realm.sqlite') as db:
        db.execute("UPDATE meta SET value=json_set(value,'$.native.ice_caves_veto.shipwreck.radius',24) "
                   "WHERE key='identity'")
    with pytest.raises(ValueError, match='frozen campaign identity'):
        merge_runs(sources, tmp_path / 'merged', manifest=manifest)


def _apply_score_revision(source, policy, number):
    policy_hash = campaign_manifest.digest(policy)
    revision = f'{number}-{policy_hash[:16]}'
    with sqlite3.connect(source / 'realm.sqlite') as db:
        db.execute("INSERT OR REPLACE INTO meta VALUES ('score_policy',?)", (canonical(policy),))
        db.execute("INSERT OR REPLACE INTO meta VALUES ('rescore_revision',?)", (canonical({
            'status': 'complete', 'phase': 'complete', 'policy': policy,
            'policy_sha256': policy_hash, 'id': revision}),))
        db.execute("UPDATE candidates SET result=json_set(result,'$.score_revision',?)", (revision,))


def test_merge_checks_effective_score_policy_and_retry_evidence(saved_campaign, tmp_path):
    sources, manifest, cfg = saved_campaign
    dest = tmp_path / 'merged'
    policy = {**cfg, 'scoring': {**cfg['scoring'], 'baseline_quality_cap': cfg['scoring']['baseline_quality_cap'] + 1}}
    _apply_score_revision(sources[0], policy, 1)
    with pytest.raises(ValueError, match='Mixed score revisions'):
        merge_runs(sources, dest, manifest=manifest)
    _apply_score_revision(sources[1], policy, 2)

    with sqlite3.connect(sources[1] / 'realm.sqlite') as db:
        db.execute("UPDATE meta SET value=json_set(value,'$.status','running') WHERE key='rescore_revision'")
    with pytest.raises(ValueError, match='Incomplete score revision'):
        merge_runs(sources, dest, manifest=manifest)
    _apply_score_revision(sources[1], policy, 2)

    with sqlite3.connect(sources[1] / 'realm.sqlite') as db:
        db.execute("UPDATE candidates SET result=json_remove(result,'$.score_revision')")
    with pytest.raises(ValueError, match='Mixed candidate score revisions'):
        merge_runs(sources, dest, manifest=manifest)
    _apply_score_revision(sources[1], policy, 2)

    with sqlite3.connect(sources[1] / 'realm.sqlite') as db:
        cid, = db.execute('SELECT id FROM candidates').fetchone()
        updated_variant = {'candidate_id': cid, 'variant': 'v1', 'center': [0, 0],
                           'result': {'score': 31, 'score_policy': policy['scoring']}}
        old_variant = {**updated_variant, 'result': {'score': 31, 'score_policy': cfg['scoring']}}
        db.execute("INSERT INTO variants VALUES (?,'v1','[0,0]',?)", (cid, canonical(old_variant)))
    with pytest.raises(ValueError, match='Mixed variant score revisions'):
        merge_runs(sources, dest, manifest=manifest)
    with sqlite3.connect(sources[1] / 'realm.sqlite') as db:
        db.execute('UPDATE variants SET result=?', (canonical(updated_variant),))

    assert merge_runs(sources, dest, manifest=manifest)['total_candidates'] == 2
    assert merge_runs(reversed(sources), dest, manifest=manifest)['total_candidates'] == 2
    with sqlite3.connect(sources[1] / 'realm.sqlite') as db:
        db.execute('DELETE FROM variants')
    with pytest.raises(ValueError, match='different campaign evidence'):
        merge_runs(sources, dest, manifest=manifest)
    with sqlite3.connect(dest / 'realm.sqlite') as db:
        assert db.execute('SELECT count(*) FROM variants').fetchone() == (1,)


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
