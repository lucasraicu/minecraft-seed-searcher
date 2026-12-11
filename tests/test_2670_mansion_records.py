"""Mansion rule in the Python reference, the native record builder and the inventory (M1).

Under 'game_viability' every Mansion the game's viability rule accepts counts; the Y=63 biome at
the start is kept as information only (unfiltered_predicted_viable, anchor_biome_witnesses).
Under 'dark_forest_y63' (key absent) the output is byte-for-byte the historical one.

Natural fixtures come from the M0 1M-seed check (scripts/bedrock_26_70/mansion_m0_check.c,
seed = seed_from_index(index, 0)): a hillside Dark Forest Mansion (Y=63 is Lush Caves, the 17x17
grid is mostly Dark Forest), a hillside Pale Garden Mansion, Pale Garden Mansions with Pale
Garden at Y=63, Mansions refused by the game rule although their chunk-centre quart and their
Y=63 point are Dark Forest (a non-allowed biome elsewhere in the area), and a plain Dark Forest
Mansion that both rules count.
"""
import copy
from types import SimpleNamespace

import numpy as np
import pytest

from seed_search.backend import Backend, biome_catalog, biome_name
from seed_search.profile import loaded_profile
from seed_search.realm.biomes import canonical
from seed_search.realm.blueprint import count_observation, dynamic_v3_score
from seed_search.realm.config import (GAME_MANSION_POLICY, LEGACY_MANSION_POLICY, dynamic_v3_blueprint_config,
                                      mansion_rule)
from seed_search.realm.native_records import observation as native_observation
from seed_search.seeds import seed_from_index

PROFILE = loaded_profile()
only_2670 = pytest.mark.skipif(PROFILE != 'bedrock-26.70', reason='26.70 build only')
IDS = {canonical(r['name']): r['id'] for r in biome_catalog()}
MACRO = (-2000, -2000, 2000, 2000)

# (index, seed, x, z, biome at (x, 63, z))
HILLSIDE_DARK = [(901, 2242057297156392750, 824, 424, 'lush_caves'),
                 (1298, 6608690593905429294, -744, 456, 'lush_caves')]
HILLSIDE_PALE = [(1155, 2636708703816862897, -936, -632, 'lush_caves')]
PALE_Y63 = [(2020, -7424317274981271129, 1752, -1912, 'pale_garden'),
            (3234, 4369718896105940344, -696, -808, 'pale_garden')]
MIXED = [(320, 1354835845960412941, 1880, -920, 'dark_forest'),
         (1984, -2435095552845641726, -952, -680, 'dark_forest')]
BOTH = [(1216, -5429072485385820510, -1960, 1960, 'dark_forest')]
NEW_ONLY = HILLSIDE_DARK + HILLSIDE_PALE + PALE_Y63


def legacy_count_observation(backend, name, bounds, minimum, *, combined=True):
    """The pre-rule implementation of count_observation for the uncapped Mansion path (oracle)."""
    from seed_search.realm.baseline import structure_observation
    observation = structure_observation(backend, name, bounds, combined)
    if name == 'mansion' and observation['predicted_viable']:
        starts = observation['predicted_viable']
        xyz = np.array([[x, 63, z] for x, z in starts], dtype=np.int32)
        ids = backend.biome_points(xyz)
        names = [canonical(biome_name(int(value))) for value in ids]
        observation['unfiltered_predicted_viable'] = starts
        observation['anchor_biome_witnesses'] = [{'coordinate': p.tolist(), 'biome': n} for p, n in zip(xyz, names)]
        observation['predicted_viable'] = [p for p, n in zip(starts, names) if n == 'dark_forest']
        observation['coordinates'] = observation['predicted_viable']
        observation['anchor_biome_policy'] = 'Dark Forest at start Y=63; fixed-Y predictor witness, actual surface unresolved'
    count = len(observation['predicted_viable'])
    observation.update(minimum_count=minimum, predicted_count=count,
                       count_is_complete=observation['inventory_status'] == 'COMPLETE',
                       floor_status='PREDICTED' if count >= minimum else 'PENDING')
    return observation


class FakeBackend:
    def __init__(self, raw, viable, y63):
        self.raw, self.viable, self.y63 = raw, viable, y63

    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass

    def structure_pair(self, name, bounds):
        return list(self.raw), list(self.viable)

    def biome_points(self, xyz, dimension=0):
        return np.array([IDS[self.y63[(int(x), int(z))]] for x, _, z in xyz], dtype=np.int32)


SYNTHETIC = {
    'mixed': ([(16, 16), (-512, 300), (900, -1200), (40, 40)], [(16, 16), (-512, 300), (900, -1200)],
              {(16, 16): 'dark_forest', (-512, 300): 'pale_garden', (900, -1200): 'lush_caves'}),
    'dark_only': ([(16, 16)], [(16, 16)], {(16, 16): 'dark_forest'}),
    'none_dark': ([(-1024, -1024), (500, 500)], [(-1024, -1024), (500, 500)],
                  {(-1024, -1024): 'pale_garden', (500, 500): 'dripstone_caves'}),
    'empty': ([(5, 5)], [], {}),
}


