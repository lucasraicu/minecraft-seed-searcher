"""Independent Python/NumPy reference for Bedrock 26.70 family ranking.

Implements the frozen v1 contract (RANKED-CONTRACT.md) using standard library + NumPy only:
- Binary64 lookup tables for the 10 structure groups (counts 0..200) and the candidate's
  mutually exclusive shared-slot DP (total 0..64, basement-eligible 0..64).
- Independent position counting on 31x31 grids (origin -976 or -960, step 64, half-open
  bounds: Overworld unscaled +/-1024, Nether scaled x8 +/-4096).
- Deterministic 48-replicate village-stronghold simulation (MT19937 + SplitMix64),
  Nether palette 5-biome gate, Nether proximity/treasure extras, and stable log-mean-exp
  over all 961 centers with nearest-even int32 quantization (scale 1,000,000).
- Separate reproduction helper for the archived rank4 column-0 (binary32 LUT) and
  grid/pool diagnostic comparisons.
"""
from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
import math
from typing import Iterable, Mapping, Sequence

import numpy as np

# ---- Constants ----------------------------------------------------------------------------------

GROUP_ORDER = (
    'man',
    'out',
    'vil',
    'mon',
    'city',
    'pool',
    'ship',
    'port',
    'fort',
    'bast',
)
NETHER_GROUPS = frozenset({'fort', 'bast'})

# (floor, probability, points LUT from floor)
GROUP_SPECS = {
    'man': (1, 0.012, (0, 45, 70)),
    'out': (1, 0.46, (0, 20, 40, 50)),
    'vil': (6, 0.437, (0, 10, 20, 30, 40, 50)),
    'mon': (1, 0.085, (0, 25, 40, 50)),
    'city': (2, 0.098, (0, 20, 40, 55, 65)),
    'ship': (4, 0.18, (0, 5, 10, 15, 20)),
    'port': (8, 1.0, (0, 5, 10, 15, 20)),
    'fort': (1, 1.0, (0, 20, 35, 50)),
    'bast': (2, 1.0, (0, 20, 35, 50)),
}

# Prototype independent pool (reproduction only)
PROTOTYPE_POOL_SPECS = (
    (1, 0.11, (0, 25, 45, 60)),      # desert pyramid
    (0, 0.028, (0, 20, 40, 50)),     # jungle temple
    (0, 0.0037, (0, 25, 40, 50)),    # swamp hut
    (0, 0.0098, (0, 30, 50)),        # igloo (basement)
)

# Candidate mutually exclusive shared-slot probabilities
CANDIDATE_POOL_PROBS = {
    'desert': 0.11,
    'jungle': 0.028,
    'hut': 0.0037,
    'igloo_basement': 0.0196,  # on basement-eligible slots only (models 0.0098 marginal)
}
CANDIDATE_POOL_PTS = {
    'desert': (0, 25, 45, 60),   # floor 1 applied after allocation
    'jungle': (0, 20, 40, 50),   # floor 0
    'hut': (0, 25, 40, 50),      # floor 0
    'igloo': (0, 30, 50),        # floor 0
}

MAX_COUNT = 200
MAX_SLOTS = 64

GRID_N = 31
GRID_STEP = 64
GRID_SIZE = GRID_N * GRID_N
VALID_ORIGINS = (-976, -960)
OW_HALF = 1024
NETHER_HALF_SCALED = 4096

SH_REPS = 48
SH_PV = 0.437
SH_POINTS = (0, 30, 50)  # 1, 2, 3+ strongholds

NETHER_PROX_SQ = 65536
PALETTE_ALL_MASK = 31
PALETTE_GRID_N = 21

SCALE = 1_000_000
INT32_MIN = -(1 << 31)
INT32_MAX = (1 << 31) - 1

VARIANTS = {
    'base': {'theta': 0.03, 'multipliers': {}, 'prototype': False},
    'A': {'theta': 0.04, 'multipliers': {}, 'prototype': False},
    'B': {'theta': 0.03, 'multipliers': {'vil': 0.5, 'mon': 1.5}, 'prototype': False},
    'C': {'theta': 0.05, 'multipliers': {'man': 1.5}, 'prototype': False},
    'prototype': {'theta': 0.03, 'multipliers': {}, 'prototype': True},
}

DIAGNOSTIC_SCHEMA = {
    'log_score': 'float (float64, -inf if infeasible)',
    'key': 'int32 (nearest-even(log_score * 1_000_000), INT32_MIN if infeasible)',
    'feasible_centers': 'int in [0, 961]',
    'best_center_index': 'int in [0, 960] or -1 if infeasible (row-major first maximum)',
    'best_center_xz': 'tuple[int, int] or None',
    'max_center_log_weight': 'float (float64, -inf if infeasible)',
    'effective_centers': 'float (1 / sum(w^2) over feasible centers, 0.0 if infeasible)',
    'center_log_weights': 'ndarray float64 shape (31, 31)',
    'center_weights': 'ndarray float64 shape (31, 31)',
    'weighted_mean_counts': 'ndarray float64 shape (10,) in GROUP_ORDER',
    'weighted_mean_basement_slots': 'float',
    'weighted_mean_sh_term': 'float (nan if unavailable)',
    'weighted_mean_nether_bonus': 'float (nan if unavailable)',
    'best_center_counts': 'dict[str, int] or None',
}

