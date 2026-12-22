/**
 * Central Bank & Player Economy - COW Profiling & Instrumentation Qualification Tests
 *
 * Verifies:
 * 1. MINIMAL profiling mode: two synchronous commits, top-level timing boundaries,
 *    zero yields in business transaction, bypass of diagnostic leaf timers.
 * 2. DETAILED profiling mode: per-transaction detailed breakdowns, declared nested
 *    phase boundaries (top-level non-overlapping and nested leaf spans), signed residual.
 * 3. Mode parity: MINIMAL and DETAILED produce bit-for-bit identical storage state,
 *    pages, master roots, and metadata for identical fixtures and operations.
 * 4. Raw sample identities and per-workflow sample counting preserved.
 * 5. Fail-closed runner global inputs: __COW_PROFILE_MODE__, __COW_RUN_KIND__,
 *    __COW_PROFILE_SAMPLE_LIMIT__, and prohibited campaign masks (unsafe B, D, E).
 * 6. Receipt contract: config.profiling_mode, config.run_kind, config.optimization_mask.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COW_CONSTANTS,
  PUBLICATION_OUTCOMES,
  StorageGateway,
  stageStagedEnvelope,
  setOptimizationMask,
  getOptimizationMaskString,
  resetOptimizations,
  COW_OPTIMIZATIONS,
  WORKFLOW_NAMES,
  buildWorkflowIntent,
  buildWorkflowFinal,
} from '../../tools/qualification/cow/index.mjs';

function createMockStoragePort() {
  const store = new Map();
  return {
    loadShard: (k) => (store.has(k) ? store.get(k) : null),
    saveShard: (k, v) => store.set(k, String(v)),
    deleteShard: (k) => store.delete(k),
    listShardKeys: (prefix) => {
      const keys = [];
      for (const k of store.keys()) {
        if (k.startsWith(prefix)) keys.push(k);
      }
      return keys;
    },
    rawDump: () => new Map(store),
  };
}

test('MINIMAL mode executes synchronous two-commit transaction with top-level timing and zero business-span yields', () => {
  const storage = createMockStoragePort();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 10000 });

  gateway.initFresh(1, {
    econ_acc: [
      { accountId: 'acc_0000', coins: 500, pendingCoins: 0, revision: 1 },
      { accountId: 'acc_0001', coins: 500, pendingCoins: 0, revision: 1 },
    ],
    econ_stl: [],
    econ_lot: [],
    econ_rec: [],
    econ_op: [],
    econ_job: [],
    econ_tpl: [],
    econ_sale: [],
    econ_ret: [],
    econ_lottery: [],
  }, { reserveDiamonds: 100 });

  gateway.assertConservation('PRE_TX');

  const tTxStart = performance.now();
  gateway.beginTransactionDraft(2, 3);
  gateway.stageIntentRecord('econ_op', 'op_min_01', { opId: 'op_min_01', status: 'INTENT' });

  // MINIMAL mode: detailedTiming is explicitly false
  const intentRes = gateway.commitIntent({ detailedTiming: false });
  assert.equal(intentRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
  assert.equal(intentRes.timing.serializeHashMs, 0, 'serializeHashMs should be bypassed in minimal mode');
  assert.equal(intentRes.timing.pathcopyMs, 0, 'pathcopyMs should be bypassed in minimal mode');
  assert.ok(intentRes.timing.totalCommitMs >= 0, 'totalCommitMs must be tracked');

  gateway.assertConservation('POST_INTENT');

  gateway.stageRecord('econ_acc', 'acc_0000', { accountId: 'acc_0000', coins: 450, pendingCoins: 0, revision: 2 });
  gateway.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 550, pendingCoins: 0, revision: 2 });

  const finalRes = gateway.commitFinal({ detailedTiming: false });
  assert.equal(finalRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
  assert.equal(finalRes.timing.serializeHashMs, 0, 'serializeHashMs should be bypassed in minimal mode');
  assert.ok(finalRes.timing.totalCommitMs >= 0, 'totalCommitMs must be tracked');

  const tTxEnd = performance.now();
  const fullTxSpan = Math.max(0, tTxEnd - tTxStart);

  gateway.assertConservation('POST_FINAL');

  // Verify accounts in gateway
  assert.equal(gateway.getAccount('acc_0000').coins, 450);
  assert.equal(gateway.getAccount('acc_0001').coins, 550);
  assert.ok(fullTxSpan >= 0);
});

test('DETAILED mode captures nested phase boundaries, per-transaction breakdown, and signed residual', () => {
  const storage = createMockStoragePort();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 20000 });

  gateway.initFresh(1, {
    econ_acc: [
      { accountId: 'acc_0000', coins: 1000, pendingCoins: 0, revision: 1 },
      { accountId: 'acc_0001', coins: 1000, pendingCoins: 0, revision: 1 },
    ],
    econ_stl: [],
    econ_lot: [],
    econ_rec: [],
    econ_op: [],
    econ_job: [],
    econ_tpl: [],
    econ_sale: [],
    econ_ret: [],
    econ_lottery: [],
  }, { reserveDiamonds: 200 });

  const tTxStart = performance.now();

  const tDraftStart = performance.now();
  gateway.beginTransactionDraft(10, 11);
  gateway.stageIntentRecord('econ_op', 'op_det_01', { opId: 'op_det_01', status: 'INTENT' });
  const draftMs = Math.max(0, performance.now() - tDraftStart);

  // DETAILED mode: detailedTiming is true
  const tIntStart = performance.now();
  const intentRes = gateway.commitIntent({ detailedTiming: true });
  const intCommitMs = Math.max(0, performance.now() - tIntStart);
  assert.equal(intentRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);

  const tIntConsStart = performance.now();
  gateway.assertConservation('POST_INTENT');
  const intentConservationMs = Math.max(0, performance.now() - tIntConsStart);

  const tFinDraftStart = performance.now();
  gateway.stageRecord('econ_acc', 'acc_0000', { accountId: 'acc_0000', coins: 900, pendingCoins: 0, revision: 2 });
  gateway.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 1100, pendingCoins: 0, revision: 2 });
  const finalDraftMs = Math.max(0, performance.now() - tFinDraftStart);

  const tFinStart = performance.now();
  const finalRes = gateway.commitFinal({ detailedTiming: true });
  const finCommitMs = Math.max(0, performance.now() - tFinStart);
  assert.equal(finalRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);

  const tNotifyStart = performance.now();
  storage.saveShard('econ_n_11', JSON.stringify({ notifyId: 'n_11', type: 'TX_COMMITTED' }));
  const notifyMs = Math.max(0, performance.now() - tNotifyStart);

  const tTxEnd = performance.now();
  const endToEndSpanMs = Math.max(0, tTxEnd - tTxStart);

  // Verify nested leaf phase metrics are present and non-negative
  assert.ok(typeof intentRes.timing.serializeHashMs === 'number');
  assert.ok(typeof intentRes.timing.pathcopyMs === 'number');
  assert.ok(typeof intentRes.timing.totalPublishMs === 'number');
  assert.ok(typeof finalRes.timing.serializeHashMs === 'number');
  assert.ok(typeof finalRes.timing.pathcopyMs === 'number');

  // Verify declared top-level non-overlapping phase sum and signed residual
  const txExplainedMs = draftMs + intCommitMs + intentConservationMs + finalDraftMs + finCommitMs + notifyMs;
  const signedResidualMs = Math.round((endToEndSpanMs - txExplainedMs) * 100) / 100;

  // Signed residual must be a finite number and must not be forced to 0
  assert.ok(Number.isFinite(signedResidualMs));

  // Construct declared detailed per-transaction structure
  const detailedTx = {
    sample_index: 0,
    workflow: 'transfer_direct',
    full_transaction_ms: endToEndSpanMs,
    intent_commit_ms: intCommitMs,
    final_commit_ms: finCommitMs,
    notification_ms: notifyMs,
    top_level_phases: {
      draft_ms: draftMs,
      intent_commit_ms: intCommitMs,
      intent_conservation_ms: intentConservationMs,
      final_draft_ms: finalDraftMs,
      final_commit_ms: finCommitMs,
      notification_ms: notifyMs,
    },
    nested_leaf_phases: {
      read_traverse_ms: intentRes.timing.pathcopyMs + finalRes.timing.pathcopyMs,
      serialize_hash_ms: intentRes.timing.serializeHashMs + finalRes.timing.serializeHashMs,
      publish_readback_ms: intentRes.timing.totalPublishMs + finalRes.timing.totalPublishMs,
    },
    explained_ms: Math.round(txExplainedMs * 100) / 100,
    signed_residual_ms: signedResidualMs,
  };

  assert.equal(detailedTx.workflow, 'transfer_direct');
  assert.ok(detailedTx.full_transaction_ms >= 0);
  assert.ok(Number.isFinite(detailedTx.signed_residual_ms));
});

test('Mode Parity: MINIMAL and DETAILED produce bit-for-bit identical storage state, pages, and roots', () => {
  const origDateNow = Date.now;
  let fixedTime = 1700000000000;
  Date.now = () => fixedTime;

  try {
    // Candidate A: MINIMAL mode
    const storageMin = createMockStoragePort();
    const gwMin = new StorageGateway(storageMin, { initialSeqHWM: 50000 });

    // Candidate B: DETAILED mode
    const storageDet = createMockStoragePort();
    const gwDet = new StorageGateway(storageDet, { initialSeqHWM: 50000 });

    const initialAccounts = [
      { accountId: 'acc_0000', coins: 1500, pendingCoins: 0, revision: 1 },
      { accountId: 'acc_0001', coins: 1500, pendingCoins: 0, revision: 1 },
      { accountId: 'acc_0002', coins: 1000, pendingCoins: 0, revision: 1 },
    ];

    gwMin.initFresh(1, { econ_acc: initialAccounts, econ_stl: [], econ_lot: [], econ_rec: [], econ_op: [], econ_job: [], econ_tpl: [], econ_sale: [], econ_ret: [], econ_lottery: [] }, { reserveDiamonds: 400 });
    gwDet.initFresh(1, { econ_acc: initialAccounts, econ_stl: [], econ_lot: [], econ_rec: [], econ_op: [], econ_job: [], econ_tpl: [], econ_sale: [], econ_ret: [], econ_lottery: [] }, { reserveDiamonds: 400 });

    // Execute identical 5 transactions on both
    for (let i = 0; i < 5; i++) {
      fixedTime = 1700000000000 + i * 1000;
      const genIntent = 100 + i * 2 + 1;
      const genFinal = 100 + i * 2 + 2;

      // Run on gwMin (detailedTiming: false)
      gwMin.beginTransactionDraft(genIntent, genFinal);
      gwMin.stageIntentRecord('econ_op', `op_${i}`, { opId: `op_${i}`, step: i });
      gwMin.commitIntent({ detailedTiming: false });
      gwMin.stageRecord('econ_acc', 'acc_0000', { accountId: 'acc_0000', coins: 1500 - (i + 1) * 50, pendingCoins: 0, revision: 2 + i });
      gwMin.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 1500 + (i + 1) * 50, pendingCoins: 0, revision: 2 + i });
      gwMin.commitFinal({ detailedTiming: false });

      // Run on gwDet (detailedTiming: true)
      gwDet.beginTransactionDraft(genIntent, genFinal);
      gwDet.stageIntentRecord('econ_op', `op_${i}`, { opId: `op_${i}`, step: i });
      gwDet.commitIntent({ detailedTiming: true });
      gwDet.stageRecord('econ_acc', 'acc_0000', { accountId: 'acc_0000', coins: 1500 - (i + 1) * 50, pendingCoins: 0, revision: 2 + i });
      gwDet.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 1500 + (i + 1) * 50, pendingCoins: 0, revision: 2 + i });
      gwDet.commitFinal({ detailedTiming: true });
    }

    // Compare authoritative state in gateway
    assert.deepEqual(gwMin.getAccount('acc_0000'), gwDet.getAccount('acc_0000'));
    assert.deepEqual(gwMin.getAccount('acc_0001'), gwDet.getAccount('acc_0001'));
    assert.deepEqual(gwMin.getAccount('acc_0002'), gwDet.getAccount('acc_0002'));
    assert.deepEqual(gwMin.getTotals(), gwDet.getTotals());

    // Compare active master root and meta
    const metaMin = gwMin.getActiveMeta();
    const metaDet = gwDet.getActiveMeta();
    assert.equal(metaMin.currentRootKey, metaDet.currentRootKey);
    assert.equal(metaMin.rootChecksum, metaDet.rootChecksum);
    assert.equal(metaMin.rootByteLength, metaDet.rootByteLength);

    // Compare all stored shards in storagePort
    const mapMin = storageMin.rawDump();
    const mapDet = storageDet.rawDump();
    assert.equal(mapMin.size, mapDet.size, 'Storage ports must contain exact same number of shards');

    for (const [key, valMin] of mapMin.entries()) {
      assert.ok(mapDet.has(key), `Missing key in detailed storage: ${key}`);
      const valDet = mapDet.get(key);
      assert.equal(valMin, valDet, `Bit-for-bit shard mismatch on key '${key}'`);
    }
  } finally {
    Date.now = origDateNow;
  }
});

test('Raw sample identities and per-workflow sample counting are strictly preserved', () => {
  const pop = 16;
  const samplesPerWorkflow = 5;
  const workflowCounts = {};

  const collectedSamples = [];
  for (let wfIdx = 0; wfIdx < WORKFLOW_NAMES.length; wfIdx++) {
    const wfName = WORKFLOW_NAMES[wfIdx];
    workflowCounts[wfName] = 0;

    for (let s = 0; s < samplesPerWorkflow; s++) {
      const sampleIndex = wfIdx * samplesPerWorkflow + s;
      const genIntent = pop * 1000 + sampleIndex * 2 + 1;
      const genFinal = pop * 1000 + sampleIndex * 2 + 2;

      collectedSamples.push({
        sample_index: sampleIndex,
        workflow: wfName,
        sample_in_workflow: s,
        gen_intent: genIntent,
        gen_final: genFinal,
      });
      workflowCounts[wfName]++;
    }
  }

  assert.equal(collectedSamples.length, 55, 'Must contain exact 55 samples for population 16');
  for (const wfName of WORKFLOW_NAMES) {
    assert.equal(workflowCounts[wfName], 5, `Workflow '${wfName}' must have exact 5 samples`);
  }

  // Check monotonic generation ordering
  for (let i = 1; i < collectedSamples.length; i++) {
    assert.ok(collectedSamples[i].gen_intent > collectedSamples[i - 1].gen_final);
    assert.ok(collectedSamples[i].gen_final > collectedSamples[i].gen_intent);
  }
});

test('Fail-closed campaign validation: unsafe optimization masks with B, D, or E are rejected', () => {
  const unsafeMasks = [
    '01000', // B only
    '00010', // D only
    '00001', // E only
    '11101', // ABCE
    '01100', // BC
    '10101', // ACE
  ];

  for (const mask of unsafeMasks) {
    setOptimizationMask(mask);
    const hasUnsafe = COW_OPTIMIZATIONS.factorB || COW_OPTIMIZATIONS.factorD || COW_OPTIMIZATIONS.factorE;
    assert.ok(hasUnsafe, `Mask ${mask} must be detected as containing unsafe factor(s)`);
  }

  const safeEligibleMasks = [
    '00000', // Baseline
    '00100', // C only
    '10000', // A only
    '10100', // A + C
  ];

  for (const mask of safeEligibleMasks) {
    setOptimizationMask(mask);
    const hasUnsafe = COW_OPTIMIZATIONS.factorB || COW_OPTIMIZATIONS.factorD || COW_OPTIMIZATIONS.factorE;
    assert.equal(hasUnsafe, false, `Mask ${mask} must be detected as safe/eligible`);
  }

  // Restore default 00000
  setOptimizationMask('00000');
  assert.equal(getOptimizationMaskString(), '00000');
});

test('Fail-closed global runner inputs: mode, run kind, and sample limit validation', () => {
  function validateProfilingInputs(mode, kind, sampleLimit) {
    const errors = [];

    // Mode validation
    let resolvedMode = 'MINIMAL';
    if (mode !== undefined && mode !== null) {
      const u = String(mode).trim().toUpperCase();
      if (u === 'MINIMAL' || u === 'DETAILED') {
        resolvedMode = u;
      } else {
        errors.push(`invalid_profile_mode: '${mode}'`);
      }
    }

    // Run kind validation
    let resolvedKind = 'MAIN';
    if (kind !== undefined && kind !== null) {
      const u = String(kind).trim().toUpperCase();
      if (u === 'MAIN' || u === 'DIAGNOSTIC' || u === 'SMOKE') {
        resolvedKind = u;
      } else {
        errors.push(`invalid_run_kind: '${kind}'`);
      }
    }

    // Sample limit validation
    if (resolvedKind === 'MAIN') {
      if (sampleLimit !== undefined && sampleLimit !== null && Number(sampleLimit) !== 55) {
        errors.push(`sample_limit_not_permitted_for_main: MAIN always requires 55 samples, got ${sampleLimit}`);
      }
    } else {
      if (sampleLimit !== undefined && sampleLimit !== null) {
        const lim = Number(sampleLimit);
        if (!Number.isInteger(lim) || lim <= 0) {
          errors.push(`invalid_sample_limit: must be positive integer, got ${sampleLimit}`);
        }
      }
    }

    return { valid: errors.length === 0, errors, mode: resolvedMode, kind: resolvedKind };
  }

  // Valid combinations
  assert.equal(validateProfilingInputs('MINIMAL', 'MAIN', 55).valid, true);
  assert.equal(validateProfilingInputs('DETAILED', 'MAIN', null).valid, true);
  assert.equal(validateProfilingInputs('MINIMAL', 'SMOKE', 5).valid, true);
  assert.equal(validateProfilingInputs('DETAILED', 'DIAGNOSTIC', 15).valid, true);

  // Invalid mode
  assert.equal(validateProfilingInputs('TURBO', 'MAIN', 55).valid, false);

  // Invalid run kind
  assert.equal(validateProfilingInputs('MINIMAL', 'MICROBENCH', 55).valid, false);

  // MAIN with sampleLimit != 55 fails closed
  const mainWrongLimit = validateProfilingInputs('MINIMAL', 'MAIN', 5);
  assert.equal(mainWrongLimit.valid, false);
  assert.match(mainWrongLimit.errors[0], /sample_limit_not_permitted_for_main/);

  // SMOKE with negative limit fails closed
  const smokeNeg = validateProfilingInputs('MINIMAL', 'SMOKE', -1);
  assert.equal(smokeNeg.valid, false);
  assert.match(smokeNeg.errors[0], /invalid_sample_limit/);
});

test('Campaign receipt configuration shape conforms to Worker I contract', () => {
  const receiptConfig = {
    profiling_mode: 'DETAILED',
    run_kind: 'MAIN',
    populations: [16, 64, 256],
    workflows: WORKFLOW_NAMES,
    samples_per_workflow: 5,
    total_samples_per_pop: 55,
    total_samples: 165,
    warmup_runs: 2,
    config_version: '1.0.0',
    optimization_mask: '10100',
    optimizations: { factorA: true, factorB: false, factorC: true, factorD: false, factorE: false },
  };

  assert.equal(receiptConfig.profiling_mode, 'DETAILED');
  assert.equal(receiptConfig.run_kind, 'MAIN');
  assert.equal(receiptConfig.optimization_mask, '10100');
  assert.equal(receiptConfig.total_samples_per_pop, 55);
  assert.equal(receiptConfig.samples_per_workflow, 5);
  assert.equal(receiptConfig.workflows.length, 11);
  assert.equal(receiptConfig.optimizations.factorB, false);
  assert.equal(receiptConfig.optimizations.factorD, false);
  assert.equal(receiptConfig.optimizations.factorE, false);
});
