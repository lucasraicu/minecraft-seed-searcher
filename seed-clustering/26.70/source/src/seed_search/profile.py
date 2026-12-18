"""Bedrock version profiles for the personal predictor.

A native build holds exactly one profile, chosen at compile time with
SEED_SEARCH_BEDROCK_PROFILE (native/build.py). Configuration, runs and BDS pins
follow the loaded build, so a 26.52 configuration or run is rejected by a 26.70
process and the reverse. Old 26.52 evidence keeps its meaning.
"""

PROFILES = {
    'bedrock-26.52': {
        'game': {'target_version': '26.52', 'backend_model': 'MC_26_50', 'bds_version': '1.26.52.3'},
        'bds': {'version': '1.26.52.3', 'image': 'bedrock-verification-poc:1.26.52.3',
                'image_id': 'sha256:cf479afd0ab8a8bb095f7aa71fd42064cf5ba7aff6c8a8f4f5503aac826511d8',
                'enabled': True},
    },
    'bedrock-26.70': {
        # Same MC_26_50 generator/structure logic; Overworld biome table from MC_26_60
        # (Ice Caves) plus the measured monument/shipwreck Ice Caves rule.
        'game': {'target_version': '26.70', 'backend_model': 'MC_26_50', 'bds_version': '1.26.70.3',
                 'overworld_biome_table': 'MC_26_60'},
        # The legacy in-search BDS adapter is pinned to 1.26.52.3; for 26.70 it stays off and
        # worlds are checked with scripts/bedrock_26_70/paired_worlds.py instead.
        'bds': {'version': '1.26.70.3', 'image': 'seedcheck-bds:1.26.70.3',
                'image_id': 'sha256:a33d2a395fff7e30d3e493a9c95ca373ab8b1b7a09f6f2db6275b78d773ceb54',
                'enabled': False},
    },
}


LEGACY_PROFILE = 'bedrock-26.52'


def extension_profile(ffi, lib):
    """Profile compiled into a loaded extension; builds without the symbol are 26.52."""
    getter = getattr(lib, 'ss_bedrock_profile', None)
    name = ffi.string(getter()).decode() if getter is not None else LEGACY_PROFILE
    if name not in PROFILES:
        raise RuntimeError(f'Unknown native Bedrock profile {name}')
    return name


def active_profile():
    """Profile compiled into this checkout's seed_search._native module."""
    from ._native import ffi, lib
    return extension_profile(ffi, lib)


def loaded_profile():
    """Active profile, or 26.52 when no native module is importable.

    Nothing can predict without the native module, so the fallback cannot label
    26.70 predictions as 26.52; it only keeps pure configuration tooling usable.
    """
    try:
        return active_profile()
    except ImportError:
        return LEGACY_PROFILE


def default_build_profile(explicit=None):
    """Profile for a new private native build, as '26.52' or '26.70'.

    An explicit choice wins, then SEED_SEARCH_BEDROCK_PROFILE, then the profile of this
    checkout's seed_search._native. A private build therefore matches the checkout that
    will load it unless the caller deliberately asks for the other profile.
    """
    import os
    name = explicit or os.environ.get('SEED_SEARCH_BEDROCK_PROFILE') or loaded_profile().removeprefix('bedrock-')
    if 'bedrock-' + name not in PROFILES:
        raise ValueError('Bedrock profile must be 26.52 or 26.70')
    return name


def profile_settings(name=None):
    return PROFILES[name or loaded_profile()]


def require_legacy_profile(what):
    """Fail closed where a 26.52-only tool would mislabel 26.70 predictions."""
    name = loaded_profile()
    if name != LEGACY_PROFILE:
        raise ValueError(f'{what} is pinned to Bedrock 26.52; this checkout runs the {name} build')
