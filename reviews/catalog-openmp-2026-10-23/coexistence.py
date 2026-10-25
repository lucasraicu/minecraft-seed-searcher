"""Finite known personal cohorts overlapping actual native catalog point phases."""
import argparse,importlib.util,json,os,signal,subprocess,sys,time,concurrent.futures
from urllib.request import Request,urlopen
from pathlib import Path
BASE=Path('/Users/lucasraicu/Downloads/minecraft-catalog-openmp-20261023')
ROOT=Path('/Users/lucasraicu/Downloads/minecraft-seed-searcher')
HERE=Path(__file__).resolve().parent
PYTHON='/Users/lucasraicu/.local/share/minecraft-seed-searcher/runtime/python3.13.15-sqlite3.54.1-20261023/venv/bin/python'


def personal(trial,arm,prefix):
    sys.path[:0]=[str(BASE/'reference/src'),str(BASE/'reference')]
    import seed_search.realm.native_batch as frozen_native
    assert str(BASE/'reference/src') in frozen_native.__file__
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


def trial(index,threads):
    label=f'coex-{index}-{threads}';prefix=str(BASE/label);assert not Path(prefix+'-go').exists()
    personal_process=None;catalog=None;executor=None;queries=[]
    env=dict(os.environ,KMP_BLOCKTIME='0',OMP_MAX_ACTIVE_LEVELS='1')
    try:
        with (BASE/(label+'-personal.log')).open('wb') as log:
            personal_process=subprocess.Popen([PYTHON,str(HERE/'coexistence.py'),'personal',str(index),str(threads),prefix],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT)
        if threads:
            env.update(CPU_SOURCE=str(BASE/'candidate'),CATALOG_THREADS=str(threads),CATALOG_COEX_PREFIX=prefix)
            with (BASE/(label+'-catalog.log')).open('wb') as log:
                catalog=subprocess.Popen([PYTHON,str(HERE/'production_benchmark.py'),'world','--candidate','--label',label,'--seed','5057215709995716245','--trace','none'],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT)
        until=time.monotonic()+40
        while True:
            assert personal_process.poll() is None,'Personal preflight failed'
            if catalog is not None:assert catalog.poll() is None,'Catalog preflight failed'
            if Path(prefix+'-personal-ready').exists() and (catalog is None or Path(prefix+'-catalog-ready').exists()):break
            if time.monotonic()>until:raise TimeoutError('Phase synchronization exceeded bound')
            time.sleep(.03)
        def query(client):
            definitions=json.loads((ROOT/'reviews/pre-gpu-implementation-2026-10-22/SERVING_AFTER.json').read_text())
            request=dict(definitions['cases'][1 if client==0 else 3]['request'])
            request['rows']=list(request['rows'])+[dict(rule='preferred',kind='structure_count',feature='structure.village',at_least=index+1+(4 if threads==4 else 0),importance=3,scope=dict(kind='near_base',radius=1024))]
            start=time.perf_counter()
            try:
                req=Request('http://127.0.0.1:3001/api/catalog/query',data=json.dumps(dict(request=request,page_size=5)).encode(),headers={'Content-Type':'application/json'})
                with urlopen(req,timeout=12) as response:
                    assert response.status==200;body=json.loads(response.read())
                return dict(status='PASS',interval=[start,time.perf_counter()],result_cache_hit=body['stats']['result_cache_hit'],wall_seconds=body['stats']['wall_seconds'])
            except Exception as exc:return dict(status='FAILED',interval=[start,time.perf_counter()],error=str(exc))
        if threads:
            executor=concurrent.futures.ThreadPoolExecutor(max_workers=2)
            queries=[executor.submit(query,i) for i in range(2)]
        Path(prefix+'-go').write_text('go')
        assert personal_process.wait(timeout=30)==0,'Personal replay failed'
        if catalog is not None:assert catalog.wait(timeout=90)==0,'Catalog replay failed'
        result=json.loads(Path(prefix+'-personal.json').read_text())
        result.update(catalog_threads=threads,queries=[future.result(timeout=15) for future in queries])
        if catalog is not None:
            batches=json.loads(Path(prefix+'-native-batches.json').read_text());assert batches
            lo,hi=result['interval'];overlap=sum(max(0,min(hi,end)-max(lo,start)) for start,end,_ in batches)
            assert overlap>0,'Timed personal work missed actual native point phase'
            result.update(native_batches=len(batches),native_batch_overlap_seconds=overlap,
                native_phase=[batches[0][0],batches[-1][1]],native_phase_overlap_seconds=max(0,min(hi,batches[-1][1])-max(lo,batches[0][0])),
                catalog_pipeline_seconds=json.loads((BASE/(label+'.json')).read_text())['seconds'])
        Path(prefix+'-result.json').write_text(json.dumps(result,indent=2)+'\n')
        print(json.dumps({k:v for k,v in result.items() if k not in ('fingerprint','execution','candidate_policy')}),flush=True)
    finally:
        if executor is not None:executor.shutdown(wait=True,cancel_futures=True)
        for process in (personal_process,catalog):
            if process is not None and process.poll() is None:process.terminate();process.wait(timeout=10)

if __name__=='__main__':
    signal.alarm(140)
    mode,index,threads,*rest=sys.argv[1:]
    if mode=='personal':personal(int(index),str(threads),rest[0])
    else:trial(int(index),int(threads))
