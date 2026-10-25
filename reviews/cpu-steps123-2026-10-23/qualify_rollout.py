"""Qualify detached old/new readers, then conditionally adopt catalog only."""
import hashlib,json,os,signal,socket,sqlite3,subprocess,time
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.parse import urlencode
ROOT=Path('/Users/lucasraicu/Downloads/minecraft-seed-searcher')
BASE=Path('/Users/lucasraicu/Downloads/minecraft-cpu-steps123-20261023')
CAT=Path('/Users/lucasraicu/.local/share/antigravity-worker-mcp/treasure-activation-approved-20261022/catalog')
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'
SID='cd76367cbd7a679322048d534821f3017e98c9d7f57e7569568f65183074109d'
HERE=Path(__file__).resolve().parent

def request(port,path,body=None):
    req=Request(f'http://127.0.0.1:{port}'+path,data=json.dumps(body).encode() if body is not None else None,headers={'Content-Type':'application/json'})
    with urlopen(req,timeout=12) as r:
        assert r.status==200;return json.loads(r.read())

def state():
    # Read-only logical fingerprint; no checkpoint, allocation, migration or writes.
    with sqlite3.connect('file:'+str(CAT/'harvest.sqlite')+'?mode=ro',uri=True) as conn:
        control=conn.execute('SELECT state FROM automation_control WHERE id=1').fetchone()[0]
        assert control=='paused'
        assert conn.execute("SELECT count(*) FROM jobs WHERE state IN ('running','leased')").fetchone()[0]==0
        logical=hashlib.sha256('\n'.join(conn.iterdump()).encode()).hexdigest()
    return dict(control=control,harvest_logical_sha256=logical,current_sha256=hashlib.sha256((CAT/'automation/current.json').read_bytes()).hexdigest(),configuration_sha256=hashlib.sha256((CAT/'automation/configuration.json').read_bytes()).hexdigest())

def start(source,port,label):
    env=os.environ.copy();env['CPU_SERVING_SOURCE']=str(source)
    for key in ('OMP_NUM_THREADS','OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','VECLIB_MAXIMUM_THREADS'):env[key]='1'
    log=BASE/(label+'.log');began=time.perf_counter()
    with log.open('wb') as stream:
        entry=([PYTHON,'-u','-m','seed_search.catalog.http_server'] if source==ROOT else [PYTHON,'-u',str(HERE/'serve_source.py')])
        proc=subprocess.Popen([*entry,'--root',str(CAT),'--port',str(port),'--query-processes','2'],cwd=ROOT,env=env,stdout=stream,stderr=subprocess.STDOUT,start_new_session=True)
    try:
        while time.perf_counter()-began<5:
            assert proc.poll() is None,log.read_text()[-2000:]
            try:
                with socket.create_connection(('127.0.0.1',port),timeout=.1):pass
                return proc,time.perf_counter()-began
            except OSError:time.sleep(.05)
        raise TimeoutError('Detached startup exceeded5s')
    except BaseException:
        proc.terminate();proc.wait(timeout=8);raise

def stop(proc):
    proc.terminate();proc.wait(timeout=10)

def stable(value):return {k:v for k,v in value.items() if k not in ('stats','next_cursor')}

def proof(port):
    result={}
    for path in ('capabilities','products','snapshots'):
        result[path]=request(port,'/api/catalog/'+path+'?snapshot_id='+SID)
    definitions=json.loads((ROOT/'reviews/pre-gpu-implementation-2026-10-22/SERVING_AFTER.json').read_text())
    result['queries']=[]
    for case in definitions['cases']:
        body=dict(request=case['request'],page_size=50)
        first=request(port,'/api/catalog/query',body);records=list(first['results']);cursor=first.get('next_cursor')
        while cursor:
            page=request(port,'/api/catalog/query',dict(body,cursor=cursor));records.extend(page['results']);cursor=page.get('next_cursor')
        value=stable(first);value['results']=records;result['queries'].append(value)
    row=next(q['results'][0] for q in result['queries'] if q['results'])
    result['historical_detail']=request(port,'/api/catalog/detail?'+urlencode(dict(snapshot_id=SID,world_id=row['world_id'],layout_id=row['layout_id'])))
    return result

