"""Standalone unit and reference fixture tests for phase3_rank."""

import importlib.util
import json
import math
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
MODULE_PATH = ROOT / "src" / "seed_search" / "clustering" / "phase3_rank.py"
FIXTURE_PATH = Path(__file__).resolve().parent / "phase3_rank_reference.json"

_spec = importlib.util.spec_from_file_location("phase3_rank", MODULE_PATH)
_mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_mod)

structure_score = _mod.structure_score
select_top = _mod.select_top


def _naive_expected(p: float, base: int, lut: tuple[int, ...], n: int) -> float:
    last = len(lut) - 1
    if p == 1.0:
        return float(lut[min(max(n - base, 0), last)])
    q = 1.0 - p
    acc = 0.0
    for k in range(n + 1):
        prob = math.comb(n, k) * (p ** k) * (q ** (n - k))
        idx = min(max(k - base, 0), last)
        acc += prob * lut[idx]
    return acc


def _naive_structure_score(positions) -> float | None:
    specs = {
        1: (0.449, 1, (0, 20, 40, 50)),
        2: (0.085, 1, (0, 25, 40, 50)),
        3: (0.437, 6, (0, 10, 20, 30, 40, 50)),
        4: (0.096, 2, (0, 20, 40, 55, 65)),
        5: (0.972, 2, (0, 20, 35, 50)),
        6: (1.0, 1, (0, 20, 35, 50)),
        7: (1.0, 8, (0, 5, 10, 15, 20)),
        8: (0.18, 4, (0, 5, 10, 15, 20)),
    }
    best = None
    for i in range(62):
        cx = -976 + 32 * i
        for j in range(62):
            cz = -976 + 32 * j
            counts = {k: 0 for k in range(9)}
            for kind, x, z, _ in positions:
                if kind not in counts:
                    continue
                if kind in (5, 6):
                    if cx - 4096 <= 8 * x < cx + 4096 and cz - 4096 <= 8 * z < cz + 4096:
                        counts[kind] += 1
                else:
                    if cx - 1024 <= x < cx + 1024 and cz - 1024 <= z < cz + 1024:
                        counts[kind] += 1
            if counts[0] >= 1 and counts[5] >= 2 and counts[6] >= 1:
                score = sum(
                    _naive_expected(p, base, lut, counts[kind])
                    for kind, (p, base, lut) in specs.items()
                )
                if best is None or score > best:
                    best = score
    return best


