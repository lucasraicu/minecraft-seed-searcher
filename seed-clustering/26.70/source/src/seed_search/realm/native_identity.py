"""Validate native identity at load/job boundaries, without hashing per seed.

Backend construction caches successful validation for an immutable loaded runtime
in this process. Source edits during a session require explicit native_runtime()
preflight at the next job boundary; this cache cannot monitor later disk edits.
Wheels without C sources require a well-formed embedded build digest, rather than
claiming comparison with an unavailable checkout. No implicit rebuild occurs.
"""
import hashlib
import os
from pathlib import Path
import re
import threading

ROOT = Path(__file__).resolve().parents[3]
_VALIDATION_LOCK = threading.RLock()
# Strong references prevent id reuse from accepting a different ffi/lib pair.
_VALIDATED_RUNTIMES = {}


def _after_fork():
    global _VALIDATION_LOCK, _VALIDATED_RUNTIMES
    _VALIDATION_LOCK = threading.RLock()
    _VALIDATED_RUNTIMES = {}


if hasattr(os, 'register_at_fork'):
    os.register_at_fork(after_in_child=_after_fork)


def native_source_fingerprint():
    """Location-independent fingerprint embedded in both compiled extensions."""
    import json
    paths = [*ROOT.glob('native/*.c'), *ROOT.glob('native/*.h'), *ROOT.glob('native/*.inc'),
             *ROOT.glob('vendor/cubiomes-bedrock/*.c'), *ROOT.glob('vendor/cubiomes-bedrock/*.h'),
             *ROOT.glob('vendor/cubiomes-bedrock/tables/*.h')]
    # A wheel has no editable C checkout; its extension is built with its sources.
    if not paths:return None
    hashes={str(p.relative_to(ROOT)):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
    return hashlib.sha256(json.dumps(hashes,sort_keys=True).encode()).hexdigest()


def validate_compiled_sources(ffi, lib, *, force=True):
    """Fresh explicit preflight by default; invalidate even if validation raises.

    Holding one lock through validation prevents concurrent forced validation and
    cached constructors from racing. The hot path only checks process/object IDs.
    """
    key = (os.getpid(), id(ffi), id(lib))
    with _VALIDATION_LOCK:
        if not force and key in _VALIDATED_RUNTIMES:
            return
        _VALIDATED_RUNTIMES.pop(key, None)
        expected = native_source_fingerprint()
        try:
            ptr = lib.ss_source_fingerprint()
            actual = ffi.string(ptr).decode('ascii') if ptr != ffi.NULL else ''
        except (AttributeError, TypeError, UnicodeError):
            actual = ''
        if not re.fullmatch(r'[0-9a-fA-F]{64}', actual) or (expected is not None and actual != expected):
            raise ValueError('Compiled native sources changed; rebuild the active engine')
        _VALIDATED_RUNTIMES[key] = (ffi, lib)


def ensure_runtime_validated(ffi, lib):
    """Validate once per loaded runtime/process; failures are never cached."""
    validate_compiled_sources(ffi, lib, force=False)


def validate_native_sources(identity):
    inputs = identity.get('inputs')
    required = ('native/blueprint_batch.h', 'native/blueprint_batch.inc',
                'native/blueprint_dynamic.inc', 'vendor/cubiomes-bedrock/noise.c')
    if not isinstance(inputs, dict) or any(name not in inputs for name in required):
        raise ValueError('Native source manifest unavailable; rebuild the active engine')
    stale = []
    for name, digest in inputs.items():
        path = (ROOT / name).resolve()
        if (not path.is_relative_to(ROOT) or not path.is_file() or
                hashlib.sha256(path.read_bytes()).hexdigest() != digest):
            stale.append(name)
    if stale:
        raise ValueError('Stale native source inputs; rebuild the active engine: ' + ', '.join(stale))


def build_profile(identity):
    """Bedrock profile recorded by scripts/build_blueprint_batch.py (older builds: 26.52)."""
    from ..profile import LEGACY_PROFILE
    return identity.get('bedrock_profile', LEGACY_PROFILE)


def _validate_ice_veto(model):
    if not isinstance(model, dict) or model.keys() != {'shipwreck', 'monument'}:
        raise ValueError('Native Ice Caves veto identity is required')
    for rule in model.values():
        if (not isinstance(rule, dict) or rule.keys() != {'radius', 'min_y'} or
                type(rule['radius']) is not int or not 0 <= rule['radius'] <= 256 or
                type(rule['min_y']) is not int or not -64 <= rule['min_y'] <= 63):
            raise ValueError('Invalid native Ice Caves veto identity')
    return model


def compiled_ice_veto(ffi, lib):
    """Read the structure veto parameters from the loaded 26.70 binary."""
    from ..profile import LEGACY_PROFILE, extension_profile
    if extension_profile(ffi, lib) == LEGACY_PROFILE:
        return None
    getter = getattr(lib, 'ss_ice_veto_parameters', None)
    if getter is None:
        raise ValueError('Compiled Ice Caves veto identity is unavailable; rebuild the active engine')
    shipwreck_radius, shipwreck_min_y, monument_radius, monument_min_y = (
        ffi.new('int *') for _ in range(4)
    )
    getter(shipwreck_radius, shipwreck_min_y, monument_radius, monument_min_y)
    return _validate_ice_veto({
        'shipwreck': {'radius': shipwreck_radius[0], 'min_y': shipwreck_min_y[0]},
        'monument': {'radius': monument_radius[0], 'min_y': monument_min_y[0]},
    })


def portable_native_identity(native, profile):
    """Project a recorded native runtime onto the fields shared across hosts."""
    hashes = native.get('record_computation_identity', {}).get('sha256', {})
    sources = {k: v for k, v in hashes.items() if Path(k).suffix in ('.py', '.c', '.h', '.inc', '.json')}
    identity = {'sources': sources, 'adapter': native.get('record_adapter_sha256'),
                'record_sources': native.get('record_sources_sha256'),
                'policy': native.get('policy_sha256'), 'stronghold_after': native.get('stronghold_after')}
    if not sources or not identity['policy']:
        raise ValueError('Native source/policy identity is required')
    if profile == 'bedrock-26.70':
        identity['ice_caves_veto'] = _validate_ice_veto(native.get('ice_caves_veto'))
    return identity


def compatible_native_build(directory):
    import json
    from ..profile import loaded_profile
    try:
        identity = json.loads((Path(directory) / 'identity.json').read_text())
        if build_profile(identity) != loaded_profile():
            return False
        validate_native_sources(identity)
        extension = Path(identity['extension'])
        return (extension.resolve().is_relative_to(Path(directory).resolve()) and
                hashlib.sha256(extension.read_bytes()).hexdigest() == identity['extension_sha256'])
    except (ValueError, KeyError, OSError, TypeError):
        return False
