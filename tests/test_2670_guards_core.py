"""Core version guards for the Bedrock 26.70 profile (workstream C5).

- Generation under 26.70 accepts only the v3 dynamic2048 policy, after preset aliases, YAML and
  stored configurations are resolved, with --profile before or after the subcommand.
  Inspection of stored records of any policy keeps working.
- A refused launch writes nothing: the output folder, its files and the database stay
  byte-identical (a fresh path is not even created). A valid launch publishes
  compatibility.json atomically before the scale gate reads it.
- Prediction provenance names the Overworld biome table actually used, with the base
  structure model kept separate. The Ice Caves luxury counts only for v3 under 26.70, so a
  synthetic Ice Caves name cannot score under 26.52.

Cases that only make sense under one profile skip under the other.
"""
import hashlib
import json
import sqlite3
from pathlib import Path

import numpy as np
import pytest
import yaml

from seed_search.profile import LEGACY_PROFILE, loaded_profile
from seed_search.realm import cli
from seed_search.realm.config import (ICE_CAVES_ACTIVE, dynamic_blueprint_config, dynamic_v2_blueprint_config,
                                      dynamic_v3_blueprint_config, marine_baseline_blueprint_config,
                                      prediction_source, require_supported_policy, two_group_blueprint_config)

PROFILE = loaded_profile()
only_2670 = pytest.mark.skipif(PROFILE != 'bedrock-26.70', reason='26.70 build only')
only_2652 = pytest.mark.skipif(PROFILE != LEGACY_PROFILE, reason='26.52 build only')
OTHER_PRESETS = ('dynamic1664', 'v2', 'dynamic-envelope-1664-v2', 'dynamic1664_v1', 'v1', 'marine2048',
                 'marine', 'twoGroup2048', 'two_group', 'origin')
V3_ALIASES = ('dynamic2048', 'v3', 'dynamic-envelope-2048-v3')
OTHER_CONFIGS = (dynamic_v2_blueprint_config, dynamic_blueprint_config, marine_baseline_blueprint_config,
                 two_group_blueprint_config)
NATIVE = ['--executor', 'native', '--native-threads', '2', '--native-batch-size', '256']


def snapshot(path):
    """Every file and folder under path with its bytes and mtime; None if path is absent."""
    root = Path(path)
    if not root.exists():
        return None
    entries = {}
    for item in sorted(root.rglob('*')):
        key = str(item.relative_to(root))
        if item.is_dir():
            entries[key] = 'dir'
        else:
            entries[key] = (hashlib.sha256(item.read_bytes()).hexdigest(), item.stat().st_mtime_ns)
    return entries


def refused(argv, capsys, match):
    with pytest.raises(SystemExit) as exc:
        cli.main(argv)
    assert exc.value.code == 2
    err = capsys.readouterr().err
    assert match in err, err
    return err


def scan(output, count=8, *extra):
    return ['scan', '--count', str(count), '--output', str(output), *NATIVE, *extra]


@pytest.fixture(scope='module')
def stored_run(tmp_path_factory):
    """A small finished native v3 run, made once and copied by tests that need one."""
    run = tmp_path_factory.mktemp('stored') / 'run'
    cli.main(scan(run))
    return run


def copy_run(stored_run, tmp_path):
    import shutil
    target = tmp_path / 'run'
    shutil.copytree(stored_run, target)
    return target


# --profile placement -------------------------------------------------------------------------

class _Stop(Exception):
    pass


@pytest.mark.parametrize('argv', [
    ['--profile', 'dynamic1664', 'scan', '--count', '1', '--output', 'X'],
    ['scan', '--profile', 'dynamic1664', '--count', '1', '--output', 'X'],
    ['--profile=dynamic1664', 'scan', '--count', '1', '--output', 'X'],
    ['scan', '--count', '1', '--output', 'X', '--profile=dynamic1664'],
    ['--profile', 'dynamic1664', 'compatibility'],
    ['compatibility', '--profile', 'dynamic1664'],
])
def test_profile_is_read_in_either_position(argv, monkeypatch, tmp_path):
    """The subcommand's default no longer erases a global --profile (it used to become v3)."""
    seen = []

    def load(path=None, profile=None):
        seen.append(profile)
        raise _Stop
    monkeypatch.setattr(cli, 'load', load)
    argv = [str(tmp_path / 'out') if a == 'X' else a for a in argv]
    with pytest.raises(_Stop):
        cli.main(argv)
    assert seen == ['dynamic1664']


