"""Coordinator-only disposable BDS runner; never targets the live server."""
from pathlib import Path
import hashlib
import importlib.util
import json
import math
import os
import shutil
import sys
import uuid
import zipfile

ROOT=Path(__file__).resolve().parents[2]
BASE=Path(__file__).resolve().parent
TOOLS=ROOT/'server-addons/economy/tools'
SCRATCH=Path('/Users/lucasraicu/Downloads/minecraft-all-systems-qualification-20261025')
LEVEL=Path('/Users/lucasraicu/Downloads/minecraft-economy-tests-20261024/bank-layout-probe-1/worlds/Bedrock level/level.dat')
sys.dont_write_bytecode=True

def calc_percentiles(samples):
    if not samples:
        return {'count': 0, 'min': 0, 'max': 0, 'p50': 0, 'p95': 0, 'avg': 0}
    s = sorted(samples)
    n = len(s)
    def interp(p):
        if n == 1:
            return round(float(s[0]), 3)
        idx = (n - 1) * p
        lo = int(idx)
        hi = min(lo + 1, n - 1)
        w = idx - lo
        return round(float(s[lo]) + w * float(s[hi] - s[lo]), 3)
    return {
        'count': n,
        'min': round(float(s[0]), 3),
        'max': round(float(s[-1]), 3),
        'p50': interp(0.5),
        'p95': interp(0.95),
        'avg': round(sum(s) / n, 3)
    }

