"""Unit tests for fresh family planning with exclusions and full-64 permutation filtering."""
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

from seed_search.clustering import campaign as C, fresh, phase3_schedule as Q, sampling as S


def _perm_seeds(run_key, start, end):
    """Reference splitmix64 finalizer matching native_batch.seeds_np on uint64."""
    idx = np.arange(start, end, dtype=np.uint64)
    z = (idx + np.uint64(run_key & S.M64)) & np.uint64(S.M64)
    z = (z ^ (z >> np.uint64(30))) * np.uint64(0xBF58476D1CE4E5B9)
    z = (z ^ (z >> np.uint64(27))) * np.uint64(0x94D049BB133111EB)
    return z ^ (z >> np.uint64(31))


class TestFreshPlan(unittest.TestCase):
    def test_deterministic_and_campaign_create_ready(self):
        key = 0x123456789ABCDEF0
        units_a = fresh.plan(key, 6, 16, 96, set(), [])
        units_b = fresh.plan(key, 6, 16, 96, set(), [])
        self.assertEqual(units_a, units_b)

        expected = S.low32_range('permutation', 0, 6, key).tolist()
        self.assertEqual(units_a, [{'kind': 'family', 'low32': x} for x in expected])
        for u in units_a:
            self.assertIs(type(u['low32']), int)
            self.assertEqual(set(u), {'kind', 'low32'})

        C.runs.check_root(C.runs.RUNS_ROOT).mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=C.runs.RUNS_ROOT) as tmp:
            path = C.create(
                'fresh-fixture-test',
                preset='fixture-6-3-2',
                units=[dict(u) for u in units_a],
                source={'fixture': True, 'kind': 'fresh-unit-test'},
                evaluator=C.SyntheticEvaluator(),
                key=key,
                root=Path(tmp),
            )
            with C.Campaign(path, C.SyntheticEvaluator()) as camp:
                self.assertEqual([camp.units[i]['low32'] for i in range(6)], expected)

    def test_start_offset_and_excluded_without_replacement(self):
        key = 0xDEADBEEFCAFEBABE
        stream = S.low32_range('permutation', 5, 20, key).tolist()
        excluded = {stream[0], stream[2], stream[5]}
        units = fresh.plan(key, 5, 8, 40, excluded, [], start=5)
        got = [u['low32'] for u in units]
        want = [x for x in stream if x not in excluded][:5]
        self.assertEqual(got, want)
        self.assertEqual(len(set(got)), 5)
        self.assertTrue(set(got).isdisjoint(excluded))

    def test_permutation_overlap_exact_ordinal_boundaries(self):
        key = 0x4242424242424242
        depth = 12
        cand = S.low32_range('permutation', 0, 10, key).tolist()

        # Hit at ordinal 0 of cand[0] and ordinal (depth - 1) of cand[2].
        h0, d0 = C.family_schedule(key, cand[0])
        s0 = int(S.full_seeds(cand[0], h0, d0, 0, 1)[0])
        x0 = int(Q.invert_permutation(np.array([s0], dtype=np.uint64))[0])

        h2, d2 = C.family_schedule(key, cand[2])
        s2 = int(S.full_seeds(cand[2], h2, d2, depth - 1, depth)[0])
        x2 = int(Q.invert_permutation(np.array([s2], dtype=np.uint64))[0])

        # Exposure at ordinal `depth` of cand[1] must NOT exclude cand[1].
        h1, d1 = C.family_schedule(key, cand[1])
        s1_after = int(S.full_seeds(cand[1], h1, d1, depth, depth + 1)[0])
        x1_after = int(Q.invert_permutation(np.array([s1_after], dtype=np.uint64))[0])

        # Ensure x1_after didn't accidentally coincide with x0 or x2.
        self.assertNotIn(x1_after, (x0, x2))

        run_key_0 = (x0 - 3) & S.M64
        run_key_2 = (x2 - 10) & S.M64
        perms = [
            [run_key_0, 3, 4],
            [run_key_2, 8, 15],
        ]
        # Verify forward permutation matches.
        self.assertEqual(int(_perm_seeds(run_key_0, 3, 4)[0]), s0)
        self.assertEqual(int(_perm_seeds(run_key_2, 10, 11)[0]), s2)

        units = fresh.plan(key, 4, depth, 4 * depth, set(), perms)
        got = [u['low32'] for u in units]
        self.assertNotIn(cand[0], got)
        self.assertIn(cand[1], got)
        self.assertNotIn(cand[2], got)
        self.assertEqual(got, [cand[1], cand[3], cand[4], cand[5]])

    def test_uint64_wrap_and_interval_merging(self):
        key = 7
        depth = 8
        cand = S.low32_range('permutation', 0, 8, key).tolist()

        # Construct a seed of cand[0] and force its inverted coordinate to sit inside a wrapped range.
        h0, d0 = C.family_schedule(key, cand[0])
        s0 = int(S.full_seeds(cand[0], h0, d0, 4, 5)[0])
        x0 = int(Q.invert_permutation(np.array([s0], dtype=np.uint64))[0])

        # Force wrap across 2^64 by placing `start` close to 2^64 - (x0 - ...) or run_key near 2^64.
        # Specifically: choose run_key = (x0 - 7) mod 2^64, start = 2^64 - 3?
        # Wait: if start = 2, end = 12, then (run_key + idx) covers [x0 - 5, x0 + 5) mod 2^64.
        # To test wrap explicitly, construct two wrapped intervals touching 0 and 2^64 - 1:
        # 1) [2^64 - 5, 2^64) union [0, 5) via run_key = 2^64 - 8, start = 3, end = 13.
        # 2) Another wrapped interval overlapping the first and hitting x0 via [x0, x0 + 2).
        h1, d1 = C.family_schedule(key, cand[1])
        s1 = int(S.full_seeds(cand[1], h1, d1, 2, 3)[0])
        x1 = int(Q.invert_permutation(np.array([s1], dtype=np.uint64))[0])

        perms = [
            [(1 << 64) - 8, 3, 13],                 # wraps: [2^64 - 5, 2^64) and [0, 5)
            [10, (1 << 64) - 12, (1 << 64) - 5],    # wraps: [2^64 - 2, 2^64) and [0, 5)
            [0, (1 << 64) - 3, 1 << 64],            # ends exactly at 2^64 (tests no uint64 overflow)
            [(x0 - 2) & S.M64, 0, 5],               # overlaps x0
            [(x1 - 1) & S.M64, 1, 2],               # overlaps x1
        ]
        units = fresh.plan(key, 3, depth, 3 * depth, set(), perms)
        got = [u['low32'] for u in units]
        self.assertEqual(got, [cand[2], cand[3], cand[4]])

        # Also test a seed whose inverted coordinate is literally in the wrapped zone [2^64-5, 5).
        starts, ends_incl = fresh._compile_permutations([[(1 << 64) - 5, 0, 10]])
        self.assertEqual(starts.tolist(), [0, (1 << 64) - 5])
        self.assertEqual(ends_incl.tolist(), [4, (1 << 64) - 1])
        probe_coords = np.array([0, 4, 5, (1 << 64) - 6, (1 << 64) - 5, (1 << 64) - 1], dtype=np.uint64)
        probe_seeds = _perm_seeds(0, 0, 1)  # dummy shape
        # Forward splitmix64 of probe_coords:
        z = probe_coords.copy()
        z = (z ^ (z >> np.uint64(30))) * np.uint64(0xBF58476D1CE4E5B9)
        z = (z ^ (z >> np.uint64(27))) * np.uint64(0x94D049BB133111EB)
        probe_seeds = z ^ (z >> np.uint64(31))
        self.assertEqual(fresh._hits_permutations(probe_seeds, starts, ends_incl).tolist(),
                         [True, True, False, False, True, True])

    def test_multi_family_chunking_matches_oracle(self):
        key = 0x9988776655443322
        depth = 17
        families = 25
        cand = S.low32_range('permutation', 0, 60, key).tolist()
        excluded = {cand[1], cand[10], cand[22]}
        # Exclude several families via permutation exposures at varying ordinals.
        perms = []
        for idx, ord_pos in ((0, 0), (4, 8), (9, 16), (15, 3), (24, 16), (30, 1)):
            h, d = C.family_schedule(key, cand[idx])
            seed = int(S.full_seeds(cand[idx], h, d, ord_pos, ord_pos + 1)[0])
            x = int(Q.invert_permutation(np.array([seed], dtype=np.uint64))[0])
            perms.append([(x - 5) & S.M64, 5, 6])

        with mock.patch.object(fresh, 'CHUNK_SEEDS', 100):
            # max_group = 100 // 17 = 5 families per chunk -> exercises multiple grouped chunks.
            got = [u['low32'] for u in fresh.plan(key, families, depth, families * depth, excluded, perms)]

        # Independent per-family oracle.
        exposed_x = {int(Q.invert_permutation(_perm_seeds(rk, s, e))[0]) for rk, s, e in perms}
        oracle = []
        for low in cand:
            if low in excluded:
                continue
            h, d = C.family_schedule(key, low)
            seeds = S.full_seeds(low, h, d, 0, depth)
            xs = Q.invert_permutation(seeds).tolist()
            if not any(x in exposed_x for x in xs):
                oracle.append(low)
                if len(oracle) == families:
                    break
        self.assertEqual(got, oracle)

    def test_streaming_large_depth_and_2p32_bounds(self):
        key = 0x5555555555555555
        # depth = 2**32 with no permutations returns immediately.
        units = fresh.plan(key, 2, 1 << 32, 2 * (1 << 32), set(), [])
        self.assertEqual(len(units), 2)

        # depth = 2**32 with hit in first chunk short-circuits without 2^32 allocation,
        # and fails on exhaustion when at end of unwrapped scan domain.
        tail_low = int(S.low32_range('permutation', (1 << 32) - 1, 1 << 32, key)[0])
        h, d = C.family_schedule(key, tail_low)
        seed = int(S.full_seeds(tail_low, h, d, 5, 6)[0])
        x = int(Q.invert_permutation(np.array([seed], dtype=np.uint64))[0])
        with self.assertRaises(ValueError):
            fresh.plan(key, 1, 1 << 32, 1 << 32, set(), [[x, 0, 1]], start=(1 << 32) - 1)

        # Patch CHUNK_SEEDS small so depth=200 exercises multi-chunk ordinal streaming.
        cand = S.low32_range('permutation', 0, 5, key).tolist()
        h0, d0 = C.family_schedule(key, cand[0])
        s_late = int(S.full_seeds(cand[0], h0, d0, 199, 200)[0])
        x_late = int(Q.invert_permutation(np.array([s_late], dtype=np.uint64))[0])
        h1, d1 = C.family_schedule(key, cand[1])
        s_outside = int(S.full_seeds(cand[1], h1, d1, 200, 201)[0])
        x_outside = int(Q.invert_permutation(np.array([s_outside], dtype=np.uint64))[0])
        with mock.patch.object(fresh, 'CHUNK_SEEDS', 64):
            got = fresh.plan(key, 2, 200, 400, set(), [[x_late, 0, 1], [x_outside, 0, 1]])
        self.assertEqual([u['low32'] for u in got], [cand[1], cand[2]])

    def test_unwrapped_scan_exhaustion(self):
        key = 99
        tail = S.low32_range('permutation', (1 << 32) - 3, 1 << 32, key).tolist()
        units = fresh.plan(key, 3, 4, 12, set(), [], start=(1 << 32) - 3)
        self.assertEqual([u['low32'] for u in units], tail)

        # Cannot wrap past 2^32 to index 0.
        with self.assertRaises(ValueError):
            fresh.plan(key, 4, 4, 16, set(), [], start=(1 << 32) - 3)
        with self.assertRaises(ValueError):
            fresh.plan(key, 3, 4, 12, {tail[1]}, [], start=(1 << 32) - 3)
        with self.assertRaises(ValueError):
            fresh.plan(key, 1, 4, 4, set(), [], start=1 << 32)

        # Full 64-bit permutation coverage exhausts immediately.
        with self.assertRaises(ValueError):
            fresh.plan(key, 1, 4, 4, set(), [[0, 0, 1 << 64]])
        with self.assertRaises(ValueError):
            fresh.plan(key, 1, 4, 4, set(), [[0, 0, 1 << 63], [0, 1 << 63, 1 << 64]])

    def test_invalid_inputs_and_budgets(self):
        valid = dict(key=1, families=2, depth=4, budget=8, excluded=set(), permutations=[], start=0)
        bad_cases = [
            {'key': -1},
            {'key': 1 << 64},
            {'key': True},
            {'key': 1.0},
            {'key': '1'},
            {'families': 0},
            {'families': -1},
            {'families': True},
            {'families': 2.0},
            {'depth': 0},
            {'depth': -4},
            {'depth': (1 << 32) + 1},
            {'depth': True},
            {'budget': 7},
            {'budget': 9},
            {'budget': True},
            {'budget': 8.0},
            {'start': -1},
            {'start': (1 << 32) + 1},
            {'start': True},
            {'excluded': {-1}},
            {'excluded': {1 << 32}},
            {'excluded': {True}},
            {'excluded': None},
            {'permutations': [[0, 0]]},
            {'permutations': [[-1, 0, 1]]},
            {'permutations': [[1 << 64, 0, 1]]},
            {'permutations': [[True, 0, 1]]},
            {'permutations': [[0, 5, 5]]},
            {'permutations': [[0, 6, 5]]},
            {'permutations': [[0, -1, 5]]},
            {'permutations': [[0, 0, (1 << 64) + 1]]},
            {'permutations': [[0, True, 2]]},
        ]
        for override in bad_cases:
            kw = {**valid, **override}
            with self.subTest(override=override):
                with self.assertRaises(ValueError):
                    fresh.plan(**kw)


if __name__ == '__main__':
    unittest.main()
