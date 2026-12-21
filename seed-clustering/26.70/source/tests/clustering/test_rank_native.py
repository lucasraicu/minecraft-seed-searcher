"""Unit and parity tests for the standalone native ranked-family kernel (Worker 1).

Compiles the shared library into a temporary directory under TMPDIR during setUpClass so no
generated artifacts are written into the workspace. Compatible with both unittest and pytest.
"""
import hashlib
import importlib.util
import json
import math
import os
import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np

from seed_search.clustering import rank_native as RN

SOURCE_ROOT = Path(__file__).resolve().parents[2]
BUILD_SCRIPT = SOURCE_ROOT / 'native' / 'ranked' / 'build.py'

M32 = 0xFFFFFFFF
M64 = 0xFFFFFFFFFFFFFFFF
PI_ = 3.14159265358979323846

# Prototype / candidate 10-group definitions (excluding candidate pool, which uses multinomial).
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
PROTO_POOL_TERMS = (
    (1, 0.11, (0, 25, 45, 60)),
    (0, 0.028, (0, 20, 40, 50)),
    (0, 0.0037, (0, 25, 40, 50)),
    (0, 0.0098, (0, 30, 50)),
)
VARIANT_THETA = {'base': 0.03, 'A': 0.04, 'B': 0.03, 'C': 0.05, 'prototype': float(np.float32(0.03))}


def _py_mt_first(seed, k):
    mt = [0] * 624
    mt[0] = seed & M32
    for i in range(1, 624):
        mt[i] = (1812433253 * (mt[i - 1] ^ (mt[i - 1] >> 30)) + i) & M32
    out = []
    for i in range(k):
        y = (mt[i] & 0x80000000) | (mt[i + 1] & 0x7FFFFFFF)
        v = mt[(i + 397) % 624] ^ (y >> 1) ^ (0x9908B0DF if (y & 1) else 0)
        v ^= v >> 11
        v ^= (v << 7) & 0x9D2C5680
        v ^= (v << 15) & 0xEFC60000
        v ^= v >> 18
        out.append(v & M32)
    return out


def _py_smix(x):
    x = (x + 0x9E3779B97F4A7C15) & M64
    x = ((x ^ (x >> 30)) * 0xBF58476D1CE4E5B9) & M64
    x = ((x ^ (x >> 27)) * 0x94D049BB133111EB) & M64
    return (x ^ (x >> 31)) & M64


def _py_mgf(fl, p, pts, n, th):
    if n < fl:
        return 0.0
    if p >= 1.0:
        idx = min(n - fl, len(pts) - 1)
        return math.exp(th * pts[idx])
    q = 1.0 - p
    total = 0.0
    for j in range(fl, n + 1):
        prob = math.comb(n, j) * (p ** j) * (q ** (n - j))
        idx = min(j - fl, len(pts) - 1)
        total += prob * math.exp(th * pts[idx])
    return total


def _py_pool_exact_multinomial(s, b, th):
    """Exact combinatoric multinomial sum for small (S, B) to cross-check the DP."""
    pD, pJ, pH, pI = 0.11, 0.028, 0.0037, 0.0196
    pNN = 1.0 - (pD + pJ + pH)
    pNB = 1.0 - (pD + pJ + pH + pI)
    ptsD = (0, 25, 45, 60)
    ptsJ = (0, 20, 40, 50)
    ptsH = (0, 25, 40, 50)
    ptsI = (0, 30, 50)
    n_non = s - b
    total = 0.0
    factN = math.factorial(n_non)
    factB = math.factorial(b)
    for d1 in range(n_non + 1):
        for j1 in range(n_non - d1 + 1):
            for h1 in range(n_non - d1 - j1 + 1):
                r1 = n_non - d1 - j1 - h1
                prob1 = (factN / (math.factorial(d1) * math.factorial(j1) * math.factorial(h1) * math.factorial(r1))) * (
                    (pD ** d1) * (pJ ** j1) * (pH ** h1) * (pNN ** r1)
                )
                for d2 in range(b + 1):
                    d = d1 + d2
                    if d < 1:
                        pass
                    for j2 in range(b - d2 + 1):
                        for h2 in range(b - d2 - j2 + 1):
                            for i2 in range(b - d2 - j2 - h2 + 1):
                                if d < 1:
                                    continue
                                r2 = b - d2 - j2 - h2 - i2
                                prob2 = (
                                    factB
                                    / (
                                        math.factorial(d2)
                                        * math.factorial(j2)
                                        * math.factorial(h2)
                                        * math.factorial(i2)
                                        * math.factorial(r2)
                                    )
                                ) * ((pD ** d2) * (pJ ** j2) * (pH ** h2) * (pI ** i2) * (pNB ** r2))
                                pts = (
                                    ptsD[min(d - 1, 3)]
                                    + ptsJ[min(j1 + j2, 3)]
                                    + ptsH[min(h1 + h2, 3)]
                                    + ptsI[min(i2, 2)]
                                )
                                total += prob1 * prob2 * math.exp(th * pts)
    return math.log(total) if total > 0.0 else -math.inf


