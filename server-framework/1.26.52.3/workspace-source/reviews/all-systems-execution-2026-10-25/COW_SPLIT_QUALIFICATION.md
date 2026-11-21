# Stage 0 COW Native BDS Split Qualification

## 1. Overview & Context

In run `0b285` (`cow_native_0b285_segment_reuse.json`), running all three populations (16, 64, 256) sequentially in a single BDS harness container execution (165 total samples: 55 per population) took 125.57 seconds, exceeding the harness's strict 120-second execution deadline (`run_bds_harness` timeout ceiling) at population 256 return sample 0, resulting in `UNRESOLVED` container termination.

A previous attempt to increase the harness timeout to 180 seconds was properly rejected by the harness hard maximum check (`if timeout_sec > 120: raise ValueError(...)`) and reverted. The 120-second per-run timeout, 1800-second cumulative automated BDS budget, and `GlobalBDSLock` concurrency constraints are non-negotiable safety properties and remain completely untouched.

To allow full native qualification without exceeding the 120-second container limit or weakening transaction SLAs (25ms p95, 50ms max, 10ms notify), this implementation decouples native probe execution across three bounded population runs (`cow16`, `cow64`, `cow256`), while preserving the combined `cow` default mode intact.

---

## 2. Architecture & Components

### 2.1 Pure Config & Selection Module (`probe_selection.mjs`)
Located at `server-addons/economy/tools/qualification/cow/probe_selection.mjs`:
- **Zero Minecraft Dependencies**: Pure JavaScript module executable in both Node test runners and Bedrock script runtime.
- **Strict Allowlist**: `ALLOWED_POPULATIONS = Object.freeze([16, 64, 256])`. Rejects any invalid population (e.g. 32, 128, negative numbers, floats, empty arrays) fail-closed.
- **Default Preservation**: When population selection is `undefined`, `null`, or `"all"`, defaults to all three populations `[16, 64, 256]`, ensuring backward compatibility for full runs.
- **Runtime Injection**: `getRuntimeSelectedPopulations()` inspects `globalThis.__COW_SELECTED_POPULATION__` (or `globalThis.COW_SELECTED_POPULATION`). Also retrieves `globalThis.__COW_SERIES_ID__` and `globalThis.__COW_BUNDLE_SHA256__`.
- **Pure Aggregation & Verification**: `verifyAndAggregateReceipts(receiptsInput, options)` verifies that all 3 population receipts exist, each executed all 11 workflows for 5 samples (55 samples each, 165 total), passed all 16 gate checks, met all SLA targets, share matching series ID, bundle SHA, probe hash, and envelope facts, and calculates pooled latencies. Fails closed on any inconsistency.

### 2.2 Probe Selection in BDS Native Probe (`cow_persistence_probe.js`)
- Dynamically configures `receipt.config.populations` from `getRuntimeSelectedPopulations()`.
- Records `receipt.series_id` and `receipt.bundle_sha256` in emitted receipt JSON.
- Records exact per-population raw sample latency arrays (`full_transaction_ms`, `notification_ms`) in `receipt.sample_stats[pop]` to enable exact pooled percentile calculation.
- Executes the full engineering fixture, 2 warmup runs, and all 11 workflows (5 samples each = 55 samples) for each selected population.
- If invalid configuration or selection error is detected, fails closed immediately and reports the error in `receipt.errors` without running benchmarks.

### 2.3 Runner Modes & Staging Injection (`run_native_probe.py`)
- **New Modes**:
  - `cow16`: executes population 16 in disposable root `SCRATCH/cow16-1`
  - `cow64`: executes population 64 in disposable root `SCRATCH/cow64-1`
  - `cow256`: executes population 256 in disposable root `SCRATCH/cow256-1`
  - `cow`: preserves default all 3 populations in disposable root `SCRATCH/cow-1`
  - `cow-aggregate`: standalone verification and aggregation command requiring no Docker runtime.
- **Staging Header Injection**: In `setup()`, when staging probe code for `cow16`, `cow64`, or `cow256`, prepends an explicit staging header to `probe.js`:
  ```javascript
  globalThis.__COW_SELECTED_POPULATION__ = 16; // (or 64, 256, null for cow)
  globalThis.__COW_SERIES_ID__ = "series-qualification-20261025-split";
  globalThis.__COW_BUNDLE_SHA256__ = "<bundle_sha>";
  globalThis.__COW_CONFIG_VERSION__ = "1.0.0";
  ```
