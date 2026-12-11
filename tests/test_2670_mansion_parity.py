"""Mansion rule: native search, independent Python reference, native replay and inventory agree (M1).

These tests need subagent N's native side of the rule (nb_mansion_counts and the policy field set
from structures.mansion_rule); on the Python-only branch the native module still applies the
Dark Forest Y=63 test under both rules, so the game-rule cases that depend on a newly admitted
Mansion fail there by design.

For each seed and rule: the packaged native batch (direct records and the replay adapter), the
independent Python evaluator over a fresh Backend, and the persisted inventory path
(detect_structures with the run's stored configuration) must give the same anchors, centres,
scores, radial keys and Mansion observations.
"""
import copy

import numpy as np
import pytest

from seed_search.backend import Backend
from seed_search.profile import loaded_profile
from seed_search.realm.blueprint import evaluate_dynamic_seed
from seed_search.realm.config import dynamic_v3_blueprint_config, mansion_rule
from seed_search.realm.native_batch import Prototype
from seed_search.seeds import seed_from_index

PROFILE = loaded_profile()
pytestmark = pytest.mark.skipif(PROFILE != 'bedrock-26.70', reason='26.70 build only')

# Leaderboard seeds of the a7b632f 20M rehearsal (index, seed); under the Python reference their
# unrefined result is the same under both rules (one Dark Forest Mansion each).
LEADERS = [(12043748, -7776122825673306118), (14124568, 4190034866190938391)]
# M0 natural fixtures (see test_2670_mansion_records.py): hillside Dark Forest, hillside Pale Garden,
# Pale Garden at Y=63, mixed area, plain Dark Forest.
FIXTURES = [(901, 2242057297156392750), (1298, 6608690593905429294), (1155, 2636708703816862897),
            (2020, -7424317274981271129), (3234, 4369718896105940344), (320, 1354835845960412941),
            (1216, -5429072485385820510)]
MANSION_KEYS = ('predicted_viable', 'coordinates', 'predicted_count', 'unfiltered_predicted_viable',
                'anchor_biome_witnesses', 'anchor_biome_policy', 'raw')
ANCHOR_KEYS = ('evaluation_center', 'baseline_score', 'baseline_score_observed', 'radial_key',
               'origin_distance_squared', 'bonus_total', 'qualification')


def _cfg(rule):
    cfg = dynamic_v3_blueprint_config()
    if rule == 'dark_forest_y63':
        cfg['structures'].pop('mansion_rule')
    assert mansion_rule(cfg) == rule
    return cfg


@pytest.fixture(scope='module')
def prototypes():
    return {rule: Prototype(None, _cfg(rule)) for rule in ('game_viability', 'dark_forest_y63')}


def _native(prototype, index, seed):
    seeds = np.array([seed & ((1 << 64) - 1)], dtype=np.uint64)
    with prototype.sweep(seeds, 1) as batch:
        return batch.records(index)[0], batch.records(index, adapter='replay')[0]


def _compare(index, seed, rule, prototypes):
    cfg = _cfg(rule)
    assert seed_from_index(index, 0) == seed
    direct, replay = _native(prototypes[rule], index, seed)
    python = evaluate_dynamic_seed(index, seed, cfg)
    assert len(direct['anchors']) == len(replay['anchors']) == len(python['anchors'])
    for d, r, p in zip(direct['anchors'], replay['anchors'], python['anchors']):
        for key in ANCHOR_KEYS:
            assert d.get(key) == r.get(key) == p.get(key), (rule, key)
        dm, rm, pm = (a['required_structures']['mansion'] for a in (d, r, p))
        for key in MANSION_KEYS:
            assert dm.get(key) == rm.get(key) == pm.get(key), (rule, key)
        if 'unfiltered_predicted_viable' in pm:
            expected_policy = ('Game Mansion viability: Dark Forest or Pale Garden' if rule == 'game_viability' else
                               'Dark Forest at start Y=63; fixed-Y predictor witness, actual surface unresolved')
            assert pm['anchor_biome_policy'] == expected_policy
        # Persisted inventory/audit path with the stored configuration.
        from seed_search.realm.inventory import detect_structures
        with Backend(seed) as backend:
            inv = detect_structures(p, cfg, backend)['required_structures']['mansion']
        assert inv['predicted_viable'] == pm['predicted_viable']
        assert inv.get('anchor_biome_witnesses') == pm.get('anchor_biome_witnesses')
    return direct, python


@pytest.mark.parametrize('rule', ['game_viability', 'dark_forest_y63'])
@pytest.mark.parametrize('fixture', LEADERS, ids=[str(f[0]) for f in LEADERS])
def test_leaderboard_candidates_agree_and_do_not_change(rule, fixture, prototypes):
    direct, python = _compare(*fixture, rule, prototypes)
    assert len(python['anchors']) == 1


@pytest.mark.parametrize('rule', ['game_viability', 'dark_forest_y63'])
@pytest.mark.parametrize('fixture', FIXTURES, ids=[str(f[0]) for f in FIXTURES])
def test_natural_mansion_fixtures_agree(rule, fixture, prototypes):
    _compare(*fixture, rule, prototypes)


@pytest.mark.parametrize('fixture,center,score,radial,start', [
    (LEADERS[0], [-424, -256], 591, 734090827, [360, 712]),
    (LEADERS[1], [832, -744], 532, 687189925, [1464, -728]),
])
def test_old_rule_refined_records_match_frozen_c6(prototypes, fixture, center, score, radial, start):
    # C6 rehearsal-20m candidate rows from the accepted release a7b632f.
    index, seed = fixture
    with prototypes['dark_forest_y63'].sweep([seed], 1, retention='survivors',
                                             max_misses=0, refine_centers=True) as batch:
        record, = batch.retained_records(index)
    anchor, = record['anchors']
    assert (anchor['evaluation_center'], anchor['baseline_score_observed'], anchor['radial_key']) == (center, score, radial)
    mansion = anchor['required_structures']['mansion']
    assert mansion['predicted_count'] == 1
    assert mansion['predicted_viable'] == mansion['unfiltered_predicted_viable'] == [start]
    assert mansion['anchor_biome_witnesses'] == [{'biome':'dark_forest', 'coordinate':[start[0], 63, start[1]]}]
