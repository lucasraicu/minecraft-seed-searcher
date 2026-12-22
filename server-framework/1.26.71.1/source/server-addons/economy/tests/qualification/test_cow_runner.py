"""Unit tests for COW split qualification host runner and aggregate collector.
Tests:
- Valid 3-population split aggregation (165 total samples, pooled percentiles, passed=True)
- Prior PASS artifact overwrite on failure (no stale PASS artifact remaining)
- Fail-closed validation for:
  - Missing population results
  - Malformed JSON / duplicate keys / NaN or Infinity constants
  - Missing or mismatched seriesId (CLI/env/options required, no static default)
  - Missing or mismatched bundle SHA (file checksum vs receipt SHA)
  - Missing or mismatched baseLevelDatSha256
  - Incomplete raw sample arrays (e.g. 54 samples)
  - Non-finite or negative sample values
  - SLA threshold breaches (p95 > 25ms, max > 50ms, notify > 10ms)
  - Inconsistent reported vs recomputed percentiles
  - Falsely certified targets_met
  - Gate check failures (all 16 required checks)
  - Envelope facts fixed count breaches
  - Workflow count or name mismatches
- Execution against actual workspace native result files (preserves FAIL, captures diagnostics)
"""

import contextlib
import importlib.util
import io
import json
import math
import os
from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[4]
BASE = ROOT / 'reviews/all-systems-execution-2026-10-25'
RUNNER_PATH = BASE / 'run_native_probe.py'

spec = importlib.util.spec_from_file_location('run_native_probe', RUNNER_PATH)
runner_mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner_mod)

run_cow_aggregate = runner_mod.run_cow_aggregate
calc_percentiles = runner_mod.calc_percentiles

REQUIRED_CHECKS = [
    'unicode_byte_checks', 'descriptor_checksums_verified', 'dynamic_property_readback_verified',
    'meta_under_30k_ceiling', 'hierarchical_tree_verified', 'large_record_segmentation_verified',
    'cow_path_copying_verified', 'dual_root_gc_verified', 'receipt_ring_resolution_verified',
    'monetary_conservation_verified', 'intent_and_final_commits_verified', 'staged_setup_no_watchdog',
    'incremental_async_boot_verified', 'all_10_workflows_executed', 'all_workflows_executed',
    'ticket_negative_acceptance_verified'
]

WORKFLOW_NAMES = [
    "deposit", "withdraw", "transfer", "buy_receipt_restock",
    "job_delivery", "job_pickup", "lottery_ticket_burn",
    "draw_prize_claim", "offline_credit", "return_162_manifest",
    "split_overflow_churn"
]

TEST_SERIES_ID = "split-test-20261025-a"
TEST_BUNDLE_SHA = "a" * 64
TEST_LEVEL_SHA = "b" * 64


