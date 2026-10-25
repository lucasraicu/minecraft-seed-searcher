from pathlib import Path
ROOT=Path('/Users/lucasraicu/Downloads/minecraft-catalog-serial-20261024/candidate')
p=ROOT/'src/seed_search/catalog/extract.py';s=p.read_text();s=s.replace('def extract_observation_v2(identity,backend,*,name_for_id,previous=None,anchors=(),bounds=None,on_progress=None):','def extract_observation_v2(identity,backend,*,name_for_id,previous=None,anchors=(),bounds=None,on_progress=None,_checkpoint_bytes=None):')
s=s.replace('    from .registry import FEATURES_V2\n    validate_identity(identity)','    from .registry import FEATURES_V2,canonical_json\n    if on_progress is not None and _checkpoint_bytes is not None:\n        raise ValueError(\'Choose progress snapshots or the private checkpoint sink\')\n    validate_identity(identity)')
s=s.replace('        if on_progress:\n            validate_observation_v2(obs)\n            on_progress(copy.deepcopy(obs))','        if on_progress is not None or _checkpoint_bytes is not None:\n            validate_observation_v2(obs)\n            if _checkpoint_bytes is not None:\n                # Immutable payload cannot alias or mutate the live survey. The\n                # internal sink finishes its durable write before we continue.\n                _checkpoint_bytes(canonical_json(obs))\n            else:\n                on_progress(copy.deepcopy(obs))')
p.write_text(s)
p=ROOT/'src/seed_search/catalog/harvest_native.py';s=p.read_text();s=s.replace("    raw=canonical_json(value)\n    checksum=hashlib.sha256(raw).hexdigest().encode('ascii')", "    _save_checkpoint_bytes(path,canonical_json(value))\n\n\ndef _save_checkpoint_bytes(path,raw):\n    \"\"\"Internal sink for canonical bytes from the synchronous survey publisher.\"\"\"\n    if not isinstance(raw,bytes):raise TypeError('Checkpoint payload must be immutable bytes')\n    checksum=hashlib.sha256(raw).hexdigest().encode('ascii')")
s=s.replace("previous=previous,anchors=previous['anchors'] if previous is not None else [anchor],bounds=boxes,on_progress=checkpoint)","previous=previous,anchors=previous['anchors'] if previous is not None else [anchor],bounds=boxes,\n            **({'_checkpoint_bytes':lambda raw:_save_checkpoint_bytes(path,raw)} if 'execution' in options else {'on_progress':checkpoint}))")
s=s.replace('                    from functools import partial\n                    from .refinement_worker_fast import execute_one as execute_bulk, BulkNativeProvider','                    from .refinement_worker_fast import execute_one as execute_bulk')
s=s.replace("execute_bulk(q,partial(BulkNativeProvider,threads=execution['threads']),","execute_bulk(q,session,")
start=s.index('    progress=True\n',s.index('def _refine_v2('));end=s.index('\n\ndef publish_observation(',start)
block=s[start:end].rstrip()
prefix="    from contextlib import nullcontext\n    from .refinement_worker_fast import BulkNativeSession\n    # Session ownership covers every early return, timeout and failed queue write.\n    with (BulkNativeSession(obs['identity'],threads=execution['threads'])\n          if execution is not None else nullcontext()) as session:\n"
s=s[:start]+prefix+'\n'.join('    '+line if line else '' for line in block.splitlines())+'\n'+s[end:];p.write_text(s)
p=ROOT/'src/seed_search/catalog/refinement_worker_fast.py';s=p.read_text();s+='''

class BulkNativeSession:
    """One job/thread owns providers; a tile borrows one without closing it.

    Full contexts are frozen on first use per dimension. There is no global
    validation cache, and every new session validates its actual native runtime.
    """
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
''';p.write_text(s)
print('Isolated candidate changes written')