_M32 = 0xFFFFFFFF
_M64 = 0xFFFFFFFFFFFFFFFF


# ---- RNG helpers (MT19937, SplitMix64, basement draw) -----------------------------------------

def smix64(x: int) -> int:
    """SplitMix64 mixing function matching the C prototype."""
    x = (int(x) + 0x9E3779B97F4A7C15) & _M64
    x = ((x ^ (x >> 30)) * 0xBF58476D1CE4E5B9) & _M64
    x = ((x ^ (x >> 27)) * 0x94D049BB133111EB) & _M64
    return (x ^ (x >> 31)) & _M64


def mt19937_first(seed: int, k: int) -> list[int]:
    """Return the first `k` tempered 32-bit MT19937 outputs matching cubiomes mt.c."""
    if k < 0 or k > 227:
        raise ValueError('k must be in 0..227')
    mt = [0] * 624
    mt[0] = int(seed) & _M32
    for i in range(1, 397 + k):
        mt[i] = (0x6C078965 * (mt[i - 1] ^ (mt[i - 1] >> 30)) + i) & _M32
    out = []
    for i in range(k):
        y = (mt[i] & 0x80000000) | (mt[i + 1] & 0x7FFFFFFF)
        val = mt[i + 397] ^ (y >> 1) ^ (0x9908B0DF if (y & 1) else 0)
        val ^= val >> 11
        val ^= (val << 7) & 0x9D2C5680
        val ^= (val << 15) & 0xEFC60000
        val ^= val >> 18
        out.append(val & _M32)
    return out


def basement_from_draw(draw: int) -> bool:
    """Match cl_float_basement: (float)(draw * (1.0 / 4294967296.0)) >= 0.5f."""
    f = np.float32((int(draw) & _M32) * (1.0 / 4294967296.0))
    return bool(f >= np.float32(0.5))


def basement_from_seed(low32: int, x: int, z: int) -> bool:
    """Compute igloo basement eligibility from low32 and block coordinates (x, z)."""
    o = mt19937_first(int(low32) & _M32, 2)
    pop_a = (o[0] >> 1) | 1
    pop_b = (o[1] >> 1) | 1
    cx = x >> 4
    cz = z >> 4
    bseed = ((cx * pop_a + cz * pop_b) ^ (int(low32) & _M32)) & _M32
    r = mt19937_first(bseed, 2)
    return basement_from_draw(r[1])


