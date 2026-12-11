"""Pinned native bulk tiles; scalar/game-backed worker remains its own oracle."""
import time
from numbers import Integral
from .refinement_worker import NativeProvider, preflight_provider
from .refinement import make_tile,decode_tile


def execute_one(queue,provider_factory,*,seconds=60,quantum=1024):
    if type(seconds) is not int or not 1<=seconds<=60:raise ValueError('Tile worker budget1..60s')
    if type(quantum) is not int or quantum not in (256,1024):raise ValueError('Invalid native quantum')
    preflight_provider(provider_factory)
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
            if any(not isinstance(v,Integral) or isinstance(v,bool) for v in batch):
                raise ValueError('Invalid native tile values')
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
        self.preflight()
        from ..backend import Backend,native_runtime,biome_name,model_metadata
        from ..realm.native_identity import native_source_fingerprint
        from .. import _native
        from pathlib import Path
        import hashlib
        native_runtime()
        ident=self.context['identity']
        if (self.context['provider']!='procedural_model_v1' or ident['world_settings_id']!='default'
                or ident['model_id']!=model_metadata()['model']):
            raise ValueError('Unsupported native tile provider/model/settings')
        if (native_source_fingerprint()!=ident['source_sha256'] or
                hashlib.sha256(Path(_native.__file__).read_bytes()).hexdigest()!=ident['native_sha256']):
            raise ValueError('Refinement runtime differs from requested observation')
        self.backend=Backend(ident['seed'],threads=self.threads);self._name=biome_name
        return self
    def sample_points(self,points):
        return self.backend.biome_points(points,dimension=0 if self.context['dimension']=='overworld' else -1)


class BulkNativeSession:
    """One job/thread owns providers; a tile borrows one without closing it.

    Full contexts are frozen on first use per dimension. There is no global
    validation cache, and every new session validates its actual native runtime.
    """
    preflight = staticmethod(NativeProvider.preflight)

    def __init__(self,identity,*,threads):
        from copy import deepcopy
        from .models import validate_identity
        if type(threads) is not int or threads not in (1,2,4,8):
            raise ValueError('Invalid session threads')
        self._identity=deepcopy(validate_identity(identity));self._threads=threads
        self._providers={};self._owner=None;self._used=False

    def __enter__(self):
        import os,threading
        from contextlib import ExitStack
        if self._used:raise RuntimeError('Native session cannot be reopened')
        self._used=True;self._owner=(os.getpid(),threading.get_ident())
        self._stack=ExitStack()
        return self

    def _require_owner(self):
        import os,threading
        if self._owner!=(os.getpid(),threading.get_ident()):
            raise RuntimeError('Native session is closed or belongs to another process/thread')

    def __call__(self,context):
        from copy import deepcopy
        from contextlib import nullcontext
        from .accuracy import validate_context
        from .registry import canonical_json
        self._require_owner();ctx=validate_context(context)
        if ctx['identity']!=self._identity or ctx['provider']!='procedural_model_v1':
            raise ValueError('Native session context differs')
        dimension=ctx['dimension'];key=canonical_json(ctx)
        if dimension not in self._providers:
            provider=self._stack.enter_context(BulkNativeProvider(deepcopy(ctx),threads=self._threads))
            self._providers[dimension]=(key,provider)
        old_key,provider=self._providers[dimension]
        if key!=old_key or canonical_json(provider.context)!=old_key:
            raise ValueError('Native session context differs')
        return nullcontext(provider)

    def __exit__(self,*args):
        self._require_owner()
        try:return self._stack.__exit__(*args)
        finally:
            self._owner=None;self._providers.clear()
