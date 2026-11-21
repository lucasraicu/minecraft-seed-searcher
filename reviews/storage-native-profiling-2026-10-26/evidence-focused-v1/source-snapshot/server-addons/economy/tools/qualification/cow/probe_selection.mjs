/**
 * Central Bank & Player Economy - COW Probe Selection & Config Module
 * Provides pure functions for population selection, strict allowlist validation,
 * receipt aggregation, and fail-closed verification.
 * Zero Minecraft-specific imports: safe for both Node qualification tests and Bedrock runtime.
 */

import {
  calculatePercentiles,
  computeChecksum,
} from '../persistence_envelope.mjs';

import {
  COW_CONSTANTS,
  PERSISTENCE_CEILINGS,
} from './constants.mjs';

import {
  WORKFLOW_NAMES,
} from './workflows.mjs';

export const ALLOWED_POPULATIONS = Object.freeze([16, 64, 256]);
export const DEFAULT_POPULATIONS = Object.freeze([16, 64, 256]);
export const PROBE_VERSION = "2.1.0";
export const CONFIG_VERSION = "1.0.0";
export const WORKFLOWS_COUNT = 11;
export const SAMPLES_PER_WORKFLOW = 5;
export const TOTAL_SAMPLES_PER_POP = WORKFLOWS_COUNT * SAMPLES_PER_WORKFLOW; // 55
export const TOTAL_SAMPLES_ALL_POPS = ALLOWED_POPULATIONS.length * TOTAL_SAMPLES_PER_POP; // 165

/**
 * Validates whether a single value is an integer population on the strict allowlist.
 * @param {any} pop
 * @returns {boolean}
 */
export function isValidPopulation(pop) {
  return typeof pop === 'number' && Number.isInteger(pop) && ALLOWED_POPULATIONS.includes(pop);
}

/**
 * Resolves raw population selection input into an array of allowed populations.
 * Preserves default [16, 64, 256] when input is undefined, null, or 'all'.
 * Throws fail-closed Error on any unrecognized value, negative number, or empty array.
 * @param {any} input
 * @returns {number[]}
 */
export function resolveSelectedPopulations(input) {
  if (input === undefined || input === null) {
    return [...DEFAULT_POPULATIONS];
  }
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (trimmed.toLowerCase() === 'all') {
      return [...DEFAULT_POPULATIONS];
    }
    const num = Number(trimmed);
    if (isValidPopulation(num)) {
      return [num];
    }
    throw new Error(
      `Invalid population selection: "${input}". Allowed populations are ${ALLOWED_POPULATIONS.join(', ')} or "all".`
    );
  }
  if (typeof input === 'number') {
    if (isValidPopulation(input)) {
      return [input];
    }
    throw new Error(
      `Invalid population selection: ${input}. Allowed populations are ${ALLOWED_POPULATIONS.join(', ')}.`
    );
  }
  if (Array.isArray(input)) {
    if (input.length === 0) {
      throw new Error('Population selection array cannot be empty.');
    }
    const validated = [];
    for (const item of input) {
      const num = typeof item === 'string' ? Number(item.trim()) : item;
      if (!isValidPopulation(num)) {
        throw new Error(
          `Invalid population selection item: ${JSON.stringify(item)}. Allowed populations are ${ALLOWED_POPULATIONS.join(', ')}.`
        );
      }
      validated.push(num);
    }
    const unique = [...new Set(validated)].sort((a, b) => a - b);
    return unique;
  }
  throw new Error(
    `Invalid population selection type: ${typeof input}. Must be number, string, or array of allowed populations.`
  );
}

/**
 * Reads injected staging global constant for selected population.
 * Falls back safely to all 3 populations if not injected.
 * @returns {number[]}
 */
export function getRuntimeSelectedPopulations() {
  const injected = (typeof globalThis !== 'undefined')
    ? (globalThis.__COW_SELECTED_POPULATION__ ?? globalThis.COW_SELECTED_POPULATION)
    : undefined;
  return resolveSelectedPopulations(injected);
}

/**
 * Reads injected staging global series ID.
 * @returns {string | null}
 */
export function getRuntimeSeriesId() {
  return (typeof globalThis !== 'undefined')
    ? (globalThis.__COW_SERIES_ID__ ?? globalThis.COW_SERIES_ID ?? null)
    : null;
}

