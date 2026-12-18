"""Unit tests for independent stock (reference-omp) shadow verification."""
import json
import sqlite3
import unittest
import zlib

import numpy as np

from seed_search.clustering import campaign as C, policy as P, sampling as S, shadow, siblings

CONFIG_DIGEST = 'cfg-digest-shadow-test'
SETTINGS = {'retention': 'survivors', 'max_misses': 0, 'cutoff_score': 0, 'refine_centers': True}
WRITE_ACTIONS = frozenset({
    sqlite3.SQLITE_INSERT, sqlite3.SQLITE_UPDATE, sqlite3.SQLITE_DELETE,
    sqlite3.SQLITE_CREATE_TABLE, sqlite3.SQLITE_CREATE_INDEX, sqlite3.SQLITE_CREATE_VIEW,
    sqlite3.SQLITE_CREATE_TRIGGER, sqlite3.SQLITE_DROP_TABLE, sqlite3.SQLITE_DROP_INDEX,
    sqlite3.SQLITE_DROP_VIEW, sqlite3.SQLITE_DROP_TRIGGER, sqlite3.SQLITE_ALTER_TABLE,
    sqlite3.SQLITE_TRANSACTION, sqlite3.SQLITE_PRAGMA,
})


class FakeStock:
    """Deterministic fake evaluator returning synthetic predictor-shaped records and verdicts."""

    def __init__(self, *, name='reference-omp', openmp=True, evaluator='reference-omp',
                 synthetic=False, prototype=None, config_digest=CONFIG_DIGEST,
                 settings=SETTINGS, ranking=C.RANKING, telemetry_seed=100,
                 qualifying_ordinals=None, nonqual_verdicts=None, mutate=None):
        self.name = name
        self.openmp = openmp
        self.calls = []
        self.telemetry_seed = telemetry_seed
        self.qualifying_ordinals = set(qualifying_ordinals or ())
        self.nonqual_verdicts = dict(nonqual_verdicts or {})
        self.mutate = mutate
        self.identity = {
            'kind': 'bedrock-26.70-full-predictor',
            'evaluator': evaluator,
            'synthetic': synthetic,
            'prototype': {'openmp': openmp} if prototype is None else prototype,
            'config_digest': config_digest,
            'ranking': ranking,
            'settings': settings,
        }

    def _record(self, index, seed_u64, pid_offset):
        signed_str = str(S.signed(seed_u64))
        h = S.mix64(seed_u64)
        return {
            'seed': signed_str,
            'index': index,
            'stage_seconds': 0.01 * (1 + pid_offset),
            'total_seconds': 0.02 * (1 + pid_offset),
            'worker_cpu_seconds': 0.015 * (1 + pid_offset),
            'worker_peak_rss_bytes': 1024 * (10 + pid_offset),
            'worker_pid': 1000 + pid_offset,
            'anchors': [{
                'qualification': 'PREDICTED',
                'baseline_score_observed': 700 + int(h % 50),
                'deficit_categories': [],
                'radial_key': int((h >> 16) & 0xffff),
                'origin_distance_squared': int((h >> 32) & 0xffff),
                'evaluation_center': [32, -64],
                'id': signed_str,
                'required_structures': {'mansion': {'predicted_viable': True}},
                'optional_structures': {},
                'required_nether_structures': {},
                'biomes': {'sampling': {'complete_defined_lattice': True, 'samples': [{'id': 1}, {'id': 4}]}},
                'nether_biomes': {'sample_count': 2, 'sampling': {'samples': [{'id': 8}, {'id': 170}]}},
            }],
        }

    def evaluate(self, seeds, start):
        arr = np.ascontiguousarray(seeds, dtype=np.uint64)
        self.calls.append((arr.tolist(), start))
        out, verdicts = [], []
        for off, seed_u64 in enumerate(int(s) for s in arr):
            ordinal = start + off
            key = (seed_u64 & S.M32, ordinal)
            if key in self.qualifying_ordinals:
                rec = self._record(ordinal, seed_u64, self.telemetry_seed + len(self.calls))
                rank = C.ranking_record(rec)
                out.append((off, rank, rec))
                verdicts.append([off, 2, 1])
            elif key in self.nonqual_verdicts:
                anc, ret = self.nonqual_verdicts[key]
                verdicts.append([off, anc, ret])
        receipt = {
            'version': 'native-retention-receipt-v1',
            'inputs': len(arr),
            'input_decisions_sha256': C.verdict_digest(arr, verdicts),
            'retained_inputs': sum(1 for _, _, k in verdicts if k > 0),
            'retained_anchors': sum(k for _, _, k in verdicts),
            'discovered_anchors': sum(n for _, n, _ in verdicts),
            'verdicts': verdicts,
        }
        if self.mutate is not None:
            out, receipt = self.mutate(arr, start, out, receipt, len(self.calls))
        return out, receipt


