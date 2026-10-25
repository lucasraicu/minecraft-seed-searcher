"""Run the affected CPU, guarded-query, HTTP, startup and recovery checks."""
import json,sys,time
from pathlib import Path
source=Path(sys.argv[1]).resolve();sys.path[:0]=[str(source/'src'),str(source)]
import pytest
names='test_cpu_accelerators test_summaries_v3_spatial test_realm_evaluation_fast test_cached_projection test_query_fast test_automation_runtime test_versioned_derivation test_harvest_process_recovery test_accuracy_process_recovery test_biome_expansion_v3 test_automation_query test_guarded_read_views test_query_safety test_query_workers test_catalog_startup test_public_bootstrap test_public_http_boundary test_http_catalog test_result_cache test_packed_v3_projection test_typed_projection test_reserve_v3 test_product_api'.split()
paths=[str(source/'tests/catalog'/(name+'.py')) for name in names]
if __name__=='__main__':
    import signal
    signal.alarm(240)
    started=time.perf_counter();code=pytest.main(['-q',*paths])
    Path(sys.argv[2]).write_text(json.dumps(dict(status='PASS' if code==0 else 'FAILED',exit=int(code),source=str(source),test_files=names,seconds=time.perf_counter()-started),indent=2)+'\n')
    raise SystemExit(code)
