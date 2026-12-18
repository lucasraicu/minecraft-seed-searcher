"""Standalone unit tests for src/seed_search/clustering/phase3_analysis.py."""
import importlib.util
import inspect
import json
from pathlib import Path
import random
import unittest

import numpy as np

_MODULE_PATH = Path.cwd() / 'src' / 'seed_search' / 'clustering' / 'phase3_analysis.py'
if not _MODULE_PATH.is_file():
    _MODULE_PATH = (
        Path(__file__).resolve().parents[2]
        / 'src'
        / 'seed_search'
        / 'clustering'
        / 'phase3_analysis.py'
    )

_SPEC = importlib.util.spec_from_file_location('phase3_analysis', _MODULE_PATH)
assert _SPEC is not None and _SPEC.loader is not None
_MODULE = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(_MODULE)
summarize = _MODULE.summarize

SCHEDULED = 8192000


def _row(
    block,
    arm,
    *,
    scores=(),
    structure_points=None,
    cpu_seconds=3600.0,
    wall_seconds=900.0,
    scheduled=SCHEDULED,
):
    scores_list = list(scores)
    if structure_points is None:
        sp_list = [1 for _ in scores_list]
    else:
        sp_list = list(structure_points)
    return {
        'block': block,
        'arm': arm,
        'scheduled': scheduled,
        'cpu_seconds': cpu_seconds,
        'wall_seconds': wall_seconds,
        'scores': scores_list,
        'structure_points': sp_list,
    }


def _triplet(block, b_kw, w10_kw, r10_kw):
    return [
        _row(block, 'b', **b_kw),
        _row(block, 'w10', **w10_kw),
        _row(block, 'r10', **r10_kw),
    ]


