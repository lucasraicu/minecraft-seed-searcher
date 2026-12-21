"""Guarded ctypes binding for the standalone native ranked-family scoring library.

Contract summary for integrators (Worker 2 / Codex):
- Build explicitly outside timed paths via ``python3 -I native/ranked/build.py`` into
  ``source/build/ranked/ext-<digest>/``. Never rebuild on import or inside ``score()``.
- Primary entry point: ``score(ids, *, detailed, threads=1, origin=-976, variant='base', diagnostics=False)``.
  - ``ids``: 1D NumPy ``uint32`` array (or sequence of uint32 ints). Bounded internally into
    chunks of at most ``MAX_BATCH`` (65,536) inputs per C call.
  - ``detailed``: ``True`` for full pass (48 village-stronghold simulations, Nether viability,
    bastion proximity/treasure, 5-biome Nether palette gate); ``False`` for cheap pass (raw
    fortress/bastion counts, static strongholds soft bonus 0/0/30/50, no palette/sim/bonus).
  - ``threads``: worker thread count ``1..128`` (``1`` uses serial fast-path; ``>1`` uses pthreads).
  - ``origin``: ``-976`` (31 centers ``-976..+944``, step 64) or ``-960`` (``-960..+960``, step 64).
  - ``variant``: ``'base'`` (theta=0.03), ``'A'`` (theta=0.04), ``'B'`` (theta=0.03, vil*0.5, mon*1.5),
    ``'C'`` (theta=0.05, man*1.5), or ``'prototype'`` (exact rank4 col-0 binary32 reproduction).
  - Returns ``np.ndarray`` of ``int32`` keys (``INT32_MIN`` reserved for zero mass; descending key,
    ascending unsigned ``low32``), or ``(keys, diag_dict)`` when ``diagnostics=True``.
- Fused full-reference multi-variant pass:
  ``score_variants(ids, *, variants=('base', 'A', 'B', 'C'), threads=1, origin=-976, diagnostics=False)``.
  Computes placement, Nether, and village simulations once per family across all requested variants.
- Raw per-family diagnostic extraction:
  ``extract_family(low32, *, origin=-976, prototype=False, theta=0.03)``.
  Returns all raw structure positions, pool basement flags and RNG inputs, 21x21 Nether palette,
  48 village-stronghold simulations, and per-center arrays for independent Python parity checks.
"""
import ctypes
import hashlib
import importlib.util
import json
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
BUILD_ROOT = ROOT / 'build' / 'ranked'
ABI = 1
INT32_MIN = -2147483648
GRID_N = 31
GRID_SIZE = 961
GRID_STEP = 64
MAX_COUNT = 200
MAX_POOL = 64
PROTO_MAX = 63
MAX_THREADS = 128
MAX_BATCH = 65536
SIM_REPS = 48
RAW_CAP = 256

GROUP_NAMES = ('man', 'out', 'vil', 'mon', 'city', 'pool', 'ship', 'port', 'fort', 'bast')
RAW_KINDS = GROUP_NAMES + ('bast_raw', 'bast_treasure', 'sh_static')
VARIANTS = {'base': 0, 'A': 1, 'B': 2, 'C': 3, 'prototype': 4}
VALID_ORIGINS = (-976, -960)

ERRORS = {
    -1: 'invalid argument',
    -2: 'ABI mismatch',
    -3: 'count or capacity outside validated table limits',
    -4: 'quantized key overflow outside int32 range (or hit INT32_MIN)',
    -5: 'allocation failure',
    -6: 'thread creation failure',
    -7: 'vendor placement configuration error',
    -8: 'internal invariant violated',
}


class NativeRankError(RuntimeError):
    def __init__(self, code, where):
        self.code = int(code)
        super().__init__(f'{where}: native rank error {self.code} ({ERRORS.get(self.code, "unknown")})')


