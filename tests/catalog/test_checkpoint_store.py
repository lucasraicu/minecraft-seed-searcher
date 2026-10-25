import copy,json
from pathlib import Path
import pytest
from seed_search.catalog import checkpoint_store as store
from seed_search.catalog.models import empty_observation_v2,identity
from seed_search.catalog.registry import canonical_json


def obs():return empty_observation_v2(identity('1',model_id='MC_26_50',native_sha256='a'*64,source_sha256='b'*64))
BIND={'execution':'test-v1'}


def test_every_append_reset_state_and_resume(tmp_path):
 p=tmp_path/'observation.json';w=store.Writer(p,BIND,compact_every=3);value=obs();snapshots=[]
 for i in range(12):
  value['biomes']['overworld'].append([i*64,63,0,1]);value['metrics']={'iteration':i}
  value['biome_names']['1']='plains'
  reset=()
  if i==5:value['biomes']['nether']=[[0,64,0,8]];value['biome_names']['8']='nether_wastes';reset=('nether',)
  w.commit(value,reset_dimensions=reset);snapshots.append(copy.deepcopy(value))
  assert store.read(p,BIND)==snapshots[-1]
  if i==7:w=store.Writer(p,BIND,compact_every=3)
 value['biomes']['overworld'].clear();assert store.read(p,BIND)==snapshots[-1]
 assert p.with_suffix('.previous').exists()
 assert len(list(w.objects.glob('*.json')))<16


def test_reset_shrink_explicit_and_no_alias(tmp_path):
 p=tmp_path/'o.json';w=store.Writer(p,BIND);v=obs();v['biomes']['overworld']=[[0,63,0,1]];v['biome_names']['1']='plains';w.commit(v)
 v['biomes']['overworld']=[]
 with pytest.raises(ValueError,match='Unannounced'):w.commit(v)
 with pytest.raises(RuntimeError,match='Reopen'):w.commit(v,reset_dimensions=('overworld',))
 w=store.Writer(p,BIND);w.commit(v,reset_dimensions=('overworld',));assert store.read(p,BIND)==v


def test_wrong_binding_identity_and_stale_writer(tmp_path):
 p=tmp_path/'o.json';a=store.Writer(p,BIND);b=store.Writer(p,BIND);v=obs();a.commit(v)
 with pytest.raises(ValueError,match='Stale'):b.commit(v)
 with pytest.raises(ValueError,match='binding'):store.read(p,{'execution':'other'})
 v['identity']['seed']='2'
 with pytest.raises(ValueError,match='identity'):a.commit(v)


@pytest.mark.parametrize('failure',[1,2,3,4])
def test_interrupted_commit_preserves_old_ack(tmp_path,monkeypatch,failure):
 p=tmp_path/'o.json';v=obs();w=store.Writer(p,BIND);w.commit(v);old=copy.deepcopy(v)
 original=store.atomic_bytes;calls=[]
 def write(path,raw):
  calls.append(str(path))
  if len(calls)==failure:raise OSError('injected durable boundary')
  return original(path,raw)
 monkeypatch.setattr(store,'atomic_bytes',write);v['metrics']['progress']=1
 with pytest.raises(OSError):w.commit(v)
 with pytest.raises(RuntimeError):w.commit(v)
 recovered=store.read(p,BIND)
 assert recovered==old or recovered==v
 if failure<=4:assert recovered==old


def test_failure_after_promotion_reopen_not_guessed_ack(tmp_path,monkeypatch):
 p=tmp_path/'o.json';v=obs();w=store.Writer(p,BIND,compact_every=1);w.commit(v);w.commit(v);v['metrics']['progress']=1
 original=w._gc
 def fail():raise OSError('GC after promotion')
 monkeypatch.setattr(w,'_gc',fail)
 with pytest.raises(OSError):w.commit(v)
 assert store.read(p,BIND)==v
 with pytest.raises(RuntimeError):w.commit(v)
 w=store.Writer(p,BIND,compact_every=1);w.commit(v);assert store.read(p,BIND)==v


def test_corrupt_truncated_or_missing_committed_object_rejected(tmp_path):
 p=tmp_path/'o.json';w=store.Writer(p,BIND);v=obs();w.commit(v);v['metrics']['i']=2;w.commit(v)
 manifest=json.loads((w.objects/(w.pointer['manifest']+'.json')).read_bytes());chunk=w.objects/(manifest['deltas'][0]+'.json');raw=chunk.read_bytes()
 for bad in (b'{',raw[:-1],raw+b' '):
  chunk.write_bytes(bad)
  with pytest.raises((ValueError,KeyError)):store.read(p,BIND)
 chunk.write_bytes(raw);chunk.unlink()
 with pytest.raises((ValueError,OSError)):store.read(p,BIND)


