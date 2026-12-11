"""Bedrock 26.52 / 26.70 profiles.

Profile wiring, the exact Ice Caves sampler, the Ice Caves luxury in v3 scoring and the
frozen 26.70 world-check predictions. Runs under either build; cases that only make
sense for one profile skip under the other.
"""
import copy
import json
from pathlib import Path

import pytest

from seed_search._native import ffi, lib
from seed_search.profile import LEGACY_PROFILE, PROFILES, active_profile, require_legacy_profile

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / 'fixtures/bedrock-26.70'
PROFILE = active_profile()
NONE = -(1 << 31)
only_2670 = pytest.mark.skipif(PROFILE != 'bedrock-26.70', reason='26.70 build only')
only_2652 = pytest.mark.skipif(PROFILE != LEGACY_PROFILE, reason='26.52 build only')
# Shipwrecks checked in worlds before the rule was chosen, with their Ice Caves tops.
SITES = json.loads((FIXTURES / 'calibration/shipwreck-rule-sites.json').read_text())['rows']


class Context:
    def __init__(self, seed):
        self.ctx = lib.ss_create(int(seed) & ((1 << 64) - 1))

    def __enter__(self):
        return self.ctx

    def __exit__(self, *exc):
        lib.ss_destroy(self.ctx)


def test_config_and_pins_follow_the_loaded_build():
    from seed_search.realm.config import DEFAULT
    game, bds = PROFILES[PROFILE]['game'], PROFILES[PROFILE]['bds']
    assert DEFAULT['game']['target_version'] == game['target_version']
    assert DEFAULT['game']['bds_version'] == game['bds_version']
    assert (DEFAULT['bds']['version'], DEFAULT['bds']['image_id']) == (bds['version'], bds['image_id'])


def test_26_52_only_tools_fail_closed_under_another_profile():
    if PROFILE == LEGACY_PROFILE:
        require_legacy_profile('The public catalog')
    else:
        with pytest.raises(ValueError, match='pinned to Bedrock 26.52'):
            require_legacy_profile('The public catalog')


def test_legacy_only_registry_names_existing_tests():
    import conftest
    root = Path(__file__).resolve().parents[1]
    for key in conftest.LEGACY_ONLY:
        path, _, name = key.partition('::')
        source = (root / path).read_text()
        assert not name or f'def {name}(' in source, key
    assert conftest._legacy_only_reason('tests/test_realm_surface_points.py::test_x[1]')
    assert conftest._legacy_only_reason('tests/test_seeds.py::test_config_has_new_wood_requirement_and_bounded_grid')
    assert not conftest._legacy_only_reason('tests/test_seeds.py::test_config_has_new_wood_requirement_and_bounded_grid_x')
    assert not conftest._legacy_only_reason('tests/test_bedrock_profiles.py::test_legacy_only_registry_names_existing_tests')


def test_private_builds_default_to_this_checkouts_profile(monkeypatch):
    from seed_search.profile import default_build_profile
    monkeypatch.delenv('SEED_SEARCH_BEDROCK_PROFILE', raising=False)
    assert 'bedrock-' + default_build_profile() == PROFILE
    assert default_build_profile('26.52') == '26.52' and default_build_profile('26.70') == '26.70'
    monkeypatch.setenv('SEED_SEARCH_BEDROCK_PROFILE', '26.70')
    assert default_build_profile() == '26.70'
    with pytest.raises(ValueError, match='26.52 or 26.70'):
        default_build_profile('26.60')


