"""Mansion rule selection, validation and configuration identity (Bedrock 26.70 Mansion plan, M1).

- structures.mansion_rule: 'game_viability' (the game's own Mansion viability check: Dark Forest,
  Dark Forest Hills or Pale Garden over the 32-block area) or 'dark_forest_y63' (additionally Dark
  Forest at the start, Y=63). Only the 26.70 v3 preset carries the key; an absent key means
  'dark_forest_y63', so 26.52 and every historical preset keep their configuration identity.
- Generation under 26.70 accepts only 'game_viability'; stored runs made before the rule stay
  inspectable but cannot resume, and the refusal writes nothing.
- The value is validated on every load path: direct Python, YAML, stored identities.
"""
import copy
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

from seed_search.profile import LEGACY_PROFILE, loaded_profile
from seed_search.realm import cli
from seed_search.realm.config import (GAME_MANSION_RULE, LEGACY_MANSION_RULE, blueprint_config, default_config,
                                      dynamic_blueprint_config, dynamic_v2_blueprint_config,
                                      dynamic_v3_blueprint_config, locked_blueprint_config, mansion_rule,
                                      marine_baseline_blueprint_config, origin_blueprint_config,
                                      outpost_blueprint_config, require_supported_policy, river_blueprint_config,
                                      two_group_blueprint_config, validate_config)
from seed_search.realm.store import canonical, semantic_identity

PROFILE = loaded_profile()
only_2670 = pytest.mark.skipif(PROFILE != 'bedrock-26.70', reason='26.70 build only')
only_2652 = pytest.mark.skipif(PROFILE != LEGACY_PROFILE, reason='26.52 build only')
ROOT = Path(__file__).resolve().parents[1]
HISTORICAL = (blueprint_config, locked_blueprint_config, river_blueprint_config, outpost_blueprint_config,
              origin_blueprint_config, two_group_blueprint_config, marine_baseline_blueprint_config,
              dynamic_blueprint_config, dynamic_v2_blueprint_config)
NATIVE = ['--executor', 'native', '--native-threads', '2', '--native-batch-size', '256']

