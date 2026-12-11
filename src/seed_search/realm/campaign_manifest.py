"""Portable release and assignment checks for distributed Realm scans."""
import argparse
from contextlib import suppress
import ctypes
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from .. import _blueprint_batch, _native
from ..profile import active_profile, extension_profile
from .cli import load
from .native_batch import Prototype
from .native_identity import validate_compiled_sources
from .store import canonical

ROOT = Path(__file__).resolve().parents[3]


def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def release():
    def git(*args):
        return subprocess.check_output(['git', *args], cwd=ROOT)
    files = git('ls-files', '-co', '--exclude-standard', '-z', '--', 'src', 'native', 'vendor')
    content = {}
    for name in sorted(set(os.fsdecode(files).split('\0')) - {''}):
        path = ROOT / name
        if path.is_file():
            content[name] = hashlib.sha256(path.read_bytes()).hexdigest()
    return {'commit': git('rev-parse', 'HEAD').decode().strip(), 'content_sha256': digest(content)}


def portable(native):
    hashes = native['record_computation_identity']['sha256']
    return {'sources': {k: v for k, v in hashes.items() if Path(k).suffix in ('.py', '.c', '.h', '.inc', '.json')},
            'adapter': native['record_adapter_sha256'], 'record_sources': native['record_sources_sha256'],
            'policy': native['policy_sha256'], 'stronghold_after': native.get('stronghold_after')}


def loaded_openmp_paths():
    if sys.platform == 'darwin':
        dyld = ctypes.CDLL(None)
        dyld._dyld_image_count.restype = ctypes.c_uint32
        dyld._dyld_get_image_name.argtypes = [ctypes.c_uint32]
        dyld._dyld_get_image_name.restype = ctypes.c_char_p
        paths = [os.fsdecode(dyld._dyld_get_image_name(i)) for i in range(dyld._dyld_image_count())]
    elif sys.platform.startswith('linux'):
        paths = [row.split(maxsplit=5)[-1] for row in Path('/proc/self/maps').read_text().splitlines()]
    else:
        raise ValueError('Threaded worker preflight supports macOS and Linux')
    return {Path(path).resolve() for path in paths if Path(path).name.startswith(('libomp.', 'libgomp.', 'libiomp5.'))}


def checked_runtime(cfg, directory, threads):
    for module in (_native, _blueprint_batch):
        if not Path(module.__file__).resolve().is_relative_to(ROOT / 'src/seed_search'):
            raise ValueError('Extension loaded outside worker checkout')
        validate_compiled_sources(module.ffi, module.lib)
        if extension_profile(module.ffi, module.lib) != active_profile():
            raise ValueError('Packaged profile mismatch')
    prototype = Prototype(directory or None, cfg)
    if directory and not Path(prototype.module.__file__).resolve().is_relative_to(Path(directory).resolve()):
        raise ValueError('Private extension outside selected build')
    if threads > 1:
        if not prototype.lib.ss_openmp_enabled():
            raise ValueError('OpenMP required for multiple threads')
        library = prototype.lib.ss_openmp_library()
        if library == prototype.ffi.NULL:
            raise ValueError('OpenMP build does not identify its runtime')
        runtime = Path(os.fsdecode(prototype.ffi.string(library))).resolve()
        if (not prototype.identity.get('runtime') or
                runtime != Path(prototype.identity['runtime']).resolve() or
                loaded_openmp_paths() != {runtime}):
            raise ValueError('Loaded OpenMP runtime differs from build identity')
    for name, module in tuple(sys.modules.items()):
        if name == 'seed_search' or name.startswith('seed_search.'):
            filename = getattr(module, '__file__', None)
            if filename and not Path(filename).resolve().is_relative_to(ROOT / 'src/seed_search'):
                raise ValueError(f'{name} loaded outside worker checkout')
    return portable(prototype.identity)


