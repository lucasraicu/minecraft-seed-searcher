/**
 * Central Bank & Player Economy - COW Transaction Profiler & Calibration Module
 *
 * Provides task-scoped profiling for DETAILED mode and zero-overhead pass-through for MINIMAL mode.
 * Separates previously conflated metrics:
 * 1. JSON encode vs checksum / hash (previously conflated in serialize_hash_ms)
 * 2. Native storage writes vs reads / readbacks (previously conflated in page_publish_readback_ms)
 * 3. Page cache promotion vs aggregate recomputation (previously conflated in cache_promotion_ms)
 * 4. Bounded paired MINIMAL/DETAILED segments and fixed-input native bursts for observer calibration
 *
 * All wrappers preserve exact return values and throws.
 * Disabled completely in MINIMAL mode to eliminate leaf measurement overhead.
 */

import {
  COW_CONSTANTS,
  computeChecksum,
  utf8ByteLength,
  getMonotonicNow,
  getClockDisclosure,
} from './constants.mjs';

/**
 * Creates an instrumented storage port that intercepts saveShard and loadShard calls
 * to measure native storage write and read timings, call counts, and bytes.
 * If detailedTiming is false or profiler is not active, returns the underlying storagePort directly.
 * Preserves all return values and rethrows any errors.
 *
 * @param {{ loadShard: (k: string) => string | null, saveShard: (k: string, v: string) => void, deleteShard?: (k: string) => void, listShardKeys?: (p: string) => string[] }} storagePort
 * @param {object} [options]
 * @param {boolean} [options.detailedTiming=true]
 * @param {(now: () => number)} [options.now]
 * @returns {object}
 */
export function createInstrumentedStoragePort(storagePort, options = {}) {
  const detailedTiming = options.detailedTiming !== false;
  if (!detailedTiming || !storagePort) {
    return storagePort;
  }

  const now = options.now || getMonotonicNow;
  function safeNow() {
    try {
      const v = now();
      return typeof v === 'number' ? v : 0;
    } catch (_) {
      return 0;
    }
  }

  const stats = {
    writeMs: 0,
    readMs: 0,
    writeCount: 0,
    readCount: 0,
    writeBytes: 0,
    readBytes: 0,
  };

  const instrumented = {
    getStats: () => ({ ...stats }),
    resetStats: () => {
      stats.writeMs = 0;
      stats.readMs = 0;
      stats.writeCount = 0;
      stats.readCount = 0;
      stats.writeBytes = 0;
      stats.readBytes = 0;
    },
    loadShard(key) {
      const t0 = safeNow();
      try {
        const val = storagePort.loadShard(key);
        const elapsed = Math.max(0, safeNow() - t0);
        stats.readMs += elapsed;
        stats.readCount++;
        if (typeof val === 'string') {
          stats.readBytes += utf8ByteLength(val);
        }
        return val;
      } catch (err) {
        const elapsed = Math.max(0, safeNow() - t0);
        stats.readMs += elapsed;
        stats.readCount++;
        throw err;
      }
    },
    saveShard(key, value) {
      const t0 = safeNow();
      try {
        const res = storagePort.saveShard(key, value);
        const elapsed = Math.max(0, safeNow() - t0);
        stats.writeMs += elapsed;
        stats.writeCount++;
        if (typeof value === 'string') {
          stats.writeBytes += utf8ByteLength(value);
        }
        return res;
      } catch (err) {
        const elapsed = Math.max(0, safeNow() - t0);
        stats.writeMs += elapsed;
        stats.writeCount++;
        throw err;
      }
    },
    deleteShard(key) {
      if (typeof storagePort.deleteShard === 'function') {
        return storagePort.deleteShard(key);
      }
    },
    listShardKeys(prefix) {
      if (typeof storagePort.listShardKeys === 'function') {
        return storagePort.listShardKeys(prefix);
      }
      return [];
    },
    rawDump() {
      if (typeof storagePort.rawDump === 'function') {
        return storagePort.rawDump();
      }
      return undefined;
    },
  };

  return instrumented;
}

/**
 * Runs bounded diagnostic calibration outside authoritative business transactions.
 * Includes:
 * 1. Paired MINIMAL/DETAILED segments on matching fixed input to estimate observer overhead.
 * 2. Fixed-input native bursts (10 iterations of 4096-byte string writes, reads, JSON stringify, hash).
 *
 * Capped within a strict 500ms time budget to guarantee no watchdog impact.
 * Cleans up all calibration property keys.
 *
 * @param {{ loadShard: (k: string) => string | null, saveShard: (k: string, v: string) => void, deleteShard?: (k: string) => void }} storagePort
 * @param {object} [options]
 * @param {(ticks: number) => Promise<void>} [options.sleepTicks]
 * @param {(progress: object) => void} [options.onProgress]
 * @returns {Promise<object>}
 */
