import copy
from functools import partial
import pytest
import numpy as np
from seed_search.backend import Backend,configure_native_threads,native_runtime
from seed_search.catalog import native_execution as execution
from seed_search.catalog.refinement_worker_fast import BulkNativeProvider,execute_one
from seed_search.catalog.refinement_worker import execute_one as scalar,NativeProvider
from seed_search.catalog.refinement_queue import RefinementQueue
from seed_search.catalog.models import identity
from seed_search.realm.native_identity import native_source_fingerprint
from seed_search.backend import model_metadata
from seed_search import _native
from pathlib import Path
import hashlib


def ctx(seed='-1',dimension='overworld'):
    return dict(identity=identity(seed,model_id=model_metadata()['model'],native_sha256=hashlib.sha256(Path(_native.__file__).read_bytes()).hexdigest(),source_sha256=native_source_fingerprint()),dimension=dimension,provider='procedural_model_v1',observed_build=None,evidence_sha256='c'*64)


@pytest.mark.parametrize('bad',[0,True,3,9,None])
def test_bad_profiles(bad):
    with pytest.raises(ValueError):execution.pin(bad)


def test_pin_source_runtime_and_strict_types():
    value=execution.pin(2);assert execution.validate_pin(value)==value
    for field,new in [('threads',True),('quantum',257),('native_sha256','0'*64),('runtime',{})]:
        bad=copy.deepcopy(value);bad[field]=new
        with pytest.raises(ValueError):execution.validate_pin(bad)
    bad=copy.deepcopy(value);bad['extra']=1
    with pytest.raises(ValueError):execution.validate_pin(bad)


def test_per_handle_defaults_do_not_leak():
    configure_native_threads(1)
    with Backend(-1,threads=4) as four,Backend(-1) as default,Backend(-1,threads=2) as two:
        assert (four.native_threads,default.native_threads,two.native_threads)==(4,1,2)
        points=np.array([[x,63,z] for z in range(-16,16) for x in range(-16,16)],np.int32)
        assert np.array_equal(four.biome_points(points),default.biome_points(points))
        assert np.array_equal(two.biome_points(points),default.biome_points(points))
    for bad in (True,0,37,1.5):
        with pytest.raises(ValueError):Backend(0,threads=bad)


@pytest.mark.parametrize('dimension,y',[('overworld',-64),('overworld',63),('overworld',319),('nether',0),('nether',127)])
def test_full_tile_scalar_bulk_exact(tmp_path,dimension,y):
    context=ctx(dimension=dimension);bounds=[-33,-17,31,47]
    q=RefinementQueue(tmp_path/'scalar');key=q.submit(context,bounds,y)
    scalar(q,NativeProvider);expected=q.result(key)['tile']
    for threads in (1,2,4,8):
        for quantum in (256,1024):
            q=RefinementQueue(tmp_path/f'{threads}-{quantum}');key=q.submit(context,bounds,y)
            result=execute_one(q,partial(BulkNativeProvider,threads=threads),quantum=quantum)
            assert result['status']=='complete' and q.result(key)['tile']==expected


def test_bulk_errors_keep_fenced_lease_and_recover(tmp_path):
    clock=[100];q=RefinementQueue(tmp_path,clock=lambda:clock[0]);key=q.submit(ctx(),[0,0,16,16],63)
    class Bad:
        def __init__(self,c):pass
        def __enter__(self):return self
        def __exit__(self,*a):pass
        def sample_points(self,points):return [1]*(len(points)-1)
    with pytest.raises(ValueError,match='Truncated'):execute_one(q,Bad,seconds=1)
    assert q.result(key)['status']=='active' and q.claim() is None
    clock[0]=132
    execute_one(q,partial(BulkNativeProvider,threads=2),seconds=1)
    assert q.result(key)['status']=='complete'


def test_deadline_keeps_no_guessed_completion(tmp_path,monkeypatch):
    from seed_search.catalog import refinement_worker_fast as worker
    q=RefinementQueue(tmp_path);key=q.submit(ctx(),[0,0,16,16],63)
    ticks=iter([0,2]);monkeypatch.setattr(worker,'time',type('Clock',(),{'monotonic':staticmethod(lambda:next(ticks))}))
    class Provider:
        def __init__(self,c):pass
        def __enter__(self):return self
        def __exit__(self,*a):pass
        def sample_points(self,p):pytest.fail('Deadline allowed native call')
    with pytest.raises(TimeoutError):execute_one(q,Provider,seconds=1)
    assert q.result(key)['status']=='active'


