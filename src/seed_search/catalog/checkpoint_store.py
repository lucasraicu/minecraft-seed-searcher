"""Opt-in per-job bounded immutable checkpoint chain, never a legacy reader."""
import copy
import fcntl
import hashlib
import json
import os
import re
from pathlib import Path
from .ingestion import atomic_bytes,verify_no_symlinks
from .registry import canonical_json,digest
from .models import validate_observation_v2

REVISION='catalog-checkpoint-delta-v1'
MAX_OBJECT=32<<20
MAX_REPLAY=128<<20
MAX_DELTAS=32
DIMS=('overworld','nether')


def _sha(raw):return hashlib.sha256(raw).hexdigest()
def _hex(value):
    if not isinstance(value,str) or not re.fullmatch('[0-9a-f]{64}',value):raise ValueError('Invalid checkpoint hash')
    return value

def _integer(value):
    if type(value) is not int or not 1<=value<=1000000000:raise ValueError('Invalid checkpoint sequence')
    return value

def _bytes(path,cap=MAX_OBJECT):
    p=verify_no_symlinks(path)
    if not p.is_file() or p.stat().st_size>cap:raise ValueError('Checkpoint object size/type')
    raw=p.read_bytes()
    if len(raw)>cap:raise ValueError('Checkpoint object grew')
    return raw

def _json(raw):
    if type(raw) is not bytes or len(raw)>MAX_OBJECT:raise ValueError('Checkpoint object size/type')
    def reject(_):raise ValueError('Nonfinite checkpoint JSON')
    return json.loads(raw,parse_constant=reject)

def _pointer(path):
    return _json(_bytes(path,4096))

def _durable_directories(objects):
    objects.mkdir(parents=True,exist_ok=True)
    for directory in (objects,objects.parent,objects.parent.parent):
        verify_no_symlinks(directory);fd=os.open(directory,os.O_RDONLY)
        try:os.fsync(fd)
        finally:os.close(fd)


def _parts(path):return verify_no_symlinks(Path(path).with_suffix('.checkpoint'))/'objects'

def _top(obs):return {k:v for k,v in obs.items() if k!='biomes'}

def _state(obs):return dict(top=digest(_top(obs)),biomes={d:digest(['base',obs['biomes'][d]]) for d in DIMS})

def _root(state):return digest(state)


def _manifest(pointer,loader,binding):
    if not isinstance(pointer,dict) or set(pointer)!={'revision','manifest'} or pointer['revision']!=REVISION:
        raise ValueError('Explicit checkpoint revision differs')
    ident=_hex(pointer['manifest']);raw=loader(ident)
    if _sha(raw)!=ident:raise ValueError('Checkpoint manifest checksum')
    m=_json(raw)
    fields={'revision','binding','sequence','base','base_sequence','deltas','parent','state','identity_sha256'}
    if not isinstance(m,dict) or set(m)!=fields or m['revision']!=REVISION or m['binding']!=digest(binding):
        raise ValueError('Checkpoint binding/schema differs')
    _integer(m['sequence']);_integer(m['base_sequence']);_hex(m['base']);_hex(m['identity_sha256'])
    if m['parent'] is not None:_hex(m['parent'])
    if not isinstance(m['deltas'],list) or len(m['deltas'])>MAX_DELTAS or len(set(m['deltas']))!=len(m['deltas']):
        raise ValueError('Checkpoint delta count/duplicate')
    for sha in m['deltas']:_hex(sha)
    if m['base_sequence']+len(m['deltas'])!=m['sequence']:raise ValueError('Checkpoint sequence differs')
    return m