# sha256(canonical(config)) of every preset at the commit before the rule (8b7ffbb), by profile.
# Under 26.52 none may change; under 26.70 only the v3 preset changes, by exactly the new key.
BASE_HASHES = {
    'bedrock-26.52': {
        'blueprint_config': '4571e47fae7d6af4dca9328846103d1c04134ce25e283fbbc8b6f4a174eb10f6',
        'default_config': 'cf269a608fda371b1c53272baa37cece9d295f60382379d4ec18afa0c6ae2866',
        'dynamic_blueprint_config': '75c732f84a9c5dce07e81ff56927036fa58f08a73c70b990d8ff08efb1bf7189',
        'dynamic_v2_blueprint_config': 'dbcca0b68a85db11aada478621c67f54ce1967077c00859ec1c46c36220933b9',
        'dynamic_v3_blueprint_config': 'a02f34b08a7ab91380e47d9c137c18ced289b36ba9786d65c771c7777a7d8431',
        'locked_blueprint_config': 'ffa1f50c9aa833f77a69bf9e7f36f45844d91e318fd50cd28f4e169999cfca6f',
        'marine_baseline_blueprint_config': '8bc3d0de8420a172be8ccf6802cfb9a63e14b55958c8b010291b37eebbe993e3',
        'origin_blueprint_config': '19eb8421f0ab9735ac2db7241c64aa8ef93f91a04e9f32b3c8558ea93de2b795',
        'outpost_blueprint_config': 'c3c54a9959568acaf4471dc9bead599fd690003a44be15c6abf3a56ebe2b5f72',
        'river_blueprint_config': 'c1585b2e05496272ffb10eb6160edbfcfd22401c8116be06b859c59acabf1b53',
        'two_group_blueprint_config': '967b938afc897b6e32a15d6dba27660ae76457bf18735c4ff2d3a5d3f438932a',
    },
    'bedrock-26.70': {
        'blueprint_config': 'b20699ee387c606ff77e802caec04dc9784c0839afcd733819bb19ddfd16f3ae',
        'default_config': '495ca00ce214093f5260e803b94bbe7845b488c436db0f0351c22055b902bb0c',
        'dynamic_blueprint_config': 'c77d04569ba492570c31b0b0d39e13643486eb117bab938b264b4da421623ff9',
        'dynamic_v2_blueprint_config': '3c48a09fa876b4e8e50b3ec143c4fa6c3b01058a2a9d651a3df8990eb6f4daeb',
        'dynamic_v3_blueprint_config': '37aa5e779fd3149d9f5742aea3a4f5b490ea1352bd58374c9e6aa5c02eca95d4',
        'locked_blueprint_config': '1a7a1b94575d0b67adb287636149ed41ad05fadec61d2782289f84bc8101983e',
        'marine_baseline_blueprint_config': 'cb387894b8af8ac61b9df6bd12fe2a9501628a2f6cae43d5a5bf5330aeddbb25',
        'origin_blueprint_config': 'b305ec32317256dc3efd4aafe950bbc93bd508886342ec665fdcfbbea6c7f1e1',
        'outpost_blueprint_config': 'e4e9e03b683cb83b8477af5bef51249fba9a1993e63f577ac34534aa979a1567',
        'river_blueprint_config': '0a6b48a538c3bbd4c81760f46b7c58cec44d8fb6ca1d4c2bdb76a58b39bed0c9',
        'two_group_blueprint_config': '5f9318cd3eaca3cb010651ffae5d8a6127339c15ab69833347b7b6672f1a6279',
    },
}
# semantic_identity(...)['config_sha256'] of the v3 preset at 8b7ffbb (the stored-run identity).
BASE_V3_SEMANTIC = {'bedrock-26.52': '539be14ae65e9ba0ac2701e550797249490e3f3f3dd7e969c896c85d6f7156b7',
                    'bedrock-26.70': '9fac8d07137ac1c4d46d72ce9a8076734cd79fa8822034be44d7b02192e81962'}
PRESET_FUNCTIONS = sorted(BASE_HASHES[LEGACY_PROFILE])


def _hash(cfg):
    return hashlib.sha256(canonical(cfg).encode()).hexdigest()


def _old_rule_v3():
    cfg = dynamic_v3_blueprint_config()
    cfg['structures'].pop('mansion_rule', None)
    return cfg


def snapshot(path):
    root = Path(path)
    if not root.exists():
        return None
    return {str(p.relative_to(root)): ('dir' if p.is_dir() else (hashlib.sha256(p.read_bytes()).hexdigest(),
                                                                 p.stat().st_mtime_ns))
            for p in sorted(root.rglob('*'))}


def refused(argv, capsys, match):
    with pytest.raises(SystemExit) as exc:
        cli.main(argv)
    assert exc.value.code == 2
    err = capsys.readouterr().err
    assert match in err, err
    return err


def _stored_policy_run(tmp_path, cfg):
    from seed_search.realm.store import RealmStore
    run = tmp_path / 'stored-policy'
    with RealmStore(run, identity={'config': cfg, 'count': 4, 'start_index': 0}):
        pass
    return run


# Rule selection ------------------------------------------------------------------------------

def test_v3_preset_rule_follows_the_profile():
    cfg = dynamic_v3_blueprint_config()
    if PROFILE == LEGACY_PROFILE:
        assert 'mansion_rule' not in cfg['structures']
        assert mansion_rule(cfg) == LEGACY_MANSION_RULE == 'dark_forest_y63'
    else:
        assert cfg['structures']['mansion_rule'] == GAME_MANSION_RULE == 'game_viability'
        assert mansion_rule(cfg) == 'game_viability'
    for alias in ('dynamic2048', 'v3', 'dynamic-envelope-2048-v3'):
        assert cli.resolve_profile(alias) == cfg
    assert cli.load() == cfg


