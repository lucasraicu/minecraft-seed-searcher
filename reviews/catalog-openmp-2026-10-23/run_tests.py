import json,sys,time,signal,os
from pathlib import Path
SOURCE=Path(sys.argv[1]);sys.path[:0]=[str(SOURCE/'src'),str(SOURCE)]
os.environ['CATALOG_TEST_SOURCE']=str(SOURCE)
os.environ['PYTHONPATH']=str(SOURCE/'src')
os.environ['KMP_BLOCKTIME']='0'
os.environ['OMP_MAX_ACTIVE_LEVELS']='1'
if __name__=='__main__':
 import pytest
 signal.alarm(240);start=time.perf_counter()
 names=['tests/catalog/test_native_execution.py','tests/catalog/test_cpu_accelerators.py','tests/catalog/test_automation_runtime.py','tests/catalog/test_versioned_derivation.py','tests/catalog/test_harvest_process_recovery.py','tests/catalog/test_refinement_queue.py','tests/catalog/test_accuracy_refinement.py','tests/catalog/test_biome_expansion_v3.py','tests/test_master_native.py','tests/test_native_runtime_guard.py']
 args=['-q',*[str(SOURCE/n) for n in names],str(Path(__file__).parent/'test_logical_trace.py')]
 code=pytest.main(args)
 Path(sys.argv[2]).write_text(json.dumps(dict(status='PASS' if code==0 else 'FAILED',exit=int(code),seconds=time.perf_counter()-start,source=str(SOURCE),files=names),indent=2)+'\n')
 raise SystemExit(code)
