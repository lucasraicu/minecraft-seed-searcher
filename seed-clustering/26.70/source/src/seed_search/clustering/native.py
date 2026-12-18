"""Guarded loader for the clustering extension and its batch wrapper.

The extension is accepted only from source/build/clustering/ext-<digest>/, only when the digest
recomputed from the current native and vendor sources matches both identity.json and the string
compiled into the binary, and only when the binary's SHA-256 and ABI match.
"""
import hashlib
import importlib.util
import json
from pathlib import Path

import numpy as np

from . import policy as P

ROOT = Path(__file__).resolve().parents[3]
BUILD_ROOT = ROOT / 'build' / 'clustering'
ABI = 1
MODES = {'exhaustive': 0, 'local': 1, 'adaptive': 2, 'control': 3, 'calibrate': 4, 'best_grid': 5, 'reduced': 6}
FLAG_BITS = {'avx2': 1, 'region_skip': 2, 'expl_first': 4}
ERRORS = {-1: 'invalid argument', -2: 'ABI mismatch', -3: 'policy or geometry outside validated limits',
          -4: 'output capacity below six proposals per input', -5: 'count outside validated table limits',
          -6: 'allocation failure', -7: 'AVX2 requested but unsupported by this CPU or OS',
          -8: 'vendor placement disagreement', -9: 'thread creation failure', -10: 'internal invariant violated'}
KIND_NAMES = ('mansion', 'outpost', 'monument', 'village', 'ancient_city', 'bastion', 'fortress',
              'ruined_portal', 'shipwreck', 'ocean_ruin', 'slot')
BOARD_NAMES = {**{i: b for i, b in enumerate(P.BOARDS)}, 6: 'control'}


class NativeError(RuntimeError):
    def __init__(self, code, where):
        self.code = code
        super().__init__(f'{where}: native error {code} ({ERRORS.get(code, "unknown")})')