@pytest.mark.parametrize('make', HISTORICAL + (default_config,))
def test_historical_presets_carry_no_rule_and_mean_dark_forest_y63(make):
    cfg = make()
    assert 'mansion_rule' not in cfg['structures']
    assert mansion_rule(cfg) == 'dark_forest_y63'
    validate_config(cfg)


def test_absent_key_means_dark_forest_y63():
    assert mansion_rule(_old_rule_v3()) == 'dark_forest_y63'
    assert mansion_rule({}) == 'dark_forest_y63'
    assert mansion_rule({'structures': {}}) == 'dark_forest_y63'


@pytest.mark.parametrize('bad', ['game', '', 'GAME_VIABILITY', 'dark_forest', None, 1, True, ['game_viability']])
def test_unknown_rule_values_are_refused_on_every_load_path(bad, tmp_path):
    cfg = dynamic_v3_blueprint_config()
    cfg['structures']['mansion_rule'] = bad
    with pytest.raises(ValueError, match='mansion_rule must be one of'):
        mansion_rule(cfg)
    with pytest.raises(ValueError, match='mansion_rule must be one of'):
        validate_config(cfg)
    path = tmp_path / 'bad.yaml'
    path.write_text(yaml.safe_dump(cfg))
    with pytest.raises(ValueError, match='mansion_rule must be one of'):
        cli.load(str(path))


@pytest.mark.parametrize('make', HISTORICAL)
@pytest.mark.parametrize('value', ['game_viability', 'dark_forest_y63'])
def test_historical_presets_refuse_the_key(make, value):
    cfg = make()
    cfg['structures']['mansion_rule'] = value
    with pytest.raises(ValueError, match='applies only to the v3 dynamic2048 policy'):
        validate_config(cfg)


def test_plain_realm_profile_refuses_the_key():
    cfg = default_config()
    cfg['structures']['mansion_rule'] = 'dark_forest_y63'
    with pytest.raises(ValueError, match='applies only to the v3 dynamic2048'):
        validate_config(cfg)


@only_2652
def test_2652_refuses_the_game_rule_and_accepts_the_old_one():
    cfg = dynamic_v3_blueprint_config()
    cfg['structures']['mansion_rule'] = 'game_viability'
    with pytest.raises(ValueError, match='Bedrock 26.52 keeps the Dark Forest at start Y=63 rule'):
        validate_config(cfg)
    require_supported_policy(dynamic_v3_blueprint_config())


# Generation under 26.70 --------------------------------------------------------------------

@only_2670
def test_require_supported_policy_accepts_only_the_game_rule():
    require_supported_policy(dynamic_v3_blueprint_config())
    old = _old_rule_v3()
    validate_config(old)  # still a valid stored configuration, inspectable
    with pytest.raises(ValueError, match="requires structures.mansion_rule 'game_viability'.*'dark_forest_y63' \\(key absent\\)"):
        require_supported_policy(old)
    explicit = dynamic_v3_blueprint_config()
    explicit['structures']['mansion_rule'] = 'dark_forest_y63'
    validate_config(explicit)
    with pytest.raises(ValueError, match="requires structures.mansion_rule 'game_viability'"):
        require_supported_policy(explicit)


@only_2670
def test_yaml_with_the_old_rule_loads_but_cannot_generate(capsys, tmp_path):
    path = tmp_path / 'old.yaml'
    path.write_text(yaml.safe_dump(_old_rule_v3()))
    assert mansion_rule(cli.load(str(path))) == 'dark_forest_y63'
    refused(['--config', str(path), 'scan', '--count', '1', '--output', str(tmp_path / 'o'), '--dry-run'],
            capsys, "requires structures.mansion_rule 'game_viability'")
    assert not (tmp_path / 'o').exists()
    current = tmp_path / 'current.yaml'
    current.write_text(yaml.safe_dump(dynamic_v3_blueprint_config()))
    assert cli.load(str(current)) == dynamic_v3_blueprint_config()