class _RankDiagnostics(ctypes.Structure):
    _fields_ = [
        ('key', ctypes.c_int32),
        ('best_center', ctypes.c_int32),
        ('feasible_centers', ctypes.c_int32),
        ('best_counts', ctypes.c_int32 * 10),
        ('best_basement', ctypes.c_int32),
        ('best_static', ctypes.c_int32),
        ('peak', ctypes.c_double),
        ('log_score', ctypes.c_double),
        ('effective_centers', ctypes.c_double),
        ('weighted_counts', ctypes.c_double * 10),
        ('weighted_basement', ctypes.c_double),
        ('weighted_lsh', ctypes.c_double),
        ('weighted_nether_bonus', ctypes.c_double),
        ('best_lsh', ctypes.c_double),
        ('best_nether_bonus', ctypes.c_double),
        ('compact', ctypes.c_uint8 * 16),
    ]


class _RankRawFamily(ctypes.Structure):
    _fields_ = [
        ('low32', ctypes.c_uint32),
        ('origin', ctypes.c_int32),
        ('prototype', ctypes.c_int32),
        ('pop_a', ctypes.c_uint32),
        ('pop_b', ctypes.c_uint32),
        ('sh_angle', ctypes.c_float),
        ('sh_dist', ctypes.c_int32),
        ('count', ctypes.c_int32 * 13),
        ('x', (ctypes.c_int32 * RAW_CAP) * 13),
        ('z', (ctypes.c_int32 * RAW_CAP) * 13),
        ('pool_basement', ctypes.c_uint8 * RAW_CAP),
        ('pool_bseeds', ctypes.c_uint32 * RAW_CAP),
        ('pool_bdraws', (ctypes.c_uint32 * 2) * RAW_CAP),
        ('pal', (ctypes.c_uint8 * 21) * 21),
        ('gate_4x4', (ctypes.c_uint8 * 4) * 4),
        ('sim_n', ctypes.c_int32 * SIM_REPS),
        ('sim_xz', (ctypes.c_int32 * 6) * SIM_REPS),
        ('center_counts', (ctypes.c_int16 * 10) * GRID_SIZE),
        ('center_braw', ctypes.c_int16 * GRID_SIZE),
        ('center_basement', ctypes.c_int16 * GRID_SIZE),
        ('center_sh_static', ctypes.c_int16 * GRID_SIZE),
        ('center_nether_ex', ctypes.c_int16 * GRID_SIZE),
        ('center_pal_ok', ctypes.c_uint8 * GRID_SIZE),
        ('center_lsh', ctypes.c_double * GRID_SIZE),
    ]


def _diag_numpy_dtype():
    fields = [
        ('key', 'i4', None),
        ('best_center', 'i4', None),
        ('feasible_centers', 'i4', None),
        ('best_counts', 'i4', (10,)),
        ('best_basement', 'i4', None),
        ('best_static', 'i4', None),
        ('peak', 'f8', None),
        ('log_score', 'f8', None),
        ('effective_centers', 'f8', None),
        ('weighted_counts', 'f8', (10,)),
        ('weighted_basement', 'f8', None),
        ('weighted_lsh', 'f8', None),
        ('weighted_nether_bonus', 'f8', None),
        ('best_lsh', 'f8', None),
        ('best_nether_bonus', 'f8', None),
        ('compact', 'u1', (16,)),
    ]
    names, formats, offsets = [], [], []
    for name, fmt, shape in fields:
        names.append(name)
        formats.append((np.dtype(fmt), shape) if shape else np.dtype(fmt))
        offsets.append(getattr(_RankDiagnostics, name).offset)
    return np.dtype({'names': names, 'formats': formats, 'offsets': offsets, 'itemsize': ctypes.sizeof(_RankDiagnostics)})


DIAG_DTYPE = _diag_numpy_dtype()


