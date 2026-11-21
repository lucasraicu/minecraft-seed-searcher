import { spawnSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const testFile = resolve(__dirname, '../tests/runtime/runtime.test.mjs');

console.log(`[runtime_check] Running runtime platform tests: ${testFile}`);
const proc = spawnSync('node', ['--test', testFile], { stdio: 'inherit', timeout: 120000 });

if (proc.status !== 0) {
  console.error(`[runtime_check] Runtime tests failed with status ${proc.status}`);
  process.exit(proc.status || 1);
} else {
  console.log('[runtime_check] All runtime unit checks passed successfully.');
  process.exit(0);
}