/**
 * Reads injected staging bundle SHA-256.
 * @returns {string | null}
 */
export function getRuntimeBundleSha() {
  return (typeof globalThis !== 'undefined')
    ? (globalThis.__COW_BUNDLE_SHA256__ ?? globalThis.COW_BUNDLE_SHA256 ?? null)
    : null;
}

/**
 * Verified list of required checks that must all be true in each population receipt.
 */
export const REQUIRED_RECEIPT_CHECKS = Object.freeze([
  'unicode_byte_checks',
  'descriptor_checksums_verified',
  'dynamic_property_readback_verified',
  'meta_under_30k_ceiling',
  'hierarchical_tree_verified',
  'large_record_segmentation_verified',
  'cow_path_copying_verified',
  'dual_root_gc_verified',
  'receipt_ring_resolution_verified',
  'monetary_conservation_verified',
  'intent_and_final_commits_verified',
  'staged_setup_no_watchdog',
  'incremental_async_boot_verified',
  'all_10_workflows_executed',
  'all_workflows_executed',
  'ticket_negative_acceptance_verified',
]);

/**
 * Pure verification and aggregation function for split qualification receipts.
 * Takes receipts for populations 16, 64, 256, verifies exact 55 samples each,
 * matching hash, config, envelope facts, gates, errors, and pooled percentiles.
 * Fails closed on any missing, stale, mixed, incomplete, or failed receipt.
 * @param {Array<object> | Record<string, object>} receiptsInput
 * @param {object} [options]
 * @param {string} [options.expectedSeriesId]
 * @param {string} [options.expectedBundleSha]
 * @param {boolean} [options.requireMatchingSeriesId=true]
 * @returns {object} Aggregated composite receipt
 */
