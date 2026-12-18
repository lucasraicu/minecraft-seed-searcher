"""Compile a disposable probe and check eligibility on the 1,055 frozen batches.

No sweep. No edits to baseline inputs or the published extension.
"""
import ctypes
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

from seed_search.clustering import campaign as C, guard, release as R, runs

sys.path.insert(0, str(runs.ROOT / 'scripts'))
from build_blueprint_batch import build

PROBE = """
int release_prepare(const uint64_t *seeds, int n, const NBPolicy *policy) {
    NBUpperLayout layout;
    return nb_upper_prepare(&layout, policy, seeds, n, NULL) != NULL;
}
"""


def main():
    R.check_files()
    guard.require_idle('cache preparation')
    _, ev = R.engines(1)
    prefix = Path(ev.proto.identity['runtime']).parents[1]
    root = runs.check_root(runs.RUNS_ROOT)
    root.mkdir(parents=True, exist_ok=True)
    with runs.writer_lock(root), tempfile.TemporaryDirectory(dir=C.BUILD_ROOT) as tmp:
        for name in ('blueprint_batch.inc', 'blueprint_dynamic.inc'):
            shutil.copyfile(runs.ROOT / 'native' / name, Path(tmp) / name)
        patch = runs.ROOT / 'native/clustering/upper/hooks.patch'
        subprocess.run(['patch','-p0','-F0','-f','-i',str(patch)], cwd=tmp, check=True)
        with (Path(tmp) / 'blueprint_batch.inc').open('a') as f:
            f.write(PROBE)
        ident = build(tmp, prefix, bedrock_profile='26.70')
        R.require(ident['source_digest'] == R.STOCK, 'Probe source drift')
        lib = ctypes.CDLL(ident['extension'])
        probe = lib.release_prepare
        probe.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p]
        probe.restype = ctypes.c_int
        ffi = ev.proto.ffi
        policy = ffi.new('NBPolicy *')
        ffi.memmove(policy, ev.proto.policy, ffi.sizeof('NBPolicy'))
        policy.retention, policy.refine_centers, policy.max_misses = 1, 1, 0
        address = int(ffi.cast('uintptr_t', policy))
        count = 0
        for i, case in enumerate(R.cases('history')):
            if i % 64 == 0:
                guard.require_idle('cache preparation')
            seeds = (np.full(64, int(case['seed']) & ((1<<64)-1), dtype=np.uint64)
                     if case['kind']=='a' else C.unit_seeds(case['unit'], case['start'], case['end']))
            R.require(seeds.flags.c_contiguous and probe(seeds.ctypes.data, len(seeds), address) == 1,
                      f'Cache preparation failed for case {i}')
            count += 1
        R.require(count == 1055, 'Incomplete corpus')
        print(json.dumps(dict(prepared=count, probe_sha256=ident['extension_sha256'],
                              baseline_sha256=ev.proto.identity['extension_sha256'])))


if __name__ == '__main__':
    main()
