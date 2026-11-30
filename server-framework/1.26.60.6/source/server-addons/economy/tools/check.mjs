/**
 * Entry point check dispatcher for Bedrock Central Bank & Player Economy
 *
 * Dispatches exact check modes:
 * - typecheck
 * - test
 * - build
 * - validate:pack
 * - package
 * - verify:dist
 */

import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const economyDir = resolve(__dirname, '..');
const workspaceDir = resolve(economyDir, '..', '..');

// Find coordinator-provided node_modules
function findTsc() {
  return createRequire(import.meta.url).resolve('typescript/bin/tsc');
}

async function main() {
  const mode = process.argv[2];
  if (!mode) {
    console.error('Usage: node check.mjs <typecheck|test|build|validate:pack|package|verify:dist>');
    process.exit(1);
  }

  console.log(`[check] Dispatching mode: ${mode}`);

  try {
    switch (mode) {
      case 'typecheck': {
        const tscBin = findTsc();
        const tsconfig = resolve(economyDir, 'tsconfig.json');
        console.log(`[typecheck] Running tsc with ${tsconfig}...`);
        const out = execFileSync(process.execPath, [tscBin, '--project', tsconfig], {
          encoding: 'utf8',
          timeout: 120000,
          cwd: economyDir,
        });
        if (out) console.log(out);
        console.log('[typecheck] PASS: TypeScript strict compilation succeeded with 0 errors.');
        break;
      }

      case 'build': {
        const { buildAddon } = await import('./packaging/builder.mjs');
        const outfile = buildAddon();
        console.log(`[build] PASS: Bundle created at ${outfile}`);
        break;
      }

      case 'validate:pack': {
        execFileSync('python3', [resolve(economyDir, 'tools/packaging/world_board_icons.py'), '--check'], { stdio: 'inherit', timeout: 30000, cwd: economyDir });
        const { validatePack } = await import('./packaging/validator.mjs');
        const res = validatePack(economyDir);
        if (!res.valid) {
          console.error('[validate:pack] FAIL: Pack validation failed with errors:');
          for (const err of res.errors) console.error(`  - ${err}`);
          process.exit(1);
        }
        console.log('[validate:pack] PASS: Pack structure, manifests, linkage, assets, and bank structure verified.');
        break;
      }

      case 'package': {
        // Ensure pack is validated first
        const { validatePack } = await import('./packaging/validator.mjs');
        const valRes = validatePack(economyDir);
        if (!valRes.valid) {
          console.error('[package] Cannot package: pack validation failed:');
          for (const err of valRes.errors) console.error(`  - ${err}`);
          process.exit(1);
        }
        const packagerPy = resolve(economyDir, 'tools/packaging/packager.py');
        console.log(`[package] Running python packager: ${packagerPy}...`);
        execFileSync('python3', [packagerPy], { stdio: 'inherit', timeout: 120000, cwd: economyDir });
        console.log('[package] PASS: All archives generated and structurally validated.');
        break;
      }

      case 'verify:dist': {
        const { verifyDist } = await import('./packaging/verifier.mjs');
        const res = verifyDist(economyDir);
        if (!res.valid) {
          console.error('[verify:dist] FAIL: Dist verification failed:');
          for (const err of res.errors) console.error(`  - ${err}`);
          process.exit(1);
        }
        console.log('[verify:dist] PASS: Distribution artifacts and checksums verified.');
        break;
      }

      case 'test': {
        for (const runner of ['core_check.mjs', 'runtime_check.mjs', 'bank_check.mjs', 'gameplay_check.mjs']) {
          execFileSync(process.execPath, [resolve(economyDir, 'tools', runner)], { stdio: 'inherit', timeout: 120000, cwd: economyDir });
        }
        execFileSync('python3', [resolve(economyDir, 'tests/packaging/competitive_qualification_test.py')], { stdio: 'inherit', timeout: 120000, cwd: economyDir });
        execFileSync('python3', [resolve(economyDir, 'tests/packaging/qualification_test.py')], { stdio: 'inherit', timeout: 240000, cwd: economyDir });
        execFileSync(process.execPath, [resolve(economyDir, 'tests/packaging/run_tests.mjs')], { stdio: 'inherit', timeout: 120000, cwd: economyDir });
        console.log('[test] PASS: Core, runtime, gameplay and packaging suites passed.');
        break;
      }

      default:
        console.error(`Unknown mode: ${mode}`);
        process.exit(1);
    }
  } catch (err) {
    console.error(`[check] ERROR executing mode '${mode}':`, err.message || err);
    if (err.stdout) console.error('stdout:', err.stdout);
    if (err.stderr) console.error('stderr:', err.stderr);
    process.exit(1);
  }
}

main();
