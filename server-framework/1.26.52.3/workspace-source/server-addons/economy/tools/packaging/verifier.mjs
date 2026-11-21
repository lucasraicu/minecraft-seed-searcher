/**
 * Distribution Verifier for Bedrock Central Bank & Player Economy Addon
 *
 * Verifies exact deliverables in dist/:
 * - Central_Bank_Economy.mcaddon
 * - economy_bp.mcpack
 * - economy_rp.mcpack
 * - Central_Bank_Economy_BDS.zip
 * - build-metadata.json
 * - SHA256SUMS
 */

import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const economyDir = resolve(__dirname, '..', '..');

const REQUIRED_ARTIFACTS = [
  'Central_Bank_Economy.mcaddon',
  'economy_bp.mcpack',
  'economy_rp.mcpack',
  'Central_Bank_Economy_BDS.zip',
  'build-metadata.json',
];

export function verifyDist(customEconomyDir = economyDir) {
  const distDir = resolve(customEconomyDir, 'dist');
  const errors = [];
  const checkedFiles = [];

  if (!existsSync(distDir)) {
    errors.push(`dist directory does not exist at ${distDir}`);
    return { valid: false, errors, checkedFiles };
  }

  // 1. Strict SHA256SUMS verification (exact required set of 5 entries)
  const sumsPath = resolve(distDir, 'SHA256SUMS');
  if (!existsSync(sumsPath)) {
    errors.push(`Missing SHA256SUMS in ${distDir}`);
    return { valid: false, errors, checkedFiles };
  }

  const lines = readFileSync(sumsPath, 'utf8').trim().split('\n').filter(Boolean);
  const manifestFilenames = new Set();

  for (const line of lines) {
    const parts = line.trim().split(/\s+/);
    if (parts.length !== 2) {
      errors.push(`Malformed SHA256SUMS line: '${line}'`);
      continue;
    }
    const [expectedHash, filename] = parts;
    if (filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
      errors.push(`Security: invalid path or directory traversal in SHA256SUMS: ${filename}`);
      continue;
    }
    if (manifestFilenames.has(filename)) {
      errors.push(`Duplicate entry in SHA256SUMS: ${filename}`);
      continue;
    }
    manifestFilenames.add(filename);

    const filePath = resolve(distDir, filename);
    if (!existsSync(filePath)) {
      errors.push(`File in SHA256SUMS not found on disk: ${filename}`);
      continue;
    }
    const fileBytes = readFileSync(filePath);
    const actualHash = createHash('sha256').update(fileBytes).digest('hex');
    if (actualHash !== expectedHash) {
      errors.push(`Hash mismatch for ${filename}: expected ${expectedHash}, got ${actualHash}`);
    } else {
      checkedFiles.push({ filename, size: fileBytes.length, hash: actualHash });
    }
  }

  for (const req of REQUIRED_ARTIFACTS) {
    if (!manifestFilenames.has(req)) {
      errors.push(`SHA256SUMS missing required artifact: ${req}`);
    }
  }
  for (const found of manifestFilenames) {
    if (!REQUIRED_ARTIFACTS.includes(found)) {
      errors.push(`Forbidden extra artifact found in SHA256SUMS: ${found}`);
    }
  }

  // 2. Validate build-metadata.json
  const metaPath = resolve(distDir, 'build-metadata.json');
  if (!existsSync(metaPath)) {
    errors.push(`Missing build-metadata.json in ${distDir}`);
  } else {
    try {
      const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
      if (meta.addon_name !== 'Central Bank & Player Economy') {
        errors.push(`Invalid addon_name in build-metadata.json: ${meta.addon_name}`);
      }
      if (!meta.bank_structure?.sha256 || !meta.bank_structure?.size_bytes) {
        errors.push(`Missing bank_structure metadata in build-metadata.json`);
      }
      if (meta.bank_structure?.identifier !== 'economy:bank_empty') {
        errors.push(`Invalid bank_structure identifier in build-metadata.json: ${meta.bank_structure?.identifier}`);
      }
      if (!meta.qualification || !meta.qualification.release_status) {
        errors.push(`build-metadata.json missing valid qualification report`);
      }
    } catch (e) {
      errors.push(`Error parsing build-metadata.json: ${e.message}`);
    }
  }

  // 3. Run structural archive validation via execFileSync without shell interpolation
  try {
    const pyScript = resolve(customEconomyDir, 'tools', 'packaging', 'packager.py');
    const pyOut = execFileSync('python3', [pyScript, '--verify-dist', customEconomyDir], {
      timeout: 120000,
      encoding: 'utf8',
    });
    if (!pyOut.includes('ALL_ARCHIVES_STRUCTURALLY_VALID')) {
      errors.push(`Structural archive validation failed: ${pyOut}`);
    }
  } catch (e) {
    errors.push(`Archive validation error: ${e.message}`);
  }

  return {
    valid: errors.length === 0,
    errors,
    checkedFiles,
  };
}

if (process.argv[1] === __filename) {
  const result = verifyDist();
  if (!result.valid) {
    console.error('Distribution verification FAILED:');
    for (const e of result.errors) {
      console.error(`  - ${e}`);
    }
    process.exit(1);
  } else {
    console.log('Distribution verification PASSED:');
    for (const f of result.checkedFiles) {
      console.log(`  - ${f.filename}: ${f.size} bytes (sha256: ${f.hash})`);
    }
  }
}