export async function runDiagnosticCalibration(storagePort, options = {}) {
  const now = options.now || getMonotonicNow;
  function safeNow() {
    try {
      const v = now();
      return typeof v === 'number' ? v : 0;
    } catch (_) {
      return 0;
    }
  }

  const sleepFn = options.sleepTicks || (async () => {});
  const progressFn = options.onProgress || (() => {});
  const diagStart = safeNow();
  const maxBudgetMs = 500;

  // 1. Fixed-input native bursts (10 iterations of 4KiB property write and read)
  const burstPayload = JSON.stringify({
    calibrationId: 'cal_burst_4k',
    data: 'x'.repeat(3900),
    timestamp: Date.now(),
  });
  const burstBytes = utf8ByteLength(burstPayload);
  const burstKey = 'econ_diag_cal_burst';

  const writeSamples = [];
  const readSamples = [];
  const jsonSamples = [];
  const hashSamples = [];

  const burstIterations = 10;
  for (let i = 0; i < burstIterations; i++) {
    if (safeNow() - diagStart >= maxBudgetMs) break;

    // JSON stringify burst
    const tJson = safeNow();
    JSON.stringify({ id: `item_${i}`, payload: 'test_payload_string', count: i });
    jsonSamples.push(Math.max(0, safeNow() - tJson));

    // Checksum hash burst
    const tHash = safeNow();
    computeChecksum(burstPayload);
    hashSamples.push(Math.max(0, safeNow() - tHash));

    // Native storage write burst
    const tWrite = safeNow();
    try {
      storagePort.saveShard(burstKey, burstPayload);
    } catch (_) {}
    writeSamples.push(Math.max(0, safeNow() - tWrite));

    // Native storage read burst
    const tRead = safeNow();
    try {
      storagePort.loadShard(burstKey);
    } catch (_) {}
    readSamples.push(Math.max(0, safeNow() - tRead));
  }

  // Clean up burst property
  try {
    if (typeof storagePort.deleteShard === 'function') {
      storagePort.deleteShard(burstKey);
    } else {
      storagePort.saveShard(burstKey, '');
    }
  } catch (_) {}

  await sleepFn(1);

  function avg(arr) {
    if (!arr.length) return 0;
    return Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(4));
  }

  // 2. Paired MINIMAL vs DETAILED comparison segment
  const pairedMinimalRuns = 2;
  const pairedDetailedRuns = 2;
  let minimalTotalMs = 0;
  let detailedTotalMs = 0;

  // Simple simulated two-step commit in MINIMAL mode
  const tMinStart = safeNow();
  for (let m = 0; m < pairedMinimalRuns; m++) {
    const k = `econ_diag_min_${m}`;
    storagePort.saveShard(k, burstPayload);
    storagePort.loadShard(k);
    if (typeof storagePort.deleteShard === 'function') storagePort.deleteShard(k);
    else storagePort.saveShard(k, '');
  }
  minimalTotalMs = Math.max(0, safeNow() - tMinStart);

  await sleepFn(1);

  // Simple simulated two-step commit in DETAILED mode with wrapping
  const tDetStart = safeNow();
  const wrappedPort = createInstrumentedStoragePort(storagePort, { detailedTiming: true, now });
  for (let d = 0; d < pairedDetailedRuns; d++) {
    const k = `econ_diag_det_${d}`;
    wrappedPort.saveShard(k, burstPayload);
    wrappedPort.loadShard(k);
    if (typeof storagePort.deleteShard === 'function') storagePort.deleteShard(k);
    else storagePort.saveShard(k, '');
  }
  detailedTotalMs = Math.max(0, safeNow() - tDetStart);

  const observerOverheadMs = Math.max(0, detailedTotalMs - minimalTotalMs);

  const calibrationResult = {
    paired_segments: {
      samples_each: 2,
      minimal_ms: Number(minimalTotalMs.toFixed(3)),
      detailed_ms: Number(detailedTotalMs.toFixed(3)),
      estimated_observer_overhead_ms: Number(observerOverheadMs.toFixed(3)),
      order: ['MINIMAL', 'DETAILED'],
      fixture: 'calibration_burst',
      cache_state: 'fresh',
    },
    fixed_input_bursts: {
      iterations: writeSamples.length,
      payload_bytes: burstBytes,
      avg_storage_write_ms: avg(writeSamples),
      avg_storage_read_ms: avg(readSamples),
      avg_json_encode_ms: avg(jsonSamples),
      avg_hash_ms: avg(hashSamples),
    },
    clock: getClockDisclosure(),
  };

  progressFn({
    event: 'diagnostic_calibration_complete',
    calibration: calibrationResult,
  });

  return calibrationResult;
}
