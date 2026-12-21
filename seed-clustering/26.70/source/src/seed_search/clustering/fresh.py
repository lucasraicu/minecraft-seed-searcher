"""Fresh family planning with low32 exclusions and prior full-64 permutation filtering."""
import numpy as np

from . import campaign as C, sampling as S
from .phase3_schedule import invert_permutation

DOMAIN = 1 << 32
U64_SPAN = 1 << 64
CHUNK_SEEDS = 1 << 18
_SCAN_MIN = 4096
_SCAN_MAX = 65536


def _validate_inputs(key, families, depth, budget, excluded, start):
    if type(key) is not int or not 0 <= key <= S.M64:
        raise ValueError('key must be a strict unsigned 64-bit integer')
    if type(families) is not int or families <= 0:
        raise ValueError('families must be a positive integer')
    if type(depth) is not int or not 0 < depth <= DOMAIN:
        raise ValueError('depth must be a positive integer <= 2^32')
    if type(budget) is not int or budget != families * depth:
        raise ValueError('budget must equal families * depth')
    if type(start) is not int or not 0 <= start <= DOMAIN:
        raise ValueError('start must be an integer in [0, 2^32]')
    if excluded is None or isinstance(excluded, (str, bytes, bytearray)):
        raise ValueError('excluded must be a collection of unsigned 32-bit integers')
    excluded_set = set()
    for x in excluded:
        if isinstance(x, bool) or not isinstance(x, (int, np.integer)) or not 0 <= int(x) <= S.M32:
            raise ValueError(f'excluded entry {x!r} must be an unsigned 32-bit integer')
        excluded_set.add(int(x))
    return excluded_set


def _compile_permutations(permutations):
    """Convert [run_key, start, end] ranges into sorted disjoint uint64 [start, end_incl] arrays."""
    if permutations is None or isinstance(permutations, (str, bytes, bytearray)):
        raise ValueError('permutations must be a sequence of [run_key, start, end]')
    intervals = []
    for entry in permutations:
        if isinstance(entry, (str, bytes, bytearray)) or len(entry) != 3:
            raise ValueError('Each permutation entry must be [run_key, start, end]')
        run_key, s, e = entry
        if type(run_key) is not int or not 0 <= run_key <= S.M64:
            raise ValueError('Permutation run_key must be a strict unsigned 64-bit integer')
        if type(s) is not int or type(e) is not int or not 0 <= s < e <= U64_SPAN:
            raise ValueError('Permutation range must satisfy 0 <= start < end <= 2^64')
        length = e - s
        if length == U64_SPAN:
            intervals.append((0, U64_SPAN))
        else:
            a = (run_key + s) & S.M64
            b = a + length
            if b <= U64_SPAN:
                intervals.append((a, b))
            else:
                intervals.append((a, U64_SPAN))
                intervals.append((0, b - U64_SPAN))
    if not intervals:
        return None, None
    intervals.sort()
    merged = []
    for lo, hi in intervals:
        if merged and lo <= merged[-1][1]:
            if hi > merged[-1][1]:
                merged[-1] = (merged[-1][0], hi)
        else:
            merged.append((lo, hi))
    if len(merged) == 1 and merged[0] == (0, U64_SPAN):
        raise ValueError('Prior permutation exposure covers the entire 64-bit seed space')
    starts = np.array([lo for lo, _ in merged], dtype=np.uint64)
    ends_incl = np.array([hi - 1 for _, hi in merged], dtype=np.uint64)
    return starts, ends_incl


def _hits_permutations(seeds, starts, ends_incl):
    """Vectorized membership check via invert_permutation + sorted intervals + searchsorted."""
    x = invert_permutation(seeds)
    pos = np.searchsorted(starts, x, side='right')
    cand = np.maximum(pos - 1, 0)
    return (pos > 0) & (x <= ends_incl[cand])


def _filter_batch(key, batch, depth, starts, ends_incl, ord_k):
    """Return subset of `batch` whose seeds [0, depth) do not intersect prior permutations."""
    if depth > CHUNK_SEEDS:
        kept = []
        for low in batch:
            h, d = C.family_schedule(key, low)
            for a in range(0, depth, CHUNK_SEEDS):
                b = min(a + CHUNK_SEEDS, depth)
                if _hits_permutations(S.full_seeds(low, h, d, a, b), starts, ends_incl).any():
                    break
            else:
                kept.append(low)
        return kept
    hs = np.empty(len(batch), dtype=np.uint64)
    ds = np.empty(len(batch), dtype=np.uint64)
    for i, low in enumerate(batch):
        hs[i], ds[i] = C.family_schedule(key, low)
    lows_u64 = np.asarray(batch, dtype=np.uint64)
    uppers = (hs[:, None] + ord_k[None, :] * ds[:, None]) & np.uint64(S.M32)
    seeds = ((uppers << np.uint64(32)) | lows_u64[:, None]).ravel()
    bad = _hits_permutations(seeds, starts, ends_incl).reshape(len(batch), depth).any(axis=1)
    return [low for low, hit in zip(batch, bad.tolist()) if not hit]