def test_size_and_chain_schema(tmp_path):
 p=tmp_path/'o.json';w=store.Writer(p,BIND);w.commit(obs());m=json.loads(w._load(w.pointer['manifest']))
 for changes in ({'sequence':True},{'deltas':['a'*64,'a'*64]},{'base_sequence':0},{'revision':'other'}):
  bad=dict(m,**changes);raw=canonical_json(bad);sha=store._sha(raw);archive={sha:raw}
  with pytest.raises((ValueError,KeyError)):store.materialize(dict(revision=store.REVISION,manifest=sha),archive.__getitem__,BIND)
 p.write_bytes(b'x'*4097)
 with pytest.raises(ValueError,match='size'):store.read(p,BIND)


def test_complete_clone_and_orphans_ignored(tmp_path):
 p=tmp_path/'old/o.json';v=obs();w=store.Writer(p,BIND);w.commit(v);v['metrics']['i']=1;w.commit(v)
 (w.objects/('f'*64+'.json')).write_text('garbage')
 target=tmp_path/'new/o.json';store.clone(p,target,BIND)
 assert store.read(target,BIND)==v
 new=store.Writer(target,BIND);v['metrics']['i']=2;new.commit(v);assert store.read(target,BIND)==v
 assert store.read(p,BIND)['metrics']['i']==1


def test_symlink_never_followed(tmp_path):
 real=tmp_path/'real';real.mkdir();link=tmp_path/'link';link.symlink_to(real,target_is_directory=True)
 with pytest.raises(ValueError,match='Symlink'):store.Writer(link/'o.json',BIND)


@pytest.mark.parametrize('barrier',range(1,9))
@pytest.mark.parametrize('after',[False,True])
def test_process_kill_at_each_file_directory_fsync_preserves_ack(tmp_path,barrier,after):
 import subprocess,sys,signal
 p=tmp_path/'o.json';v=obs();store.Writer(p,BIND).commit(v)
 code='''import os,signal,sys
from pathlib import Path
from seed_search.catalog import checkpoint_store as s
from seed_search.catalog import ingestion
p=Path(sys.argv[1]);binding={'execution':'test-v1'}
w=s.Writer(p,binding);v=s.read(p,binding);v['metrics']['progress']=1
original=ingestion.os.fsync;count=[0];target=int(sys.argv[2]);after=sys.argv[3]=='True'
def fsync(fd):
 count[0]+=1
 if count[0]==target and not after:os.kill(os.getpid(),signal.SIGKILL)
 original(fd)
 if count[0]==target and after:os.kill(os.getpid(),signal.SIGKILL)
ingestion.os.fsync=fsync
w.commit(v)
'''
 result=subprocess.run([sys.executable,'-c',code,str(p),str(barrier),str(after)],timeout=10,capture_output=True)
 assert result.returncode==-signal.SIGKILL,result.stderr
 recovered=store.read(p,BIND)
 if barrier<8:assert recovered==v
 else:
  new=copy.deepcopy(v);new['metrics']['progress']=1;assert recovered==new
 # Recovery can reopen and safely advance without adopting an orphan/torn tail.
 store.Writer(p,BIND).commit(recovered);assert store.read(p,BIND)==recovered


def test_explicit_profile_strict_reader_no_silent_format_fallback(tmp_path):
 from seed_search.catalog import native_execution,harvest_native
 profile=native_execution.pin(4,checkpoint=store.REVISION);assert native_execution.validate_pin(profile)==profile
 assert 'checkpoint' not in native_execution.pin(4)
 for bad in ('other',True,0):
  with pytest.raises(ValueError):native_execution.pin(4,checkpoint=bad)
 p=tmp_path/'new.json';value=obs();store.Writer(p,harvest_native._checkpoint_binding(profile)).commit(value)
 assert harvest_native.checkpoint_observation(p,protocol=2,execution=profile)==value
 with pytest.raises(ValueError):harvest_native.checkpoint_observation(p,protocol=2)
 with pytest.raises(ValueError):harvest_native.checkpoint_observation(p,protocol=1,execution=profile)
 legacy=tmp_path/'legacy.json';harvest_native.save_checkpoint(legacy,value)
 assert harvest_native.checkpoint_observation(legacy,protocol=2)==value
 with pytest.raises((ValueError,OSError)):harvest_native.checkpoint_observation(legacy,protocol=2,execution=profile)
 bad=copy.deepcopy(profile);bad['checkpoint']=None
 with pytest.raises(ValueError):native_execution.validate_pin(bad)
