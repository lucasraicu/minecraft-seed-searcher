import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { run } from 'node:test';
import { spec } from 'node:test/reporters';

function findAncestorNodeModules(startDir) {
  let cur = path.resolve(startDir);
  while (true) {
    const candidate = path.join(cur, 'node_modules');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const nmDir = findAncestorNodeModules(rootDir) || findAncestorNodeModules(process.cwd());
if (!nmDir) {
  console.error('[core_check] Could not locate ancestor node_modules');
  process.exit(1);
}

const req = createRequire(path.join(nmDir, 'dummy.js'));
const ts = req('typescript');
const esbuild = req('esbuild');

const startTime = Date.now();
const tsconfigPath = path.resolve(rootDir, 'tsconfig.core.json');

console.log('[core_check] Starting validation...');
console.log(`[core_check] tsconfig: ${tsconfigPath}`);

// 1. TypeScript Strict Verification
console.log('[core_check] Running strict TypeScript type checking...');
const configFile = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
if (configFile.error) {
  console.error('[core_check] Error reading tsconfig:', configFile.error.messageText);
  process.exit(1);
}

const parsedConfig = ts.parseJsonConfigFileContent(
  configFile.config,
  ts.sys,
  rootDir,
  undefined,
  tsconfigPath
);

const program = ts.createProgram({
  rootNames: parsedConfig.fileNames,
  options: parsedConfig.options,
});

const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length > 0) {
  console.error(`[core_check] TypeScript type check failed with ${diagnostics.length} error(s):`);
  for (const diag of diagnostics) {
    const message = ts.flattenDiagnosticMessageText(diag.messageText, '\n');
    if (diag.file && diag.start !== undefined) {
      const { line, character } = diag.file.getLineAndCharacterOfPosition(diag.start);
      console.error(`  ${diag.file.fileName}:${line + 1}:${character + 1} - ${message}`);
    } else {
      console.error(`  ${message}`);
    }
  }
  process.exit(1);
}
console.log('[core_check] TypeScript strict type check PASSED (0 errors).');

// 2. esbuild Compilation
console.log('[core_check] Compiling with esbuild...');
const outDir = path.resolve(rootDir, 'tests/core/.generated');

try {
  await esbuild.build({
    entryPoints: parsedConfig.fileNames,
    outdir: outDir,
    bundle: false,
    platform: 'node',
    target: 'node20',
    format: 'esm',
    sourcemap: true,
  });
  console.log(`[core_check] Compilation succeeded -> ${outDir}`);
  const cowRuntime = path.resolve(rootDir, 'src/core/cow_runtime.mjs');
  if (fs.existsSync(cowRuntime)) fs.copyFileSync(cowRuntime, path.resolve(outDir, 'src/core/cow_runtime.mjs'));
} catch (err) {
  console.error('[core_check] esbuild compilation failed:', err);
  process.exit(1);
}

// 3. Run Node.js Test Suite
console.log('[core_check] Running unit tests...');
const generatedTestsDir = path.resolve(outDir, 'tests/core');
const testFiles = fs
  .readdirSync(generatedTestsDir)
  .filter((f) => f.endsWith('_test.js'))
  .map((f) => path.join(generatedTestsDir, f));

console.log(`[core_check] Found ${testFiles.length} test files:`);
for (const tf of testFiles) {
  console.log(`  - ${path.basename(tf)}`);
}

let testPassed = 0;
let testFailed = 0;
let testTotal = 0;

const stream = run({
  files: testFiles,
  concurrency: false,
});

stream.on('test:pass', (t) => {
  // Only count leaf tests, not describe suites
  if (t.nesting > 0 || !t.name.startsWith('EconomyEngine') && !t.name.startsWith('Storage')) {
    testPassed++;
  }
});

stream.on('test:fail', (t) => {
  testFailed++;
  console.error(`[FAIL] ${t.name}`);
  if (t.details && t.details.error) {
    console.error(t.details.error);
  }
});

stream.compose(new spec()).pipe(process.stdout);

await new Promise((resolve) => {
  stream.on('end', resolve);
});

testTotal = testPassed + testFailed;
const durationSec = ((Date.now() - startTime) / 1000).toFixed(2);
const memUsageMB = (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2);

console.log('\n==================================================');
console.log(`[core_check] Test Summary: ${testPassed}/${testTotal} passed (${testFailed} failed)`);
console.log(`[core_check] Total duration: ${durationSec}s`);
console.log(`[core_check] Memory heap used: ${memUsageMB} MB`);
console.log('==================================================');

if (testFailed > 0) {
  process.exit(1);
} else {
  console.log('[core_check] All checks and tests PASSED successfully.');
  process.exit(0);
}