def _make_campaign_db(*, status='complete', evaluator_name='upper', include_trial_trace=False,
                      qualifying_ordinals=None, nonqual_verdicts=None, rounds=None, chunk=4,
                      n_units=3):
    """Build a valid in-memory campaign.sqlite without touching disk."""
    if rounds is None:
        rounds = [(3, 0, 16), (2, 16, 24)]
    units = [
        {'pos': pos, 'kind': 'family', 'low32': 0x1000 + pos, 'offset': 7 + pos,
         'stride': (2 * pos + 1), 'run_key': None, 'labels': [{'board': 'overall', 'rank': pos + 1}]}
        for pos in range(n_units)
    ]
    if qualifying_ordinals is None:
        # Spread qualifiers across units and rounds; leave several zero-qualifier chunks.
        qualifying_ordinals = {(0x1000, 1), (0x1001, 6), (0x1000, 17), (0x1001, 22)}
    if nonqual_verdicts is None:
        # Include a rejected seed with discovered/retained-but-nonqualifying anchors in a zero-qualifier chunk.
        nonqual_verdicts = {(0x1002, 5): (2, 1), (0x1000, 9): (1, 0)}

    ev = FakeStock(
        name=evaluator_name,
        evaluator=evaluator_name,
        prototype={'openmp': True, **({'upper_half_version': 1} if 'upper' in evaluator_name else {})},
        telemetry_seed=1,
        qualifying_ordinals=qualifying_ordinals,
        nonqual_verdicts=nonqual_verdicts,
    )
    identity = {
        'schema': C.SCHEMA,
        'preset': 'fixture-shadow',
        'rounds': [list(r) for r in rounds],
        'comparator': C.COMPARATOR if len(rounds) > 1 else None,
        'source': {'fixture': True},
        'key': '11',
        'units': {
            'count': len(units),
            'digest': P.digest([[u['kind'], u['low32'], u['offset'], u['stride'], u['run_key']] for u in units]),
        },
        'evaluator': ev.identity,
        'polish': {'capacity': C.POLISH_CAPACITY, 'grid_step': C.POLISH_GRID},
        'fixture': True,
        'production_eligible': False,
    }

    conn = sqlite3.connect(':memory:')
    conn.executescript(C.DDL)
    conn.executemany('INSERT INTO meta VALUES (?, ?)', [
        ('schema', C.SCHEMA),
        ('identity', P.canonical(identity)),
        ('identity_digest', P.digest(identity)),
        ('status', status),
        ('status_reason', 'test'),
        ('round', str(len(rounds))),
        ('polish', 'pending'),
    ])
    conn.executemany('INSERT INTO units VALUES (?, ?, ?, ?, ?, ?, ?)', [
        (u['pos'], u['kind'], u['low32'], u['offset'], u['stride'], u['run_key'], json.dumps(u['labels']))
        for u in units
    ])

    cohort = list(range(rounds[0][0]))
    for r_idx, (k, a, b) in enumerate(rounds, 1):
        cohort = cohort[:k]
        for pos in cohort:
            for s in range(a, b, chunk):
                e = min(s + chunk, b)
                seeds = C.unit_seeds(units[pos], s, e)
                results, receipt = ev.evaluate(seeds, s)
                rows = sorted(
                    ((rk['seed'], s + off, int(rk['anchors'][0]['baseline_score_observed']),
                      P.canonical(rk), C._pack(rec)) for off, rk, rec in results),
                    key=lambda row: row[1],
                )
                conn.executemany('INSERT INTO results VALUES (?, ?, ?, ?, ?, ?, ?)', [
                    (seed, pos, ord_, r_idx, sc, rk, blob) for seed, ord_, sc, rk, blob in rows
                ])
                native = {fld: receipt[fld] for fld in C.RECEIPT_FIELDS}
                if include_trial_trace:
                    native['trial_chambers'] = {
                        name: (len(seeds) if name == 'skipped' else 0) for name in siblings.TRACE_NAMES
                    }
                row = (
                    r_idx, pos, s, e, receipt['inputs'], receipt['retained_inputs'], len(rows),
                    receipt['input_decisions_sha256'], C.results_digest(rows), P.canonical(native),
                    zlib.compress(P.canonical(receipt['verdicts']).encode()),
                )
                conn.execute(
                    'INSERT INTO receipts (round, pos, start, end, inputs, retained, qualifying, digest, '
                    'results_digest, receipt, verdicts, row_digest) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    (*row, C.row_digest(row)),
                )
            conn.execute('INSERT INTO coverage VALUES (?, ?, ?)', (r_idx, pos, b))
        decision = None if (status != 'complete' and r_idx == len(rounds)) else P.canonical({
            'comparator': C.COMPARATOR, 'round': r_idx, 'ranked': [],
            'promoted': cohort[:rounds[r_idx][0]] if r_idx < len(rounds) else None,
        })
        conn.execute('INSERT INTO rounds VALUES (?, ?, ?, ?, ?)', (r_idx, a, b, json.dumps(cohort), decision))
    conn.commit()
    return conn, units, qualifying_ordinals, nonqual_verdicts


