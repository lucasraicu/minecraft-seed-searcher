"""Finite known personal cohorts overlapping actual native catalog point phases."""
import argparse,importlib.util,json,os,signal,subprocess,sys,time,concurrent.futures
from urllib.request import Request,urlopen
from pathlib import Path
BASE=Path('/Users/lucasraicu/Downloads/minecraft-catalog-next-20261024')
ROOT=Path('/Users/lucasraicu/Downloads/minecraft-seed-searcher')
HERE=Path(__file__).resolve().parent
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'


def personal(trial,arm,prefix):
    sys.path[:0]=[str(BASE/'after-A/src'),str(BASE/'after-A')]
    import seed_search.realm.native_batch as frozen_native
    assert str(BASE/'after-A/src') in frozen_native.__file__
    spec=importlib.util.spec_from_file_location('personal_controls',ROOT/'reviews/current-framework-benchmark-2026-10-22/measure_personal.py')
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    module.P=BASE/'personal-controls';module.P.mkdir(exist_ok=True)
    # Warm native workers/inputs before synchronized measured work, like old controls.
    from seed_search.realm.config import dynamic_v3_blueprint_config
    from seed_search.realm.native_batch import Prototype,seeds_np
    prototype=Prototype(module.BUILD,dynamic_v3_blueprint_config())
    with prototype.sweep(seeds_np(0,4096,2026101630),34,retention='survivors',refine_centers=True) as batch:
        assert batch.pointer.effective_threads==34
    Path(prefix+'-personal-ready').write_text('ready');deadline=time.monotonic()+20
    while not Path(prefix+'-go').exists():
        if time.monotonic()>deadline:raise TimeoutError('Bounded personal barrier')
        time.sleep(.01)
    start=time.perf_counter();result=module.one_run(trial,arm);end=time.perf_counter()
    result['interval']=[start,end]
    Path(prefix+'-personal.json').write_text(json.dumps(result,indent=2)+'\n')