def _py_score_from_raw(raw, *, detailed, variant, group_tab, pool_tab, proto_tab):
    """Independent Python scorer consuming extracted raw per-family arrays."""
    th = VARIANT_THETA[variant]
    origin = raw['origin']
    is_proto = variant == 'prototype'
    counts = raw['center_counts']
    braw = raw['center_braw']
    base = raw['center_basement']
    sh_st = raw['center_sh_static']
    pal_ok = raw['center_pal_ok']
    sims = raw['simulations']
    fort_pts = raw['positions']['fort']
    bast_pts = raw['positions']['bast']
    treas_pts = raw['positions']['bast_treasure']

    t_vals = []
    feas_g = []
    for g in range(961):
        i, j = divmod(g, 31)
        X = origin + 64 * i
        Z = origin + 64 * j
        if detailed and not pal_ok[g]:
            continue
        s = 0.0
        ok = True
        for k, name in enumerate(RN.GROUP_NAMES):
            c = int(braw[g]) if (not detailed and name == 'bast') else int(counts[g, k])
            if is_proto:
                term = float(proto_tab[k, min(c, 63)])
            elif name == 'pool':
                term = float(pool_tab[c, int(base[g])])
            else:
                term = float(group_tab[k, c])
                if variant == 'B':
                    if name == 'vil':
                        term *= 0.5
                    elif name == 'mon':
                        term *= 1.5
                elif variant == 'C':
                    if name == 'man':
                        term *= 1.5
            if not math.isfinite(term):
                ok = False
                break
            s += term
        if not ok:
            continue

        st = int(sh_st[g])
        if detailed:
            msh = 0.0
            for rep_pts in sims:
                n = st
                for sx, sz in rep_pts:
                    if X - 1024 <= int(sx) < X + 1024 and Z - 1024 <= int(sz) < Z + 1024:
                        n += 1
                if n > 0:
                    pts = 0 if n == 1 else (30 if n == 2 else 50)
                    msh += math.exp(th * pts)
            msh /= 48.0
            if msh <= 0.0:
                continue
            lsh = math.log(msh)
            px, pz = X // 8, Z // 8
            ex = 0
            for fx, fz in fort_pts:
                if (int(fx) - px) ** 2 + (int(fz) - pz) ** 2 <= 65536:
                    ex += 10
                    break
            for bx, bz in bast_pts:
                if (int(bx) - px) ** 2 + (int(bz) - pz) ** 2 <= 65536:
                    ex += 10
                    break
            for tx, tz in treas_pts:
                if X - 4096 <= 8 * int(tx) < X + 4096 and Z - 4096 <= 8 * int(tz) < Z + 4096:
                    ex += 20
                    break
            total = s + th * ex + lsh
        else:
            pts = 0 if st <= 1 else (30 if st == 2 else 50)
            total = s + th * pts

        feas_g.append(g)
        t_vals.append(total)

    if not feas_g:
        return RN.INT32_MIN, -math.inf, -1

    m = max(t_vals)
    best_g = feas_g[t_vals.index(m)]
    sum_exp = sum(math.exp(v - m) for v in t_vals)
    log_mean = m + math.log(sum_exp / 961.0)
    if is_proto:
        log_mean = float(np.float32(log_mean))
    key = round(log_mean * 1_000_000.0)
    return key, log_mean, best_g


