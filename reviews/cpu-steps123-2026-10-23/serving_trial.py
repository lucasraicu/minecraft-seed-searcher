"""Whole guarded service/HTTP paths with controlled result-cache misses.

The file-token hook is benchmark-only and runs in spawned query workers too.
It clears result caches, never projections or source guards; no debug endpoint or
production cache-control operation is introduced.
"""
import argparse
import gc
import json
import os
from pathlib import Path
import sys
import threading
import time
from urllib.request import Request, urlopen

if '--source' in sys.argv:
    SOURCE = Path(sys.argv[sys.argv.index('--source')+1])
    sys.path[:0] = [str(SOURCE/'src'), str(SOURCE)]
if '--clear-token' in sys.argv:
    TOKEN = Path(sys.argv[sys.argv.index('--clear-token')+1])
    from seed_search.catalog.service import CatalogService as _Service
    _original_query = _Service.query
    def _query_with_result_cache_control(self, body):
        token = TOKEN.read_text()
        if getattr(self, '_benchmark_clear_token', None) != token:
            with self.cache_lock:
                self.result_cache.clear(); self.result_size = 0
            self._benchmark_clear_token = token
        return _original_query(self, body)
    _Service.query = _query_with_result_cache_control


def main():
    from seed_search.catalog.service import CatalogService
    from seed_search.catalog.store import AutomationStore
    from seed_search.catalog.http_server import make_handler, SmallBoundedHTTPServer
    from seed_search.catalog.request import validate_request_v3
    from seed_search.catalog.registry import digest
    from seed_search.catalog.products import product_registry_v2
    parser=argparse.ArgumentParser()
    parser.add_argument('--source',type=Path,required=True)
    parser.add_argument('--root',type=Path,required=True)
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--clear-token',type=Path,required=True)
    args=parser.parse_args()
    started=time.perf_counter()
    definitions=json.loads((Path('/Users/lucasraicu/Downloads/minecraft-seed-searcher')/
        'reviews/pre-gpu-implementation-2026-10-22/SERVING_AFTER.json').read_text())
    store=AutomationStore(args.root); sid=store._binding()['snapshot_id']
    manifest=store.snapshot(sid)
    registry=manifest['registry']; policy=manifest['policy_revision']
    del manifest;gc.collect()
    receipt=dict(status='RUNNING',source=str(args.source),snapshot_id=sid,direct=[],http=[],products=[])
    service=None;server=None;thread=None
    def clear_token():
        args.clear_token.write_text(str(time.monotonic_ns()))
    def pages(call, body, decoder):
        t0=time.perf_counter();first=call(body);first_seconds=time.perf_counter()-t0
        records=list(first['results']);cursor=first.get('next_cursor');proofs=[];count=1
        expected_request=None
        if 'request' in body:
            req=validate_request_v3(body['request'],registry=registry,snapshot_id=sid)
            expected_request=digest(req)
            assert first['request_sha256']==expected_request
        while cursor:
            assert count<100
            value=decoder(cursor)
            assert value['snapshot']==sid and value['policy']==policy and value['size']==body.get('page_size',20)
            if expected_request is not None:assert value['request']==expected_request
            else:
                assert value['product']==body['product_id'] and value.get('view','primary')==body.get('view','primary')
            proofs.append({k:v for k,v in value.items() if k!='expires'})
            page=call(dict(body,cursor=cursor))
            assert page['snapshot_id']==sid
            if expected_request is not None:assert page['request_sha256']==expected_request
            records.extend(page['results']);cursor=page.get('next_cursor');count+=1
        stable={k:v for k,v in first.items() if k not in ('stats','next_cursor')}
        stable['results']=records
        return dict(first_seconds=first_seconds,all_pages_seconds=time.perf_counter()-t0,
            pages=count,cache_hit=first.get('stats',{}).get('result_cache_hit'),
            stable=stable,cursor_proofs=proofs)
    def http_call(endpoint,body):
        request=Request(endpoint,data=json.dumps(body).encode(),headers={'Content-Type':'application/json'})
        with urlopen(request,timeout=12) as response:
            assert response.status==200
            wire=response.read((4<<20)+1);assert len(wire)<=4<<20
            return json.loads(wire)
    try:
        clear_token()
        t0=time.perf_counter()
        service=CatalogService(args.root,secret=b'cpu-steps123-serving-secret')
        service._query_snapshot(AutomationStore(args.root),sid)
        receipt['direct_startup_seconds']=time.perf_counter()-t0
        assert receipt['direct_startup_seconds']<5
        for case in definitions['cases']:
            body=dict(request=case['request'],page_size=50)
            with service.cache_lock:service.result_cache.clear();service.result_size=0
            cold=pages(service.query,body,service._decode)
            with service.cache_lock:service.result_cache.clear();service.result_size=0
            warm=pages(service.query,body,service._decode)
            hit=pages(service.query,body,service._decode)
            assert not cold['cache_hit'] and not warm['cache_hit'] and hit['cache_hit']
            assert cold['stable']==warm['stable']==hit['stable']
            assert cold['cursor_proofs']==warm['cursor_proofs']==hit['cursor_proofs']
            receipt['direct'].append(dict(name=case['name'],cold=cold,warm=warm,
                cache_hit_seconds=hit['first_seconds']))
        receipt['cache_size']=service.cache_size;receipt['cache_limit']=service.cache_bytes
        receipt['result_size']=service.result_size;receipt['result_limit']=service.result_bytes
        assert service.cache_size<=service.cache_bytes and service.result_size<=service.result_bytes
        for product in product_registry_v2()['products']:
            if product['availability_status']!='predicted':continue
            for view in ('primary','reserve'):
                body=dict(revision='catalog-product-request-v2',snapshot_id=sid,
                    product_id=product['id'],view=view,page_size=50)
                result=pages(service.product_results,body,service._decode)
                receipt['products'].append(dict(product_id=product['id'],view=view,**result))
        service.close();service=None;gc.collect()
        clear_token()
        t0=time.perf_counter()
        service=CatalogService(args.root,secret=b'cpu-steps123-serving-secret',query_processes=2)
        receipt['pool_startup_seconds']=time.perf_counter()-t0
        assert receipt['pool_startup_seconds']<5
        server=SmallBoundedHTTPServer(('127.0.0.1',0),make_handler(service))
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        endpoint=f'http://127.0.0.1:{server.server_port}/api/catalog/query'
        for case,direct in zip(definitions['cases'],receipt['direct']):
            body=dict(request=case['request'],page_size=50)
            clear_token();cold=pages(lambda b:http_call(endpoint,b),body,service._decode)
            clear_token();warm=pages(lambda b:http_call(endpoint,b),body,service._decode)
            hit=pages(lambda b:http_call(endpoint,b),body,service._decode)
            assert not cold['cache_hit'] and not warm['cache_hit'] and hit['cache_hit']
            assert cold['stable']==warm['stable']==hit['stable']==direct['cold']['stable']
            assert cold['cursor_proofs']==warm['cursor_proofs']==direct['cold']['cursor_proofs']
            receipt['http'].append(dict(name=case['name'],cold=cold,warm=warm,
                cache_hit_seconds=hit['first_seconds']))
        receipt['status']='PASS'
    except Exception as exc:
        receipt.update(status='FAILED',error=f'{type(exc).__name__}: {exc}')
        raise
    finally:
        if server is not None:server.shutdown();server.server_close();thread.join(timeout=2)
        if service is not None:service.close()
        receipt['seconds']=time.perf_counter()-started
        args.output.write_text(json.dumps(receipt,indent=2,allow_nan=False)+'\n')
        print(json.dumps({k:v for k,v in receipt.items() if k not in ('direct','http','products')}),flush=True)


if __name__=='__main__':
    for key in ('OMP_NUM_THREADS','OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','VECLIB_MAXIMUM_THREADS'):
        os.environ[key]='1'
    main()