def test_conflicting_profiles_are_refused_and_equal_aliases_accepted(monkeypatch, capsys, tmp_path):
    out = str(tmp_path / 'out')
    refused(['--profile', 'v2', 'scan', '--profile', 'v3', '--count', '1', '--output', out, '--dry-run'],
            capsys, 'Conflicting --profile values')
    assert not (tmp_path / 'out').exists()
    result = cli.main(['--profile', 'v3', 'scan', '--profile', 'dynamic2048', '--count', '1', '--output', out,
                       '--dry-run'])
    assert result['executed_seeds'] == 0
    assert not (tmp_path / 'out').exists()


# Supported policy ------------------------------------------------------------------------------

@pytest.mark.parametrize('make', OTHER_CONFIGS)
def test_policy_guard_follows_the_loaded_profile(make):
    cfg = make()
    if PROFILE == LEGACY_PROFILE:
        require_supported_policy(cfg)
    else:
        with pytest.raises(ValueError, match='supports only the v3 dynamic2048 policy'):
            require_supported_policy(cfg)
    require_supported_policy(dynamic_v3_blueprint_config())


@only_2670
def test_v3_with_another_deployment_is_not_dynamic2048():
    cfg = dynamic_v3_blueprint_config()
    cfg['deployment'] = {'overworld_side_blocks': 1664, 'nether_side_blocks': 832}
    with pytest.raises(ValueError, match='supports only the v3 dynamic2048 policy'):
        require_supported_policy(cfg)


@only_2670
@pytest.mark.parametrize('preset', OTHER_PRESETS)
@pytest.mark.parametrize('position', ['global', 'subcommand'])
def test_other_presets_are_refused_in_both_positions(preset, position, capsys, tmp_path):
    out = tmp_path / 'out'
    base = ['scan', '--count', '1', '--output', str(out), '--dry-run']
    argv = ['--profile', preset, *base] if position == 'global' else [*base[:1], '--profile', preset, *base[1:]]
    refused(argv, capsys, 'supports only the v3 dynamic2048 policy')
    assert not out.exists()


@only_2670
@pytest.mark.parametrize('preset', V3_ALIASES)
def test_v3_aliases_resolve(preset, tmp_path):
    result = cli.main(['--profile', preset, 'scan', '--count', '1', '--output', str(tmp_path / 'o'), '--dry-run'])
    assert result['executed_seeds'] == 0


@only_2670
@pytest.mark.parametrize('command', [['compatibility'], ['doctor'], ['raw-scan', '--output', 'X', '--count', '1'],
                                     ['benchmark', '--count', '1', '--workers', '1', '--output', 'X']])
def test_other_generation_commands_refuse_other_presets(command, capsys, tmp_path):
    command = [str(tmp_path / 'x') if a == 'X' else a for a in command]
    refused(['--profile', 'dynamic1664', *command], capsys, 'supports only the v3 dynamic2048 policy')
    assert not (tmp_path / 'x').exists()


@only_2670
def test_yaml_with_another_policy_is_refused(capsys, tmp_path):
    path = tmp_path / 'v2.yaml'
    path.write_text(yaml.safe_dump(dynamic_v2_blueprint_config()))
    refused(['--config', str(path), 'scan', '--count', '1', '--output', str(tmp_path / 'o'), '--dry-run'],
            capsys, 'supports only the v3 dynamic2048 policy')
    assert not (tmp_path / 'o').exists()


def _stored_policy_run(tmp_path, cfg):
    from seed_search.realm.store import RealmStore
    run = tmp_path / 'stored-policy'
    with RealmStore(run, identity={'config': cfg, 'count': 4, 'start_index': 0}):
        pass
    return run


@only_2670
def test_stored_other_policy_cannot_resume_but_stays_inspectable(capsys, tmp_path):
    run = _stored_policy_run(tmp_path, dynamic_v2_blueprint_config())
    before = snapshot(run)
    refused(['resume', '--run', str(run)], capsys, 'supports only the v3 dynamic2048 policy')
    assert snapshot(run) == before
    status = cli.main(['status', '--run', str(run)])
    assert status['completed_seeds'] == 0


