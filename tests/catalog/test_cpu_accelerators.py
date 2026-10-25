import copy
import json
import pytest

from seed_search.catalog import accelerators, automation, harvest_native, spawn_estimator
from seed_search.catalog.models import identity
from seed_search.catalog.registry import REGISTRY_V3


@pytest.fixture
def setup(monkeypatch):
    monkeypatch.setattr(spawn_estimator, 'SpawnEstimator', lambda **kw: object())
    monkeypatch.setattr(harvest_native, 'realm_runtime_pin', lambda *a, **kw: {'test_sha256': 'f'*64})
    ident = identity('0', model_id='MC_26_50', native_sha256='a'*64, source_sha256='b'*64)
    return ident, {'spawn': {'executable': '/test', 'binary_sha256': 'c'*64, 'source_sha256': 'b'*64}}


def test_new_configuration_pins_current_implementations(tmp_path, setup):
    ident, options = setup
    automation.configure(tmp_path, ident, options, catalog_registry=REGISTRY_V3)
    config = automation.configuration(tmp_path)
    assert config['options']['accelerators'] == accelerators.pin()
    assert 'derivation' not in config['options']
    old = config.copy()
    automation.configure(tmp_path, ident, options, catalog_registry=REGISTRY_V3)
    assert automation.configuration(tmp_path) == old


def test_explicit_old_derivation_keeps_its_identity(tmp_path, setup):
    ident, options = setup
    options['derivation'] = automation.derivation_pin()
    automation.configure(tmp_path, ident, options, catalog_registry=REGISTRY_V3)
    config = automation.configuration(tmp_path)
    assert config['options']['derivation'] == options['derivation']
    assert 'accelerators' not in config['options']


def test_corrupt_pin_rejected_before_configuration_publication(tmp_path, setup):
    ident, options = setup
    bad = accelerators.pin()
    bad['sources']['catalog/realm_evaluation_fast.py'] = '0'*64
    options['accelerators'] = bad
    with pytest.raises(ValueError, match='source/configuration'):
        automation.configure(tmp_path, ident, options, catalog_registry=REGISTRY_V3)
    assert not (tmp_path/'automation/configuration.json').exists()


def test_mutually_exclusive_derivation_and_accelerators(tmp_path, setup):
    ident, options = setup
    options.update(accelerators=accelerators.pin(), derivation=automation.derivation_pin())
    with pytest.raises(ValueError, match='Invalid CPU accelerator'):
        automation.configure(tmp_path, ident, options, catalog_registry=REGISTRY_V3)


def test_child_independently_rejects_corrupt_source_pin(tmp_path, setup):
    ident, options = setup
    options['accelerators'] = accelerators.pin()
    options['accelerators']['blueprint_digest'] = '0'*64
    with pytest.raises(ValueError, match='source/configuration'):
        harvest_native._child_v2({'options': options}, tmp_path/'observation.json', ident)


def test_configuration_rechecks_pin_after_restart(tmp_path, setup):
    ident, options = setup
    automation.configure(tmp_path, ident, options, catalog_registry=REGISTRY_V3)
    path = tmp_path/'automation/configuration.json'
    config = json.loads(path.read_text())
    config['options']['accelerators']['calibration_sha256'] = '0'*64
    path.write_text(json.dumps(config))
    with pytest.raises(ValueError, match='source/configuration'):
        automation.configuration(tmp_path)
