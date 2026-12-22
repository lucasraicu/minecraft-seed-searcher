// Dedicated reward tests: no changes to shared Minecraft mocks or runtime wrappers.
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(process.env.CROWN_NODE_MODULES ? resolve(process.env.CROWN_NODE_MODULES, 'crown-check.cjs') : import.meta.url);
const output = mkdtempSync(resolve(tmpdir(), 'crown-tests-'));
try {
  require('esbuild').buildSync({ entryPoints: [resolve(root, 'tests/crown/crown_items_test.ts')],
    outfile: resolve(output, 'crown-items.cjs'), bundle: true, platform: 'node', format: 'cjs',
    alias: { '@minecraft/server': resolve(root, 'tests/crown/mock_crown_minecraft.ts') } });
  require('esbuild').buildSync({ entryPoints: [resolve(root, 'tests/core/crown_rewards_test.ts')],
    outfile: resolve(output, 'crown-rewards.cjs'), bundle: true, platform: 'node', format: 'cjs' });
  execFileSync(process.execPath, ['--test', resolve(output, 'crown-items.cjs'), resolve(output, 'crown-rewards.cjs')], { stdio: 'inherit', timeout: 120000 });
} finally { rmSync(output, { recursive: true, force: true }); }