def simulate_village_strongholds(
    low32: int,
    villages: Sequence[tuple[int, int]],
    *,
    reps: int = SH_REPS,
    pv: float = SH_PV,
) -> list[list[tuple[int, int]]]:
    """Deterministically simulate `reps` village-stronghold placements for `low32`.

    The prototype draws by region index, even when the block x coordinates
    of villages from consecutive z regions are in reverse order.
    Returns a list of length `reps`, each containing up to 3 (x, z) stronghold positions.
    """
    if reps <= 0:
        raise ValueError('reps must be positive')
    low = int(low32) & _M32
    # MC_26_50 s_village uses 34 chunks per region (finders.c).
    sorted_v = sorted(((int(vx), int(vz)) for vx, vz in villages),
                      key=lambda v: (v[0] // 544, v[1] // 544, v))
    v_chunks = [(vx >> 4, vz >> 4) for vx, vz in sorted_v]

    mt_out = mt19937_first(low, 2)
    nf = float(np.float32(mt_out[0] * (1.0 / 4294967296.0)))
    init_angle = np.float32(2.0 * math.pi * nf)
    init_dist = 40 + (mt_out[1] % 16)
    step_hit = float(np.float32(0.6)) * math.pi
    step_miss = float(np.float32(0.25)) * math.pi

    results: list[list[tuple[int, int]]] = []
    for rep in range(reps):
        angle = init_angle
        dist = init_dist
        s = smix64((low << 8) + rep)
        placed_pts: list[tuple[int, int]] = []
        guard = 0
        while len(placed_pts) < 3 and guard < 200:
            guard += 1
            cx = math.floor(math.cos(float(angle)) * dist)
            cz = math.floor(math.sin(float(angle)) * dist)
            placed = False
            used: list[int] = []
            while True:
                best = -1
                best_cx = 0
                best_cz = 0
                for i, (vx_c, vz_c) in enumerate(v_chunks):
                    if vx_c < cx - 8 or vx_c > cx + 7 or vz_c < cz - 8 or vz_c > cz + 7:
                        continue
                    if i in used:
                        continue
                    if best < 0 or vx_c < best_cx or (vx_c == best_cx and vz_c < best_cz):
                        best = i
                        best_cx = vx_c
                        best_cz = vz_c
                if best < 0 or len(used) >= 8:
                    break
                used.append(best)
                h = smix64(s ^ (((best + 1) * 0x9E3779B97F4A7C15) & _M64))
                if (h >> 11) * (2.0 ** -53) < pv:
                    vx, vz = sorted_v[best]
                    placed_pts.append((vx - 4, vz - 4))
                    placed = True
                    break
            if placed:
                angle = np.float32(float(angle) + step_hit)
                dist += 8
            else:
                angle = np.float32(float(angle) + step_miss)
                dist += 4
        results.append(placed_pts)
    return results


# ---- Lookup table generation --------------------------------------------------------------------

def _binomial_probs(n: int, p: float) -> np.ndarray:
    if p >= 1.0:
        out = np.zeros(n + 1, dtype=np.float64)
        out[n] = 1.0
        return out
    if p <= 0.0:
        out = np.zeros(n + 1, dtype=np.float64)
        out[0] = 1.0
        return out
    q = 1.0 - p
    return np.array([math.comb(n, j) * (p ** j) * (q ** (n - j)) for j in range(n + 1)], dtype=np.float64)


def _group_mgf(floor: int, p: float, pts: Sequence[int], n: int, theta: float) -> float:
    probs = _binomial_probs(n, p)
    last = len(pts) - 1
    total = 0.0
    for j in range(floor, n + 1):
        idx = min(j - floor, last)
        total += float(probs[j]) * math.exp(theta * pts[idx])
    return total


def _prototype_pool_mgf(n: int, theta: float) -> float:
    prod = 1.0
    for fl, p, pts in PROTOTYPE_POOL_SPECS:
        prod *= _group_mgf(fl, p, pts, n, theta)
    return prod


def _candidate_pool_table(theta: float) -> np.ndarray:
    """Exact DP over (total_slots, basement_slots) for mutually exclusive shared slots.

    State shape is (5, 4, 4, 3): capped counts of (desert[0..4], jungle[0..3], hut[0..3], igloo[0..2]).
    Desert floor 1 requires d >= 1 after allocation.
    """
    p_d = CANDIDATE_POOL_PROBS['desert']
    p_j = CANDIDATE_POOL_PROBS['jungle']
    p_h = CANDIDATE_POOL_PROBS['hut']
    p_i = CANDIDATE_POOL_PROBS['igloo_basement']
    p_none_nb = 1.0 - (p_d + p_j + p_h)
    p_none_b = 1.0 - (p_d + p_j + p_h + p_i)

    pts_d = np.array(CANDIDATE_POOL_PTS['desert'], dtype=np.float64)
    pts_j = np.array(CANDIDATE_POOL_PTS['jungle'], dtype=np.float64)
    pts_h = np.array(CANDIDATE_POOL_PTS['hut'], dtype=np.float64)
    pts_i = np.array(CANDIDATE_POOL_PTS['igloo'], dtype=np.float64)

    # Precompute exp(theta * pts) over states with desert >= 1 (shape (4, 4, 4, 3))
    exp_grid = np.exp(
        theta
        * (
            pts_d[:, None, None, None]
            + pts_j[None, :, None, None]
            + pts_h[None, None, :, None]
            + pts_i[None, None, None, :]
        )
    )

    def step(dist: np.ndarray, *, allow_igloo: bool) -> np.ndarray:
        p0 = p_none_b if allow_igloo else p_none_nb
        nxt = p0 * dist
        # Desert (+1 on axis 0, cap at index 4)
        nxt[1:4] += p_d * dist[0:3]
        nxt[4] += p_d * (dist[3] + dist[4])
        # Jungle (+1 on axis 1, cap at index 3)
        nxt[:, 1:3] += p_j * dist[:, 0:2]
        nxt[:, 3] += p_j * (dist[:, 2] + dist[:, 3])
        # Hut (+1 on axis 2, cap at index 3)
        nxt[:, :, 1:3] += p_h * dist[:, :, 0:2]
        nxt[:, :, 3] += p_h * (dist[:, :, 2] + dist[:, :, 3])
        # Igloo (+1 on axis 3, cap at index 2)
        if allow_igloo:
            nxt[:, :, :, 1] += p_i * dist[:, :, :, 0]
            nxt[:, :, :, 2] += p_i * (dist[:, :, :, 1] + dist[:, :, :, 2])
        return nxt

    # Build distributions for non-basement count n = 0..MAX_SLOTS
    nb_dists = [np.zeros((5, 4, 4, 3), dtype=np.float64)]
    nb_dists[0][0, 0, 0, 0] = 1.0
    for _ in range(MAX_SLOTS):
        nb_dists.append(step(nb_dists[-1], allow_igloo=False))

    table = np.full((MAX_SLOTS + 1, MAX_SLOTS + 1), -math.inf, dtype=np.float64)
    for n_nb in range(MAX_SLOTS + 1):
        cur = nb_dists[n_nb]
        for b in range(MAX_SLOTS + 1 - n_nb):
            s = n_nb + b
            if b > 0:
                cur = step(cur, allow_igloo=True)
            mass = float(np.sum(cur[1:] * exp_grid))
            if mass > 0.0:
                table[s, b] = math.log(mass)
    return np.ascontiguousarray(table, dtype=np.float64)


@lru_cache(maxsize=16)
def _build_tables_cached(variant: str) -> tuple[np.ndarray, np.ndarray]:
    if variant not in VARIANTS:
        raise ValueError(f'Unknown variant {variant!r}; expected one of {sorted(VARIANTS)}')
    cfg = VARIANTS[variant]
    theta = float(cfg['theta'])
    is_proto = bool(cfg['prototype'])

    arr10 = np.zeros((len(GROUP_ORDER), MAX_COUNT + 1), dtype=np.float64)
    for k, name in enumerate(GROUP_ORDER):
        if name == 'pool':
            if is_proto:
                for n in range(MAX_COUNT + 1):
                    mgf = _prototype_pool_mgf(n, theta)
                    val = math.log(mgf) if mgf > 0.0 else -math.inf
                    arr10[k, n] = float(np.float32(val))
            else:
                # Candidate pool depends on (total, basement) and uses the (65, 65) table.
                arr10[k, :] = 0.0
            continue

        fl, p, pts = GROUP_SPECS[name]
        for n in range(MAX_COUNT + 1):
            mgf = _group_mgf(fl, p, pts, n, theta)
            val = math.log(mgf) if mgf > 0.0 else -math.inf
            if is_proto:
                val = float(np.float32(val))
            arr10[k, n] = val

    if is_proto:
        arr65 = np.full((MAX_SLOTS + 1, MAX_SLOTS + 1), -math.inf, dtype=np.float64)
        for s in range(MAX_SLOTS + 1):
            arr65[s, :s + 1] = arr10[5, s]
    else:
        arr65 = _candidate_pool_table(theta)

    arr10 = np.ascontiguousarray(arr10, dtype=np.float64)
    arr65 = np.ascontiguousarray(arr65, dtype=np.float64)
    arr10.setflags(write=False)
    arr65.setflags(write=False)
    return arr10, arr65


def tables(variant: str = 'base') -> tuple[np.ndarray, np.ndarray]:
    """Return two contiguous float64 lookup arrays: (10, 201) and (65, 65).

    The (10, 201) array is indexed by GROUP_ORDER and count 0..200 (row 5 is populated for
    'prototype' and zero-filled for candidate variants, which use the (65, 65) pool table).
    Tables are unweighted by variant B/C multipliers, which apply at scoring time.
    """
    arr10, arr65 = _build_tables_cached(variant)
    return arr10.copy(), arr65.copy()


# ---- Grid and window membership -----------------------------------------------------------------

def grid_centers(origin: int = -976, *, grid_n: int = GRID_N, step: int = GRID_STEP) -> tuple[np.ndarray, np.ndarray]:
    if origin not in VALID_ORIGINS:
        raise ValueError(f'origin must be one of {VALID_ORIGINS}, got {origin!r}')
    coords = origin + step * np.arange(grid_n, dtype=np.int64)
    gx = np.repeat(coords, grid_n)
    gz = np.tile(coords, grid_n)
    return gx, gz


def _window_counts(
    pts: Sequence[tuple[int, int]],
    gx: np.ndarray,
    gz: np.ndarray,
    *,
    nether: bool,
) -> np.ndarray:
    if len(pts) == 0:
        return np.zeros(len(gx), dtype=np.int64)
    arr = np.asarray(pts, dtype=np.int64).reshape(-1, 2)
    if nether:
        px = 8 * arr[:, 0]
        pz = 8 * arr[:, 1]
        half = NETHER_HALF_SCALED
    else:
        px = arr[:, 0]
        pz = arr[:, 1]
        half = OW_HALF
    inside = (
        (gx[:, None] - half <= px[None, :])
        & (px[None, :] < gx[:, None] + half)
        & (gz[:, None] - half <= pz[None, :])
        & (pz[None, :] < gz[:, None] + half)
    )
    return inside.sum(axis=1, dtype=np.int64)


def _cdiv(a: int, b: int) -> int:
    return -((-a) // b)


def pal_mask_at(pal: np.ndarray, x: int, z: int) -> int:
    """Compute 5-bit Nether biome palette mask over the 21x21 lattice for center (x, z)."""
    p = np.asarray(pal, dtype=np.int64)
    if p.shape != (PALETTE_GRID_N, PALETTE_GRID_N):
        raise ValueError(f'pal must have shape {(PALETTE_GRID_N, PALETTE_GRID_N)}, got {p.shape}')
    x0 = max(0, _cdiv(x - 4096 + 5120, 512))
    z0 = max(0, _cdiv(z - 4096 + 5120, 512))
    x1 = min(PALETTE_GRID_N, _cdiv(x + 4096 + 5120, 512))
    z1 = min(PALETTE_GRID_N, _cdiv(z + 4096 + 5120, 512))
    if x0 >= x1 or z0 >= z1:
        return 0
    mask = 0
    for val in p[x0:x1, z0:z1].ravel():
        mask |= int(val)
    return mask


def _nether_extras(
    gx: np.ndarray,
    gz: np.ndarray,
    forts: Sequence[tuple[int, int]],
    basts: Sequence[tuple[int, int]],
    treasures: Sequence[tuple[int, int]],
) -> np.ndarray:
    ex = np.zeros(len(gx), dtype=np.int64)
    px = gx // 8
    pz = gz // 8
    if len(forts) > 0:
        fa = np.asarray(forts, dtype=np.int64).reshape(-1, 2)
        d2 = (fa[None, :, 0] - px[:, None]) ** 2 + (fa[None, :, 1] - pz[:, None]) ** 2
        ex += 10 * np.any(d2 <= NETHER_PROX_SQ, axis=1)
    if len(basts) > 0:
        ba = np.asarray(basts, dtype=np.int64).reshape(-1, 2)
        d2 = (ba[None, :, 0] - px[:, None]) ** 2 + (ba[None, :, 1] - pz[:, None]) ** 2
        ex += 10 * np.any(d2 <= NETHER_PROX_SQ, axis=1)
    if len(treasures) > 0:
        tc = _window_counts(treasures, gx, gz, nether=True)
        ex += 20 * (tc > 0)
    return ex


# ---- Quantization & normalization ---------------------------------------------------------------

def quantize_log_score(log_score: float) -> np.int32:
    """Quantize log_score to signed int32 via nearest-even of log_score * 1,000,000.

    -inf maps to INT32_MIN. Overflow outside [-2147483647, 2147483647] or NaN raises.
    """
    if math.isnan(log_score) or log_score == math.inf:
        raise OverflowError(f'Invalid log_score for quantization: {log_score!r}')
    if log_score == -math.inf:
        return np.int32(INT32_MIN)
    scaled = log_score * SCALE
    if not math.isfinite(scaled):
        raise OverflowError(f'Scaled log_score overflow: {scaled!r}')
    q = round(scaled)
    if q <= INT32_MIN or q > INT32_MAX:
        raise OverflowError(f'Quantized key {q} outside signed int32 range ({INT32_MIN + 1}..{INT32_MAX})')
    return np.int32(q)


def _normalize_slots(
    slots: Sequence[Sequence[int | bool]],
    *,
    low32: int | None = None,
    use_seed_basement: bool = False,
) -> tuple[list[tuple[int, int]], list[tuple[int, int]]]:
    all_slots: list[tuple[int, int]] = []
    base_slots: list[tuple[int, int]] = []
    for row in slots:
        if len(row) == 2:
            if not use_seed_basement or low32 is None:
                raise ValueError('2-tuple slots require low32 and use_seed_basement=True')
            x, z = int(row[0]), int(row[1])
            b = basement_from_seed(low32, x, z)
        elif len(row) == 3:
            x, z = int(row[0]), int(row[1])
            raw_b = row[2]
            if use_seed_basement and low32 is not None and raw_b is None:
                b = basement_from_seed(low32, x, z)
            elif isinstance(raw_b, (int, np.integer)) and raw_b > 1:
                b = basement_from_draw(int(raw_b))
            else:
                b = bool(raw_b)
        else:
            raise ValueError('Each slot must be (x, z, basement_or_draw) or (x, z)')
        all_slots.append((x, z))
        if b:
            base_slots.append((x, z))
    return all_slots, base_slots


@dataclass(frozen=True)
class FamilyInputs:
    """Explicit raw placement and RNG inputs for one 32-bit family."""

    low32: int
    positions: Mapping[str, Sequence[tuple[int, int]]]
    slots: Sequence[Sequence[int | bool]] = ()
    sh_static: Sequence[tuple[int, int]] = ()
    nether_raw_bastions: Sequence[tuple[int, int]] | None = None
    nether_treasures: Sequence[tuple[int, int]] = ()
    nether_palette: np.ndarray | None = None
    sh_simulations: Sequence[Sequence[tuple[int, int]]] | None = None

    def __post_init__(self) -> None:
        if not 0 <= int(self.low32) < (1 << 32):
            raise ValueError(f'low32 out of uint32 range: {self.low32!r}')


# ---- Reference scoring --------------------------------------------------------------------------

def score_family(
    inputs: FamilyInputs | Mapping[str, object],
    *,
    detailed: bool = True,
    origin: int = -976,
    variant: str = 'base',
    diagnostics: bool = False,
    use_seed_basement: bool = False,
) -> np.int32 | tuple[np.int32, dict]:
    """Score one family from raw placements and RNG inputs under the frozen contract."""
    if variant not in VARIANTS:
        raise ValueError(f'Unknown variant {variant!r}')
    if isinstance(inputs, Mapping):
        inputs = FamilyInputs(**inputs)
    low32 = int(inputs.low32) & _M32
    cfg = VARIANTS[variant]
    theta = float(cfg['theta'])
    mult = cfg['multipliers']
    is_proto = bool(cfg['prototype'])

    if is_proto:
        theta = float(np.float32(theta))
    arr10, arr65 = _build_tables_cached(variant)
    gx, gz = grid_centers(origin)

    # Counts per group (shape (10, 961))
    counts = np.zeros((len(GROUP_ORDER), GRID_SIZE), dtype=np.int64)
    for k, name in enumerate(GROUP_ORDER):
        if name == 'pool':
            continue
        if name == 'bast' and not detailed and inputs.nether_raw_bastions is not None:
            pts = inputs.nether_raw_bastions
        else:
            pts = inputs.positions.get(name, ())
        c = _window_counts(pts, gx, gz, nether=(name in NETHER_GROUPS))
        if np.any(c > MAX_COUNT):
            raise ValueError(f'Group {name!r} count {int(c.max())} exceeds MAX_COUNT={MAX_COUNT}')
        counts[k] = c

    slot_pts, base_pts = _normalize_slots(
        inputs.slots, low32=low32, use_seed_basement=use_seed_basement
    )
    slot_counts = _window_counts(slot_pts, gx, gz, nether=False)
    base_counts = _window_counts(base_pts, gx, gz, nether=False)
    if np.any(slot_counts > MAX_SLOTS):
        raise ValueError(f'Shared slot count {int(slot_counts.max())} exceeds MAX_SLOTS={MAX_SLOTS}')
    if np.any(base_counts > slot_counts) or np.any(base_counts < 0):
        raise ValueError('Basement slot count outside [0, total_slots]')
    counts[5] = slot_counts

    # Sum log terms in GROUP_ORDER
    log_s = np.zeros(GRID_SIZE, dtype=np.float64)
    for k, name in enumerate(GROUP_ORDER):
        m = float(mult.get(name, 1.0))
        if name == 'pool':
            if is_proto:
                term = arr10[5, slot_counts]
            else:
                term = arr65[slot_counts, base_counts]
        else:
            term = arr10[k, counts[k]]
        if m != 1.0:
            term = np.where(np.isfinite(term), term * m, term)
        log_s += term

    # Strongholds & Nether extras
    st_counts = _window_counts(inputs.sh_static, gx, gz, nether=False)
    if detailed:
        if inputs.nether_palette is None:
            raise ValueError('Detailed scoring requires nether_palette (missing required feature)')
        gate = np.array(
            [pal_mask_at(inputs.nether_palette, int(x), int(z)) == PALETTE_ALL_MASK for x, z in zip(gx, gz)],
            dtype=bool,
        )
        fort_pts = inputs.positions.get('fort', ())
        bast_pts = inputs.positions.get('bast', ())
        ex = _nether_extras(gx, gz, fort_pts, bast_pts, inputs.nether_treasures)
        nether_bonus = theta * ex

        if inputs.sh_simulations is not None:
            sims = inputs.sh_simulations
            if len(sims) != SH_REPS:
                raise ValueError(f'Expected {SH_REPS} stronghold simulations, got {len(sims)}')
        else:
            sims = simulate_village_strongholds(low32, inputs.positions.get('vil', ()))

        msh = np.zeros(GRID_SIZE, dtype=np.float64)
        sh_pts_lut = np.array([0.0, math.exp(theta * 0.0), math.exp(theta * 30.0), math.exp(theta * 50.0)])
        for rep_pts in sims:
            rc = st_counts + _window_counts(rep_pts, gx, gz, nether=False)
            clipped = np.minimum(rc, 3)
            msh += np.where(rc > 0, sh_pts_lut[clipped], 0.0)
        msh /= float(SH_REPS)
        with np.errstate(divide='ignore'):
            lsh = np.where(msh > 0.0, np.log(msh), -math.inf)

        center_log_w = np.where(gate, log_s + nether_bonus + lsh, -math.inf)
    else:
        nether_bonus = np.full(GRID_SIZE, math.nan, dtype=np.float64)
        sh_pts = np.where(st_counts <= 1, 0.0, np.where(st_counts == 2, 30.0, 50.0))
        lsh = theta * sh_pts
        center_log_w = log_s + lsh

    finite_mask = np.isfinite(center_log_w)
    feasible_centers = int(np.count_nonzero(finite_mask))

    if feasible_centers == 0:
        log_score = -math.inf
        key = np.int32(INT32_MIN)
        best_idx = -1
        best_xz = None
        max_w = -math.inf
        weights = np.zeros(GRID_SIZE, dtype=np.float64)
        n_eff = 0.0
    else:
        # Row-major first maximum breaks ties deterministically
        best_idx = int(np.argmax(center_log_w))
        max_w = float(center_log_w[best_idx])
        best_xz = (int(gx[best_idx]), int(gz[best_idx]))
        exp_shifted = np.where(finite_mask, np.exp(center_log_w - max_w), 0.0)
        sum_exp = float(np.sum(exp_shifted))
        log_score = max_w + math.log(sum_exp / float(GRID_SIZE))
        if is_proto:
            log_score = float(np.float32(log_score))
        key = quantize_log_score(log_score)
        weights = exp_shifted / sum_exp
        n_eff = float(1.0 / np.sum(weights * weights))

    if not diagnostics:
        return key

    w_counts = counts @ weights if feasible_centers > 0 else np.zeros(len(GROUP_ORDER), dtype=np.float64)
    w_base = float(base_counts @ weights) if feasible_centers > 0 else 0.0
    w_sh = float(np.where(finite_mask, lsh, 0.0) @ weights) if feasible_centers > 0 else math.nan
    w_nb = (
        float(np.where(finite_mask, nether_bonus, 0.0) @ weights)
        if (detailed and feasible_centers > 0)
        else math.nan
    )
    best_counts = (
        {name: int(counts[k, best_idx]) for k, name in enumerate(GROUP_ORDER)}
        if best_idx >= 0
        else None
    )
    if best_counts is not None:
        best_counts['basement_slots'] = int(base_counts[best_idx])
        best_counts['sh_static'] = int(st_counts[best_idx])

    diag = {
        'log_score': log_score,
        'key': key,
        'feasible_centers': feasible_centers,
        'best_center_index': best_idx,
        'best_center_xz': best_xz,
        'max_center_log_weight': max_w,
        'effective_centers': n_eff,
        'center_log_weights': center_log_w.reshape(GRID_N, GRID_N),
        'center_weights': weights.reshape(GRID_N, GRID_N),
        'weighted_mean_counts': w_counts,
        'weighted_mean_basement_slots': w_base,
        'weighted_mean_sh_term': w_sh,
        'weighted_mean_nether_bonus': w_nb,
        'best_center_counts': best_counts,
    }
    return key, diag


def score_batch(
    families: Sequence[FamilyInputs | Mapping[str, object]],
    *,
    detailed: bool = True,
    origin: int = -976,
    variant: str = 'base',
    diagnostics: bool = False,
    use_seed_basement: bool = False,
) -> np.ndarray | tuple[np.ndarray, list[dict]]:
    """Score a sequence of families, returning int32 keys (and optional diagnostic list)."""
    keys = np.empty(len(families), dtype=np.int32)
    diags: list[dict] = []
    for idx, fam in enumerate(families):
        res = score_family(
            fam,
            detailed=detailed,
            origin=origin,
            variant=variant,
            diagnostics=diagnostics,
            use_seed_basement=use_seed_basement,
        )
        if diagnostics:
            k, d = res
            keys[idx] = k
            diags.append(d)
        else:
            keys[idx] = res
    return (keys, diags) if diagnostics else keys


def sort_ranked_ids(low32_ids: Sequence[int], keys: Sequence[int]) -> list[int]:
    """Order unsigned low32 IDs by descending int32 key then ascending unsigned low32."""
    if len(low32_ids) != len(keys):
        raise ValueError('low32_ids and keys must have equal length')
    paired = [(int(k), int(uid) & _M32) for uid, k in zip(low32_ids, keys)]
    paired.sort(key=lambda item: (-item[0], item[1]))
    return [uid for _, uid in paired]


# ---- Archived rank4 column-0 reproduction -------------------------------------------------------

def reproduce_rank4_col0(
    inputs: FamilyInputs | Mapping[str, object],
    *,
    origin: int = -976,
) -> dict[str, float]:
    """Reproduce the archived rank4.c 8-output float32 summary (column 0 is g_all).

    Preserves rank4.c quirks strictly for archived reproduction:
    - binary32 LUT clipped at count 63
    - gate = pal_mask == 31, sentinel -999.0f when infeasible
    - float32 outputs for g_all, max_all, g_hub, max_hub, g_sh, max_sh, g_base, max_base
    """
    if isinstance(inputs, Mapping):
        inputs = FamilyInputs(**inputs)
    if inputs.nether_palette is None:
        raise ValueError('nether_palette is required for rank4 reproduction')
    low32 = int(inputs.low32) & _M32
    theta = float(np.float32(0.03))  # rank4 reads theta from a binary32 header
    arr10, _ = _build_tables_cached('prototype')
    lut32 = arr10[:, :64].astype(np.float32)

    gx, gz = grid_centers(origin)
    counts = np.zeros((len(GROUP_ORDER), GRID_SIZE), dtype=np.int64)
    for k, name in enumerate(GROUP_ORDER):
        if name == 'pool':
            pts = [(r[0], r[1]) for r in inputs.slots]
        else:
            pts = inputs.positions.get(name, ())
        counts[k] = _window_counts(pts, gx, gz, nether=(name in NETHER_GROUPS))

    fort_pts = inputs.positions.get('fort', ())
    bast_pts = inputs.positions.get('bast', ())
    ex = _nether_extras(gx, gz, fort_pts, bast_pts, inputs.nether_treasures)
    st_counts = _window_counts(inputs.sh_static, gx, gz, nether=False)
    sims = (
        inputs.sh_simulations
        if inputs.sh_simulations is not None
        else simulate_village_strongholds(low32, inputs.positions.get('vil', ()))
    )

    gate = np.array(
        [pal_mask_at(inputs.nether_palette, int(x), int(z)) == PALETTE_ALL_MASK for x, z in zip(gx, gz)],
        dtype=bool,
    )

    sums = [0.0, 0.0, 0.0, 0.0]
    maxs = [-1e9, -1e9, -1e9, -1e9]

    for q in range(GRID_SIZE):
        if counts[0, q] < 1 or counts[8, q] < 1 or counts[9, q] < 2:
            continue
        s = 0.0
        for k in range(len(GROUP_ORDER)):
            n = min(int(counts[k, q]), 63)
            s += float(lut32[k, n])
        if s < -500.0:
            continue
        st = int(st_counts[q])
        msh = 0.0
        xq, zq = int(gx[q]), int(gz[q])
        for rep_pts in sims:
            n = st
            for sx, sz in rep_pts:
                if xq - OW_HALF <= sx < xq + OW_HALF and zq - OW_HALF <= sz < zq + OW_HALF:
                    n += 1
            if n > 0:
                pts = 0 if n == 1 else (30 if n == 2 else 50)
                msh += math.exp(theta * pts)
        msh /= float(SH_REPS)
        lsh = math.log(msh) if msh > 0.0 else -600.0
        g_ok = bool(gate[q])
        t = (
            s + theta * float(ex[q]) + lsh if g_ok else -999.0,
            s + theta * float(ex[q]) if g_ok else -999.0,
            s + lsh,
            s,
        )
        for u in range(4):
            if t[u] > -500.0:
                sums[u] += math.exp(t[u])
                if t[u] > maxs[u]:
                    maxs[u] = t[u]

    names = ('g_all', 'max_all', 'g_hub', 'max_hub', 'g_sh', 'max_sh', 'g_base', 'max_base')
    out: dict[str, float] = {}
    for u in range(4):
        g_val = float(np.float32(math.log(sums[u] / float(GRID_SIZE)))) if sums[u] > 0.0 else -999.0
        m_val = float(np.float32(maxs[u])) if maxs[u] > -1e8 else -999.0
        out[names[2 * u]] = g_val
        out[names[2 * u + 1]] = m_val
    return out


# ---- Diagnostic comparisons (grids & shared-slot models) ----------------------------------------

def compare_grids(
    families: Sequence[FamilyInputs | Mapping[str, object]],
    *,
    positives: Iterable[int] = (),
    detailed: bool = True,
    variant: str = 'base',
    top_fraction: float = 0.10,
) -> dict[str, object]:
    """Compare original (-976) vs shifted (-960) 31x31 grids on matched inputs."""
    if not families:
        raise ValueError('families must be non-empty')
    if not 0.0 < top_fraction <= 1.0:
        raise ValueError('top_fraction must be in (0, 1]')
    pos_set = {int(p) & _M32 for p in positives}
    lows = [int(f.low32 if isinstance(f, FamilyInputs) else f['low32']) & _M32 for f in families]

    keys_976 = score_batch(families, detailed=detailed, origin=-976, variant=variant)
    keys_960 = score_batch(families, detailed=detailed, origin=-960, variant=variant)

    n_top = max(1, math.ceil(top_fraction * len(families)))
    top_976 = set(sort_ranked_ids(lows, keys_976)[:n_top])
    top_960 = set(sort_ranked_ids(lows, keys_960)[:n_top])

    cap_976 = sum(1 for uid in pos_set if uid in top_976)
    cap_960 = sum(1 for uid in pos_set if uid in top_960)
    only_976 = sorted(uid for uid in pos_set if uid in top_976 and uid not in top_960)
    only_960 = sorted(uid for uid in pos_set if uid in top_960 and uid not in top_976)

    diffs = keys_960.astype(np.int64) - keys_976.astype(np.int64)
    return {
        'count': len(families),
        'top_k': n_top,
        'positives': len(pos_set),
        'capture_976': cap_976,
        'capture_960': cap_960,
        'capture_diff_960_minus_976': cap_960 - cap_976,
        'only_976_positives': only_976,
        'only_960_positives': only_960,
        'exact_key_matches': int(np.count_nonzero(diffs == 0)),
        'max_abs_key_diff': int(np.max(np.abs(diffs))),
    }


def compare_pool_models(
    families: Sequence[FamilyInputs | Mapping[str, object]],
    *,
    detailed: bool = True,
    origin: int = -976,
) -> dict[str, object]:
    """Compare candidate mutually exclusive shared-slot DP ('base') vs prototype independent pool."""
    if not families:
        raise ValueError('families must be non-empty')
    k_cand, d_cand = score_batch(families, detailed=detailed, origin=origin, variant='base', diagnostics=True)
    k_proto, d_proto = score_batch(families, detailed=detailed, origin=origin, variant='prototype', diagnostics=True)

    cand_logs = np.array([d['log_score'] for d in d_cand], dtype=np.float64)
    proto_logs = np.array([d['log_score'] for d in d_proto], dtype=np.float64)
    both_fin = np.isfinite(cand_logs) & np.isfinite(proto_logs)
    deltas = cand_logs[both_fin] - proto_logs[both_fin]

    return {
        'count': len(families),
        'both_feasible': int(np.count_nonzero(both_fin)),
        'feasibility_matches': int(np.count_nonzero(np.isfinite(cand_logs) == np.isfinite(proto_logs))),
        'max_abs_log_diff': float(np.max(np.abs(deltas))) if deltas.size else 0.0,
        'mean_log_diff_cand_minus_proto': float(np.mean(deltas)) if deltas.size else 0.0,
        'max_abs_key_diff': int(np.max(np.abs(k_cand.astype(np.int64) - k_proto.astype(np.int64)))),
    }
