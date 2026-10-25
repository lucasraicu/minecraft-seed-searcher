"""Private benchmark counters, using the host SDK's rusage_info_v2 ABI."""
import ctypes,os,struct,time
from contextlib import contextmanager

def disk_io():
    # macOS sys/resource.h: 16-byte UUID followed by 18 uint64_t fields;
    # fields 16/17 are ri_diskio_bytesread / ri_diskio_byteswritten.
    buf=ctypes.create_string_buffer(16+18*8)
    lib=ctypes.CDLL('/usr/lib/libproc.dylib',use_errno=True)
    fn=lib.proc_pid_rusage
    fn.argtypes=[ctypes.c_int,ctypes.c_int,ctypes.c_void_p];fn.restype=ctypes.c_int
    if fn(os.getpid(),2,ctypes.byref(buf)):
        raise OSError(ctypes.get_errno(),'proc_pid_rusage failed')
    read,written=struct.unpack_from('=QQ',buf,16+16*8)
    return dict(read_bytes=read,written_bytes=written)

@contextmanager
def measure(*,checkpoints=False):
    before=disk_io();cpu=time.process_time();wall=time.perf_counter()
    stats=dict(fsync_calls=0,fsync_seconds=0.,fsync_scope='Python os.fsync calls; SQLite internal syncs are not intercepted')
    original=os.fsync
    def sync(fd):
        start=time.perf_counter()
        try:return original(fd)
        finally:
            stats['fsync_calls']+=1;stats['fsync_seconds']+=time.perf_counter()-start
    os.fsync=sync
    writer=None
    if checkpoints:
        from seed_search.catalog.checkpoint_store import Writer
        writer=Writer;original_commit=writer.commit
        stats.update(checkpoint_calls=0,checkpoint_seconds=0.,checkpoint_cpu_seconds=0.)
        def commit(self,*a,**kw):
            start=time.perf_counter();cpu_start=time.process_time()
            try:return original_commit(self,*a,**kw)
            finally:
                stats['checkpoint_calls']+=1
                stats['checkpoint_seconds']+=time.perf_counter()-start
                stats['checkpoint_cpu_seconds']+=time.process_time()-cpu_start
        writer.commit=commit
    try:yield stats
    finally:
        if writer is not None:writer.commit=original_commit
        os.fsync=original;after=disk_io()
        stats.update(cpu_seconds=time.process_time()-cpu,wall_seconds=time.perf_counter()-wall,
            disk_io_delta={k:after[k]-before[k] for k in after},
            io_scope='macOS per-process disk I/O delta, not application payload or filesystem allocation')
