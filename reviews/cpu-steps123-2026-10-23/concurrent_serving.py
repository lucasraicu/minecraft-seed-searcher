"""Bounded simultaneous misses through the real two-worker HTTP service."""
import sys
from pathlib import Path
if '--source' in sys.argv:
    source=Path(sys.argv[sys.argv.index('--source')+1]);sys.path[:0]=[str(source/'src'),str(source)]
# Reuse only benchmark result-cache control, not application behavior.
import serving_trial
import argparse,json,threading,time
from concurrent.futures import ThreadPoolExecutor
from urllib.request import Request,urlopen


def main():
    from seed_search.catalog.service import CatalogService
    from seed_search.catalog.http_server import SmallBoundedHTTPServer,make_handler
    p=argparse.ArgumentParser();p.add_argument('--source');p.add_argument('--root');p.add_argument('--clear-token',type=Path);p.add_argument('--output',type=Path);a=p.parse_args()
    definitions=json.loads(Path('reviews/pre-gpu-implementation-2026-10-22/SERVING_AFTER.json').read_text())
    case=next(c for c in definitions['cases'] if c['name']=='broad-recommended')
    body=dict(request=case['request'],page_size=50)
    a.clear_token.write_text('prepare')
    service=CatalogService(a.root,secret=b'concurrent-serving',query_processes=2)
    server=SmallBoundedHTTPServer(('127.0.0.1',0),make_handler(service))
    thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
    def pair():
        barrier=threading.Barrier(2)
        def call(_):
            barrier.wait(timeout=3);start=time.perf_counter()
            req=Request(f'http://127.0.0.1:{server.server_port}/api/catalog/query',data=json.dumps(body).encode(),headers={'Content-Type':'application/json'})
            with urlopen(req,timeout=12) as r:
                assert r.status==200;result=json.loads(r.read())
            seconds=time.perf_counter()-start
            assert not result['stats']['result_cache_hit'] and seconds<10
            return seconds,result
        with ThreadPoolExecutor(max_workers=2) as pool:return list(pool.map(call,range(2)))
    receipt=dict(status='RUNNING')
    try:
        cold=pair();a.clear_token.write_text('warm');warm=pair()
        stable=lambda result:{k:v for k,v in result.items() if k not in ('stats','next_cursor')}
        oracle=json.loads(Path('/Users/lucasraicu/Downloads/minecraft-cpu-steps123-20261023/serving-before-0.json').read_text())
        oracle=next(c for c in oracle['direct'] if c['name']==case['name'])['warm']['stable']
        # First50 only; complete ordered pagination independently covered by all matrix arms.
        expected=dict(oracle,results=oracle['results'][:50])
        for _,result in cold+warm:assert stable(result)==expected
        receipt.update(status='PASS',case=case['name'],cold_seconds=[x[0] for x in cold],warm_miss_seconds=[x[0] for x in warm],all_result_cache_misses=True,query_seconds=service.query_seconds,startup_seconds=service.query_workers.startup_seconds_actual)
    finally:
        server.shutdown();server.server_close();thread.join(timeout=2);service.close()
        a.output.write_text(json.dumps(receipt,indent=2)+'\n');print(json.dumps(receipt),flush=True)

if __name__=='__main__':main()