def _build_module():
    spec = importlib.util.spec_from_file_location('_clustering_build', ROOT / 'native' / 'clustering' / 'build.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def current_digest():
    return _build_module().source_digest()


class Extension:
    def __init__(self, directory=None):
        digest = current_digest()
        directory = Path(directory or BUILD_ROOT / f'ext-{digest[:16]}')
        if directory.is_symlink():
            raise ValueError('Clustering build directory must not be a symlink')
        directory = directory.resolve()
        if not directory.is_relative_to(BUILD_ROOT.resolve()):
            raise ValueError(f'Clustering extension must live under {BUILD_ROOT}')
        try:
            identity = json.loads((directory / 'identity.json').read_text())
        except FileNotFoundError:
            raise ValueError('Clustering extension is not built; run .venv/bin/python -I native/clustering/build.py') from None
        if identity.get('kind') != 'clustering-native' or identity.get('source_digest') != digest:
            raise ValueError('Stale clustering extension: sources changed since the build; rebuild it')
        path = directory / identity['extension']
        if path.parent != directory or hashlib.sha256(path.read_bytes()).hexdigest() != identity['extension_sha256']:
            raise ValueError('Clustering extension binary does not match its identity')
        spec = importlib.util.spec_from_file_location('_clustering', path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        self.ffi, self.lib = module.ffi, module.lib
        info = json.loads(self.ffi.string(self.lib.cl_build_info()).decode())
        if self.lib.cl_abi_version() != ABI or info['abi'] != ABI or info['source_digest'] != digest:
            raise ValueError('Loaded clustering extension reports a different ABI or source digest')
        self.path = path
        self.features = int(self.lib.cl_features())
        self.identity = {'source_digest': digest, 'extension_sha256': identity['extension_sha256'], 'abi': ABI,
                         'flags': identity['flags'], 'arch': identity['arch'], 'compiler': identity['compiler'],
                         'placement_model': info['placement_model']}
        self.dtype = self._dtype('CLProposal', [
            ('index', 'u8', None), ('numerator', 'u8', None), ('keys', 'u8', 5), ('distance', 'u8', None),
            ('low32', 'u4', None), ('board', 'i4', None), ('grid', 'i4', None), ('passed', 'i4', None),
            ('votes', 'i4', None), ('eligible', 'i4', None), ('twice', 'i4', 5), ('alloc', 'i4', 4)])
        self.status_dtype = self._dtype('CLStatus', [
            ('error', 'i4', None), ('nproposals', 'i4', None), ('families', 'u4', None), ('regions', 'u4', None),
            ('exact_centers', 'u4', None), ('distance_centers', 'u4', None)])
        self.input_dtype = self._dtype('CLInput', [('index', 'u8', None), ('low32', 'u4', None), ('grid', 'i4', None)])

    def _dtype(self, ctype, fields):
        names, formats, offsets = [], [], []
        for name, fmt, n in fields:
            names.append(name)
            formats.append((np.dtype(fmt), (n,)) if n else np.dtype(fmt))
            offsets.append(self.ffi.offsetof(ctype, name))
        return np.dtype({'names': names, 'formats': formats, 'offsets': offsets, 'itemsize': self.ffi.sizeof(ctype)})

    @property
    def avx2_usable(self):
        return bool(self.features & 2)

    def float_basement(self, draw):
        return bool(self.lib.cl_float_basement(draw))

    def context(self, profile, table):
        return Context(self, profile, table)


def flag_bits(flags):
    bits = 0
    for f in flags:
        if f not in FLAG_BITS:
            raise ValueError(f'Unknown native flag {f!r}')
        bits |= FLAG_BITS[f]
    return bits


class Context:
    def __init__(self, ext, profile, table):
        self.ext, self.profile, self.table = ext, profile, table
        ffi, lib = ext.ffi, ext.lib
        tgt = P.targets(profile)
        self._refs = [np.ascontiguousarray(table.keys[c], dtype=np.uint64) for c in P.CATEGORY_NAMES]
        cfg = ffi.new('CLConfig *')
        cfg.abi = ABI
        cfg.targets = [tgt[t] for t in P.TYPES]
        cfg.weights = list(P.WEIGHTS)
        cfg.nref = table.n
        for i, a in enumerate(self._refs):
            cfg.refs[i] = ffi.cast('const uint64_t *', ffi.from_buffer(a))
        err = ffi.new('int32_t *')
        ptr = lib.cl_create(cfg, err)
        if ptr == ffi.NULL:
            raise NativeError(err[0], 'cl_create')
        self._ptr = ffi.gc(ptr, lib.cl_free)
        self.max_count = {name: lib.cl_max_count(self._ptr, k) for k, name in enumerate(KIND_NAMES)}

    def batch(self, low32, index=None, *, mode='local', flags=(), snapshot=None, threads=1, grid=None):
        ffi, lib = self.ext.ffi, self.ext.lib
        low32 = np.asarray(low32, dtype=np.uint32)
        n = len(low32)
        inputs = np.zeros(n, dtype=self.ext.input_dtype)
        inputs['low32'] = low32
        inputs['index'] = np.arange(n, dtype=np.uint64) if index is None else np.asarray(index, dtype=np.uint64)
        if grid is not None:
            inputs['grid'] = grid
        out = np.zeros(n * 6, dtype=self.ext.dtype)
        status = np.zeros(n, dtype=self.ext.status_dtype)
        snap = ffi.NULL
        if snapshot is not None:
            snap = ffi.new('CLSnapshot *')
            snap.full = [int(bool(x)) for x in snapshot['full']]
            snap.cut = [int(x) for x in snapshot['cut']]
        rc = lib.cl_batch(self._ptr, ffi.cast('const CLInput *', ffi.from_buffer(inputs)), n, MODES[mode],
                          flag_bits(flags), snap, threads, ffi.cast('CLProposal *', ffi.from_buffer(out)), len(out),
                          ffi.cast('CLStatus *', ffi.from_buffer(status)))
        if rc != 0:
            bad = np.flatnonzero(status['error'])
            raise NativeError(rc, f'cl_batch (first failing input {int(bad[0]) if len(bad) else "n/a"})')
        keep = np.zeros(len(out), dtype=bool)
        for i, k in enumerate(status['nproposals']):
            keep[6 * i:6 * i + k] = True
        return out[keep], status

    def positions(self, low32, upper=0, *, reference=False, flags=()):
        ffi, lib = self.ext.ffi, self.ext.lib
        buf = np.zeros((2048, 4), dtype=np.int32)
        length = ffi.new('size_t *')
        rc = lib.cl_positions(self._ptr, low32, upper, int(reference), flag_bits(flags),
                              ffi.cast('int32_t *', ffi.from_buffer(buf)), len(buf), length)
        if rc != 0:
            raise NativeError(rc, 'cl_positions')
        return sorted(map(tuple, buf[:length[0]].tolist()))

    def eval_points(self, low32, points, *, mode='exhaustive', snapshot=None, index=0):
        ffi, lib = self.ext.ffi, self.ext.lib
        pts = np.ascontiguousarray(np.asarray(points, dtype=np.int32).reshape(-1, 4))
        out = np.zeros(6, dtype=self.ext.dtype)
        status = np.zeros(1, dtype=self.ext.status_dtype)
        snap = ffi.NULL
        if snapshot is not None:
            snap = ffi.new('CLSnapshot *')
            snap.full = [int(bool(x)) for x in snapshot['full']]
            snap.cut = [int(x) for x in snapshot['cut']]
        rc = lib.cl_eval_points(self._ptr, index, low32, ffi.cast('const int32_t *', ffi.from_buffer(pts)), len(pts),
                                MODES[mode], snap, ffi.cast('CLProposal *', ffi.from_buffer(out)), len(out),
                                ffi.cast('CLStatus *', ffi.from_buffer(status)))
        if rc != 0:
            raise NativeError(rc, 'cl_eval_points')
        return out[:status['nproposals'][0]], status[0]


def layout_from_positions(low32, rows):
    """Oracle layout from (kind, x, z, basement) rows."""
    from .oracle import Layout, POINT_KINDS
    points = {k: [] for k in POINT_KINDS}
    slots = []
    for kind, x, z, b in rows:
        if kind == 10:
            slots.append((x, z, bool(b)))
        else:
            points[KIND_NAMES[kind]].append((x, z))
    return Layout(low32, {k: tuple(sorted(v)) for k, v in points.items()}, tuple(sorted(slots)))


def points_from_layout(layout):
    rows = [(KIND_NAMES.index(k), x, z, 0) for k in KIND_NAMES[:10] for x, z in layout.points[k]]
    rows += [(10, x, z, int(b)) for x, z, b in layout.slots]
    return rows


def proposal_entry(row):
    """Proposal row as a comparable entry dict (same fields as the oracle)."""
    board = BOARD_NAMES[int(row['board'])]
    x, z = P.center(int(row['grid']))
    e = {'board': board, 'low32': int(row['low32']), 'index': int(row['index']), 'grid': int(row['grid']), 'x': x, 'z': z,
         'distance': int(row['distance']), 'alloc': tuple(int(v) for v in row['alloc'])}
    if board in ('overall', 'control'):
        e.update(numerator=int(row['numerator']), passed=int(row['passed']), votes=int(row['votes']),
                 keys=tuple(int(k) for k in row['keys']), twice=tuple(int(t) for t in row['twice']),
                 eligible=bool(row['eligible']))
    else:
        e['key'] = int(row['keys'][P.CATEGORY_NAMES.index(board)])
    return e
