"""Unit tests for in-memory portable v3 replay parity."""
import copy
from types import SimpleNamespace
import unittest

import numpy as np

from seed_search.clustering import campaign as C, portable_replay as PR, sampling as S


def _make_full_record(index, seed_uint64, *, score=725, pid=101, anchor_index=None, extra=None):
    seed_str = str(S.signed(int(seed_uint64)))
    a_idx = index if anchor_index is None else anchor_index
    rec = {
        'index': index,
        'seed': seed_str,
        'anchors': [
            {
                'id': f'{seed_str}:16:-32',
                'index': a_idx,
                'seed': seed_str,
                'qualification': 'PREDICTED',
                'baseline_score_observed': score,
                'deficit_categories': [],
                'radial_key': 12345,
                'origin_distance_squared': 1280,
                'evaluation_center': [16, -32],
                'required_structures': {'village': {'predicted_viable': [[0, 0]]}},
                'biomes': {'sampling': {'complete_defined_lattice': True, 'samples': [{'id': 1}]}},
                'nether_biomes': {'sample_count': 1, 'samples': [{'id': 8}]},
            }
        ],
        'stage_seconds': {'stronghold': 0.01},
        'total_seconds': 0.05,
        'worker_cpu_seconds': 0.04,
        'worker_peak_rss_bytes': 4096,
        'worker_pid': pid,
    }
    if extra:
        rec.update(extra)
    return rec


class FakeEvaluator:
    """Fake full-record evaluator with configurable proto policy, telemetry, and fault injection."""

    def __init__(self, *, score_fn=None, pid=202, with_proto=True, mutate=None, raise_on_eval=None):
        self.score_fn = score_fn or (lambda s: 700 + (int(S.mix64(int(s))) % 5) * 25)
        self.pid = pid
        self.mutate = mutate
        self.raise_on_eval = raise_on_eval
        self.calls = []
        self.observed_buffer_bytes = []
        if with_proto:
            self.proto = SimpleNamespace(policy=SimpleNamespace(max_buffer_bytes=256 << 20))

    def evaluate(self, seeds, start):
        policy = getattr(getattr(self, 'proto', None), 'policy', None)
        buf = policy.max_buffer_bytes if policy is not None else None
        self.observed_buffer_bytes.append(buf)
        self.calls.append((np.array(seeds, dtype=np.uint64, copy=True), start))
        if self.raise_on_eval is not None:
            raise self.raise_on_eval('simulated evaluator error')
        out = []
        verdicts = []
        for off, seed_val in enumerate(int(s) for s in seeds):
            h = S.mix64(seed_val)
            if h % 4 == 0:
                rec = _make_full_record(start + off, seed_val, score=self.score_fn(seed_val), pid=self.pid)
                out.append((off, C.ranking_record(rec), rec))
                verdicts.append([off, 1, 1])
            elif h % 4 == 1:
                verdicts.append([off, 2, 0])
        receipt = {
            'version': 'native-retention-receipt-v1',
            'inputs': len(seeds),
            'input_decisions_sha256': C.verdict_digest(seeds, verdicts),
            'retained_inputs': len(out),
            'retained_anchors': len(out),
            'discovered_anchors': sum(n for _, n, _ in verdicts),
            'verdicts': verdicts,
        }
        if self.mutate is not None:
            self.mutate(seeds, start, out, receipt)
        return out, receipt


def _build_kind_a_case():
    # Pick a negative 64-bit signed seed that qualifies under FakeEvaluator (mix64(u) % 4 == 0).
    candidate = -1234567890123456789
    while S.mix64(candidate & S.M64) % 4 != 0:
        candidate += 1
    start = 42
    unsigned = candidate & S.M64
    score = 700 + (int(S.mix64(unsigned)) % 5) * 25
    record = _make_full_record(start, unsigned, score=score, pid=999)
    return {
        'kind': 'a',
        'seed': str(candidate),
        'start': start,
        'record': record,
    }


