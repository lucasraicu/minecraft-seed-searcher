"""Parity and performance tests for accelerated FastRealmScene and evaluate_large_realms_fast."""
import copy
import time
import pytest

from seed_search.catalog import realm_evaluation as original
from seed_search.catalog import realm_evaluation_fast as fast
from seed_search.catalog.models import identity, empty_observation_v2
from seed_search.catalog.registry import digest


def make_test_observation():
    ident = identity('17', model_id='26.50', native_sha256='a'*64, source_sha256='b'*64)
    obs = empty_observation_v2(ident)
    obs['bounds'] = {'overworld': [-5120, -5120, 5120, 5120], 'nether': [-1024, -1024, 1024, 1024]}
    obs['structures']['structure.village'] = [
        [-300, -300], [-300, 300], [300, -300], [300, 300],
        [1500, 1500], [-1500, -1500], [2000, -1000]
    ]
    obs['structures']['structure.ancient_city'] = [[-1200, 450], [500, -800]]
    obs['structures']['structure.mansion'] = [[1800, 1800]]
    obs['structures']['structure.trial_chamber'] = [
        [-400, -400], [400, 400], [-800, 800], [800, -800],
        [-1200, -1200], [1200, 1200], [1600, -1600], [-1600, 1600]
    ]
    obs['structures']['structure.fortress'] = [[-200, -200], [300, 300]]
    obs['structures']['structure.bastion'] = [[-100, 200], [200, -100], [400, 400]]
    obs['structures']['structure.stronghold'] = [[-600, 200]]
    obs['coverage'] = {
        'structure.village': {'status': 'complete', 'bounds': [-5120, -5120, 5120, 5120], 'method_id': 'predictor_viable_starts_v1'},
        'structure.ancient_city': {'status': 'complete', 'bounds': [-5120, -5120, 5120, 5120], 'method_id': 'predictor_viable_starts_v1'},
        'structure.mansion': {'status': 'complete', 'bounds': [-5120, -5120, 5120, 5120], 'method_id': 'predictor_viable_starts_v1'},
        'structure.trial_chamber': {'status': 'complete', 'bounds': [-5120, -5120, 5120, 5120], 'method_id': 'predictor_viable_starts_v1'},
        'structure.fortress': {'status': 'complete', 'bounds': [-1024, -1024, 1024, 1024], 'method_id': 'predictor_viable_starts_v1'},
        'structure.bastion': {'status': 'complete', 'bounds': [-1024, -1024, 1024, 1024], 'method_id': 'predictor_viable_starts_v1'},
        'structure.stronghold': {'status': 'partial', 'bounds': [-5120, -5120, 5120, 5120], 'method_id': 'predictor_bounded_strongholds_v2'},
    }
    return obs


def get_test_calibration():
    cal = original.load_calibration()
    if cal is not None:
        return cal
    return {
        'revision': 'catalog-realm-calibration-v1',
        'status': 'active',
        'budgets': {'total': 1250, 'overworld': 845, 'luxury_biomes': 265, 'nether': 140},
        'thresholds': {
            'sizes': {
                side: {
                    'village': {'base_levels': [6, 7], 'thresholds': [24, 28]},
                    'ancient_city': {'base_levels': [2, 3], 'thresholds': [6, 8]},
                    'trial_chamber': {'base_levels': [8, 10], 'thresholds': [18, 22]},
                    'mansion': {'base_levels': [1, 2], 'thresholds': [1, 2]},
                }
                for side in ('4096', '8192')
            }
        }
    }


def test_captured_points_exact_parity():
    obs = make_test_observation()
    cal = get_test_calibration()

    orig_scene = original.RealmScene(obs, cal)
    fast_scene = fast.FastRealmScene(obs, cal)

    test_boxes = [
        (-2048, -2048, 2048, 2048),
        (-1024, -1024, 1024, 1024),
        (0, 0, 4096, 4096),
        (-4096, -4096, 0, 0),
        (-512, -512, 512, 512),
    ]

    for name in ('village', 'ancient_city', 'mansion', 'trial_chamber', 'fortress', 'bastion'):
        for box in test_boxes:
            pts_orig = orig_scene.captured(name, box)
            pts_fast = fast_scene.captured(name, box)
            assert pts_orig == pts_fast, f"Mismatch on {name} in box {box}"


def test_absent_calibration_retains_explicit_pending(monkeypatch):
    monkeypatch.setattr(original, 'load_calibration', lambda: None)
    monkeypatch.setattr(fast, 'load_calibration', lambda: None)
    obs = make_test_observation()
    assert fast.evaluate_large_realms_fast(obs) == original.evaluate_large_realms(obs)


def test_exhausted_initialization_budget_is_not_reported_as_complete():
    obs = make_test_observation()
    a = original.evaluate_large_realms(obs, get_test_calibration(), max_centers=81, seconds=1e-12)
    b = fast.evaluate_large_realms_fast(obs, get_test_calibration(), max_centers=81, seconds=1e-12)
    a.pop('wall_seconds'); b.pop('wall_seconds')
    assert a == b
    assert all(x['search_budget_exhausted'] and x['candidates_evaluated'] == 0
               for x in a['sizes'].values())


def test_evaluate_center_exact_parity():
    obs = make_test_observation()
    cal = get_test_calibration()

    orig_scene = original.RealmScene(obs, cal)
    fast_scene = fast.FastRealmScene(obs, cal)

    test_centers = [
        (0, 0),
        (-512, 512),
        (512, -512),
        (1024, 1024),
        (-1024, -1024),
    ]

    deadline = time.monotonic() + 10.0

    for side in (4096, 8192):
        for center in test_centers:
            res_orig = orig_scene.evaluate(center, side, deadline)
            res_fast = fast_scene.evaluate(center, side, deadline)

            # Compare all keys
            assert set(res_orig.keys()) == set(res_fast.keys())
            for k in res_orig:
                assert res_orig[k] == res_fast[k], f"Mismatch on key '{k}' for center {center}, side {side}"


def test_axis_events_exact_parity():
    obs = make_test_observation()
    cal = get_test_calibration()

    orig_scene = original.RealmScene(obs, cal)
    fast_scene = fast.FastRealmScene(obs, cal)

    for center in [(0, 0), (256, -256)]:
        for side in (4096, 8192):
            for axis in (0, 1):
                ev_orig = orig_scene.axis_events(center, side, axis)
                ev_fast = fast_scene.axis_events(center, side, axis)
                assert ev_orig == ev_fast


def test_evaluate_large_realms_fast_full_parity_and_speedup():
    obs = make_test_observation()
    cal = get_test_calibration()

    # Run original
    t0 = time.perf_counter()
    res_orig = original.evaluate_large_realms(obs, cal, max_centers=81, seconds=10)
    orig_time = time.perf_counter() - t0

    # Run fast
    t0 = time.perf_counter()
    res_fast = fast.evaluate_large_realms_fast(obs, cal, max_centers=81, seconds=10)
    fast_time = time.perf_counter() - t0

    # Exclude wall_seconds from exact equality check
    res_orig_clean = copy.deepcopy(res_orig)
    res_fast_clean = copy.deepcopy(res_fast)
    res_orig_clean.pop('wall_seconds', None)
    res_fast_clean.pop('wall_seconds', None)

    assert res_orig_clean == res_fast_clean
    print(f"\nOriginal Realm evaluation: {orig_time*1000:.2f}ms, Fast Realm evaluation: {fast_time*1000:.2f}ms")
    print(f"Speedup: {orig_time / fast_time:.2f}x")