def run_cow_aggregate(base_dir, expected_series_id=None, expected_bundle_sha=None, expected_base_level_sha=None, bundle_path=None, level_path=None):
    """Aggregate collector: verifies 3 split receipts (55 each = 165 total samples), matching hash/series/bundle.
    Always writes cow_aggregate_result.json, never exits early or leaves old PASS artifact."""
    base_dir = Path(base_dir)
    errors = []
    results = {}
    receipts = {}
    series_ids = set()
    bundle_shas = set()
    base_level_shas = set()
    probe_hashes = set()
    envelope_facts_set = set()
    pooled_tx_samples = []
    pooled_notify_samples = []

    required_checks = [
        'unicode_byte_checks', 'descriptor_checksums_verified', 'dynamic_property_readback_verified',
        'meta_under_30k_ceiling', 'hierarchical_tree_verified', 'large_record_segmentation_verified',
        'cow_path_copying_verified', 'dual_root_gc_verified', 'receipt_ring_resolution_verified',
        'monetary_conservation_verified', 'intent_and_final_commits_verified', 'staged_setup_no_watchdog',
        'incremental_async_boot_verified', 'all_10_workflows_executed', 'all_workflows_executed',
        'ticket_negative_acceptance_verified'
    ]

    expected_workflows = [
        "deposit", "withdraw", "transfer", "buy_receipt_restock",
        "job_delivery", "job_pickup", "lottery_ticket_burn",
        "draw_prize_claim", "offline_credit", "return_162_manifest",
        "split_overflow_churn"
    ]

    expected_envelope_facts = {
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
    }

    try:
        # Resolve expected_series_id
        if expected_series_id is None:
            expected_series_id = os.environ.get('COW_SERIES_ID')
        if not expected_series_id or not isinstance(expected_series_id, str) or not expected_series_id.strip():
            errors.append("missing_expected_series_id: series ID must be explicitly specified via argument, option, or COW_SERIES_ID env")

        # Resolve expected_bundle_sha & check bundle file checksum
        bundle_file = None
        if bundle_path is not None:
            bundle_file = Path(bundle_path)
        elif (base_dir / 'cow_probe_bundle.js').is_file():
            bundle_file = base_dir / 'cow_probe_bundle.js'
        elif base_dir.resolve() == BASE.resolve() and (BASE / 'cow_probe_bundle.js').is_file():
            bundle_file = BASE / 'cow_probe_bundle.js'

        if bundle_file and bundle_file.is_file():
            actual_bundle_sha = hashlib.sha256(bundle_file.read_bytes()).hexdigest()
            if expected_bundle_sha is not None:
                if actual_bundle_sha != expected_bundle_sha:
                    errors.append(f"bundle_file_sha_mismatch: bundle file hash {actual_bundle_sha} != expected {expected_bundle_sha}")
            else:
                expected_bundle_sha = actual_bundle_sha
        elif expected_bundle_sha is None:
            errors.append("missing_expected_bundle_sha: cow_probe_bundle.js not found and expected_bundle_sha not provided")

        # Resolve expected_base_level_sha
        level_file = None
        if level_path is not None:
            level_file = Path(level_path)
        elif (base_dir / 'level.dat').is_file():
            level_file = base_dir / 'level.dat'
        elif base_dir.resolve() == BASE.resolve() and LEVEL.is_file():
            level_file = LEVEL

        if level_file and level_file.is_file():
            actual_level_sha = hashlib.sha256(level_file.read_bytes()).hexdigest()
            if expected_base_level_sha is not None:
                if actual_level_sha != expected_base_level_sha:
                    errors.append(f"level_file_sha_mismatch: level.dat hash {actual_level_sha} != expected {expected_base_level_sha}")
            else:
                expected_base_level_sha = actual_level_sha
        elif expected_base_level_sha is None:
            errors.append("missing_expected_base_level_sha: level.dat not found and expected_base_level_sha not provided")

        required_files = {
            16: base_dir / 'cow16_native_result.json',
            64: base_dir / 'cow64_native_result.json',
            256: base_dir / 'cow256_native_result.json',
        }

        def reject_constant(c):
            raise ValueError(f"JSON constant not allowed: {c}")

        def check_duplicate_keys(ordered_pairs):
            d = {}
            for k, v in ordered_pairs:
                if k in d:
                    raise ValueError(f"duplicate key in JSON: {k}")
                d[k] = v
            return d

        for pop, p in required_files.items():
            if not p.is_file():
                errors.append(f"missing_native_result_pop_{pop}: {p.name} not found")
                continue
            try:
                raw_text = p.read_text(encoding='utf-8')
                results[pop] = json.loads(raw_text, object_pairs_hook=check_duplicate_keys, parse_constant=reject_constant)
            except Exception as e:
                errors.append(f"malformed_json_{p.name}: {e}")

        for pop in (16, 64, 256):
            if pop not in results:
                continue
            r = results[pop]
            if not isinstance(r, dict):
                errors.append(f"invalid_result_structure_pop_{pop}: result is not a dict")
                continue

            # Check status
            if r.get('status') != 'PASS':
                errors.append(f"host_result_failed_pop_{pop}: status={r.get('status')}")

            # Check result seriesId
            r_series = r.get('seriesId')
            if not isinstance(r_series, str) or not r_series.strip():
                errors.append(f"missing_seriesId_in_result_pop_{pop}")
            else:
                series_ids.add(r_series)
                if expected_series_id and r_series != expected_series_id:
                    errors.append(f"series_id_mismatch_result_pop_{pop}: got '{r_series}', expected '{expected_series_id}'")

            # Check qualificationScriptSha256
            r_bundle_sha = r.get('qualificationScriptSha256')
            if not isinstance(r_bundle_sha, str) or not r_bundle_sha.strip():
                errors.append(f"missing_qualificationScriptSha256_in_result_pop_{pop}")
            else:
                bundle_shas.add(r_bundle_sha)
                if expected_bundle_sha and r_bundle_sha != expected_bundle_sha:
                    errors.append(f"bundle_sha_mismatch_result_pop_{pop}: got '{r_bundle_sha}', expected '{expected_bundle_sha}'")

            # Check baseLevelDatSha256
            r_level_sha = r.get('baseLevelDatSha256')
            if not isinstance(r_level_sha, str) or not r_level_sha.strip():
                errors.append(f"missing_baseLevelDatSha256_in_result_pop_{pop}")
            else:
                base_level_shas.add(r_level_sha)
                if expected_base_level_sha and r_level_sha != expected_base_level_sha:
                    errors.append(f"base_level_sha_mismatch_result_pop_{pop}: got '{r_level_sha}', expected '{expected_base_level_sha}'")

            # Check selectedPopulation
            if r.get('selectedPopulation') != pop:
                errors.append(f"selected_population_mismatch_pop_{pop}: got {r.get('selectedPopulation')}")

            # Check receipt
            rec = r.get('receipt')
            if not isinstance(rec, dict):
                errors.append(f"missing_receipt_in_result_pop_{pop}")
                continue
            receipts[pop] = rec

            if rec.get('passed') is not True:
                errors.append(f"receipt_passed_not_true_pop_{pop}")
            if not isinstance(rec.get('errors'), list) or len(rec.get('errors')) > 0:
                errors.append(f"receipt_errors_pop_{pop}: {rec.get('errors')}")
            if rec.get('protocol') != 'stage0_cow_persistence_qualification':
                errors.append(f"protocol_mismatch_pop_{pop}: got '{rec.get('protocol')}'")
            if rec.get('probe_version') != '2.1.0':
                errors.append(f"probe_version_mismatch_pop_{pop}: got '{rec.get('probe_version')}'")
            if rec.get('architecture') != 'copy_on_write_hierarchical_engine':
                errors.append(f"architecture_mismatch_pop_{pop}: got '{rec.get('architecture')}'")

            rec_series = rec.get('series_id')
            if not isinstance(rec_series, str) or not rec_series.strip():
                errors.append(f"missing_series_id_in_receipt_pop_{pop}")
            elif expected_series_id and rec_series != expected_series_id:
                errors.append(f"receipt_series_id_mismatch_pop_{pop}: got '{rec_series}', expected '{expected_series_id}'")

            rec_bundle = rec.get('bundle_sha256')
            if not isinstance(rec_bundle, str) or not rec_bundle.strip():
                errors.append(f"missing_bundle_sha256_in_receipt_pop_{pop}")
            elif expected_bundle_sha and rec_bundle != expected_bundle_sha:
                errors.append(f"receipt_bundle_sha_mismatch_pop_{pop}: got '{rec_bundle}', expected '{expected_bundle_sha}'")

            rec_hash = rec.get('hash')
            if not isinstance(rec_hash, str) or not rec_hash.strip():
                errors.append(f"missing_hash_in_receipt_pop_{pop}")
            else:
                probe_hashes.add(rec_hash)

            cfg = rec.get('config')
            if not isinstance(cfg, dict):
                errors.append(f"missing_config_pop_{pop}")
            else:
                if cfg.get('config_version') != '1.0.0':
                    errors.append(f"config_version_mismatch_pop_{pop}: got '{cfg.get('config_version')}'")
                if cfg.get('populations') != [pop]:
                    errors.append(f"population_mismatch_pop_{pop}: got {cfg.get('populations')}")
                if cfg.get('samples_per_workflow') != 5:
                    errors.append(f"samples_per_workflow_mismatch_pop_{pop}: got {cfg.get('samples_per_workflow')}")
                if cfg.get('total_samples_per_pop') != 55:
                    errors.append(f"total_samples_per_pop_mismatch_pop_{pop}: got {cfg.get('total_samples_per_pop')}")
                if cfg.get('total_samples') != 55:
                    errors.append(f"total_samples_mismatch_pop_{pop}: got {cfg.get('total_samples')}")
                if cfg.get('warmup_runs') != 2:
                    errors.append(f"warmup_runs_mismatch_pop_{pop}: got {cfg.get('warmup_runs')}")
                if cfg.get('workflows') != expected_workflows:
                    errors.append(f"workflows_mismatch_pop_{pop}")

            ef = rec.get('envelope_facts')
            if not isinstance(ef, dict):
                errors.append(f"missing_envelope_facts_pop_{pop}")
            else:
                for k, exp_val in expected_envelope_facts.items():
                    if ef.get(k) != exp_val:
                        errors.append(f"envelope_fact_mismatch_pop_{pop}_{k}: got {ef.get(k)}, expected {exp_val}")
                envelope_facts_set.add(json.dumps(ef, sort_keys=True))

            checks = rec.get('checks', {})
            if not isinstance(checks, dict):
                errors.append(f"missing_checks_pop_{pop}")
            else:
                for c in required_checks:
                    if checks.get(c) is not True:
                        errors.append(f"gate_check_failed_pop_{pop}_{c}")

            stats = rec.get('sample_stats', {}).get(str(pop))
            if not isinstance(stats, dict):
                errors.append(f"missing_sample_stats_pop_{pop}")
            else:
                if stats.get('population') != pop:
                    errors.append(f"stats_population_mismatch_pop_{pop}: got {stats.get('population')}")
                if stats.get('sample_count') != 55:
                    errors.append(f"sample_count_stats_mismatch_pop_{pop}: got {stats.get('sample_count')}")

                tx_samples = stats.get('full_transaction_ms')
                if not isinstance(tx_samples, list) or len(tx_samples) != 55:
                    errors.append(f"missing_or_incomplete_tx_samples_pop_{pop}")
                else:
                    invalid_tx = [x for x in tx_samples if not (isinstance(x, (int, float)) and math.isfinite(x) and not math.isnan(x) and x >= 0)]
                    if invalid_tx:
                        errors.append(f"invalid_nonfinite_or_negative_tx_sample_pop_{pop}: {invalid_tx[:3]}")
                    else:
                        pooled_tx_samples.extend(tx_samples)
                        calc_tx = calc_percentiles(tx_samples)
                        rep_tx = stats.get('full_transaction', {})
                        if rep_tx.get('count') != 55:
                            errors.append(f"tx_count_mismatch_pop_{pop}: got {rep_tx.get('count')}")
                        if isinstance(rep_tx.get('p95'), (int, float)) and abs(rep_tx.get('p95') - calc_tx['p95']) > 0.001:
                            errors.append(f"tx_p95_inconsistent_pop_{pop}: reported {rep_tx.get('p95')} vs calc {calc_tx['p95']}")
                        if isinstance(rep_tx.get('max'), (int, float)) and abs(rep_tx.get('max') - calc_tx['max']) > 0.001:
                            errors.append(f"tx_max_inconsistent_pop_{pop}: reported {rep_tx.get('max')} vs calc {calc_tx['max']}")
                        if (isinstance(rep_tx.get('p95'), (int, float)) and rep_tx.get('p95') > 25.0) or calc_tx['p95'] > 25.0:
                            p95_val = rep_tx.get('p95') if isinstance(rep_tx.get('p95'), (int, float)) and rep_tx.get('p95') > 25.0 else calc_tx['p95']
                            errors.append(f"tx_p95_exceeded_pop_{pop}: {p95_val} > 25.0")
                        if (isinstance(rep_tx.get('max'), (int, float)) and rep_tx.get('max') > 50.0) or calc_tx['max'] > 50.0:
                            max_val = rep_tx.get('max') if isinstance(rep_tx.get('max'), (int, float)) and rep_tx.get('max') > 50.0 else calc_tx['max']
                            errors.append(f"tx_max_exceeded_pop_{pop}: {max_val} > 50.0")

                notify_samples = stats.get('notification_ms')
                if not isinstance(notify_samples, list) or len(notify_samples) != 55:
                    errors.append(f"missing_or_incomplete_notify_samples_pop_{pop}")
                else:
                    invalid_notify = [x for x in notify_samples if not (isinstance(x, (int, float)) and math.isfinite(x) and not math.isnan(x) and x >= 0)]
                    if invalid_notify:
                        errors.append(f"invalid_nonfinite_or_negative_notify_sample_pop_{pop}: {invalid_notify[:3]}")
                    else:
                        pooled_notify_samples.extend(notify_samples)
                        calc_notify = calc_percentiles(notify_samples)
                        rep_notify = stats.get('notification', {})
                        if rep_notify.get('count') != 55:
                            errors.append(f"notify_count_mismatch_pop_{pop}: got {rep_notify.get('count')}")
                        if isinstance(rep_notify.get('p95'), (int, float)) and abs(rep_notify.get('p95') - calc_notify['p95']) > 0.001:
                            errors.append(f"notify_p95_inconsistent_pop_{pop}: reported {rep_notify.get('p95')} vs calc {calc_notify['p95']}")
                        if (isinstance(rep_notify.get('p95'), (int, float)) and rep_notify.get('p95') > 10.0) or calc_notify['p95'] > 10.0:
                            notify_val = rep_notify.get('p95') if isinstance(rep_notify.get('p95'), (int, float)) and rep_notify.get('p95') > 10.0 else calc_notify['p95']
                            errors.append(f"notify_p95_exceeded_pop_{pop}: {notify_val} > 10.0")

                deltas = stats.get('tick_deltas')
                if not isinstance(deltas, list) or len(deltas) != 55:
                    errors.append(f"missing_or_incomplete_tick_deltas_pop_{pop}")
                else:
                    invalid_deltas = [x for x in deltas if not (isinstance(x, (int, float)) and math.isfinite(x) and not math.isnan(x) and x >= 0)]
                    if invalid_deltas:
                        errors.append(f"invalid_nonfinite_or_negative_tick_delta_pop_{pop}: {invalid_deltas[:3]}")

                tx_p95 = stats.get('full_transaction', {}).get('p95', 999)
                tx_max = stats.get('full_transaction', {}).get('max', 999)
                not_p95 = stats.get('notification', {}).get('p95', 999)
                expected_targets_met = (
                    isinstance(tx_p95, (int, float)) and tx_p95 <= 25.0 and
                    isinstance(tx_max, (int, float)) and tx_max <= 50.0 and
                    isinstance(not_p95, (int, float)) and not_p95 <= 10.0
                )
                if stats.get('targets_met') is not True:
                    errors.append(f"targets_met_false_pop_{pop}")
                elif stats.get('targets_met') != expected_targets_met:
                    errors.append(f"targets_met_falsely_reported_true_pop_{pop}")

        # Cross-population consistency checks
        if len(series_ids) > 1:
            errors.append(f"mixed_series_ids_across_results: {sorted(list(series_ids))}")
        elif len(series_ids) == 0:
            errors.append("missing_series_ids_across_results")

        if len(bundle_shas) > 1:
            errors.append(f"mixed_bundle_shas_across_results: {sorted(list(bundle_shas))}")
        elif len(bundle_shas) == 0:
            errors.append("missing_bundle_shas_across_results")

        if len(base_level_shas) > 1:
            errors.append(f"mixed_base_level_shas_across_results: {sorted(list(base_level_shas))}")
        elif len(base_level_shas) == 0:
            errors.append("missing_base_level_shas_across_results")

        if len(probe_hashes) > 1:
            errors.append(f"mixed_probe_hashes: {sorted(list(probe_hashes))}")
        elif len(probe_hashes) == 0:
            errors.append("missing_probe_hashes_across_receipts")

        if len(envelope_facts_set) > 1:
            errors.append("mixed_envelope_facts_across_populations")
        elif len(envelope_facts_set) == 0:
            errors.append("missing_envelope_facts_across_populations")

        # Pooled stats
        pooled_tx_stats = calc_percentiles(pooled_tx_samples)
        pooled_notify_stats = calc_percentiles(pooled_notify_samples)

        if len(pooled_tx_samples) != 165:
            errors.append(f"incomplete_pooled_samples: expected 165, got {len(pooled_tx_samples)}")
        elif pooled_tx_stats['p95'] > 25.0:
            errors.append(f"pooled_tx_p95_exceeded: {pooled_tx_stats['p95']} > 25.0")
        elif pooled_tx_stats['max'] > 50.0:
            errors.append(f"pooled_tx_max_exceeded: {pooled_tx_stats['max']} > 50.0")

        if len(pooled_notify_samples) != 165:
            errors.append(f"incomplete_pooled_notify_samples: expected 165, got {len(pooled_notify_samples)}")
        elif pooled_notify_stats['p95'] > 10.0:
            errors.append(f"pooled_notify_p95_exceeded: {pooled_notify_stats['p95']} > 10.0")

    except Exception as e:
        errors.append(f"unexpected_aggregation_error: {e}")

    passed = (len(errors) == 0)
    agg_receipt = {
        'protocol': 'stage0_cow_persistence_qualification',
        'probe_version': '2.1.0',
        'architecture': 'copy_on_write_hierarchical_engine',
        'series_id': list(series_ids)[0] if len(series_ids) == 1 else (expected_series_id or None),
        'bundle_sha256': list(bundle_shas)[0] if len(bundle_shas) == 1 else (expected_bundle_sha or None),
        'hash': list(probe_hashes)[0] if len(probe_hashes) == 1 else None,
        'passed': passed,
        'total_samples': 165,
        'populations': [16, 64, 256],
        'sample_stats': {
            '16': receipts.get(16, {}).get('sample_stats', {}).get('16'),
            '64': receipts.get(64, {}).get('sample_stats', {}).get('64'),
            '256': receipts.get(256, {}).get('sample_stats', {}).get('256'),
            'pooled': {
                'sample_count': len(pooled_tx_samples),
                'full_transaction': pooled_tx_stats,
                'notification': pooled_notify_stats,
                'targets_met': (len(pooled_tx_samples) == 165 and pooled_tx_stats['p95'] <= 25.0 and pooled_tx_stats['max'] <= 50.0 and pooled_notify_stats['p95'] <= 10.0)
            } if len(pooled_tx_samples) > 0 else None
        },
        'phase_breakdowns': {
            '16': receipts.get(16, {}).get('phase_breakdowns', {}).get('16'),
            '64': receipts.get(64, {}).get('phase_breakdowns', {}).get('64'),
            '256': receipts.get(256, {}).get('phase_breakdowns', {}).get('256'),
        },
        'envelope_facts': receipts.get(16, {}).get('envelope_facts') or receipts.get(64, {}).get('envelope_facts') or receipts.get(256, {}).get('envelope_facts') or None,
        'checks': {c: all(receipts.get(p, {}).get('checks', {}).get(c) is True for p in (16, 64, 256)) for c in required_checks},
        'errors': errors
    }
    agg_result = {
        'status': 'PASS' if passed else 'FAIL',
        'seriesId': list(series_ids)[0] if len(series_ids) == 1 else (expected_series_id or None),
        'qualificationScriptSha256': list(bundle_shas)[0] if len(bundle_shas) == 1 else (expected_bundle_sha or None),
        'baseLevelDatSha256': list(base_level_shas)[0] if len(base_level_shas) == 1 else (expected_base_level_sha or None),
        'receipt': agg_receipt,
        'errors': errors
    }

    try:
        (base_dir / 'cow_aggregate_result.json').write_text(json.dumps(agg_result, indent=2) + '\n')
    except Exception as e:
        print(f"ERROR_WRITING_AGGREGATE: {e}", file=sys.stderr)

    print(json.dumps(agg_result, indent=2))
    return 0 if passed else 1

