"""Behavioral checks for immutable progress and job-scoped native ownership."""
import copy,hashlib,json,threading
from pathlib import Path
from types import SimpleNamespace
import pytest
from seed_search.catalog import extract as extraction,harvest_native,refinement_worker_fast as worker
from seed_search.catalog.models import identity,empty_observation_v2
from seed_search.catalog.refinement_queue import RefinementQueue
from seed_search.catalog.refinement import decode_tile
from seed_search.catalog.registry import canonical_json


def ident():return identity('123',model_id='MC_26_50',native_sha256='a'*64,source_sha256='b'*64)

class Stub:
    def __init__(self):self.calls=0
    def structures(self,*a,**kw):self.calls+=1;return [[0,0]]
    def biome_points(self,points,dimension):self.calls+=1;return [1 if dimension==0 else 8]*len(points)

def survey(backend,**kw):
    return extraction.extract_observation_v2(ident(),backend,name_for_id=lambda i:'plains' if i==1 else 'nether_wastes',bounds={'overworld':[-64,-64,65,65],'nether':[-64,-64,65,65]},**kw)

@pytest.fixture
def frozen_clock(monkeypatch):monkeypatch.setattr(extraction,'time',SimpleNamespace(monotonic=lambda:100))


def test_immutable_sink_matches_every_public_snapshot_and_result(frozen_clock):
    snapshots=[];before=survey(Stub(),on_progress=snapshots.append)
    payloads=[];after=survey(Stub(),_checkpoint_bytes=payloads.append)
    assert before==after
    assert payloads==[canonical_json(s) for s in snapshots]
    assert all(type(p) is bytes for p in payloads)
    saved=payloads[0];after['structures'].clear()
    assert payloads[0]==saved and json.loads(payloads[0])==snapshots[0]
    assert not snapshots[0]['biomes']['overworld'] and snapshots[-1]['biomes']['overworld']


def test_public_callback_mutation_cannot_change_extraction(frozen_clock):
    def mutate(s):s['identity']['seed']='0';s['structures'].clear()
    assert survey(Stub(),on_progress=mutate)==survey(Stub())


def test_sink_and_callback_rejected_before_work():
    backend=Stub()
    with pytest.raises(ValueError,match='Choose progress'):survey(backend,on_progress=lambda _:None,_checkpoint_bytes=lambda _:None)
    assert backend.calls==0


def test_sink_write_failure_is_not_acknowledged():
    backend=Stub();seen=[]
    def fail(raw):seen.append(raw);raise OSError('durable write failed')
    with pytest.raises(OSError,match='durable write'):survey(backend,_checkpoint_bytes=fail)
    assert backend.calls==1 and len(seen)==1


def test_sink_resume_has_same_remaining_work_as_public_path(frozen_clock):
    snapshots=[];survey(Stub(),_checkpoint_bytes=snapshots.append)
    prior=json.loads(snapshots[5]);untouched=copy.deepcopy(prior)
    left=Stub();right=Stub();raw=[];copied=[]
    a=survey(left,previous=prior,_checkpoint_bytes=raw.append)
    b=survey(right,previous=prior,on_progress=copied.append)
    assert a==b and prior==untouched and left.calls==right.calls
    assert raw==[canonical_json(s) for s in copied]


def test_checkpoint_bytes_envelope_and_reader_compatibility(tmp_path):
    obs=empty_observation_v2(ident());a=tmp_path/'old.json';b=tmp_path/'new.json'
    harvest_native.save_checkpoint(a,obs);harvest_native._save_checkpoint_bytes(b,canonical_json(obs))
    assert a.read_bytes()==b.read_bytes()
    assert harvest_native.checkpoint_observation(b,protocol=2)==obs
    for bad in (b'',b'{',b'{"observation":{},"sha256":"wrong"}'):
        b.write_bytes(bad)
        with pytest.raises((ValueError,KeyError)):harvest_native.checkpoint_observation(b,protocol=2)
    with pytest.raises(TypeError):harvest_native._save_checkpoint_bytes(b,bytearray(b'{}'))


