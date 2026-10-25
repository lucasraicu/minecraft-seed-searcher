"""Complete guarded HTTP comparison, including cold caches and concurrent misses."""
import concurrent.futures,json,os,sys,threading,time
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.error import HTTPError
BASE=Path('/Users/lucasraicu/Downloads/minecraft-catalog-next-20261024')
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(BASE/'after-C/src'))

def main():
 startup=time.perf_counter()
 from seed_search.catalog.service import CatalogService
 from seed_search.catalog.http_server import SmallBoundedHTTPServer,make_handler
 from seed_search.catalog.store import AutomationStore
 from index_experiment import install
 arm=sys.argv[1];index=install(arm) if arm!='baseline' else None
 definitions=json.loads((HERE.parent/'pre-gpu-implementation-2026-10-22/SERVING_AFTER.json').read_text())['cases'][1:]
 root=BASE/'E-catalog'
 service=CatalogService(root,secret=b'catalog-next-index-study');server=None;thread=None
 receipt=dict(arm=arm,status='RUNNING',startup_seconds=time.perf_counter()-startup,queries=[])
 writer_stop=threading.Event();writer_rows=[];writer_error=[]
 def ingress():
  import sqlite3
  from seed_search.catalog.registry import canonical_json
  entries=AutomationStore(root).snapshot()['worlds']
  try:
   with sqlite3.connect(root/'harvest.sqlite',timeout=2) as db:
    db.execute('PRAGMA journal_mode=WAL');db.execute('PRAGMA synchronous=FULL')
    db.execute('CREATE TABLE IF NOT EXISTS index_study_ingress(id TEXT PRIMARY KEY,payload BLOB NOT NULL)');db.commit()
    i=0
    while not writer_stop.is_set():
     e=entries[i%len(entries)];raw=canonical_json(e);start=time.perf_counter()
     with db:db.execute('INSERT OR REPLACE INTO index_study_ingress VALUES(?,?)',(e['world_id'],raw))
     writer_rows.append(dict(start=start,end=time.perf_counter(),bytes=len(raw)));i+=1
     writer_stop.wait(.05)
  except BaseException as error:writer_error.append(str(error))
 writer=threading.Thread(target=ingress,daemon=True);writer.start()
 try:
  server=SmallBoundedHTTPServer(('127.0.0.1',0),make_handler(service));thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
  def call(body):
   request=Request(f'http://127.0.0.1:{server.server_port}/api/catalog/query',data=json.dumps(body).encode(),headers={'Content-Type':'application/json'})
   before=time.perf_counter()
   with urlopen(request,timeout=12) as response:assert response.status==200;value=json.loads(response.read())
   return value,time.perf_counter()-before
  def pages(body):
   value,first=call(body);all_results=list(value['results']);cursor=value.get('next_cursor');elapsed=first;count=1
   stable={k:v for k,v in value.items() if k not in ('stats','next_cursor')}
   while cursor:
    page,t=call(dict(body,cursor=cursor));elapsed+=t;all_results+=page['results'];cursor=page.get('next_cursor');count+=1;assert count<100
   stable['results']=all_results
   return dict(first_seconds=first,all_pages_seconds=elapsed,pages=count,cache_hit=value['stats']['result_cache_hit'],stable=stable)
  cold_started=time.perf_counter()
  try:
   cold_process=pages(dict(request=definitions[0]['request'],page_size=50))
   receipt['cold_process']=dict(status='PASS',seconds=time.perf_counter()-cold_started,first_seconds=cold_process['first_seconds'])
  except HTTPError as error:
   receipt['cold_process']=dict(status='FAILED',http_status=error.code,seconds=time.perf_counter()-cold_started,error=json.loads(error.read()))
  store=AutomationStore(root);sid=store._binding()['snapshot_id']
  prime=time.perf_counter();service._query_snapshot(store,sid);receipt['context_prime_seconds']=time.perf_counter()-prime
  for c in definitions:
   with service.cache_lock:
    # Keep the already verified snapshot context, as the deployed query-worker
    # startup does. Account for it above, not in a claimed cold request.
    for k in list(service.cache):
     if not (isinstance(k,tuple) and k[0]=='verified-query-snapshot'):
      removed=service.cache.pop(k);service.cache_size-=removed[1]
    service.result_cache.clear();service.result_size=0
   body=dict(request=c['request'],page_size=50);cold=pages(body)
   with service.cache_lock:service.result_cache.clear();service.result_size=0
   warm=pages(body);hit=pages(body)
   assert not cold['cache_hit'] and not warm['cache_hit'] and hit['cache_hit']
   assert cold['stable']==warm['stable']==hit['stable']
   receipt['queries'].append(dict(name=c['name'],cold=cold,warm=warm,hit_seconds=hit['first_seconds']))
  # Real concurrent cold result misses, pinned immutable corpus, same scorer.
  with service.cache_lock:service.result_cache.clear();service.result_size=0
  with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
   futures=[pool.submit(pages,dict(request=c['request'],page_size=50)) for c in definitions[1:3]]
   receipt['concurrent']=[f.result() for f in futures]
  receipt['status']='PASS'
  if index:receipt.update(index_calls=index.calls,index_misses=index.misses,index_candidate_seconds=index.candidate_seconds,index_bytes=sum(r['bytes'] for r in index.meta['files'].values()))
 finally:
  writer_stop.set();writer.join(timeout=3);assert not writer.is_alive() and not writer_error,writer_error
  if server:server.shutdown();server.server_close();thread.join(timeout=2)
  service.close();receipt['concurrent_ingress']=dict(scope='Validated immutable entry metadata replay into separate experimental table in private harvest DB; not native enrichment/discovery',commits=len(writer_rows),payload_bytes=sum(r['bytes'] for r in writer_rows),maximum_transaction_seconds=max((r['end']-r['start'] for r in writer_rows),default=0),intervals=writer_rows)
  (BASE/f'E-http-v2-{arm}.json').write_text(json.dumps(receipt,indent=2)+'\n')
 print(json.dumps({k:v for k,v in receipt.items() if k not in ('queries','concurrent')}),flush=True)

if __name__=='__main__':main()
