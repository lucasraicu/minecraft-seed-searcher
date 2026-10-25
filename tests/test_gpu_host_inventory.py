import importlib.util
import sys
import time
from pathlib import Path

path=Path(__file__).resolve().parents[1]/'docs/gpu/host_inventory.py'
spec=importlib.util.spec_from_file_location('gpu_host_inventory',path)
inventory=importlib.util.module_from_spec(spec);spec.loader.exec_module(inventory)


def test_inventory_limits_output_and_terminates_owned_command():
    started=time.monotonic()
    result=inventory.run_command([sys.executable,'-c','import os,time;os.write(1,b"x"*1000000);time.sleep(10)'],started+3,output_limit=128)
    assert result['status']=='output_limit' and len(result['output'])==128
    assert time.monotonic()-started<3


def test_inventory_timeout_nonzero_missing_and_exhausted_budget():
    started=time.monotonic()
    result=inventory.run_command([sys.executable,'-c','import time;time.sleep(10)'],started+3,seconds=.1)
    assert result['status']=='timeout' and time.monotonic()-started<3
    result=inventory.run_command([sys.executable,'-c','raise SystemExit(7)'],time.monotonic()+3)
    assert result['status']=='nonzero_exit' and result['returncode']==7
    assert inventory.run_command(['seed-search-inventory-tool-does-not-exist'],time.monotonic()+3)['status']=='missing_tool'
    assert inventory.run_command([sys.executable],time.monotonic()-1)['status']=='budget_exhausted'