def _load_build_module():
    spec = importlib.util.spec_from_file_location('_ranked_build_test', BUILD_SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _workspace_build():
    import hashlib
    root = SOURCE_ROOT / 'build' / 'ranked'
    return root.exists(), {str(p): hashlib.sha256(p.read_bytes()).digest()
                           for p in root.rglob('*') if p.is_file()}


class TestRankNative(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original_build = _workspace_build()
        cls._tmpdir = tempfile.TemporaryDirectory(prefix='rank-native-test-')
        cls.build_dir = Path(cls._tmpdir.name) / 'ext'
        mod = _load_build_module()
        cls.identity = mod.build(force=True, output_dir=cls.build_dir)
        cls.ext = RN.Extension(directory=cls.build_dir)

    @classmethod
    def tearDownClass(cls):
        cls._tmpdir.cleanup()

    def test_01_build_identity_and_refusals(self):
        self.assertEqual(self.identity['kind'], 'ranked-native')
        self.assertEqual(self.identity['abi'], 1)
        self.assertEqual(self.identity['placement_model'], 'MC_26_50')
        self.assertEqual(self.ext.identity['source_digest'], RN.current_digest())
        self.assertTrue((self.build_dir / self.identity['library']).is_file())
        # Ensure nothing was written to workspace source/build/ranked by tests
        self.assertEqual(_workspace_build(), self.original_build)

        with tempfile.TemporaryDirectory() as td:
            td_path = Path(td)
            with self.assertRaises(ValueError):
                RN.Extension(directory=td_path / 'missing')

            sym = td_path / 'sym'
            sym.symlink_to(self.build_dir)
            with self.assertRaises(ValueError):
                RN.Extension(directory=sym)

            tampered = td_path / 'tampered'
            tampered.mkdir()
            lib_name = self.identity['library']
            (tampered / lib_name).write_bytes(b'not-a-shared-lib')
            (tampered / 'identity.json').write_text(json.dumps(self.identity))
            with self.assertRaises(ValueError):
                RN.Extension(directory=tampered)

            bad_digest = td_path / 'bad_digest'
            bad_digest.mkdir()
            (bad_digest / lib_name).write_bytes((self.build_dir / lib_name).read_bytes())
            bad_id = dict(self.identity, source_digest='0' * 64)
            (bad_digest / 'identity.json').write_text(json.dumps(bad_id))
            with self.assertRaises(ValueError):
                RN.Extension(directory=bad_digest)

    def test_02_tables_independent_parity(self):
        for variant in ('base', 'A', 'B', 'C'):
            th = VARIANT_THETA[variant]
            grp, pool = self.ext.tables(variant)
            self.assertEqual(grp.shape, (10, 201))
            self.assertEqual(grp.dtype, np.float64)
            self.assertEqual(pool.shape, (65, 65))
            self.assertEqual(pool.dtype, np.float64)

            for k, name in enumerate(RN.GROUP_NAMES):
                if name == 'pool':
                    self.assertTrue(np.all(np.isneginf(grp[k])))
                    continue
                fl, p, pts = GROUP_SPECS[name]
                for n in (0, fl - 1, fl, fl + 1, 10, 63, 64, 120, 200):
                    if n < 0:
                        continue
                    expect = _py_mgf(fl, p, pts, n, th)
                    if expect == 0.0:
                        self.assertTrue(math.isinf(grp[k, n]) and grp[k, n] < 0, (variant, name, n))
                    else:
                        self.assertAlmostEqual(grp[k, n], math.log(expect), places=12, msg=(variant, name, n))
                # Verify no silent clipping at 63
                if p < 1.0 or (fl + len(pts) - 1 > 63):
                    self.assertGreater(grp[k, 200], grp[k, 63], (variant, name))

            # Pool table vs exact multinomial combinatoric sum for S <= 7
            self.assertTrue(np.all(np.isneginf(pool[0, :])))
            for s in range(1, 8):
                for b in range(s + 1):
                    expect = _py_pool_exact_multinomial(s, b, th)
                    self.assertAlmostEqual(pool[s, b], expect, places=12, msg=(variant, s, b))
            # Basement eligibility increases expected points
            self.assertGreater(pool[20, 10], pool[20, 0])
            # Invalid b > s stays -inf
            self.assertTrue(math.isinf(pool[5, 6]) and pool[5, 6] < 0)

        proto, pool_none = self.ext.tables('prototype')
        self.assertIsNone(pool_none)
        self.assertEqual(proto.shape, (10, 64))
        self.assertEqual(proto.dtype, np.float32)
        for n in (0, 1, 5, 20, 63):
            if n == 0:
                self.assertTrue(math.isinf(proto[5, n]) and proto[5, n] < 0)
            else:
                r = 1.0
                for fl, p, pts in PROTO_POOL_TERMS:
                    r *= _py_mgf(fl, p, pts, n, 0.03)
                self.assertAlmostEqual(float(proto[5, n]), float(np.float32(math.log(r))), places=6)

    def test_03_raw_extraction_rng_and_positions_parity(self):
        # Verify RNG draws, pool basements, strongholds, and village sims against independent Python MT
        edges = [0, 1, 0x7FFFFFFF, 0x80000000, 0xFFFFFFFE, 0xFFFFFFFF]
        for low in edges + [64, 65, 1024]:
            raw = self.ext.extract_family(low, origin=-976)
            pop = _py_mt_first(low, 2)
            pop_a, pop_b = pop[0] >> 1, pop[1] >> 1
            self.assertEqual(raw['rng']['pop_a'], pop_a)
            self.assertEqual(raw['rng']['pop_b'], pop_b)

            # Verify pool basement RNG and float threshold
            for idx, (px, pz) in enumerate(raw['positions']['pool']):
                cx = int(px) >> 4
                cz = int(pz) >> 4
                bseed = ((cx * (pop_a | 1) + cz * (pop_b | 1)) ^ low) & M32
                self.assertEqual(int(raw['rng']['pool_bseeds'][idx]), bseed)
                draws = _py_mt_first(bseed, 2)
                self.assertEqual(list(raw['rng']['pool_bdraws'][idx]), draws)
                expect_base = np.float32(draws[1] * (1.0 / 4294967296.0)) >= np.float32(0.5)
                self.assertEqual(bool(raw['pool_basement'][idx]), bool(expect_base))

            # Verify static strongholds
            st_pts = []
            for rx in (-1, 0):
                for rz in (-1, 0):
                    a = 200 * rx + 100
                    b = 200 * rz + 100
                    seed = (784295783249 * a + 827828252345 * b + low + 97858791) & M32
                    d = _py_mt_first(seed, 3)
                    x = -50 + (d[0] % 100) + a
                    z = -50 + (d[1] % 100) + b
                    if np.float32(d[2] * (1.0 / 4294967296.0)) < np.float32(0.25):
                        bx, bz = x * 16 + 4, z * 16 + 4
                        if -2000 <= bx < 2000 and -2000 <= bz < 2000:
                            st_pts.append([bx, bz])
            self.assertEqual(raw['positions']['sh_static'].tolist(), st_pts)

            # Verify Mansion and Outpost positions against independent Python MT
            for name, reg_sz, crange, salt, off in (
                ('man', 80, 60, 10387319, 8),
                ('out', 80, 56, 165745296, 0),
            ):
                blocks = reg_sz * 16
                pts = []
                for rx in range(-2, 2):
                    for rz in range(-2, 2):
                        seed = (rx * 341873128712 + rz * 132897987541 + low + salt) & M32
                        d = _py_mt_first(seed, 4)
                        x = blocks * rx + off + 16 * (((d[0] % crange) + (d[1] % crange)) // 2)
                        z = blocks * rz + off + 16 * (((d[2] % crange) + (d[3] % crange)) // 2)
                        if -2000 <= x < 2000 and -2000 <= z < 2000:
                            pts.append([x, z])
                self.assertEqual(raw['positions'][name].tolist(), pts, (low, name))

            # Verify first 2 replicates of village-stronghold simulation in Python
            sd = _py_mt_first(low, 2)
            angle0 = np.float32(2.0 * PI_ * float(np.float32(sd[0] * (1.0 / 4294967296.0))))
            dist0 = 40 + (sd[1] % 16)
            self.assertEqual(raw['rng']['sh_dist'], dist0)
            vil = raw['positions']['vil']
            for rep in range(2):
                angle = angle0
                dist = dist0
                n, guard = 0, 0
                sr = _py_smix((low << 8) + rep)
                out_rep = []
                while n < 3 and guard < 200:
                    guard += 1
                    cx = math.floor(math.cos(float(angle)) * dist)
                    cz = math.floor(math.sin(float(angle)) * dist)
                    used = set()
                    placed = False
                    while len(used) < 8:
                        best = -1
                        for i, (vx_b, vz_b) in enumerate(vil):
                            if i in used:
                                continue
                            vx, vz = int(vx_b) >> 4, int(vz_b) >> 4
                            if not (cx - 8 <= vx <= cx + 7 and cz - 8 <= vz <= cz + 7):
                                continue
                            if best < 0 or vx < (int(vil[best, 0]) >> 4) or (
                                vx == (int(vil[best, 0]) >> 4) and vz < (int(vil[best, 1]) >> 4)
                            ):
                                best = i
                        if best < 0:
                            break
                        used.add(best)
                        h = _py_smix(sr ^ (((best + 1) * 0x9E3779B97F4A7C15) & M64))
                        if (h >> 11) * (2.0 ** -53) < 0.437:
                            out_rep.append([int(vil[best, 0]) - 4, int(vil[best, 1]) - 4])
                            n += 1
                            placed = True
                            break
                    if placed:
                        angle = np.float32(float(angle) + np.float32(0.6) * PI_)
                        dist += 8
                    else:
                        angle = np.float32(float(angle) + np.float32(0.25) * PI_)
                        dist += 4
                self.assertEqual(raw['simulations'][rep].tolist(), out_rep, (low, rep))

            # Verify palette mask invariant against 4x4 macro gates
            pal = raw['palette']
            for u in range(4):
                for v in range(4):
                    m = 0
                    for i in range(u + 1, u + 17):
                        for j in range(v + 1, v + 17):
                            m |= int(pal[i, j])
                    self.assertEqual(bool(raw['gate_4x4'][u, v]), m == 31)

    def test_04_full_scoring_parity_all_variants_and_origins(self):
        # Deterministic set covering edges, zero mass, and active families
        lows = np.array(
            [0, 1, 2, 17, 64, 65, 123, 255, 1024, 4096, 0x7FFFFFFF, 0x80000000, 0xFFFFFFFE, 0xFFFFFFFF],
            dtype=np.uint32,
        )
        tables_cache = {v: self.ext.tables(v) for v in RN.VARIANTS}

        for origin in (-976, -960):
            raws = [self.ext.extract_family(int(x), origin=origin) for x in lows]
            for variant in ('base', 'A', 'B', 'C', 'prototype'):
                grp, pool = tables_cache[variant]
                for detailed in (False, True):
                    keys, diag = self.ext.score(
                        lows, detailed=detailed, threads=1, origin=origin, variant=variant, diagnostics=True
                    )
                    keys_noprune = self.ext.score(
                        lows,
                        detailed=detailed,
                        threads=1,
                        origin=origin,
                        variant=variant,
                        diagnostics=False,
                        _disable_pruning=True,
                    )
                    np.testing.assert_array_equal(keys, keys_noprune)
                    for idx, raw in enumerate(raws):
                        exp_key, exp_log, exp_g = _py_score_from_raw(
                            raw,
                            detailed=detailed,
                            variant=variant,
                            group_tab=grp,
                            pool_tab=pool,
                            proto_tab=grp,
                        )
                        self.assertEqual(int(keys[idx]), exp_key, (origin, variant, detailed, int(lows[idx])))
                        self.assertEqual(int(diag['best_center'][idx]), exp_g)
                        if exp_key == RN.INT32_MIN:
                            self.assertTrue(math.isinf(diag['log_scores'][idx]) and diag['log_scores'][idx] < 0)
                            self.assertEqual(int(diag['feasible_centers'][idx]), 0)
                        else:
                            self.assertAlmostEqual(float(diag['log_scores'][idx]), exp_log, places=11 if variant != 'prototype' else 6)
                            self.assertGreater(int(diag['feasible_centers'][idx]), 0)

    def test_05_pruning_batch_threads_and_fused_multi_variant_parity(self):
        rng = np.random.default_rng(267001)
        lows = rng.integers(0, 1 << 32, size=129, dtype=np.uint32)
        lows[0] = 0
        lows[1] = 0xFFFFFFFF

        # Pruning vs unpruned on 129 families in both cheap and detailed
        for detailed in (False, True):
            k_prune, d_prune = self.ext.score(lows, detailed=detailed, threads=1, diagnostics=True)
            k_full, d_full = self.ext.score(
                lows, detailed=detailed, threads=1, diagnostics=True, _disable_pruning=True
            )
            np.testing.assert_array_equal(k_prune, k_full)
            np.testing.assert_array_equal(d_prune['best_center'], d_full['best_center'])
            np.testing.assert_array_equal(d_prune['feasible_centers'], d_full['feasible_centers'])
            np.testing.assert_array_equal(d_prune['compact'], d_full['compact'])
            np.testing.assert_allclose(d_prune['log_scores'], d_full['log_scores'], rtol=0, atol=1e-14, equal_nan=True)

        # Batch sizes and thread counts parity
        ref_cheap = self.ext.score(lows, detailed=False, threads=1)
        ref_det = self.ext.score(lows, detailed=True, threads=1)
        for nt in (2, 4, 8):
            np.testing.assert_array_equal(self.ext.score(lows, detailed=False, threads=nt), ref_cheap)
            np.testing.assert_array_equal(self.ext.score(lows, detailed=True, threads=nt), ref_det)
        for sub in (0, 1, 7, 64):
            np.testing.assert_array_equal(self.ext.score(lows[:sub], detailed=False, threads=4), ref_cheap[:sub])

        # Fused multi-variant pass parity against individual detailed runs
        fused_keys, fused_diag = self.ext.score_variants(
            lows[:33], variants=('base', 'A', 'B', 'C'), threads=4, diagnostics=True
        )
        for v in ('base', 'A', 'B', 'C'):
            single_k, single_d = self.ext.score(lows[:33], detailed=True, variant=v, threads=2, diagnostics=True)
            np.testing.assert_array_equal(fused_keys[v], single_k)
            np.testing.assert_array_equal(fused_diag[v]['compact'], single_d['compact'])
            np.testing.assert_allclose(fused_diag[v]['log_scores'], single_d['log_scores'], rtol=0, atol=1e-14, equal_nan=True)

    def test_06_compact_features_and_synthetic_edge_cases(self):
        # 1. All-zero mass (infeasible center)
        c_zero = np.zeros((961, 10), dtype=np.int32)
        k_zero, d_zero = self.ext.score_from_counts(c_zero, detailed=False, variant='base', diagnostics=True)
        self.assertEqual(k_zero, RN.INT32_MIN)
        self.assertEqual(int(d_zero['feasible_centers']), 0)
        self.assertEqual(int(d_zero['best_center']), -1)
        self.assertTrue(all(x == 255 for x in d_zero['compact'][:12]))
        self.assertEqual(int(d_zero['compact'][14]), 255)
        self.assertTrue(int(d_zero['compact'][15]) & 1)  # ZERO_MASS flag

        # 2. Row-major first maximum tie break across identical centers
        base_row = np.array([1, 1, 6, 1, 2, 1, 4, 8, 1, 2], dtype=np.int32)
        counts = np.tile(base_row, (10, 1))
        basement = np.zeros(10, dtype=np.int32)
        sh_st = np.ones(10, dtype=np.int32)
        pal_ok = np.ones(10, dtype=np.uint8)
        k_tie, d_tie = self.ext.score_from_counts(
            counts, basement=basement, sh_static=sh_st, pal_ok=pal_ok, detailed=True, variant='base', diagnostics=True
        )
        self.assertEqual(int(d_tie['best_center']), 0)  # row-major first maximum
        self.assertEqual(int(d_tie['feasible_centers']), 10)
        self.assertAlmostEqual(float(d_tie['effective_centers']), 10.0, places=12)

        # Verify several good centers vs single peak: log(sum(exp)/N) beats single peak at equal peak height
        counts_one = counts.copy()
        counts_one[1:] = 0  # only center 0 feasible
        k_one, d_one = self.ext.score_from_counts(
            counts_one, basement=basement, sh_static=sh_st, pal_ok=pal_ok, detailed=True, variant='base', diagnostics=True
        )
        self.assertGreater(k_tie, k_one)
        self.assertAlmostEqual(
            float(d_tie['log_scores']) - float(d_one['log_scores']), math.log(10.0), places=12
        )

        # 3. Verify compact feature byte encoding on a synthetic single-center case
        grp, pool = self.ext.tables('base')
        row_hi = np.array([[2, 3, 10, 2, 4, 8, 6, 12, 3, 4]], dtype=np.int32)
        k_c, d_c = self.ext.score_from_counts(
            row_hi,
            basement=[3],
            sh_static=[2],
            nether_ex=[40],
            pal_ok=[1],
            detailed=True,
            variant='base',
            diagnostics=True,
        )
        comp = d_c['compact']
        self.assertEqual(list(comp[:10]), [int(v) * 4 for v in row_hi[0]])
        self.assertEqual(int(comp[10]), round(0.03 * 30 * 32 + 128))
        self.assertEqual(int(comp[11]), round(0.03 * 40 * 128))
        self.assertEqual(struct.unpack('<H', bytes(comp[12:14]))[0], 1)
        self.assertEqual(int(comp[14]), round(1.0 / 4.0))
        self.assertEqual(int(comp[15]), 0x80)  # DETAILED flag only

        # Cheap mode compact flags: missing stronghold + missing nether bonus
        _, d_cheap = self.ext.score_from_counts(
            row_hi, basement=[3], sh_static=[2], detailed=False, variant='base', diagnostics=True
        )
        self.assertEqual(int(d_cheap['compact'][10]), 255)
        self.assertEqual(int(d_cheap['compact'][11]), 255)
        self.assertEqual(int(d_cheap['compact'][15]), 0x02 | 0x04)

        # 4. Capacity assertions (no silent clipping)
        bad_cnt = np.array([[1, 1, 6, 1, 201, 1, 4, 8, 1, 2]], dtype=np.int32)
        with self.assertRaises(RN.NativeRankError) as cm:
            self.ext.score_from_counts(bad_cnt, basement=[0], sh_static=[1], pal_ok=[1], detailed=True)
        self.assertEqual(cm.exception.code, -3)

        bad_pool = np.array([[1, 1, 6, 1, 2, 65, 4, 8, 1, 2]], dtype=np.int32)
        with self.assertRaises(RN.NativeRankError) as cm:
            self.ext.score_from_counts(bad_pool, basement=[0], sh_static=[1], pal_ok=[1], detailed=True)
        self.assertEqual(cm.exception.code, -3)

        bad_base = np.array([[1, 1, 6, 1, 2, 5, 4, 8, 1, 2]], dtype=np.int32)
        with self.assertRaises(RN.NativeRankError) as cm:
            self.ext.score_from_counts(bad_base, basement=[6], sh_static=[1], pal_ok=[1], detailed=True)
        self.assertEqual(cm.exception.code, -3)

        # 5. Overflow guard + nearest-even quantization
        with self.assertRaises(RN.NativeRankError) as cm:
            self.ext.score_from_counts(
                np.array([base_row], dtype=np.int32),
                basement=[0],
                sh_static=[1],
                pal_ok=[1],
                lsh_override=[3000.0],
                detailed=True,
            )
        self.assertEqual(cm.exception.code, -4)

        # Check negative edge near zero mass: lsh_override=-3000.0 causes overflow when scaled * 1e6 < INT32_MIN
        with self.assertRaises(RN.NativeRankError) as cm:
            self.ext.score_from_counts(
                np.array([base_row], dtype=np.int32),
                basement=[0],
                sh_static=[1],
                pal_ok=[1],
                lsh_override=[-3000.0],
                detailed=True,
            )
        self.assertEqual(cm.exception.code, -4)

    def test_07_input_validation(self):
        with self.assertRaises(ValueError):
            self.ext.score(np.array([1, 2], dtype=np.int32), detailed=True)
        with self.assertRaises(ValueError):
            self.ext.score(np.array([[1, 2]], dtype=np.uint32), detailed=True)
        with self.assertRaises(ValueError):
            self.ext.score([-1], detailed=True)
        with self.assertRaises(ValueError):
            self.ext.score([1], detailed='yes')
        with self.assertRaises(ValueError):
            self.ext.score([1], detailed=True, threads=0)
        with self.assertRaises(ValueError):
            self.ext.score([1], detailed=True, origin=-999)
        with self.assertRaises(ValueError):
            self.ext.score([1], detailed=True, variant='unknown')
        with self.assertRaises(ValueError):
            self.ext.score_variants([1], variants=('base', 'base'))


if __name__ == '__main__':
    unittest.main()
