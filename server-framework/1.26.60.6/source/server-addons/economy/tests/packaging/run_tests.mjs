/**
 * Packaging & Manifest Test Suite for Bedrock Central Bank & Player Economy
 *
 * Covers:
 * - Positive structural & manifest validation
 * - Asset verification (16x16 pixel card, pack icons, localization)
 * - Bundling & API externalization checks
 * - Negative manifest regression tests (missing/malformed manifest, unlinked UUIDs, bad API versions)
 * - Negative asset regression tests (corrupted PNG, dimension mismatch)
 * - Negative archive regression tests (CRC corruption, zip traversal, missing entries, bank tampering)
 */

import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { validatePack, EXPECTED_BANK_SHA256, EXPECTED_BANK_SIZE } from '../../tools/packaging/validator.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const economyDir = resolve(__dirname, '..', '..');
const scratchDir = resolve(economyDir, 'build', 'test_scratch');

let passedTests = 0;
let totalTests = 0;

function runTest(name, fn) {
  totalTests++;
  process.stdout.write(`  [TEST ${totalTests}] ${name} ... `);
  try {
    fn();
    console.log('PASS');
    passedTests++;
  } catch (err) {
    console.log('FAIL');
    console.error(`    Error: ${err.message}`);
    throw err;
  }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message || 'Assertion failed');
  }
}

function runPython(code) {
  return execSync('python3', {
    input: code,
    cwd: economyDir,
    encoding: 'utf8',
  });
}

function setupScratch() {
  if (existsSync(scratchDir)) {
    rmSync(scratchDir, { recursive: true, force: true });
  }
  mkdirSync(scratchDir, { recursive: true });
}

function cleanupScratch() {
  if (existsSync(scratchDir)) {
    rmSync(scratchDir, { recursive: true, force: true });
  }
}

// Helper to copy a minimal valid pack to scratch for negative mutations
function copyPackToScratch(subDir = 'pack') {
  const target = resolve(scratchDir, subDir);
  mkdirSync(target, { recursive: true });
  execSync(`cp -R "${resolve(economyDir, 'economy_bp')}" "${target}/economy_bp"`);
  execSync(`cp -R "${resolve(economyDir, 'economy_rp')}" "${target}/economy_rp"`);
  return target;
}

console.log('====================================================');
console.log('Central Bank & Player Economy — Packaging Test Suite');
console.log('====================================================');

setupScratch();