def make_manifest(shards):
    s = shards[0]
    cfg = load(s.config, s.preset)
    cfg['search']['max_misses'] = s.max_misses
    if s.sequence != 'permutation':
        cfg['search']['sequence'] = s.sequence
    if s.sequence == 'strided':
        cfg['search']['low32'] = s.low32
    if cfg['search'].get('sequence', 'permutation') != s.sequence:
        raise ValueError('Campaign sequence differs from policy')
    return {'version': 1, 'release': release(), 'python_abi': sys.implementation.cache_tag,
            'config': cfg, 'profile': active_profile(), 'expected_native': checked_runtime(cfg, s.native_build, 1),
            'partition': [[s.start_index, s.end_index] for s in shards]}


def launch(args):
    from .cli import main as scan
    manifest = json.loads(args.manifest.read_text())
    python = shutil.which(os.environ.get('PYTHON', sys.executable))
    if not python or Path(python).absolute() != Path(sys.executable).absolute():
        raise ValueError('Wrong Python interpreter')
    if not 0 <= args.node < len(manifest['partition']):
        raise ValueError('Unknown shard assignment')
    if ROOT != Path.cwd().resolve() or manifest['version'] != 1 or manifest['release'] != release():
        raise ValueError('Wrong checkout or stale campaign sources')
    if manifest['python_abi'] != sys.implementation.cache_tag or manifest['profile'] != active_profile():
        raise ValueError('Python ABI or Bedrock profile mismatch')
    start, end = manifest['partition'][args.node]
    if [args.start_index, args.start_index + args.count] != [start, end]:
        raise ValueError('Shard assignment mismatch')
    cfg = manifest['config']
    if args.sequence != cfg["search"].get("sequence", "permutation") or (args.sequence == "strided" and args.low32 != cfg["search"]["low32"]):
        raise ValueError("Sequence differs from manifest")
    actual = checked_runtime(cfg, args.native_build, args.threads)
    if actual != manifest['expected_native']:
        raise ValueError('Native identity mismatch')
    if not 1 <= args.threads <= 34 or args.batch_size < 1:
        raise ValueError("Invalid worker scheduling options")
    if args.count == 0:
        return
    output = args.output.resolve()
    database = output / 'realm.sqlite'
    if database.exists():
        raise ValueError('Shard output already contains a run')
    extensions = [module.__file__ for module in (_native, _blueprint_batch)]
    receipt = {'campaign': digest(manifest), 'node': args.node, 'python': sys.executable,
               'packaged_extensions': {path: hashlib.sha256(Path(path).read_bytes()).hexdigest()
                                       for path in extensions},
               'native_build': args.native_build, 'threads': args.threads, 'batch_size': args.batch_size}
    launch_receipt = output / 'campaign-launch.json'
    created_output = False
    created_receipt = False
    try:
        try:
            output.mkdir(parents=True)
            created_output = True
        except FileExistsError:
            if not output.is_dir():
                raise
        with launch_receipt.open('x') as stream:
            created_receipt = True
            json.dump(receipt, stream)
        # Pass the frozen policy to the existing scan CLI, including all sequence pins.
        with tempfile.NamedTemporaryFile('w', suffix='.json') as policy:
            json.dump(cfg, policy)
            policy.flush()
            argv = ['--config', policy.name, 'scan', '--executor', 'native', '--prediction-scale',
                    '--retention', 'survivors', '--native-threads', str(args.threads),
                    '--native-batch-size', str(args.batch_size), '--start-index', str(start),
                    '--count', str(end-start), '--output', str(output)]
            if args.native_build:
                argv.extend(['--native-build', args.native_build])
            return scan(argv)
    finally:
        if not database.exists():
            if created_receipt:
                launch_receipt.unlink(missing_ok=True)
            if created_output:
                # Keep any diagnostics or other files the scan wrote before refusing.
                with suppress(OSError):
                    output.rmdir()


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--manifest', type=Path, required=True)
    p.add_argument('--sequence', default='permutation')
    p.add_argument('--low32', default=0, type=int)
    p.add_argument('--node', type=int, required=True)
    p.add_argument('--threads', type=int, required=True)
    p.add_argument('--batch-size', type=int, required=True)
    p.add_argument('--native-build')
    p.add_argument('--output', type=Path, required=True)
    p.add_argument('--start-index', type=int, required=True)
    p.add_argument('--count', type=int, required=True)
    launch(p.parse_args())
