/**
 * Evaluates a single COW optimization mask (e.g. 00000 .. 11111) in Node across populations.
 * Verifies strict monetary conservation C+J+L+B=10R at every phase, measures operation counts,
 * and records p50/p95/max latency percentiles.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  COW_CONSTANTS,
  COW_OPTIMIZATIONS,
  setOptimizationMask,
  getOptimizationMaskString,
  PUBLICATION_OUTCOMES,
} from '../../server-addons/economy/tools/qualification/cow/constants.mjs';

import { MonotonicKeyAllocator } from '../../server-addons/economy/tools/qualification/cow/keys.mjs';
import { StorageGateway } from '../../server-addons/economy/tools/qualification/cow/gateway.mjs';
import { stageStagedEnvelope } from '../../server-addons/economy/tools/qualification/cow/staging.mjs';
import {
  WORKFLOW_NAMES,
  buildWorkflowIntent,
  buildWorkflowFinal,
} from '../../server-addons/economy/tools/qualification/cow/workflows.mjs';
import {
  resetCowCounters,
  getCowCounters,
  clearVerifiedPageCache,
} from '../../server-addons/economy/tools/qualification/cow/tree.mjs';
import { clearRecordChecksumCache } from '../../server-addons/economy/tools/qualification/cow/segmentation.mjs';
import { calculatePercentiles } from '../../server-addons/economy/tools/qualification/persistence_envelope.mjs';

function createMemoryStorage() {
  const store = new Map();
  return {
    store,
    loadShard: (k) => (store.has(k) ? store.get(k) : null),
    saveShard: (k, v) => store.set(k, v),
    deleteShard: (k) => store.delete(k),
    listShardKeys: (prefix) => Array.from(store.keys()).filter((k) => k.startsWith(prefix)),
  };
}

export async function evaluateMask(maskStr, populations = [16, 64, 256], samplesPerWf = 5) {
  setOptimizationMask(maskStr);
  const activeMask = getOptimizationMaskString();

  const results = {
    mask: activeMask,
    factors: {
      A: COW_OPTIMIZATIONS.factorA,
      B: COW_OPTIMIZATIONS.factorB,
      C: COW_OPTIMIZATIONS.factorC,
      D: COW_OPTIMIZATIONS.factorD,
      E: COW_OPTIMIZATIONS.factorE,
    },
    populations: {},
    passed: true,
    errors: [],
  };

  for (const pop of populations) {
    clearVerifiedPageCache();
    clearRecordChecksumCache();
    resetCowCounters();

    const storage = createMemoryStorage();
    const alloc = new MonotonicKeyAllocator(70000);
    const gateway = new StorageGateway(storage, { initialSeqHWM: 70000 });

    const tBootStart = performance.now();
    await stageStagedEnvelope(gateway, pop);
    const bootMs = performance.now() - tBootStart;

    const txSamplesMs = [];
    const intentCommitSamplesMs = [];
    const finalCommitSamplesMs = [];
    const notifySamplesMs = [];
    const phaseSamples = {
      draftMs: [],
      intentTreeMs: [],
      intentJournalMs: [],
      intentConsMs: [],
      finalDraftMs: [],
      finalTreeMs: [],
      finalJournalMs: [],
      notifyMs: [],
    };

    resetCowCounters();
    const countersStart = getCowCounters();

    for (let wfIdx = 0; wfIdx < WORKFLOW_NAMES.length; wfIdx++) {
      const wf = WORKFLOW_NAMES[wfIdx];

      for (let s = 0; s < samplesPerWf; s++) {
        const sampleIndex = wfIdx * samplesPerWf + s;
        const genIntent = pop * 1000 + sampleIndex * 2 + 1;
        const genFinal = pop * 1000 + sampleIndex * 2 + 2;

        try {
          gateway.assertConservation(`PRE_${wf}_s${s}_pop${pop}`);
        } catch (err) {
          results.passed = false;
          results.errors.push(`pre_conservation_fail_pop${pop}_${wf}_s${s}: ${err.message}`);
          throw err;
        }

        const tTxStart = performance.now();

        // 1. Intent draft
        const tDraftStart = performance.now();
        gateway.beginTransactionDraft(genIntent, genFinal);
        const ctx = {
          pop,
          sampleIndex: s,
          genIntent,
          genFinal,
          timestamp: 1700000000000 + sampleIndex * 1000,
          accAId: 'acc_0000',
          accBId: 'acc_0001',
        };
        const intentJournalPayload = buildWorkflowIntent(gateway, wf, ctx);
        const draftMs = Math.max(0, performance.now() - tDraftStart);

        // 2. Intent commit
        const tIntTreeStart = performance.now();
        const intentRes = gateway.commitIntent();
        const intentTreeMs = Math.max(0, performance.now() - tIntTreeStart);
        if (intentRes.outcome !== PUBLICATION_OUTCOMES.COMMITTED) {
          results.passed = false;
          results.errors.push(`intent_not_committed_pop${pop}_${wf}_s${s}`);
        }

        // 3. Intent journal
        const tIntJournStart = performance.now();
        storage.saveShard(`econ_j_i_${genIntent}`, intentJournalPayload);
        const rbInt = storage.loadShard(`econ_j_i_${genIntent}`);
        if (rbInt !== intentJournalPayload) {
          results.passed = false;
          results.errors.push(`intent_journal_rb_mismatch_pop${pop}_${wf}_s${s}`);
        }
        const intentJournalMs = Math.max(0, performance.now() - tIntJournStart);
        const intCommitMs = intentTreeMs + intentJournalMs;

        // 4. Post-intent conservation
        const tIntConsStart = performance.now();
        try {
          gateway.assertConservation(`POST_INTENT_${wf}_s${s}_pop${pop}`);
        } catch (err) {
          results.passed = false;
          results.errors.push(`intent_conservation_fail_pop${pop}_${wf}_s${s}: ${err.message}`);
          throw err;
        }
        const intentConsMs = Math.max(0, performance.now() - tIntConsStart);

        // 5. Final draft
        const tFinDraftStart = performance.now();
        const finalJournalPayload = buildWorkflowFinal(gateway, wf, ctx);
        const finalDraftMs = Math.max(0, performance.now() - tFinDraftStart);

        // 6. Final commit
        const tFinTreeStart = performance.now();
        const finalRes = gateway.commitFinal();
        const finalTreeMs = Math.max(0, performance.now() - tFinTreeStart);
        if (finalRes.outcome !== PUBLICATION_OUTCOMES.COMMITTED) {
          results.passed = false;
          results.errors.push(`final_not_committed_pop${pop}_${wf}_s${s}`);
        }

        // 7. Final journal
        const tFinJournStart = performance.now();
        storage.saveShard(`econ_j_f_${genFinal}`, finalJournalPayload);
        const rbFin = storage.loadShard(`econ_j_f_${genFinal}`);
        if (rbFin !== finalJournalPayload) {
          results.passed = false;
          results.errors.push(`final_journal_rb_mismatch_pop${pop}_${wf}_s${s}`);
        }
        const finalJournalMs = Math.max(0, performance.now() - tFinJournStart);
        const finCommitMs = finalTreeMs + finalJournalMs;

        // 8. Notification
        const tNotifyStart = performance.now();
        const notifyPayload = JSON.stringify({
          notifyId: `n_${genFinal}`,
          type: 'TRANSACTION_COMMITTED',
          workflow: wf,
          timestamp: Date.now(),
        });
        storage.saveShard(`econ_n_${genFinal}`, notifyPayload);
        const rbNotify = storage.loadShard(`econ_n_${genFinal}`);
        if (rbNotify !== notifyPayload) {
          results.passed = false;
          results.errors.push(`notify_rb_mismatch_pop${pop}_${wf}_s${s}`);
        }
        const notifyMs = Math.max(0, performance.now() - tNotifyStart);

        const tTxEnd = performance.now();
        const totalTxMs = Math.max(0, tTxEnd - tTxStart);

        txSamplesMs.push(totalTxMs);
        intentCommitSamplesMs.push(intCommitMs);
        finalCommitSamplesMs.push(finCommitMs);
        notifySamplesMs.push(notifyMs);

        phaseSamples.draftMs.push(draftMs);
        phaseSamples.intentTreeMs.push(intentTreeMs);
        phaseSamples.intentJournalMs.push(intentJournalMs);
        phaseSamples.intentConsMs.push(intentConsMs);
        phaseSamples.finalDraftMs.push(finalDraftMs);
        phaseSamples.finalTreeMs.push(finalTreeMs);
        phaseSamples.finalJournalMs.push(finalJournalMs);
        phaseSamples.notifyMs.push(notifyMs);

        // Post-final conservation check
        try {
          gateway.assertConservation(`POST_FINAL_${wf}_s${s}_pop${pop}`);
        } catch (err) {
          results.passed = false;
          results.errors.push(`final_conservation_fail_pop${pop}_${wf}_s${s}: ${err.message}`);
          throw err;
        }
      }
    }

    const countersEnd = getCowCounters();
    const txStats = calculatePercentiles(txSamplesMs);
    const notifyStats = calculatePercentiles(notifySamplesMs);
    const intentStats = calculatePercentiles(intentCommitSamplesMs);
    const finalStats = calculatePercentiles(finalCommitSamplesMs);

    results.populations[pop] = {
      boot_ms: Number(bootMs.toFixed(2)),
      sample_count: txSamplesMs.length,
      full_transaction: txStats,
      notification: notifyStats,
      intent_commit: intentStats,
      final_commit: finalStats,
      operations: {
        encode_count: countersEnd.encodeCount - countersStart.encodeCount,
        hash_count: countersEnd.hashCount - countersStart.hashCount,
      },
      targets_met: txStats.p95 <= 25.0 && txStats.max <= 50.0 && notifyStats.p95 <= 10.0,
    };
  }

  return results;
}

// CLI execution
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  let maskArg = '00000';
  const idx = process.argv.indexOf('--mask');
  if (idx !== -1 && idx + 1 < process.argv.length) {
    maskArg = process.argv[idx + 1];
  } else if (process.argv[2] && !process.argv[2].startsWith('--')) {
    maskArg = process.argv[2];
  }
  const pops = [16, 64, 256];
  evaluateMask(maskArg, pops)
    .then((res) => {
      console.log(JSON.stringify(res, null, 2));
      const outDir = path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        'variants',
        res.mask
      );
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, 'node_eval.json'), JSON.stringify(res, null, 2) + '\n');
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
