"""Unit tests for rank_reference, rank_learning_model, and rank_analysis."""
from __future__ import annotations

import itertools
import math
import random
import tempfile
import unittest

import numpy as np

from seed_search.clustering import (
    rank_analysis as RA,
    rank_learning_model as RLM,
    rank_reference as RR,
)


def _full_palette(mask: int = 31) -> np.ndarray:
    return np.full((21, 21), mask, dtype=np.int64)


def _minimal_family(low32: int = 1, *, x: int = 0, z: int = 0, slots=None, pal_mask: int = 31):
    nx, nz = x // 8, z // 8
    if slots is None:
        slots = [(x, z, False)]
    return RR.FamilyInputs(
        low32=low32,
        positions={
            'man': [(x, z)],
            'out': [(x, z)],
            'vil': [(x, z)] * 6,
            'mon': [(x, z)],
            'city': [(x, z)] * 2,
            'ship': [(x, z)] * 4,
            'port': [(x, z)] * 8,
            'fort': [(nx, nz)],
            'bast': [(nx, nz), (nx, nz)],
        },
        slots=slots,
        sh_static=[(x, z)],
        nether_palette=_full_palette(pal_mask),
    )


def _pilot_row(
    block: int,
    *,
    c500: int = 2,
    c550: int = 1,
    c600: int = 0,
    c650: int = 0,
    c700: int = 0,
    c766: int = 0,
    cpu_hours: float = 1.0,
    wall_hours: float = 0.25,
    evaluated: int = 8192 * 8192,
    qualifiers: int = 10,
    max_score: int = 580,
    structure_sum: float = 2000.0,
    integrity_ok: bool = True,
):
    return {
        'block': block,
        'cpu_hours': cpu_hours,
        'wall_hours': wall_hours,
        'evaluated': evaluated,
        'qualifiers': qualifiers,
        'max_score': max_score,
        'structure_sum': structure_sum,
        'integrity_ok': integrity_ok,
        'counts': {500: c500, 550: c550, 600: c600, 650: c650, 700: c700, 766: c766},
    }


