"""Frozen keyed sampling: low32 permutation, unbiased center draws, control hashes, upper halves."""
import numpy as np

from . import policy as P

PERMUTATION = 'keyed-mix32-v1'
CENTER_DRAW = 'splitmix64-rejection-3844-v1'
CONTROL_HASH = 'splitmix64-low32-v1'
M32, M64 = (1 << 32) - 1, (1 << 64) - 1
_LIMIT = (1 << 32) - (1 << 32) % P.GRID_SIZE     # reject the incomplete top interval


def mix64(x):
    x = (x + 0x9E3779B97F4A7C15) & M64
    x = ((x ^ (x >> 30)) * 0xBF58476D1CE4E5B9) & M64
    x = ((x ^ (x >> 27)) * 0x94D049BB133111EB) & M64
    return x ^ (x >> 31)


def _round_keys(key):
    return [mix64((key + 0x1000 * r) & M64) & M32 for r in range(4)]


def permute(key, indices):
    """Bijective keyed map of 32-bit indices (every step is invertible mod 2^32)."""
    k0, k1, k2, k3 = (np.uint64(k) for k in _round_keys(key))
    m = np.uint64(M32)
    x = np.asarray(indices, dtype=np.uint64) & m
    x = (x + k0) & m
    x ^= x >> np.uint64(16)
    x = (x * (k1 | np.uint64(1))) & m
    x ^= x >> np.uint64(15)
    x = (x * (k2 | np.uint64(1))) & m
    x ^= x >> np.uint64(16)
    x = (x + k3) & m
    return x.astype(np.uint32)


def low32_range(order, start, end, key=None):
    """Inputs for scan indices [start, end): ascending low32 or the keyed permutation."""
    if not (type(start) is int and type(end) is int and 0 <= start <= end <= 1 << 32):
        raise ValueError('Scan range must satisfy 0 <= start <= end <= 2^32')
    idx = np.arange(start, end, dtype=np.uint64)
    if order == 'ascending':
        return idx.astype(np.uint32)
    if order == 'permutation':
        if type(key) is not int or not 0 <= key <= M64:
            raise ValueError('Permutation order needs a 64-bit key')
        return permute(key, idx)
    raise ValueError(f'Unknown scan order {order!r}')


def low32_at(order, indices, key=None):
    """low32 of arbitrary scan indices (same mapping as low32_range)."""
    idx = np.asarray(indices, dtype=np.uint64)
    if order == 'ascending':
        if len(idx) and int(idx.max()) >= 1 << 32:
            raise ValueError('Scan index outside [0, 2^32)')
        return idx.astype(np.uint32)
    if order == 'permutation':
        return permute(key, idx)
    raise ValueError(f'Unknown scan order {order!r}')


def center_draw(key, index):
    attempt = 0
    while True:
        r = mix64((key ^ mix64((index << 8) | attempt)) & M64) & M32
        if r < _LIMIT:
            return r % P.GRID_SIZE
        attempt += 1


def control_hash(key, low32):
    return mix64((key ^ (low32 * 0xD6E8FEB86659FD93)) & M64)


def control_hashes(key, low32):
    """Vectorised control_hash over a uint32 array (uint64 arithmetic wraps mod 2^64)."""
    x = np.uint64(key) ^ (np.asarray(low32, dtype=np.uint64) * np.uint64(0xD6E8FEB86659FD93))
    x = x + np.uint64(0x9E3779B97F4A7C15)
    x = (x ^ (x >> np.uint64(30))) * np.uint64(0xBF58476D1CE4E5B9)
    x = (x ^ (x >> np.uint64(27))) * np.uint64(0x94D049BB133111EB)
    return x ^ (x >> np.uint64(31))


def upper_half(offset, stride, ordinal):
    """upper = (h + k d) mod 2^32 for ordinal k in [0, 2^32); d must be odd."""
    if not (0 <= offset <= M32 and 0 < stride <= M32 and stride % 2 == 1):
        raise ValueError('Upper-half schedule needs an offset in 32 bits and an odd stride')
    if not 0 <= ordinal <= M32:
        raise ValueError('Ordinal outside [0, 2^32)')
    return (offset + ordinal * stride) & M32


def uppers(offset, stride, start, end):
    if not 0 <= start <= end <= 1 << 32:
        raise ValueError('Ordinal range outside [0, 2^32]')
    upper_half(offset, stride, 0)
    k = np.arange(start, end, dtype=np.uint64)
    return ((np.uint64(offset) + k * np.uint64(stride)) & np.uint64(M32)).astype(np.uint64)


def full_seeds(low32, offset, stride, start, end):
    """Unsigned 64-bit seeds (upper << 32) | low32 as a native-endian uint64 array."""
    return (uppers(offset, stride, start, end) << np.uint64(32)) | np.uint64(low32 & M32)


def signed(seed):
    seed = int(seed) & M64
    return seed - (1 << 64) if seed >= 1 << 63 else seed