@only_2670
@pytest.mark.parametrize('make', OTHER_CONFIGS)
def test_programmatic_launchers_refuse_other_policies(make, tmp_path):
    from seed_search.realm.native_batch import Prototype, persist_pipeline, persist_scan, run_native_scan
    from seed_search.realm.runner import run_scan
    cfg = make()
    out = tmp_path / 'p'
    for launch in (lambda: run_scan(cfg, out, 4), lambda: run_scan(cfg, out, 4, execution='native'),
                   lambda: run_native_scan(cfg, out, 4)):
        with pytest.raises(ValueError, match='supports only the v3 dynamic2048 policy'):
            launch()
    try:
        prototype = Prototype(None, cfg)
    except ValueError:
        prototype = None  # This preset has no native route at all.
    if prototype is not None:
        for launch in (lambda: persist_pipeline(prototype, out, 4), lambda: persist_scan(prototype, out, 4)):
            with pytest.raises(ValueError, match='supports only the v3 dynamic2048 policy'):
                launch()
    assert not out.exists()


# No writes before validation ------------------------------------------------------------------

@pytest.mark.parametrize('case', ['fresh', 'empty'])
@pytest.mark.parametrize('reason,argv,match', [
    ('above pilot without scale', ['scan', '--count', '1001', *NATIVE], 'prediction scale'),
    ('python compact retention', ['scan', '--count', '1', '--retention', 'survivors'], 'Compact retention requires'),
    ('wrong build', ['scan', '--count', '1', *NATIVE, '--native-build', 'BUILD'], ''),
    ('resume of nothing', ['resume'], 'No Realm checkpoint exists to resume'),
])
def test_refused_launch_leaves_fresh_and_empty_outputs_untouched(case, reason, argv, match, capsys, tmp_path):
    out = tmp_path / 'out'
    if case == 'empty':
        out.mkdir()
    build = tmp_path / 'bogus-build'
    build.mkdir()
    (build / 'identity.json').write_text('{}')
    argv = [str(build) if a == 'BUILD' else a for a in argv]
    argv = [*argv, '--run', str(out)] if argv[0] == 'resume' else [*argv, '--output', str(out)]
    before = snapshot(out)
    with pytest.raises(SystemExit):
        cli.main(argv)
    assert match in capsys.readouterr().err
    assert snapshot(out) == before


@pytest.mark.parametrize('pin', ['target_version', 'bds_version'])
def test_wrong_pin_yaml_is_refused_before_any_write(pin, capsys, tmp_path):
    cfg = dynamic_v3_blueprint_config()
    cfg['game'][pin] = {'target_version': '26.70', 'bds_version': '1.26.70.3'}[pin] if PROFILE == LEGACY_PROFILE \
        else {'target_version': '26.52', 'bds_version': '1.26.52.3'}[pin]
    path = tmp_path / 'pins.yaml'
    path.write_text(yaml.safe_dump(cfg))
    out = tmp_path / 'out'
    refused(['--config', str(path), 'scan', '--count', '1', '--output', str(out)], capsys, pin)
    assert not out.exists()


def test_existing_database_without_resume_is_refused_and_unchanged(stored_run, capsys, tmp_path):
    run = copy_run(stored_run, tmp_path)
    (run / 'compatibility.json').write_text('{"sentinel": "an older report must not be relabelled"}\n')
    before = snapshot(run)
    assert '.realm-scan.lock' in before and 'realm.sqlite' in before
    refused(scan(run), capsys, 'Realm run already exists')
    refused([*scan(run), '--dry-run'], capsys, 'Realm run already exists')
    assert snapshot(run) == before


def test_refused_resume_of_an_aggregate_is_unchanged(capsys, tmp_path):
    run = tmp_path / 'aggregate'
    run.mkdir()
    db = sqlite3.connect(run / 'realm.sqlite')
    db.execute('CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL)')
    db.execute("INSERT INTO meta VALUES('aggregate_contract','1'),('schema','1'),('identity',?)",
               (json.dumps({'config': dynamic_v3_blueprint_config()}),))
    db.commit()
    db.close()
    before = snapshot(run)
    refused(['resume', '--run', str(run)], capsys, 'Read-only aggregate')
    assert snapshot(run) == before