@pytest.mark.parametrize('case', sorted(SYNTHETIC))
def test_old_rule_output_is_byte_identical_to_the_historical_code(case):
    raw, viable, y63 = SYNTHETIC[case]
    for minimum in (0, 1, 2):
        expected = legacy_count_observation(FakeBackend(raw, viable, y63), 'mansion', MACRO, minimum)
        got = count_observation(FakeBackend(raw, viable, y63), 'mansion', MACRO, minimum, capped=False)
        explicit = count_observation(FakeBackend(raw, viable, y63), 'mansion', MACRO, minimum, capped=False,
                                     mansion_rule='dark_forest_y63')
        assert got == expected and explicit == expected
        assert list(got) == list(expected)  # same key order, so the same canonical JSON


@pytest.mark.parametrize('case', sorted(SYNTHETIC))
def test_game_rule_counts_every_viable_start_and_keeps_y63_as_information(case):
    raw, viable, y63 = SYNTHETIC[case]
    old = count_observation(FakeBackend(raw, viable, y63), 'mansion', MACRO, 1, capped=False)
    new = count_observation(FakeBackend(raw, viable, y63), 'mansion', MACRO, 1, capped=False,
                            mansion_rule='game_viability')
    viable_lists = [list(p) for p in sorted(viable)]
    assert new['predicted_viable'] == new['coordinates'] == viable_lists
    assert new['predicted_count'] == len(viable)
    assert new['raw'] == old['raw']
    if viable:
        assert new['unfiltered_predicted_viable'] == old['unfiltered_predicted_viable'] == viable_lists
        assert new['anchor_biome_witnesses'] == old['anchor_biome_witnesses']
        assert new['anchor_biome_policy'] == GAME_MANSION_POLICY == 'Game Mansion viability: Dark Forest or Pale Garden'
        assert old['anchor_biome_policy'] == LEGACY_MANSION_POLICY
    # The only differences are the counted list and what follows from it.
    differing = {k for k in set(old) | set(new) if old.get(k) != new.get(k)}
    assert differing <= {'predicted_viable', 'coordinates', 'predicted_count', 'floor_status', 'anchor_biome_policy',
                         'data_status'}


def test_unknown_rule_is_refused_by_the_observers():
    with pytest.raises(ValueError, match='Unknown Mansion rule'):
        count_observation(FakeBackend(*SYNTHETIC['dark_only']), 'mansion', MACRO, 1, capped=False, mansion_rule='game')
    with pytest.raises(ValueError, match='Unknown Mansion rule'):
        native_observation(SimpleNamespace(evaluated=False), 'mansion', list(MACRO), 1, 'game')


def _native_obs(raw, viable, y63):
    pts = lambda ps: SimpleNamespace(xz=[v for p in ps for v in p], n=len(ps))
    return SimpleNamespace(evaluated=True, full=True, raw=pts(raw), viable=pts(viable), floor=pts([]),
                           mansion_ids=[IDS[y63[p]] for p in viable])


@pytest.mark.parametrize('case', sorted(SYNTHETIC))
def test_native_record_observation_follows_the_rule(case):
    raw, viable, y63 = SYNTHETIC[case]
    c = _native_obs(raw, viable, y63)
    old = native_observation(c, 'mansion', list(MACRO), 1)
    explicit = native_observation(c, 'mansion', list(MACRO), 1, 'dark_forest_y63')
    new = native_observation(c, 'mansion', list(MACRO), 1, 'game_viability')
    assert old == explicit
    dark = [list(p) for p in viable if y63[p] == 'dark_forest']
    assert old['predicted_viable'] == old['coordinates'] == dark and old['predicted_count'] == len(dark)
    assert new['predicted_viable'] == new['coordinates'] == [list(p) for p in viable]
    assert new['predicted_count'] == len(viable)
    if viable:
        assert new['unfiltered_predicted_viable'] == old['unfiltered_predicted_viable'] == [list(p) for p in viable]
        assert new['anchor_biome_witnesses'] == old['anchor_biome_witnesses'] == [
            {'coordinate': [p[0], 63, p[1]], 'biome': y63[p]} for p in viable]
        assert old['anchor_biome_policy'] == LEGACY_MANSION_POLICY
        assert new['anchor_biome_policy'] == GAME_MANSION_POLICY
    # Non-Mansion observations never depend on the rule.
    assert native_observation(c, 'village', list(MACRO), 1, 'game_viability') == native_observation(c, 'village', list(MACRO), 1)


# Natural seeds ---------------------------------------------------------------------------------

def test_fixture_seeds_follow_the_search_sequence():
    for index, seed, *_ in NEW_ONLY + MIXED + BOTH:
        assert seed_from_index(index, 0) == seed


def _macro(seed, rule):
    with Backend(seed) as backend:
        return count_observation(backend, 'mansion', MACRO, 1, capped=False, mansion_rule=rule)