def test_new_profile_configuration_and_old_root_immutability(tmp_path,monkeypatch):
    from seed_search.catalog import automation,spawn_estimator,harvest_native,accelerators
    from seed_search.catalog.registry import REGISTRY_V3
    monkeypatch.setattr(spawn_estimator,'SpawnEstimator',lambda **kw:object())
    monkeypatch.setattr(harvest_native,'realm_runtime_pin',lambda *a,**kw:{'test_sha256':'f'*64})
    ident=ctx('0')['identity']
    options=dict(spawn=dict(executable='/mock',binary_sha256='c'*64,source_sha256=ident['source_sha256']),accelerators=accelerators.pin(),execution=execution.pin(4))
    automation.configure(tmp_path,ident,options,catalog_registry=REGISTRY_V3)
    first=automation.configuration(tmp_path)
    automation.configure(tmp_path,ident,options,catalog_registry=REGISTRY_V3)
    assert automation.configuration(tmp_path)==first
    changed=copy.deepcopy(options);changed['execution']=execution.pin(2)
    with pytest.raises(ValueError,match='Immutable'):automation.configure(tmp_path,ident,changed,catalog_registry=REGISTRY_V3)
    assert automation.configuration(tmp_path)==first
    wrong=copy.deepcopy(options);wrong['execution']['runtime']={}
    with pytest.raises(ValueError):automation.configure(tmp_path/'bad',ident,wrong,catalog_registry=REGISTRY_V3)
    assert not (tmp_path/'bad/automation/configuration.json').exists()
    old=tmp_path/'old';legacy=dict(options);legacy.pop('execution')
    automation.configure(old,ident,legacy,catalog_registry=REGISTRY_V3)
    assert 'execution' not in automation.configuration(old)['options']
    with pytest.raises(ValueError,match='Immutable'):automation.configure(old,ident,options,catalog_registry=REGISTRY_V3)


@pytest.mark.parametrize('requested,saved',[(1,2),(None,2),(2,None)])
def test_child_rejects_profile_change_before_checkpoint_reuse(tmp_path,monkeypatch,requested,saved):
    import json
    from seed_search.catalog import harvest_native,spawn_estimator,accelerators
    from seed_search.catalog.registry import ENVELOPE
    path=tmp_path/'observation.json';path.write_text('{}')
    monkeypatch.setattr(harvest_native,'checkpoint_observation',lambda *a,**kw:dict(bounds=dict(overworld=list(ENVELOPE),nether=[-640,-640,640,640])))
    class Estimator:
        def __init__(self,**kw):pass
        def estimate(self,ident):return dict(mode='world_spawn_estimated',coordinate=[0,0],anchor_id='c'*64)
    monkeypatch.setattr(spawn_estimator,'SpawnEstimator',Estimator)
    options=dict(spawn=dict(executable='/mock',binary_sha256='a'*64,source_sha256='b'*64),accelerators=accelerators.pin())
    if requested:options['execution']=execution.pin(requested)
    settings={'execution':execution.pin(saved)} if saved else {}
    path.with_suffix('.settings.json').write_text(json.dumps(settings))
    with pytest.raises(ValueError,match='Checkpoint execution profile differs'):
        harvest_native._child_v2(dict(options=options,seconds=10),path,ctx('0')['identity'])


def test_expired_writer_cannot_complete_new_native_tile(tmp_path):
    from seed_search.catalog.refinement import make_tile
    now=[100];queue=RefinementQueue(tmp_path,clock=lambda:now[0]);context=ctx()
    queue.submit(context,[0,0,16,16],63);claim=queue.claim(lease_seconds=1)
    now[0]=102
    result=execute_one(queue,partial(BulkNativeProvider,threads=4))
    assert result['status']=='complete'
    with pytest.raises(ValueError,match='Expired/cancelled/replaced'):
        queue.complete(claim,make_tile(context,[0,0,16,16],63,[1]*256))


def test_parallel_request_without_openmp_rejected_before_native_allocation(monkeypatch):
    import seed_search.backend as module
    class NoOMP:
        def ss_openmp_enabled(self):return False
        def ss_create(self,*a):pytest.fail('Allocated unsupported parallel backend')
    monkeypatch.setattr(module,'ensure_runtime_validated',lambda *a:None)
    monkeypatch.setattr(module,'lib',NoOMP())
    with pytest.raises(ValueError,match='OpenMP'):Backend(0,threads=4)