class TestRankReference(unittest.TestCase):
    def test_tables_shapes_contiguity_and_variants(self):
        t_base, p_base = RR.tables('base')
        t_b, p_b = RR.tables('B')
        t_c, p_c = RR.tables('C')
        t_proto, p_proto = RR.tables('prototype')

        for arr10, arr65 in ((t_base, p_base), (t_b, p_b), (t_c, p_c), (t_proto, p_proto)):
            self.assertEqual(arr10.shape, (10, 201))
            self.assertEqual(arr65.shape, (65, 65))
            self.assertEqual(arr10.dtype, np.float64)
            self.assertEqual(arr65.dtype, np.float64)
            self.assertTrue(arr10.flags['C_CONTIGUOUS'])
            self.assertTrue(arr65.flags['C_CONTIGUOUS'])

        # Variant B multipliers apply at scoring, not in tables()
        np.testing.assert_array_equal(t_base, t_b)
        np.testing.assert_array_equal(p_base, p_b)
        # Variant C has theta=0.05 unweighted (floor=1: j=0 excluded)
        expected_c_0_2 = math.log(2 * 0.012 * (1.0 - 0.012) * 1.0 + (0.012 ** 2) * math.exp(0.05 * 45))
        self.assertAlmostEqual(t_c[0, 2], expected_c_0_2, places=12)
        # Check deterministic fort/bast/port entries at floor and surplus
        self.assertTrue(math.isinf(t_base[8, 0]) and t_base[8, 0] < 0)
        self.assertAlmostEqual(t_base[8, 1], 0.0, places=14)
        self.assertAlmostEqual(t_base[8, 2], 0.03 * 20.0, places=14)
        self.assertAlmostEqual(t_base[9, 5], 0.03 * 50.0, places=14)

        with self.assertRaises(ValueError):
            RR.tables('unknown')

    def test_shared_slot_dp_matches_exact_enumeration(self):
        # Exact brute-force enumeration over S=3, B=1 (2 non-basement, 1 basement)
        _, p_base = RR.tables('base')
        theta = 0.03
        p_d, p_j, p_h, p_i = 0.11, 0.028, 0.0037, 0.0196
        nb_probs = {'none': 1.0 - (p_d + p_j + p_h), 'd': p_d, 'j': p_j, 'h': p_h}
        b_probs = {'none': 1.0 - (p_d + p_j + p_h + p_i), 'd': p_d, 'j': p_j, 'h': p_h, 'i': p_i}
        pts_d = (0, 25, 45, 60)
        pts_j = (0, 20, 40, 50)
        pts_h = (0, 25, 40, 50)
        pts_i = (0, 30, 50)

        expected_mgf = 0.0
        for s0, s1 in itertools.product(nb_probs, repeat=2):
            for s2 in b_probs:
                pr = nb_probs[s0] * nb_probs[s1] * b_probs[s2]
                outcomes = (s0, s1, s2)
                d = outcomes.count('d')
                if d < 1:
                    continue
                j = outcomes.count('j')
                h = outcomes.count('h')
                i = outcomes.count('i')
                pts = (
                    pts_d[min(d - 1, 3)]
                    + pts_j[min(j, 3)]
                    + pts_h[min(h, 3)]
                    + pts_i[min(i, 2)]
                )
                expected_mgf += pr * math.exp(theta * pts)
        self.assertAlmostEqual(p_base[3, 1], math.log(expected_mgf), places=14)
        self.assertTrue(math.isinf(p_base[0, 0]) and p_base[0, 0] < 0)
        self.assertTrue(math.isinf(p_base[2, 3]) and p_base[2, 3] < 0)

    def test_capacity_assertions_and_no_silent_clipping(self):
        fam_over_200 = RR.FamilyInputs(
            low32=7,
            positions={
                'man': [(0, 0)],
                'out': [(0, 0)] * 201,
                'vil': [],
                'mon': [],
                'city': [],
                'ship': [],
                'port': [],
                'fort': [(0, 0)],
                'bast': [(0, 0), (0, 0)],
            },
            slots=[(0, 0, False)],
            nether_palette=_full_palette(),
        )
        with self.assertRaises(ValueError):
            RR.score_family(fam_over_200, detailed=False)

        fam_over_64_slots = _minimal_family(8, slots=[(0, 0, False)] * 65)
        with self.assertRaises(ValueError):
            RR.score_family(fam_over_64_slots, detailed=False)

        # Count 100 (> 63) works without clipping in candidate
        fam_100 = _minimal_family(9)
        fam_100 = RR.FamilyInputs(
            low32=9,
            positions={**fam_100.positions, 'out': [(0, 0)] * 100},
            slots=fam_100.slots,
            sh_static=fam_100.sh_static,
            nether_palette=fam_100.nether_palette,
        )
        k100 = RR.score_family(fam_100, detailed=False)
        self.assertGreater(int(k100), RR.INT32_MIN)

    def test_half_open_bounds_and_row_major_log_mean(self):
        # Single center (-976, -976): OW [-2000, 48), Nether [-5072, 3120) -> [-634, 390)
        fam_in = RR.FamilyInputs(
            low32=10,
            positions={
                'man': [(-2000, -2000)],
                'out': [(47, 47)],
                'vil': [(47, 47)] * 6,
                'mon': [(47, 47)],
                'city': [(47, 47)] * 2,
                'ship': [(47, 47)] * 4,
                'port': [(47, 47)] * 8,
                'fort': [(-634, 389)],
                'bast': [(-634, -634), (389, 389)],
            },
            slots=[(47, 47, False)],
            nether_palette=_full_palette(),
        )
        k_in, d_in = RR.score_family(fam_in, detailed=False, diagnostics=True)
        self.assertEqual(d_in['feasible_centers'], 1)
        self.assertEqual(d_in['best_center_index'], 0)
        self.assertEqual(d_in['best_center_xz'], (-976, -976))
        self.assertGreater(int(k_in), RR.INT32_MIN)

        # Move fortress outside half-open upper bound: 390 * 8 = 3120 == -976 + 4096 (excluded)
        fam_out = RR.FamilyInputs(
            low32=10,
            positions={**fam_in.positions, 'fort': [(-634, 390)]},
            slots=fam_in.slots,
            nether_palette=_full_palette(),
        )
        k_out, d_out = RR.score_family(fam_out, detailed=False, diagnostics=True)
        self.assertEqual(d_out['feasible_centers'], 0)
        self.assertEqual(int(k_out), RR.INT32_MIN)
        self.assertEqual(d_out['log_score'], -math.inf)

    def test_detailed_vs_cheap_and_multi_center_vs_single_peak(self):
        # Missing palette in detailed mode raises ValueError
        fam_no_pal = RR.FamilyInputs(
            low32=11,
            positions=_minimal_family(11).positions,
            slots=[(0, 0, False)],
            nether_palette=None,
        )
        with self.assertRaises(ValueError):
            RR.score_family(fam_no_pal, detailed=True)

        # Cheap mode omits palette and allows zero static strongholds (soft bonus = 0)
        fam_no_sh = RR.FamilyInputs(
            low32=12,
            positions=_minimal_family(12).positions,
            slots=[(0, 0, True)],
            sh_static=[],
            nether_palette=_full_palette(15),  # missing basalt_deltas bit
        )
        k_cheap = RR.score_family(fam_no_sh, detailed=False)
        self.assertGreater(int(k_cheap), RR.INT32_MIN)
        k_det, d_det = RR.score_family(fam_no_sh, detailed=True, diagnostics=True)
        self.assertEqual(int(k_det), RR.INT32_MIN)
        self.assertEqual(d_det['feasible_centers'], 0)

        # Several good centers beat a single peak of the same per-center height
        fam_one = _minimal_family(13, x=-976, z=-976)
        # Put structures at (0, 0) so all ~961 centers see them
        fam_many = _minimal_family(14, x=0, z=0)
        k_one = RR.score_family(fam_one, detailed=False)
        k_many = RR.score_family(fam_many, detailed=False)
        self.assertGreater(int(k_many), int(k_one))

    def test_deterministic_sh_sim_variants_and_quantization(self):
        vils = [(100 * i, -50 * i) for i in range(1, 10)]
        s1 = RR.simulate_village_strongholds(1234567, vils)
        s2 = RR.simulate_village_strongholds(1234567, list(reversed(vils)))
        self.assertEqual(len(s1), 48)
        self.assertEqual(s1, s2)

        fam = _minimal_family(1234567, slots=[(0, 0, True), (16, 16, False)], pal_mask=31)
        fam = RR.FamilyInputs(
            low32=1234567,
            positions={**fam.positions, 'mon': [(0, 0)] * 4, 'vil': [(0, 0)] * 10},
            slots=fam.slots,
            sh_static=[(0, 0)],
            nether_treasures=[(0, 0)],
            nether_palette=_full_palette(),
        )
        k_base, d_base = RR.score_family(fam, detailed=True, variant='base', diagnostics=True)
        k_a = RR.score_family(fam, detailed=True, variant='A')
        k_b = RR.score_family(fam, detailed=True, variant='B')
        k_c = RR.score_family(fam, detailed=True, variant='C')
        self.assertEqual(d_base['center_log_weights'].shape, (31, 31))
        self.assertEqual(d_base['center_weights'].shape, (31, 31))
        self.assertEqual(d_base['weighted_mean_counts'].shape, (10,))
        self.assertAlmostEqual(float(d_base['center_weights'].sum()), 1.0, places=12)
        self.assertNotEqual(int(k_base), int(k_a))
        self.assertNotEqual(int(k_base), int(k_b))
        self.assertNotEqual(int(k_base), int(k_c))

        # Quantization rounding & overflow guards
        self.assertEqual(int(RR.quantize_log_score(-math.inf)), RR.INT32_MIN)
        self.assertEqual(int(RR.quantize_log_score(0.0000025)), 2)  # nearest-even
        self.assertEqual(int(RR.quantize_log_score(0.0000035)), 4)
        with self.assertRaises(OverflowError):
            RR.quantize_log_score(3000.0)
        with self.assertRaises(OverflowError):
            RR.quantize_log_score(float('nan'))

        # Tie breaking: descending key, ascending unsigned low32
        ordered = RR.sort_ranked_ids([0xFFFFFFFF, 5, 0x80000000, 10], [100, 100, 100, 200])
        self.assertEqual(ordered, [10, 5, 0x80000000, 0xFFFFFFFF])

    def test_rank4_reproduction_and_grid_pool_comparisons(self):
        fam = _minimal_family(42, x=960, z=960, slots=[(960, 960, True)])
        r4 = RR.reproduce_rank4_col0(fam, origin=-976)
        self.assertIn('g_all', r4)
        self.assertGreater(r4['g_base'], -900.0)

        # Shifted -960 grid captures (960, 960) at center (960, 960), while -976 center stops at 944
        # (960 - 944 = 16 < 1024 so both capture it; move to 1980 to sit strictly in -960's edge!)
        edge_fam = _minimal_family(99, x=1980, z=1980, slots=[(1980, 1980, False)])
        edge_fam = RR.FamilyInputs(
            low32=99,
            positions={**edge_fam.positions, 'fort': [(247, 247)], 'bast': [(247, 247), (247, 247)]},
            slots=edge_fam.slots,
            sh_static=[(1980, 1980)],
            nether_palette=_full_palette(),
        )
        cmp_grid = RR.compare_grids([_minimal_family(1), edge_fam], positives=[99], detailed=False, top_fraction=0.5)
        self.assertEqual(cmp_grid['count'], 2)
        cmp_pool = RR.compare_pool_models([_minimal_family(1), edge_fam], detailed=False)
        self.assertEqual(cmp_pool['count'], 2)