def test_atomic_replace_failure_keeps_previous_checkpoint(tmp_path,monkeypatch):
    from seed_search.catalog import ingestion
    p=tmp_path/'checkpoint.json';obs=empty_observation_v2(ident());harvest_native.save_checkpoint(p,obs);old=p.read_bytes()
    def fail(*a):raise OSError('replace interrupted')
    monkeypatch.setattr(ingestion.os,'replace',fail)
    with pytest.raises(OSError,match='interrupted'):harvest_native._save_checkpoint_bytes(p,canonical_json(obs))
    assert p.read_bytes()==old and not list(tmp_path.glob('.*.tmp.*'))
    assert harvest_native.checkpoint_observation(p,protocol=2)==obs


def test_directory_fsync_failure_is_reported_and_checkpoint_remains_readable(tmp_path,monkeypatch):
    from seed_search.catalog import ingestion
    p=tmp_path/'checkpoint.json';obs=empty_observation_v2(ident());calls=[];original=ingestion.os.fsync
    def fail_second(fd):
        calls.append(fd)
        if len(calls)==2:raise OSError('directory fsync interrupted')
        return original(fd)
    monkeypatch.setattr(ingestion.os,'fsync',fail_second)
    with pytest.raises(OSError,match='directory fsync'):harvest_native._save_checkpoint_bytes(p,canonical_json(obs))
    assert len(calls)==2 and harvest_native.checkpoint_observation(p,protocol=2)==obs


def context(dimension='overworld',seed='-1'):
    from seed_search import _native
    from seed_search.backend import model_metadata
    from seed_search.realm.native_identity import native_source_fingerprint
    return dict(identity=identity(seed,model_id=model_metadata()['model'],native_sha256=hashlib.sha256(Path(_native.__file__).read_bytes()).hexdigest(),source_sha256=native_source_fingerprint()),dimension=dimension,provider='procedural_model_v1',observed_build=None,evidence_sha256='c'*64)


@pytest.mark.parametrize('stop',['normal','error','timeout'])
def test_session_closes_all_handles_on_all_exit_kinds(monkeypatch,stop):
    opened=[];closed=[]
    original_enter=worker.BulkNativeProvider.__enter__;original_exit=worker.BulkNativeProvider.__exit__
    def enter(self):opened.append(self);return original_enter(self)
    def exit(self,*a):closed.append(self);return original_exit(self,*a)
    monkeypatch.setattr(worker.BulkNativeProvider,'__enter__',enter);monkeypatch.setattr(worker.BulkNativeProvider,'__exit__',exit)
    ctx=context();session=worker.BulkNativeSession(ctx['identity'],threads=4)
    try:
        with session:
            for dim in ('overworld','nether','overworld'):
                with session(dict(ctx,dimension=dim)) as provider:provider.sample_points([[0,63,0]])
            if stop=='error':raise ValueError('test error')
            if stop=='timeout':raise TimeoutError('test timeout')
    except (ValueError,TimeoutError):
        if stop=='normal':raise
    assert len(opened)==2 and list(reversed(opened))==closed
    assert all(provider.backend._ctx is None for provider in opened)
    with pytest.raises(RuntimeError):session(ctx)
    with pytest.raises(RuntimeError):session.__enter__()


def test_session_rejects_context_changes_and_other_thread():
    ctx=context()
    with worker.BulkNativeSession(ctx['identity'],threads=4) as session:
        with session(ctx):pass
        for wrong in (dict(ctx,evidence_sha256='d'*64),dict(ctx,identity=dict(ctx['identity'],seed='0')),dict(ctx,provider='bds_script_api_v1',observed_build='1.26.52.3')):
            with pytest.raises(ValueError,match='context differs'):session(wrong)
        result=[]
        def other():
            try:session(ctx)
            except RuntimeError:result.append('rejected')
        t=threading.Thread(target=other);t.start();t.join();assert result==['rejected']
        ctx['evidence_sha256']='e'*64
        with pytest.raises(ValueError,match='context differs'):session(ctx)


