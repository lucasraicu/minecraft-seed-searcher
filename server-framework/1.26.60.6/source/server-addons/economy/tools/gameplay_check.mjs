import { createRequire } from 'node:module';
import { cpSync, mkdirSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const tests = resolve(root, 'tests/gameplay');
execFileSync('python3',[resolve(root,'tools/menu_label_boundary.py')],{cwd:root,stdio:'inherit'});
execFileSync('python3',[resolve(tests,'menu_labels_boundary_test.py')],{cwd:root,stdio:'inherit'});
const generated = resolve(tests, '.generated');
mkdirSync(generated, { recursive: true });
cpSync(resolve(root, 'src/core'), resolve(generated, 'core'), { recursive: true });
execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '--project', resolve(root, 'tsconfig.json')], {
  cwd: root, timeout: 120000, stdio: 'inherit'
});
const names = readdirSync(tests).filter(n => n.endsWith('_test.ts'))
  .filter(n => !process.argv.includes('--without-ba') || n !== 'ba_chunks_retry_test.ts');
const mock = resolve(tests, 'mock_minecraft.ts');
require('esbuild').buildSync({
  entryPoints: names.map(n => resolve(tests, n)),
  outdir: resolve(generated, 'tests'), bundle: true, platform: 'node', format: 'cjs',
  outExtension: { '.js': '.cjs' },
  alias: { '@minecraft/server': mock, '@minecraft/server-ui': mock },
});
execFileSync(process.execPath, ['--test', resolve(tests, 'menu_inventory_boundary.mjs'), ...names.map(n => resolve(generated, 'tests', n.replace(/\.ts$/, '.cjs')))], {
  cwd: root, timeout: 120000, stdio: 'inherit'
});
