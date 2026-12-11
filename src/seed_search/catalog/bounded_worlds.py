"""Opt-in finite-manifest extraction waves with one fenced ordered publisher."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json
import os
import threading
import time

from .harvest import HarvestQueue,DEFAULT_CAPS,validate_descriptor
from .ingestion import atomic_bytes,atomic_json,strict_json_loads,verify_no_symlinks
from .models import validate_observation_v2
from .registry import canonical_json,digest

REVISION='catalog-world-waves-v1'
MAX_OUTCOME=32 << 20


class WaveStopped(RuntimeError):
    pass


def _schema(queue):
    with queue.ownership(),queue.transaction():
        queue.conn.execute('CREATE TABLE IF NOT EXISTS automation_wave_order (id INTEGER PRIMARY KEY CHECK(id=1), policy TEXT NOT NULL, contract TEXT NOT NULL)')
        queue.conn.execute('CREATE TABLE IF NOT EXISTS automation_waves (id INTEGER PRIMARY KEY, policy TEXT NOT NULL, tasks TEXT NOT NULL, reserved REAL NOT NULL, started REAL NOT NULL, settled INTEGER NOT NULL DEFAULT 0, elapsed REAL)')
        # A dead supervisor's outstanding reservation stays charged, once only.
        queue.conn.execute('UPDATE automation_waves SET settled=2 WHERE settled=0')


def _freeze(queue,config):
    campaigns=queue.conn.execute('SELECT descriptor FROM campaigns ORDER BY id').fetchall()
    if len(campaigns)!=1:raise ValueError('World waves require exactly one frozen manifest')
    desc=validate_descriptor(strict_json_loads(campaigns[0][0]))
    count=int(desc['count'])
    if (desc['search'].get('sequence')!='manifest' or int(desc['start'])!=0
            or not 1<=count<=4 or desc['sampling']!={'offset':0,'stride':1}
            or desc['caps']['pending_cap']<count or desc['caps']['sample_cap']<count):
        raise ValueError('World waves require a fully expanded finite manifest of at most4 worlds')
    if desc['observation_identity']!=config['identity']:raise ValueError('Manifest identity differs')
    queue.expand()
    tasks=[r[0] for r in queue.conn.execute('SELECT id FROM jobs ORDER BY id')]
    if len(tasks)!=count:raise ValueError('Manifest expansion differs or duplicate identities')
    contract=canonical_json(dict(revision=REVISION,descriptor=desc,tasks=tasks)).decode()
    with queue.ownership(),queue.transaction():
        row=queue.conn.execute('SELECT policy,contract FROM automation_wave_order WHERE id=1').fetchone()
        if row is None:
            queue.conn.execute('INSERT INTO automation_wave_order VALUES(1,?,?)',(config['policy_revision'],contract))
        elif tuple(row)!=(config['policy_revision'],contract):raise ValueError('Frozen world order or source changed')
    return tasks,desc


def _immutable(path,raw):
    verify_no_symlinks(path)
    if path.exists():
        if path.read_bytes()!=raw:raise ValueError('Conflicting immutable world outcome')
    else:atomic_bytes(path,raw)


def _paths(checkpoint):
    parent=verify_no_symlinks(Path(checkpoint).parent)
    return verify_no_symlinks(parent/'bounded-outcome.json'),verify_no_symlinks(parent/'bounded-outcome.ref.json')


def _read_outcome(checkpoint,job,profile):
    payload_path,ref_path=_paths(checkpoint)
    if not payload_path.is_file() or not ref_path.is_file():return None
    if ref_path.stat().st_size>16384 or payload_path.stat().st_size>MAX_OUTCOME:
        raise ValueError('World outcome byte cap exceeded')
    ref=strict_json_loads(ref_path.read_bytes())
    fields={'revision','task_id','identity','generation','profile','byte_length','sha256','observation_id'}
    if (not isinstance(ref,dict) or set(ref)!=fields or ref['revision']!=REVISION
            or ref['task_id']!=job['task_id'] or ref['identity']!=job['identity']
            or ref['profile']!=profile or type(ref['generation']) is not int
            or not 1<=ref['generation']<=job['generation']):
        raise ValueError('World outcome source binding differs')
    raw=payload_path.read_bytes()
    import hashlib
    if type(ref['byte_length']) is not int or len(raw)!=ref['byte_length'] or hashlib.sha256(raw).hexdigest()!=ref['sha256']:
        raise ValueError('World outcome checksum differs')
    obs=validate_observation_v2(strict_json_loads(raw))
    if obs['identity']!=job['identity'] or digest(obs)!=ref['observation_id']:
        raise ValueError('World outcome identity differs')
    return obs


def _save_outcome(queue,job,profile,obs):
    import hashlib
    obs=validate_observation_v2(obs)
    if obs['identity']!=job['identity']:raise ValueError('Extracted identity differs')
    raw=canonical_json(obs)
    if len(raw)>MAX_OUTCOME:raise ValueError('World outcome byte cap exceeded')
    payload,reference=_paths(job['checkpoint'])
    ref=dict(revision=REVISION,task_id=job['task_id'],identity=job['identity'],generation=job['generation'],
        profile=profile,byte_length=len(raw),sha256=hashlib.sha256(raw).hexdigest(),observation_id=digest(obs))
    with queue.ownership():
        queue._guard(job)
        _immutable(payload,raw)
        _immutable(reference,canonical_json(ref))
    return job['checkpoint']


class _Wave:
    def __init__(self,queue,config,ids,clock):
        from .automation import _control
        self.queue=queue;self.clock=clock;self.started=clock()
        caps=[json.loads(queue.conn.execute('SELECT caps FROM jobs WHERE id=?',(i,)).fetchone()[0]) for i in ids]
        state=_control(queue)
        remaining=min(DEFAULT_CAPS['total_seconds'],*[c['total_seconds'] for c in caps])-state['consumed']
        self.reserved=min(sum(c['world_seconds'] for c in caps),remaining)
        if self.reserved<=0:raise WaveStopped('persistent total wall budget')
        with queue.ownership(),queue.transaction():
            queue.conn.execute('UPDATE automation_control SET consumed=consumed+? WHERE id=1',(self.reserved,))
            cur=queue.conn.execute('INSERT INTO automation_waves(policy,tasks,reserved,started) VALUES(?,?,?,?)',
                (config['policy_revision'],json.dumps(ids),self.reserved,self.started))
            self.id=cur.lastrowid

    def remaining(self):return max(0.,self.reserved-(self.clock()-self.started))

    def settle(self):
        elapsed=max(0.,self.clock()-self.started)
        with self.queue.ownership(),self.queue.transaction():
            row=self.queue.conn.execute('SELECT settled FROM automation_waves WHERE id=?',(self.id,)).fetchone()
            if row[0]!=0:raise ValueError('Wave reservation already settled')
            self.queue.conn.execute('UPDATE automation_control SET consumed=max(0,consumed+?) WHERE id=1',(elapsed-self.reserved,))
            self.queue.conn.execute('UPDATE automation_waves SET settled=1,elapsed=? WHERE id=?',(elapsed,self.id))


class _Workers:
    def __init__(self,root,config,wallclock,clock,extract):
        self.root=root;self.config=config;self.clock=clock;self.extract=extract
        self.kw=dict(clock=wallclock) if wallclock is not None else {}
        self.active={};self.lock=threading.Lock();self.stop=threading.Event();self.error=None
        self.events=[];self.high_water=0;self.admitted_at={}
        self.pool=ThreadPoolExecutor(max_workers=2,thread_name_prefix='catalog-world')
        self.renewer=threading.Thread(target=self._renew,daemon=True);self.renewer.start()

    def check(self):
        if self.error is not None:raise WaveStopped(str(self.error))
        if self.stop.is_set():raise WaveStopped('world wave cancelled')

    def add(self,job,wave):
        self.check()
        with self.lock:
            self.active[job['task_id']]=job
            self.admitted_at[(job['task_id'],job['generation'])]=self.clock()
            self.high_water=max(self.high_water,len(self.active))
            if len(self.active)>2:raise ValueError('World outcome buffer exceeded')
        return self.pool.submit(self._extract,job,min(job['caps']['world_seconds'],wave.remaining()))

    def retire(self,job):
        with self.lock:
            old=self.active.get(job['task_id'])
            if old is not None and old['generation']==job['generation']:self.active.pop(job['task_id'])

    def _renew(self):
        try:
            with HarvestQueue(self.root,**self.kw) as q:
                while not self.stop.wait(.25):
                    with self.lock:jobs=list(self.active.values())
                    for job in jobs:
                        try:q.heartbeat(job)
                        except ValueError:
                            row=q.conn.execute('SELECT state,generation FROM jobs WHERE id=?',(job['task_id'],)).fetchone()
                            with self.lock:current=self.active.get(job['task_id'])
                            if current is None or current['generation']!=job['generation']:continue
                            if row is not None and row['generation']==job['generation'] and row['state']!='leased':continue
                            raise
        except BaseException as e:
            if not self.stop.is_set():self.error=e

    def _extract(self,job,seconds):
        from .harvest_native import extract_native
        begin=self.clock()
        try:
            with HarvestQueue(self.root,**self.kw) as q:
                def beat(j):self.check();q.heartbeat(j)
                self.check();q.heartbeat(job)
                old=_read_outcome(job.get('previous_checkpoint',job['checkpoint']),job,self.config['options']['execution'])
                if old is None:
                    obs=self.extract(job,seconds) if self.extract else extract_native(job,seconds,heartbeat=beat,protocol=2,options=self.config['options'])
                else:obs=old
                self.check()
                return _save_outcome(q,job,self.config['options']['execution'],obs)
        finally:
            with self.lock:self.events.append(dict(task_id=job['task_id'],generation=job['generation'],native_interval=[begin,self.clock()]))

    def close(self):
        self.stop.set()
        self.pool.shutdown(wait=True,cancel_futures=True)
        self.renewer.join(timeout=3)
        if self.renewer.is_alive():raise RuntimeError('Lease renewal did not stop')


def run(root,config,*,extract=None,publisher=None,clock=time.monotonic,wallclock=None,sleep=time.sleep,max_worlds=4):
    from . import automation
    automation.preflight_enrichment(root, config, extract)
    from .harvest_native import tree_bytes
    from .store import AutomationStore
    from .publication_fast import PublicationStore
    root=Path(root).absolute()
    if config['options'].get('execution',{}).get('world_workers')!=2:raise ValueError('Explicit two-world profile required')
    kw=dict(clock=wallclock) if wallclock is not None else {}
    store=PublicationStore(root) if config['options']['execution'].get('publication') else AutomationStore(root)
    completed=failed=0;reason='no_ready_work';commits=[];buffer_wait=[];workers=None
    with HarvestQueue(root,**kw) as q,q.supervisor() as acquired:
        if not acquired:return dict(stop_reason='worker_already_running',completed=0)
        _schema(q);ids,desc=_freeze(q,config);ledger=automation._ledger(q,config)
        # Preserve the serial recovery rule: restore a committed generation first.
        if ledger.generation():
            try:current=store.snapshot()
            except FileNotFoundError:current=None
            if current is None or current['generation']!=ledger.generation():
                recovery=_Wave(q,config,[ids[0]],clock)
                try:
                    with q.ownership():automation.publish(store,ledger,config)
                finally:recovery.settle()
            elif current['policy_revision']!=ledger.policy_revision:raise ValueError('Published policy differs')
        workers=_Workers(root,config,wallclock,clock,extract)
        worker=f'world-waves-{os.getpid()}'
        try:
            while completed<max_worlds:
                workers.check()
                if automation._control(q)['state']!='active':reason='paused';break
                if tree_bytes(root)>=DEFAULT_CAPS['output_bytes']:raise OSError('Harvest output cap reached')
                check_ids,check_desc=_freeze(q,config)
                if check_ids!=ids or check_desc!=desc:raise ValueError('Frozen manifest changed')
                states={r['id']:r['state'] for r in q.conn.execute('SELECT id,state FROM jobs')}
                pending=[i for i in ids if states[i] not in ('complete','failed','cancelled')]
                if not pending:reason='no_ready_work';break
                wave_ids=pending[:min(2,max_worlds-completed)]
                wave=_Wave(q,config,wave_ids,clock);wave_jobs=[];futures={}
                try:
                    def claim(task_id):
                        while wave.remaining()>0:
                            workers.check()
                            if automation._control(q)['state']!='active':raise WaveStopped('operator pause')
                            job=q.claim(worker,task_id=task_id)
                            if job is not None:return job
                            row=q.conn.execute('SELECT state FROM jobs WHERE id=?',(task_id,)).fetchone()
                            if row['state'] in ('complete','failed','cancelled'):return None
                            sleep(min(.05,wave.remaining()))
                        raise WaveStopped('wave wall budget')
                    for tid in wave_ids:
                        job=claim(tid)
                        if job is not None:
                            wave_jobs.append(job);futures[tid]=workers.add(job,wave)
                    for index,initial in enumerate(wave_jobs):
                        job=initial
                        while True:
                            progress=dict(membership_committed=False)
                            try:
                                wait_started=clock()
                                while not futures[job['task_id']].done():
                                    workers.check()
                                    if wave.remaining()<=0:raise WaveStopped('wave wall budget')
                                    sleep(.02)
                                checkpoint=futures[job['task_id']].result()
                                buffer_wait.append(max(0.,clock()-wait_started))
                                q.heartbeat(job)
                                observation=_read_outcome(checkpoint,job,config['options']['execution'])
                                if observation is None:raise ValueError('Missing completed world outcome')
                                begin=workers.admitted_at[(job['task_id'],job['generation'])]
                                elapsed=clock()-begin
                                world_left=job['caps']['world_seconds']-elapsed
                                remaining=wave.remaining()
                                if world_left<=0:raise WaveStopped('world time budget before publication')
                                if remaining<=0:raise WaveStopped('wave wall budget')
                                automation._finish_world(root,config,store,q,ledger,job,observation,begin=begin,
                                    reserved=min(job['caps']['world_seconds'],elapsed+remaining),remaining=elapsed+remaining,
                                    clock=clock,publisher=publisher,progress=progress)
                                completed+=1;commits.append(job['task_id']);workers.retire(job)
                                if observation['metrics'].get('resource_stop'):raise WaveStopped('world time budget')
                                break
                            except (WaveStopped,OSError,MemoryError,TimeoutError,KeyboardInterrupt,SystemExit):raise
                            except Exception as error:
                                q.fail(job,f'{type(error).__name__}: {error}',partial=bool(Path(job['checkpoint']).is_file()))
                                failed+=1;workers.retire(job)
                                if progress['membership_committed']:
                                    reason='publication_recovery_needed';raise WaveStopped(reason)
                                replacement=claim(job['task_id'])
                                if replacement is None:break
                                job=replacement;wave_jobs[index]=job;futures[job['task_id']]=workers.add(job,wave)
                finally:
                    # Stop outstanding owned work before refunding/returning on abort.
                    if any(not f.done() for f in futures.values()):workers.stop.set()
                    for f in futures.values():
                        try:f.result()
                        except BaseException:pass
                    for job in wave_jobs:
                        try:
                            with q.ownership():q._guard(job)
                        except ValueError:pass
                        else:q.defer(job,'wave interrupted before ordered publication')
                        workers.retire(job)
                    wave.settle()
            else:reason='max_worlds'
        except (WaveStopped,OSError,MemoryError,TimeoutError,KeyboardInterrupt,SystemExit) as error:
            automation._pause(q,error)
            if reason!='publication_recovery_needed':reason='interrupted' if isinstance(error,(KeyboardInterrupt,SystemExit)) else 'resource_or_storage_limit'
        except Exception as error:
            automation._pause(q,f'{type(error).__name__}: {error}')
            reason='fenced_or_invalid_outcome'
        finally:
            workers.close()
        result=dict(completed=completed,failed=failed,stop_reason=reason,maintenance=None,
            control=automation._control(q),queue=q.status(),world_workers=2,commit_order=commits,
            frozen_order=ids,outcome_high_water=workers.high_water,native_events=workers.events,
            ordered_wait_seconds=buffer_wait)
        atomic_json(root/'automation'/'bounded-result.json',result)
        return result
