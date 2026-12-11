from functools import partial
from pathlib import Path
import runpy

import pytest
from seed_search.profile import active_profile
from seed_search.realm.caves import verify_caves
from seed_search.realm.verification import bds_provider, validate_bds_pins

ROOT = Path(__file__).resolve().parents[1]


def test_provider_availability_and_cave_source():
    legacy = active_profile() == 'bedrock-26.52'
    assert bds_provider() == dict(available=legacy, version='1.26.52.3' if legacy else None)
    assert validate_bds_pins({})['enabled'] is legacy

    class Predictor:
        def biome_points(self, points):
            return ['plains'] * len(points)

    result = verify_caves(1, [0, 0], {'deployment': {'overworld_side_blocks': 64}},
                          predictor=Predictor())
    assert result['source'].endswith(active_profile().removeprefix('bedrock-'))


def test_legacy_boundaries_before_work(tmp_path, monkeypatch):
    if active_profile() == 'bedrock-26.52':
        pytest.skip('Checks refusal under 26.70')
    from seed_search.catalog import refinement_worker as scalar, refinement_worker_fast as bulk, automation
    from scripts.build_count_pilot import build
    from seed_search.web import server

    class Queue:
        def claim(self, **kwargs):
            pytest.fail('Refused launch claimed work')

    for work, provider in [(scalar, scalar.NativeProvider), (bulk, partial(bulk.BulkNativeProvider, threads=2))]:
        with pytest.raises(ValueError, match='26.52'):
            work.execute_one(Queue(), provider)
    config = {'revision': 'catalog-automation-config-v3', 'options': {}}
    monkeypatch.setattr(automation, 'configuration', lambda root: config)
    feature = {'available': True, 'id': 'biome.exact.ice', 'eligible_y': [0]}
    monkeypatch.setattr(automation, 'policy_registry', lambda *a: {'features': [feature]})
    with pytest.raises(ValueError, match='26.52'):
        automation.run(tmp_path, extract=lambda *a: pytest.fail('Refused launch invoked extraction'))
    assert not list(tmp_path.iterdir())
    with pytest.raises(ValueError, match='26.52'):
        build(tmp_path / 'private', '26.52')
    with pytest.raises(ValueError, match='26.52'):
        runpy.run_path(str(ROOT / 'scripts/count_pilot_api.py'))
    assert not (tmp_path / 'private').exists()
    manager = server.SweepManager()
    assert manager.get_status()['bdsProvider'] == bds_provider()
    assert manager.verify_bds_candidate()['error'] == 'BDS verification unavailable for this Bedrock profile'