- **Host Metadata & Receipt Validation**:
  - Validates `receipt.config.populations == [expected_pop]` and `sample_count == 55` during receipt parsing.
  - Adds `seriesId`, `configVersion`, `bundleSha256`, and `selectedPopulation` to host result output files (`cow16_native_result.json`, `cow64_native_result.json`, `cow256_native_result.json`).
- **Aggregate Collector (`run_cow_aggregate`)**:
  - Validates all three result files exist, exit status is `PASS`, series IDs match, bundle SHAs match, and base level DAT SHAs match.
  - Requires explicit series selection (`expected_series_id` via CLI arg, option parameter, or `COW_SERIES_ID` env; fails closed without static default).
  - Verifies bundle file checksum against actual bundle file on disk (`cow_probe_bundle.js`), ensuring newer builds invalidate older series.
  - Rejects malformed JSON, duplicate keys, and NaN / Infinity constants.
  - Validates all 3 receipts passed with zero errors, exactly 55 finite non-negative raw samples each for transaction, notification, and tick deltas across all 11 workflows, all 16 gate checks passed, and SLA ceilings satisfied.
  - Recomputes sample statistics from raw arrays and verifies mathematical consistency against reported stats.
  - Pools all 165 samples, calculates pooled p50/p95/max/avg, and asserts pooled p95 <= 25.0ms, max <= 50.0ms, notify p95 <= 10.0ms without fake pooled zeros or estimation fallbacks.
  - Always writes current `cow_aggregate_result.json` on all paths (including exceptions, early failures, missing files), completely preventing stale PASS artifacts from remaining.
  - Preserves all raw failed receipt files and retains valid population diagnostics in aggregate output despite FAIL status.

---

## 3. Verification & Test Evidence

### 3.1 Node Qualification Unit Tests (`qualification-js`)
Expanded unit tests in `server-addons/economy/tests/qualification/cow_probe_selection_test.mjs` (23 selection & aggregation tests):
- Selection on `undefined`, `null`, `'all'`, single integers, string numbers, and array subsets.
- Rejection of invalid populations (0, -1, 32, 128, non-integers, empty arrays, mixed arrays).
- Runtime getter resolution from `globalThis`.
- Multi-population aggregation with 165 total samples and valid pooled stats.
- Fail-closed rejections for:
  - Missing population receipts (e.g. only 2 of 3 present).
  - Stale / mixed series ID mismatch across receipts.
  - Bundle SHA mismatch across receipts.
  - Probe hash mismatch across receipts.
  - Incomplete sample count (e.g. 54 samples instead of 55).
  - Failed receipt acceptance (`passed !== true`) or error presence.
  - SLA breach (transaction p95 > 25ms, transaction max > 50ms, notification p95 > 10ms).
  - Gate check failures (all 16 gate checks verified).
  - Mismatched envelope facts (stalls count, buffer slots, job slots).
  - Non-finite or negative raw sample values (NaN, Infinity, negative floats, strings).
  - Missing mandatory fields (series_id, bundle_sha256, hash, protocol, probe_version, architecture, config_version).
  - Workflow mismatches or wrong workflow counts.
  - Duplicate population receipts in input array.
  - Inconsistent reported vs recomputed percentiles.
  - Envelope fixed count breaches.
  - Explicit expectedSeriesId and expectedBundleSha mismatches.
  - Falsely certified targets_met when SLA breached.

