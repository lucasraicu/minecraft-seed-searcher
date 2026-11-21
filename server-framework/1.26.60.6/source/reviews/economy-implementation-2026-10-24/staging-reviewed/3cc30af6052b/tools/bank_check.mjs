import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';

const req = createRequire(import.meta.url);
const esbuild = req('esbuild');
const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const outfile = resolve(root, 'node_modules/.cache/bank_runtime_test.cjs');

try {
  esbuild.buildSync({
    entryPoints: [resolve(root, 'tests/bank/bank_runtime_test.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile,
    alias: {
      '@minecraft/server': resolve(root, 'tests/bank/mock_minecraft.ts')
    },
    external: ['node:test', 'node:assert', 'node:assert/strict']
  });
  execFileSync(process.execPath, ['--test', outfile], {
    stdio: 'inherit',
    timeout: 120000
  });
} finally {
  try { rmSync(outfile, { force: true }); } catch {}
}
