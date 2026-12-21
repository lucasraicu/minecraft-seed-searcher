"""Build the standalone Clang shared library for ranked-family scoring into build/ranked/ext-<digest>/.

Run explicitly outside timed paths from source/:
    python3 -I native/ranked/build.py
Does not touch native/clustering/, the packaged evaluator, or any other build directory.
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
HERE = ROOT / 'native' / 'ranked'
VENDOR = ROOT / 'vendor' / 'cubiomes-bedrock'
DEFAULT_BUILD_ROOT = ROOT / 'build' / 'ranked'
UNITS = ['noise', 'biomes', 'layers', 'biomenoise', 'cave', 'generator', 'finders', 'util', 'quadbase', 'mt']
FLAGS = ['-O3', '-std=c11', '-fwrapv', '-fPIC']


def shared_ext():
    return '.dylib' if platform.system() == 'Darwin' else '.so'


def inputs():
    paths = [
        *sorted(HERE.glob('*.c')),
        *sorted(HERE.glob('*.h')),
        HERE / 'build.py',
        *sorted(VENDOR.glob('*.c')),
        *sorted(VENDOR.glob('*.h')),
        *sorted(VENDOR.glob('tables/*.h')),
    ]
    return {str(p.relative_to(ROOT)): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}


def source_digest(hashes=None):
    hashes = inputs() if hashes is None else hashes
    return hashlib.sha256(json.dumps(hashes, sort_keys=True).encode()).hexdigest()


def build(force=False, output_dir=None, build_root=None):
    """Compile the standalone Clang shared library and write identity.json.

    If output_dir is given, writes the built library and identity.json into output_dir
    (created if needed) via an atomic staging directory in output_dir's parent.
    Otherwise writes into <build_root>/ext-<digest[:16]>/ (default build_root: source/build/ranked).
    """
    hashes = inputs()
    digest = source_digest(hashes)
    if output_dir is not None:
        final = Path(output_dir)
        parent = final.parent
        parent.mkdir(parents=True, exist_ok=True)
    else:
        root = Path(build_root) if build_root is not None else DEFAULT_BUILD_ROOT
        root.mkdir(parents=True, exist_ok=True)
        final = root / f'ext-{digest[:16]}'
        parent = root

    id_path = final / 'identity.json'
    if id_path.exists() and not force:
        return json.loads(id_path.read_text())

    work = Path(tempfile.mkdtemp(prefix='.building-', dir=parent))
    started = time.perf_counter()
    try:
        lib_name = 'libranked' + shared_ext()
        lib_path = work / lib_name
        compiler_bin = 'clang'
        own_sources = [HERE / 'ranked_core.c', HERE / 'ranked_avx2.c']
        vendor_sources = [VENDOR / f'{u}.c' for u in UNITS]
        objs = []
        finders_mode = 'vendor-finders'
        finders_obj = work / 'vendor_finders.o'
        finders_src = VENDOR / 'finders.c'
        finders_res = subprocess.run(
            [compiler_bin, *FLAGS, '-I', str(VENDOR), '-c', str(finders_src), '-o', str(finders_obj)],
            capture_output=True,
            text=True,
        )
        if finders_res.returncode == 0:
            objs.append(finders_obj)
        elif platform.system() != 'Darwin' or 'expected expression' not in finders_res.stderr:
            raise RuntimeError(finders_res.stderr)
        else:
            # Older pre-C23 Apple Clang rejects declarations after case labels in vendor/finders.c.
            finders_mode = 'inline-MC_26_50-config'

        extra_own = ['-DRANK_INLINE_STRUCT_CONFIG=1'] if finders_mode != 'vendor-finders' else []
        for src in own_sources:
            obj = work / f'{src.stem}.o'
            cmd = [
                compiler_bin,
                *FLAGS,
                '-Wall',
                '-Wextra',
                *extra_own,
                f'-DRANK_SOURCE_DIGEST="{digest}"',
                '-I', str(HERE),
                '-I', str(VENDOR),
                '-c', str(src),
                '-o', str(obj),
            ]
            res = subprocess.run(cmd, capture_output=True, text=True)
            if res.returncode != 0:
                raise RuntimeError(f'clang compile failed for {src.name} ({res.returncode}):\n{res.stderr}\n{res.stdout}')
            objs.append(obj)

        for src in vendor_sources:
            if src.name == 'finders.c':
                continue
            obj = work / f'vendor_{src.stem}.o'
            cmd = [
                compiler_bin,
                *FLAGS,
                '-I', str(VENDOR),
                '-c', str(src),
                '-o', str(obj),
            ]
            res = subprocess.run(cmd, capture_output=True, text=True)
            if res.returncode != 0:
                raise RuntimeError(f'clang compile failed for {src.name} ({res.returncode}):\n{res.stderr}\n{res.stdout}')
            objs.append(obj)

        link_cmd = [
            compiler_bin,
            '-shared',
            '-pthread',
            *[str(o) for o in objs],
            '-lm',
            '-o', str(lib_path),
        ]
        res = subprocess.run(link_cmd, capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f'clang link failed ({res.returncode}):\n{res.stderr}\n{res.stdout}')
        for o in objs:
            o.unlink()

        probe_code = (
            'import ctypes, json, sys;'
            'lib = ctypes.CDLL(sys.argv[1]);'
            'lib.rank_abi_version.restype = ctypes.c_int;'
            'lib.rank_features.restype = ctypes.c_int;'
            'lib.rank_build_info.restype = ctypes.c_char_p;'
            'print(lib.rank_abi_version(), lib.rank_build_info().decode(), lib.rank_features())'
        )
        probe = subprocess.run(
            [sys.executable, '-I', '-c', probe_code, str(lib_path)],
            check=True,
            capture_output=True,
            text=True,
        ).stdout.split(' ', 1)
        abi = int(probe[0])
        rest = probe[1].rsplit(' ', 1)
        info = json.loads(rest[0])
        features = int(rest[1])
        if abi != 1 or info['source_digest'] != digest:
            raise RuntimeError(f'Built library reports ABI {abi} and digest {info["source_digest"]}')

        compiler_ver = subprocess.run(
            [compiler_bin, '--version'], capture_output=True, text=True, check=True
        ).stdout.splitlines()[0]
        lib_sha256 = hashlib.sha256(lib_path.read_bytes()).hexdigest()
        identity = {
            'kind': 'ranked-native',
            'abi': abi,
            'source_digest': digest,
            'inputs': hashes,
            'library': lib_name,
            'library_sha256': lib_sha256,
            'flags': [*FLAGS, '-shared', '-pthread', '-lm'],
            'avx2': 'function-level target attribute in ranked_avx2.c; runtime CPUID/XGETBV gate',
            'threading': 'pthread work queue (serial fast-path when threads=1; >=48 physical CPUs supported)',
            'features_at_build': features,
            'compiler': compiler_ver,
            'arch': platform.machine(),
            'system': platform.system(),
            'python': sys.version.split()[0],
            'placement_model': 'MC_26_50',
            'finders_mode': finders_mode,
            'build_seconds': round(time.perf_counter() - started, 3),
        }
        (work / 'identity.json').write_text(json.dumps(identity, indent=2, sort_keys=True) + '\n')

        # Never remove arbitrary files from caller-supplied output directories.
        # A fresh fingerprint has its own target and publication is one rename.
        if final.is_symlink() or (final.exists() and any(final.iterdir())):
            raise FileExistsError(f'Choose an empty build target: {final}')
        work.rename(final)
        return identity
    finally:
        if work.exists():
            shutil.rmtree(work)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--force', action='store_true', help='require an empty build target')
    p.add_argument('--output-dir', type=Path, default=None, help='optional explicit output directory')
    a = p.parse_args()
    identity = build(force=a.force, output_dir=a.output_dir)
    print(json.dumps({k: identity[k] for k in ('source_digest', 'library', 'library_sha256', 'features_at_build')}))


if __name__ == '__main__':
    main()
