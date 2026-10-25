#!/usr/bin/env python3
"""Read-only Linux inventory. Print bounded JSON; never install or change settings."""
import json
import os
import platform
import selectors
import shutil
import signal
import subprocess
import time
from pathlib import Path


def run_command(argv, deadline, *, seconds=5, output_limit=16384):
    result={'argv':argv}
    if time.monotonic()>=deadline:return dict(result,status='budget_exhausted')
    if shutil.which(argv[0]) is None:return dict(result,status='missing_tool')
    output=bytearray();limit=min(deadline,time.monotonic()+seconds)
    try:
        process=subprocess.Popen(argv,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,shell=False,start_new_session=True)
    except OSError as error:return dict(result,status='launch_error',error=str(error))
    try:
        with selectors.DefaultSelector() as selector:
            selector.register(process.stdout,selectors.EVENT_READ)
            while True:
                remaining=limit-time.monotonic()
                if remaining<=0:
                    result['status']='timeout';break
                if not selector.select(remaining):continue
                block=os.read(process.stdout.fileno(),min(4096,output_limit-len(output)+1))
                if not block:
                    code=process.wait(timeout=max(0.001,limit-time.monotonic()))
                    result.update(status='ok' if code==0 else 'nonzero_exit',returncode=code);break
                output.extend(block)
                if len(output)>output_limit:
                    result['status']='output_limit';break
    except subprocess.TimeoutExpired:result['status']='timeout'
    finally:
        # Only this command's new process group is owned by the inventory.
        try:os.killpg(process.pid,signal.SIGKILL)
        except ProcessLookupError:pass
        process.wait(timeout=1)
        process.stdout.close()
    return dict(result,output=bytes(output[:output_limit]).decode('utf-8',errors='replace'))


def main():
    started=time.monotonic();deadline=started+60
    result=dict(revision='gpu-host-inventory-v1',timestamp_epoch=int(time.time()),
        system=platform.system(),release=platform.release(),machine=platform.machine())
    if result['system']!='Linux':
        print(json.dumps(dict(result,status='unsupported_platform')));return 1
    os_release=Path('/etc/os-release')
    try:
        with os_release.open('rb') as source:raw=source.read(16385)
        result['os_release']=dict(status='ok' if len(raw)<=16384 else 'output_limit',text=raw[:16384].decode('utf-8',errors='replace'))
    except OSError as error:result['os_release']=dict(status='read_error',error=str(error))
    commands=[['lscpu','--json'],['numactl','--hardware'],['free','--bytes'],
        ['lsblk','--json','--bytes','--output','NAME,TYPE,SIZE,MODEL,MOUNTPOINTS'],['df','-B1','/'],
        ['nvidia-smi','--query-gpu=index,name,uuid,memory.total,driver_version,pci.bus_id','--format=csv,noheader'],
        ['nvidia-smi','topo','-m'],['lspci','-nn'],['nvcc','--version']]
    result['commands']=[run_command(argv,deadline) for argv in commands]
    result['elapsed_seconds']=time.monotonic()-started
    result['status']='collected' if result['os_release']['status']=='ok' and all(r['status']=='ok' for r in result['commands']) else 'incomplete'
    print(json.dumps(result,indent=2))
    return 0 if result['status']=='collected' else 1


if __name__=='__main__':raise SystemExit(main())