class TestPhase3Rank(unittest.TestCase):
    def test_reference_fixtures(self):
        fixtures = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
        self.assertEqual(len(fixtures), 12)
        computed = {}
        for low32_str, entry in fixtures.items():
            positions, expected = entry
            actual = structure_score(positions)
            computed[int(low32_str)] = actual
            if expected is None:
                self.assertIsNone(actual, msg=f"low32={low32_str}")
            else:
                self.assertIsNotNone(actual, msg=f"low32={low32_str}")
                self.assertAlmostEqual(
                    actual,
                    expected,
                    delta=1e-8,
                    msg=f"low32={low32_str}: actual={actual} expected={expected}",
                )

        feasible_items = [(k, v) for k, v in computed.items() if v is not None]
        if feasible_items:
            top = select_top(computed, len(feasible_items))
            expected_order = [
                k for k, _ in sorted(feasible_items, key=lambda kv: (-kv[1], kv[0]))
            ]
            self.assertEqual(top, expected_order)
        with self.assertRaises(ValueError):
            select_top(computed, len(feasible_items) + 1)

    def test_infeasible_cases(self):
        self.assertIsNone(structure_score([]))
        # Missing mansion
        self.assertIsNone(structure_score([(5, 0, 0, 0), (5, 10, 10, 0), (6, 0, 0, 0)]))
        # Only 1 bastion
        self.assertIsNone(structure_score([(0, 0, 0, 0), (5, 0, 0, 0), (6, 0, 0, 0)]))
        # Missing fortress
        self.assertIsNone(structure_score([(0, 0, 0, 0), (5, 0, 0, 0), (5, 10, 10, 0)]))
        # All required kinds exist globally, but never share a single 62x62 window
        disjoint = [
            (0, -2000, -2000, 0),  # only in center (-976, -976)
            (5, 633, 633, 0),      # only in center (976, 976)
            (5, 633, 633, 0),
            (6, 633, 633, 0),
        ]
        self.assertIsNone(structure_score(disjoint))

    def test_minimal_feasible_zero_score(self):
        # 1 mansion, 2 bastions, 1 fortress in same window, no extra points
        pos = [(0, 0, 0, 0), (5, 0, 0, 0), (5, 0, 0, 0), (6, 0, 0, 0)]
        score = structure_score(pos)
        self.assertIsInstance(score, float)
        self.assertEqual(score, 0.0)

    def test_half_open_overworld_and_nether_boundaries(self):
        # Anchor center (-976, -976) uniquely via Overworld [-2000, 48) and Nether [-634, 390)
        base_valid = [
            (0, -2000, -2000, 0),  # only inside X=-976, Z=-976
            (5, -634, -634, 0),    # 8*-634 = -5072, only inside X=-976, Z=-976
            (5, -634, -634, 0),
            (6, 389, 389, 0),      # 8*389 = 3112 < 3120, inside X=-976, Z=-976
        ]
        # 9 ruined portals at (47, 47) are inside [-2000, 48) -> 5.0 points
        in_portals = [(7, 47, 47, 0)] * 9
        self.assertEqual(structure_score(base_valid + in_portals), 5.0)
        # At (48, 47), half-open upper bound excludes them from (-976, -976) -> 0.0 points
        out_portals = [(7, 48, 47, 0)] * 9
        self.assertEqual(structure_score(base_valid + out_portals), 0.0)

        # Outside Nether lower edge (-635) or upper edge (390) makes (-976, -976) infeasible
        self.assertIsNone(
            structure_score(
                [(0, -2000, -2000, 0), (5, -635, -634, 0), (5, -634, -634, 0), (6, 389, 389, 0)]
            )
        )
        self.assertIsNone(
            structure_score(
                [(0, -2000, -2000, 0), (5, -634, -634, 0), (5, -634, -634, 0), (6, 390, 389, 0)]
            )
        )

        # Anchor upper corner (976, 976): Overworld [-48, 2000), Nether [-3120, 5072) -> [-390, 634)
        upper_valid = [
            (0, 1999, 1999, 0),
            (5, 633, 633, 0),
            (5, 633, 633, 0),
            (6, -390, -390, 0),
        ]
        self.assertEqual(structure_score(upper_valid + [(7, -48, -48, 0)] * 9), 5.0)
        self.assertEqual(structure_score(upper_valid + [(7, -49, -48, 0)] * 9), 0.0)
        # Outside upper corner edges
        self.assertIsNone(
            structure_score(
                [(0, 2000, 1999, 0), (5, 633, 633, 0), (5, 633, 633, 0), (6, -390, -390, 0)]
            )
        )
        self.assertIsNone(
            structure_score(
                [(0, 1999, 1999, 0), (5, 634, 633, 0), (5, 633, 633, 0), (6, -390, -390, 0)]
            )
        )

    def test_ignored_kinds(self):
        base_valid = [(0, 0, 0, 0), (5, 0, 0, 0), (5, 0, 0, 0), (6, 0, 0, 0)]
        ignored = [(9, 0, 0, 0)] * 20 + [(10, 0, 0, 1)] * 20 + [(99, 0, 0, 0)] * 5 + [(-1, 0, 0, 0)]
        self.assertEqual(structure_score(base_valid + ignored), 0.0)

    def test_matches_naive_across_all_kinds_and_large_n(self):
        # Cluster 1 near (-200, 100) and Cluster 2 near (600, -500), plus large n > 200 for kind 2
        positions = [
            (0, -200, 100, 0),
            (0, 600, -500, 0),
            (1, -210, 110, 0),
            (1, -190, 90, 0),
            (1, -180, 95, 0),
            (3, -200, 100, 0),
            (3, -200, 100, 0),
            (3, -200, 100, 0),
            (3, -200, 100, 0),
            (3, -200, 100, 0),
            (3, -200, 100, 0),
            (3, -200, 100, 0),
            (3, -200, 100, 0),
            (4, -220, 120, 0),
            (4, -215, 115, 0),
            (4, -205, 105, 0),
            (4, -195, 95, 0),
            (5, -25, 12, 0),
            (5, -24, 13, 0),
            (5, -23, 11, 0),
            (6, -25, 12, 0),
            (6, -26, 12, 0),
            (7, -200, 100, 0),
        ] + [(7, -200, 100, 0)] * 10 + [(8, -200, 100, 0)] * 15 + [(2, 600, -500, 0)] * 215 + [
            (5, 75, -62, 0),
            (5, 75, -62, 0),
            (6, 75, -62, 0),
        ]
        actual = structure_score(positions)
        expected = _naive_structure_score(positions)
        self.assertIsNotNone(actual)
        self.assertAlmostEqual(actual, expected, delta=1e-8)

    def test_select_top_ties_unsigned_and_undersupply(self):
        scores = {
            0xFFFFFFFF: 50.0,
            0x80000000: 50.0,
            2: 50.0,
            1: 50.0,
            0: 40.0,
            999: None,
            1000: 75.5,
        }
        self.assertEqual(select_top(scores, 0), [])
        self.assertEqual(
            select_top(scores, 6),
            [1000, 1, 2, 0x80000000, 0xFFFFFFFF, 0],
        )
        # Signed negative low32 normalized as unsigned 32-bit for tie breaking
        self.assertEqual(select_top({-1: 10.0, 5: 10.0}, 2), [5, 0xFFFFFFFF])

        with self.assertRaises(ValueError):
            select_top(scores, 7)
        with self.assertRaises(ValueError):
            select_top(scores, -1)
        with self.assertRaises(ValueError):
            select_top({1: None, 2: None}, 1)


if __name__ == "__main__":
    unittest.main()