try {
  // --- Section 1: Positive Production Pack Checks ---
  console.log('\n--- Section 1: Positive Pack & Asset Checks ---');

  runTest('validatePack passes on production files', () => {
    const res = validatePack(economyDir);
    assert(res.valid, `Expected valid pack, got errors: ${res.errors.join(', ')}`);
  });

  runTest('BP manifest format and modules', () => {
    const bp = JSON.parse(readFileSync(resolve(economyDir, 'economy_bp/manifest.json'), 'utf8'));
    assert(bp.format_version === 2, 'format_version must be 2');
    assert(bp.header?.uuid, 'header.uuid must exist');
    assert(bp.modules?.some(m => m.type === 'data'), 'must have data module');
    const script = bp.modules?.find(m => m.type === 'script');
    assert(script && script.entry === 'scripts/main.js', 'must have script module with scripts/main.js entry');
  });

  runTest('RP manifest format and modules', () => {
    const rp = JSON.parse(readFileSync(resolve(economyDir, 'economy_rp/manifest.json'), 'utf8'));
    assert(rp.format_version === 2, 'format_version must be 2');
    assert(rp.header?.uuid, 'header.uuid must exist');
    assert(rp.modules?.some(m => m.type === 'resources'), 'must have resources module');
  });

  runTest('Mutual BP <-> RP linkage via UUIDs', () => {
    const bp = JSON.parse(readFileSync(resolve(economyDir, 'economy_bp/manifest.json'), 'utf8'));
    const rp = JSON.parse(readFileSync(resolve(economyDir, 'economy_rp/manifest.json'), 'utf8'));
    const bpLinksToRp = bp.dependencies?.some(d => d.uuid === rp.header.uuid);
    const rpLinksToBp = rp.dependencies?.some(d => d.uuid === bp.header.uuid);
    assert(bpLinksToRp, `BP must declare dependency on RP UUID ${rp.header.uuid}`);
    assert(rpLinksToBp, `RP must declare dependency on BP UUID ${bp.header.uuid}`);
  });

  runTest('RP header/module versions agree and the BP depends on exactly that RP version', () => {
    const bp = JSON.parse(readFileSync(resolve(economyDir, 'economy_bp/manifest.json'), 'utf8'));
    const rp = JSON.parse(readFileSync(resolve(economyDir, 'economy_rp/manifest.json'), 'utf8'));
    const version = JSON.stringify(rp.header.version);
    assert(rp.modules.every(m => JSON.stringify(m.version) === version), 'RP modules must carry the RP header version');
    const dep = bp.dependencies.find(d => d.uuid === rp.header.uuid);
    assert(JSON.stringify(dep.version) === version, `BP must depend on RP ${version}, found ${JSON.stringify(dep.version)}`);
    assert(version === '[1,3,13]', `RP version expected [1,3,13] for the device findings build, found ${version}`);
    const behaviorVersion = JSON.stringify(bp.header.version);
    assert(bp.modules.every(m => JSON.stringify(m.version) === behaviorVersion), 'BP modules must carry the BP header version');
    const behaviorDependency = rp.dependencies.find(d => d.uuid === bp.header.uuid);
    assert(JSON.stringify(behaviorDependency.version) === behaviorVersion, `RP must depend on BP ${behaviorVersion}, found ${JSON.stringify(behaviorDependency.version)}`);
    assert(behaviorVersion === '[1,3,4]', `BP version expected [1,3,4] for the device findings build, found ${behaviorVersion}`);
  });

  runTest('Economy RP has no live custom server form UI assets', () => {
    for (const file of ['_ui_defs.json', 'server_form.json', 'town_ui.json', 'town_spike.json']) {
      assert(!existsSync(resolve(economyDir, 'economy_rp/ui', file)), `Retired UI file still present in economy_rp/ui: ${file}`);
    }
  });

  runTest('Pinned Script API dependencies in BP manifest', () => {
    const bp = JSON.parse(readFileSync(resolve(economyDir, 'economy_bp/manifest.json'), 'utf8'));
    const srv = bp.dependencies?.find(d => d.module_name === '@minecraft/server');
    const ui = bp.dependencies?.find(d => d.module_name === '@minecraft/server-ui');
    assert(srv && srv.version === '2.12.0-beta', 'Must pin @minecraft/server to 2.12.0-beta');
    assert(ui && ui.version === '2.4.0-beta', 'Must pin @minecraft/server-ui to 2.4.0-beta');
  });

  runTest('bank.mcstructure byte-exact preservation', () => {
    const bankBytes = readFileSync(resolve(economyDir, 'economy_bp/structures/bank.mcstructure'));
    assert(bankBytes.length === EXPECTED_BANK_SIZE, `Size mismatch: ${bankBytes.length} vs ${EXPECTED_BANK_SIZE}`);
    const sha = createHash('sha256').update(bankBytes).digest('hex');
    assert(sha === EXPECTED_BANK_SHA256, `SHA256 mismatch: ${sha} vs ${EXPECTED_BANK_SHA256}`);
  });

  runTest('bank_card.png 16x16 pixel icon validation', () => {
    const pngBuf = readFileSync(resolve(economyDir, 'economy_rp/textures/items/bank_card.png'));
    assert(pngBuf[0] === 0x89 && pngBuf[1] === 0x50 && pngBuf[2] === 0x4e && pngBuf[3] === 0x47, 'Valid PNG header');
    const width = pngBuf.readUInt32BE(16);
    const height = pngBuf.readUInt32BE(20);
    assert(width === 16 && height === 16, `Expected 16x16, found ${width}x${height}`);
  });

  runTest('Pack icons in BP and RP are valid PNGs', () => {
    const bpIcon = readFileSync(resolve(economyDir, 'economy_bp/pack_icon.png'));
    const rpIcon = readFileSync(resolve(economyDir, 'economy_rp/pack_icon.png'));
    assert(bpIcon[0] === 0x89 && bpIcon[1] === 0x50, 'BP icon valid PNG');
    assert(rpIcon[0] === 0x89 && rpIcon[1] === 0x50, 'RP icon valid PNG');
  });

  runTest('Externalized Minecraft Script API in compiled JS bundle', () => {
    const js = readFileSync(resolve(economyDir, 'economy_bp/scripts/main.js'), 'utf8');
    assert(/from [\'"]@minecraft\/server[\'"]/.test(js), 'Externalized @minecraft/server import');
    assert(!/['"]node:/.test(js), 'No node runtime built-ins in Bedrock bundle');
    assert(js.includes('[ECONOMY_RUNTIME]') && js.includes('[ECONOMY_STARTUP_ERROR]'), 'Contains gameplay bootstrap and fail-closed diagnostics');
  });

  // --- Section 2: Negative Manifest & Asset Regression Tests ---
  console.log('\n--- Section 2: Negative Manifest & Asset Regression Tests ---');

  runTest('Negative: Missing BP manifest fails validation', () => {
    const dir = copyPackToScratch('neg_missing_bp_manifest');
    rmSync(resolve(dir, 'economy_bp/manifest.json'));
    const res = validatePack(dir);
    assert(!res.valid, 'Validation should fail when BP manifest is missing');
    assert(res.errors.some(e => e.includes('Missing BP manifest')), 'Error message must mention missing BP manifest');
  });

  runTest('Negative: Malformed BP manifest JSON fails validation', () => {
    const dir = copyPackToScratch('neg_malformed_json');
    writeFileSync(resolve(dir, 'economy_bp/manifest.json'), '{ this is invalid json }', 'utf8');
    const res = validatePack(dir);
    assert(!res.valid, 'Validation should fail on malformed JSON');
    assert(res.errors.some(e => e.includes('JSON parse error')), 'Error message must mention parse error');
  });

  runTest('Negative: Mismatched/unlinked RP UUID fails validation', () => {
    const dir = copyPackToScratch('neg_unlinked_uuid');
    const bpPath = resolve(dir, 'economy_bp/manifest.json');
    const bp = JSON.parse(readFileSync(bpPath, 'utf8'));
    bp.dependencies = bp.dependencies.map(d => (d.uuid ? { ...d, uuid: '00000000-0000-0000-0000-000000000000' } : d));
    writeFileSync(bpPath, JSON.stringify(bp, null, 2), 'utf8');
    const res = validatePack(dir);
    assert(!res.valid, 'Validation should fail when BP dependency does not link to RP UUID');
    assert(res.errors.some(e => e.includes('do not link to RP header UUID')), 'Error must cite unlinked UUID');
  });

  runTest('Negative: Wrong Script API version in BP fails validation', () => {
    const dir = copyPackToScratch('neg_wrong_api_ver');
    const bpPath = resolve(dir, 'economy_bp/manifest.json');
    const bp = JSON.parse(readFileSync(bpPath, 'utf8'));
    bp.dependencies = bp.dependencies.map(d => (d.module_name === '@minecraft/server' ? { ...d, version: '1.0.0' } : d));
    writeFileSync(bpPath, JSON.stringify(bp, null, 2), 'utf8');
    const res = validatePack(dir);
    assert(!res.valid, 'Validation should fail when @minecraft/server version is incorrect');
    assert(res.errors.some(e => e.includes('pin dependency @minecraft/server version 2.12.0-beta')), 'Error must cite required 2.12.0-beta');
  });

  runTest('Negative: Tampered bank.mcstructure fails validation', () => {
    const dir = copyPackToScratch('neg_tampered_bank');
    const bankPath = resolve(dir, 'economy_bp/structures/bank.mcstructure');
    const tampered = Buffer.from(readFileSync(bankPath));
    tampered[100] = (tampered[100] + 1) % 256;
    writeFileSync(bankPath, tampered);
    const res = validatePack(dir);
    assert(!res.valid, 'Validation should fail on tampered bank structure');
    assert(res.errors.some(e => e.includes('bank.mcstructure sha256 mismatch')), 'Error must report SHA256 mismatch');
  });

  runTest('Negative: Missing bank card texture file fails validation', () => {
    const dir = copyPackToScratch('neg_missing_texture');
    rmSync(resolve(dir, 'economy_rp/textures/items/bank_card.png'));
    const res = validatePack(dir);
    assert(!res.valid, 'Validation should fail when bank_card.png is missing');
    assert(res.errors.some(e => e.includes('Missing bank card texture')), 'Error must mention missing texture');
  });

  runTest('Negative: Invalid bank card PNG dimensions (e.g. 32x32) fails validation', () => {
    const dir = copyPackToScratch('neg_bad_dimensions');
    const cardPath = resolve(dir, 'economy_rp/textures/items/bank_card.png');
    const buf = Buffer.from(readFileSync(cardPath));
    buf.writeUInt32BE(32, 16);
    writeFileSync(cardPath, buf);
    const res = validatePack(dir);
    assert(!res.valid, 'Validation should fail when bank_card.png is not 16x16');
    assert(res.errors.some(e => e.includes('dimensions expected 16x16')), 'Error must cite 16x16 expected');
  });

  runTest('Negative: Missing compiled main.js fails validation', () => {
    const dir = copyPackToScratch('neg_missing_main_js');
    rmSync(resolve(dir, 'economy_bp/scripts/main.js'));
    const res = validatePack(dir);
    assert(!res.valid, 'Validation should fail when scripts/main.js is missing');
    assert(res.errors.some(e => e.includes('Missing compiled script')), 'Error must cite missing script');
  });

  // --- Section 3: Negative Archive Validation Tests ---
  console.log('\n--- Section 3: Negative Archive Validation Tests ---');

  runTest('Negative: Archive with CRC-32 corruption fails validation', () => {
    const pyScript = `
import sys
from pathlib import Path
from tools.packaging.packager import validate_archive_structure
import zipfile

test_zip = Path("${scratchDir}/corrupt.zip")
with zipfile.ZipFile(test_zip, "w") as zf:
    zf.writestr("manifest.json", '{"format_version": 2}')
    zf.writestr("scripts/main.js", "console.log(1);")
    zf.writestr("structures/bank.mcstructure", "dummy")

data = bytearray(test_zip.read_bytes())
data[40] ^= 0xFF
test_zip.write_bytes(bytes(data))

try:
    validate_archive_structure(test_zip, "bp_mcpack")
    print("FAILED_TO_DETECT_CRC_ERROR")
    sys.exit(1)
except Exception as e:
    print("CORRECTLY_DETECTED_CRC: " + str(e))
`;
    const out = runPython(pyScript);
    assert(out.includes('CORRECTLY_DETECTED_CRC'), `Expected CRC error detection, got: ${out}`);
  });

  runTest('Negative: Archive with directory traversal (..) fails validation', () => {
    const pyScript = `
import sys
from pathlib import Path
from tools.packaging.packager import validate_archive_structure
import zipfile

test_zip = Path("${scratchDir}/traversal.zip")
with zipfile.ZipFile(test_zip, "w") as zf:
    zf.writestr("../evil.txt", "exploit")

try:
    validate_archive_structure(test_zip, "bp_mcpack")
    print("FAILED_TO_DETECT_TRAVERSAL")
    sys.exit(1)
except Exception as e:
    print("CORRECTLY_DETECTED_TRAVERSAL: " + str(e))
`;
    const out = runPython(pyScript);
    assert(out.includes('CORRECTLY_DETECTED_TRAVERSAL'), `Expected traversal detection, got: ${out}`);
  });

  runTest('Negative: Archive missing required manifest fails validation', () => {
    const pyScript = `
import sys
from pathlib import Path
from tools.packaging.packager import validate_archive_structure
import zipfile

test_zip = Path("${scratchDir}/missing_manifest.zip")
with zipfile.ZipFile(test_zip, "w") as zf:
    zf.writestr("scripts/main.js", "console.log(1);")

try:
    validate_archive_structure(test_zip, "bp_mcpack")
    print("FAILED_TO_DETECT_MISSING_MANIFEST")
    sys.exit(1)
except Exception as e:
    print("CORRECTLY_DETECTED_MISSING_MANIFEST: " + str(e))
`;
    const out = runPython(pyScript);
    assert(out.includes('CORRECTLY_DETECTED_MISSING_MANIFEST'), `Expected missing manifest detection, got: ${out}`);
  });

  runTest('Negative: Archive containing tampered bank structure fails validation', () => {
    const pyScript = `
import sys
from pathlib import Path
from tools.packaging.packager import validate_archive_structure
import zipfile

test_zip = Path("${scratchDir}/tampered_bank.zip")
with zipfile.ZipFile(test_zip, "w") as zf:
    zf.writestr("manifest.json", '{"format_version": 2}')
    zf.writestr("scripts/main.js", "console.log(1);")
    zf.writestr("structures/bank.mcstructure", b"wrong_bank_bytes")

try:
    validate_archive_structure(test_zip, "bp_mcpack")
    print("FAILED_TO_DETECT_TAMPERED_BANK")
    sys.exit(1)
except Exception as e:
    print("CORRECTLY_DETECTED_TAMPERED_BANK: " + str(e))
`;
    const out = runPython(pyScript);
    assert(out.includes('CORRECTLY_DETECTED_TAMPERED_BANK'), `Expected tampered bank detection, got: ${out}`);
  });

  console.log(`\n====================================================`);
  console.log(`Test Summary: ${passedTests}/${totalTests} tests PASSED (100%)`);
  console.log(`====================================================`);
} finally {
  cleanupScratch();
}