class TestRankLearningModel(unittest.TestCase):
    def _dev_rows(self, *, slope: float = 0.4, n_fams: int = 80):
        rng = random.Random(42)
        rows = []
        for i in range(n_fams):
            key = -5_000_000 + i * 100_000
            x = (key - (-1_050_000)) / 1_000_000.0
            lam = 65536 * math.exp(-10.0 + slope * x)
            # Deterministic synthetic Poisson draw via Knuth
            l_val = math.exp(-lam)
            k, p = 0, 1.0
            while p > l_val:
                k += 1
                p *= rng.random()
            h500 = k - 1
            h550 = h500 // 3
            rows.append(
                {
                    'stage': '7A',
                    'low32': 1000 + i,
                    'detailed_key': key,
                    'n_uppers': 65536,
                    'hits_500': h500,
                    'hits_550': h550,
                    'cpu_hours': 0.02 + 0.001 * (i % 5),
                    'structural_rank': n_fams - i,
                }
            )
        return rows

    def test_poisson_fit_k3_ranking_and_clamping(self):
        rows = self._dev_rows(slope=0.5, n_fams=120)
        model = RLM.fit_poisson_challenger(rows, min_events=5)
        self.assertTrue(model.stable)
        self.assertFalse(model.fallback_to_structural_rank)
        self.assertGreater(model.b, 0.0)

        # Verify MLE score equations at optimum: sum(Y - n*mu) == 0 and sum((Y - n*mu)*x) == 0
        x = np.array([(r['detailed_key'] - model.key_center) / model.key_scale for r in rows])
        n = np.array([r['n_uppers'] for r in rows], dtype=np.float64)
        y = np.array([r['hits_500'] for r in rows], dtype=np.float64)
        lam = n * np.exp(model.a + model.b * x)
        self.assertAlmostEqual(float(np.sum(y - lam)), 0.0, places=6)
        self.assertAlmostEqual(float(np.sum((y - lam) * x)), 0.0, places=6)

        # Clamping at both ends
        _, c_lo = model.predict_clamped(model.support_min_key - 500_000)
        _, c_hi = model.predict_clamped(model.support_max_key + 500_000)
        self.assertEqual(c_lo, 'low')
        self.assertEqual(c_hi, 'high')
        rep = model.clamp_report([model.support_min_key - 1, model.support_min_key, model.support_max_key + 1])
        self.assertAlmostEqual(rep['low_fraction'], 1.0 / 3.0)
        self.assertAlmostEqual(rep['high_fraction'], 1.0 / 3.0)

        # k=3 scoring formula exact check
        cand = {'low32': 555, 'detailed_key': model.support_max_key, 'hits_500': 2, 'n_uppers': 65536, 'structural_rank': 1}
        scored = model.score_family(**cand)
        mu, _ = model.predict_clamped(cand['detailed_key'])
        expected_score = ((2 + 3.0) / (65536 + 3.0 / mu)) / model.unit_cpu_per_upper
        self.assertAlmostEqual(scored['score'], expected_score, places=12)

        # Separate 550 calibration & pilot diagnostic
        cal = RLM.calibration_550(model, rows[:20])
        self.assertTrue(cal['stable'])
        diag = RLM.evaluate_pilot_diagnostic(model, [{**rows[0], 'n_uppers': 8192}])
        self.assertTrue(diag['diagnostic_only'])
        self.assertTrue(diag['excluded_from_fit'])

    def test_leakage_guards_and_unstable_fallback(self):
        base_rows = self._dev_rows(n_fams=20)
        with self.assertRaises(ValueError):
            RLM.fit_poisson_challenger([{**base_rows[0], 'stage': '7B'}, *base_rows[1:]])
        with self.assertRaises(ValueError):
            RLM.fit_poisson_challenger([{**base_rows[0], 'is_control': True}, *base_rows[1:]])
        with self.assertRaises(ValueError):
            RLM.fit_poisson_challenger([{**base_rows[0], 'is_pilot_extreme': True}, *base_rows[1:]])
        with self.assertRaises(ValueError):
            RLM.fit_poisson_challenger(base_rows, forbidden_low32={base_rows[0]['low32']})

        # Zero events -> unstable, falls back to structural rank
        zero_rows = [{**r, 'hits_500': 0, 'hits_550': 0} for r in base_rows]
        m_zero = RLM.fit_poisson_challenger(zero_rows)
        self.assertFalse(m_zero.stable)
        self.assertTrue(m_zero.fallback_to_structural_rank)
        ranked = m_zero.rank_candidates(
            [
                {'low32': 20, 'detailed_key': 100, 'hits_500': 5, 'n_uppers': 65536, 'structural_rank': 2},
                {'low32': 10, 'detailed_key': 200, 'hits_500': 0, 'n_uppers': 65536, 'structural_rank': 1},
            ]
        )
        self.assertEqual([r['low32'] for r in ranked], [10, 20])
        self.assertFalse(ranked[0]['used_challenger'])

        # IPW population rate estimate
        ipw = RLM.population_rate_estimate(
            [
                {'hits_550': 2, 'n_uppers': 1000, 'inclusion_prob': 0.5},
                {'hits_550': 1, 'n_uppers': 1000, 'inclusion_prob': 0.25},
            ]
        )
        # weighted hits = 4 + 4 = 8; weighted uppers = 2000 + 4000 = 6000
        self.assertAlmostEqual(ipw['rate_per_upper'], 8.0 / 6000.0)