def _replay(pointer,loader,binding,validate):
    used=[0]
    def load(sha):
        raw=loader(_hex(sha));used[0]+=len(raw)
        if used[0]>MAX_REPLAY or _sha(raw)!=sha:raise ValueError('Checkpoint replay/checksum limit')
        return _json(raw)
    m=_manifest(pointer,loader,binding);base=load(m['base'])
    if (not isinstance(base,dict) or set(base)!={'revision','binding','sequence','observation','state'}
            or base['revision']!=REVISION+'-base' or base['binding']!=digest(binding)
            or base['sequence']!=m['base_sequence']):raise ValueError('Checkpoint base differs')
    _integer(base['sequence'])
    obs=base['observation'];state=_state(obs)
    if state!=base['state']:raise ValueError('Checkpoint base state hash')
    for sequence,sha in enumerate(m['deltas'],m['base_sequence']+1):
        delta=load(sha)
        if (not isinstance(delta,dict) or set(delta)!={'revision','binding','sequence','previous','top','biomes','state'}
                or delta['revision']!=REVISION+'-delta' or delta['binding']!=digest(binding)
                or delta['sequence']!=sequence or delta['previous']!=_root(state)):
            raise ValueError('Checkpoint delta sequence/parent differs')
        _integer(delta['sequence'])
        if not isinstance(delta['top'],dict) or 'biomes' in delta['top']:raise ValueError('Checkpoint top schema')
        if not isinstance(delta['biomes'],dict) or set(delta['biomes'])!=set(DIMS):raise ValueError('Checkpoint dimensions')
        top=delta['top'];biomes=obs['biomes']
        hashes=dict(state['biomes'])
        for d in DIMS:
            op=delta['biomes'][d]
            if not isinstance(op,dict) or set(op)!={'kind','start','values'} or not isinstance(op['values'],list):
                raise ValueError('Checkpoint append schema')
            if type(op['start']) is not int or op['start']!=len(biomes[d]):raise ValueError('Checkpoint append frontier')
            if op['kind']=='reset':
                biomes[d]=op['values'];hashes[d]=digest(['base',op['values']])
            elif op['kind']=='append':
                biomes[d].extend(op['values'])
                if op['values']:hashes[d]=digest(['append',hashes[d],op['start'],op['values']])
            else:raise ValueError('Checkpoint operation kind')
            if len(biomes[d])>200000:raise ValueError('Checkpoint biome cap')
        obs=dict(top,biomes=biomes);state=dict(top=digest(top),biomes=hashes)
        if state!=delta['state']:raise ValueError('Checkpoint delta state hash')
    if state!=m['state'] or digest(obs['identity'])!=m['identity_sha256']:raise ValueError('Checkpoint final state differs')
    if len(canonical_json(obs))>MAX_OBJECT:raise ValueError('Materialized checkpoint cap')
    if validate:validate_observation_v2(obs)
    return obs,m


def materialize(pointer,loader,binding,*,validate=True):
    return _replay(pointer,loader,binding,validate)[0]


def read(path,binding,*,validate=True):
    objects=_parts(path);lock=verify_no_symlinks(objects.parent/'writer.lock')
    with lock.open('a+b') as handle:
        fcntl.flock(handle,fcntl.LOCK_SH)
        try:return materialize(_pointer(path),lambda sha:_bytes(objects/(_hex(sha)+'.json')),binding,validate=validate)
        finally:fcntl.flock(handle,fcntl.LOCK_UN)