def trial(index,mode,port):
    label=f'B-coex-{index}-{mode}';prefix=str(BASE/label)
    personal_process=catalog=None;executor=None;queries=[]
    env=dict(os.environ,KMP_BLOCKTIME='0',OMP_MAX_ACTIVE_LEVELS='1',CATALOG_ARCHIVE='0')
    cohort=json.loads((BASE/'cohort.json').read_text())['cases']
    # Same known world within a paired trial, different frozen workload by trial.
    seeds=['5057215709995716245','4907165118633936246',max(cohort,key=lambda c:max((sum(abs(v) for v in a.get('coordinate',[])) for a in c['anchors']),default=0))['seed']]
    try:
        with (BASE/(label+'-personal.log')).open('wb') as log:
            personal_process=subprocess.Popen([PYTHON,str(HERE/'coexistence.py'),'personal',str(index),str(mode),prefix],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
        if mode:
            env.update(CPU_SOURCE=str(BASE/'after-C'),CATALOG_THREADS='4',CATALOG_CHECKPOINT='catalog-checkpoint-delta-v1',CATALOG_PUBLICATION='catalog-publication-entry-v1',CATALOG_COEX_PREFIX=prefix)
            with (BASE/(label+'-catalog.log')).open('wb') as log:
                catalog=subprocess.Popen([PYTHON,str(HERE/'production_benchmark.py'),'world','--candidate','--label',label,'--seed',seeds[index],'--trace','none'],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
        until=time.monotonic()+40
        while True:
            assert personal_process.poll() is None,'Personal preflight failed'
            if catalog is not None:assert catalog.poll() is None,'Catalog preflight failed'
            if Path(prefix+'-personal-ready').exists() and (catalog is None or Path(prefix+'-catalog-ready').exists()):break
            if time.monotonic()>until:raise TimeoutError('Bounded phase synchronization')
            time.sleep(.03)
        def query(client):
            definitions=json.loads((ROOT/'reviews/pre-gpu-implementation-2026-10-22/SERVING_AFTER.json').read_text())
            request=dict(definitions['cases'][1 if client==0 else 3]['request'])
            request['rows']=list(request['rows'])+[dict(rule='preferred',kind='structure_count',feature='structure.village',at_least=index+1,importance=3,scope=dict(kind='near_base',radius=1024))]
            start=time.perf_counter()
            req=Request(f'http://127.0.0.1:{port}/api/catalog/query',data=json.dumps(dict(request=request,page_size=5)).encode(),headers={'Content-Type':'application/json'})
            with urlopen(req,timeout=10) as response:
                assert response.status==200;body=json.loads(response.read())
            return dict(status='PASS',interval=[start,time.perf_counter()],result_cache_hit=body['stats']['result_cache_hit'],wall_seconds=body['stats']['wall_seconds'])
        if mode==2:
            executor=concurrent.futures.ThreadPoolExecutor(max_workers=2);queries=[executor.submit(query,i) for i in range(2)]
        Path(prefix+'-go').write_text('go')
        assert personal_process.wait(timeout=30)==0,'Personal replay failed'
        if catalog is not None:assert catalog.wait(timeout=120)==0,'Catalog replay failed'
        result=json.loads(Path(prefix+'-personal.json').read_text());result.update(mode=mode,catalog_threads=4 if mode else 0,queries=[f.result(timeout=10) for f in queries])
        if catalog is not None:
            batches=json.loads(Path(prefix+'-native-batches.json').read_text());lo,hi=result['interval']
            overlap=sum(max(0,min(hi,end)-max(lo,start)) for start,end,_ in batches);assert overlap>0,'Actual native work did not overlap'
            result.update(seed=seeds[index],native_batch_overlap_seconds=overlap,native_batches=len(batches),catalog_pipeline_seconds=json.loads((BASE/(label+'.json')).read_text())['seconds'])
        save=Path(prefix+'-result.json');save.write_text(json.dumps(result,indent=2)+'\n')
        return result
    finally:
        if executor is not None:executor.shutdown(wait=True,cancel_futures=True)
        for process in (personal_process,catalog):
            if process is not None and process.poll() is None:
                os.killpg(process.pid,signal.SIGTERM)
                try:process.wait(timeout=3)
                except subprocess.TimeoutExpired:os.killpg(process.pid,signal.SIGKILL);process.wait(timeout=3)


def server():
    sys.path.insert(0,str(BASE/'after-A/src'))
    from seed_search.catalog.http_server import main
    return main(['--root',str(ROOT.parent/'minecraft-cpu-steps123-20261023/catalog-copy'),'--host','127.0.0.1','--port','0','--query-processes','2'])


def suite():
    import re,statistics
    process=None;rows=[]
    try:
        logpath=BASE/'B-private-server.log'
        with logpath.open('wb') as log:process=subprocess.Popen([PYTHON,str(HERE/'coexistence.py'),'server'],env=dict(os.environ,KMP_BLOCKTIME='0',OMP_MAX_ACTIVE_LEVELS='1'),stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
        deadline=time.monotonic()+10;port=None
        while time.monotonic()<deadline:
            assert process.poll() is None,'Private query server exited'
            found=re.search(r'http://127.0.0.1:(\d+)',logpath.read_text())
            if found:port=int(found.group(1));break
            time.sleep(.05)
        assert port,'Private server startup exceeded10s'
        for index,order in enumerate(((0,1,2),(2,1,0),(1,0,2))):
            cohort=[]
            for mode in order:
                row=trial(index,mode,port);rows.append(row);cohort.append(row)
                print(json.dumps(dict(trial=index,mode=mode,personal_rate=row['input_seeds_per_second'],native_overlap=row.get('native_batch_overlap_seconds'))),flush=True)
            assert all(row['fingerprint']==cohort[0]['fingerprint'] for row in cohort),'Personal result/receipt mismatch'
        rates={str(mode):statistics.median(r['input_seeds_per_second'] for r in rows if r['mode']==mode) for mode in (0,1,2)}
        queries=[q for r in rows for q in r['queries']];assert len(queries)==6 and all(q['status']=='PASS' and not q['result_cache_hit'] and q['interval'][1]-q['interval'][0]<10 for q in queries)
        result=dict(status='PASS',scope='Three known262144input triples, actual native overlap; private two-query-worker service, no live modifications',median_personal_rates=rates,loss_vs_solo_percent={str(m):100*(1-rates[str(m)]/rates['0']) for m in (1,2)},rows=rows)
        (BASE/'B_COEXISTENCE.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({k:v for k,v in result.items() if k!='rows'}),flush=True)
    finally:
        if process is not None and process.poll() is None:
            os.killpg(process.pid,signal.SIGTERM)
            try:process.wait(timeout=5)
            except subprocess.TimeoutExpired:os.killpg(process.pid,signal.SIGKILL);process.wait(timeout=3)

if __name__=='__main__':
    if sys.argv[1]=='server':server()
    elif sys.argv[1]=='suite':suite()
    else:personal(int(sys.argv[2]),sys.argv[3],sys.argv[4])
