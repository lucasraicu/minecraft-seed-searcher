"""Real SQLite/CAS fencing, ordered outcomes and supervisor death recovery."""
import copy,json,os,signal,subprocess,sys,threading,time
from pathlib import Path
import pytest
from seed_search.catalog import automation,bounded_worlds as waves,harvest_native,spawn_estimator
from seed_search.catalog.harvest import HarvestQueue,make_descriptor
from seed_search.catalog.models import identity,empty_observation_v2
from seed_search.catalog.store import AutomationStore


@pytest.fixture
def prepare(tmp_path,monkeypatch):
    monkeypatch.setattr(spawn_estimator,'SpawnEstimator',lambda **kw:None)
    monkeypatch.setattr(harvest_native,'realm_runtime_pin',lambda *a,**kw:{'test_sha256':'f'*64})
    monkeypatch.setattr(automation,'ensure_supervisor',lambda root:{'started':False,'test':True})
    def create(name='case',count=4,attempts=2):
        root=tmp_path/name
        ident=identity('0',model_id='MC_26_50',native_sha256='a'*64,source_sha256='b'*64)
        automation.configure(root,ident,dict(spawn=dict(executable='/mock',binary_sha256='c'*64,source_sha256='b'*64)))
        cfg=automation.configuration(root)
        # Direct helper tests use a synthetic profile/custom extractor; production
        # routing validates the complete native_execution pin before entering.
        cfg['options']['execution']=dict(world_workers=2,test_profile='fenced-waves-test-v1')
        d=make_descriptor(dict(sequence='manifest',manifest_seeds=[str(i) for i in range(1,count+1)]),0,count,ident,'d'*64,root,caps=dict(sample_cap=count,pending_cap=count,max_attempts=attempts,world_seconds=120,total_seconds=600))
        with HarvestQueue(root) as q:
            q.register(d);q.expand();ids=[r[0] for r in q.conn.execute('SELECT id FROM jobs ORDER BY id')]
        return root,cfg,ids
    return create


def extract(job,seconds):return empty_observation_v2(job['identity'])


def test_reverse_completion_matches_serial_every_receipt_and_manifest(prepare):
    root,cfg,ids=prepare('parallel');serial,_,_=prepare('serial')
    finish=[]
    def delayed(job,seconds):
        time.sleep(.15 if ids.index(job['task_id'])%2==0 else .01)
        finish.append(job['task_id']);return extract(job,seconds)
    result=waves.run(root,cfg,extract=delayed,max_worlds=4)
    baseline=automation.run(serial,extract=extract,max_worlds=4)
    assert result['completed']==baseline['completed']==4 and result['failed']==0
    assert result['commit_order']==ids and finish[0]==ids[1]
    assert result['outcome_high_water']==2
    assert AutomationStore(root).snapshot()==AutomationStore(serial).snapshot()
    with HarvestQueue(root) as q,HarvestQueue(serial) as sq:
        assert automation._ledger(q,cfg).receipts()==automation._ledger(sq,automation.configuration(serial)).receipts()


def test_head_retry_keeps_buffered_peer_and_canonical_order(prepare):
    root,cfg,ids=prepare();calls={}
    def flaky(job,seconds):
        tid=job['task_id'];calls[tid]=calls.get(tid,0)+1
        if tid==ids[0] and calls[tid]==1:raise ValueError('bounded first attempt')
        return extract(job,seconds)
    result=waves.run(root,cfg,extract=flaky,max_worlds=4)
    assert result['completed']==4 and result['failed']==1
    assert result['commit_order']==ids and calls[ids[0]]==2 and calls[ids[1]]==1


def test_buffered_lease_renewed_while_head_stalls(prepare):
    root,cfg,ids=prepare(count=2)
    def delayed(job,seconds):
        if job['task_id']==ids[0]:time.sleep(1.2)
        else:
            with HarvestQueue(root) as q,q.ownership(),q.transaction():
                q.conn.execute('UPDATE jobs SET expires=? WHERE id=?',(time.time()+.7,job['task_id']))
        return extract(job,seconds)
    result=waves.run(root,cfg,extract=delayed,max_worlds=2)
    assert result['completed']==2 and result['commit_order']==ids
    with HarvestQueue(root) as q:assert all(r[0]==1 for r in q.conn.execute('SELECT attempts FROM jobs'))