def test_ice_caves_sampler_matches_sample_biome_noise_cell_by_cell():
    """Per-column climate, climateToBiome and the mirrored tree search, on every cell."""
    cells = bad = 0
    for site in SITES[::10]:
        x, z = site['pos']
        with Context(site['seed']) as ctx:
            for qx, qz in ((x // 4 - 6, z // 4 - 6), (x // 4 + 300, z // 4)):
                found = lib.ss_ice_caves_selfcheck(ctx, qx, qz, 12, 12, -16, 30)
                assert found >= 0
                bad += found
                cells += 12 * 12 * 47
    assert cells > 100_000 and bad == 0


def test_fast_ice_caves_scan_equals_the_reference_scan():
    scans = 0
    for site in SITES[::3]:
        with Context(site['seed']) as ctx:
            for radius, low, high in ((28, -4, 63), (20, 4, 63), (32, -64, 120)):
                fast = lib.ss_ice_caves_top(ctx, *site['pos'], radius, low, high)
                assert fast == lib.ss_ice_caves_top_reference(ctx, *site['pos'], radius, low, high)
                scans += 1
    assert scans >= 150


@only_2670
def test_ice_caves_tops_of_the_labelled_sites_reproduce():
    for site in SITES[::4]:
        with Context(site['seed']) as ctx:
            for radius, top in site['top'].items():
                value = lib.ss_ice_caves_top(ctx, *site['pos'], int(radius), -64, 120)
                assert (None if value == NONE else value) == (None if top is None or top <= -(1 << 30) else top)


@only_2652
def test_26_52_has_no_ice_caves():
    for site in SITES[:20]:
        with Context(site['seed']) as ctx:
            assert lib.ss_ice_caves_top(ctx, *site['pos'], 32, -64, 120) == NONE


def frozen_locates(name, types):
    cases = json.loads((FIXTURES / name / 'cases.json').read_text())
    return [(case['seed'], q) for case in cases['seeds'] for q in case['locates'] if q['type'] in types]


def viable_now(seed, name, pos):
    from seed_search.backend import structure_type
    xz, out = ffi.new('int[2]', list(pos)), ffi.new('int[1]')
    with Context(seed) as ctx:
        assert lib.ss_filter_starts(ctx, structure_type(name), xz, 1, out) == 0
    return bool(out[0])


@only_2670
def test_build_reproduces_the_frozen_shipwreck_holdout_predictions():
    """The held-out world check tested exactly these predictions (radius 20, Y >= 4)."""
    rows = frozen_locates('shipwreck-holdout', {'shipwreck'})
    assert len(rows) == 100
    for seed, q in rows:
        assert viable_now(seed, 'shipwreck', q['origin']) == (q['predicted_2670'] == 'viable'), q


@only_2670
def test_build_reproduces_the_frozen_monument_predictions():
    rows = [(s, q) for s, q in frozen_locates('verification', {'monument'}) if q['predicted_2670'] != 'absent']
    assert len(rows) >= 40
    for seed, q in rows:
        assert viable_now(seed, 'monument', q['origin']) == (q['predicted_2670'] == 'viable'), q


def test_ice_caves_luxury_counts_only_on_the_cave_planes():
    """Under 26.52 even a synthetic cave-plane Ice Caves sample earns nothing."""
    from seed_search.realm.blueprint import luxury_biome_names
    icy = ['ice_caves'] if PROFILE == 'bedrock-26.70' else []

    def sample(biome, y):
        return {'biome': biome, 'coordinate': [0, y, 0]}
    assert luxury_biome_names([sample('ice_caves', 63)]) == []
    assert luxury_biome_names([sample('ice_caves', -16)]) == []
    assert luxury_biome_names([sample('ice_caves', -48)]) == icy
    assert luxury_biome_names([sample('ice_caves', 0), sample('ice_spikes', 63)]) == ['ice_spikes', *icy]


def test_ice_caves_is_only_the_ice_caves_luxury_in_the_native_policy():
    from seed_search.backend import biome_name
    from seed_search.realm.config import dynamic_v3_blueprint_config
    from seed_search.realm.native_batch import Prototype
    ids = {biome_name(i): i for i in range(256)}
    members = Prototype(None, dynamic_v3_blueprint_config()).policy.bonus_biome_members
    assert members[ids['ice_caves']] == (1 << 10 if PROFILE == 'bedrock-26.70' else 0)
    assert all(not members[i] & (1 << 10) for name, i in ids.items() if name != 'ice_caves')


def test_ice_caves_on_a_cave_plane_adds_its_luxury_points_on_rescore():
    """A native v3 anchor whose Y=0 sample turns Ice Caves gains the 25-point luxury (26.70 only)."""
    from seed_search.realm.blueprint import ICE_CAVES_LUXURY_POINTS
    from seed_search.realm.config import dynamic_v3_blueprint_config
    from seed_search.realm.native_batch import Prototype
    from seed_search.realm.reports import _candidate_rescore
    cfg = dynamic_v3_blueprint_config()
    with Prototype(None, cfg).sweep([456], fixtures=[(0, 0, -1)]) as batch:
        anchor = batch.records()[0]['anchors'][0]
    plain = _candidate_rescore(copy.deepcopy(anchor), cfg, 'profile-test')
    assert plain['baseline_score'] == anchor['baseline_score']
    icy = copy.deepcopy(anchor)
    sample = next(s for s in icy['biomes']['sampling']['samples']
                  if s['coordinate'][1] == 0 and s['biome'] == 'dripstone_caves')
    sample['biome'] = 'ice_caves'
    rescored = _candidate_rescore(icy, cfg, 'profile-test')
    gained = rescored['ranking']['components']['luxury_biomes'] - plain['ranking']['components']['luxury_biomes']
    if PROFILE != 'bedrock-26.70':
        assert gained == 0 and rescored['baseline_score'] == plain['baseline_score']
        return
    assert gained >= ICE_CAVES_LUXURY_POINTS
    assert rescored['baseline_score'] - plain['baseline_score'] == gained