def create_mock_native_result(pop, overrides=None):
    tx_samples = [2.0 + (i % 10) * 0.5 for i in range(55)]
    notify_samples = [0.5 + (i % 5) * 0.2 for i in range(55)]
    tx_stats = calc_percentiles(tx_samples)
    notify_stats = calc_percentiles(notify_samples)

    receipt = {
        'protocol': 'stage0_cow_persistence_qualification',
        'probe_version': '2.1.0',
        'architecture': 'copy_on_write_hierarchical_engine',
        'series_id': TEST_SERIES_ID,
        'bundle_sha256': TEST_BUNDLE_SHA,
        'hash': '811c9dc59e3779b9',
        'passed': True,
        'errors': [],
        'config': {
            'populations': [pop],
            'workflows': list(WORKFLOW_NAMES),
            'samples_per_workflow': 5,
            'total_samples_per_pop': 55,
            'total_samples': 55,
            'warmup_runs': 2,
            'config_version': '1.0.0',
            'series_id': TEST_SERIES_ID,
        },
        'envelope_facts': {
            'stalls_count': 20,
            'buffer_slots_count': 3240,
            'job_slots_count': 1080,
            'lifecycles_count': 1000,
            'ops_count': 1000,
            'recoveries_count': 1000,
            'tickets_count': 1280,
            'claims_count': 128,
            'history_rounds_count': 50,
            'receipts_per_account': 20,
            'zero_job_slot_overflow': True,
            'balanced_funds_zero_arbitrary_pad': True,
        },
        'checks': {c: True for c in REQUIRED_CHECKS},
        'sample_stats': {
            str(pop): {
                'population': pop,
                'sample_count': 55,
                'full_transaction_ms': tx_samples,
                'full_transaction': tx_stats,
                'notification_ms': notify_samples,
                'notification': notify_stats,
                'tick_deltas': [1] * 55,
                'targets_met': True,
            }
        },
        'phase_breakdowns': {
            str(pop): {
                'draft_p50': 0.5,
                'intent_tree_p50': 1.0,
                'final_tree_p50': 1.0,
                'notification_p50': 0.9,
            }
        }
    }
    result = {
        'status': 'PASS',
        'seriesId': TEST_SERIES_ID,
        'qualificationScriptSha256': TEST_BUNDLE_SHA,
        'baseLevelDatSha256': TEST_LEVEL_SHA,
        'bundleSha256': TEST_BUNDLE_SHA,
        'selectedPopulation': pop,
        'receipt': receipt,
        'errors': []
    }
    if overrides:
        _deep_update(result, overrides)
    return result


def _deep_update(mapping, updating_mapping):
    for k, v in updating_mapping.items():
        if isinstance(v, dict) and k in mapping and isinstance(mapping[k], dict):
            _deep_update(mapping[k], v)
        else:
            mapping[k] = v


def write_standard_split_files(temp_dir, overrides_16=None, overrides_64=None, overrides_256=None):
    r16 = create_mock_native_result(16, overrides_16)
    r64 = create_mock_native_result(64, overrides_64)
    r256 = create_mock_native_result(256, overrides_256)

    (temp_dir / 'cow16_native_result.json').write_text(json.dumps(r16, indent=2))
    (temp_dir / 'cow64_native_result.json').write_text(json.dumps(r64, indent=2))
    (temp_dir / 'cow256_native_result.json').write_text(json.dumps(r256, indent=2))