def test_expired_buffer_cannot_ack_and_restart_recovers(prepare,monkeypatch):
    root,cfg,ids=prepare(count=2)
    original=waves._Workers._renew
    monkeypatch.setattr(waves._Workers,'_renew',lambda self:None)
    def expired(job,seconds):
        if job['task_id']==ids[0]:time.sleep(.4)
        else:
            with HarvestQueue(root) as q,q.ownership(),q.transaction():
                q.conn.execute('UPDATE jobs SET expires=? WHERE id=?',(time.time()+.15,job['task_id']))
        return extract(job,seconds)
    result=waves.run(root,cfg,extract=expired,max_worlds=2)
    assert result['completed']==1 and result['stop_reason']=='fenced_or_invalid_outcome'
    with HarvestQueue(root) as q:assert q.conn.execute('SELECT state FROM jobs WHERE id=?',(ids[1],)).fetchone()[0]!='complete'
    monkeypatch.setattr(waves._Workers,'_renew',original)
    automation.control(root,'resume')
    again=waves.run(root,cfg,extract=lambda *a:pytest.fail('Verified buffered outcome re-extracted'),max_worlds=2)
    assert again['completed']==1 and again['commit_order']==[ids[1]]


def test_publication_fault_recovers_without_duplicate_generation(prepare):
    root,cfg,ids=prepare(count=2)
    def broken(store,ledger):
        return store.publish(ledger,fault=lambda phase:(_ for _ in ()).throw(ValueError('after generation')) if phase=='after_generation' else None)
    result=waves.run(root,cfg,extract=extract,publisher=broken,max_worlds=2)
    assert result['completed']==0 and result['stop_reason']=='publication_recovery_needed'
    with HarvestQueue(root) as q:assert automation._ledger(q,cfg).generation()==1
    automation.control(root,'resume')
    # First job is pending with a bounded retry; peer was deferred on abort.
    again=waves.run(root,cfg,extract=lambda *a:pytest.fail('Durable outcome re-extracted'),wallclock=lambda:time.time()+65,max_worlds=2)
    assert again['completed']==2 and again['commit_order']==ids
    with HarvestQueue(root) as q:assert automation._ledger(q,cfg).generation()==2


def test_parent_sigkill_preserves_buffer_and_conservative_reservation(prepare,tmp_path):
    root,cfg,ids=prepare()
    packet=root/'test-config.json';packet.write_text(json.dumps(cfg))
    script="""import json,os,sys,time
from pathlib import Path
sys.path.insert(0,os.environ['CATALOG_TEST_SOURCE']+'/src')
from seed_search.catalog import bounded_worlds as w
from seed_search.catalog.models import empty_observation_v2
from seed_search.catalog.harvest import HarvestQueue
root=Path(sys.argv[1]);cfg=json.loads((root/'test-config.json').read_text())
with HarvestQueue(root) as q:ids=[r[0] for r in q.conn.execute('SELECT id FROM jobs ORDER BY id')]
def extract(job,seconds):
 if job['task_id']==ids[0]:time.sleep(90)
 return empty_observation_v2(job['identity'])
w.run(root,cfg,extract=extract,max_worlds=4)
"""
    with (root/'parent.log').open('wb') as log:
        parent=subprocess.Popen([sys.executable,'-c',script,str(root)],stdout=log,stderr=log,start_new_session=True)
        try:
            deadline=time.monotonic()+8
            while not list((root/'staging'/ids[1]).glob('*/bounded-outcome.ref.json')):
                assert parent.poll() is None
                if time.monotonic()>deadline:pytest.fail('Buffer not made durable')
                time.sleep(.02)
            os.kill(parent.pid,signal.SIGKILL);parent.wait(timeout=3)
        finally:
            if parent.poll() is None:parent.kill();parent.wait(timeout=3)
    before=automation.status(root)['consumed'];assert before==240
    calls=[]
    def resumed(job,seconds):calls.append(job['task_id']);return extract(job,seconds)
    again=waves.run(root,cfg,extract=resumed,wallclock=lambda:time.time()+200,max_worlds=4)
    assert again['completed']==4 and again['commit_order']==ids and ids[1] not in calls
    assert 240<=automation.status(root)['consumed']<250
    with HarvestQueue(root) as q:assert q.conn.execute('SELECT settled FROM automation_waves ORDER BY id LIMIT 1').fetchone()[0]==2


