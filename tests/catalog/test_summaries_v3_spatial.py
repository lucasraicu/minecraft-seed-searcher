"""Parity and performance tests for accelerated summarize_v3_spatial."""
import copy
import time
import pytest

from seed_search.catalog.summaries_fast import summarize_v3 as fast_orig
from seed_search.catalog.summaries_v3_spatial import summarize_v3_spatial, derivation_pin_spatial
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
    obs['structures']['structure.trial_chamber'] = [
        [-400, -400], [400, 400], [-800, 800], [800, -800]
    ]
    obs['biomes']['overworld'] = [
        [-300, 63, -300, 1], [300, 63, 300, 1], [0, 63, 0, 2], [1000, 63, 1000, 3]
    ]
    obs['biomes']['nether'] = [
        [-100, 64, -100, 8], [100, 64, 100, 9]
    ]
    obs['biome_names'] = {'1': 'plains', '2': 'desert', '3': 'forest', '8': 'nether_wastes', '9': 'crimson_forest'}
    obs['coverage'] = {
        'structure.village': {'status': 'complete', 'bounds': [-5120, -5120, 5120, 5120], 'method_id': 'predictor_viable_starts_v1'},
        'structure.ancient_city': {'status': 'complete', 'bounds': [-5120, -5120, 5120, 5120], 'method_id': 'predictor_viable_starts_v1'},
        'structure.trial_chamber': {'status': 'complete', 'bounds': [-5120, -5120, 5120, 5120], 'method_id': 'predictor_viable_starts_v1'},
    }
    return obs


def test_derivation_pin_spatial():
    pin = derivation_pin_spatial()
    assert pin['revision'] == 'catalog-derivation-v3-spatial-v1'
    assert len(pin['source_sha256']) == 64


def test_overworld_only_extension_matches_existing_derivation():
    from seed_search.catalog.biome_extension import provider_id, validate_extension
    from seed_search.catalog.registry import SAMPLING_PROFILE_REVISION_V3
    obs = make_test_observation()
    extension = dict(revision='catalog-biome-extension-v3',
        base_observation_id=digest(obs), sampling_profile_revision=SAMPLING_PROFILE_REVISION_V3,
        provider_id=provider_id(obs), bounds=obs['bounds']['overworld'],
        biomes={'overworld': [[0, 96, 0, 1]]}, biome_names={'1': 'plains'})
    validate_extension(extension, obs)
    assert summarize_v3_spatial(obs, extension=extension) == fast_orig(obs, extension=extension)


def test_corrupt_extension_dimension_is_rejected():
    from seed_search.catalog.biome_extension import provider_id
    from seed_search.catalog.registry import SAMPLING_PROFILE_REVISION_V3
    obs = make_test_observation()
    extension = dict(revision='catalog-biome-extension-v3',
        base_observation_id=digest(obs), sampling_profile_revision=SAMPLING_PROFILE_REVISION_V3,
        provider_id=provider_id(obs), bounds=obs['bounds']['overworld'],
        biomes={'overworld': [[0, 96, 0, 1]], 'nether': []}, biome_names={'1': 'plains'})
    with pytest.raises(ValueError, match='mapping/dimension'):
        summarize_v3_spatial(obs, extension=extension)


def test_summarize_v3_spatial_exact_parity_and_speedup():
    obs = make_test_observation()

    # Original V3 derivation
    t0 = time.perf_counter()
    sums_orig = fast_orig(obs)
    orig_time = time.perf_counter() - t0

    # Accelerated Spatial derivation
    t0 = time.perf_counter()
    sums_spatial = summarize_v3_spatial(obs)
    spatial_time = time.perf_counter() - t0

    assert len(sums_orig) == len(sums_spatial)

    for i in range(len(sums_orig)):
        s_orig = sums_orig[i]
        s_spat = sums_spatial[i]
        assert s_orig['layout_id'] == s_spat['layout_id'], f"Layout ID mismatch at row {i}"
        assert s_orig['features'] == s_spat['features'], f"Features mismatch at row {i}"
        assert s_orig == s_spat, f"Full summary mismatch at row {i}"

    print(f"\nOriginal summarize_v3: {orig_time*1000:.2f}ms, Spatial summarize_v3: {spatial_time*1000:.2f}ms")
    if spatial_time > 0:
        print(f"Speedup: {orig_time / spatial_time:.2f}x")