class TestCowRunnerAggregate(unittest.TestCase):

    def test_valid_aggregate_passes(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            write_standard_split_files(td)

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 0)
            agg_file = td / 'cow_aggregate_result.json'
            self.assertTrue(agg_file.is_file())

            data = json.loads(agg_file.read_text())
            self.assertEqual(data['status'], 'PASS')
            self.assertEqual(data['errors'], [])
            self.assertEqual(data['seriesId'], TEST_SERIES_ID)

            receipt = data['receipt']
            self.assertTrue(receipt['passed'])
            self.assertEqual(receipt['total_samples'], 165)
            self.assertEqual(receipt['populations'], [16, 64, 256])

            for c in REQUIRED_CHECKS:
                self.assertTrue(receipt['checks'][c])

            pooled = receipt['sample_stats']['pooled']
            self.assertEqual(pooled['sample_count'], 165)
            self.assertTrue(pooled['targets_met'])
            self.assertLessEqual(pooled['full_transaction']['p95'], 25.0)
            self.assertLessEqual(pooled['full_transaction']['max'], 50.0)
            self.assertLessEqual(pooled['notification']['p95'], 10.0)

    def test_prior_pass_overwritten_on_failure(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            # Pre-seed a PASS aggregate result artifact
            agg_file = td / 'cow_aggregate_result.json'
            agg_file.write_text(json.dumps({
                'status': 'PASS',
                'passed': True,
                'seriesId': 'prior-old-series',
                'errors': []
            }))

            # Write only pop 16 and 64, omitting 256
            r16 = create_mock_native_result(16)
            r64 = create_mock_native_result(64)
            (td / 'cow16_native_result.json').write_text(json.dumps(r16))
            (td / 'cow64_native_result.json').write_text(json.dumps(r64))

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            self.assertTrue(agg_file.is_file())

            # Verify the prior PASS was overwritten and status is now FAIL
            data = json.loads(agg_file.read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertFalse(data['receipt']['passed'])
            self.assertTrue(any('missing_native_result_pop_256' in e for e in data['errors']))

    def test_missing_population_file_fails_closed(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            r16 = create_mock_native_result(16)
            r256 = create_mock_native_result(256)
            (td / 'cow16_native_result.json').write_text(json.dumps(r16))
            (td / 'cow256_native_result.json').write_text(json.dumps(r256))

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            data = json.loads((td / 'cow_aggregate_result.json').read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertTrue(any('missing_native_result_pop_64' in e for e in data['errors']))

    def test_malformed_json_fails_closed(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            write_standard_split_files(td)
            (td / 'cow64_native_result.json').write_text("{ unclosed json ...")

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            data = json.loads((td / 'cow_aggregate_result.json').read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertTrue(any('malformed_json_cow64_native_result.json' in e for e in data['errors']))

    def test_json_constants_nan_and_infinity_rejected(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            r16 = create_mock_native_result(16)
            r64 = create_mock_native_result(64)
            r256 = create_mock_native_result(256)

            (td / 'cow16_native_result.json').write_text(json.dumps(r16))
            # Inject raw NaN into JSON string
            raw_64 = json.dumps(r64).replace('2.0', 'NaN', 1)
            (td / 'cow64_native_result.json').write_text(raw_64)
            # Inject raw Infinity into JSON string
            raw_256 = json.dumps(r256).replace('2.0', 'Infinity', 1)
            (td / 'cow256_native_result.json').write_text(raw_256)

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            data = json.loads((td / 'cow_aggregate_result.json').read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertTrue(any('malformed_json_cow64_native_result.json' in e for e in data['errors']))
            self.assertTrue(any('malformed_json_cow256_native_result.json' in e for e in data['errors']))

    def test_duplicate_keys_in_json_rejected(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            write_standard_split_files(td)
            # Inject duplicate key in cow16
            raw_16 = json.dumps(create_mock_native_result(16))
            dup_raw_16 = raw_16.replace('"status": "PASS"', '"status": "PASS", "status": "FAIL"', 1)
            (td / 'cow16_native_result.json').write_text(dup_raw_16)

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            data = json.loads((td / 'cow_aggregate_result.json').read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertTrue(any('duplicate key' in e for e in data['errors']))

    def test_missing_expected_series_id_fails_closed(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            write_standard_split_files(td)

            orig_env = os.environ.get('COW_SERIES_ID')
            if 'COW_SERIES_ID' in os.environ:
                del os.environ['COW_SERIES_ID']
            try:
                out_buf = io.StringIO()
                with contextlib.redirect_stdout(out_buf):
                    exit_code = run_cow_aggregate(
                        td,
                        expected_series_id=None,
                        expected_bundle_sha=TEST_BUNDLE_SHA,
                        expected_base_level_sha=TEST_LEVEL_SHA
                    )
                self.assertEqual(exit_code, 1)
                data = json.loads((td / 'cow_aggregate_result.json').read_text())
                self.assertTrue(any('missing_expected_series_id' in e for e in data['errors']))
            finally:
                if orig_env is not None:
                    os.environ['COW_SERIES_ID'] = orig_env

    def test_mismatched_series_id_across_results_fails_closed(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            # Pop 64 has a different seriesId
            write_standard_split_files(
                td,
                overrides_64={'seriesId': 'series-divergent-64', 'receipt': {'series_id': 'series-divergent-64', 'config': {'series_id': 'series-divergent-64'}}}
            )

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            data = json.loads((td / 'cow_aggregate_result.json').read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertTrue(any('mixed_series_ids' in e or 'series_id_mismatch' in e for e in data['errors']))

    def test_stale_bundle_sha_fails_closed(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            # Bundle file on disk has hash 'c'*64
            bundle_file = td / 'cow_probe_bundle.js'
            bundle_file.write_text("// new build bundle\n")
            actual_new_sha = runner_mod.hashlib.sha256(bundle_file.read_bytes()).hexdigest()

            # Receipts were built with older hash TEST_BUNDLE_SHA
            write_standard_split_files(td)

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                # When expected_bundle_sha is not passed, it reads bundle_file checksum on disk
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    bundle_path=bundle_file,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            data = json.loads((td / 'cow_aggregate_result.json').read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertTrue(any('bundle_sha_mismatch' in e for e in data['errors']))

    def test_level_sha_mismatch_fails_closed(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            write_standard_split_files(
                td,
                overrides_256={'baseLevelDatSha256': 'wrong_level_hash' * 4}
            )

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            data = json.loads((td / 'cow_aggregate_result.json').read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertTrue(any('base_level_sha_mismatch' in e for e in data['errors']))

    def test_incomplete_raw_sample_count_fails_closed(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            # Drop 1 sample from pop 16 (54 samples instead of 55)
            r16 = create_mock_native_result(16)
            r16['receipt']['sample_stats']['16']['full_transaction_ms'].pop()
            r16['receipt']['sample_stats']['16']['sample_count'] = 54

            r64 = create_mock_native_result(64)
            r256 = create_mock_native_result(256)

            (td / 'cow16_native_result.json').write_text(json.dumps(r16))
            (td / 'cow64_native_result.json').write_text(json.dumps(r64))
            (td / 'cow256_native_result.json').write_text(json.dumps(r256))

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            data = json.loads((td / 'cow_aggregate_result.json').read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertTrue(any('missing_or_incomplete_tx_samples_pop_16' in e or 'incomplete_pooled_samples' in e for e in data['errors']))

    def test_nonfinite_or_negative_sample_values_fail_closed(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            # Inject negative number into pop 16
            r16 = create_mock_native_result(16)
            r16['receipt']['sample_stats']['16']['full_transaction_ms'][10] = -3.5

            r64 = create_mock_native_result(64)
            r256 = create_mock_native_result(256)

            (td / 'cow16_native_result.json').write_text(json.dumps(r16))
            (td / 'cow64_native_result.json').write_text(json.dumps(r64))
            (td / 'cow256_native_result.json').write_text(json.dumps(r256))

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            data = json.loads((td / 'cow_aggregate_result.json').read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertTrue(any('invalid_nonfinite_or_negative_tx_sample_pop_16' in e for e in data['errors']))

    def test_sla_breach_tx_p95_fails_closed(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            r16 = create_mock_native_result(16)
            r64 = create_mock_native_result(64)
            r256 = create_mock_native_result(256)

            # Pop 256 transaction p95 exceeds 25.0ms
            r256['receipt']['sample_stats']['256']['full_transaction_ms'] = [27.0] * 55
            r256['receipt']['sample_stats']['256']['full_transaction'] = calc_percentiles([27.0] * 55)
            r256['receipt']['sample_stats']['256']['targets_met'] = False
            r256['receipt']['passed'] = False
            r256['status'] = 'FAIL'

            (td / 'cow16_native_result.json').write_text(json.dumps(r16))
            (td / 'cow64_native_result.json').write_text(json.dumps(r64))
            (td / 'cow256_native_result.json').write_text(json.dumps(r256))

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            data = json.loads((td / 'cow_aggregate_result.json').read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertTrue(any('tx_p95_exceeded_pop_256' in e for e in data['errors']))

    def test_sla_breach_tx_max_fails_closed(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            r16 = create_mock_native_result(16)
            # Max exceeds 50.0ms
            r16['receipt']['sample_stats']['16']['full_transaction_ms'][-1] = 55.0
            r16['receipt']['sample_stats']['16']['full_transaction'] = calc_percentiles(r16['receipt']['sample_stats']['16']['full_transaction_ms'])

            r64 = create_mock_native_result(64)
            r256 = create_mock_native_result(256)

            (td / 'cow16_native_result.json').write_text(json.dumps(r16))
            (td / 'cow64_native_result.json').write_text(json.dumps(r64))
            (td / 'cow256_native_result.json').write_text(json.dumps(r256))

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            data = json.loads((td / 'cow_aggregate_result.json').read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertTrue(any('tx_max_exceeded_pop_16' in e for e in data['errors']))

    def test_sla_breach_notify_p95_fails_closed(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            r16 = create_mock_native_result(16)
            r64 = create_mock_native_result(64)
            # Notify p95 exceeds 10.0ms
            r64['receipt']['sample_stats']['64']['notification_ms'] = [12.0] * 55
            r64['receipt']['sample_stats']['64']['notification'] = calc_percentiles([12.0] * 55)

            r256 = create_mock_native_result(256)

            (td / 'cow16_native_result.json').write_text(json.dumps(r16))
            (td / 'cow64_native_result.json').write_text(json.dumps(r64))
            (td / 'cow256_native_result.json').write_text(json.dumps(r256))

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            data = json.loads((td / 'cow_aggregate_result.json').read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertTrue(any('notify_p95_exceeded_pop_64' in e for e in data['errors']))

    def test_inconsistent_reported_vs_recomputed_stats_fails_closed(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            r16 = create_mock_native_result(16)
            # Tamper with reported p95 while leaving raw samples intact
            r16['receipt']['sample_stats']['16']['full_transaction']['p95'] = 15.0

            r64 = create_mock_native_result(64)
            r256 = create_mock_native_result(256)

            (td / 'cow16_native_result.json').write_text(json.dumps(r16))
            (td / 'cow64_native_result.json').write_text(json.dumps(r64))
            (td / 'cow256_native_result.json').write_text(json.dumps(r256))

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            data = json.loads((td / 'cow_aggregate_result.json').read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertTrue(any('tx_p95_inconsistent_pop_16' in e for e in data['errors']))

    def test_falsely_certified_targets_met_fails_closed(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            r16 = create_mock_native_result(16)
            # Force high latency but leave targets_met: True
            r16['receipt']['sample_stats']['16']['full_transaction_ms'] = [35.0] * 55
            r16['receipt']['sample_stats']['16']['full_transaction'] = calc_percentiles([35.0] * 55)
            r16['receipt']['sample_stats']['16']['targets_met'] = True

            r64 = create_mock_native_result(64)
            r256 = create_mock_native_result(256)

            (td / 'cow16_native_result.json').write_text(json.dumps(r16))
            (td / 'cow64_native_result.json').write_text(json.dumps(r64))
            (td / 'cow256_native_result.json').write_text(json.dumps(r256))

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            data = json.loads((td / 'cow_aggregate_result.json').read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertTrue(any('targets_met_falsely_reported_true_pop_16' in e for e in data['errors']))

    def test_gate_check_failure_fails_closed(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            r16 = create_mock_native_result(16)
            r64 = create_mock_native_result(64)
            # Fail gate check on pop 64
            r64['receipt']['checks']['monetary_conservation_verified'] = False

            r256 = create_mock_native_result(256)

            (td / 'cow16_native_result.json').write_text(json.dumps(r16))
            (td / 'cow64_native_result.json').write_text(json.dumps(r64))
            (td / 'cow256_native_result.json').write_text(json.dumps(r256))

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            data = json.loads((td / 'cow_aggregate_result.json').read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertTrue(any('gate_check_failed_pop_64_monetary_conservation_verified' in e for e in data['errors']))

    def test_envelope_facts_mismatch_fails_closed(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            r16 = create_mock_native_result(16)
            r64 = create_mock_native_result(64)
            r256 = create_mock_native_result(256)
            # Tamper buffer_slots_count on pop 256
            r256['receipt']['envelope_facts']['buffer_slots_count'] = 3241

            (td / 'cow16_native_result.json').write_text(json.dumps(r16))
            (td / 'cow64_native_result.json').write_text(json.dumps(r64))
            (td / 'cow256_native_result.json').write_text(json.dumps(r256))

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            data = json.loads((td / 'cow_aggregate_result.json').read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertTrue(any('envelope_fact_mismatch_pop_256_buffer_slots_count' in e for e in data['errors']))

    def test_workflow_mismatch_fails_closed(self):
        with tempfile.TemporaryDirectory(prefix='cow-test-') as tmp:
            td = Path(tmp)
            r16 = create_mock_native_result(16)
            r64 = create_mock_native_result(64)
            r256 = create_mock_native_result(256)
            # Shorten workflows list on pop 16
            r16['receipt']['config']['workflows'] = ["deposit", "withdraw"]

            (td / 'cow16_native_result.json').write_text(json.dumps(r16))
            (td / 'cow64_native_result.json').write_text(json.dumps(r64))
            (td / 'cow256_native_result.json').write_text(json.dumps(r256))

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id=TEST_SERIES_ID,
                    expected_bundle_sha=TEST_BUNDLE_SHA,
                    expected_base_level_sha=TEST_LEVEL_SHA
                )

            self.assertEqual(exit_code, 1)
            data = json.loads((td / 'cow_aggregate_result.json').read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertTrue(any('workflows_mismatch_pop_16' in e for e in data['errors']))

    def test_real_native_results_preserve_fail(self):
        with tempfile.TemporaryDirectory(prefix='cow-real-test-') as tmp:
            td = Path(tmp)
            import shutil
            shutil.copyfile(BASE / 'cow16_native_result.json', td / 'cow16_native_result.json')
            shutil.copyfile(BASE / 'cow64_native_result.json', td / 'cow64_native_result.json')
            shutil.copyfile(BASE / 'cow256_native_result.json', td / 'cow256_native_result.json')

            out_buf = io.StringIO()
            with contextlib.redirect_stdout(out_buf):
                exit_code = run_cow_aggregate(
                    td,
                    expected_series_id="split-5d01-20261025-a",
                    expected_bundle_sha="43ebfbbf6504cc2f292ae6e1a20859d223a896885280633895dc02ced6a44325",
                    expected_base_level_sha="e6b07dcaafd6acf3530a76e561513b21841d9bb88fe3f33c27091c3868a4f729"
                )

            # Real native run failed SLAs (p95 126.9/124.3/135 ms > 25 ms), so exit code MUST be 1
            self.assertEqual(exit_code, 1)

            agg_file = td / 'cow_aggregate_result.json'
            self.assertTrue(agg_file.is_file())

            data = json.loads(agg_file.read_text())
            self.assertEqual(data['status'], 'FAIL')
            self.assertFalse(data['receipt']['passed'])

            # SLA failures must be truthfully recorded
            self.assertTrue(any('tx_p95_exceeded_pop_16' in e for e in data['errors']))
            self.assertTrue(any('tx_p95_exceeded_pop_64' in e for e in data['errors']))
            self.assertTrue(any('tx_p95_exceeded_pop_256' in e for e in data['errors']))

            # Diagnostics for all 3 populations must be preserved and populated
            self.assertEqual(data['receipt']['total_samples'], 165)
            self.assertEqual(data['receipt']['sample_stats']['16']['sample_count'], 55)
            self.assertEqual(data['receipt']['sample_stats']['64']['sample_count'], 55)
            self.assertEqual(data['receipt']['sample_stats']['256']['sample_count'], 55)
            self.assertIsNotNone(data['receipt']['sample_stats']['pooled'])


class TestStorageNativeProfilingCampaign(unittest.TestCase):
    """Regressions for 2026-10-26 profiling campaign:
    - Campaign identity and budget cap amendment (6000s cap vs 1800s default)
    - Rejection of unapproved campaign IDs and category bypasses
    - Deterministic 31-attempt schedule (27 main + 1 smoke + 3 diagnostic)
    - Rejection of forbidden candidates (B, D, E)
    - Safe resumption without duplicate execution
    - Profiler unavailability fallback without inventing profiles
    - Collector never crowns incomplete or unsafe winners
    """

    @classmethod
    def setUpClass(cls):
        harness_dir = ROOT / 'server-addons/economy/tools/bedrock'
        campaign_dir = ROOT / 'reviews/storage-native-profiling-2026-10-26'
        if str(harness_dir) not in sys.path:
            sys.path.insert(0, str(harness_dir))
        if str(campaign_dir) not in sys.path:
            sys.path.insert(0, str(campaign_dir))

        import harness
        import campaign_config
        import campaign_plan
        import campaign_journal
        import campaign_collector
        import campaign_runner

        cls.harness = harness
        cls.campaign_config = campaign_config
        cls.campaign_plan = campaign_plan
        cls.campaign_journal = campaign_journal
        cls.campaign_collector = campaign_collector
        cls.campaign_runner = campaign_runner

    def test_campaign_budget_amendment_and_fail_closed_validation(self):
        with tempfile.TemporaryDirectory(prefix='camp-budget-') as tmp:
            bfile = Path(tmp) / 'budget.json'
            # 1. Default cap 1800s retained without campaign_id
            self.harness.record_budget_charge(1700.0, category="automated", budget_file=str(bfile))
            with self.assertRaises(RuntimeError):
                self.harness.check_budget_available(category="automated", budget_file=str(bfile), reserve_sec=260.0)

            # 2. Approved campaign ID permits cap 6000s
            camp_id = self.campaign_config.CAMPAIGN_ID
            self.harness.check_budget_available(category="automated", budget_file=str(bfile), reserve_sec=260.0, campaign_id=camp_id)
            res = self.harness.record_budget_charge(100.0, category="automated", budget_file=str(bfile), campaign_id=camp_id)
            self.assertEqual(res["cap_sec"], 6000.0)
            self.assertEqual(res["cumulative_sec"], 1800.0)
            self.assertFalse(res["exceeded"])
            self.assertEqual(res["campaign_id"], camp_id)

            # 3. Unapproved campaign ID fails closed
            with self.assertRaises(ValueError):
                self.harness.check_budget_available(category="automated", budget_file=str(bfile), campaign_id="invalid-id")
            with self.assertRaises(ValueError):
                self.harness.record_budget_charge(10.0, category="automated", budget_file=str(bfile), campaign_id="invalid-id")

            # 4. Category bypass fails closed
            with self.assertRaises(ValueError):
                self.harness.check_budget_available(category="soak", budget_file=str(bfile), campaign_id=camp_id)
            with self.assertRaises(ValueError):
                self.harness.record_budget_charge(10.0, category="soak", budget_file=str(bfile), campaign_id=camp_id)

    def test_campaign_schedule_exact_31_and_forbidden_factors(self):
        schedule = self.campaign_plan.generate_balanced_schedule()
        self.assertEqual(len(schedule), 31)

        # Candidate validation
        for mask in ("00000", "00100", "10100"):
            self.campaign_plan.validate_candidate_mask(mask)

        for bad_mask in ("01000", "00010", "00001", "11101", "01100"):
            with self.assertRaises(ValueError):
                self.campaign_plan.validate_candidate_mask(bad_mask)

    def test_safe_resumption_and_max_attempts(self):
        with tempfile.TemporaryDirectory(prefix='camp-resume-') as tmp:
            td = Path(tmp)
            jpath = td / "journal.jsonl"
            runner = self.campaign_runner.CampaignRunner(campaign_dir=td, budget_file=td/"b.json", journal_path=jpath, dispatch_fn=lambda request: dict(request, status="TEST_ONLY"))

            # Run 1 (smoke)
            res1 = runner.execute_next_run()
            self.assertEqual(res1["run_kind"], "SMOKE")

            # Resuming does not rerun run 1
            runner2 = self.campaign_runner.CampaignRunner(campaign_dir=td, budget_file=td/"b.json", journal_path=jpath, dispatch_fn=lambda request: dict(request, status="TEST_ONLY"))
            res2 = runner2.execute_next_run()
            self.assertEqual(res2["run_kind"], "DIAGNOSTIC")
            self.assertNotEqual(res1["run_id"], res2["run_id"])

    def test_collector_rejects_incomplete_or_unsafe_winner(self):
        with tempfile.TemporaryDirectory(prefix='camp-collector-') as tmp:
            td = Path(tmp)
            collector = self.campaign_collector.CampaignCollector(td)
            schedule = self.campaign_plan.generate_balanced_schedule()

            def make_run(s, safety=True, latency=10.0):
                pop = s["population"]
                samples = [latency] * s["total_samples"]
                return {
                    "status": "PASS" if safety and latency <= 25.0 else "FAIL",
                    "run_id": s["run_id"],
                    "candidate_mask": s["candidate_mask"],
                    "selectedPopulation": pop,
                    "run_kind": s["run_kind"],
                    "repeat_index": s["repeat_index"],
                    "receipt": {
                        "passed": safety,
                        "config": {"optimization_mask": s["candidate_mask"], "populations": [pop], "workflows": list(WORKFLOW_NAMES)},
                        "checks": {c: safety for c in REQUIRED_CHECKS},
                        "envelope_facts": dict(self.campaign_config.EXPECTED_ENVELOPE_FACTS),
                        "sample_stats": {
                            str(pop): {
                                "sample_count": len(samples),
                                "full_transaction_ms": samples,
                                "notification_ms": [1.0] * len(samples),
                                "tick_deltas": [1] * len(samples),
                                "targets_met": (latency <= 25.0 and safety),
                            }
                        },
                    }
                }

            # 1. Incomplete runs -> no winner crowned
            for s in schedule[:20]:
                collector.ingest_run_result(s["run_id"], make_run(s))
            analysis1 = collector.analyze_campaign()
            self.assertFalse(analysis1["is_complete"])
            self.assertEqual(analysis1["verdict"], "INCOMPLETE")
            self.assertIsNone(analysis1["winner"])

            # 2. Complete runs but 10100 has a safety failure -> 10100 marked UNSAFE and never crowned
            collector2 = self.campaign_collector.CampaignCollector(td)
            for s in schedule:
                is_safe = False if s["candidate_mask"] == "10100" and s["population"] == 64 else True
                lat = 10.0 if s["candidate_mask"] == "10100" else 35.0  # other candidates fail latency
                collector2.ingest_run_result(s["run_id"], make_run(s, safety=is_safe, latency=lat))
            analysis2 = collector2.analyze_campaign()
            self.assertTrue(analysis2["is_complete"])
            self.assertEqual(analysis2["candidates"]["10100"]["status"], "UNSAFE")
            self.assertIsNone(analysis2["winner"])
            self.assertEqual(analysis2["verdict"], "GATE_FAILED")

    def test_profiler_unavailability_fallback(self):
        with tempfile.TemporaryDirectory(prefix='camp-prof-') as tmp:
            td = Path(tmp)
            collector = self.campaign_collector.CampaignCollector(td)
            smoke_run = {
                "status": "PASS",
                "run_id": "smoke_run",
                "candidate_mask": "00000",
                "selectedPopulation": 16,
                "run_kind": "SMOKE",
                "profiler_status": "UNAVAILABLE",
                "receipt": {
                    "passed": True,
                    "config": {"optimization_mask": "00000", "populations": [16], "workflows": list(WORKFLOW_NAMES)},
                    "checks": {c: True for c in REQUIRED_CHECKS},
                    "envelope_facts": dict(self.campaign_config.EXPECTED_ENVELOPE_FACTS),
                    "sample_stats": {
                        "16": {
                            "sample_count": 5,
                            "full_transaction_ms": [10.0] * 5,
                            "notification_ms": [1.0] * 5,
                            "tick_deltas": [1] * 5,
                            "targets_met": True,
                        }
                    }
                }
            }
            collector.ingest_run_result("smoke_run", smoke_run)
            analysis = collector.analyze_campaign()
            self.assertEqual(analysis["profiler_status"], "UNAVAILABLE")


if __name__ == '__main__':
    unittest.main()