def test_source_checksum_symlink_and_frozen_order_fail_closed(prepare):
    root,cfg,ids=prepare(count=2);assert waves.run(root,cfg,extract=extract,max_worlds=2)['completed']==2
    with HarvestQueue(root) as q:job=q._job(q.conn.execute('SELECT * FROM jobs WHERE id=?',(ids[0],)).fetchone())
    path,_=waves._paths(job['checkpoint']);raw=path.read_bytes();path.write_bytes(raw[:-1]+bytes([raw[-1]^1]))
    with pytest.raises(ValueError,match='checksum'):waves._read_outcome(job['checkpoint'],job,cfg['options']['execution'])
    path.write_bytes(raw)
    wrong=copy.deepcopy(cfg['options']['execution']);wrong['test_profile']='foreign'
    with pytest.raises(ValueError,match='source binding'):waves._read_outcome(job['checkpoint'],job,wrong)
    path.unlink();path.symlink_to(root/'test-config.json')
    with pytest.raises(ValueError,match='[Ss]ymlink'):waves._read_outcome(job['checkpoint'],job,cfg['options']['execution'])
    with HarvestQueue(root) as q,q.ownership(),q.transaction():q.conn.execute("UPDATE automation_wave_order SET contract='{}'")
    with pytest.raises(ValueError,match='Frozen'):waves.run(root,cfg,extract=extract,max_worlds=2)


def test_wave_settlement_is_atomic_once_and_unfinished_not_refunded(prepare):
    root,cfg,ids=prepare(count=2)
    with HarvestQueue(root) as q:
        waves._schema(q);wave=waves._Wave(q,cfg,ids,time.monotonic)
        assert automation._control(q)['consumed']==240
        wave.settle();spent=automation._control(q)['consumed'];assert spent<1
        with pytest.raises(ValueError,match='already settled'):wave.settle()
        unfinished=waves._Wave(q,cfg,ids,time.monotonic);before=automation._control(q)['consumed']
        waves._schema(q);assert automation._control(q)['consumed']==before
        with pytest.raises(ValueError,match='already settled'):unfinished.settle()


def test_cancelled_generation_never_publishes(prepare):
    root,cfg,ids=prepare(count=2);ready=threading.Event()
    def cancel(job,seconds):
        if job['task_id']==ids[0]:ready.wait(2)
        else:
            with HarvestQueue(root) as q:
                cid=q.conn.execute('SELECT id FROM campaigns').fetchone()[0]
                q.set_campaign_state(cid,'cancelled')
            ready.set()
        return extract(job,seconds)
    result=waves.run(root,cfg,extract=cancel,max_worlds=2)
    assert result['completed']==0
    with HarvestQueue(root) as q:assert q.conn.execute("SELECT count(*) FROM jobs WHERE state='complete'").fetchone()[0]==0


def test_native_profile_is_explicit_and_equal_team_only():
    from seed_search.catalog.native_execution import pin,validate_pin
    p=pin(2,world_workers=2);assert validate_pin(p)==p
    assert 'world_workers' not in pin(4)
    for args in ((4,2),(2,True),(2,3)):
        with pytest.raises(ValueError):pin(args[0],world_workers=args[1])


def test_buffer_wait_counts_toward_whole_world_deadline(prepare):
    root,cfg,ids=prepare(count=2)
    clock=[0.]
    def slow(job,seconds):
        if job['task_id']==ids[0]:time.sleep(.15);clock[0]=121.
        return extract(job,seconds)
    result=waves.run(root,cfg,extract=slow,clock=lambda:clock[0],max_worlds=2)
    assert result['completed']==0 and result['stop_reason']=='resource_or_storage_limit'
    assert 'world time budget' in result['control']['reason']
    assert result['control']['consumed']==121