def test_missing_or_stale_report_refuses_a_programmatic_large_launch(tmp_path):
    from seed_search.realm.runner import run_scan
    cfg = dynamic_v3_blueprint_config()
    missing = tmp_path / 'missing'
    with pytest.raises(ValueError, match='requires persisted compatibility.json'):
        run_scan(cfg, missing, 1001, allow_prediction_scale=True, execution='native', native_threads=2)
    assert not missing.exists()
    stale = tmp_path / 'stale'
    stale.mkdir()
    report = cli.report(cfg)
    report['target_version'] = '26.52' if PROFILE != LEGACY_PROFILE else '26.70'
    (stale / 'compatibility.json').write_text(json.dumps(report))
    before = snapshot(stale)
    with pytest.raises(ValueError, match='does not match the pinned Realm provider'):
        run_scan(cfg, stale, 1001, allow_prediction_scale=True, execution='native', native_threads=2)
    assert snapshot(stale) == before
    # A stale report handed to the launcher is validated before it would be written.
    with pytest.raises(ValueError, match='does not match the pinned Realm provider'):
        run_scan(cfg, stale, 1001, allow_prediction_scale=True, execution='native', native_threads=2,
                 compatibility=report)
    assert snapshot(stale) == before


def test_resume_with_changed_top_k_is_refused_before_opening(stored_run, capsys, tmp_path):
    from seed_search.realm.native_batch import Prototype, persist_pipeline
    run = copy_run(stored_run, tmp_path)
    before = snapshot(run)
    with pytest.raises(ValueError, match='Top-K capacity cannot change on resume'):
        persist_pipeline(Prototype(None, dynamic_v3_blueprint_config()), run, 8, resume=True, top_k=3)
    assert snapshot(run) == before