class Phase3AnalysisTests(unittest.TestCase):
    def test_signature_defaults(self):
        sig = inspect.signature(summarize)
        params = sig.parameters
        self.assertEqual(list(params), ['rows', 'seed', 'draws'])
        self.assertEqual(params['seed'].kind, inspect.Parameter.KEYWORD_ONLY)
        self.assertEqual(params['seed'].default, 267003)
        self.assertEqual(params['draws'].kind, inspect.Parameter.KEYWORD_ONLY)
        self.assertEqual(params['draws'].default, 100000)

    def test_arm_totals_thresholds_rates_and_json_safe(self):
        rows = []
        rows.extend(
            _triplet(
                0,
                dict(
                    scores=[549, 550, 600, 625, 650, 700, 725, 750, 766],
                    structure_points=[0, 1, 2, 3, 4, 5, 6, 7, 8],
                    cpu_seconds=1800.0,
                    wall_seconds=450.0,
                ),
                dict(
                    scores=[550, 550, 766],
                    structure_points=[5, 6, 7],
                    cpu_seconds=3600.0,
                    wall_seconds=900.0,
                ),
                dict(
                    scores=[540],
                    structure_points=[2],
                    cpu_seconds=900.0,
                    wall_seconds=300.0,
                ),
            )
        )
        rows.extend(
            _triplet(
                3,
                dict(
                    scores=[599, 767],
                    structure_points=[1, 9],
                    cpu_seconds=1800.0,
                    wall_seconds=450.0,
                ),
                dict(
                    scores=[600, 700],
                    structure_points=[8, 10],
                    cpu_seconds=3600.0,
                    wall_seconds=900.0,
                ),
                dict(
                    scores=[],
                    structure_points=[],
                    cpu_seconds=900.0,
                    wall_seconds=300.0,
                ),
            )
        )

        result = summarize(rows, draws=1000)
        encoded = json.dumps(result, allow_nan=False)
        decoded = json.loads(encoded)
        self.assertEqual(decoded, result)

        self.assertEqual(result['blocks'], [0, 3])
        self.assertEqual(result['triplet_count'], 2)
        self.assertEqual(result['alpha'], 0.025)
        self.assertFalse(result['production_action'])

        b_arm = result['arms']['b']
        self.assertEqual(b_arm['blocks'], 2)
        self.assertEqual(b_arm['scheduled_seeds'], 2 * SCHEDULED)
        self.assertAlmostEqual(b_arm['cpu_seconds'], 3600.0)
        self.assertAlmostEqual(b_arm['cpu_hours'], 1.0)
        self.assertAlmostEqual(b_arm['wall_seconds'], 900.0)
        self.assertAlmostEqual(b_arm['wall_hours'], 0.25)
        self.assertAlmostEqual(b_arm['avg_cpu_seconds_per_seed'], 3600.0 / (2 * SCHEDULED))
        self.assertAlmostEqual(b_arm['avg_wall_seconds_per_seed'], 900.0 / (2 * SCHEDULED))
        self.assertEqual(b_arm['hard_pass_count'], 11)
        # sum(0..8) + 1 + 9 = 36 + 10 = 46; 46 / 11
        self.assertAlmostEqual(b_arm['mean_structure_points'], 46.0 / 11.0)

        expected_b_counts = {
            '550': 10,
            '600': 8,
            '625': 7,
            '650': 6,
            '700': 5,
            '725': 4,
            '750': 3,
            '766': 2,
        }
        self.assertEqual(b_arm['counts'], expected_b_counts)
        for key, cnt in expected_b_counts.items():
            self.assertAlmostEqual(b_arm['per_cpu_hour'][key], cnt / 1.0)
            self.assertAlmostEqual(b_arm['per_seed'][key], cnt / (2 * SCHEDULED))

        r10_arm = result['arms']['r10']
        self.assertEqual(r10_arm['counts']['550'], 0)
        self.assertEqual(r10_arm['hard_pass_count'], 1)
        self.assertAlmostEqual(r10_arm['mean_structure_points'], 2.0)

    def test_deterministic_and_order_independent_with_default_draws(self):
        rows = []
        for blk in range(4):
            rows.extend(
                _triplet(
                    blk,
                    dict(scores=[550] * (blk + 1), structure_points=[1] * (blk + 1), cpu_seconds=3600.0),
                    dict(scores=[560] * (2 * blk + 3), structure_points=[3] * (2 * blk + 3), cpu_seconds=3600.0),
                    dict(scores=[555] * (blk + 1), structure_points=[2] * (blk + 1), cpu_seconds=3600.0),
                )
            )

        res1 = summarize(rows)
        res2 = summarize(rows)
        self.assertEqual(res1, res2)
        self.assertEqual(res1['seed'], 267003)
        self.assertEqual(res1['draws'], 100000)

        shuffled = list(rows)
        random.Random(99).shuffle(shuffled)
        res3 = summarize(shuffled)
        self.assertEqual(res1, res3)

    def test_identical_triplet_indices_across_arms(self):
        # Wildly varying baseline counts per block; w10 is always exactly 2x baseline
        # with identical cpu_seconds in each block. Only identical resampling indices
        # across arms yield lower_bound == 2.0.
        counts_b = [1, 100, 2, 50, 3, 80]
        cpus = [1200.0, 7200.0, 1800.0, 5400.0, 900.0, 3600.0]
        rows = []
        for blk, (cb, cpu) in enumerate(zip(counts_b, cpus)):
            rows.extend(
                _triplet(
                    blk,
                    dict(scores=[550] * cb, structure_points=[1] * cb, cpu_seconds=cpu),
                    dict(scores=[550] * (2 * cb), structure_points=[2] * (2 * cb), cpu_seconds=cpu),
                    dict(scores=[550] * cb, structure_points=[1] * cb, cpu_seconds=cpu),
                )
            )

        res = summarize(rows, draws=5000)
        w10 = res['comparisons']['w10']
        self.assertAlmostEqual(w10['ratio'], 2.0)
        self.assertAlmostEqual(w10['lower_bound'], 2.0)
        self.assertTrue(w10['advance_to_confirmation'])

    def test_paired_cost_and_ratio_of_totals(self):
        # Challenger w10 produces 2x counts per seed, but also takes 2x cpu_seconds
        # per block (e.g. verification/polish cost). Rate per CPU hour is identical (ratio == 1.0).
        counts_b = [2, 10, 4, 20]
        cpus_b = [1000.0, 4000.0, 2000.0, 8000.0]
        rows = []
        for blk, (cb, cpu) in enumerate(zip(counts_b, cpus_b)):
            rows.extend(
                _triplet(
                    blk,
                    dict(scores=[600] * cb, structure_points=[2] * cb, cpu_seconds=cpu),
                    dict(scores=[600] * (2 * cb), structure_points=[5] * (2 * cb), cpu_seconds=2.0 * cpu),
                    dict(scores=[600] * cb, structure_points=[2] * cb, cpu_seconds=cpu),
                )
            )

        res = summarize(rows, draws=5000)
        self.assertAlmostEqual(
            res['arms']['w10']['per_seed']['550'],
            2.0 * res['arms']['b']['per_seed']['550'],
        )
        self.assertAlmostEqual(
            res['arms']['w10']['avg_cpu_seconds_per_seed'],
            2.0 * res['arms']['b']['avg_cpu_seconds_per_seed'],
        )
        w10 = res['comparisons']['w10']
        self.assertAlmostEqual(w10['ratio'], 1.0)
        self.assertAlmostEqual(w10['lower_bound'], 1.0)
        self.assertFalse(w10['advance_to_confirmation'])

        # Ratio of totals check (not mean of per-block ratios):
        # Block 0: b=10/1hr, r10=10/1hr (block ratio 1.0)
        # Block 1: b=100/10hr, r10=200/10hr (block ratio 2.0)
        # Ratio of totals = (210/11) / (110/11) = 210/110.
        rows_totals = []
        rows_totals.extend(
            _triplet(
                0,
                dict(scores=[550] * 10, cpu_seconds=3600.0),
                dict(scores=[550] * 10, cpu_seconds=3600.0),
                dict(scores=[550] * 10, cpu_seconds=3600.0),
            )
        )
        rows_totals.extend(
            _triplet(
                1,
                dict(scores=[550] * 100, cpu_seconds=36000.0),
                dict(scores=[550] * 100, cpu_seconds=36000.0),
                dict(scores=[550] * 200, cpu_seconds=36000.0),
            )
        )
        res_totals = summarize(rows_totals, draws=2000)
        self.assertAlmostEqual(res_totals['comparisons']['r10']['ratio'], 210.0 / 110.0)

    def test_advancement_boundaries(self):
        # 1) Exact ratio == 1.25 with lower_bound == 1.25 > 1 and positive shift -> advance
        rows_exact = []
        for blk in range(4):
            rows_exact.extend(
                _triplet(
                    blk,
                    dict(scores=[550] * 1000, structure_points=[2] * 1000, cpu_seconds=3600.0),
                    dict(scores=[550] * 1250, structure_points=[3] * 1250, cpu_seconds=3600.0),
                    # r10: ratio 1.249 (< 1.25), lower_bound 1.249 > 1, positive shift -> hold
                    dict(scores=[550] * 1249, structure_points=[3] * 1249, cpu_seconds=3600.0),
                )
            )
        res_exact = summarize(rows_exact, draws=2000)
        self.assertAlmostEqual(res_exact['comparisons']['w10']['ratio'], 1.25)
        self.assertAlmostEqual(res_exact['comparisons']['w10']['lower_bound'], 1.25)
        self.assertTrue(res_exact['comparisons']['w10']['advance_to_confirmation'])
        self.assertAlmostEqual(res_exact['comparisons']['r10']['ratio'], 1.249)
        self.assertFalse(res_exact['comparisons']['r10']['advance_to_confirmation'])
        self.assertEqual(res_exact['advancing_arms'], ['w10'])
        self.assertTrue(res_exact['advance_to_confirmation'])

        # 2) lower_bound == 1.0 (not > 1.0) even with ratio == 2.0 and positive shift -> hold
        rows_lb1 = []
        rows_lb1.extend(
            _triplet(
                0,
                dict(scores=[550], structure_points=[1], cpu_seconds=3600.0),
                dict(scores=[550], structure_points=[5], cpu_seconds=3600.0),
                dict(scores=[550], structure_points=[1], cpu_seconds=3600.0),
            )
        )
        rows_lb1.extend(
            _triplet(
                1,
                dict(scores=[550], structure_points=[1], cpu_seconds=3600.0),
                dict(scores=[550] * 3, structure_points=[5] * 3, cpu_seconds=3600.0),
                dict(scores=[550], structure_points=[1], cpu_seconds=3600.0),
            )
        )
        res_lb1 = summarize(rows_lb1, draws=4000)
        self.assertAlmostEqual(res_lb1['comparisons']['w10']['ratio'], 2.0)
        self.assertAlmostEqual(res_lb1['comparisons']['w10']['lower_bound'], 1.0)
        self.assertFalse(res_lb1['comparisons']['w10']['advance_to_confirmation'])

        # 3) Zero and negative mean structure-point shift -> hold
        rows_shift = []
        for blk in range(3):
            rows_shift.extend(
                _triplet(
                    blk,
                    dict(scores=[550] * 4, structure_points=[5] * 4, cpu_seconds=3600.0),
                    dict(scores=[550] * 8, structure_points=[5] * 8, cpu_seconds=3600.0),  # shift == 0
                    dict(scores=[550] * 8, structure_points=[4] * 8, cpu_seconds=3600.0),  # shift == -1
                )
            )
        res_shift = summarize(rows_shift, draws=2000)
        self.assertEqual(res_shift['comparisons']['w10']['mean_structure_shift'], 0.0)
        self.assertFalse(res_shift['comparisons']['w10']['advance_to_confirmation'])
        self.assertEqual(res_shift['comparisons']['r10']['mean_structure_shift'], -1.0)
        self.assertFalse(res_shift['comparisons']['r10']['advance_to_confirmation'])

    def test_one_sided_bonferroni_quantile(self):
        # 2 blocks: block 0 has ratio 1.0, block 1 has ratio 2.0.
        # With n=2 blocks, draws pick all block 0 with probability 0.25 (> 0.025),
        # so let's use 5 blocks: 1 block ratio 1.0, 4 blocks ratio 2.0.
        # P(all 5 draws pick block 0) = 0.2^5 = 0.00032 < 0.025.
        # P(at least 4 picks of block 0) = 0.2^5 + 5 * 0.2^4 * 0.8 = 0.00672 < 0.025.
        # P(at least 3 picks of block 0) = 0.00672 + 10 * 0.2^3 * 0.8^2 = 0.05792 > 0.025.
        # So quantile 0.025 corresponds to 3 picks of block 0 and 2 picks of ratio 2.0: (3*1 + 2*2)/5 = 1.4!
        # Whereas quantile 0.05 would also be 1.4, wait: let's pick 6 blocks where P(<=k) separates 0.025 vs 0.05:
        # 6 blocks: 1 block ratio 1.0, 5 blocks ratio 2.0.
        # P(X=6 block0) = (1/6)^6 = 0.000021
        # P(X>=5) = (1 + 30)/6^6 = 0.000664
        # P(X>=4) = (1 + 30 + 15*25)/6^6 = 406/46656 = 0.00870
        # P(X>=3) = (406 + 20*125)/46656 = 2906/46656 = 0.06228
        # Still same step. Instead make 10 blocks with distinct counts or verify exact match against rng!
        rows = []
        for blk in range(10):
            w_cnt = 1 if blk == 0 else 2
            rows.extend(
                _triplet(
                    blk,
                    dict(scores=[550] * (blk + 1), structure_points=[1] * (blk + 1), cpu_seconds=3600.0),
                    dict(scores=[550] * (w_cnt * (blk + 1)), structure_points=[2] * (w_cnt * (blk + 1)), cpu_seconds=3600.0),
                    dict(scores=[550] * (blk + 1), structure_points=[1] * (blk + 1), cpu_seconds=3600.0),
                )
            )
        draws = 5000
        seed = 12345
        res = summarize(rows, seed=seed, draws=draws)

        rng = np.random.default_rng(seed)
        idx = rng.integers(0, 10, size=(draws, 10))
        b_c = np.array([blk + 1 for blk in range(10)], dtype=np.float64)
        w_c = np.array([(1 if blk == 0 else 2) * (blk + 1) for blk in range(10)], dtype=np.float64)
        ratios = w_c[idx].sum(axis=1) / b_c[idx].sum(axis=1)
        expected_q025 = float(np.quantile(ratios, 0.025))
        expected_q05 = float(np.quantile(ratios, 0.05))
        self.assertAlmostEqual(res['comparisons']['w10']['lower_bound'], expected_q025)
        self.assertLess(res['comparisons']['w10']['lower_bound'], expected_q05)

    def test_conservative_zero_baseline_overall_and_in_draws(self):
        # 1) Zero baseline overall (b has only <550 or empty scores)
        rows_zero_all = []
        for blk in range(3):
            rows_zero_all.extend(
                _triplet(
                    blk,
                    dict(scores=[549] if blk == 0 else [], structure_points=[1] if blk == 0 else []),
                    dict(scores=[700, 750], structure_points=[5, 6]),
                    dict(scores=[], structure_points=[]),
                )
            )
        res_zero = summarize(rows_zero_all, draws=2000)
        for ch in ('w10', 'r10'):
            comp = res_zero['comparisons'][ch]
            self.assertTrue(comp['zero_baseline_overall'])
            self.assertTrue(comp['inconclusive'])
            self.assertIsNone(comp['ratio'])
            self.assertEqual(comp['lower_bound'], 0.0)
            self.assertEqual(comp['zero_baseline_draws'], 2000)
            self.assertEqual(comp['zero_baseline_draw_fraction'], 1.0)
            self.assertFalse(comp['advance_to_confirmation'])
        # r10 has 0 hard passes -> mean_structure_points is None and shift is None
        self.assertIsNone(res_zero['arms']['r10']['mean_structure_points'])
        self.assertIsNone(res_zero['comparisons']['r10']['mean_structure_shift'])
        self.assertFalse(res_zero['advance_to_confirmation'])

        # 2) Nonzero baseline overall, but >2.5% of bootstrap draws have zero baseline
        # 6 blocks: 5 blocks have b=0, 1 block has b=5. P(zero draw) = (5/6)^6 ≈ 0.3349 > 0.025.
        rows_partial = []
        for blk in range(6):
            rows_partial.extend(
                _triplet(
                    blk,
                    dict(scores=[600] * (5 if blk == 0 else 0), structure_points=[1] * (5 if blk == 0 else 0)),
                    dict(scores=[600] * 10, structure_points=[5] * 10),
                    dict(scores=[600] * 10, structure_points=[5] * 10),
                )
            )
        res_partial = summarize(rows_partial, draws=4000)
        w10 = res_partial['comparisons']['w10']
        self.assertFalse(w10['zero_baseline_overall'])
        self.assertFalse(w10['inconclusive'])
        self.assertAlmostEqual(w10['ratio'], 12.0)  # 60 / 5
        self.assertGreater(w10['zero_baseline_draws'], 100)
        self.assertAlmostEqual(w10['zero_baseline_draw_fraction'], w10['zero_baseline_draws'] / 4000)
        self.assertEqual(w10['lower_bound'], 0.0)
        self.assertFalse(w10['advance_to_confirmation'])

    def test_validation_rejects_malformed_incomplete_and_duplicate_inputs(self):
        valid = _triplet(0, dict(scores=[600]), dict(scores=[650]), dict(scores=[700]))
        self.assertEqual(summarize(valid, draws=100)['triplet_count'], 1)

        # Non-list or empty rows
        for bad_rows in [None, {}, 'abc', 123, []]:
            with self.assertRaises(ValueError):
                summarize(bad_rows, draws=100)

        # Non-dict row
        with self.assertRaises(ValueError):
            summarize([valid[0], valid[1], 'not-a-dict'], draws=100)

        # Missing each required key
        for missing_key in (
            'block',
            'arm',
            'scheduled',
            'cpu_seconds',
            'wall_seconds',
            'scores',
            'structure_points',
        ):
            bad = dict(valid[0])
            del bad[missing_key]
            with self.assertRaises(ValueError):
                summarize([bad, valid[1], valid[2]], draws=100)

        # Invalid field values
        bad_overrides = [
            {'block': -1},
            {'block': 24},
            {'block': True},
            {'block': 0.0},
            {'arm': 'control'},
            {'arm': 'B'},
            {'scheduled': 8192001},
            {'scheduled': float(SCHEDULED)},
            {'scheduled': True},
            {'cpu_seconds': 0},
            {'cpu_seconds': -1.0},
            {'cpu_seconds': float('nan')},
            {'cpu_seconds': float('inf')},
            {'cpu_seconds': True},
            {'wall_seconds': 0.0},
            {'wall_seconds': -2.0},
            {'wall_seconds': float('-inf')},
            {'wall_seconds': False},
            {'scores': '600'},
            {'scores': (600,)},
            {'scores': [600.0]},
            {'scores': [True]},
            {'structure_points': '1'},
            {'structure_points': [1.5]},
            {'structure_points': [False]},
            {'scores': [600, 700], 'structure_points': [1]},
        ]
        for override in bad_overrides:
            bad = dict(valid[0])
            bad.update(override)
            with self.assertRaises(ValueError):
                summarize([bad, valid[1], valid[2]], draws=100)

        # Duplicate (block, arm)
        with self.assertRaises(ValueError):
            summarize(valid + [dict(valid[0])], draws=100)

        # Incomplete triplet
        with self.assertRaises(ValueError):
            summarize(valid[:2], draws=100)

        # Bad seed / draws
        for kw in [{'seed': -1}, {'seed': True}, {'seed': 1.5}, {'draws': 0}, {'draws': -5}, {'draws': True}, {'draws': 10.5}]:
            with self.assertRaises(ValueError):
                summarize(valid, **kw)


if __name__ == '__main__':
    unittest.main()
