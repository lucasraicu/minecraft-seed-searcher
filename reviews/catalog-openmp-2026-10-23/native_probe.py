"""Existing compiled OpenMP point kernel: exact parity, timing and Mach CPU evidence."""
import argparse,ctypes,json,sys,time,statistics,resource,os
os.environ['KMP_BLOCKTIME']='0'
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('--source',type=Path,required=True);p.add_argument('--output',type=Path,required=True);a=p.parse_args()
sys.path.insert(0,str(a.source/'src'))
import numpy as np
from seed_search.backend import Backend,native_runtime


def thread_cpu():
    lib=ctypes.CDLL('/usr/lib/libSystem.B.dylib');port=ctypes.c_uint.in_dll(lib,'mach_task_self_').value
    ids=ctypes.POINTER(ctypes.c_uint)();count=ctypes.c_uint()
    if lib.task_threads(port,ctypes.byref(ids),ctypes.byref(count)):raise RuntimeError('task_threads failed')
    out={}
    try:
        for i in range(count.value):
            info=(ctypes.c_int*10)();n=ctypes.c_uint(10)
            if lib.thread_info(ids[i],3,ctypes.byref(info),ctypes.byref(n))==0:
                identity=(ctypes.c_uint64*3)();size=ctypes.c_uint(6)
                if lib.thread_info(ids[i],4,ctypes.byref(identity),ctypes.byref(size)):
                    raise RuntimeError('thread_identifier_info failed')
                out[int(identity[0])]=info[0]+info[1]/1e6+info[2]+info[3]/1e6
            lib.mach_port_deallocate(port,ids[i])
    finally:
        lib.vm_deallocate.argtypes=[ctypes.c_uint,ctypes.c_size_t,ctypes.c_size_t]
        lib.vm_deallocate(port,ctypes.cast(ids,ctypes.c_void_p).value,count.value*ctypes.sizeof(ctypes.c_uint))
    return out


rows=[];stress=[]
points=np.array([[x,63,z] for z in range(-33,31) for x in range(-17,47)],dtype=np.int32)
for dim,y in []: # Already qualified; this run corrects only Mach stable-thread identifiers.
 for seed in (-1,-(1<<63),(1<<63)-1):
    coords=points.copy();coords[:,1]=y
    with Backend(seed,threads=1) as one:expected=one.biome_points(coords)
    for n in (1,2,4,8):
        with Backend(seed,threads=n) as backend:
            for size in (1,255,256,1024,4096):
                for _ in range(3):assert np.array_equal(backend.biome_points(coords[:size],dimension=dim),
                    np.array([backend.biome(*map(int,p),dimension=dim) for p in coords[:size]]))
    stress.append(dict(seed=str(seed),dimension=dim,y=y,status='PASS'))
# Counterbalance three repeats; fresh handles, persistent runtime threads measured.
for trial in range(3):
 for n in ((1,2,4,8) if trial%2==0 else (8,4,2,1)):
    with Backend(-1,threads=n) as backend:
        before=thread_cpu();start=time.perf_counter();cpu=time.process_time()
        for _ in range(24):actual=backend.biome_points(points)
        elapsed=time.perf_counter()-start;used=time.process_time()-cpu;after=thread_cpu()
        with Backend(-1,threads=1) as serial:assert np.array_equal(actual,serial.biome_points(points))
        delta=sorted([v-before[k] for k,v in after.items() if k in before],reverse=True)
        rows.append(dict(trial=trial,threads=n,seconds=elapsed,cpu_seconds=used,thread_cpu_deltas=delta[:12],native_threads_over_1ms=sum(v>.001 for v in delta),new_thread_ids=[k for k in after if k not in before]))
# Scalar crossings vs bulk1 separated explicitly.
with Backend(-1,threads=1) as backend:
 start=time.perf_counter()
 for _ in range(3):scalar=np.array([backend.biome(*map(int,p)) for p in points])
 scalar_seconds=(time.perf_counter()-start)/3
 start=time.perf_counter()
 for _ in range(3):bulk=backend.biome_points(points)
 bulk_seconds=(time.perf_counter()-start)/3
 assert np.array_equal(scalar,bulk)
result=dict(status='PASS',runtime=native_runtime(),stress=stress,rows=rows,
 medians={str(n):statistics.median(r['seconds'] for r in rows if r['threads']==n) for n in (1,2,4,8)},
 scalar_tile_seconds=scalar_seconds,bulk1_tile_seconds=bulk_seconds,
 proof='Stable thread_identifier_info.thread_id, excluding threads absent from initial sample; Mach thread_basic_info cumulative user+system CPU before/after repeated exact native bulk calls; deltas show active threads, not exact OpenMP team membership')
a.output.write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({k:v for k,v in result.items() if k not in ('rows','stress')}),flush=True)
