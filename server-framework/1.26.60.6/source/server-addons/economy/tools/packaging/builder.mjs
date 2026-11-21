/**
 * Builder for Bedrock Central Bank & Player Economy Addon
 *
 * Compiles TypeScript source to bundled ESM JavaScript in economy_bp/scripts/main.js
 * Externalizes all Bedrock Script API modules (@minecraft/server, @minecraft/server-ui, etc.)
 */

import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const economyDir = resolve(__dirname, '..', '..');

export function buildAddon() {
  const require = createRequire(import.meta.url);
  const esbuild = require('esbuild');

  // Native auction capabilities may not survive changes to tested custody/ledger sources.
  execFileSync('python3', [resolve(economyDir, 'tools/packaging/auction_qualification.py')], { stdio: 'inherit', timeout: 120000 });

  // Fail before bundling if the authored layout or fresh template is invalid.
  execFileSync('python3', [resolve(economyDir, 'tools/prepare_bank.py'), '--prepare'], { stdio: 'inherit', timeout: 120000 });
  execFileSync('python3', [resolve(economyDir, 'tools/generate_bank_setup.py')], { stdio: 'inherit', timeout: 120000 });

  execFileSync('python3', [resolve(economyDir, 'tools/packaging/structure_grounding.py')], { stdio: 'inherit', timeout: 120000 });
  execFileSync('python3', [resolve(economyDir, 'tools/packaging/arena_geometry.py')], { stdio: 'inherit', timeout: 120000 });

  execFileSync('python3', [resolve(economyDir, 'tools/packaging/civic_catalog.py')], { stdio: 'inherit', timeout: 120000 });

  // Ensure assets are up-to-date
  execFileSync('python3', [resolve(__dirname, 'board_labels.py')], { stdio: 'inherit', timeout: 120000 });
  const assetGen = resolve(__dirname, 'generate_assets.py');
  if (existsSync(assetGen)) {
    console.log('[build] Ensuring asset files exist...');
    execFileSync('python3', [assetGen], { stdio: 'inherit', timeout: 120000 });
  }

  // Evaluate competitive proof after the independent bank/auction generators;
  // package validation also verifies each generated module independently.
  execFileSync('python3', [resolve(economyDir, 'tools/generate_competitive_qualification.py')], { stdio: 'inherit', timeout: 120000 });
  const entryPoint = resolve(economyDir, 'src/main.ts');
  const scriptsDir = resolve(economyDir, 'economy_bp/scripts');
  if (!existsSync(scriptsDir)) {
    mkdirSync(scriptsDir, { recursive: true });
  }
  const outfile = resolve(scriptsDir, 'main.js');

  console.log(`[build] Compiling ${entryPoint} -> ${outfile}`);
  const result = esbuild.buildSync({
    entryPoints: [entryPoint],
    outfile,
    bundle: true,
    format: 'esm',
    target: 'es2022',
    platform: 'neutral',
    external: [
      '@minecraft/server',
      '@minecraft/server-ui',
      '@minecraft/server-admin',
      '@minecraft/server-gametest',
      '@minecraft/server-net',
      '@minecraft/common',
      '@minecraft/vanilla-data',
    ],
    logLevel: 'info',
  });

  if (result.errors && result.errors.length > 0) {
    throw new Error(`Build failed with ${result.errors.length} errors`);
  }

  console.log('[build] Build completed successfully.');
  return outfile;
}

if (process.argv[1] === __filename) {
  buildAddon();
}