export function verifyAndAggregateReceipts(receiptsInput, options = {}) {
  const errors = [];
  const receiptMap = new Map();

  if (Array.isArray(receiptsInput)) {
    for (const r of receiptsInput) {
      if (!r || typeof r !== 'object') {
        errors.push('malformed_receipt_not_object');
        continue;
      }
      const pops = r.config?.populations;
      if (Array.isArray(pops) && pops.length === 1 && ALLOWED_POPULATIONS.includes(pops[0])) {
        if (receiptMap.has(pops[0])) {
          errors.push(`duplicate_receipt_for_population_${pops[0]}`);
        }
        receiptMap.set(pops[0], r);
      } else if (Array.isArray(pops) && pops.length > 1) {
        errors.push(`composite_receipt_not_split: found populations [${pops.join(', ')}]`);
      } else {
        errors.push('unrecognized_or_missing_population_config');
      }
    }
  } else if (receiptsInput && typeof receiptsInput === 'object') {
    for (const [k, v] of Object.entries(receiptsInput)) {
      const popNum = Number(k);
      if (ALLOWED_POPULATIONS.includes(popNum) && v && typeof v === 'object') {
        receiptMap.set(popNum, v);
      }
    }
  } else {
    return {
      protocol: 'stage0_cow_persistence_qualification',
      probe_version: PROBE_VERSION,
      status: 'FAIL',
      passed: false,
      errors: ['invalid_receipts_input'],
    };
  }

  // 1. Verify all 3 populations present
  for (const pop of ALLOWED_POPULATIONS) {
    if (!receiptMap.has(pop)) {
      errors.push(`missing_population_receipt_${pop}`);
    }
  }

  const r16 = receiptMap.get(16);
  const r64 = receiptMap.get(64);
  const r256 = receiptMap.get(256);

  // 2. Per-receipt correctness checks
  for (const pop of ALLOWED_POPULATIONS) {
    const r = receiptMap.get(pop);
    if (!r) continue;

    if (r.passed !== true) {
      errors.push(`receipt_acceptance_failed_pop_${pop}`);
    }
    if (!Array.isArray(r.errors) || r.errors.length > 0) {
      errors.push(`receipt_errors_present_pop_${pop}: ${Array.isArray(r.errors) ? r.errors.join('; ') : 'not an array'}`);
    }
    if (r.protocol !== 'stage0_cow_persistence_qualification') {
      errors.push(`protocol_mismatch_pop_${pop}: ${r.protocol}`);
    }
    if (r.probe_version !== PROBE_VERSION) {
      errors.push(`probe_version_mismatch_pop_${pop}: ${r.probe_version}`);
    }
    if (r.architecture !== 'copy_on_write_hierarchical_engine') {
      errors.push(`architecture_mismatch_pop_${pop}: ${r.architecture}`);
    }
    const cfg = r.config || {};
    if (typeof r.series_id !== 'string' || r.series_id.trim().length === 0) {
      errors.push(`missing_series_id_pop_${pop}`);
    } else if (typeof cfg.series_id === 'string' && cfg.series_id !== r.series_id) {
      errors.push(`config_series_id_mismatch_pop_${pop}: config=${cfg.series_id}, receipt=${r.series_id}`);
    }
    if (typeof r.bundle_sha256 !== 'string' || r.bundle_sha256.trim().length === 0) {
      errors.push(`missing_bundle_sha_pop_${pop}`);
    }
    if (typeof r.hash !== 'string' || r.hash.trim().length === 0) {
      errors.push(`missing_probe_hash_pop_${pop}`);
    }

    if (cfg.config_version !== CONFIG_VERSION) {
      errors.push(`config_version_mismatch_pop_${pop}: ${cfg.config_version}`);
    }
    if (cfg.samples_per_workflow !== SAMPLES_PER_WORKFLOW) {
      errors.push(`samples_per_workflow_mismatch_pop_${pop}: ${cfg.samples_per_workflow}`);
    }
    if (cfg.total_samples_per_pop !== TOTAL_SAMPLES_PER_POP) {
      errors.push(`total_samples_per_pop_mismatch_pop_${pop}: ${cfg.total_samples_per_pop}`);
    }
    if (cfg.total_samples !== TOTAL_SAMPLES_PER_POP) {
      errors.push(`total_samples_mismatch_pop_${pop}: ${cfg.total_samples}`);
    }
    if (cfg.warmup_runs !== 2) {
      errors.push(`warmup_runs_mismatch_pop_${pop}: ${cfg.warmup_runs}`);
    }
    if (
      !Array.isArray(cfg.workflows) ||
      cfg.workflows.length !== WORKFLOW_NAMES.length ||
      !cfg.workflows.every((w, i) => w === WORKFLOW_NAMES[i])
    ) {
      errors.push(`workflows_mismatch_pop_${pop}`);
    }

    // Shared envelope facts
    const ef = r.envelope_facts || {};
    if (ef.stalls_count !== 20) errors.push(`envelope_stalls_count_mismatch_pop_${pop}: ${ef.stalls_count}`);
    if (ef.buffer_slots_count !== 3240) errors.push(`envelope_buffer_slots_count_mismatch_pop_${pop}: ${ef.buffer_slots_count}`);
    if (ef.job_slots_count !== 1080) errors.push(`envelope_job_slots_count_mismatch_pop_${pop}: ${ef.job_slots_count}`);
    if (ef.lifecycles_count !== 1000) errors.push(`envelope_lifecycles_count_mismatch_pop_${pop}: ${ef.lifecycles_count}`);
    if (ef.ops_count !== 1000) errors.push(`envelope_ops_count_mismatch_pop_${pop}: ${ef.ops_count}`);
    if (ef.recoveries_count !== 1000) errors.push(`envelope_recoveries_count_mismatch_pop_${pop}: ${ef.recoveries_count}`);
    if (ef.tickets_count !== 1280) errors.push(`envelope_tickets_count_mismatch_pop_${pop}: ${ef.tickets_count}`);
    if (ef.claims_count !== 128) errors.push(`envelope_claims_count_mismatch_pop_${pop}: ${ef.claims_count}`);
    if (ef.history_rounds_count !== 50) errors.push(`envelope_history_rounds_count_mismatch_pop_${pop}: ${ef.history_rounds_count}`);
    if (ef.receipts_per_account !== 20) errors.push(`envelope_receipts_per_account_mismatch_pop_${pop}: ${ef.receipts_per_account}`);
    if (ef.zero_job_slot_overflow !== true) errors.push(`envelope_zero_job_slot_overflow_mismatch_pop_${pop}`);
    if (ef.balanced_funds_zero_arbitrary_pad !== true) errors.push(`envelope_balanced_funds_zero_arbitrary_pad_mismatch_pop_${pop}`);

    const stats = r.sample_stats?.[pop.toString()];
    if (!stats || typeof stats !== 'object') {
      errors.push(`missing_sample_stats_pop_${pop}`);
    } else {
      if (stats.sample_count !== TOTAL_SAMPLES_PER_POP) {
        errors.push(`invalid_sample_count_pop_${pop}: expected ${TOTAL_SAMPLES_PER_POP}, got ${stats.sample_count}`);
      }

      // Raw full transaction samples
      if (!Array.isArray(stats.full_transaction_ms) || stats.full_transaction_ms.length !== TOTAL_SAMPLES_PER_POP) {
        errors.push(`missing_or_incomplete_full_transaction_ms_pop_${pop}`);
      } else {
        const hasBadTx = stats.full_transaction_ms.some(x => typeof x !== 'number' || !Number.isFinite(x) || x < 0);
        if (hasBadTx) {
          errors.push(`invalid_sample_in_full_transaction_ms_pop_${pop}`);
        } else {
          const calcTx = calculatePercentiles(stats.full_transaction_ms);
          const repTx = stats.full_transaction || {};
          if (repTx.count !== TOTAL_SAMPLES_PER_POP) {
            errors.push(`tx_count_mismatch_pop_${pop}`);
          }
          if (typeof repTx.p95 === 'number' && Number.isFinite(repTx.p95) && Math.abs(repTx.p95 - calcTx.p95) > 0.001) {
            errors.push(`tx_p95_inconsistent_pop_${pop}: reported ${repTx.p95} vs calc ${calcTx.p95}`);
          }
          if (typeof repTx.max === 'number' && Number.isFinite(repTx.max) && Math.abs(repTx.max - calcTx.max) > 0.001) {
            errors.push(`tx_max_inconsistent_pop_${pop}: reported ${repTx.max} vs calc ${calcTx.max}`);
          }
          if (
            (typeof repTx.p95 === 'number' && Number.isFinite(repTx.p95) && repTx.p95 > COW_CONSTANTS.TARGET_TX_P95_MS) ||
            calcTx.p95 > COW_CONSTANTS.TARGET_TX_P95_MS
          ) {
            errors.push(`tx_p95_exceeded_pop_${pop}: ${typeof repTx.p95 === 'number' && repTx.p95 > COW_CONSTANTS.TARGET_TX_P95_MS ? repTx.p95 : calcTx.p95} > ${COW_CONSTANTS.TARGET_TX_P95_MS}`);
          }
          if (
            (typeof repTx.max === 'number' && Number.isFinite(repTx.max) && repTx.max > COW_CONSTANTS.TARGET_TX_MAX_MS) ||
            calcTx.max > COW_CONSTANTS.TARGET_TX_MAX_MS
          ) {
            errors.push(`tx_max_exceeded_pop_${pop}: ${typeof repTx.max === 'number' && repTx.max > COW_CONSTANTS.TARGET_TX_MAX_MS ? repTx.max : calcTx.max} > ${COW_CONSTANTS.TARGET_TX_MAX_MS}`);
          }
        }
      }

      // Raw notification samples
      if (!Array.isArray(stats.notification_ms) || stats.notification_ms.length !== TOTAL_SAMPLES_PER_POP) {
        errors.push(`missing_or_incomplete_notification_ms_pop_${pop}`);
      } else {
        const hasBadNotify = stats.notification_ms.some(x => typeof x !== 'number' || !Number.isFinite(x) || x < 0);
        if (hasBadNotify) {
          errors.push(`invalid_sample_in_notification_ms_pop_${pop}`);
        } else {
          const calcNotify = calculatePercentiles(stats.notification_ms);
          const repNotify = stats.notification || {};
          if (repNotify.count !== TOTAL_SAMPLES_PER_POP) {
            errors.push(`notify_count_mismatch_pop_${pop}`);
          }
          if (typeof repNotify.p95 === 'number' && Number.isFinite(repNotify.p95) && Math.abs(repNotify.p95 - calcNotify.p95) > 0.001) {
            errors.push(`notify_p95_inconsistent_pop_${pop}: reported ${repNotify.p95} vs calc ${calcNotify.p95}`);
          }
          if (
            (typeof repNotify.p95 === 'number' && Number.isFinite(repNotify.p95) && repNotify.p95 > COW_CONSTANTS.TARGET_NOTIFICATION_P95_MS) ||
            calcNotify.p95 > COW_CONSTANTS.TARGET_NOTIFICATION_P95_MS
          ) {
            errors.push(`notify_p95_exceeded_pop_${pop}: ${typeof repNotify.p95 === 'number' && repNotify.p95 > COW_CONSTANTS.TARGET_NOTIFICATION_P95_MS ? repNotify.p95 : calcNotify.p95} > ${COW_CONSTANTS.TARGET_NOTIFICATION_P95_MS}`);
          }
        }
      }

      // Raw tick_deltas
      if (!Array.isArray(stats.tick_deltas) || stats.tick_deltas.length !== TOTAL_SAMPLES_PER_POP) {
        errors.push(`missing_or_incomplete_tick_deltas_pop_${pop}`);
      } else {
        const hasBadDeltas = stats.tick_deltas.some(x => typeof x !== 'number' || !Number.isFinite(x) || x < 0);
        if (hasBadDeltas) {
          errors.push(`invalid_sample_in_tick_deltas_pop_${pop}`);
        }
      }

      const txP95 = stats.full_transaction?.p95;
      const txMax = stats.full_transaction?.max;
      const notP95 = stats.notification?.p95;
      const expTargetsMet = (
        typeof txP95 === 'number' && Number.isFinite(txP95) && txP95 <= COW_CONSTANTS.TARGET_TX_P95_MS &&
        typeof txMax === 'number' && Number.isFinite(txMax) && txMax <= COW_CONSTANTS.TARGET_TX_MAX_MS &&
        typeof notP95 === 'number' && Number.isFinite(notP95) && notP95 <= COW_CONSTANTS.TARGET_NOTIFICATION_P95_MS
      );
      if (stats.targets_met !== true) {
        errors.push(`targets_met_false_pop_${pop}`);
      } else if (stats.targets_met !== expTargetsMet) {
        errors.push(`targets_met_falsely_reported_true_pop_${pop}`);
      }
    }

    // Gate checks
    const checks = r.checks || {};
    for (const c of REQUIRED_RECEIPT_CHECKS) {
      if (checks[c] !== true) {
        errors.push(`gate_check_failed_pop_${pop}_${c}`);
      }
    }
  }

  // 3. Consistency across all 3 receipts
  let s16 = null;
  let b16 = null;

  if (r16 && r64 && r256) {
    // Series ID
    s16 = r16.series_id || r16.config?.series_id;
    const s64 = r64.series_id || r64.config?.series_id;
    const s256 = r256.series_id || r256.config?.series_id;
    if (s16 !== s64 || s64 !== s256) {
      errors.push(`series_id_mismatch: pop16=${s16}, pop64=${s64}, pop256=${s256}`);
    }
    if (options.expectedSeriesId && (s16 !== options.expectedSeriesId || s64 !== options.expectedSeriesId || s256 !== options.expectedSeriesId)) {
      errors.push(`series_id_mismatch_expected: pop16=${s16}, expected=${options.expectedSeriesId}`);
    }

    // Bundle SHA
    b16 = r16.bundle_sha256;
    const b64 = r64.bundle_sha256;
    const b256 = r256.bundle_sha256;
    if (b16 !== b64 || b64 !== b256) {
      errors.push(`bundle_sha_mismatch: pop16=${b16}, pop64=${b64}, pop256=${b256}`);
    }
    if (options.expectedBundleSha && (b16 !== options.expectedBundleSha || b64 !== options.expectedBundleSha || b256 !== options.expectedBundleSha)) {
      errors.push(`bundle_sha_mismatch_expected: pop16=${b16}, expected=${options.expectedBundleSha}`);
    }

    // Probe hash
    if (r16.hash !== r64.hash || r64.hash !== r256.hash) {
      errors.push(`probe_hash_mismatch: pop16=${r16.hash}, pop64=${r64.hash}, pop256=${r256.hash}`);
    }

    // Envelope facts
    const ef16 = JSON.stringify(r16.envelope_facts);
    const ef64 = JSON.stringify(r64.envelope_facts);
    const ef256 = JSON.stringify(r256.envelope_facts);
    if (ef16 !== ef64 || ef64 !== ef256) {
      errors.push('envelope_facts_mismatch_across_populations');
    }
  }

  // 4. Pooled aggregation
  const pooledTxSamples = [
    ...(r16?.sample_stats?.['16']?.full_transaction_ms || []),
    ...(r64?.sample_stats?.['64']?.full_transaction_ms || []),
    ...(r256?.sample_stats?.['256']?.full_transaction_ms || []),
  ];

  const pooledNotifySamples = [
    ...(r16?.sample_stats?.['16']?.notification_ms || []),
    ...(r64?.sample_stats?.['64']?.notification_ms || []),
    ...(r256?.sample_stats?.['256']?.notification_ms || []),
  ];

  let pooledTxStats = null;
  let pooledNotifyStats = null;

  if (pooledTxSamples.length === TOTAL_SAMPLES_ALL_POPS) {
    pooledTxStats = calculatePercentiles(pooledTxSamples);
    if (pooledTxStats.p95 > COW_CONSTANTS.TARGET_TX_P95_MS) {
      errors.push(`pooled_tx_p95_exceeded: ${pooledTxStats.p95} > ${COW_CONSTANTS.TARGET_TX_P95_MS}`);
    }
    if (pooledTxStats.max > COW_CONSTANTS.TARGET_TX_MAX_MS) {
      errors.push(`pooled_tx_max_exceeded: ${pooledTxStats.max} > ${COW_CONSTANTS.TARGET_TX_MAX_MS}`);
    }
  } else {
    errors.push(`incomplete_pooled_samples: expected ${TOTAL_SAMPLES_ALL_POPS}, got ${pooledTxSamples.length}`);
  }

  if (pooledNotifySamples.length === TOTAL_SAMPLES_ALL_POPS) {
    pooledNotifyStats = calculatePercentiles(pooledNotifySamples);
    if (pooledNotifyStats.p95 > COW_CONSTANTS.TARGET_NOTIFICATION_P95_MS) {
      errors.push(`pooled_notify_p95_exceeded: ${pooledNotifyStats.p95} > ${COW_CONSTANTS.TARGET_NOTIFICATION_P95_MS}`);
    }
  } else {
    errors.push(`incomplete_pooled_notify_samples: expected ${TOTAL_SAMPLES_ALL_POPS}, got ${pooledNotifySamples.length}`);
  }

  const passed = errors.length === 0;

  return {
    protocol: 'stage0_cow_persistence_qualification',
    probe_version: PROBE_VERSION,
    architecture: 'copy_on_write_hierarchical_engine',
    timestamp: new Date().toISOString(),
    series_id: s16 || options.expectedSeriesId || null,
    bundle_sha256: b16 || options.expectedBundleSha || null,
    config_version: CONFIG_VERSION,
    hash: r16?.hash || null,
    status: passed ? 'PASS' : 'FAIL',
    passed,
    total_samples: TOTAL_SAMPLES_ALL_POPS,
    populations: [...ALLOWED_POPULATIONS],
    sample_stats: {
      '16': r16?.sample_stats?.['16'],
      '64': r64?.sample_stats?.['64'],
      '256': r256?.sample_stats?.['256'],
      pooled: pooledTxStats ? {
        sample_count: pooledTxSamples.length,
        full_transaction: pooledTxStats,
        notification: pooledNotifyStats,
        targets_met: pooledTxStats.p95 <= COW_CONSTANTS.TARGET_TX_P95_MS && pooledTxStats.max <= COW_CONSTANTS.TARGET_TX_MAX_MS && (pooledNotifyStats ? pooledNotifyStats.p95 <= COW_CONSTANTS.TARGET_NOTIFICATION_P95_MS : false),
      } : null,
    },
    phase_breakdowns: {
      '16': r16?.phase_breakdowns?.['16'],
      '64': r64?.phase_breakdowns?.['64'],
      '256': r256?.phase_breakdowns?.['256'],
    },
    envelope_facts: r16?.envelope_facts || r64?.envelope_facts || r256?.envelope_facts || null,
    checks: Object.fromEntries(REQUIRED_RECEIPT_CHECKS.map(c => [
      c,
      r16?.checks?.[c] === true && r64?.checks?.[c] === true && r256?.checks?.[c] === true,
    ])),
    errors,
  };
}
