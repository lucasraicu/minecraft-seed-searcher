"""Durable compact binary storage, monotone quantization, checksums and bounded top-K selection.

Stores three compact layers per scan (plus an optional 16-byte all-family feature layer):
1. `prelim.bin`      uint16 preliminary codes in scan order (code 0 reserved for unavailable/zero mass)
2. `survivors.bin`   (uint32 low32, int32 detailed_key) structured records for pass-2 survivors
3. `top1pct.bin`     64-byte fixed records for the global top-K finalists
4. `features.bin`    optional 16-byte feature summaries per family

Original signed int32 keys are always used for selection before quantization; uint16 codes are
monotone and never used without regenerating exact keys for any ambiguous cutoff bin.
"""
import hashlib
import json
import os
import shutil
from pathlib import Path

import numpy as np

from . import policy as P, runs

STORAGE_SCHEMA = 'ranked-storage-v1'
INT32_MIN = -(1 << 31)
INT32_MAX = (1 << 31) - 1
PRELIM_UNAVAILABLE = 0
PRELIM_MAX = 65535
U8_UNAVAILABLE = 255
U16_UNAVAILABLE = 65535

FLAG_ZERO_MASS = 1 << 0
FLAG_MISSING_STRONGHOLD = 1 << 1
FLAG_MISSING_NETHER = 1 << 2
FLAG_MISSING_VILLAGE_SIM = 1 << 3
FLAG_CLIPPED_COUNTS = 1 << 4
FLAG_CLIPPED_PRELIM = 1 << 5
FLAG_CLIPPED_FEATURE = 1 << 6

GROUP_NAMES = (
    'mansion', 'outpost', 'village', 'monument', 'ancient_city',
    'pool', 'shipwreck', 'port', 'fortress', 'bastion',
)

SURVIVOR_DTYPE = np.dtype([('low32', '<u4'), ('detailed_key', '<i4')])

TOP_RECORD_DTYPE = np.dtype([
    ('low32', '<u4'),
    ('detailed_key', '<i4'),
    ('prelim_key', '<i4'),
    ('peak_log_q', '<i4'),
    ('stronghold_term_q', '<i4'),
    ('nether_term_q', '<i4'),
    ('center_x', '<i2'),
    ('center_z', '<i2'),
    ('feasible_centers', '<u2'),
    ('effective_centers_q', '<u2'),
    ('center_counts', '<u1', (10,)),
    ('basement_eligible', '<u1'),
    ('stronghold_count', '<u1'),
    ('weighted_counts_q', '<u1', (10,)),
    ('flags', '<u2'),
    ('village_sim_term_q', '<i4'),
    ('scan_index', '<u4'),
])
assert TOP_RECORD_DTYPE.itemsize == 64

FEATURE_RECORD_DTYPE = np.dtype([
    ('weighted_counts_q', '<u1', (10,)),
    ('stronghold_term_q', '<u1'),
    ('nether_term_q', '<u1'),
    ('feasible_centers', '<u2'),
    ('effective_centers_q4', '<u1'),
    ('flags', '<u1'),
])
assert FEATURE_RECORD_DTYPE.itemsize == 16


class StorageError(RuntimeError):
    pass


