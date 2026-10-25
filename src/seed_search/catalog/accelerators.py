"""Explicit source-bound CPU implementations for new catalog configurations."""
import hashlib
from pathlib import Path

from .registry import CONTRACT_ROOT, digest

REVISION = 'catalog-cpu-accelerators-v1'
_SOURCES = (
    'catalog/accelerators.py', 'catalog/realm_evaluation_fast.py',
    'catalog/summaries_v3_spatial.py', 'catalog/realm_evaluation.py',
    'catalog/summaries.py', 'catalog/summaries_fast.py', 'catalog/calibration.py',
    'catalog/geometry.py', 'catalog/models.py', 'catalog/codec.py',
    'catalog/registry.py', 'catalog/anchors.py',
    'catalog/biome_extension.py', 'realm/config.py', 'realm/blueprint.py',
    'realm/dynamic.py', 'realm/biomes.py', 'realm/bounds.py', 'realm/sampling.py',
)


def pin():
    from ..realm.config import dynamic_v3_blueprint_config
    base = Path(__file__).resolve().parents[1]
    calibration = CONTRACT_ROOT.parent/'v2/realm_calibration.json'
    return dict(revision=REVISION,
        sources={name: hashlib.sha256((base/name).read_bytes()).hexdigest() for name in _SOURCES},
        calibration_sha256=hashlib.sha256(calibration.read_bytes()).hexdigest(),
        blueprint_digest=digest(dynamic_v3_blueprint_config()))


def validate_pin(value):
    if not isinstance(value, dict) or value != pin():
        raise ValueError('CPU accelerator source/configuration differs; use a new policy workspace')
    return value
