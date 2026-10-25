"""Explicit immutable execution profiles for new native catalog workspaces."""
import hashlib
from pathlib import Path
from .registry import digest

REVISION = 'catalog-native-bulk-openmp-v1'
SOURCES = ('backend.py','catalog/native_execution.py','catalog/refinement_worker_fast.py',
    'catalog/refinement_worker.py','catalog/refinement.py','catalog/refinement_queue.py',
    'catalog/harvest_native.py','catalog/automation.py','catalog/extract.py',
    'catalog/biome_extension.py','catalog/ingestion.py','catalog/accuracy.py','catalog/checkpoint_store.py','catalog/store.py','catalog/publication_fast.py','catalog/harvest.py','catalog/bounded_worlds.py')


def pin(threads=1, quantum=1024, *, checkpoint=None, publication=None, world_workers=1):
    if type(world_workers) is not int or world_workers not in (1,2):raise ValueError('World workers must be1 or2')
    if world_workers==2 and threads!=2:raise ValueError('Initial two-world profile requires two native threads per child')
    if publication not in (None,'catalog-publication-entry-v1'):raise ValueError('Invalid publication execution revision')
    if checkpoint not in (None,'catalog-checkpoint-delta-v1'):raise ValueError('Invalid checkpoint execution revision')
    if type(threads) is not int or threads not in (1,2,4,8):
        raise ValueError('Catalog native threads must be 1,2,4 or8')
    if type(quantum) is not int or quantum not in (256,1024):
        raise ValueError('Native refinement quantum must be256 or1024')
    from .. import _native
    from ..backend import native_runtime
    runtime = native_runtime()
    if threads > 1 and not runtime['openmp']:
        raise ValueError('Explicit OpenMP runtime required')
    base = Path(__file__).resolve().parents[1]
    return dict(revision=REVISION,threads=threads,quantum=quantum,
        **({'checkpoint':checkpoint} if checkpoint is not None else {}),
        **({'publication':publication} if publication is not None else {}),
        **({'world_workers':world_workers} if world_workers!=1 else {}),
        openmp_environment=dict(KMP_BLOCKTIME='0',OMP_MAX_ACTIVE_LEVELS='1'),
        native_sha256=hashlib.sha256(Path(_native.__file__).read_bytes()).hexdigest(),
        runtime=runtime,sources={name:hashlib.sha256((base/name).read_bytes()).hexdigest() for name in SOURCES})


def validate_pin(value):
    if not isinstance(value,dict) or value != pin(value.get('threads'),value.get('quantum'),checkpoint=value.get('checkpoint'),publication=value.get('publication'),world_workers=value.get('world_workers',1)):
        raise ValueError('Catalog execution source/runtime/profile differs; use a new workspace')
    return value


def threads(options):
    profile=options.get('execution')
    return 1 if profile is None else validate_pin(profile)['threads']


def require_environment(profile):
    """Require the validated profile's process settings; never mutate a loaded runtime.

    Launch the new workspace's runner with these values before importing OpenMP.
    This guard detects missing/mismatched settings, not historical env mutations.
    """
    import os
    if any(os.environ.get(key) != expected for key,expected in profile['openmp_environment'].items()):
        raise ValueError('Launch catalog runner with its pinned OpenMP environment before loading the native runtime')