def plan(key, families, depth, budget, excluded, permutations, *, start=0):
    """Select `families` fresh low32 units in keyed scan order without replacement."""
    excluded_set = _validate_inputs(key, families, depth, budget, excluded, start)
    starts, ends_incl = _compile_permutations(permutations)
    if families > DOMAIN - start:
        raise ValueError('Exhausted scan domain [start, 2^32) before finding enough fresh families')

    chosen = []
    scan_idx = start
    if starts is None:
        while len(chosen) < families:
            if scan_idx >= DOMAIN:
                raise ValueError('Exhausted scan domain [start, 2^32) before finding enough fresh families')
            need = families - len(chosen)
            span = DOMAIN - scan_idx
            step = min(_SCAN_MAX, max(_SCAN_MIN, need), span) if excluded_set else min(_SCAN_MAX, need, span)
            lows = S.low32_range('permutation', scan_idx, scan_idx + step, key)
            scan_idx += step
            for low in lows.tolist():
                if low not in excluded_set:
                    chosen.append(low)
                    if len(chosen) == families:
                        break
        return [{'kind': 'family', 'low32': low} for low in chosen]

    max_group = max(1, CHUNK_SEEDS // depth)
    ord_k = np.arange(depth, dtype=np.uint64) if depth <= CHUNK_SEEDS else None
    buf = []
    slack = 1
    while len(chosen) < families:
        remaining = families - len(chosen)
        want = min(max_group, max(remaining, slack))
        while len(buf) < want and scan_idx < DOMAIN:
            step = min(max(_SCAN_MIN, want - len(buf)), DOMAIN - scan_idx)
            lows = S.low32_range('permutation', scan_idx, scan_idx + step, key)
            scan_idx += step
            if excluded_set:
                buf.extend(x for x in lows.tolist() if x not in excluded_set)
            else:
                buf.extend(lows.tolist())
        if not buf or (scan_idx == DOMAIN and len(buf) < remaining):
            raise ValueError('Exhausted scan domain [start, 2^32) before finding enough fresh families')
        batch = buf[:want]
        del buf[:want]
        kept = _filter_batch(key, batch, depth, starts, ends_incl, ord_k)
        if len(kept) < len(batch):
            slack = min(max_group, max(slack * 2, 8))
        else:
            slack = 1
        chosen.extend(kept[:remaining])

    return [{'kind': 'family', 'low32': low} for low in chosen]


def compile_permutations(permutations):
    """Public wrapper returning compiled (starts, ends_incl) uint64 arrays for permutation checks."""
    return _compile_permutations(permutations)


def interval_hits_permutations(low32, offset, stride, start_ord, end_ord, permutations=None, *, compiled=None):
    """Return True if any seed of (low32, offset, stride) over [start_ord, end_ord) hits permutations."""
    if isinstance(low32, bool) or not isinstance(low32, (int, np.integer)) or not 0 <= int(low32) <= S.M32:
        raise ValueError('low32 must be an unsigned 32-bit integer')
    if type(start_ord) is not int or type(end_ord) is not int or not 0 <= start_ord <= end_ord <= DOMAIN:
        raise ValueError('Ordinal range must satisfy 0 <= start_ord <= end_ord <= 2^32')
    S.upper_half(offset, stride, 0)
    if end_ord == start_ord:
        return False
    if compiled is None:
        starts, ends_incl = _compile_permutations(permutations if permutations is not None else [])
    else:
        starts, ends_incl = compiled
    if starts is None:
        return False
    low = int(low32)
    for a in range(start_ord, end_ord, CHUNK_SEEDS):
        b = min(a + CHUNK_SEEDS, end_ord)
        if _hits_permutations(S.full_seeds(low, offset, stride, a, b), starts, ends_incl).any():
            return True
    return False


def scan_block(key, count, excluded, *, start=0):
    """Collect `count` eligible low32 values in keyed-mix32-v1 scan order from `start`, skipping `excluded`.

    Returns (low32_array, next_start, skipped_count).
    """
    if type(key) is not int or not 0 <= key <= S.M64:
        raise ValueError('key must be a strict unsigned 64-bit integer')
    if type(count) is not int or count <= 0:
        raise ValueError('count must be a positive integer')
    if type(start) is not int or not 0 <= start <= DOMAIN:
        raise ValueError('start must be an integer in [0, 2^32]')
    if excluded is None or isinstance(excluded, (str, bytes, bytearray)):
        raise ValueError('excluded must be a collection of unsigned 32-bit integers')
    excluded_set = set()
    for x in excluded:
        if isinstance(x, bool) or not isinstance(x, (int, np.integer)) or not 0 <= int(x) <= S.M32:
            raise ValueError(f'excluded entry {x!r} must be an unsigned 32-bit integer')
        excluded_set.add(int(x))
    if count > DOMAIN - start:
        raise ValueError('Exhausted scan domain [start, 2^32) before finding enough eligible families')

    chosen = np.empty(count, dtype=np.uint32)
    filled = 0
    skipped = 0
    scan_idx = start
    while filled < count:
        if scan_idx >= DOMAIN:
            raise ValueError('Exhausted scan domain [start, 2^32) before finding enough eligible families')
        need = count - filled
        span = DOMAIN - scan_idx
        step = min(_SCAN_MAX, max(_SCAN_MIN, need), span) if excluded_set else min(_SCAN_MAX, need, span)
        lows = S.low32_range('permutation', scan_idx, scan_idx + step, key)
        if not excluded_set:
            take = min(need, len(lows))
            chosen[filled:filled + take] = lows[:take]
            filled += take
            scan_idx += take
            continue
        for i, low in enumerate(lows.tolist()):
            scan_idx += 1
            if low in excluded_set:
                skipped += 1
            else:
                chosen[filled] = low
                filled += 1
                if filled == count:
                    break
    return chosen, scan_idx, skipped