def main():
    import argparse
    parser=argparse.ArgumentParser();parser.add_argument('phase',choices=['detached','adopt']);args=parser.parse_args()
    receipt=dict(status='RUNNING',phase=args.phase);proc=None
    before=state();receipt['before']=before
    if args.phase=='detached':
        # Qualify the source rollback command itself before any live change.
        baseline=proof(3001)
        (BASE/'LIVE_BEFORE.json').write_text(json.dumps(baseline,indent=2)+'\n')
        for source,label in ((BASE/'rollback','rollback'),(ROOT,'successor')):
            proc,seconds=start(source,3009,'detached-'+label)
            try:
                assert proof(3009)==baseline
                receipt[label]=dict(status='PASS',startup_seconds=seconds,pid=proc.pid,source=str(source))
            finally:stop(proc);proc=None
        assert state()==before
        receipt.update(status='PASS',live_pid_untouched=9200,snapshot_id=SID)
    else:
        qualified=json.loads((BASE/'ROLLOUT_DETACHED.json').read_text());assert qualified['status']=='PASS' and qualified['before']==before
        baseline=json.loads((BASE/'LIVE_BEFORE.json').read_text())
        prior=json.loads((BASE/'ROLLOUT_ADOPT_FIRST_ATTEMPT.json').read_text())
        assert prior['status']=='ROLLED_BACK'
        expected_pid=prior['restored_pid']
        command=subprocess.check_output(['ps','-p',str(expected_pid),'-o','command='],text=True).strip()
        assert str(HERE/'serve_source.py') in command and str(CAT) in command and '--port 3001 --query-processes 2' in command
        # Protect other owned services before and after.
        personal=request(3000,'/api/sweep/status?include_candidates=true')
        assert personal['status']=='completed'
        personal_fields=('status','runId','totalScanned','targetCount','candidatesFound','candidates')
        def personal_stable(value):
            result={k:value.get(k) for k in personal_fields}
            result['candidates']=[{k:v for k,v in c.items() if k!='discoveredAt'} for c in result['candidates']]
            return result
        personal_proof=personal_stable(personal)
        others={pid:subprocess.check_output(['ps','-p',str(pid),'-o','command='],text=True).strip() for pid in (8918,17880)}
        os.kill(expected_pid,signal.SIGTERM)
        deadline=time.monotonic()+10
        while subprocess.run(['kill','-0',str(expected_pid)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0:
            if time.monotonic()>deadline:raise TimeoutError('Original catalog did not exit normally')
            time.sleep(.1)
        try:
            proc,seconds=start(ROOT,3001,'catalog-adopted')
            assert proof(3001)==baseline and state()==before
            current_personal=request(3000,'/api/sweep/status?include_candidates=true')
            assert personal_stable(current_personal)==personal_proof
            database_files=json.loads((BASE/'DATABASE_FILES_BEFORE_ADOPTION.json').read_text())
            assert all((CAT/name).stat().st_size==info['bytes'] and hashlib.sha256((CAT/name).read_bytes()).hexdigest()==info['sha256'] for name,info in database_files.items())
            receipt['legacy_database_files_unchanged']=database_files
            receipt['personal_result_sha256']=hashlib.sha256(json.dumps(personal_proof,sort_keys=True).encode()).hexdigest()
            assert all(subprocess.check_output(['ps','-p',str(pid),'-o','command='],text=True).strip()==cmd for pid,cmd in others.items())
            receipt.update(status='PASS',new_pid=proc.pid,startup_seconds=seconds,old_pid=expected_pid,original_pid=9200,snapshot_id=SID,personal_pid=8918,vite_pid=17880)
        except BaseException:
            if proc is not None:stop(proc)
            restored,seconds=start(BASE/'rollback',3001,'catalog-restored')
            assert proof(3001)==baseline
            receipt.update(status='ROLLED_BACK',restored_pid=restored.pid,startup_seconds=seconds)
            (BASE/'ROLLOUT_ADOPT.json').write_text(json.dumps(receipt,indent=2)+'\n');raise
    receipt['after']=state()
    (BASE/('ROLLOUT_'+args.phase.upper()+'.json')).write_text(json.dumps(receipt,indent=2)+'\n')
    print(json.dumps(receipt),flush=True)

if __name__=='__main__':main()
