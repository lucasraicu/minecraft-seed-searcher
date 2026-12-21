"""Auditor tests independent of the production selector or a compiled extension."""
import importlib.util
from pathlib import Path
import unittest

import numpy as np

spec = importlib.util.spec_from_file_location('rank_recall',
    Path(__file__).resolve().parents[2] / 'scripts/rank_recall.py')
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class TestRecall(unittest.TestCase):
    def test_unsigned_ties_and_unavailable(self):
        rng = np.random.default_rng(267003)
        ids = rng.permutation(30000).astype('u4')
        ids[0] = 2**32 - 1
        for keys in (np.full(len(ids), -2**31, dtype='i4'),
                     rng.integers(-7, 8, len(ids), dtype='i4')):
            for n in (1, 256, 1500, len(ids)):
                np.testing.assert_array_equal(audit.top(ids, keys, n),
                    np.lexsort((ids, -keys.astype('i8')))[:n])
            ix = audit.top(ids, keys, 1500)
            detailed = dict.fromkeys(('base', 'A', 'B', 'C'), keys)
            result = audit.compare(ids, keys, detailed, 5, ids[ix], keys[ix])
            self.assertEqual(result['baseline_recall'], 256)
            self.assertEqual(result['changes']['B']['ten'], 10)
            self.assertFalse(result['changes']['A']['informative'])
            with self.assertRaises(ValueError):
                audit.compare(ids, keys, detailed, 5, ids[ix[::-1]], keys[ix])

    def test_gates(self):
        rows = [dict(block=1, inputs=audit.BLOCK, wall_seconds=audit.BLOCK / 100000,
                     baseline_recall=244, fraction=i) for i in (5, 10)]
        self.assertEqual(audit.choose(rows), 5)
        rows[0]['baseline_recall'] = 243
        self.assertEqual(audit.choose(rows), 10)
        rows[1]['wall_seconds'] += .001
        self.assertIsNone(audit.choose(rows))
        rows[1]['block'] = 2
        with self.assertRaises(ValueError):
            audit.choose(rows)