def test_aggregate_cpu_exhaustion_keeps_checkpoint_and_recoverable_claim(tmp_path):
    import json,subprocess,sys,time
    from seed_search.catalog.harvest_native import checkpoint_observation
    context=ctx();root=tmp_path/'cpu-stop'
    source=Path(__import__('seed_search.backend',fromlist=['x']).__file__).parents[1]
    code='''
import sys,json,resource
from pathlib import Path
sys.path.insert(0,sys.argv[1])
from functools import partial
from seed_search.catalog.refinement_queue import RefinementQueue
from seed_search.catalog.refinement_worker_fast import BulkNativeProvider,execute_one
from seed_search.catalog.harvest_native import save_checkpoint
from seed_search.catalog.models import empty_observation_v2
context=json.loads(sys.argv[3]);root=Path(sys.argv[2]);root.mkdir()
save_checkpoint(root/'observation.json',empty_observation_v2(context['identity']))
queue=RefinementQueue(root/'queue');queue.submit(context,[0,0,64,64],63)
class CPUProvider(BulkNativeProvider):
 def sample_points(self,points):
  while True:super().sample_points(points)
resource.setrlimit(resource.RLIMIT_CPU,(1,1))
execute_one(queue,partial(CPUProvider,threads=4),seconds=60)
'''
    result=subprocess.run([sys.executable,'-c',code,str(source),str(root),json.dumps(context)],capture_output=True,text=True,timeout=8)
    assert result.returncode in (-9,-24),result.stderr
    assert checkpoint_observation(root/'observation.json',protocol=2)['identity']==context['identity']
    queue=RefinementQueue(root/'queue');key=next(queue.root.glob('*.json')).stem
    assert queue.result(key)['status']=='active'
    recovered=RefinementQueue(root/'queue',clock=lambda:time.time()+1000)
    execute_one(recovered,partial(BulkNativeProvider,threads=4))
    assert recovered.result(key)['status']=='complete'


def test_native_tile_deadline_checkpoints_partial_world(tmp_path,monkeypatch):
    from seed_search.catalog import harvest_native,product_evaluation,refinement_worker_fast
    from seed_search.catalog.models import empty_observation_v2
    from seed_search.catalog.refinement_queue import RefinementQueue
    import time
    obs=empty_observation_v2(ctx()['identity'])
    obs['anchors']=[dict(mode='world_spawn_estimated',coordinate=[0,0],source_id='c'*64)]
    obs['metrics']['refinement']=dict(tiles=[],coarse_done=True,reason=None)
    family=next(iter(product_evaluation.FAMILIES['features']))
    monkeypatch.setattr(product_evaluation,'DEFINITIONS',dict(presets=[dict(id='deadline-test',biomes=[family],dimension='overworld',radius=64)],records=[]))
    def stop(queue,*a,**kw):
        assert queue.claim() is not None
        raise TimeoutError('Injected native quantum deadline')
    monkeypatch.setattr(refinement_worker_fast,'execute_one',stop)
    saved=[];path=tmp_path/'staging/job/observation.json';path.parent.mkdir(parents=True)
    harvest_native._refine_v2(obs,None,path,time.monotonic()+10,lambda value:saved.append(copy.deepcopy(value)),execution=execution.pin(4))
    assert saved[-1]['metrics']['refinement']['reason']=='world_time_budget_exhausted'
    queue=RefinementQueue(path.parent.parent/'refinement')
    assert queue.result(next(queue.root.glob('*.json')).stem)['status']=='active'


def test_profile_requires_parent_environment_without_mutating_it(monkeypatch):
    import os
    profile=execution.pin(4)
    monkeypatch.delenv('KMP_BLOCKTIME',raising=False)
    with pytest.raises(ValueError,match='pinned OpenMP environment'):execution.require_environment(profile)
    assert 'KMP_BLOCKTIME' not in os.environ
    monkeypatch.setenv('KMP_BLOCKTIME','0');monkeypatch.setenv('OMP_MAX_ACTIVE_LEVELS','1')
    execution.require_environment(profile)


def test_bulk_provider_closes_inherited_native_handle():
    provider=BulkNativeProvider(ctx(),threads=4)
    with provider:handle=provider.backend;assert handle._ctx is not None
    assert handle._ctx is None


@pytest.mark.parametrize('dimension',[0,-1])
def test_empty_duplicate_unsorted_point_batches_keep_exact_order(dimension):
    rng=np.random.default_rng(20261024)
    points=rng.integers(-1024,1024,size=(4096,3),dtype=np.int32)
    points[:,1]=rng.integers(-64 if dimension==0 else 0,320 if dimension==0 else 128,size=4096)
    points[::7]=points[1];points[::13]=[-1,63,-1]
    with Backend(-(1<<63),threads=1) as serial:
        expected=serial.biome_points(points,dimension=dimension)
    for threads in (1,2,4,8):
        with Backend(-(1<<63),threads=threads) as backend:
            for size in (0,1,255,256,1024,4096):
                assert np.array_equal(backend.biome_points(points[:size],dimension=dimension),expected[:size])