### 3.2 Python Host Runner Unit Tests (`cow-runner-tests`)
Added 21 comprehensive Python unit tests in `server-addons/economy/tests/qualification/test_cow_runner.py`:
- `test_valid_aggregate_passes`: Valid 3-population split aggregation produces status PASS, 165 samples, and pooled stats meeting targets.
- `test_prior_pass_overwritten_on_failure`: Pre-existing PASS `cow_aggregate_result.json` is overwritten with FAIL on error; no stale PASS left.
- `test_missing_population_file_fails_closed`: Missing pop file fails closed and records error.
- `test_malformed_json_fails_closed`: Corrupt JSON syntax fails closed.
- `test_json_constants_nan_and_infinity_rejected`: NaN and Infinity literals in JSON fail closed.
- `test_duplicate_keys_in_json_rejected`: Duplicate keys in JSON fail closed.
- `test_missing_expected_series_id_fails_closed`: No series provided via arg or env fails closed without static fallback.
- `test_mismatched_series_id_across_results_fails_closed`: Divergent series IDs across populations fail closed.
- `test_stale_bundle_sha_fails_closed`: Rebuilt bundle hash on disk invalidates receipts with older bundle SHA.
- `test_level_sha_mismatch_fails_closed`: Level.dat hash mismatch fails closed.
- `test_incomplete_raw_sample_count_fails_closed`: 54 samples fails closed.
- `test_nonfinite_or_negative_sample_values_fail_closed`: Negative/non-finite samples fail closed.
- `test_sla_breach_tx_p95_fails_closed`: Transaction p95 > 25.0ms fails closed.
- `test_sla_breach_tx_max_fails_closed`: Transaction max > 50.0ms fails closed.
- `test_sla_breach_notify_p95_fails_closed`: Notification p95 > 10.0ms fails closed.
- `test_inconsistent_reported_vs_recomputed_stats_fails_closed`: Tampered percentiles fail closed against raw array recomputation.
- `test_falsely_certified_targets_met_fails_closed`: Targets met falsely claimed fails closed.
- `test_gate_check_failure_fails_closed`: Unverified gate checks fail closed.
- `test_envelope_facts_mismatch_fails_closed`: Envelope facts tampering fails closed.
- `test_workflow_mismatch_fails_closed`: Workflow list tampering fails closed.
- `test_real_native_results_preserve_fail`: Real workspace native split receipts (`split-5d01-20261025-a`) evaluated truthfully without BDS execution; SLA failures preserved (exit code 1, status FAIL, p95 126.9/124.3/135ms recorded, diagnostics populated).

### 3.3 Test Execution Results
- **Node Qualification Tests (`qualification-js`)**: 83/83 PASS (60 existing + 23 expanded tests; 1.26s).
- **Python Runner Unit Tests (`cow-runner-tests`)**: 21/21 PASS (0.08s).
- **Syntax / Smoke Checks (`cow-runner-smoke`, `smoke`)**: PASS.

---

## 4. Current Native BDS Split Status (FAIL Preserved)

The actual native BDS 3-split execution (`cow16`, `cow64`, `cow256`) completed all 165 samples (55 samples each across all 11 workflows) with 0 container or runtime errors and all 16 gate checks verified (`monetary_conservation_verified`, `dual_root_gc_verified`, etc.).
However, transaction latency ceilings were breached across all three populations:
- `cow16`: p95 = 126.9ms, max = 144ms (limits: 25ms, 50ms) -> **FAIL**
- `cow64`: p95 = 124.3ms, max = 126ms (limits: 25ms, 50ms) -> **FAIL**
- `cow256`: p95 = 135.0ms, max = 180ms (limits: 25ms, 50ms) -> **FAIL**

This FAIL status is preserved truthfully. No fake PASS or weakened targets were introduced. Optimization of the core engine paths remains under separate ownership (worker f443).

---

## 5. Operational Invariants & Preserved Limits

1. **Harness Timeout Hard Ceiling**: 120 seconds per BDS run untouched (`timeout_sec = 120`).
2. **Cumulative BDS Budget**: 1800-second automated cap untouched; shared budget usage preserved.
3. **Global Exclusive BDS Lock**: `harness.GlobalBDSLock()` untouched; no concurrent sessions.
4. **Transaction Latency & Envelope Ceilings**:
   - `full_transaction_p95_ms <= 25.0`
   - `full_transaction_max_ms <= 50.0`
   - `notification_p95_ms <= 10.0`
   - `meta_under_30k_ceiling` (< 30,000 bytes)
   - 20 stalls, 3240 buffer slots, 1080 job slots, 162-slot return manifest segmentation.
5. **No Invented Pass**: Worker did not execute Docker or BDS servers. Split native qualification runs remain pending for coordinator execution.
