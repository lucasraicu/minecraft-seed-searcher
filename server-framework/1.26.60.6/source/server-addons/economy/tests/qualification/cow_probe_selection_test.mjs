/**
 * Node Qualification Tests for COW Probe Selection, Strict Allowlist, and Multi-Population Aggregation
 * Validates:
 * 1. Population selection pure function: default [16, 64, 256], single 16/64/256, array subsets
 * 2. Strict allowlist validation and fail-closed rejections on invalid values / types
 * 3. Runtime getters reading globalThis injected staging configuration
 * 4. Aggregated collector verification of 3 split receipts:
 *    - Exactly 55 samples per population (165 total samples across 11 workflows)
 *    - Matching probe hash, configuration, series ID, bundle SHA, envelope facts
 *    - Pooled latency percentiles calculation (p95 <= 25ms, max <= 50ms, notify <= 10ms)
 *    - Fail-closed behavior on missing, stale, mixed, incomplete, or failed receipts (no false all-pass)
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ALLOWED_POPULATIONS,
  DEFAULT_POPULATIONS,
  PROBE_VERSION,
  CONFIG_VERSION,
  WORKFLOWS_COUNT,
  SAMPLES_PER_WORKFLOW,
  TOTAL_SAMPLES_PER_POP,
  TOTAL_SAMPLES_ALL_POPS,
  isValidPopulation,
  resolveSelectedPopulations,
  getRuntimeSelectedPopulations,
  getRuntimeSeriesId,
  getRuntimeBundleSha,
  verifyAndAggregateReceipts,
  REQUIRED_RECEIPT_CHECKS,
} from '../../tools/qualification/cow/probe_selection.mjs';

import {
  calculatePercentiles,
} from '../../tools/qualification/persistence_envelope.mjs';

import {
  COW_CONSTANTS,
  PERSISTENCE_CEILINGS,
} from '../../tools/qualification/cow/constants.mjs';

import {
  WORKFLOW_NAMES,
} from '../../tools/qualification/cow/workflows.mjs';

test('Population selection: default preserved on undefined, null, or "all"', () => {
  assert.deepEqual(resolveSelectedPopulations(undefined), [16, 64, 256]);
  assert.deepEqual(resolveSelectedPopulations(null), [16, 64, 256]);
  assert.deepEqual(resolveSelectedPopulations('all'), [16, 64, 256]);
  assert.deepEqual(resolveSelectedPopulations('ALL'), [16, 64, 256]);
  assert.deepEqual(resolveSelectedPopulations('  all  '), [16, 64, 256]);
});

test('Population selection: individual allowed populations resolved as number, string, and array', () => {
  assert.deepEqual(resolveSelectedPopulations(16), [16]);
  assert.deepEqual(resolveSelectedPopulations(64), [64]);
  assert.deepEqual(resolveSelectedPopulations(256), [256]);

  assert.deepEqual(resolveSelectedPopulations('16'), [16]);
  assert.deepEqual(resolveSelectedPopulations('64'), [64]);
  assert.deepEqual(resolveSelectedPopulations('256'), [256]);

  assert.deepEqual(resolveSelectedPopulations([16]), [16]);
  assert.deepEqual(resolveSelectedPopulations([64]), [64]);
  assert.deepEqual(resolveSelectedPopulations([256]), [256]);
  assert.deepEqual(resolveSelectedPopulations([16, 64, 256]), [16, 64, 256]);
});

test('Population selection: arrays are sorted and deduplicated', () => {
  assert.deepEqual(resolveSelectedPopulations([256, 16]), [16, 256]);
  assert.deepEqual(resolveSelectedPopulations([64, 16, 256]), [16, 64, 256]);
  assert.deepEqual(resolveSelectedPopulations([16, 16, 64]), [16, 64]);
  assert.deepEqual(resolveSelectedPopulations(['256', 16]), [16, 256]);
});

test('Population selection: strict allowlist fails closed on unrecognized populations', () => {
  const badPopulations = [
    0, -1, 1, 8, 32, 100, 128, 512, 1024,
    '32', 'foo', '', ' ', '16.5', 16.5,
    true, false, {}, { pop: 16 }, () => 16,
  ];

  for (const bad of badPopulations) {
    assert.throws(
      () => resolveSelectedPopulations(bad),
      /Invalid population selection/,
      `Must throw on bad population: ${JSON.stringify(bad)}`
    );
  }

  // Empty array must throw
  assert.throws(
    () => resolveSelectedPopulations([]),
    /Population selection array cannot be empty/
  );

  // Array with even one invalid element must throw
  assert.throws(
    () => resolveSelectedPopulations([16, 32]),
    /Invalid population selection item/
  );
  assert.throws(
    () => resolveSelectedPopulations([16, 'invalid']),
    /Invalid population selection item/
  );
});

test('Runtime getters read globalThis injected configuration', () => {
  const origSelected = globalThis.__COW_SELECTED_POPULATION__;
  const origSeries = globalThis.__COW_SERIES_ID__;
  const origBundle = globalThis.__COW_BUNDLE_SHA256__;

  try {
    delete globalThis.__COW_SELECTED_POPULATION__;
    delete globalThis.__COW_SERIES_ID__;
    delete globalThis.__COW_BUNDLE_SHA256__;

    // Defaults when not set
    assert.deepEqual(getRuntimeSelectedPopulations(), [16, 64, 256]);
    assert.equal(getRuntimeSeriesId(), null);
    assert.equal(getRuntimeBundleSha(), null);

    // Injected pop 16
    globalThis.__COW_SELECTED_POPULATION__ = 16;
    globalThis.__COW_SERIES_ID__ = 'series-test-001';
    globalThis.__COW_BUNDLE_SHA256__ = 'sha256-dummy-bundle-hash';
    assert.deepEqual(getRuntimeSelectedPopulations(), [16]);
    assert.equal(getRuntimeSeriesId(), 'series-test-001');
    assert.equal(getRuntimeBundleSha(), 'sha256-dummy-bundle-hash');

    // Injected pop 64
    globalThis.__COW_SELECTED_POPULATION__ = 64;
    assert.deepEqual(getRuntimeSelectedPopulations(), [64]);

    // Injected pop 256
    globalThis.__COW_SELECTED_POPULATION__ = 256;
    assert.deepEqual(getRuntimeSelectedPopulations(), [256]);

    // Injected invalid pop throws
    globalThis.__COW_SELECTED_POPULATION__ = 99;
    assert.throws(() => getRuntimeSelectedPopulations(), /Invalid population selection/);
  } finally {
    globalThis.__COW_SELECTED_POPULATION__ = origSelected;
    globalThis.__COW_SERIES_ID__ = origSeries;
    globalThis.__COW_BUNDLE_SHA256__ = origBundle;
  }
});

function createMockReceipt(pop, overrides = {}) {
  const fullTxSamples = Array.from({ length: 55 }, (_, i) => 2.0 + (i % 10) * 0.5); // 2.0 to 6.5 ms, p95 ~6.2ms <= 25ms, max 6.5ms <= 50ms
  const notifySamples = Array.from({ length: 55 }, (_, i) => 0.5 + (i % 5) * 0.2); // 0.5 to 1.3 ms, p95 ~1.3ms <= 10ms

  const checks = {};
  for (const c of REQUIRED_RECEIPT_CHECKS) {
    checks[c] = true;
  }

  const fullTx = calculatePercentiles(fullTxSamples);
  const notify = calculatePercentiles(notifySamples);

  const receipt = {
    protocol: 'stage0_cow_persistence_qualification',
    probe_version: PROBE_VERSION,
    architecture: 'copy_on_write_hierarchical_engine',
    timestamp: '2026-10-25T18:00:00.000Z',
    series_id: 'series-qualification-20261025-split',
    bundle_sha256: 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
    config: {
      populations: [pop],
      workflows: WORKFLOW_NAMES,
      samples_per_workflow: 5,
      total_samples_per_pop: 55,
      total_samples: 55,
      warmup_runs: 2,
      ceilings: PERSISTENCE_CEILINGS,
      cow_constants: COW_CONSTANTS,
      series_id: 'series-qualification-20261025-split',
      config_version: CONFIG_VERSION,
    },
    envelope_facts: {
      stalls_count: 20,
      buffer_slots_count: 3240,
      job_slots_count: 1080,
      lifecycles_count: 1000,
      ops_count: 1000,
      recoveries_count: 1000,
      tickets_count: 1280,
      claims_count: 128,
      history_rounds_count: 50,
      receipts_per_account: 20,
      zero_job_slot_overflow: true,
      balanced_funds_zero_arbitrary_pad: true,
    },
    hash: '811c9dc59e3779b9',
    checks,
    targets: {
      full_transaction_p95_ms: COW_CONSTANTS.TARGET_TX_P95_MS,
      full_transaction_max_ms: COW_CONSTANTS.TARGET_TX_MAX_MS,
      notification_p95_ms: COW_CONSTANTS.TARGET_NOTIFICATION_P95_MS,
      zero_watchdog_timeouts: true,
    },
    global_max_tx_ms: fullTx.max,
    sample_stats: {
      [pop.toString()]: {
        population: pop,
        sample_count: 55,
        full_transaction_ms: fullTxSamples,
        full_transaction: fullTx,
        intent_commit: { count: 55, p95: 3.0 },
        final_commit: { count: 55, p95: 3.0 },
        notification_ms: notifySamples,
        notification: notify,
        writes_count: { count: 55, avg: 15 },
        bytes_written: { count: 55, avg: 2500 },
        tick_duration: { count: 55, p95: 1.0 },
        tick_deltas: Array(55).fill(1),
        targets_met: true,
      },
    },
    phase_breakdowns: {
      [pop.toString()]: {
        draft_p50: 0.5,
        intent_tree_p50: 1.0,
        final_tree_p50: 1.0,
        notification_p50: 0.9,
      },
    },
    passed: true,
    errors: [],
  };

  return JSON.parse(JSON.stringify({ ...receipt, ...overrides }));
}

test('Multi-population aggregation: valid 3 split receipts produce 165 total samples and passed=true', () => {
  const r16 = createMockReceipt(16);
  const r64 = createMockReceipt(64);
  const r256 = createMockReceipt(256);

  const agg = verifyAndAggregateReceipts([r16, r64, r256]);
  assert.equal(agg.passed, true);
  assert.equal(agg.status, 'PASS');
  assert.equal(agg.errors.length, 0);
  assert.equal(agg.total_samples, 165);
  assert.deepEqual(agg.populations, [16, 64, 256]);

  // Verify all 16 checks are true
  for (const c of REQUIRED_RECEIPT_CHECKS) {
    assert.equal(agg.checks[c], true, `Check ${c} must be true`);
  }

  // Verify pooled stats
  assert.ok(agg.sample_stats.pooled);
  assert.equal(agg.sample_stats.pooled.sample_count, 165);
  assert.ok(agg.sample_stats.pooled.full_transaction.p95 <= 25.0);
  assert.ok(agg.sample_stats.pooled.full_transaction.max <= 50.0);
  assert.ok(agg.sample_stats.pooled.notification.p95 <= 10.0);
  assert.equal(agg.sample_stats.pooled.targets_met, true);

  // Verify per-population stats intact
  assert.equal(agg.sample_stats['16'].sample_count, 55);
  assert.equal(agg.sample_stats['64'].sample_count, 55);
  assert.equal(agg.sample_stats['256'].sample_count, 55);
});

test('Multi-population aggregation: fails closed on missing population receipt', () => {
  const r16 = createMockReceipt(16);
  const r64 = createMockReceipt(64);

  // Missing pop 256
  const agg = verifyAndAggregateReceipts([r16, r64]);
  assert.equal(agg.passed, false);
  assert.equal(agg.status, 'FAIL');
  assert.ok(agg.errors.some(e => e.includes('missing_population_receipt_256')));
});

test('Multi-population aggregation: fails closed on series ID mismatch (stale / mixed receipts)', () => {
  const r16 = createMockReceipt(16, { series_id: 'series-A' });
  const r64 = createMockReceipt(64, { series_id: 'series-A' });
  const r256 = createMockReceipt(256, { series_id: 'series-B' }); // Mismatched series!

  const agg = verifyAndAggregateReceipts([r16, r64, r256]);
  assert.equal(agg.passed, false);
  assert.equal(agg.status, 'FAIL');
  assert.ok(agg.errors.some(e => e.includes('series_id_mismatch')));
});

test('Multi-population aggregation: fails closed on bundle SHA mismatch', () => {
  const r16 = createMockReceipt(16, { bundle_sha256: 'sha-original' });
  const r64 = createMockReceipt(64, { bundle_sha256: 'sha-original' });
  const r256 = createMockReceipt(256, { bundle_sha256: 'sha-modified' }); // Mismatched SHA!

  const agg = verifyAndAggregateReceipts([r16, r64, r256]);
  assert.equal(agg.passed, false);
  assert.equal(agg.status, 'FAIL');
  assert.ok(agg.errors.some(e => e.includes('bundle_sha_mismatch')));
});

test('Multi-population aggregation: fails closed on probe hash mismatch', () => {
  const r16 = createMockReceipt(16, { hash: 'hash1' });
  const r64 = createMockReceipt(64, { hash: 'hash1' });
  const r256 = createMockReceipt(256, { hash: 'hash2' }); // Mismatched probe hash!

  const agg = verifyAndAggregateReceipts([r16, r64, r256]);
  assert.equal(agg.passed, false);
  assert.equal(agg.status, 'FAIL');
  assert.ok(agg.errors.some(e => e.includes('probe_hash_mismatch')));
});

test('Multi-population aggregation: fails closed on incomplete sample count (e.g. 54 samples)', () => {
  const r16 = createMockReceipt(16);
  const r64 = createMockReceipt(64);
  const r256 = createMockReceipt(256);

  // Alter sample count for pop 256
  r256.sample_stats['256'].sample_count = 54;
  r256.sample_stats['256'].full_transaction_ms.pop();

  const agg = verifyAndAggregateReceipts([r16, r64, r256]);
  assert.equal(agg.passed, false);
  assert.equal(agg.status, 'FAIL');
  assert.ok(agg.errors.some(e => e.includes('invalid_sample_count_pop_256')));
});

test('Multi-population aggregation: fails closed on receipt acceptance failure or error present', () => {
  const r16 = createMockReceipt(16);
  const r64 = createMockReceipt(64, { passed: false }); // Explicitly failed receipt
  const r256 = createMockReceipt(256, { errors: ['some_native_leveldb_error'] });

  const agg = verifyAndAggregateReceipts([r16, r64, r256]);
  assert.equal(agg.passed, false);
  assert.equal(agg.status, 'FAIL');
  assert.ok(agg.errors.some(e => e.includes('receipt_acceptance_failed_pop_64')));
  assert.ok(agg.errors.some(e => e.includes('receipt_errors_present_pop_256')));
});

test('Multi-population aggregation: fails closed on SLA breach (p95 > 25ms, max > 50ms, notify > 10ms)', () => {
  // Test p95 > 25ms
  {
    const r16 = createMockReceipt(16);
    const r64 = createMockReceipt(64);
    const r256 = createMockReceipt(256);
    r256.sample_stats['256'].full_transaction.p95 = 26.5; // Exceeds 25ms ceiling!

    const agg = verifyAndAggregateReceipts([r16, r64, r256]);
    assert.equal(agg.passed, false);
    assert.ok(agg.errors.some(e => e.includes('tx_p95_exceeded_pop_256')));
  }

  // Test max > 50ms
  {
    const r16 = createMockReceipt(16);
    const r64 = createMockReceipt(64);
    const r256 = createMockReceipt(256);
    r16.sample_stats['16'].full_transaction.max = 51.2; // Exceeds 50ms max!

    const agg = verifyAndAggregateReceipts([r16, r64, r256]);
    assert.equal(agg.passed, false);
    assert.ok(agg.errors.some(e => e.includes('tx_max_exceeded_pop_16')));
  }

  // Test notification p95 > 10ms
  {
    const r16 = createMockReceipt(16);
    const r64 = createMockReceipt(64);
    const r256 = createMockReceipt(256);
    r64.sample_stats['64'].notification.p95 = 11.0; // Exceeds 10ms notification ceiling!

    const agg = verifyAndAggregateReceipts([r16, r64, r256]);
    assert.equal(agg.passed, false);
    assert.ok(agg.errors.some(e => e.includes('notify_p95_exceeded_pop_64')));
  }
});

test('Multi-population aggregation: fails closed on failed gate check (e.g. monetary conservation)', () => {
  const r16 = createMockReceipt(16);
  const r64 = createMockReceipt(64);
  const r256 = createMockReceipt(256);

  // Set monetary_conservation_verified = false on pop 64
  r64.checks.monetary_conservation_verified = false;

  const agg = verifyAndAggregateReceipts([r16, r64, r256]);
  assert.equal(agg.passed, false);
  assert.equal(agg.checks.monetary_conservation_verified, false);
  assert.ok(agg.errors.some(e => e.includes('gate_check_failed_pop_64_monetary_conservation_verified')));
});

test('Multi-population aggregation: fails closed on envelope facts mismatch across receipts', () => {
  const r16 = createMockReceipt(16);
  const r64 = createMockReceipt(64);
  const r256 = createMockReceipt(256);

  // Tamper with envelope fact on pop 256
  r256.envelope_facts.stalls_count = 19; // Expected 20

  const agg = verifyAndAggregateReceipts([r16, r64, r256]);
  assert.equal(agg.passed, false);
  assert.ok(agg.errors.some(e => e.includes('envelope_facts_mismatch_across_populations')));
});

test('Multi-population aggregation: fails closed on non-finite or negative raw samples', () => {
  // Test negative sample
  {
    const r16 = createMockReceipt(16);
    const r64 = createMockReceipt(64);
    const r256 = createMockReceipt(256);
    r16.sample_stats['16'].full_transaction_ms[10] = -1.5;

    const agg = verifyAndAggregateReceipts([r16, r64, r256]);
    assert.equal(agg.passed, false);
    assert.ok(agg.errors.some(e => e.includes('invalid_sample_in_full_transaction_ms_pop_16')));
  }

  // Test NaN sample
  {
    const r16 = createMockReceipt(16);
    const r64 = createMockReceipt(64);
    const r256 = createMockReceipt(256);
    r64.sample_stats['64'].full_transaction_ms[5] = NaN;

    const agg = verifyAndAggregateReceipts([r16, r64, r256]);
    assert.equal(agg.passed, false);
    assert.ok(agg.errors.some(e => e.includes('invalid_sample_in_full_transaction_ms_pop_64')));
  }

  // Test Infinity sample
  {
    const r16 = createMockReceipt(16);
    const r64 = createMockReceipt(64);
    const r256 = createMockReceipt(256);
    r256.sample_stats['256'].notification_ms[3] = Infinity;

    const agg = verifyAndAggregateReceipts([r16, r64, r256]);
    assert.equal(agg.passed, false);
    assert.ok(agg.errors.some(e => e.includes('invalid_sample_in_notification_ms_pop_256')));
  }

  // Test non-numeric string sample
  {
    const r16 = createMockReceipt(16);
    const r64 = createMockReceipt(64);
    const r256 = createMockReceipt(256);
    r16.sample_stats['16'].tick_deltas[2] = 'bad_tick';

    const agg = verifyAndAggregateReceipts([r16, r64, r256]);
    assert.equal(agg.passed, false);
    assert.ok(agg.errors.some(e => e.includes('invalid_sample_in_tick_deltas_pop_16')));
  }
});

test('Multi-population aggregation: fails closed on missing mandatory receipt fields', () => {
  // Missing series_id
  {
    const r16 = createMockReceipt(16, { series_id: '' });
    const r64 = createMockReceipt(64);
    const r256 = createMockReceipt(256);
    const agg = verifyAndAggregateReceipts([r16, r64, r256]);
    assert.equal(agg.passed, false);
    assert.ok(agg.errors.some(e => e.includes('missing_series_id_pop_16')));
  }

  // Missing bundle_sha256
  {
    const r16 = createMockReceipt(16);
    const r64 = createMockReceipt(64, { bundle_sha256: null });
    const r256 = createMockReceipt(256);
    const agg = verifyAndAggregateReceipts([r16, r64, r256]);
    assert.equal(agg.passed, false);
    assert.ok(agg.errors.some(e => e.includes('missing_bundle_sha_pop_64')));
  }

  // Missing probe hash
  {
    const r16 = createMockReceipt(16);
    const r64 = createMockReceipt(64);
    const r256 = createMockReceipt(256, { hash: '' });
    const agg = verifyAndAggregateReceipts([r16, r64, r256]);
    assert.equal(agg.passed, false);
    assert.ok(agg.errors.some(e => e.includes('missing_probe_hash_pop_256')));
  }

  // Protocol mismatch
  {
    const r16 = createMockReceipt(16, { protocol: 'stage1_persistence' });
    const r64 = createMockReceipt(64);
    const r256 = createMockReceipt(256);
    const agg = verifyAndAggregateReceipts([r16, r64, r256]);
    assert.equal(agg.passed, false);
    assert.ok(agg.errors.some(e => e.includes('protocol_mismatch_pop_16')));
  }
});

test('Multi-population aggregation: fails closed on workflow mismatch or wrong workflow count', () => {
  const r16 = createMockReceipt(16);
  const r64 = createMockReceipt(64);
  const r256 = createMockReceipt(256);

  // Alter workflows on pop 64
  r64.config.workflows = ['deposit', 'withdraw']; // only 2 workflows instead of 11

  const agg = verifyAndAggregateReceipts([r16, r64, r256]);
  assert.equal(agg.passed, false);
  assert.ok(agg.errors.some(e => e.includes('workflows_mismatch_pop_64')));
});

test('Multi-population aggregation: fails closed on duplicate population in receipts array', () => {
  const r16a = createMockReceipt(16);
  const r16b = createMockReceipt(16);
  const r64 = createMockReceipt(64);

  const agg = verifyAndAggregateReceipts([r16a, r16b, r64]);
  assert.equal(agg.passed, false);
  assert.ok(agg.errors.some(e => e.includes('duplicate_receipt_for_population_16')));
});

test('Multi-population aggregation: fails closed on inconsistent reported vs recomputed percentiles', () => {
  const r16 = createMockReceipt(16);
  const r64 = createMockReceipt(64);
  const r256 = createMockReceipt(256);

  // Tamper reported p95 without touching raw samples
  r16.sample_stats['16'].full_transaction.p95 = 12.0;

  const agg = verifyAndAggregateReceipts([r16, r64, r256]);
  assert.equal(agg.passed, false);
  assert.ok(agg.errors.some(e => e.includes('tx_p95_inconsistent_pop_16')));
});

test('Multi-population aggregation: fails closed on envelope fixed count breach', () => {
  const r16 = createMockReceipt(16);
  const r64 = createMockReceipt(64);
  const r256 = createMockReceipt(256);

  r16.envelope_facts.buffer_slots_count = 3241; // Ceiling is 3240

  const agg = verifyAndAggregateReceipts([r16, r64, r256]);
  assert.equal(agg.passed, false);
  assert.ok(agg.errors.some(e => e.includes('envelope_buffer_slots_count_mismatch_pop_16')));
});

test('Multi-population aggregation: fails closed on explicit expectedSeriesId or expectedBundleSha mismatch', () => {
  const r16 = createMockReceipt(16);
  const r64 = createMockReceipt(64);
  const r256 = createMockReceipt(256);

  // Mismatched expectedSeriesId
  const agg1 = verifyAndAggregateReceipts([r16, r64, r256], {
    expectedSeriesId: 'different-series-expected',
  });
  assert.equal(agg1.passed, false);
  assert.ok(agg1.errors.some(e => e.includes('series_id_mismatch_expected')));

  // Mismatched expectedBundleSha
  const agg2 = verifyAndAggregateReceipts([r16, r64, r256], {
    expectedBundleSha: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  });
  assert.equal(agg2.passed, false);
  assert.ok(agg2.errors.some(e => e.includes('bundle_sha_mismatch_expected')));
});

test('Multi-population aggregation: fails closed on falsely certified targets_met', () => {
  const r16 = createMockReceipt(16);
  const r64 = createMockReceipt(64);
  const r256 = createMockReceipt(256);

  // Breach p95 ceiling but leave targets_met: true
  r16.sample_stats['16'].full_transaction_ms = Array.from({ length: 55 }, () => 30.0);
  r16.sample_stats['16'].full_transaction = calculatePercentiles(r16.sample_stats['16'].full_transaction_ms);
  r16.sample_stats['16'].targets_met = true; // Falsely certified!

  const agg = verifyAndAggregateReceipts([r16, r64, r256]);
  assert.equal(agg.passed, false);
  assert.ok(agg.errors.some(e => e.includes('targets_met_falsely_reported_true_pop_16')));
});