def test_a_held_lock_refuses_without_rewriting_the_lock_file(stored_run, tmp_path):
    import fcntl
    from seed_search.realm.runner import run_scan
    run = copy_run(stored_run, tmp_path)
    before = snapshot(run)
    with (run / '.realm-scan.lock').open('r') as holder:
        fcntl.flock(holder.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        with pytest.raises(ValueError, match='Another Realm scanner owns this run'):
            run_scan(dynamic_v3_blueprint_config(), run, 8, resume=True, execution='native', native_threads=2)
    assert snapshot(run) == before


# Cross-review regressions (Codex, 9d7110d) -----------------------------------------------------

@pytest.mark.parametrize('argv,match', [
    (['--profile', 'v2', 'resume'], 'Run configuration differs'),
    (['resume', '--profile', 'v2'], 'Run configuration differs'),
    (['resume', '--profile', 'no-such-profile'], 'no-such-profile'),
    (['--config', 'MISSING', 'resume'], 'MISSING'),
])
def test_resume_honours_explicit_profile_and_config(argv, match, stored_run, capsys, tmp_path):
    run = copy_run(stored_run, tmp_path)
    argv = [str(tmp_path / 'missing.yaml') if a == 'MISSING' else a for a in argv]
    match = str(tmp_path / 'missing.yaml') if match == 'MISSING' else match
    before = snapshot(run)
    refused([*argv, '--run', str(run)], capsys, match)
    assert snapshot(run) == before


def test_resume_with_a_matching_explicit_profile_is_accepted(stored_run, tmp_path):
    run = copy_run(stored_run, tmp_path)
    status = cli.main(['resume', '--profile', 'dynamic2048', '--run', str(run)])
    assert status['completed_seeds'] == 8


def test_python_scan_api_refuses_a_v3_config_pinned_to_another_version(tmp_path):
    from seed_search.realm.runner import run_scan
    cfg = dynamic_v3_blueprint_config()
    cfg['game']['target_version'] = '26.70' if PROFILE == LEGACY_PROFILE else '26.52'
    out = tmp_path / 'pinned'
    for options in ({'execution': 'python'},
                    {'execution': 'python', 'evaluator': 'test_realm_workers:fake_evaluator'},
                    {'execution': 'native', 'native_threads': 2}):
        with pytest.raises(ValueError, match='targets Bedrock'):
            run_scan(cfg, out, 4, **options)
    assert not out.exists()


@only_2652
def test_legacy_custom_worker_refuses_a_foreign_partial_game_pin(tmp_path):
    from seed_search.realm.runner import run_scan

    cfg = {'search': {}, 'game': {'target_version': '26.70'}}
    out = tmp_path / 'pinned'
    with pytest.raises(ValueError, match='targets Bedrock'):
        run_scan(cfg, out, 1, evaluator='test_realm_workers:fake_evaluator')
    assert not out.exists()


@only_2670
@pytest.mark.parametrize('command', [['terrain'], ['verify-terrain', '--variant', 'v1'], ['inventory']])
def test_refused_command_on_an_old_policy_checkpoint_changes_nothing(command, capsys, tmp_path):
    run = _stored_policy_run(tmp_path, dynamic_v2_blueprint_config())
    db = sqlite3.connect(run / 'realm.sqlite')  # an older checkpoint: RealmStore would migrate it
    db.execute('DROP TABLE inventory_work')
    db.commit()
    db.close()
    before = snapshot(run)
    refused([command[0], '--run', str(run), *command[1:]], capsys, 'supports only the v3 dynamic2048 policy')
    assert snapshot(run) == before


@pytest.mark.parametrize('command,match', [
    (['terrain'], 'Terrain workflow is not applicable'),
    (['terrain', '--variant', 'v1'], 'Terrain workflow is not applicable'),
    (['verify-terrain', '--variant', 'v1'], 'Terrain verification is not applicable'),
])
def test_terrain_refusal_on_an_older_v3_checkpoint_changes_nothing(command, match, stored_run, capsys, tmp_path):
    run = copy_run(stored_run, tmp_path)
    db = sqlite3.connect(run / 'realm.sqlite')  # an older checkpoint: RealmStore would migrate it
    db.execute('DROP TABLE inventory_work')
    db.commit()
    db.close()
    before = snapshot(run)
    refused([command[0], '--run', str(run), *command[1:]], capsys, match)
    assert snapshot(run) == before


def _set_meta(run, key, value, keep_open=False):
    db = sqlite3.connect(run / 'realm.sqlite')
    db.execute('PRAGMA wal_autocheckpoint=0')
    db.execute("INSERT INTO meta VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
               (key, json.dumps(value)))
    db.commit()
    if keep_open:
        return db
    db.close()


def test_resume_with_a_conflicting_stored_range_changes_nothing(stored_run, capsys, tmp_path):
    run = copy_run(stored_run, tmp_path)
    _set_meta(run, 'range', [0, 4])
    assert not (run / 'realm.sqlite-wal').exists()
    before = snapshot(run)
    refused(['resume', '--run', str(run)], capsys, 'Resume range differs from checkpoint')
    assert snapshot(run) == before


def test_python_resume_with_a_conflicting_stored_range_changes_nothing(tmp_path):
    from seed_search.realm.runner import run_scan
    from seed_search.realm.store import RealmStore
    cfg = dynamic_v3_blueprint_config()
    identity = {'config': cfg, 'count': 4, 'start_index': 0, 'evaluator': 'seed_search.realm.baseline:evaluate_seed'}
    run = tmp_path / 'python'
    with RealmStore(run, identity=identity) as store:
        store.configure_range(0, 4)
    (run / '.realm-scan.lock').write_text('')
    before = snapshot(run)
    with pytest.raises(ValueError, match='Resume range differs from checkpoint'):
        run_scan(cfg, run, 8, resume=True, identity=identity, compatibility=cli.report(cfg))
    assert snapshot(run) == before


def _crashed_copy(stored_run, tmp_path, key, value):
    """A checkpoint as a killed writer leaves it: the change only in a live WAL, no -shm."""
    import shutil
    live = copy_run(stored_run, tmp_path)
    db = _set_meta(live, key, value, keep_open=True)
    try:
        crashed = tmp_path / 'crashed'
        crashed.mkdir()
        for name in ('realm.sqlite', 'realm.sqlite-wal', 'compatibility.json', '.realm-scan.lock'):
            shutil.copy2(live / name, crashed / name)
    finally:
        db.close()
    assert (crashed / 'realm.sqlite-wal').stat().st_size > 0
    return crashed


def test_inspection_of_a_live_wal_reads_it_and_changes_nothing(stored_run, capsys, tmp_path):
    from seed_search.realm.store import inspect_checkpoint
    run = _crashed_copy(stored_run, tmp_path, 'range', [0, 4])
    before = snapshot(run)
    assert inspect_checkpoint(run, resume=True).get_state('range') == [0, 4]  # read from the WAL
    refused(['resume', '--run', str(run)], capsys, 'Resume range differs from checkpoint')
    refused(['resume', '--profile', 'v2', '--run', str(run)], capsys, 'Run configuration differs')
    assert snapshot(run) == before
    assert not (run / 'realm.sqlite-shm').exists()


def test_status_reads_a_checkpoint_whose_writer_is_live(stored_run, tmp_path):
    run = copy_run(stored_run, tmp_path)
    writer = _set_meta(run, 'sentinel', 1, keep_open=True)
    try:
        assert cli.main(['status', '--run', str(run)])['completed_seeds'] == 8
    finally:
        writer.close()


@pytest.mark.parametrize('live_wal', [False, True])
def test_reserve_reads_leave_the_checkpoint_unchanged(live_wal, stored_run, tmp_path):
    from seed_search.realm.reserve import compatible_resume_identity, resume_policy
    run = _crashed_copy(stored_run, tmp_path, 'sentinel', 1) if live_wal else copy_run(stored_run, tmp_path)
    before = snapshot(run)
    policy, bind = resume_policy(run, 50, True)
    assert bind and policy['top_k'] == 50
    with pytest.raises(ValueError, match='Top-K capacity cannot change'):
        resume_policy(run, 3, True)
    attempted = {'config': dynamic_v3_blueprint_config()}
    assert compatible_resume_identity(run, attempted) == attempted
    assert snapshot(run) == before
    assert not (run / 'realm.sqlite-shm').exists()


def test_a_checkpoint_between_the_two_copies_is_not_read_stale(stored_run, monkeypatch, tmp_path):
    from seed_search.realm import store
    run = copy_run(stored_run, tmp_path)
    writer = _set_meta(run, 'range', [0, 4], keep_open=True)
    real = store._snapshot_file
    calls = []

    def racing(source, target):
        real(source, target)
        calls.append(source.name)
        if calls == ['realm.sqlite']:  # after the first database copy: change, then checkpoint
            writer.execute("UPDATE meta SET value=? WHERE key='range'", (json.dumps([0, 6]),))
            writer.commit()
            writer.execute('PRAGMA wal_checkpoint(TRUNCATE)')
    monkeypatch.setattr(store, '_snapshot_file', racing)
    try:
        assert store.read_checkpoint_meta(run)['range'] == [0, 6]
    finally:
        writer.close()
    assert calls.count('realm.sqlite') == 2


@only_2670
def test_merging_2670_runs_without_a_campaign_manifest_is_refused(stored_run, tmp_path):
    """Kept under 26.70 for the merge tests that conftest skips there (they merge without a manifest)."""
    from scripts.merge_runs import merge_runs
    source = copy_run(stored_run, tmp_path)  # merge_runs reads with mode=ro, which leaves -wal/-shm beside a source
    with pytest.raises(ValueError, match='A campaign manifest is required for this profile'):
        merge_runs([source], tmp_path / 'merged')
    # merge_runs creates the empty destination folder before refusing (workstream X follow-up); no file is written.
    assert not [p for p in (tmp_path / 'merged').rglob('*') if p.is_file()]


# Valid launches ---------------------------------------------------------------------------------

def test_valid_above_pilot_scan_publishes_the_report_then_resumes(capsys, tmp_path):
    cfg = dynamic_v3_blueprint_config()
    count = cfg['search']['pilot_limit'] + 24
    run = tmp_path / 'large'
    first = cli.main(scan(run, count, '--prediction-scale', '--stop-after', '512'))
    assert first['completed_seeds'] == 512
    report = json.loads((run / 'compatibility.json').read_text())
    assert report == json.loads(json.dumps(cli.report(cfg)))
    assert (report['target_version'], report['bds_version']) == (cfg['game']['target_version'],
                                                                 cfg['game']['bds_version'])
    assert not list(run.glob('.compatibility.json.*'))
    assert (run / '.realm-scan.lock').read_text().isdigit()
    capsys.readouterr()
    refused(['resume', '--run', str(run)], capsys, 'prediction scale')
    resumed = cli.main(['resume', '--run', str(run), '--prediction-scale'])
    assert resumed['completed_seeds'] == count


def test_dry_run_writes_nothing(tmp_path):
    out = tmp_path / 'dry'
    result = cli.main(scan(out, 2000, '--dry-run'))
    assert result['requires_explicit_prediction_scale'] is True
    assert not out.exists()


# Provenance labels -------------------------------------------------------------------------------

def test_prediction_source_names_the_overworld_table_and_keeps_the_structure_model():
    if PROFILE == LEGACY_PROFILE:
        assert prediction_source() == ('MC_26_50 3D biome prediction at four fixed Y planes; '
                                       'not actual surface/cave generation')
    else:
        source = prediction_source()
        assert source.startswith('MC_26_60 Overworld biome table')
        assert 'structures and Nether: MC_26_50' in source
        cfg = dynamic_v3_blueprint_config()
        assert (cfg['game']['backend_model'], cfg['game']['overworld_biome_table']) == ('MC_26_50', 'MC_26_60')
        assert cli.report(cfg)['prediction_model'] == 'MC_26_50'


def test_native_records_carry_the_profile_source():
    from seed_search.realm.native_batch import Prototype
    with Prototype(None, dynamic_v3_blueprint_config()).sweep([456], fixtures=[(0, 0, -1)]) as batch:
        anchor = batch.records()[0]['anchors'][0]
    assert anchor['biomes']['source'] == prediction_source()


# Ice Caves luxury gating ---------------------------------------------------------------------------

def test_ice_caves_flag_follows_the_profile():
    assert ICE_CAVES_ACTIVE == (PROFILE == 'bedrock-26.70')


def test_synthetic_ice_caves_scores_only_under_2670():
    from seed_search.realm.blueprint import ICE_CAVES_LUXURY_POINTS, dynamic_v3_score, luxury_biome_names
    gained = dynamic_v3_score({}, ['ice_caves'])[0] - dynamic_v3_score({}, [])[0]
    names = luxury_biome_names([{'biome': 'ice_caves', 'coordinate': [0, 0, 0]}])
    if ICE_CAVES_ACTIVE:
        assert gained == ICE_CAVES_LUXURY_POINTS and names == ['ice_caves']
    else:
        assert gained == 0 and names == []


class _Sampler:
    """Ice Caves on the cave planes, plains on the surface, Nether wastes below."""

    def __init__(self):
        from seed_search.backend import biome_name
        ids = {biome_name(i): i for i in range(256)}
        self.ice, self.plains, self.nether = ids['ice_caves'], ids['plains'], ids['nether_wastes']

    def sample(self, points, dimension=0):
        points = np.asarray(points)
        if dimension == -1:
            return np.full(len(points), self.nether, dtype=np.int32)
        return np.where(np.isin(points[:, 1], (0, -48)), self.ice, self.plains).astype(np.int32)


@pytest.mark.parametrize('v2,v3', [(False, False), (True, False), (True, True)])
def test_palette_ice_caves_luxury_is_v3_and_2670_only(v2, v3):
    from seed_search.realm.dynamic import PaletteIndex
    index = PaletteIndex(_Sampler(), dynamic_v3_blueprint_config()['biomes'], v2=v2, v3=v3,
                         overworld_half=1024, nether_half=512)
    assert ('ice_caves' in index.luxuries((0, 0))) == (v3 and ICE_CAVES_ACTIVE)


@pytest.mark.parametrize('make', [dynamic_v3_blueprint_config, dynamic_v2_blueprint_config])
def test_native_ice_caves_membership_is_v3_and_2670_only(make):
    from seed_search.backend import biome_name
    from seed_search.realm.native_batch import Prototype
    ids = {biome_name(i): i for i in range(256)}
    members = Prototype(None, make()).policy.bonus_biome_members
    expected = ICE_CAVES_ACTIVE and make is dynamic_v3_blueprint_config
    assert bool(members[ids['ice_caves']] & (1 << 10)) == expected
    assert all(not members[i] & (1 << 10) for name, i in ids.items() if name != 'ice_caves')