@only_2670
@pytest.mark.parametrize('command', [['resume'], ['inventory']])
def test_old_2670_run_cannot_resume_and_the_refusal_writes_nothing(command, capsys, tmp_path):
    run = _stored_policy_run(tmp_path, _old_rule_v3())
    before = snapshot(run)
    refused([command[0], '--run', str(run), *command[1:]], capsys, "requires structures.mansion_rule 'game_viability'")
    assert snapshot(run) == before
    status = cli.main(['status', '--run', str(run)])  # inspection keeps working
    assert status['completed_seeds'] == 0
    assert snapshot(run) == before


@only_2670
def test_old_2670_run_identity_differs_from_the_new_preset(tmp_path):
    old = semantic_identity({'config': _old_rule_v3()})['config_sha256']
    new = semantic_identity({'config': dynamic_v3_blueprint_config()})['config_sha256']
    assert old != new
    assert old == BASE_V3_SEMANTIC['bedrock-26.70']


@only_2670
def test_programmatic_launchers_refuse_the_old_rule(tmp_path):
    from seed_search.realm.native_batch import Prototype, persist_pipeline, persist_scan, run_native_scan
    from seed_search.realm.runner import run_scan
    cfg = _old_rule_v3()
    out = tmp_path / 'p'
    for launch in (lambda: run_scan(cfg, out, 4), lambda: run_scan(cfg, out, 4, execution='native'),
                   lambda: run_native_scan(cfg, out, 4)):
        with pytest.raises(ValueError, match="requires structures.mansion_rule 'game_viability'"):
            launch()
    prototype = Prototype(None, cfg)
    for launch in (lambda: persist_pipeline(prototype, out, 4), lambda: persist_scan(prototype, out, 4)):
        with pytest.raises(ValueError, match="requires structures.mansion_rule 'game_viability'"):
            launch()
    assert not out.exists()


# Configuration identity ------------------------------------------------------------------------

_HASH_SCRIPT = r'''
import hashlib, json, sys
class Block:
    def find_spec(self, name, path=None, target=None):
        if name in ('seed_search._native', 'seed_search._blueprint_batch'):
            raise ImportError('blocked: configuration identity only')
sys.meta_path.insert(0, Block())
from seed_search.realm import config as c
from seed_search.realm.store import canonical
print(json.dumps({'profile': c.BEDROCK_PROFILE, 'hashes': {name: hashlib.sha256(canonical(getattr(c, name)()).encode()).hexdigest()
                                                           for name in sys.argv[1:]}}))
'''


def test_2652_preset_identities_are_unchanged():
    """Without a native module the configuration resolves the 26.52 profile, as a 26.52 build does."""
    from seed_search.realm import config as c
    if PROFILE == LEGACY_PROFILE:
        assert semantic_identity({'config': c.dynamic_v3_blueprint_config()})['config_sha256'] == BASE_V3_SEMANTIC[PROFILE]
    env = {**os.environ, 'PYTHONPATH': str(ROOT / 'src')}
    out = subprocess.run([sys.executable, '-c', _HASH_SCRIPT, *PRESET_FUNCTIONS], env=env, cwd=ROOT,
                         capture_output=True, text=True, check=True)
    result = json.loads(out.stdout)
    assert result['profile'] == LEGACY_PROFILE
    assert result['hashes'] == BASE_HASHES[LEGACY_PROFILE]


@only_2670
def test_2670_only_the_v3_identity_changes_and_only_by_the_rule():
    import seed_search.realm.config as c
    for name in PRESET_FUNCTIONS:
        cfg = getattr(c, name)()
        if name == 'dynamic_v3_blueprint_config':
            assert _hash(cfg) != BASE_HASHES[PROFILE][name]
            cfg['structures'].pop('mansion_rule')
        assert _hash(cfg) == BASE_HASHES[PROFILE][name], name