def test_new_session_revalidates_runtime_and_failed_second_provider_closes_first(monkeypatch):
    from seed_search.realm import native_identity
    ctx=context();exits=[];original=worker.BulkNativeProvider.__exit__
    def close(self,*a):exits.append(self.context['dimension']);return original(self,*a)
    monkeypatch.setattr(worker.BulkNativeProvider,'__exit__',close)
    with pytest.raises(ValueError,match='runtime differs|native sources changed'):
        with worker.BulkNativeSession(ctx['identity'],threads=4) as session:
            with session(ctx):pass
            monkeypatch.setattr(native_identity,'native_source_fingerprint',lambda:'0'*64)
            session(dict(ctx,dimension='nether'))
    assert exits==['overworld']
    with pytest.raises(ValueError,match='runtime differs|native sources changed'):
        with worker.BulkNativeSession(ctx['identity'],threads=4) as session:session(ctx)


@pytest.mark.parametrize('dimension,y',[('overworld',-48),('overworld',63),('overworld',160),('nether',64)])
def test_session_tiles_match_standalone_and_expired_claim_recovers(tmp_path,dimension,y):
    from functools import partial
    ctx=context(dimension);bounds=[-33,-17,31,47]
    standalone=RefinementQueue(tmp_path/'standalone');key=standalone.submit(ctx,bounds,y)
    worker.execute_one(standalone,partial(worker.BulkNativeProvider,threads=4))
    now=[100];q=RefinementQueue(tmp_path/'session',clock=lambda:now[0]);q.submit(ctx,bounds,y)
    with worker.BulkNativeSession(ctx['identity'],threads=4) as session:
        # Fail after a real claim; original generation remains fenced.
        def bad(c):raise TimeoutError('sampling interrupted')
        with pytest.raises(TimeoutError):worker.execute_one(q,bad,seconds=1)
        assert q.result(key)['status']=='active' and q.claim() is None
        now[0]=132;worker.execute_one(q,session,seconds=1)
    assert q.result(key)['tile']==standalone.result(key)['tile']
    assert len(decode_tile(q.result(key)['tile']))==4096


@pytest.mark.parametrize('failure',['sample_timeout','queue_write'])
def test_harvest_early_exit_closes_real_session_and_leaves_fenced_claim(tmp_path,monkeypatch,failure):
    import time
    from seed_search.catalog import product_evaluation,native_execution
    ctx=context();obs=empty_observation_v2(ctx['identity'])
    obs['anchors']=[dict(mode='world_spawn_estimated',coordinate=[0,0],source_id='c'*64)]
    obs['metrics']['refinement']=dict(tiles=[],coarse_done=True,reason=None)
    family=next(iter(product_evaluation.FAMILIES['features']))
    monkeypatch.setattr(product_evaluation,'DEFINITIONS',dict(presets=[dict(id='session-exit',biomes=[family],dimension='overworld',radius=64)],records=[]))
    opened=[];original=worker.BulkNativeProvider.__enter__
    def enter(self):
        value=original(self);opened.append(value);return value
    monkeypatch.setattr(worker.BulkNativeProvider,'__enter__',enter)
    if failure=='sample_timeout':
        def fail(*a):raise TimeoutError('interrupted native quantum')
        monkeypatch.setattr(worker.BulkNativeProvider,'sample_points',fail)
    else:
        def fail(*a):raise OSError('queue completion write failed')
        monkeypatch.setattr(RefinementQueue,'complete',fail)
    path=tmp_path/'staging/job/observation.json';path.parent.mkdir(parents=True);saved=[]
    def run():harvest_native._refine_v2(obs,None,path,time.monotonic()+10,lambda value:saved.append(copy.deepcopy(value)),execution=native_execution.pin(4))
    if failure=='queue_write':
        with pytest.raises(OSError,match='queue completion'):run()
    else:
        run();assert saved[-1]['metrics']['refinement']['reason']=='world_time_budget_exhausted'
    assert len(opened)==1 and opened[0].backend._ctx is None
    q=RefinementQueue(path.parent.parent/'refinement');rows=list(q.root.glob('*.json'));assert len(rows)==1
    assert q.result(rows[0].stem)['status']=='active' and q.claim() is None
