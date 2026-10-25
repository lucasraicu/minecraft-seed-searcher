"""Matched finite personal/query overlap for one vs two catalog children."""
import concurrent.futures,json,os,re,signal,statistics,subprocess,sys,time
from pathlib import Path
from urllib.request import Request,urlopen
from run_D import BASE,HERE,PYTHON,env,SEEDS

def stop(p):
 if p is not None and p.poll() is None:
  os.killpg(p.pid,signal.SIGTERM)
  try:p.wait(timeout=3)
  except subprocess.TimeoutExpired:os.killpg(p.pid,signal.SIGKILL);p.wait(timeout=3)

def query(port,index,client):
 definitions=json.loads((HERE.parent/'pre-gpu-implementation-2026-10-22/SERVING_AFTER.json').read_text())
 req=dict(definitions['cases'][1 if client==0 else 3]['request'])
 req['rows']=list(req['rows'])+[dict(rule='preferred',kind='structure_count',feature='structure.village',at_least=index+7,importance=3,scope=dict(kind='near_base',radius=1024))]
 start=time.perf_counter()
 wire=Request(f'http://127.0.0.1:{port}/api/catalog/query',data=json.dumps(dict(request=req,page_size=5)).encode(),headers={'Content-Type':'application/json'})
 with urlopen(wire,timeout=10) as response:assert response.status==200;body=json.loads(response.read())
 assert not body['stats']['result_cache_hit']
 return dict(seconds=time.perf_counter()-start,stable={k:v for k,v in body.items() if k not in ('stats','next_cursor')})

def trial(index,workers,port):
 label=f'D-v2-coex-{index}-{workers}';prefix=str(BASE/label);personal=catalog=None
 e=env(workers);e.pop('CATALOG_REPLAY_FOUR',None)
 e.update(CATALOG_FOUR_SEEDS=json.dumps([SEEDS[index%4],SEEDS[(index+1)%4]]),CATALOG_COEX_PREFIX=prefix,CATALOG_MULTI_COEX='1')
 try:
  with (BASE/(label+'-personal.log')).open('wb') as log:
   personal=subprocess.Popen([PYTHON,str(HERE/'coexistence.py'),'personal',str(index),f'Dv2-{workers}',prefix],env=e,stdout=log,stderr=log,start_new_session=True)
  with (BASE/(label+'-catalog.log')).open('wb') as log:
   catalog=subprocess.Popen([PYTHON,str(HERE/'continuous.py'),'campaign','--label',label],env=e,stdout=log,stderr=log,start_new_session=True)
  until=time.monotonic()+30
  while not (Path(prefix+'-personal-ready').exists() and list(BASE.glob(label+'-*-catalog-ready'))):
   assert personal.poll() is None and catalog.poll() is None,'Overlap preflight child failed'
   if time.monotonic()>until:raise TimeoutError('Overlap barrier')
   time.sleep(.02)
  with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
   queries=[pool.submit(query,port,index,client) for client in range(2)]
   Path(prefix+'-go').write_text('go')
   personal.wait(timeout=20);assert personal.returncode==0
   q=[f.result() for f in queries]
  catalog.wait(timeout=80);assert catalog.returncode==0
  row=json.loads(Path(prefix+'-personal.json').read_text());lo,hi=row['interval']
  batches=[b for p in BASE.glob(label+'-*-native-batches.json') for b in json.loads(p.read_text())]
  overlap=sum(max(0,min(hi,end)-max(lo,start)) for start,end,_ in batches)
  assert overlap>0,'No actual native overlap'
  row.update(workers=workers,queries=q,native_overlap_seconds=overlap)
  print(json.dumps(dict(trial=index,workers=workers,rate=row['input_seeds_per_second'],native_overlap=overlap)),flush=True)
  return row
 finally:stop(personal);stop(catalog)

def main():
 server=None;rows=[]
 try:
  logpath=BASE/'D-private-server.log'
  with logpath.open('wb') as log:server=subprocess.Popen([PYTHON,str(HERE/'D_controls.py'),'server'],env=env(1),stdout=log,stderr=log,start_new_session=True)
  until=time.monotonic()+10;port=None
  while time.monotonic()<until:
   assert server.poll() is None
   m=re.search(r'http://127.0.0.1:(\d+)',logpath.read_text())
   if m:port=int(m.group(1));break
   time.sleep(.05)
  assert port
  for i in range(3):
   pair=[trial(i,w,port) for w in ((1,2) if i%2==0 else (2,1))]
   assert pair[0]['fingerprint']==pair[1]['fingerprint']
   for a,b in zip(pair[0]['queries'],pair[1]['queries']):assert a['stable']==b['stable']
   rows+=pair
  rates={str(w):statistics.median(r['input_seeds_per_second'] for r in rows if r['workers']==w) for w in (1,2)}
  qs={str(w):sorted(q['seconds'] for r in rows if r['workers']==w for q in r['queries']) for w in (1,2)}
  p95={k:v[-1] for k,v in qs.items()}
  result=dict(status='MEASURED',rates=rates,additional_personal_loss_percent=100*(1-rates['2']/rates['1']),query_p95=p95,query_p95_regression_percent=100*(p95['2']/p95['1']-1),rows=rows)
  (BASE/'D_CONTROLS.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({k:v for k,v in result.items() if k!='rows'}))
 finally:stop(server)

def install_cache_control():
 sys.path.insert(0,str(BASE/'after-A/src'))
 from seed_search.catalog.service import CatalogService
 original=CatalogService.query
 def miss(self,body):
  with self.cache_lock:self.result_cache.clear();self.result_size=0
  return original(self,body)
 CatalogService.query=miss

if len(sys.argv)>1 and sys.argv[1]=='server':install_cache_control()

if __name__=='__main__':
 if len(sys.argv)>1 and sys.argv[1]=='server':
  from coexistence import server
  server()
 else:main()
