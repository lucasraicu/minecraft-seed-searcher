from pathlib import Path
B=Path('/Users/lucasraicu/Downloads/minecraft-catalog-openmp-20261023/candidate/src/seed_search')
p=B/'backend.py';s=p.read_text().replace('def __init__(self, seed: str | int, raw_cache_entries: int = 0):','def __init__(self, seed: str | int, raw_cache_entries: int = 0, *, threads: int | None = None):')
s=s.replace('        self.native_work={}\n        self.seed',"        if threads is not None and (type(threads) is not int or not 1 <= threads <= 36):\n            raise ValueError('Native threads must be 1–36')\n        self.native_work={}\n        self.seed",1)
s=s.replace('            ptr = lib.ss_create(self.seed & MASK64)\n            if ptr != ffi.NULL and _NATIVE_THREADS>1:\n                if lib.ss_set_threads(ptr,_NATIVE_THREADS)!=0:',"            selected = _NATIVE_THREADS if threads is None else threads\n            if selected > 1 and not lib.ss_openmp_enabled():\n                raise ValueError('Native threading requires an explicitly built OpenMP runtime')\n            self.native_threads = selected\n            ptr = lib.ss_create(self.seed & MASK64)\n            if ptr != ffi.NULL and selected>1:\n                if lib.ss_set_threads(ptr,selected)!=0:")
p.write_text(s)
p=B/'catalog/native_execution.py';p.write_text('''"""Explicit immutable execution profiles for new native catalog workspaces."""
import hashlib
from pathlib import Path
from .registry import digest

REVISION = 'catalog-native-bulk-openmp-v1'
SOURCES = ('backend.py','catalog/native_execution.py','catalog/refinement_worker_fast.py',
    'catalog/refinement_worker.py','catalog/refinement.py','catalog/refinement_queue.py',
    'catalog/harvest_native.py','catalog/automation.py','catalog/extract.py',
    'catalog/biome_extension.py','catalog/ingestion.py','catalog/accuracy.py')


def pin(threads=1, quantum=1024):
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
        native_sha256=hashlib.sha256(Path(_native.__file__).read_bytes()).hexdigest(),
        runtime=runtime,sources={name:hashlib.sha256((base/name).read_bytes()).hexdigest() for name in SOURCES})


def validate_pin(value):
    if not isinstance(value,dict) or value != pin(value.get('threads'),value.get('quantum')):
        raise ValueError('Catalog execution source/runtime/profile differs; use a new workspace')
    return value


def threads(options):
    profile=options.get('execution')
    return 1 if profile is None else validate_pin(profile)['threads']
''')
p=B/'catalog/refinement_worker_fast.py';p.write_text('''"""Pinned native bulk tiles; scalar/game-backed worker remains its own oracle."""
import time
from .refinement_worker import NativeProvider
from .refinement import make_tile,decode_tile


def execute_one(queue,provider_factory,*,seconds=60,quantum=1024):
    if type(seconds) is not int or not 1<=seconds<=60:raise ValueError('Tile worker budget1..60s')
    if type(quantum) is not int or quantum not in (256,1024):raise ValueError('Invalid native quantum')
    claim=queue.claim(lease_seconds=seconds+30)
    if claim is None:return dict(status='no_ready_work')
    start=time.monotonic();spec=claim['spec'];ctx=spec['context']
    if ctx['provider']!='procedural_model_v1':raise ValueError('Bulk native tiles require procedural model provider')
    # Validate geometry/context/height before allocation or provider calls.
    x,z,hx,hz=spec['bounds'];count=(hx-x)*(hz-z)
    if not 1<=count<=4096:raise ValueError('Invalid native tile bounds')
    make_tile(ctx,spec['bounds'],spec['y'],[None]*count)
    def check():
        if time.monotonic()-start>seconds:raise TimeoutError('Tile sampling wall budget')
    values=[]
    with provider_factory(ctx) as provider:
        for first in range(0,count,quantum):
            check()
            points=[[x+i%(hx-x),spec['y'],z+i//(hx-x)] for i in range(first,min(count,first+quantum))]
            batch=provider.sample_points(points)
            if len(batch)!=len(points):raise ValueError('Truncated native tile batch')
            values.extend(int(v) for v in batch)
            check()
        names={str(raw):provider.name(raw) for raw in set(values)}
        tile=make_tile(ctx,spec['bounds'],spec['y'],values,biome_names=names)
        decode_tile(tile);check()
    # Error/crash leaves original fenced lease, never guessed completion.
    queue.complete(claim,tile)
    return dict(status='complete',task_id=claim['task_id'],tile_id=tile['tile_id'],seconds=time.monotonic()-start)


class BulkNativeProvider(NativeProvider):
    def __init__(self,context,*,threads):
        super().__init__(context);self.threads=threads
    def __enter__(self):
        # Original provider independently validates native/model/source identity.
        super().__enter__()
        self.backend.close()
        from ..backend import Backend
        self.backend=Backend(self.context['identity']['seed'],threads=self.threads)
        return self
    def sample_points(self,points):
        return self.backend.biome_points(points,dimension=0 if self.context['dimension']=='overworld' else -1)
''')
p=B/'catalog/automation.py';s=p.read_text().replace("'native_pin','derivation','accelerators'}","'native_pin','derivation','accelerators','execution'}")
s=s.replace("    if 'accelerators' in options:\n        from .accelerators import validate_pin", "    if 'execution' in options:\n        from .native_execution import validate_pin as validate_execution\n        validate_execution(options['execution'])\n        if 'accelerators' not in options or 'derivation' in options:\n            raise ValueError('Native execution requires explicit qualified CPU accelerators')\n    if 'accelerators' in options:\n        from .accelerators import validate_pin")
s=s.replace("with Backend(observation['identity']['seed']) as backend:","with Backend(observation['identity']['seed'], **({'threads':config['options']['execution']['threads']} if 'execution' in config['options'] else {})) as backend:")
p.write_text(s)
p=B/'catalog/harvest_native.py';s=p.read_text().replace("'native_pin','accelerators'}","'native_pin','accelerators','execution'}")
s=s.replace("    if 'accelerators' in options:\n        from .accelerators import validate_pin", "    if 'execution' in options:\n        from .native_execution import validate_pin as validate_execution\n        validate_execution(options['execution'])\n        if 'accelerators' not in options:raise ValueError('Native execution requires qualified CPU accelerators')\n    if 'accelerators' in options:\n        from .accelerators import validate_pin")
s=s.replace("    def checkpoint(value):save_checkpoint(path,value)\n    atomic_json", "    if 'execution' in options and previous is not None:\n        settings=path.with_suffix('.settings.json')\n        if not settings.is_file() or json.loads(settings.read_bytes()).get('execution') != options['execution']:\n            raise ValueError('Checkpoint execution profile differs')\n    def checkpoint(value):save_checkpoint(path,value)\n    atomic_json")
s=s.replace("dict(native_threads=1,numeric_threads=1,\n        nice=os.getpriority(os.PRIO_PROCESS,0),protocol=2)","dict(native_threads=options.get('execution',{}).get('threads',1),numeric_threads=1,\n        nice=os.getpriority(os.PRIO_PROCESS,0),protocol=2,\n        **({'execution':options['execution']} if 'execution' in options else {}))")
s=s.replace("with Backend(actual['seed']) as backend:","with Backend(actual['seed'], **({'threads':options['execution']['threads']} if 'execution' in options else {})) as backend:")
s=s.replace('_refine_v2(obs,backend,path,deadline,checkpoint)','_refine_v2(obs,backend,path,deadline,checkpoint,execution=options.get(\'execution\'))',1)
s=s.replace('def _refine_v2(obs,backend,path,deadline,checkpoint):','def _refine_v2(obs,backend,path,deadline,checkpoint,*,execution=None):')
s=s.replace('                execute_one(q,NativeProvider,seconds=seconds)',"                if execution is None:\n                    execute_one(q,NativeProvider,seconds=seconds)\n                else:\n                    from functools import partial\n                    from .refinement_worker_fast import execute_one as execute_bulk, BulkNativeProvider\n                    execute_bulk(q,partial(BulkNativeProvider,threads=execution['threads']),\n                        seconds=seconds,quantum=execution['quantum'])")
# Copying a checkpoint across attempts must copy the verified profile receipt too.
s=s.replace('        save_checkpoint(checkpoint, value)\n    log =',"        old_settings=previous.with_suffix('.settings.json')\n        if 'execution' in (options or {}):\n            if not old_settings.is_file() or json.loads(old_settings.read_bytes()).get('execution') != options['execution']:\n                raise ValueError('Previous checkpoint execution profile differs')\n            atomic_json(checkpoint.with_suffix('.settings.json'),json.loads(old_settings.read_bytes()))\n        save_checkpoint(checkpoint, value)\n    log =")
p.write_text(s)
print('Candidate written')