def _build_kind_b_case(unit=None, start=16, end=48):
    if unit is None:
        h, d = C.family_schedule(0x2670, 0x13572468)
        unit = {'kind': 'family', 'low32': 0x13572468, 'offset': h, 'stride': d}
    seeds = C.unit_seeds(unit, start, end)
    ev = FakeEvaluator(pid=888, with_proto=False)
    out, receipt = ev.evaluate(seeds, start)
    return {
        'kind': 'b',
        'unit': unit,
        'start': start,
        'end': end,
        'receipt': {k: receipt[k] for k in C.RECEIPT_FIELDS},
        'verdicts': receipt['verdicts'],
        'records': {str(off): rec for off, _, rec in out},
    }


class PortableReplayTests(unittest.TestCase):
    def test_kind_a_passes_two_paths_and_single_path_and_restores_buffer(self):
        case = _build_kind_a_case()
        snapshot = copy.deepcopy(case)
        stock = FakeEvaluator(pid=101, with_proto=True)
        upper = FakeEvaluator(pid=202, with_proto=True)

        evals = PR.run_case(case, [stock, upper])
        self.assertEqual(evals, 128)
        self.assertEqual(case, snapshot)

        for ev in (stock, upper):
            self.assertEqual(ev.observed_buffer_bytes, [4 << 30])
            self.assertEqual(ev.proto.policy.max_buffer_bytes, 256 << 20)
            seeds_arg, start_arg = ev.calls[0]
            self.assertEqual(start_arg, case['start'])
            self.assertEqual(len(seeds_arg), 64)
            self.assertEqual(set(seeds_arg.tolist()), {int(case['seed']) & S.M64})

        # Single evaluator without proto attribute also succeeds and returns 64.
        single = FakeEvaluator(pid=303, with_proto=False)
        self.assertEqual(PR.run_case(case, [single]), 64)

    def test_kind_a_restores_buffer_on_evaluator_error_and_mismatch(self):
        case = _build_kind_a_case()
        failing = FakeEvaluator(raise_on_eval=RuntimeError)
        with self.assertRaisesRegex(RuntimeError, 'simulated evaluator error'):
            PR.run_case(case, [failing])
        self.assertEqual(failing.observed_buffer_bytes, [4 << 30])
        self.assertEqual(failing.proto.policy.max_buffer_bytes, 256 << 20)

        def bad_score(seeds, start, out, receipt):
            out[17][2]['anchors'][0]['baseline_score_observed'] += 50

        mismatch = FakeEvaluator(mutate=bad_score)
        with self.assertRaisesRegex(PR.ReplayError, 'offset 17'):
            PR.run_case(case, [mismatch])
        self.assertEqual(mismatch.observed_buffer_bytes, [4 << 30])
        self.assertEqual(mismatch.proto.policy.max_buffer_bytes, 256 << 20)

    def test_kind_a_verifies_top_and_anchor_index_before_normalization(self):
        # Stored top index != start.
        bad_stored_top = _build_kind_a_case()
        bad_stored_top['record']['index'] += 1
        with self.assertRaisesRegex(PR.ReplayError, 'top-level index'):
            PR.run_case(bad_stored_top, [FakeEvaluator()])

        # Stored anchor index != start.
        bad_stored_anchor = _build_kind_a_case()
        bad_stored_anchor['record']['anchors'][0]['index'] += 1
        with self.assertRaisesRegex(PR.ReplayError, 'anchor\\[0\\] index'):
            PR.run_case(bad_stored_anchor, [FakeEvaluator()])

        # Returned top index != start + offset.
        case = _build_kind_a_case()

        def bad_top_idx(seeds, start, out, receipt):
            out[5][2]['index'] = start

        with self.assertRaisesRegex(PR.ReplayError, 'top-level index'):
            PR.run_case(case, [FakeEvaluator(mutate=bad_top_idx)])

        # Returned anchor index != start + offset (even when top index is right).
        def bad_anchor_idx(seeds, start, out, receipt):
            out[5][2]['anchors'][0]['index'] = start

        with self.assertRaisesRegex(PR.ReplayError, 'anchor\\[0\\] index'):
            PR.run_case(case, [FakeEvaluator(mutate=bad_anchor_idx)])

    def test_kind_a_requires_count_offset_set_seed_and_path_agreement(self):
        case = _build_kind_a_case()

        # Wrong count (63 instead of 64).
        def drop_one(seeds, start, out, receipt):
            out.pop()

        with self.assertRaisesRegex(PR.ReplayError, '63 qualifiers'):
            PR.run_case(case, [FakeEvaluator(mutate=drop_one)])

        # Duplicate offset (count 64, wrong offset set).
        def dup_offset(seeds, start, out, receipt):
            off0, rk0, rec0 = out[0]
            rec_dup = copy.deepcopy(rec0)
            out[1] = (off0, rk0, rec_dup)

        with self.assertRaisesRegex(PR.ReplayError, 'offset set'):
            PR.run_case(case, [FakeEvaluator(mutate=dup_offset)])

        # Wrong seed in returned record.
        def bad_seed(seeds, start, out, receipt):
            out[0][2]['seed'] = '0'

        with self.assertRaisesRegex(PR.ReplayError, 'seed'):
            PR.run_case(case, [FakeEvaluator(mutate=bad_seed)])

        # Two paths disagree on receipt/verdicts (even when records match saved record).
        def change_verdict(seeds, start, out, receipt):
            receipt['discovered_anchors'] += 1

        stock = FakeEvaluator(pid=1)
        upper = FakeEvaluator(pid=2, mutate=change_verdict)
        with self.assertRaisesRegex(PR.ReplayError, 'evaluation_view'):
            PR.run_case(case, [stock, upper])

        # Nested telemetry is NOT ignored (only top-level C.TELEMETRY is ignored).
        nested_bad = _build_kind_a_case()
        nested_bad['record']['anchors'][0]['stage_seconds'] = {'extra': 1}
        with self.assertRaisesRegex(PR.ReplayError, 'differs from saved record'):
            PR.run_case(nested_bad, [FakeEvaluator()])

    def test_kind_b_passes_positive_and_negative_without_touching_buffer(self):
        case = _build_kind_b_case(start=16, end=80)
        self.assertGreater(len(case['records']), 0)
        stock = FakeEvaluator(pid=11, with_proto=True)
        upper = FakeEvaluator(pid=22, with_proto=True)

        evals = PR.run_case(case, [stock, upper])
        self.assertEqual(evals, 2 * (80 - 16))
        self.assertEqual(stock.observed_buffer_bytes, [256 << 20])
        self.assertEqual(upper.observed_buffer_bytes, [256 << 20])
        self.assertEqual(PR.run_case(case, [upper]), 80 - 16)

        # Negative receipt (no qualifying offsets, no verdicts).
        h, d = C.family_schedule(0x2670, 0xABCDEF01)
        unit = {'kind': 'family', 'low32': 0xABCDEF01, 'offset': h, 'stride': d}
        seeds = C.unit_seeds(unit, 0, 16)
        neg_ev = FakeEvaluator(score_fn=lambda s: 650, with_proto=False)
        # Force negative results with a custom evaluator.
        neg_receipt = {
            'version': 'native-retention-receipt-v1',
            'inputs': 16,
            'input_decisions_sha256': C.verdict_digest(seeds, []),
            'retained_inputs': 0,
            'retained_anchors': 0,
            'discovered_anchors': 0,
        }
        neg_case = {
            'kind': 'b',
            'unit': unit,
            'start': 0,
            'end': 16,
            'receipt': neg_receipt,
            'verdicts': [],
            'records': {},
        }

        class NegativeFake:
            def __init__(self):
                self.proto = SimpleNamespace(policy=SimpleNamespace(max_buffer_bytes=256 << 20))

            def evaluate(self, s, st):
                return [], {**neg_receipt, 'verdicts': []}

        nf = NegativeFake()
        self.assertEqual(PR.run_case(neg_case, [nf]), 16)
        self.assertEqual(nf.proto.policy.max_buffer_bytes, 256 << 20)

    def test_kind_b_mismatch_failures(self):
        base = _build_kind_b_case(start=16, end=80)
        qual_off = next(int(k) for k in base['records'])

        # 1. Receipt field mismatch.
        bad_receipt = copy.deepcopy(base)
        bad_receipt['receipt']['discovered_anchors'] += 1
        with self.assertRaisesRegex(PR.ReplayError, 'receipt field'):
            PR.run_case(bad_receipt, [FakeEvaluator()])

        # 2. Verdicts mismatch.
        bad_verdicts = copy.deepcopy(base)
        bad_verdicts['verdicts'] = [[0, 99, 0]]
        with self.assertRaisesRegex(PR.ReplayError, 'verdicts'):
            PR.run_case(bad_verdicts, [FakeEvaluator()])

        # 3. Missing / unexpected qualifying offset.
        def drop_qual(seeds, start, out, receipt):
            out.pop()

        with self.assertRaisesRegex(PR.ReplayError, 'qualifiers'):
            PR.run_case(base, [FakeEvaluator(mutate=drop_qual)])

        def shift_qual(seeds, start, out, receipt):
            non_qual = next(o for o in range(len(seeds)) if str(o) not in base['records'])
            off0, rk0, rec0 = out[0]
            out[0] = (non_qual, rk0, rec0)

        with self.assertRaisesRegex(PR.ReplayError, 'unexpected qualifying offset'):
            PR.run_case(base, [FakeEvaluator(mutate=shift_qual)])

        # 4. Seed mismatch on returned record.
        def wrong_seed(seeds, start, out, receipt):
            out[0][2]['seed'] = '123456'

        with self.assertRaisesRegex(PR.ReplayError, 'seed'):
            PR.run_case(base, [FakeEvaluator(mutate=wrong_seed)])

        # 5. Record mismatch modulo top C.TELEMETRY.
        def wrong_score(seeds, start, out, receipt):
            out[0][2]['anchors'][0]['baseline_score_observed'] += 25

        with self.assertRaisesRegex(PR.ReplayError, 'full record differs'):
            PR.run_case(base, [FakeEvaluator(mutate=wrong_score)])

        # 6. Two paths disagree when case was saved from mutated path.
        mutated_case = copy.deepcopy(base)
        mutated_case['records'][str(qual_off)]['anchors'][0]['evaluation_center'] = [99, 99]

        def same_mutation(seeds, start, out, receipt):
            for _, _, r in out:
                if r['index'] == base['start'] + qual_off:
                    r['anchors'][0]['evaluation_center'] = [99, 99]

        # Path 0 matches mutated_case, path 1 disagrees on evaluation_view.
        ev0 = FakeEvaluator(mutate=same_mutation)
        ev1 = FakeEvaluator()
        with self.assertRaises(PR.ReplayError):
            PR.run_case(mutated_case, [ev0, ev1])

    def test_invalid_inputs_fail_closed(self):
        case_a = _build_kind_a_case()
        case_b = _build_kind_b_case()

        with self.assertRaises(PR.ReplayError):
            PR.run_case('not-a-dict', [FakeEvaluator()])
        with self.assertRaises(PR.ReplayError):
            PR.run_case(case_a, [])
        with self.assertRaises(PR.ReplayError):
            PR.run_case(case_a, FakeEvaluator())
        with self.assertRaises(PR.ReplayError):
            PR.run_case({'kind': 'c'}, [FakeEvaluator()])
        with self.assertRaises(PR.ReplayError):
            PR.run_case({**case_a, 'seed': '+123'}, [FakeEvaluator()])
        with self.assertRaises(PR.ReplayError):
            PR.run_case({**case_a, 'start': -1}, [FakeEvaluator()])
        with self.assertRaises(PR.ReplayError):
            PR.run_case({**case_b, 'start': 10, 'end': 10}, [FakeEvaluator()])
        with self.assertRaises(PR.ReplayError):
            PR.run_case({**case_b, 'unit': {'kind': 'family', 'low32': 1, 'offset': 0, 'stride': 2}}, [FakeEvaluator()])
        with self.assertRaises(PR.ReplayError):
            bad_rec = copy.deepcopy(case_b)
            bad_rec['records']['00'] = next(iter(bad_rec['records'].values()))
            PR.run_case(bad_rec, [FakeEvaluator()])


if __name__ == '__main__':
    unittest.main()