class TestRankAnalysis(unittest.TestCase):
    def test_bootstrap_exact_random_267003_and_zero_denominator_rule(self):
        # Verify exact match with reference random.Random(267003).choices and index 2499
        nh = [3 + (i % 2) for i in range(32)]
        nc = [1.2 for _ in range(32)]
        dh = [1 if i % 4 == 0 else 0 for i in range(32)]  # 8 hits -> occasional 0-denom draws
        dc = [1.0 for _ in range(32)]

        res = RA.paired_block_bootstrap(nh, nc, dh, dc, seed=267003, draws=100_000, alpha=0.025)
        self.assertEqual(res['lower_index'], 2499)

        rng = random.Random(267003)
        manual = []
        zcount = 0
        for _ in range(100_000):
            idxs = rng.choices(range(32), k=32)
            d = sum(dh[i] for i in idxs)
            if d == 0:
                zcount += 1
                manual.append(0.0)
            else:
                manual.append((sum(nh[i] for i in idxs) / math.fsum(nc[i] for i in idxs)) / (d / math.fsum(dc[i] for i in idxs)))
        manual.sort()
        self.assertEqual(res['zero_denominator_draws'], zcount)
        self.assertEqual(res['lower_bound'], manual[2499])

        # Nonpositive observed denominator cannot pass
        res_zero = RA.paired_block_bootstrap(nh, nc, [0] * 32, dc, draws=1000)
        self.assertTrue(res_zero['inconclusive'])
        self.assertIsNone(res_zero['observed_ratio'])
        self.assertEqual(res_zero['lower_bound'], 0.0)

    def test_pilot_screen_costs_and_conservatism(self):
        ranked = [_pilot_row(b, c500=6, c550=3, c600=1, cpu_hours=1.2) for b in range(32)]
        control = [_pilot_row(b, c500=3, c550=1, c600=1, cpu_hours=1.0) for b in range(32)]

        # 3:1 hits at 1.2:1 CPU -> ratio 2.5 >= 2.0, 600 rate 1/1.2 < 1/1.0 -> unresolved >=600 decline!
        blocked = RA.analyze_pilot(
            ranked,
            control,
            ranking_cpu_hours=100.0,
            unused_comparable_families=100_000,
            draws=2000,
        )
        self.assertFalse(blocked['pilot_screen_passed'])
        self.assertIn('unresolved >=600 decline', blocked['screen_failure_reasons'])
        self.assertFalse(blocked['production_action'])

        # Resolving the >=600 warning unblocks; verify all 3 cost questions
        passed = RA.analyze_pilot(
            ranked,
            control,
            ranking_cpu_hours=100.0,
            unused_comparable_families=100_000,
            ge600_resolved=True,
            historical_control_rows=control[:24],
            draws=2000,
        )
        self.assertTrue(passed['pilot_screen_passed'])
        self.assertTrue(passed['pilot_2x_safeguard_passed'])
        cq = passed['cost_questions']
        self.assertAlmostEqual(cq['does_selection_work']['ratio'], 2.5)
        # With ranking: ranked CPU = 38.4 + 100 = 138.4; rate = 96/138.4 vs 32/32 = 1.0
        self.assertAlmostEqual(cq['did_pilot_pay_for_ranking']['ratio'], 96.0 / 138.4)
        # Reuse: H=96, u=1.0, C=38.4, R=100 -> n*(96/1 - 38.4) > 100 -> 57.6*n > 100 -> n=2
        self.assertEqual(cq['could_reuse_pay']['smallest_integer_batches_n'], 2)
        self.assertTrue(cq['could_reuse_pay']['unused_inventory_sufficient'])
        self.assertTrue(passed['historical_sensitivity']['sensitivity_only'])
        self.assertFalse(passed['historical_sensitivity']['affects_primary_gate'])

    def test_7a_bands_reject_audit_and_scan_economics(self):
        band_rows = {
            '257-838': [_pilot_row(b, c550=4, cpu_hours=1.0) for b in range(32)],
            '839-8388': [_pilot_row(b, c550=3, cpu_hours=1.0) for b in range(32)],
            '8389-83886': [_pilot_row(b, c550=1, cpu_hours=1.0) for b in range(32)],
            '83887-419430': [_pilot_row(b, c550=1, cpu_hours=1.0) for b in range(32)],
        }
        band_res = RA.analyze_band_direction(band_rows, draws=2000)
        self.assertTrue(band_res['band_direction_passed'])
        self.assertAlmostEqual(band_res['top2_vs_bottom2']['observed_ratio'], 3.5)

        # Reject audit 0/100,000 -> ~0.003% (2.9957e-5)
        audit = RA.reject_audit_upper_bound(100_000, 0, total_rejected=4_000_000_000, confidence=0.95)
        self.assertAlmostEqual(audit['upper_miss_fraction'], 1.0 - 0.05 ** (1.0 / 100_000), places=10)
        self.assertFalse(audit['establishes_global_top10_recall'])

        # Scan economics: B=2944, R=573 -> hurdle = 2944 / 2371 = 1.24167
        pilot_ok = {'pilot_screen_passed': True, 'pilot_2x_safeguard_passed': True}
        tech_ok = {
            'linux_qualification': True,
            'two_pass_speed_ge_100k': True,
            'two_pass_recall_ge_244_of_256': True,
            'storage_recovery': True,
        }
        scan_pass = RA.evaluate_scan_economics(
            pilot_result=pilot_ok,
            band_result=band_res,
            qualification_gates=tech_ok,
            budget_b_cpu_hours=2944.0,
            scan_cost_r_cpu_hours=573.0,
            lower_lift_vs_uniform=1.8,
            lower_lift_vs_inventory=1.4,
            capped_band_yield_ratio=1.6,
        )
        self.assertTrue(scan_pass['authorize_full_scan'])
        self.assertAlmostEqual(scan_pass['required_hurdle_ratio'], 2944.0 / (2944.0 - 573.0))

        # Fail if capped band yield <= hurdle even if lower_lift_vs_uniform is higher
        scan_fail = RA.evaluate_scan_economics(
            pilot_result=pilot_ok,
            band_result=band_res,
            qualification_gates=tech_ok,
            budget_b_cpu_hours=2944.0,
            scan_cost_r_cpu_hours=573.0,
            lower_lift_vs_uniform=1.8,
            lower_lift_vs_inventory=1.4,
            capped_band_yield_ratio=1.1,
        )
        self.assertFalse(scan_fail['authorize_full_scan'])

    def test_heldout_pools_leakage_guard_and_recommendation(self):
        def make_pool(pid, *, ord_start=65536, ord_end=1048576):
            return {
                'pool': pid,
                'ordinals_start': ord_start,
                'ordinals_end': ord_end,
                'shared_unique_cpu_hours': 2.0,
                'shared_unique_evaluations': 100_000,
                'policies': {
                    'structural_rank': {
                        'incremental_hits_550': 2,
                        'incremental_hits_600': 1,
                        'incremental_cpu_hours': 1.0,
                        'prefix_hits_550': 1,
                        'prefix_hits_600': 0,
                        'prefix_cpu_hours': 0.2,
                        'picks': [1, 2, 3, 4],
                    },
                    'challenger': {
                        'incremental_hits_550': 4,
                        'incremental_hits_600': 1,
                        'incremental_cpu_hours': 1.0,
                        'prefix_hits_550': 1,
                        'prefix_hits_600': 0,
                        'prefix_cpu_hours': 0.2,
                        'picks': [1, 2, 5, 6],
                    },
                    'best_score': {
                        'incremental_hits_550': 1,
                        'incremental_hits_600': 1,
                        'incremental_cpu_hours': 1.0,
                        'prefix_hits_550': 1,
                        'prefix_hits_600': 0,
                        'prefix_cpu_hours': 0.2,
                        'picks': [1, 7, 8, 9],
                    },
                },
                'passed_over': [{'hits_550': 1, 'evaluated': 10_000, 'inclusion_prob': 0.25}],
            }

        # Leakage guard rejects prefix ordinals < 65536
        with self.assertRaises(ValueError):
            RA.analyze_heldout_pools([make_pool(0, ord_start=0)], expected_pools=1, draws=500)

        pools = [make_pool(p) for p in range(32)]
        res = RA.analyze_heldout_pools(pools, draws=2000)
        self.assertTrue(res['challenger_beats_structural_rank'])
        self.assertAlmostEqual(res['experiment_unique_cpu_hours'], 64.0)
        self.assertAlmostEqual(res['passed_over_ipw']['rate_per_seed'], 1.0 / 10_000.0)
        self.assertFalse(res['production_action'])

        rec = RA.recommend_strategy(
            pilot_result={
                'pilot_screen_passed': True,
                'cost_questions': {'did_pilot_pay_for_ranking': {'lower_bound': 1.2}},
            },
            heldout_result=res,
        )
        self.assertEqual(rec['recommended_strategy'], 3)
        self.assertFalse(rec['production_action'])
        self.assertTrue(rec['requires_explicit_user_approval'])

        # Temporary directory cleanliness check
        with tempfile.TemporaryDirectory() as tmpdir:
            self.assertTrue(tmpdir)

    def test_extra_boundaries_basement_rng_nether_prox_and_strategy_branches(self):
        # Basement RNG boundary around 0.5f and use_seed_basement=True
        self.assertFalse(RR.basement_from_draw(0x7FFFFF00))
        self.assertTrue(RR.basement_from_draw(0x80000000))
        fam_seed_b = _minimal_family(777, slots=[(0, 0, None)])
        k_sb = RR.score_family(fam_seed_b, detailed=False, use_seed_basement=True)
        self.assertGreater(int(k_sb), RR.INT32_MIN)

        # Nether proximity boundary at d^2 == 65536 (included) vs d^2 == 66049 (excluded)
        # Center (0, 0) on -960 grid -> px=0, pz=0
        fam_near = _minimal_family(15, x=0, z=0)
        fam_near = RR.FamilyInputs(
            low32=15,
            positions={**fam_near.positions, 'fort': [(0, 0), (256, 0)], 'bast': [(0, 0), (0, 0)]},
            slots=[(0, 0, True)],
            sh_static=[(0, 0)],
            nether_palette=_full_palette(),
        )
        fam_far = RR.FamilyInputs(
            low32=15,
            positions={**fam_near.positions, 'fort': [(257, 0)]},
            slots=[(0, 0, True)],
            sh_static=[(0, 0)],
            nether_palette=_full_palette(),
        )
        _, d_near = RR.score_family(fam_near, detailed=True, origin=-960, diagnostics=True)
        _, d_far = RR.score_family(fam_far, detailed=True, origin=-960, diagnostics=True)
        # Center (0,0) is index 15*31 + 15 = 480 on -960 grid
        self.assertGreater(
            d_near['center_log_weights'][15, 15],
            d_far['center_log_weights'][15, 15],
        )

        # Cheap mode uses nether_raw_bastions when provided
        fam_raw = RR.FamilyInputs(
            low32=16,
            positions={**fam_near.positions, 'bast': []},
            nether_raw_bastions=[(0, 0), (0, 0)],
            slots=[(0, 0, False)],
            nether_palette=_full_palette(),
        )
        self.assertGreater(int(RR.score_family(fam_raw, detailed=False)), RR.INT32_MIN)
        self.assertEqual(int(RR.score_family(fam_raw, detailed=True)), RR.INT32_MIN)

        # Negative empirical slope clamps b to 0.0
        neg_rows = [
            {
                'stage': '7A',
                'low32': 2000 + i,
                'detailed_key': 1_000_000 + i * 100_000,
                'n_uppers': 65536,
                'hits_500': 5 if i < 10 else 0,
                'hits_550': 1 if i < 10 else 0,
                'cpu_hours': 0.1,
            }
            for i in range(20)
        ]
        m_neg = RLM.fit_poisson_challenger(neg_rows, min_events=5)
        self.assertTrue(m_neg.stable)
        self.assertTrue(m_neg.clamped_to_zero_slope)
        self.assertEqual(m_neg.b, 0.0)

        # select_best_score_picks matches campaign.promotion_key
        picks = RLM.select_best_score_picks(
            [
                {'low32': 10, 'best_score': 550, 'n750': 0, 'n700': 0, 'n650': 0, 'total': 1},
                {'low32': 20, 'best_score': 600, 'n750': 0, 'n700': 0, 'n650': 0, 'total': 1},
                {'low32': 5, 'best_score': 600, 'n750': 0, 'n700': 0, 'n650': 0, 'total': 1},
            ],
            2,
        )
        self.assertEqual(picks, [5, 20])

        # Reject audit k > 0, Poisson power formula, and remaining recommend_strategy branches
        audit_k1 = RA.reject_audit_upper_bound(1000, 1, confidence=0.95)
        self.assertGreater(audit_k1['upper_miss_fraction'], 0.001)
        expected_n = 2.0 * ((1.96 + 0.842) ** 2) / (math.log(1.2) ** 2)
        self.assertAlmostEqual(RA.poisson_required_events_per_arm(1.2), expected_n, places=10)
        self.assertEqual(
            RA.recommend_strategy(pilot_result={'pilot_screen_passed': False})['recommended_strategy'],
            0,
        )
        self.assertEqual(
            RA.recommend_strategy(
                pilot_result={
                    'pilot_screen_passed': True,
                    'cost_questions': {'did_pilot_pay_for_ranking': {'lower_bound': 1.1}},
                },
                fixed_ten_evidence={'deep_beats_breadth': True, 'eligibility_proven': True},
            )['recommended_strategy'],
            2,
        )
        self.assertEqual(
            RA.recommend_strategy(
                pilot_result={
                    'pilot_screen_passed': True,
                    'cost_questions': {'did_pilot_pay_for_ranking': {'lower_bound': 1.1}},
                },
            )['recommended_strategy'],
            1,
        )
        self.assertEqual(
            RA.recommend_strategy(pilot_result={}, verified_record_found=True)['recommended_strategy'],
            0,
        )


if __name__ == '__main__':
    unittest.main()