def _readonly_guard(conn):
    def auth(action, *_args):
        return sqlite3.SQLITE_DENY if action in WRITE_ACTIONS else sqlite3.SQLITE_OK
    conn.set_authorizer(auth)


class TestVerifyStock(unittest.TestCase):

    def test_valid_replay_selects_evenly_spaced_receipts_and_ignores_telemetry(self):
        conn, units, qual, nonqual = _make_campaign_db(include_trial_trace=True)
        _readonly_guard(conn)
        changes_before = conn.total_changes
        zero_seqs = [
            (seq, pos, a, b)
            for seq, pos, a, b in conn.execute(
                'SELECT seq, pos, start, end FROM receipts WHERE qualifying = 0 ORDER BY seq'
            ).fetchall()
        ]
        n_qual = conn.execute('SELECT COUNT(*) FROM results').fetchone()[0]
        self.assertGreaterEqual(len(zero_seqs), 5)
        self.assertEqual(n_qual, 4)

        stock = FakeStock(telemetry_seed=999, qualifying_ordinals=qual, nonqual_verdicts=nonqual)
        requested = 3
        expected_picked = [zero_seqs[(i * len(zero_seqs)) // requested] for i in range(requested)]
        expected_evals = sum(b - a for _, _, a, b in expected_picked) + n_qual

        out = shadow.verify_stock(conn, stock, receipts=requested, budget=expected_evals)
        self.assertEqual(out, {'evaluations': expected_evals, 'qualifiers': n_qual, 'receipts': requested})
        self.assertEqual(conn.total_changes, changes_before)

        # First `requested` calls are the evenly spaced zero-qualifier receipts.
        self.assertEqual(len(stock.calls), requested + n_qual)
        for call, (_seq, pos, a, b) in zip(stock.calls[:requested], expected_picked):
            self.assertEqual(call[1], a)
            self.assertEqual(call[0], C.unit_seeds(units[pos], a, b).tolist())

        # Remaining calls are singletons at each saved result's ordinal.
        saved_results = conn.execute(
            'SELECT seed, pos, ordinal FROM results ORDER BY round, pos, ordinal'
        ).fetchall()
        for call, (seed_str, pos, ordinal) in zip(stock.calls[requested:], saved_results):
            self.assertEqual(call[1], ordinal)
            expected_u64 = C.unit_seeds(units[pos], ordinal, ordinal + 1)
            self.assertEqual(call[0], [int(expected_u64[0])])
            self.assertEqual(seed_str, str(S.signed(int(expected_u64[0]))))

    def test_zero_qualifiers_campaign(self):
        conn, _units, qual, nonqual = _make_campaign_db(qualifying_ordinals=set())
        _readonly_guard(conn)
        stock = FakeStock(qualifying_ordinals=qual, nonqual_verdicts=nonqual)
        out = shadow.verify_stock(conn, stock, receipts=2, budget=8)
        self.assertEqual(out, {'evaluations': 8, 'qualifiers': 0, 'receipts': 2})
        self.assertEqual(len(stock.calls), 2)

    def test_budget_and_args_checked_before_any_calls(self):
        conn, _units, qual, nonqual = _make_campaign_db()
        stock = FakeStock(qualifying_ordinals=qual, nonqual_verdicts=nonqual)

        # 3 receipts * 4 seeds + 4 qualifiers = 16 evaluations required.
        with self.assertRaises(C.CampaignError):
            shadow.verify_stock(conn, stock, receipts=3, budget=15)
        with self.assertRaises(C.CampaignError):
            shadow.verify_stock(conn, stock, receipts=3, budget=0)
        for bad_receipts in (0, -1, True, 1.5, '1'):
            with self.assertRaises(C.CampaignError):
                shadow.verify_stock(conn, stock, receipts=bad_receipts, budget=100)
        for bad_budget in (-1, None, True, False, 10.0):
            with self.assertRaises(C.CampaignError):
                shadow.verify_stock(conn, stock, receipts=1, budget=bad_budget)
        self.assertEqual(stock.calls, [])

    def test_incomplete_or_corrupt_status_rejected_before_any_calls(self):
        for bad_status in ('incomplete', 'paused', 'failed'):
            conn, _units, qual, nonqual = _make_campaign_db(status=bad_status)
            stock = FakeStock(qualifying_ordinals=qual, nonqual_verdicts=nonqual)
            with self.assertRaises(C.CampaignError):
                shadow.verify_stock(conn, stock, receipts=1, budget=100)
            self.assertEqual(stock.calls, [])

        conn, _units, qual, nonqual = _make_campaign_db()
        conn.execute("UPDATE rounds SET decision = NULL WHERE round = 2")
        stock = FakeStock(qualifying_ordinals=qual, nonqual_verdicts=nonqual)
        with self.assertRaises(C.CampaignError):
            shadow.verify_stock(conn, stock, receipts=1, budget=100)
        self.assertEqual(stock.calls, [])

        conn2, _units, qual2, nonqual2 = _make_campaign_db()
        conn2.execute("UPDATE meta SET value = 'wrong-digest' WHERE key = 'identity_digest'")
        stock2 = FakeStock(qualifying_ordinals=qual2, nonqual_verdicts=nonqual2)
        with self.assertRaises(C.CampaignError):
            shadow.verify_stock(conn2, stock2, receipts=1, budget=100)
        self.assertEqual(stock2.calls, [])

    def test_insufficient_zero_qualifier_receipts_fails_before_calls(self):
        conn, _units, qual, nonqual = _make_campaign_db()
        n_zero = conn.execute('SELECT COUNT(*) FROM receipts WHERE qualifying = 0').fetchone()[0]
        stock = FakeStock(qualifying_ordinals=qual, nonqual_verdicts=nonqual)
        with self.assertRaises(C.CampaignError):
            shadow.verify_stock(conn, stock, receipts=n_zero + 1, budget=1000)
        self.assertEqual(stock.calls, [])

    def test_wrong_evaluator_rejected_before_any_calls(self):
        conn, _units, qual, nonqual = _make_campaign_db()
        bad_stocks = [
            None,
            C.SyntheticEvaluator(),
            FakeStock(name='upper', evaluator='upper', prototype={'openmp': True, 'upper_half_version': 1}),
            FakeStock(name='reference', openmp=False, evaluator='reference', prototype={'openmp': False}),
            FakeStock(openmp=False),
            FakeStock(synthetic=True),
            FakeStock(prototype={'openmp': True, 'upper_half_version': 1}),
            FakeStock(prototype={'openmp': False}),
            FakeStock(config_digest='different-config'),
            FakeStock(settings={**SETTINGS, 'cutoff_score': 10}),
            FakeStock(ranking='other-ranking'),
        ]
        for bad in bad_stocks:
            with self.assertRaises(C.CampaignError):
                shadow.verify_stock(conn, bad, receipts=1, budget=100)
            if hasattr(bad, 'calls'):
                self.assertEqual(bad.calls, [])

    def test_stop_signal_initial_and_mid_run(self):
        conn, _units, qual, nonqual = _make_campaign_db()
        stock = FakeStock(qualifying_ordinals=qual, nonqual_verdicts=nonqual)
        with self.assertRaises(C.CampaignError):
            shadow.verify_stock(conn, stock, receipts=2, budget=100, stop=lambda: True)
        self.assertEqual(stock.calls, [])

        # Stop after 2 receipt calls (before 3rd receipt call).
        stock2 = FakeStock(qualifying_ordinals=qual, nonqual_verdicts=nonqual)
        with self.assertRaises(C.CampaignError):
            shadow.verify_stock(conn, stock2, receipts=3, budget=100, stop=lambda: len(stock2.calls) >= 2)
        self.assertEqual(len(stock2.calls), 2)

        # Stop during qualifier replay (after 3 receipts + 1 qualifier).
        stock3 = FakeStock(qualifying_ordinals=qual, nonqual_verdicts=nonqual)
        with self.assertRaises(C.CampaignError):
            shadow.verify_stock(conn, stock3, receipts=3, budget=100, stop=lambda: len(stock3.calls) >= 4)
        self.assertEqual(len(stock3.calls), 4)

    def test_receipt_and_verdict_mismatches_fail_closed(self):
        conn, _units, qual, nonqual = _make_campaign_db()

        def surprise_qualifier(arr, start, out, receipt, call_no):
            if call_no == 1:
                rec = FakeStock()._record(start, int(arr[0]), 1)
                out = [(0, C.ranking_record(rec), rec)]
                receipt = dict(receipt, retained_inputs=1, retained_anchors=1, discovered_anchors=1,
                               verdicts=[[0, 1, 1]],
                               input_decisions_sha256=C.verdict_digest(arr, [[0, 1, 1]]))
            return out, receipt

        def changed_receipt_field(arr, start, out, receipt, call_no):
            if call_no == 1:
                verdicts = [[0, 1, 0]]
                receipt = dict(receipt, discovered_anchors=receipt['discovered_anchors'] + 1,
                               verdicts=receipt['verdicts'] + verdicts)
                receipt['input_decisions_sha256'] = C.verdict_digest(arr, receipt['verdicts'])
            return out, receipt

        def changed_sparse_verdict_offset(arr, start, out, receipt, call_no):
            # Target a call that has a non-empty verdict and shift its offset while preserving counts.
            if receipt['verdicts']:
                off, anc, ret = receipt['verdicts'][0]
                new_off = (off + 1) % len(arr)
                verdicts = [[new_off, anc, ret]] + receipt['verdicts'][1:]
                verdicts.sort()
                receipt = dict(receipt, verdicts=verdicts,
                               input_decisions_sha256=C.verdict_digest(arr, verdicts))
            return out, receipt

        n_zero = conn.execute('SELECT COUNT(*) FROM receipts WHERE qualifying = 0').fetchone()[0]
        for mutator in (surprise_qualifier, changed_receipt_field, changed_sparse_verdict_offset):
            stock = FakeStock(qualifying_ordinals=qual, nonqual_verdicts=nonqual, mutate=mutator)
            with self.assertRaises(C.CampaignError):
                shadow.verify_stock(conn, stock, receipts=n_zero, budget=100)

    def test_qualifier_singleton_mismatches_fail_closed(self):
        conn, _units, qual, nonqual = _make_campaign_db()

        def mutate_on_singleton(fn):
            def mutator(arr, start, out, receipt, call_no):
                if len(arr) == 1 and out:
                    return fn(arr, start, out, receipt)
                return out, receipt
            return mutator

        mutations = [
            # Stock fails to qualify the saved qualifier.
            lambda arr, start, out, receipt: ([], dict(
                receipt, retained_inputs=0, retained_anchors=0, discovered_anchors=0, verdicts=[],
                input_decisions_sha256=C.verdict_digest(arr, []),
            )),
            # Wrong offset (!= 0).
            lambda arr, start, out, receipt: ([(1, out[0][1], out[0][2])], receipt),
            # Wrong seed in record.
            lambda arr, start, out, receipt: ([
                (out[0][0], out[0][1], {**out[0][2], 'seed': '999'})
            ], receipt),
            # Wrong index in record.
            lambda arr, start, out, receipt: ([
                (out[0][0], out[0][1], {**out[0][2], 'index': start + 1})
            ], receipt),
            # Wrong seed in ranking.
            lambda arr, start, out, receipt: ([
                (out[0][0], {**out[0][1], 'seed': '999'}, out[0][2])
            ], receipt),
            # Wrong index in ranking.
            lambda arr, start, out, receipt: ([
                (out[0][0], {**out[0][1], 'index': start + 1}, out[0][2])
            ], receipt),
            # Non-telemetry record field mismatch (score).
            lambda arr, start, out, receipt: ([
                (out[0][0], out[0][1], {
                    **out[0][2],
                    'anchors': [{**out[0][2]['anchors'][0], 'baseline_score_observed': 9999}],
                })
            ], receipt),
            # Extra non-telemetry field in record.
            lambda arr, start, out, receipt: ([
                (out[0][0], out[0][1], {**out[0][2], 'unexpected': 1})
            ], receipt),
        ]

        for fn in mutations:
            stock = FakeStock(qualifying_ordinals=qual, nonqual_verdicts=nonqual, mutate=mutate_on_singleton(fn))
            with self.assertRaises(C.CampaignError):
                shadow.verify_stock(conn, stock, receipts=1, budget=100)

    def test_corrupt_saved_result_seed_or_index_fails_closed(self):
        conn, _units, qual, nonqual = _make_campaign_db()
        seed_str, blob = conn.execute('SELECT seed, record FROM results LIMIT 1').fetchone()
        rec = C._unpack(blob)
        rec['index'] += 1
        conn.execute('UPDATE results SET record = ? WHERE seed = ?', (C._pack(rec), seed_str))
        stock = FakeStock(qualifying_ordinals=qual, nonqual_verdicts=nonqual)
        with self.assertRaises(C.CampaignError):
            shadow.verify_stock(conn, stock, receipts=1, budget=100)


if __name__ == '__main__':
    unittest.main()
