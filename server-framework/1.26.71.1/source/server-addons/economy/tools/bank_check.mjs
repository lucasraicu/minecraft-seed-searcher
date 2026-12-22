import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { rmSync, mkdirSync } from 'node:fs';

const req = createRequire(import.meta.url);
const esbuild = req('esbuild');
const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');

const entries = [
  { name: 'bank_v2_test', file: resolve(root, 'tests/bank/bank_v2_test.ts') },
  { name: 'bank_renovation_test', file: resolve(root, 'tests/bank/bank_renovation_test.ts') },
  { name: 'bank_presentation_test', file: resolve(root, 'tests/bank/bank_presentation_test.ts') },
  { name: 'bank_design_lifecycle_test', file: resolve(root, 'tests/bank/bank_design_lifecycle_test.ts') },
  { name: 'bank_runtime_test', file: resolve(root, 'tests/bank/bank_runtime_test.ts') },
  { name: 'bank_access_guard_test', file: resolve(root, 'tests/bank/bank_access_guard_test.ts') },
  { name: 'bank_access_policy_test', file: resolve(root, 'tests/runtime/bank_access_policy_test.ts') },
  { name: 'tracker_compass_test', file: resolve(root, 'tests/runtime/tracker_compass_test.ts') },
];

const cacheDir = resolve(root, 'node_modules/.cache');
try {
  mkdirSync(cacheDir, { recursive: true });
} catch {}

let completedSuites = 0;

for (const entry of entries) {
  const outfile = resolve(cacheDir, `${entry.name}.cjs`);
  console.log(`[bank_check] Compiling entry: ${entry.file}`);
  try {
    esbuild.buildSync({
      entryPoints: [entry.file],
      bundle: true,
      platform: 'node',
      format: 'cjs',
      outfile,
      alias: {
        '@minecraft/server': resolve(root, 'tests/bank/mock_minecraft.ts')
      },
      external: ['node:test', 'node:assert', 'node:assert/strict']
    });

    console.log(`[bank_check] Running test runner for: ${entry.name}`);
    execFileSync(process.execPath, ['--test', outfile], {
      stdio: 'inherit',
      timeout: 120000
    });
    completedSuites++;
  } finally {
    try { rmSync(outfile, { force: true }); } catch {}
  }
}

if (completedSuites !== entries.length) {
  console.error(`[bank_check] Incomplete suite runs: ${completedSuites}/${entries.length}`);
  process.exit(1);
}

console.log(`[bank_check] All ${completedSuites}/${entries.length} test entries completed successfully.`);
