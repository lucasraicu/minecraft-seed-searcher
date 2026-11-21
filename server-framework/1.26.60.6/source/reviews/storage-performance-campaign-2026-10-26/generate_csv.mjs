import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const variantsDir = path.join(__dirname, 'variants');

const masks = fs.readdirSync(variantsDir).filter(m => /^[01]{5}$/.test(m)).sort();

const rows = [
  [
    'mask',
    'factorA',
    'factorB',
    'factorC',
    'factorD',
    'factorE',
    'population',
    'p50_ms',
    'p95_ms',
    'max_ms',
    'avg_ms',
    'notify_p95_ms',
    'encode_count',
    'hash_count',
    'targets_met',
    'status'
  ]
];

for (const mask of masks) {
  const jsonPath = path.join(variantsDir, mask, 'node_eval.json');
  if (!fs.existsSync(jsonPath)) continue;
  const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

  for (const pop of ['16', '64', '256']) {
    const p = data.populations[pop];
    rows.push([
      mask,
      data.factors.A ? '1' : '0',
      data.factors.B ? '1' : '0',
      data.factors.C ? '1' : '0',
      data.factors.D ? '1' : '0',
      data.factors.E ? '1' : '0',
      pop,
      p.full_transaction.p50.toFixed(3),
      p.full_transaction.p95.toFixed(3),
      p.full_transaction.max.toFixed(3),
      p.full_transaction.avg.toFixed(3),
      p.notification.p95.toFixed(3),
      p.operations.encode_count,
      p.operations.hash_count,
      p.targets_met ? 'true' : 'false',
      data.passed ? 'PASS' : 'FAIL'
    ]);
  }
}

const csv = rows.map(r => r.join(',')).join('\n') + '\n';
fs.writeFileSync(path.join(__dirname, 'COMPARISON.csv'), csv);
console.log(`Generated COMPARISON.csv with ${rows.length - 1} data rows.`);
