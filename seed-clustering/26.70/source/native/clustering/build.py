"""Build the standalone clustering extension into build/clustering/ext-<digest>/.

Run from source/: .venv/bin/python -I native/clustering/build.py
Touches no shared native file, no packaged extension and no other build directory.
"""
import argparse
import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE = ROOT / 'native' / 'clustering'
VENDOR = ROOT / 'vendor' / 'cubiomes-bedrock'
BUILD_ROOT = ROOT / 'build' / 'clustering'
UNITS = ['noise', 'biomes', 'layers', 'biomenoise', 'cave', 'generator', 'finders', 'util', 'quadbase', 'mt']
FLAGS = ['-O3', '-std=c11', '-fwrapv']


def inputs():
    paths = [*sorted(HERE.glob('*.c')), *sorted(HERE.glob('*.h')), HERE / 'build.py',
             *sorted(VENDOR.glob('*.c')), *sorted(VENDOR.glob('*.h')), *sorted(VENDOR.glob('tables/*.h'))]
    return {str(p.relative_to(ROOT)): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}


def source_digest(hashes=None):
    hashes = inputs() if hashes is None else hashes
    return hashlib.sha256(json.dumps(hashes, sort_keys=True).encode()).hexdigest()


def build(force=False):
    from cffi import FFI
    hashes = inputs()
    digest = source_digest(hashes)
    final = BUILD_ROOT / f'ext-{digest[:16]}'
    if final.exists() and not force:
        return json.loads((final / 'identity.json').read_text())
    BUILD_ROOT.mkdir(parents=True, exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix='.building-', dir=BUILD_ROOT))
    started = time.perf_counter()
    try:
        ffi = FFI()
        header = (HERE / 'cl.h').read_text()
        ffi.cdef('\n'.join(line for line in header.splitlines() if not line.startswith('#')))
        flags = FLAGS + [f'-DCL_SOURCE_DIGEST="{digest}"']
        ffi.set_source('_clustering', '#include "cl.h"',
                       sources=[str(HERE / 'cl_core.c'), str(HERE / 'cl_avx2.c')] + [str(VENDOR / f'{u}.c') for u in UNITS],
                       include_dirs=[str(HERE), str(VENDOR)], extra_compile_args=flags, libraries=['m'])
        previous = os.environ.get('ARCHFLAGS')
        os.environ['ARCHFLAGS'] = '-arch ' + platform.machine()
        try:
            extension = Path(ffi.compile(tmpdir=str(work), verbose=False))
        finally:
            if previous is None:
                os.environ.pop('ARCHFLAGS', None)
            else:
                os.environ['ARCHFLAGS'] = previous
        probe = subprocess.run([sys.executable, '-I', '-c',
                                'import importlib.util,sys;s=importlib.util.spec_from_file_location("_clustering",sys.argv[1]);'
                                'm=importlib.util.module_from_spec(s);s.loader.exec_module(m);'
                                'print(m.lib.cl_abi_version(),m.ffi.string(m.lib.cl_build_info()).decode(),m.lib.cl_features())',
                                str(extension)], check=True, capture_output=True, text=True).stdout.split(' ', 1)
        abi, rest = int(probe[0]), probe[1].rsplit(' ', 1)
        info, features = json.loads(rest[0]), int(rest[1])
        if abi != 1 or info['source_digest'] != digest:
            raise RuntimeError(f'Built extension reports ABI {abi} and digest {info["source_digest"]}')
        compiler = subprocess.run([os.environ.get('CC', 'cc'), '--version'], capture_output=True, text=True).stdout.splitlines()[0]
        for leftover in work.glob('*.o'):
            leftover.unlink()
        identity = {'kind': 'clustering-native', 'abi': abi, 'source_digest': digest, 'inputs': hashes,
                    'extension': extension.name, 'extension_sha256': hashlib.sha256(extension.read_bytes()).hexdigest(),
                    'flags': flags, 'avx2': 'function-level target attribute in cl_avx2.c; runtime CPUID/XGETBV gate',
                    'features_at_build': features, 'compiler': compiler, 'arch': platform.machine(),
                    'python': sys.version.split()[0], 'placement_model': 'MC_26_50',
                    'build_seconds': round(time.perf_counter() - started, 3)}
        (work / 'identity.json').write_text(json.dumps(identity, indent=2, sort_keys=True) + '\n')
        if final.exists():
            shutil.rmtree(final)
        work.rename(final)
        return identity
    finally:
        if work.exists():
            shutil.rmtree(work)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--force', action='store_true', help='rebuild even if this source digest is already built')
    a = p.parse_args()
    identity = build(a.force)
    print(json.dumps({k: identity[k] for k in ('source_digest', 'extension', 'extension_sha256', 'features_at_build')}))


if __name__ == '__main__':
    main()
