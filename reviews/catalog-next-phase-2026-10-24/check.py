import json,os,sys,time,signal
from pathlib import Path

def main():
    SOURCE=Path(sys.argv[1]);sys.path[:0]=[str(SOURCE/'src'),str(SOURCE)]
    BOOT=Path(__file__).resolve().parent/'test_bootstrap';BOOT.mkdir(exist_ok=True)
    (BOOT/'sitecustomize.py').write_text("import os,sys\np=os.environ.get('CATALOG_TEST_SOURCE')\nif p:sys.path.insert(0,p+'/src')\n")
    os.environ.update(CATALOG_TEST_SOURCE=str(SOURCE),PYTHONPATH=str(BOOT)+os.pathsep+str(SOURCE/'src'),KMP_BLOCKTIME='0',OMP_MAX_ACTIVE_LEVELS='1')
    import pytest
    signal.alarm(115);start=time.perf_counter()
    names=sys.argv[3:] or ['tests/catalog/test_native_execution.py','tests/catalog/test_observation_v2.py','tests/catalog/test_extract.py','tests/catalog/test_harvest.py','tests/catalog/test_harvest_process_recovery.py','tests/catalog/test_refinement_queue.py','tests/catalog/test_accuracy_refinement.py','tests/catalog/test_cpu_accelerators.py','tests/catalog/test_automation_runtime.py','tests/catalog/test_versioned_derivation.py','tests/test_master_native.py','tests/test_native_runtime_guard.py']
    code=pytest.main(['-q',*[str(SOURCE/n) for n in names]])
    Path(sys.argv[2]).write_text(json.dumps(dict(status='PASS' if code==0 else 'FAILED',exit=int(code),seconds=time.perf_counter()-start,source=str(SOURCE),files=names),indent=2)+'\n')
    raise SystemExit(code)

if __name__=='__main__':main()
