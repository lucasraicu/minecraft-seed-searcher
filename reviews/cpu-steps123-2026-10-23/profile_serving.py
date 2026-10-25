"""Counter-only complete guarded miss, against a private copied catalog."""
import importlib.util
import json
import os
from pathlib import Path
import sys
import time

BASE = Path('/Users/lucasraicu/Downloads/minecraft-cpu-steps123-20261023')
source = Path(os.environ.get('CPU_SOURCE', str(BASE/'reference')))
sys.path.insert(0, str(source/'src'))
from seed_search.catalog.service import CatalogService
from seed_search.catalog.store import AutomationStore


def main():
    instrument = Path('/Users/lucasraicu/.local/share/antigravity-worker-mcp/pre-gpu-readiness-approved-20261022/instrument.py')
    spec = importlib.util.spec_from_file_location('cpu_instrument', instrument)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    cases = json.loads((Path('/Users/lucasraicu/Downloads/minecraft-seed-searcher')/
        'reviews/pre-gpu-implementation-2026-10-22/SERVING_AFTER.json').read_text())['cases']
    service = CatalogService(BASE/'catalog-copy', secret=b'cpu-steps123-serving-secret')
    store = AutomationStore(service.root)
    t0 = time.perf_counter(); service._query_snapshot(store, store._binding()['snapshot_id'])
    startup = time.perf_counter()-t0
    case = next(c for c in cases if c['name']=='broad-recommended')
    trials=[]
    for mode in ('first_use','warm_projection'):
        with service.cache_lock:service.result_cache.clear();service.result_size=0
        probe = mod.Probe(); probe.start(); t0 = time.perf_counter()
        try: response = service.query(dict(request=case['request'], page_size=50))
        finally: elapsed = time.perf_counter()-t0; counters = probe.stop()
        assert not response['stats']['result_cache_hit']
        trials.append(dict(mode=mode,seconds=elapsed,counters=counters))
    report = dict(source=str(source), context_seconds=startup, trials=trials,
        query_seconds=elapsed,counters=counters,
        cache_bytes=service.cache_size, cache_limit=service.cache_bytes,
        packed_cache_bytes=sum(size for key,(_,size) in service.cache.items() if key[0]=='verified-packed-projection-v1'),
        cache_types=sorted(set(key[0] for key in service.cache)),
        matched_worlds=response['matched_worlds'], results=len(response['results']),
        scope='Counter-only current broad miss; nested counters not additive; warm filesystem, primed manifest')
    service.close()
    (BASE/('SERVING_PROFILE_'+source.name+'.json')).write_text(json.dumps(report, indent=2)+'\n')
    print(json.dumps(report), flush=True)


if __name__ == '__main__': main()