@only_2670
@pytest.mark.parametrize('fixture', NEW_ONLY, ids=[f'{f[0]}:{f[4]}' for f in NEW_ONLY])
def test_hillside_and_pale_garden_mansions_count_only_under_the_game_rule(fixture):
    index, seed, x, z, y63 = fixture
    old, new = _macro(seed, 'dark_forest_y63'), _macro(seed, 'game_viability')
    assert [x, z] in new['raw'] and [x, z] in new['unfiltered_predicted_viable']
    assert [x, z] in new['predicted_viable']
    assert [x, z] not in old['predicted_viable']
    assert {'coordinate': [x, 63, z], 'biome': y63} in new['anchor_biome_witnesses']
    assert new['anchor_biome_witnesses'] == old['anchor_biome_witnesses']
    assert set(map(tuple, old['predicted_viable'])) < set(map(tuple, new['predicted_viable']))
    assert new['predicted_viable'] == new['unfiltered_predicted_viable']


@only_2670
@pytest.mark.parametrize('fixture', MIXED, ids=[str(f[0]) for f in MIXED])
def test_a_mixed_area_is_refused_by_both_rules(fixture):
    index, seed, x, z, y63 = fixture
    for rule in ('dark_forest_y63', 'game_viability'):
        ob = _macro(seed, rule)
        assert [x, z] in ob['raw']
        assert [x, z] not in ob['predicted_viable']
        assert [x, z] not in ob.get('unfiltered_predicted_viable', [])
    with Backend(seed) as backend:
        assert canonical(biome_name(backend.biome(x, 63, z))) == y63  # Y=63 alone would have counted it


@only_2670
@pytest.mark.parametrize('fixture', BOTH, ids=[str(f[0]) for f in BOTH])
def test_a_dark_forest_mansion_counts_under_both_rules(fixture):
    index, seed, x, z, y63 = fixture
    for rule in ('dark_forest_y63', 'game_viability'):
        assert [x, z] in _macro(seed, rule)['predicted_viable']


@only_2670
def test_inventory_uses_the_stored_configuration_rule():
    """detect_structures (persisted inventory/audit path) counts Mansions by the run's own rule."""
    from seed_search.realm.dynamic import nether_bounds
    from seed_search.realm.inventory import detect_structures
    from seed_search.realm.bounds import json_bounds
    index, seed, x, z, _ = HILLSIDE_DARK[0]
    center = (x - x % 16, z - z % 16)
    ow = [center[0] - 1024, center[1] - 1024, center[0] + 1024, center[1] + 1024]
    candidate = {'seed': str(seed), 'bounds': {'overworld': ow, 'final_nether': json_bounds(nether_bounds(center, 512))},
                 'required_structures': {'stronghold': {'predicted_viable': []}}, 'optional_structures': {},
                 'marine_stage': {'status': 'DEFERRED'}}
    new_cfg = dynamic_v3_blueprint_config()
    old_cfg = copy.deepcopy(new_cfg)
    old_cfg['structures'].pop('mansion_rule')
    assert mansion_rule(old_cfg) == 'dark_forest_y63'
    with Backend(seed) as backend:
        new = detect_structures(candidate, new_cfg, backend)['required_structures']['mansion']
        old = detect_structures(candidate, old_cfg, backend)['required_structures']['mansion']
    assert [x, z] in new['predicted_viable'] and [x, z] not in old['predicted_viable']
    assert new['anchor_biome_policy'] == GAME_MANSION_POLICY and old['anchor_biome_policy'] == LEGACY_MANSION_POLICY


# Scores and the C3 ceiling ---------------------------------------------------------------------

def test_mansion_bonus_is_core_and_the_c3_ceiling_covers_the_new_rule():
    """The Mansion bonus is inside the native core (max 70, reached at 3 Mansions); the bound above the
    core does not depend on the Mansion count, so admitting more Mansions cannot exceed the C3 ceiling."""
    from seed_search.realm.blueprint import DYNAMIC_V3_LUXURIES, DYNAMIC_V3_CAVE_LUXURIES
    from seed_search.realm.config import ICE_CAVES_ACTIVE
    luxuries = [next(iter(members)) for _, members in
                DYNAMIC_V3_LUXURIES + (DYNAMIC_V3_CAVE_LUXURIES if ICE_CAVES_ACTIVE else ())]
    optional = {'swamp_hut': 9, 'trail_ruins': 9, 'igloo': 9, 'ocean_ruin': 9, 'buried_treasure': 9}
    expected_ceiling = 600 if PROFILE == 'bedrock-26.52' else 625
    for m in range(0, 65):
        counts = {'mansion': m}
        core_only, parts, _ = dynamic_v3_score(counts)
        assert core_only == parts['core_surplus'] == (45 if m >= 2 else 0) + (25 if m >= 3 else 0)
        full = dynamic_v3_score(counts, luxuries, hub=10**6, scenic=1, village_spread=1, treasure_bastion=1,
                                optional_counts=optional, nether_core=10**6)[0]
        assert full - core_only == expected_ceiling, m
    assert max(dynamic_v3_score({'mansion': m})[0] for m in range(65)) == 70
