/**
 * Local bundler for the operator-only Preview Town Notifications test pack.
 *
 * Outputs a disposable behavior pack under tests/notification-preview/.generated/preview_bp/
 * (gitignored via .generated/). Does not touch production packs or dist/.
 */

import { createRequire } from 'node:module';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const economyDir = resolve(__dirname, '..', '..');

export const PREVIEW_PACK_UUID = '4d89f353-4a42-4750-8021-cec912d6e602';

export function buildPreviewPack() {
  const outDir = resolve(__dirname, '.generated/preview_bp');
  const require = createRequire(import.meta.url);
  const esbuild = require(resolve(economyDir, 'node_modules/esbuild/lib/main.js'));

  const manifestSrc = resolve(__dirname, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestSrc, 'utf8'));
  if (manifest?.header?.uuid !== PREVIEW_PACK_UUID) {
    throw new Error(`Expected preview pack UUID ${PREVIEW_PACK_UUID}, got ${manifest?.header?.uuid}`);
  }

  const scriptsDir = resolve(outDir, 'scripts');
  mkdirSync(scriptsDir, { recursive: true });
  copyFileSync(manifestSrc, resolve(outDir, 'manifest.json'));

  const entryPoint = resolve(__dirname, 'src/main.ts');
  const outfile = resolve(scriptsDir, 'main.js');
  const result = esbuild.buildSync({
    entryPoints: [entryPoint],
    outfile,
    bundle: true,
    format: 'esm',
    target: 'es2022',
    platform: 'neutral',
    external: ['@minecraft/server', '@minecraft/server-ui'],
    logLevel: 'silent',
  });

  if (result.errors && result.errors.length > 0) {
    throw new Error(`Preview build failed with ${result.errors.length} error(s)`);
  }

  return {
    outDir,
    manifestPath: resolve(outDir, 'manifest.json'),
    scriptPath: outfile,
  };
}

if (process.argv[1] === __filename) {
  const built = buildPreviewPack();
  console.log(`[preview-build] Built disposable pack at ${built.outDir}`);
}