class Writer:
    """One fenced job generation owns this writer. Mutation hints are explicit."""
    def __init__(self,path,binding,*,compact_every=16):
        if type(compact_every) is not int or not 1<=compact_every<=MAX_DELTAS:raise ValueError('Checkpoint compaction bound')
        self.path=verify_no_symlinks(path);self.objects=_parts(self.path)
        _durable_directories(self.objects)
        self.previous=self.path.with_suffix('.previous');self.lock=self.objects.parent/'writer.lock'
        self.binding=copy.deepcopy(binding);self.compact_every=compact_every;self.poisoned=False
        self.pointer=None;self.meta=None;self.lengths=None
        verify_no_symlinks(self.lock)
        with self.lock.open('a+b') as handle:
            fcntl.flock(handle,fcntl.LOCK_SH)
            try:
                if self.path.exists():
                    self.pointer=_pointer(self.path)
                    obs,self.meta=_replay(self.pointer,self._load,self.binding,True)
                    self.lengths={d:len(obs['biomes'][d]) for d in DIMS}
            finally:fcntl.flock(handle,fcntl.LOCK_UN)

    def _load(self,sha):return _bytes(self.objects/(_hex(sha)+'.json'))

    def _put(self,value):
        raw=canonical_json(value)
        if len(raw)>MAX_OBJECT:raise ValueError('Checkpoint object cap')
        sha=_sha(raw);p=self.objects/(sha+'.json')
        if p.exists():
            if _bytes(p)!=raw:raise ValueError('Immutable checkpoint object differs')
        else:atomic_bytes(p,raw)
        return sha

    def _refs(self,pointer):
        m=_manifest(pointer,self._load,self.binding)
        refs={pointer['manifest'],m['base'],*m['deltas']}
        for sha in refs:
            if _sha(self._load(sha))!=sha:raise ValueError('Checkpoint GC refuses corrupt reference')
        return refs

    def _gc(self):
        keep=self._refs(self.pointer)
        if self.previous.exists():keep|=self._refs(_pointer(self.previous))
        for p in self.objects.glob('*.json'):
            verify_no_symlinks(p)
            if p.stem not in keep:p.unlink()

    def commit(self,obs,*,reset_dimensions=()):
        if self.poisoned:raise RuntimeError('Reopen checkpoint writer after failed commit')
        if not isinstance(reset_dimensions,(list,tuple)) or any(d not in DIMS for d in reset_dimensions):raise ValueError('Checkpoint reset dimensions')
        verify_no_symlinks(self.lock)
        with self.lock.open('a+b') as handle:
            fcntl.flock(handle,fcntl.LOCK_EX)
            try:
                current=_pointer(self.path) if self.path.exists() else None
                if current!=self.pointer:raise ValueError('Stale checkpoint writer')
                self.poisoned=True
                if self.meta is not None and digest(obs['identity'])!=self.meta['identity_sha256']:raise ValueError('Checkpoint identity changed')
                seq=1 if self.meta is None else self.meta['sequence']+1;_integer(seq)
                compact=self.meta is None or len(self.meta['deltas'])>=self.compact_every
                if compact:
                    state=_state(obs)
                    base=self._put(dict(revision=REVISION+'-base',binding=digest(self.binding),sequence=seq,observation=obs,state=state))
                    deltas=[];base_seq=seq
                else:
                    hashes=dict(self.meta['state']['biomes']);ops={}
                    for d in DIMS:
                        old=self.lengths[d];points=obs['biomes'][d]
                        if d in reset_dimensions:
                            values=points;kind='reset';hashes[d]=digest(['base',values])
                        else:
                            if len(points)<old:raise ValueError('Unannounced checkpoint list reset')
                            values=points[old:];kind='append'
                            if values:hashes[d]=digest(['append',hashes[d],old,values])
                        ops[d]=dict(kind=kind,start=old,values=values)
                    top=_top(obs);state=dict(top=digest(top),biomes=hashes)
                    delta=self._put(dict(revision=REVISION+'-delta',binding=digest(self.binding),sequence=seq,previous=_root(self.meta['state']),top=top,biomes=ops,state=state))
                    base=self.meta['base'];base_seq=self.meta['base_sequence'];deltas=self.meta['deltas']+[delta]
                meta=dict(revision=REVISION,binding=digest(self.binding),sequence=seq,base=base,base_sequence=base_seq,deltas=deltas,parent=None if current is None else current['manifest'],state=state,identity_sha256=digest(obs['identity']))
                pointer=dict(revision=REVISION,manifest=self._put(meta))
                if current is not None:atomic_bytes(self.previous,canonical_json(current))
                atomic_bytes(self.path,canonical_json(pointer))
                self.pointer=pointer;self.meta=meta;self.lengths={d:len(obs['biomes'][d]) for d in DIMS}
                if compact:self._gc()
                self.poisoned=False
                return copy.deepcopy(pointer)
            finally:fcntl.flock(handle,fcntl.LOCK_UN)


def _clone(source,target,binding):
    """Copy the complete committed current/previous referenced set, root last."""
    source=verify_no_symlinks(source);target=verify_no_symlinks(target)
    if target.exists():raise ValueError('Checkpoint clone target already exists')
    obj=_parts(source);dest=_parts(target);_durable_directories(dest)
    pointer=_pointer(source);manifest=_manifest(pointer,lambda sha:_bytes(obj/(sha+'.json')),binding)
    refs={pointer['manifest'],manifest['base'],*manifest['deltas']}
    previous=source.with_suffix('.previous');old=None
    if previous.exists():
        old=_pointer(previous);m=_manifest(old,lambda sha:_bytes(obj/(sha+'.json')),binding)
        refs|={old['manifest'],m['base'],*m['deltas']}
    for sha in refs:
        raw=_bytes(obj/(sha+'.json'))
        if _sha(raw)!=sha:raise ValueError('Checkpoint clone checksum')
        atomic_bytes(dest/(sha+'.json'),raw)
    if old is not None:atomic_bytes(target.with_suffix('.previous'),canonical_json(old))
    atomic_bytes(target,canonical_json(pointer))
    read(target,binding)


def clone(source,target,binding):
    objects=_parts(source);lock=verify_no_symlinks(objects.parent/'writer.lock')
    with lock.open('a+b') as handle:
        fcntl.flock(handle,fcntl.LOCK_SH)
        try:return _clone(source,target,binding)
        finally:fcntl.flock(handle,fcntl.LOCK_UN)