def sha256_file(path):
    with open(path, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def atomic_write_bytes(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f'.{path.name}.{os.getpid()}.tmp')
    try:
        with open(tmp, 'xb') as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
        fd = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
    finally:
        tmp.unlink(missing_ok=True)


def atomic_write_array(path, arr):
    arr = np.ascontiguousarray(arr)
    atomic_write_bytes(path, memoryview(arr).cast("B") if arr.size else b"")


def read_array(path, dtype):
    path = Path(path)
    data = path.read_bytes()
    dt = np.dtype(dtype)
    if len(data) % dt.itemsize != 0:
        raise StorageError(f'{path.name}: byte length {len(data)} is not a multiple of itemsize {dt.itemsize}')
    return np.frombuffer(data, dtype=dt).copy()


def estimate_storage_bytes(total_families, *, pass_fraction=0.05, top_fraction=0.01, include_features=False):
    """Conservative byte estimate for compact or feature-enabled ranked storage."""
    if total_families <= 0:
        return 0
    prelim_bytes = total_families * 2
    survivor_count = int(np.ceil(total_families * pass_fraction))
    survivor_bytes = survivor_count * SURVIVOR_DTYPE.itemsize
    top_count = max(1, int(np.ceil(total_families * top_fraction)))
    top_bytes = top_count * TOP_RECORD_DTYPE.itemsize
    feature_bytes = total_families * FEATURE_RECORD_DTYPE.itemsize if include_features else 0
    metadata_margin = 4 << 20
    return int(prelim_bytes + survivor_bytes + top_bytes + feature_bytes + metadata_margin)


def check_disk_space(root, needed_bytes, *, margin_factor=2.0):
    root = Path(root)
    probe = root
    while not probe.exists():
        if probe.parent == probe:
            break
        probe = probe.parent
    free = shutil.disk_usage(probe).free
    required = int(needed_bytes * margin_factor)
    if free < required:
        raise StorageError(f'Insufficient disk space at {probe}: need {required} bytes, {free} free')
    return {'free_bytes': free, 'required_bytes': required}


class MonotoneQuantizer:
    """Order-preserving int32 -> uint16 quantizer with code 0 reserved for INT32_MIN."""

    def __init__(self, lo_key=-10_000_000, hi_key=10_000_000):
        lo = int(lo_key)
        hi = int(hi_key)
        if lo <= INT32_MIN or hi > INT32_MAX or lo >= hi:
            raise ValueError('Quantizer bounds must satisfy INT32_MIN < lo_key < hi_key <= INT32_MAX')
        self.lo_key = lo
        self.hi_key = hi
        self._span = hi - lo

    def encode(self, keys):
        arr = np.asarray(keys, dtype=np.int64)
        codes = np.zeros(arr.shape, dtype=np.uint16)
        valid = arr > INT32_MIN
        if np.any(valid):
            v = arr[valid]
            clipped = np.clip(v, self.lo_key, self.hi_key)
            # Map [lo_key, hi_key] monotonically into [1, 65535].
            scaled = 1 + ((clipped - self.lo_key) * (PRELIM_MAX - 1)) // self._span
            codes[valid] = np.clip(scaled, 1, PRELIM_MAX).astype(np.uint16)
        return codes

    def bin_bounds(self, code):
        c = int(code)
        if c == PRELIM_UNAVAILABLE:
            return (INT32_MIN, INT32_MIN)
        if not 1 <= c <= PRELIM_MAX:
            raise ValueError(f'Invalid preliminary code {c}')
        if c == 1:
            lo = INT32_MIN + 1
        else:
            # Smallest k with 1 + ((k - lo_key) * 65534) // span >= c
            lo = self.lo_key + ((c - 1) * self._span + (PRELIM_MAX - 2)) // (PRELIM_MAX - 1)
        if c == PRELIM_MAX:
            hi = INT32_MAX
        else:
            # Largest k with 1 + ((k - lo_key) * 65534) // span <= c
            hi = self.lo_key + (c * self._span - 1) // (PRELIM_MAX - 1)
        return (int(lo), int(hi))

    def to_dict(self):
        return {'type': 'monotone-linear-u16-v1', 'lo_key': self.lo_key, 'hi_key': self.hi_key,
                'reserved_unavailable': PRELIM_UNAVAILABLE}

    @classmethod
    def from_dict(cls, data):
        if data.get('type') != 'monotone-linear-u16-v1' or data.get('reserved_unavailable') != PRELIM_UNAVAILABLE:
            raise StorageError('Unsupported quantizer specification')
        return cls(int(data['lo_key']), int(data['hi_key']))


def select_original_keys(ids, keys, keep_count):
    """Select up to `keep_count` feasible indices using exact signed int32 keys and ascending uint32 ID."""
    ids_u32 = np.asarray(ids, dtype=np.uint32)
    keys_i32 = np.asarray(keys, dtype=np.int32)
    if ids_u32.ndim != 1 or keys_i32.shape != ids_u32.shape:
        raise ValueError('ids and keys must be 1D arrays of equal length')
    if keep_count < 0:
        raise ValueError('keep_count must be non-negative')
    feasible_idx = np.flatnonzero(keys_i32 > INT32_MIN)
    feasible_count = int(feasible_idx.size)
    if keep_count == 0 or feasible_count == 0:
        return np.empty(0, dtype=np.int64), {
            'feasible_count': feasible_count,
            'kept_count': 0,
            'shortfall': max(0, keep_count - feasible_count),
            'boundary_key': None,
            'next_key': None,
            'tie_at_boundary': False,
        }
    # Pack the exact signed-key/unsigned-ID order before partitioning.
    packed = ((np.int64(INT32_MAX) - keys_i32[feasible_idx].astype(np.int64)).astype(np.uint64)
              << np.uint64(32)) | ids_u32[feasible_idx].astype(np.uint64)
    if keep_count < feasible_count:
        order = np.argpartition(packed, keep_count)[:keep_count + 1]
        order = order[np.argsort(packed[order])]
    else:
        order = np.argsort(packed)
    picked = feasible_idx[order[:keep_count]]
    boundary_key = int(keys_i32[picked[-1]])
    next_key = int(keys_i32[feasible_idx[order[keep_count]]]) if len(order) > keep_count else None
    return picked, {
        'feasible_count': feasible_count,
        'kept_count': int(picked.size),
        'shortfall': max(0, keep_count - feasible_count),
        'boundary_key': boundary_key,
        'next_key': next_key,
        'tie_at_boundary': next_key == boundary_key,
    }


def select_from_quantized_bin(ids, prelim_codes, keep_count, score_fn, *,
                              detailed=False, variant='base', origin=-976, threads=1):
    """Select top `keep_count` feasible items from quantized uint16 codes, regenerating exact keys for
    every item in the cutoff bin (including clipped ties at bin 1 or 65535)."""
    ids_u32 = np.asarray(ids, dtype=np.uint32)
    codes = np.asarray(prelim_codes, dtype=np.uint16)
    if ids_u32.ndim != 1 or codes.shape != ids_u32.shape:
        raise ValueError('ids and prelim_codes must be 1D arrays of equal length')
    feasible_mask = codes > PRELIM_UNAVAILABLE
    feasible_idx = np.flatnonzero(feasible_mask)
    feasible_count = int(feasible_idx.size)
    if keep_count <= 0 or feasible_count == 0:
        return np.empty(0, dtype=np.int64), {'regenerated': 0, 'cutoff_code': None,
                                             'feasible_count': feasible_count, 'shortfall': max(0, keep_count)}

    take_total = min(keep_count, feasible_count)
    # Histogram over uint16 codes [1..65535] from high to low.
    hist = np.bincount(codes[feasible_idx], minlength=PRELIM_MAX + 1)
    cum = 0
    cutoff_code = 1
    for c in range(PRELIM_MAX, 0, -1):
        cum += int(hist[c])
        if cum >= take_total:
            cutoff_code = c
            break

    strict_above = np.flatnonzero(codes > cutoff_code)
    boundary_bin = np.flatnonzero(codes == cutoff_code)
    need_from_bin = take_total - int(strict_above.size)

    # Regenerate exact keys for the entire boundary bin (never trust quantized ties inside cutoff_code).
    regen_keys = np.asarray(
        score_fn(ids_u32[boundary_bin], detailed=detailed, threads=threads, origin=origin, variant=variant,
                 diagnostics=False),
        dtype=np.int32,
    )
    if regen_keys.shape != boundary_bin.shape:
        raise StorageError('score_fn returned mismatched shape during cutoff bin regeneration')
    sub_picked, _ = select_original_keys(ids_u32[boundary_bin], regen_keys, need_from_bin)

    # Order strict_above roughly descending by code (caller wanting exact global order uses detailed keys);
    # keep boundary selection exact.
    if strict_above.size:
        above_order = np.lexsort((ids_u32[strict_above].astype(np.uint64), -codes[strict_above].astype(np.int64)))
        strict_above = strict_above[above_order]
    selected_idx = np.concatenate([strict_above, boundary_bin[sub_picked]])
    return selected_idx, {
        'regenerated': int(boundary_bin.size),
        'cutoff_code': int(cutoff_code),
        'strict_above': int(strict_above.size),
        'feasible_count': feasible_count,
        'kept_count': int(selected_idx.size),
        'shortfall': max(0, keep_count - feasible_count),
    }


def _opt_u8(val, *, scale=1.0, offset=0):
    if val is None:
        return U8_UNAVAILABLE, False
    q = int(round(float(val) * scale + offset))
    if q < 0:
        return 0, True
    if q >= U8_UNAVAILABLE:
        return U8_UNAVAILABLE - 1, True
    return q, False


def _opt_i32(val):
    return INT32_MIN if val is None else int(val)


def pack_top_record(*, low32, detailed_key, prelim_key=INT32_MIN, peak_log_q=None,
                    stronghold_term_q=None, nether_term_q=None, village_sim_term_q=None,
                    center_x=0, center_z=0, feasible_centers=0, effective_centers=None,
                    center_counts=None, basement_eligible=None, stronghold_count=None,
                    weighted_counts=None, flags=0, scan_index=0):
    """Pack one 64-byte TOP_RECORD_DTYPE row explicitly preserving missing sentinels."""
    rec = np.zeros(1, dtype=TOP_RECORD_DTYPE)
    f = int(flags)
    if int(detailed_key) == INT32_MIN:
        f |= FLAG_ZERO_MASS
    if stronghold_term_q is None:
        f |= FLAG_MISSING_STRONGHOLD
    if nether_term_q is None:
        f |= FLAG_MISSING_NETHER
    if village_sim_term_q is None:
        f |= FLAG_MISSING_VILLAGE_SIM

    rec['low32'][0] = int(low32) & 0xFFFFFFFF
    rec['detailed_key'][0] = int(detailed_key)
    rec['prelim_key'][0] = int(prelim_key)
    rec['peak_log_q'][0] = _opt_i32(peak_log_q)
    rec['stronghold_term_q'][0] = _opt_i32(stronghold_term_q)
    rec['nether_term_q'][0] = _opt_i32(nether_term_q)
    rec['village_sim_term_q'][0] = _opt_i32(village_sim_term_q)
    rec['center_x'][0] = int(center_x)
    rec['center_z'][0] = int(center_z)
    rec['feasible_centers'][0] = U16_UNAVAILABLE if feasible_centers is None else int(feasible_centers)
    if effective_centers is None:
        rec['effective_centers_q'][0] = U16_UNAVAILABLE
    else:
        eff_q = int(round(float(effective_centers) * 32.0))
        if eff_q >= U16_UNAVAILABLE:
            eff_q = U16_UNAVAILABLE - 1
            f |= FLAG_CLIPPED_FEATURE
        rec['effective_centers_q'][0] = max(0, eff_q)

    for i in range(10):
        c_val = None if center_counts is None else center_counts[i]
        q_c, cl_c = _opt_u8(c_val, scale=1.0)
        rec['center_counts'][0, i] = q_c
        w_val = None if weighted_counts is None else weighted_counts[i]
        q_w, cl_w = _opt_u8(w_val, scale=4.0)
        rec['weighted_counts_q'][0, i] = q_w
        if cl_c or cl_w:
            f |= FLAG_CLIPPED_COUNTS

    q_base, cl_base = _opt_u8(basement_eligible, scale=1.0)
    q_sh, cl_sh = _opt_u8(stronghold_count, scale=1.0)
    if cl_base or cl_sh:
        f |= FLAG_CLIPPED_COUNTS
    rec['basement_eligible'][0] = q_base
    rec['stronghold_count'][0] = q_sh
    rec['flags'][0] = f
    rec['scan_index'][0] = int(scan_index) & 0xFFFFFFFF
    return rec[0]


def unpack_top_record(rec):
    """Unpack one TOP_RECORD_DTYPE element into a structured Python dict honoring missing codes."""
    def opt_i32(x):
        xi = int(x)
        return None if xi == INT32_MIN else xi

    def opt_u8(x, scale=1.0):
        xi = int(x)
        return None if xi == U8_UNAVAILABLE else xi / scale

    eff_raw = int(rec['effective_centers_q'])
    feas_raw = int(rec['feasible_centers'])
    return {
        'low32': int(rec['low32']),
        'detailed_key': int(rec['detailed_key']),
        'prelim_key': opt_i32(rec['prelim_key']),
        'peak_log_q': opt_i32(rec['peak_log_q']),
        'stronghold_term_q': opt_i32(rec['stronghold_term_q']),
        'nether_term_q': opt_i32(rec['nether_term_q']),
        'village_sim_term_q': opt_i32(rec['village_sim_term_q']),
        'center': [int(rec['center_x']), int(rec['center_z'])],
        'feasible_centers': None if feas_raw == U16_UNAVAILABLE else feas_raw,
        'effective_centers': None if eff_raw == U16_UNAVAILABLE else eff_raw / 32.0,
        'center_counts': [None if int(v) == U8_UNAVAILABLE else int(v) for v in rec['center_counts']],
        'basement_eligible': None if int(rec['basement_eligible']) == U8_UNAVAILABLE else int(rec['basement_eligible']),
        'stronghold_count': None if int(rec['stronghold_count']) == U8_UNAVAILABLE else int(rec['stronghold_count']),
        'weighted_counts': [opt_u8(v, 4.0) for v in rec['weighted_counts_q']],
        'flags': int(rec['flags']),
        'scan_index': int(rec['scan_index']),
    }


def pack_feature_record(*, weighted_counts=None, stronghold_term=None, nether_term=None,
                        feasible_centers=None, effective_centers=None, flags=0):
    """Pack the conditional 16-byte all-family feature record per the Phase 3 feature contract."""
    rec = np.zeros(1, dtype=FEATURE_RECORD_DTYPE)
    f = int(flags)
    for i in range(10):
        w_val = None if weighted_counts is None else weighted_counts[i]
        q_w, cl_w = _opt_u8(w_val, scale=4.0)
        rec['weighted_counts_q'][0, i] = q_w
        if cl_w:
            f |= FLAG_CLIPPED_FEATURE
    if stronghold_term is None:
        rec['stronghold_term_q'][0] = U8_UNAVAILABLE
        f |= FLAG_MISSING_STRONGHOLD
    else:
        q_s, cl_s = _opt_u8(stronghold_term, scale=32.0, offset=128)
        rec['stronghold_term_q'][0] = q_s
        if cl_s:
            f |= FLAG_CLIPPED_FEATURE
    if nether_term is None:
        rec['nether_term_q'][0] = U8_UNAVAILABLE
        f |= FLAG_MISSING_NETHER
    else:
        q_n, cl_n = _opt_u8(nether_term, scale=128.0)
        rec['nether_term_q'][0] = q_n
        if cl_n:
            f |= FLAG_CLIPPED_FEATURE
    rec['feasible_centers'][0] = U16_UNAVAILABLE if feasible_centers is None else int(feasible_centers)
    if effective_centers is None:
        rec['effective_centers_q4'][0] = U8_UNAVAILABLE
    else:
        q_e, cl_e = _opt_u8(effective_centers, scale=0.25)
        rec['effective_centers_q4'][0] = q_e
        if cl_e:
            f |= FLAG_CLIPPED_FEATURE
    if feasible_centers == 0:
        f |= FLAG_ZERO_MASS
    rec['flags'][0] = f
    return rec[0]


def unpack_feature_record(rec):
    sh = int(rec['stronghold_term_q'])
    ne = int(rec['nether_term_q'])
    fc = int(rec['feasible_centers'])
    ec = int(rec['effective_centers_q4'])
    return {
        'weighted_counts': [None if int(v) == U8_UNAVAILABLE else int(v) / 4.0 for v in rec['weighted_counts_q']],
        'stronghold_term': None if sh == U8_UNAVAILABLE else (sh - 128) / 32.0,
        'nether_term': None if ne == U8_UNAVAILABLE else ne / 128.0,
        'feasible_centers': None if fc == U16_UNAVAILABLE else fc,
        'effective_centers': None if ec == U8_UNAVAILABLE else ec * 4.0,
        'flags': int(rec['flags']),
    }


class BoundedTopK:
    """Merge batches exactly. A skewed group can supply the entire global top K."""

    def __init__(self, k):
        if type(k) is not int or k <= 0:
            raise ValueError('k must be a positive integer')
        self.k = k
        self.parts = []
        self.size = 0

    def offer_records(self, records):
        arr = np.asarray(records, dtype=TOP_RECORD_DTYPE)
        self.parts.append(arr)
        self.size += len(arr)
        if self.size > 2 * self.k:
            merged = self.finalize()
            self.parts, self.size = [merged], len(merged)

    def finalize(self):
        if not self.parts:
            return np.empty(0, dtype=TOP_RECORD_DTYPE)
        a = np.concatenate(self.parts)
        idx, _ = select_original_keys(a['low32'], a['detailed_key'], self.k)
        return a[idx]


def native_records(ids, keys, prelim, indices, diag, origin):
    """Vectorized 64-byte records. Counts follow the native order, not policy.TYPES."""
    out = np.zeros(len(ids), dtype=TOP_RECORD_DTYPE)
    out['low32'], out['detailed_key'] = ids, keys
    out['prelim_key'], out['scan_index'] = prelim, indices
    out['center_x'] = origin + 64 * (diag['best_center'] // 31)
    out['center_z'] = origin + 64 * (diag['best_center'] % 31)
    out['feasible_centers'] = diag['feasible_centers']
    out['effective_centers_q'] = np.rint(diag['effective_centers'] * 32)
    for dest, src in [('peak_log_q', 'peak'), ('stronghold_term_q', 'weighted_lsh'),
                      ('nether_term_q', 'weighted_nether_bonus')]:
        values = np.rint(diag[src] * 1e6)
        if not np.all(np.isfinite(values) & (values > INT32_MIN) & (values <= INT32_MAX)):
            raise StorageError('Invalid compact log term ' + src)
        out[dest] = values
    out['center_counts'] = diag['best_counts']
    out['basement_eligible'] = diag['best_basement']
    out['stronghold_count'] = diag['best_static']
    # The simulation term is joint with static strongholds. It has no additive split.
    out['village_sim_term_q'] = INT32_MIN
    out['flags'] = FLAG_MISSING_VILLAGE_SIM
    w = np.rint(diag['weighted_counts'] * 4)
    out['flags'][np.any(w > 254, axis=1)] |= FLAG_CLIPPED_COUNTS
    out['weighted_counts_q'] = np.minimum(w, 254)
    return out


def group_dir(scan_dir, group_idx):
    return Path(scan_dir) / 'groups' / f'group_{group_idx:04d}'


def write_group(scan_dir, group_idx, *, prelim_codes, survivors, top_records, block_meta,
                features=None, identity_digest=None):
    """Persist one group's binary layers, compute SHA-256 checksums, and atomically publish
    `group_manifest.json` last."""
    gdir = group_dir(scan_dir, group_idx)
    gdir.mkdir(parents=True, exist_ok=True)
    files = {}
    items = [
        ('prelim.bin', np.asarray(prelim_codes, dtype='<u2')),
        ('survivors.bin', np.asarray(survivors, dtype=SURVIVOR_DTYPE)),
        ('top_candidates.bin', np.asarray(top_records, dtype=TOP_RECORD_DTYPE)),
    ]
    if features is not None:
        items.append(('features.bin', np.asarray(features, dtype=FEATURE_RECORD_DTYPE)))
    for fname, arr in items:
        fpath = gdir / fname
        atomic_write_array(fpath, arr)
        files[fname] = {'size': int(fpath.stat().st_size), 'sha256': sha256_file(fpath), 'count': int(len(arr))}

    manifest = {
        'schema': STORAGE_SCHEMA,
        'identity_digest': identity_digest,
        'group_idx': int(group_idx),
        'status': 'complete',
        'blocks': block_meta,
        'files': files,
    }
    manifest['digest'] = P.digest({k: v for k, v in manifest.items() if k != 'digest'})
    runs.atomic_write(gdir / 'group_manifest.json', P.canonical(manifest) + '\n')
    return manifest


def verify_group(scan_dir, group_idx, *, expected_len=None, expect_features=False):
    """Verify group manifest, exact file sizes, SHA-256 checksums and array ordering.
    Returns (True, manifest) or (False, reason).
    """
    gdir = group_dir(scan_dir, group_idx)
    mpath = gdir / 'group_manifest.json'
    if gdir.is_symlink() or mpath.is_symlink() or not mpath.is_file():
        return False, 'missing group_manifest.json'
    try:
        manifest = json.loads(mpath.read_text())
    except (OSError, json.JSONDecodeError) as exc:
        return False, f'corrupt group_manifest.json: {exc}'
    if manifest.get('schema') != STORAGE_SCHEMA or manifest.get('group_idx') != group_idx or \
            manifest.get('status') != 'complete':
        return False, 'invalid group manifest header'
    expected_digest = P.digest({k: v for k, v in manifest.items() if k != 'digest'})
    if manifest.get('digest') != expected_digest:
        return False, 'group manifest digest mismatch'
    required = {'prelim.bin', 'survivors.bin'}
    if 'global_top_sha256' not in manifest:
        required.add('top_candidates.bin')
    if expect_features:
        required.add('features.bin')
    files = manifest.get('files') or {}
    if set(files) != required:
        return False, 'missing required files in group manifest'
    for fname, meta in files.items():
        fpath = gdir / fname
        if not fpath.is_file() or fpath.is_symlink():
            return False, f'missing or invalid file {fname}'
        if fpath.stat().st_size != meta.get('size'):
            return False, f'size mismatch for {fname}'
        if sha256_file(fpath) != meta.get('sha256'):
            return False, f'checksum mismatch for {fname}'
    if expected_len is not None and files['prelim.bin']['count'] != expected_len:
        return False, f'prelim length {files["prelim.bin"]["count"]} != {expected_len}'
    if expect_features and files['features.bin']['count'] != files['prelim.bin']['count']:
        return False, 'features length disagrees with prelim length'
    try:
        surv = read_array(gdir / 'survivors.bin', SURVIVOR_DTYPE)
        if len(surv) != sum(b['survivors'] for b in manifest['blocks']):
            return False, 'survivor count drift'
        offset = 0
        for block in manifest['blocks']:
            rows = surv[offset:offset + block['survivors']]
            if hashlib.sha256(rows.tobytes()).hexdigest() != block['shortlist_digest']:
                return False, 'block shortlist drift'
            offset += len(rows)
        if 'global_top_sha256' in manifest:
            return True, manifest
        top = read_array(gdir / 'top_candidates.bin', TOP_RECORD_DTYPE)
        if np.any(top['detailed_key'] == INT32_MIN):
            return False, 'top_candidates contains INT32_MIN'
        if len(top) > 1:
            keys = top['detailed_key'].astype(np.int64)
            lows = top['low32'].astype(np.uint64)
            if np.any((keys[:-1] < keys[1:]) | ((keys[:-1] == keys[1:]) & (lows[:-1] >= lows[1:]))):
                return False, 'top_candidates not ordered by descending key, ascending low32'
    except StorageError as exc:
        return False, str(exc)
    return True, manifest