def main():
    name=sys.argv[1]
    if name in ['cow-aggregate', 'aggregate']:
        expected_series = sys.argv[2] if len(sys.argv) > 2 else os.environ.get('COW_SERIES_ID')
        return run_cow_aggregate(BASE, expected_series_id=expected_series)
    if name not in ['geometry','persistence','grave','cow','cow16','cow64','cow256','boards','remodeled','day']:raise ValueError('Unknown owned probe')
    spec=importlib.util.spec_from_file_location('all_systems_bds_harness',TOOLS/'bedrock/harness.py')
    harness=importlib.util.module_from_spec(spec)
    sys.modules[spec.name]=harness
    spec.loader.exec_module(harness)
    SCRATCH.mkdir(exist_ok=True)
    runroot=harness.validate_disposable_root(str(SCRATCH/(name+'-1')))
    original=harness.setup_staging
    pop_map={'cow16':16,'cow64':64,'cow256':256}
    series_id=os.environ.get('COW_SERIES_ID','series-qualification-20261025-split')
    def setup(folder,script,bank=None):
        original(folder,script,None)
        manifest=folder/'behavior_packs/economy_probe/manifest.json'
        data=json.loads(manifest.read_text())
        data['dependencies']=[{'module_name':'@minecraft/server','version':'2.11.0-beta'}]
        manifest.write_text(json.dumps(data))
        target=folder/'worlds/Bedrock level/level.dat'
        assert LEVEL.is_file()
        shutil.copyfile(LEVEL,target)
        if name in ['cow','cow16','cow64','cow256']:
            target_script = folder/'behavior_packs/economy_probe/scripts/probe.js'
            target_pop = pop_map.get(name) # None for 'cow', preserves default all
            bundle_sha = hashlib.sha256(script.read_bytes()).hexdigest()
            factor_mask = os.environ.get('COW_FACTOR_MASK', '00000')
            header = (
                f"globalThis.__COW_SELECTED_POPULATION__ = {json.dumps(target_pop)};\n"
                f"globalThis.__COW_SERIES_ID__ = {json.dumps(series_id)};\n"
                f"globalThis.__COW_BUNDLE_SHA256__ = {json.dumps(bundle_sha)};\n"
                f"globalThis.__COW_CONFIG_VERSION__ = '1.0.0';\n"
                f"globalThis.__COW_FACTOR_MASK__ = {json.dumps(factor_mask)};\n"
            )
            target_script.write_text(header + target_script.read_text(encoding='utf-8'), encoding='utf-8')
        # Copy no player data, inventories, chunks, economic state or production packs.
        if name=='geometry':
            prepare_spec=importlib.util.spec_from_file_location('all_systems_prepare',TOOLS/'prepare_bank.py')
            prepare=importlib.util.module_from_spec(prepare_spec)
            sys.modules[prepare_spec.name]=prepare
            prepare_spec.loader.exec_module(prepare)
            raw=(ROOT/'server-addons/economy/economy_bp/structures/bank.mcstructure').read_bytes()
            candidate,origin,_=prepare.parse_candidate_and_derive_origin(prepare.dechunk_raw_bytes(raw))
            structure=prepare.reconstruct_asset(candidate,origin)
            dest=folder/'behavior_packs/economy_probe/structures/economy'
            dest.mkdir(parents=True,exist_ok=True)
            (dest/'bank.mcstructure').write_bytes(structure)
            (dest/'bank_empty.mcstructure').write_bytes(structure)
        if name=='grave':
            archive=Path('/Users/lucasraicu/Downloads/server-packs/Gravestones V2.0.8.mcaddon')
            contract=json.loads((BASE/'grave_inventory_contract.json').read_text())
            assert hashlib.sha256(archive.read_bytes()).hexdigest()==contract['sourceArchiveSha256']
            with zipfile.ZipFile(archive) as z:
                assert hashlib.sha256(z.read(contract['entry'])).hexdigest()==contract['entrySha256']
                for entry in z.infolist():
                    pieces=Path(entry.filename).parts
                    assert not Path(entry.filename).is_absolute() and '..' not in pieces
                    if not pieces or pieces[0] not in ['Grave_B','Grave_R'] or entry.is_dir():continue
                    # Isolate the original native data/entity transformation contract;
                    # the vendor player script is verified separately, not run here.
                    if len(pieces)>1 and pieces[1]=='scripts':continue
                    dest=folder/('behavior_packs' if pieces[0]=='Grave_B' else 'resource_packs')/pieces[0]/Path(*pieces[1:])
                    dest.parent.mkdir(parents=True,exist_ok=True)
                    dest.write_bytes(z.read(entry))
            bp=folder/'behavior_packs/Grave_B/manifest.json'
            data=json.loads(bp.read_text())
            data['modules']=[m for m in data['modules'] if m['type']!='script']
            data['dependencies']=[d for d in data.get('dependencies',[]) if 'module_name' not in d]
            bp.write_text(json.dumps(data))
            packs=folder/'worlds/Bedrock level/world_behavior_packs.json'
            entries=json.loads(packs.read_text());entries.append({'pack_id':data['header']['uuid'],'version':data['header']['version']});packs.write_text(json.dumps(entries))
            rp=json.loads((folder/'resource_packs/Grave_R/manifest.json').read_text())
            (folder/'worlds/Bedrock level/world_resource_packs.json').write_text(json.dumps([{'pack_id':rp['header']['uuid'],'version':rp['header']['version']}]))
        if name=='boards':
            bp_blocks=folder/'behavior_packs/economy_probe/blocks'
            bp_blocks.mkdir(parents=True,exist_ok=True)
            for fname in ['market_board.json','wealth_board.json','job_board.json','lottery_terminal.json']:
                shutil.copyfile(ROOT/'server-addons/economy/economy_bp/blocks'/fname,bp_blocks/fname)
            data['modules'].append({'description':'Economy Probe Data Module','type':'data','uuid':str(uuid.uuid4()),'version':[1,0,0]})
            rp_uuid=str(uuid.uuid4())
            rp_mod_uuid=str(uuid.uuid4())
            bp_uuid=data['header']['uuid']
            data['dependencies'].append({'uuid':rp_uuid,'version':[1,0,0]})
            manifest.write_text(json.dumps(data,indent=2))
            rp_folder=folder/'resource_packs/economy_probe_rp'
            rp_manifest={
                'format_version':2,
                'header':{
                    'name':'Economy Probe RP',
                    'description':'Minimal RP for fixture assets',
                    'uuid':rp_uuid,
                    'version':[1,0,0],
                    'min_engine_version':[1,26,50]
                },
                'modules':[
                    {
                        'description':'Probe RP Resources',
                        'type':'resources',
                        'uuid':rp_mod_uuid,
                        'version':[1,0,0]
                    }
                ],
                'dependencies':[
                    {'uuid':bp_uuid,'version':[1,0,0]}
                ]
            }
            rp_folder.mkdir(parents=True,exist_ok=True)
            (rp_folder/'manifest.json').write_text(json.dumps(rp_manifest,indent=2))
            geo_dest=rp_folder/'models/blocks'
            geo_dest.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(ROOT/'server-addons/economy/economy_rp/models/blocks/bank_board.geo.json',geo_dest/'bank_board.geo.json')
            atlas_dest=rp_folder/'textures'
            atlas_dest.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(ROOT/'server-addons/economy/economy_rp/textures/terrain_texture.json',atlas_dest/'terrain_texture.json')
            shutil.copyfile(ROOT/'server-addons/economy/economy_rp/blocks.json',rp_folder/'blocks.json')
            lang_dest=rp_folder/'texts'
            lang_dest.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(ROOT/'server-addons/economy/economy_rp/texts/en_US.lang',lang_dest/'en_US.lang')
            if (ROOT/'server-addons/economy/economy_rp/texts/languages.json').is_file():
                shutil.copyfile(ROOT/'server-addons/economy/economy_rp/texts/languages.json',lang_dest/'languages.json')
            (folder/'worlds/Bedrock level/world_resource_packs.json').write_text(json.dumps([{'pack_id':rp_uuid,'version':[1,0,0]}],indent=2))
        if name=='remodeled':
            prepare_spec=importlib.util.spec_from_file_location('all_systems_prepare',TOOLS/'prepare_bank.py')
            prepare=importlib.util.module_from_spec(prepare_spec)
            sys.modules[prepare_spec.name]=prepare
            prepare_spec.loader.exec_module(prepare)
            cand_path=ROOT/'server-addons/economy/generated/bank-runtime-remodeled.mcstructure'
            if cand_path.is_file():
                cand_bytes=cand_path.read_bytes()
            else:
                raw=(ROOT/'server-addons/economy/economy_bp/structures/bank.mcstructure').read_bytes()
                candidate,origin,_=prepare.parse_candidate_and_derive_origin(prepare.dechunk_raw_bytes(raw))
                reconstructed=prepare.reconstruct_asset(candidate,origin)
                sys.path.insert(0,str(TOOLS/'packaging'))
                import bank_template
                cand_bytes,_=bank_template.build_remodeled_candidate(reconstructed)
            dest=folder/'behavior_packs/economy_probe/structures'
            dest.mkdir(parents=True,exist_ok=True)
            (dest/'bank-runtime-remodeled.mcstructure').write_bytes(cand_bytes)
            (dest/'bank_runtime_remodeled.mcstructure').write_bytes(cand_bytes)
            dest_econ=dest/'economy'
            dest_econ.mkdir(parents=True,exist_ok=True)
            (dest_econ/'bank-runtime-remodeled.mcstructure').write_bytes(cand_bytes)
            (dest_econ/'bank_runtime_remodeled.mcstructure').write_bytes(cand_bytes)

            monument_src=ROOT/'structures/world_map_monument.mcstructure'
            assert monument_src.is_file(),f"Missing world_map_monument: {monument_src}"
            monument_bytes=monument_src.read_bytes()
            (dest/'world_map_monument.mcstructure').write_bytes(monument_bytes)
            (dest_econ/'world_map_monument.mcstructure').write_bytes(monument_bytes)
    harness.setup_staging=setup
    # Each probe owns its explicit receipt protocol; no unrelated default capability
    # receipt requirements are silently reused or weakened.
    def validate(receipt):
        if not receipt:return ['missing_probe_receipt']
        errors=[]
        if receipt.get('passed') is not True:errors.append('probe_acceptance_failed')
        if name=='remodeled':
            if receipt.get('geometry_passed') is not True:errors.append('geometry_verification_failed')
            if receipt.get('map_data_qualified') is True:errors.append('unqualified_map_data_falsely_certified')
        if name in ['cow16','cow64','cow256']:
            expected_pop=pop_map[name]
            cfg=receipt.get('config',{})
            if cfg.get('populations')!=[expected_pop]:
                errors.append(f'population_mismatch_{name}: expected {[expected_pop]}, got {cfg.get("populations")}')
            stats=receipt.get('sample_stats',{}).get(str(expected_pop),{})
            if stats.get('sample_count')!=55:
                errors.append(f'sample_count_mismatch_{name}: expected 55, got {stats.get("sample_count")}')
        if name=='day':
            if receipt.get('protocol') != 'stage0_world_day_clock_qualification':
                errors.append(f'protocol_mismatch_{name}: got {receipt.get("protocol")}')
            if receipt.get('clock_only') is not True:
                errors.append('clock_only_not_certified')
            if receipt.get('sleep_verified') is not False:
                errors.append('sleep_qualification_falsely_certified')
            if receipt.get('client_sleep_required') is not True:
                errors.append('missing_client_sleep_required_flag')
            if receipt.get('day_41_to_display_42_verified') is not True:
                errors.append('day_41_to_display_42_not_verified')
            if receipt.get('natural_transition_verified') is not True:
                errors.append('natural_transition_not_verified')
            if receipt.get('frozen_daylight_verified') is not True:
                errors.append('frozen_daylight_not_verified')
            if receipt.get('admin_time_probes_verified') is not True:
                errors.append('admin_time_probes_not_verified')
        return errors
    harness.validate_receipt=validate
    script={
        'geometry':TOOLS/'bedrock/all_systems_geometry_probe.js',
        'grave':TOOLS/'bedrock/grave_release_probe.js',
        'persistence':BASE/'persistence_probe_bundle.js',
        'cow':BASE/'cow_probe_bundle.js',
        'cow16':BASE/'cow_probe_bundle.js',
        'cow64':BASE/'cow_probe_bundle.js',
        'cow256':BASE/'cow_probe_bundle.js',
        'boards':TOOLS/'bedrock/board_fixture_probe.js',
        'remodeled':TOOLS/'bedrock/remodeled_bank_probe.js',
        'day':TOOLS/'bedrock/world_day_probe.js'
    }[name]
    assert script.is_file(),script
    with harness.GlobalBDSLock():
        result=harness.run_bds_harness(runroot,None,120,script,budget_file=str(SCRATCH/'budget.json'))
    result['qualificationScriptSha256']=hashlib.sha256(script.read_bytes()).hexdigest()
    result['baseLevelDatSha256']=hashlib.sha256(LEVEL.read_bytes()).hexdigest()
    result['liveWorldModified']=False
    result['scratchPath']=str(runroot)
    if name=='remodeled':
        result['headlessGeometryStatus']='PASS' if result.get('status')=='PASS' else 'FAIL'
        result['mapDataQualified']=False
        result['mapDataStatus']='UNQUALIFIED'
    if name=='day':
        result['clockOnly']=True
        result['sleepVerified']=False
        result['sleepStatus']='CLIENT_REQUIRED'
        result['protocol']='stage0_world_day_clock_qualification'
    if name in ['cow','cow16','cow64','cow256']:
        result['seriesId']=series_id
        result['configVersion']='1.0.0'
        result['bundleSha256']=hashlib.sha256(script.read_bytes()).hexdigest()
        result['selectedPopulation']=pop_map.get(name,[16,64,256])
    (BASE/(name+'_native_result.json')).write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps(result,indent=2))
    return 0 if result['status']=='PASS' else 1

if __name__=='__main__':raise SystemExit(main())
