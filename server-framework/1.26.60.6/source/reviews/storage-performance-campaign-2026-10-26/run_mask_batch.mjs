/**
 * Runs a batch of masks, saves their node_eval.json files, and returns summary statistics.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateMask } from './evaluate_mask.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error('Usage: node run_mask_batch.mjs <mask1> [mask2] ...');
    process.exit(1);
  }

  const summaries = [];

  for (const mask of args) {
    console.log(`Evaluating mask ${mask}...`);
    try {
      const res = await evaluateMask(mask, [16, 64, 256], 5);
      const outDir = path.join(__dirname, 'variants', res.mask);
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, 'node_eval.json'), JSON.stringify(res, null, 2) + '\n');

      const pop16 = res.populations['16'];
      const pop64 = res.populations['64'];
      const pop256 = res.populations['256'];

      // Calculate pooled p95 and max across all populations
      // Max of the p95s and max of the maxes
      const maxP95 = Math.max(pop16.full_transaction.p95, pop64.full_transaction.p95, pop256.full_transaction.p95);
      const maxTx = Math.max(pop16.full_transaction.max, pop64.full_transaction.max, pop256.full_transaction.max);
      const maxNotifyP95 = Math.max(pop16.notification.p95, pop64.notification.p95, pop256.notification.p95);
      const avgP50 = ((pop16.full_transaction.p50 + pop64.full_transaction.p50 + pop256.full_transaction.p50) / 3);

      const totalEncodes = pop16.operations.encode_count + pop64.operations.encode_count + pop256.operations.encode_count;
      const totalHashes = pop16.operations.hash_count + pop64.operations.hash_count + pop256.operations.hash_count;

      const summary = {
        mask: res.mask,
        passed: res.passed,
        targets_met: pop16.targets_met && pop64.targets_met && pop256.targets_met,
        avgP50: Number(avgP50.toFixed(3)),
        maxP95: Number(maxP95.toFixed(3)),
        maxTx: Number(maxTx.toFixed(3)),
        maxNotifyP95: Number(maxNotifyP95.toFixed(3)),
        totalEncodes,
        totalHashes,
        pop16: {
          p50: pop16.full_transaction.p50,
          p95: pop16.full_transaction.p95,
          max: pop16.full_transaction.max,
        },
        pop64: {
          p50: pop64.full_transaction.p50,
          p95: pop64.full_transaction.p95,
          max: pop64.full_transaction.max,
        },
        pop256: {
          p50: pop256.full_transaction.p50,
          p95: pop256.full_transaction.p95,
          max: pop256.full_transaction.max,
        },
      };

      summaries.push(summary);
      console.log(`Mask ${mask}: maxP95=${summary.maxP95}ms, maxTx=${summary.maxTx}ms, avgP50=${summary.avgP50}ms, encodes=${totalEncodes}, hashes=${totalHashes}`);
    } catch (err) {
      console.error(`Mask ${mask} failed:`, err);
      summaries.push({
        mask,
        passed: false,
        error: err.message,
      });
    }
  }

  console.log('\n--- BATCH SUMMARY ---');
  console.log(JSON.stringify(summaries, null, 2));
}

main().catch(console.error);