def _build_module():
    spec = importlib.util.spec_from_file_location('_ranked_build', ROOT / 'native' / 'ranked' / 'build.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def current_digest():
    """Recompute the SHA-256 source digest across native/ranked/ and vendor/cubiomes-bedrock/."""
    return _build_module().source_digest()


def _check_ids(ids):
    if isinstance(ids, np.ndarray):
        if ids.ndim != 1 or ids.dtype != np.uint32:
            raise ValueError('ids must be a one-dimensional NumPy uint32 array')
        return np.ascontiguousarray(ids, dtype=np.uint32)
    items = list(ids)
    for x in items:
        if isinstance(x, (bool, np.bool_)) or not isinstance(x, (int, np.integer)) or x < 0 or x > 0xFFFFFFFF:
            raise ValueError('ids elements must be unsigned 32-bit integers')
    return np.ascontiguousarray(np.array(items, dtype=np.uint32))


def _check_common(*, detailed, threads, origin, variant, diagnostics):
    if not isinstance(detailed, (bool, np.bool_)):
        raise ValueError('detailed must be a boolean')
    if isinstance(threads, (bool, np.bool_)) or not isinstance(threads, (int, np.integer)) or not (1 <= int(threads) <= MAX_THREADS):
        raise ValueError(f'threads must be an integer in 1..{MAX_THREADS}')
    if isinstance(origin, (bool, np.bool_)) or not isinstance(origin, (int, np.integer)) or int(origin) not in VALID_ORIGINS:
        raise ValueError(f'origin must be one of {VALID_ORIGINS}')
    if variant not in VARIANTS:
        raise ValueError(f'Unknown variant {variant!r}; choose from {tuple(VARIANTS)}')
    if not isinstance(diagnostics, (bool, np.bool_)):
        raise ValueError('diagnostics must be a boolean')
    return bool(detailed), int(threads), int(origin), VARIANTS[variant], bool(diagnostics)


def _diag_array_to_dict(arr):
    return {
        'group_order': GROUP_NAMES,
        'best_static': arr['best_static'].copy(),
        'peak': arr['peak'].copy(),
        'log_scores': arr['log_score'].copy(),
        'best_center': arr['best_center'].copy(),
        'feasible_centers': arr['feasible_centers'].copy(),
        'effective_centers': arr['effective_centers'].copy(),
        'weighted_counts': arr['weighted_counts'].copy(),
        'weighted_basement': arr['weighted_basement'].copy(),
        'weighted_lsh': arr['weighted_lsh'].copy(),
        'weighted_nether_bonus': arr['weighted_nether_bonus'].copy(),
        'best_counts': arr['best_counts'].copy(),
        'best_basement': arr['best_basement'].copy(),
        'best_lsh': arr['best_lsh'].copy(),
        'best_nether_bonus': arr['best_nether_bonus'].copy(),
        'compact': arr['compact'].copy(),
    }


def _empty_diag():
    return _diag_array_to_dict(np.empty(0, dtype=DIAG_DTYPE))


class Extension:
    """Loaded and digest-verified native ranked-family shared library."""

    def __init__(self, directory=None):
        digest = current_digest()
        default_dir = BUILD_ROOT / f'ext-{digest[:16]}'
        target = Path(default_dir if directory is None else directory)
        if target.is_symlink():
            raise ValueError('Ranked build directory must not be a symlink')
        resolved = target.resolve()
        if directory is None and not resolved.is_relative_to(BUILD_ROOT.resolve()):
            raise ValueError(f'Ranked extension must live under {BUILD_ROOT}')
        try:
            identity = json.loads((resolved / 'identity.json').read_text())
        except FileNotFoundError:
            raise ValueError(
                'Ranked native library is not built; run python3 -I native/ranked/build.py'
            ) from None
        if identity.get('kind') != 'ranked-native' or identity.get('source_digest') != digest:
            raise ValueError('Stale ranked native library: sources changed since build; rebuild it')
        lib_path = resolved / identity['library']
        if lib_path.is_symlink() or lib_path.parent != resolved:
            raise ValueError('Ranked shared library path escapes its verified build directory')
        if hashlib.sha256(lib_path.read_bytes()).hexdigest() != identity['library_sha256']:
            raise ValueError('Ranked shared library binary does not match identity.json SHA-256')

        lib = ctypes.CDLL(str(lib_path))
        self._bind(lib)
        info = json.loads(lib.rank_build_info().decode())
        if lib.rank_abi_version() != ABI or info['abi'] != ABI or info['source_digest'] != digest:
            raise ValueError('Loaded ranked library reports a different ABI or source digest')

        self.lib = lib
        self.path = lib_path
        self.features = int(lib.rank_features())
        self.identity = {
            'source_digest': digest,
            'library_sha256': identity['library_sha256'],
            'abi': ABI,
            'flags': identity['flags'],
            'arch': identity['arch'],
            'system': identity['system'],
            'compiler': identity['compiler'],
            'placement_model': info['placement_model'],
        }

    @staticmethod
    def _bind(lib):
        lib.rank_abi_version.argtypes = []
        lib.rank_abi_version.restype = ctypes.c_int

        lib.rank_features.argtypes = []
        lib.rank_features.restype = ctypes.c_int

        lib.rank_build_info.argtypes = []
        lib.rank_build_info.restype = ctypes.c_char_p

        lib.rank_tables_dump.argtypes = [
            ctypes.c_int32,
            ctypes.POINTER(ctypes.c_double),
            ctypes.POINTER(ctypes.c_double),
            ctypes.POINTER(ctypes.c_float),
        ]
        lib.rank_tables_dump.restype = ctypes.c_int

        lib.rank_batch.argtypes = [
            ctypes.POINTER(ctypes.c_uint32),
            ctypes.c_size_t,
            ctypes.c_int32,
            ctypes.c_int32,
            ctypes.c_int32,
            ctypes.c_int32,
            ctypes.c_int32,
            ctypes.c_int32,
            ctypes.POINTER(ctypes.c_int32),
            ctypes.POINTER(_RankDiagnostics),
        ]
        lib.rank_batch.restype = ctypes.c_int

        lib.rank_batch_multi.argtypes = [
            ctypes.POINTER(ctypes.c_uint32),
            ctypes.c_size_t,
            ctypes.POINTER(ctypes.c_int32),
            ctypes.c_size_t,
            ctypes.c_int32,
            ctypes.c_int32,
            ctypes.c_int32,
            ctypes.c_int32,
            ctypes.POINTER(ctypes.c_int32),
            ctypes.POINTER(_RankDiagnostics),
        ]
        lib.rank_batch_multi.restype = ctypes.c_int

        lib.rank_extract_raw.argtypes = [
            ctypes.c_uint32,
            ctypes.c_int32,
            ctypes.c_int32,
            ctypes.c_double,
            ctypes.POINTER(_RankRawFamily),
        ]
        lib.rank_extract_raw.restype = ctypes.c_int

        lib.rank_score_from_counts.argtypes = [
            ctypes.POINTER(ctypes.c_int32),
            ctypes.POINTER(ctypes.c_int32),
            ctypes.POINTER(ctypes.c_int32),
            ctypes.POINTER(ctypes.c_int32),
            ctypes.POINTER(ctypes.c_uint8),
            ctypes.POINTER(ctypes.c_double),
            ctypes.c_int32,
            ctypes.c_int32,
            ctypes.c_int32,
            ctypes.POINTER(ctypes.c_int32),
            ctypes.POINTER(_RankDiagnostics),
        ]
        lib.rank_score_from_counts.restype = ctypes.c_int

    @property
    def avx2_usable(self):
        return bool(self.features & 2)

    def tables(self, variant='base'):
        """Return precomputed native log tables for ``variant``.

        For candidate variants (``'base'``, ``'A'``, ``'B'``, ``'C'``), returns
        ``(group_table_f64, pool_table_f64)`` with shapes ``(10, 201)`` and ``(65, 65)``,
        unweighted by B/C multipliers. For ``'prototype'``, returns ``(proto_table_f32, None)``
        with shape ``(10, 64)``.
        """
        if variant not in VARIANTS:
            raise ValueError(f'Unknown variant {variant!r}')
        vid = VARIANTS[variant]
        if variant == 'prototype':
            proto = np.empty((10, PROTO_MAX + 1), dtype=np.float32)
            rc = self.lib.rank_tables_dump(vid, None, None, proto.ctypes.data_as(ctypes.POINTER(ctypes.c_float)))
            if rc != 0:
                raise NativeRankError(rc, 'rank_tables_dump')
            return proto, None
        grp = np.empty((10, MAX_COUNT + 1), dtype=np.float64)
        pool = np.empty((MAX_POOL + 1, MAX_POOL + 1), dtype=np.float64)
        rc = self.lib.rank_tables_dump(
            vid,
            grp.ctypes.data_as(ctypes.POINTER(ctypes.c_double)),
            pool.ctypes.data_as(ctypes.POINTER(ctypes.c_double)),
            None,
        )
        if rc != 0:
            raise NativeRankError(rc, 'rank_tables_dump')
        return grp, pool

    def score(self, ids, *, detailed, threads=1, origin=-976, variant='base', diagnostics=False, _disable_pruning=False):
        """Score a 1D uint32 array of low32 family IDs.

        Returns a 1D int32 array of quantized log-mean scores (``INT32_MIN`` for zero mass),
        or ``(keys, diagnostics_dict)`` when ``diagnostics=True``.
        """
        arr = _check_ids(ids)
        det, nthreads, orig, vid, want_diag = _check_common(
            detailed=detailed, threads=threads, origin=origin, variant=variant, diagnostics=diagnostics
        )
        n = len(arr)
        if n == 0:
            empty_keys = np.empty(0, dtype=np.int32)
            return (empty_keys, _empty_diag()) if want_diag else empty_keys

        keys = np.empty(n, dtype=np.int32)
        diag_arr = np.empty(n, dtype=DIAG_DTYPE) if want_diag else None
        no_prune = 1 if _disable_pruning else 0

        for start in range(0, n, MAX_BATCH):
            end = min(start + MAX_BATCH, n)
            chunk = end - start
            in_ptr = arr[start:end].ctypes.data_as(ctypes.POINTER(ctypes.c_uint32))
            k_ptr = keys[start:end].ctypes.data_as(ctypes.POINTER(ctypes.c_int32))
            d_ptr = (
                ctypes.cast(diag_arr[start:end].ctypes.data, ctypes.POINTER(_RankDiagnostics))
                if want_diag
                else None
            )
            rc = self.lib.rank_batch(in_ptr, chunk, int(det), nthreads, orig, vid, int(want_diag), no_prune, k_ptr, d_ptr)
            if rc != 0:
                raise NativeRankError(rc, 'rank_batch')

        if want_diag:
            return keys, _diag_array_to_dict(diag_arr)
        return keys

    def score_variants(self, ids, *, variants=('base', 'A', 'B', 'C'), threads=1, origin=-976, diagnostics=False,
                       _disable_pruning=False):
        """Fused unfiltered full-detailed pass across multiple reference variants.

        Computes placements, Nether viability/palette, and 48 village simulations once per family.
        Returns ``{variant: int32_keys}`` or ``({variant: int32_keys}, {variant: diag_dict})``.
        """
        arr = _check_ids(ids)
        if not variants:
            raise ValueError('variants must be non-empty')
        var_list = tuple(variants)
        if len(set(var_list)) != len(var_list):
            raise ValueError('variants must not contain duplicates')
        for v in var_list:
            if v not in VARIANTS:
                raise ValueError(f'Unknown variant {v!r}')
        _, nthreads, orig, _, want_diag = _check_common(
            detailed=True, threads=threads, origin=origin, variant=var_list[0], diagnostics=diagnostics
        )
        nv = len(var_list)
        n = len(arr)
        if n == 0:
            kmap = {v: np.empty(0, dtype=np.int32) for v in var_list}
            if want_diag:
                return kmap, {v: _empty_diag() for v in var_list}
            return kmap

        v_arr = np.array([VARIANTS[v] for v in var_list], dtype=np.int32)
        keys = np.empty((nv, n), dtype=np.int32)
        diag_arr = np.empty((nv, n), dtype=DIAG_DTYPE) if want_diag else None
        no_prune = 1 if _disable_pruning else 0

        for start in range(0, n, MAX_BATCH):
            end = min(start + MAX_BATCH, n)
            chunk = end - start
            chunk_keys = np.empty((nv, chunk), dtype=np.int32)
            chunk_diag = np.empty((nv, chunk), dtype=DIAG_DTYPE) if want_diag else None
            rc = self.lib.rank_batch_multi(
                arr[start:end].ctypes.data_as(ctypes.POINTER(ctypes.c_uint32)),
                chunk,
                v_arr.ctypes.data_as(ctypes.POINTER(ctypes.c_int32)),
                nv,
                nthreads,
                orig,
                int(want_diag),
                no_prune,
                chunk_keys.ctypes.data_as(ctypes.POINTER(ctypes.c_int32)),
                ctypes.cast(chunk_diag.ctypes.data, ctypes.POINTER(_RankDiagnostics)) if want_diag else None,
            )
            if rc != 0:
                raise NativeRankError(rc, 'rank_batch_multi')
            keys[:, start:end] = chunk_keys
            if want_diag:
                diag_arr[:, start:end] = chunk_diag

        kmap = {v: keys[i] for i, v in enumerate(var_list)}
        if want_diag:
            dmap = {v: _diag_array_to_dict(diag_arr[i]) for i, v in enumerate(var_list)}
            return kmap, dmap
        return kmap

    def extract_family(self, low32, *, origin=-976, prototype=False, theta=0.03):
        """Extract all raw positions, basement RNG draws, Nether palette, simulations, and per-center arrays."""
        if isinstance(low32, (bool, np.bool_)) or not isinstance(low32, (int, np.integer)) or not (0 <= int(low32) <= 0xFFFFFFFF):
            raise ValueError('low32 must be an unsigned 32-bit integer')
        if isinstance(origin, (bool, np.bool_)) or not isinstance(origin, (int, np.integer)) or int(origin) not in VALID_ORIGINS:
            raise ValueError(f'origin must be one of {VALID_ORIGINS}')
        raw = _RankRawFamily()
        rc = self.lib.rank_extract_raw(int(low32), int(origin), int(bool(prototype)), float(theta), ctypes.byref(raw))
        if rc != 0:
            raise NativeRankError(rc, 'rank_extract_raw')

        positions = {}
        for idx, name in enumerate(RAW_KINDS):
            cnt = int(raw.count[idx])
            xs = np.ctypeslib.as_array(raw.x[idx])[:cnt].copy()
            zs = np.ctypeslib.as_array(raw.z[idx])[:cnt].copy()
            positions[name] = np.column_stack((xs, zs)).astype(np.int32) if cnt else np.zeros((0, 2), dtype=np.int32)

        npool = int(raw.count[5])
        pool_basement = np.ctypeslib.as_array(raw.pool_basement)[:npool].astype(bool).copy()
        pool_bseeds = np.ctypeslib.as_array(raw.pool_bseeds)[:npool].astype(np.uint32).copy()
        pool_bdraws = np.ctypeslib.as_array(raw.pool_bdraws)[:npool].astype(np.uint32).copy()

        sims = []
        for r in range(SIM_REPS):
            sn = int(raw.sim_n[r])
            coords = np.ctypeslib.as_array(raw.sim_xz[r])[: 2 * sn].reshape(sn, 2).astype(np.int32).copy()
            sims.append(coords)

        return {
            'low32': int(raw.low32),
            'origin': int(raw.origin),
            'prototype': bool(raw.prototype),
            'rng': {
                'pop_a': int(raw.pop_a),
                'pop_b': int(raw.pop_b),
                'sh_angle': float(raw.sh_angle),
                'sh_dist': int(raw.sh_dist),
                'pool_bseeds': pool_bseeds,
                'pool_bdraws': pool_bdraws,
            },
            'positions': positions,
            'pool_basement': pool_basement,
            'palette': np.ctypeslib.as_array(raw.pal).astype(np.uint8).copy(),
            'gate_4x4': np.ctypeslib.as_array(raw.gate_4x4).astype(bool).copy(),
            'simulations': sims,
            'center_counts': np.ctypeslib.as_array(raw.center_counts).astype(np.int16).copy(),
            'center_braw': np.ctypeslib.as_array(raw.center_braw).astype(np.int16).copy(),
            'center_basement': np.ctypeslib.as_array(raw.center_basement).astype(np.int16).copy(),
            'center_sh_static': np.ctypeslib.as_array(raw.center_sh_static).astype(np.int16).copy(),
            'center_nether_ex': np.ctypeslib.as_array(raw.center_nether_ex).astype(np.int16).copy(),
            'center_pal_ok': np.ctypeslib.as_array(raw.center_pal_ok).astype(bool).copy(),
            'center_lsh': np.ctypeslib.as_array(raw.center_lsh).astype(np.float64).copy(),
        }

    def score_from_counts(self, counts, *, basement=None, sh_static=None, nether_ex=None, pal_ok=None,
                          lsh_override=None, detailed=True, variant='base', diagnostics=False):
        """Score synthetic per-center count arrays directly through the native scoring/quantization kernel."""
        if variant not in VARIANTS:
            raise ValueError(f'Unknown variant {variant!r}')
        cnt = np.ascontiguousarray(counts, dtype=np.int32)
        if cnt.ndim != 2 or cnt.shape[1] != 10 or not (1 <= cnt.shape[0] <= GRID_SIZE):
            raise ValueError('counts must have shape (n_centers, 10) with 1 <= n_centers <= 961')
        ncen = cnt.shape[0]

        def _opt_i32(arr):
            if arr is None:
                return None, None
            a = np.ascontiguousarray(arr, dtype=np.int32)
            if a.shape != (ncen,):
                raise ValueError(f'Expected shape ({ncen},), got {a.shape}')
            return a, a.ctypes.data_as(ctypes.POINTER(ctypes.c_int32))

        b_arr, b_ptr = _opt_i32(basement)
        sh_arr, sh_ptr = _opt_i32(sh_static)
        ex_arr, ex_ptr = _opt_i32(nether_ex)
        pal_arr = np.ascontiguousarray(pal_ok, dtype=np.uint8) if pal_ok is not None else None
        if pal_arr is not None and pal_arr.shape != (ncen,):
            raise ValueError(f'pal_ok must have shape ({ncen},)')
        pal_ptr = pal_arr.ctypes.data_as(ctypes.POINTER(ctypes.c_uint8)) if pal_arr is not None else None
        lsh_arr = np.ascontiguousarray(lsh_override, dtype=np.float64) if lsh_override is not None else None
        if lsh_arr is not None and lsh_arr.shape != (ncen,):
            raise ValueError(f'lsh_override must have shape ({ncen},)')
        lsh_ptr = lsh_arr.ctypes.data_as(ctypes.POINTER(ctypes.c_double)) if lsh_arr is not None else None

        key_out = ctypes.c_int32()
        diag = _RankDiagnostics() if diagnostics else None
        rc = self.lib.rank_score_from_counts(
            cnt.ctypes.data_as(ctypes.POINTER(ctypes.c_int32)),
            b_ptr,
            sh_ptr,
            ex_ptr,
            pal_ptr,
            lsh_ptr,
            ncen,
            int(bool(detailed)),
            VARIANTS[variant],
            ctypes.byref(key_out),
            ctypes.byref(diag) if diagnostics else None,
        )
        if rc != 0:
            raise NativeRankError(rc, 'rank_score_from_counts')
        if diagnostics:
            arr = np.ctypeslib.as_array((_RankDiagnostics * 1)(diag)).view(DIAG_DTYPE)
            return int(key_out.value), {k: (v[0] if isinstance(v, np.ndarray) else v) for k, v in _diag_array_to_dict(arr).items()}
        return int(key_out.value)


_DEFAULT_EXT = None


def default_extension():
    global _DEFAULT_EXT
    if _DEFAULT_EXT is None:
        _DEFAULT_EXT = Extension()
    return _DEFAULT_EXT


def score(ids, *, detailed, threads=1, origin=-976, variant='base', diagnostics=False):
    """Module-level scoring entry point per RANKED-CONTRACT.md using the default verified build."""
    return default_extension().score(
        ids, detailed=detailed, threads=threads, origin=origin, variant=variant, diagnostics=diagnostics
    )


def score_variants(ids, *, variants=('base', 'A', 'B', 'C'), threads=1, origin=-976, diagnostics=False):
    """Module-level fused multi-variant scoring entry point using the default verified build."""
    return default_extension().score_variants(
        ids, variants=variants, threads=threads, origin=origin, diagnostics=diagnostics
    )


def extract_family(low32, *, origin=-976, prototype=False, theta=0.03):
    """Module-level raw per-family diagnostic extraction using the default verified build."""
    return default_extension().extract_family(low32, origin=origin, prototype=prototype, theta=theta)
