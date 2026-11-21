/**
 * Pack Validator for Bedrock Central Bank & Player Economy Addon
 */

import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const economyDir = resolve(__dirname, '..', '..');

// Backwards compatibility constant: original raw baseline structure
export const EXPECTED_BANK_SHA256 = '6b88ac76da283002f465f0094832d6f50b1cb070996280ca75f2f153aad3b7f3';
export const EXPECTED_BANK_SIZE = 271242;

// Canonical reconstructed bank structure constant
export const CANONICAL_BANK_SHA256 = 'd7a6e1a49c63dae21b18360d8b5c9291b5ee105f9397637f909192418e24c256';
export const CANONICAL_BANK_SIZE = 271242;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parsePNGDimensions(buffer) {
  if (buffer.length < 24) return null;
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  if (!isPng) return null;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  return { width, height };
}

export function validatePack(customEconomyDir = economyDir, options = {}) {
  const errors = [];
  const warnings = [];

  const bpDir = resolve(customEconomyDir, 'economy_bp');
  const rpDir = resolve(customEconomyDir, 'economy_rp');

  // 1. Behavior Pack Manifest
  const bpManifestPath = resolve(bpDir, 'manifest.json');
  let bpManifest = null;
  if (!existsSync(bpManifestPath)) {
    errors.push(`Missing BP manifest at ${bpManifestPath}`);
  } else {
    try {
      bpManifest = JSON.parse(readFileSync(bpManifestPath, 'utf8'));
      if (bpManifest.format_version !== 2) {
        errors.push(`BP manifest format_version must be 2, found ${bpManifest.format_version}`);
      }
      if (!bpManifest.header || !UUID_REGEX.test(bpManifest.header.uuid)) {
        errors.push(`BP manifest has invalid or missing header.uuid: ${bpManifest.header?.uuid}`);
      }
      if (!Array.isArray(bpManifest.modules) || bpManifest.modules.length < 2) {
        errors.push(`BP manifest must declare at least 2 modules (data and script)`);
      } else {
        const scriptMod = bpManifest.modules.find(m => m.type === 'script');
        if (!scriptMod) {
          errors.push(`BP manifest missing script module`);
        } else {
          if (scriptMod.entry !== 'scripts/main.js') {
            errors.push(`BP script module entry must be 'scripts/main.js', found '${scriptMod.entry}'`);
          }
          if (!UUID_REGEX.test(scriptMod.uuid)) {
            errors.push(`BP script module has invalid UUID: ${scriptMod.uuid}`);
          }
        }
      }
    } catch (e) {
      errors.push(`BP manifest JSON parse error: ${e.message}`);
    }
  }

  // 2. Resource Pack Manifest
  const rpManifestPath = resolve(rpDir, 'manifest.json');
  let rpManifest = null;
  if (!existsSync(rpManifestPath)) {
    errors.push(`Missing RP manifest at ${rpManifestPath}`);
  } else {
    try {
      rpManifest = JSON.parse(readFileSync(rpManifestPath, 'utf8'));
      if (rpManifest.format_version !== 2) {
        errors.push(`RP manifest format_version must be 2, found ${rpManifest.format_version}`);
      }
      if (!rpManifest.header || !UUID_REGEX.test(rpManifest.header.uuid)) {
        errors.push(`RP manifest has invalid or missing header.uuid: ${rpManifest.header?.uuid}`);
      }
      if (!Array.isArray(rpManifest.modules) || !rpManifest.modules.some(m => m.type === 'resources')) {
        errors.push(`RP manifest must declare a resources module`);
      }
    } catch (e) {
      errors.push(`RP manifest JSON parse error: ${e.message}`);
    }
  }

  // 3. Mutual Linkage & Pinned Dependencies
  if (bpManifest && rpManifest) {
    const bpDeps = bpManifest.dependencies || [];
    const rpDeps = rpManifest.dependencies || [];

    const bpDepOnRp = bpDeps.find(d => d.uuid === rpManifest.header.uuid);
    if (!bpDepOnRp) {
      errors.push(`BP manifest dependencies do not link to RP header UUID (${rpManifest.header.uuid})`);
    }

    const rpDepOnBp = rpDeps.find(d => d.uuid === bpManifest.header.uuid);
    if (!rpDepOnBp) {
      errors.push(`RP manifest dependencies do not link to BP header UUID (${bpManifest.header.uuid})`);
    }

    const serverDep = bpDeps.find(d => d.module_name === '@minecraft/server');
    if (!serverDep || serverDep.version !== '2.10.0') {
      errors.push(`BP manifest must pin dependency @minecraft/server version 2.10.0, found: ${serverDep?.version}`);
    }

    const uiDep = bpDeps.find(d => d.module_name === '@minecraft/server-ui');
    if (!uiDep || uiDep.version !== '2.2.0') {
      errors.push(`BP manifest must pin dependency @minecraft/server-ui version 2.2.0, found: ${uiDep?.version}`);
    }
  }

  // 4. Exact Bank Structure Baseline Preservation Check
  const bankPath = resolve(bpDir, 'structures/bank.mcstructure');
  if (existsSync(bankPath)) {
    const bankBuf = readFileSync(bankPath);
    const bankHash = createHash('sha256').update(bankBuf).digest('hex');
    if (bankBuf.length !== EXPECTED_BANK_SIZE) {
      errors.push(`Baseline bank.mcstructure size mismatch: expected ${EXPECTED_BANK_SIZE} bytes, found ${bankBuf.length}`);
    }
    if (bankHash !== EXPECTED_BANK_SHA256) {
      errors.push(`Baseline bank.mcstructure sha256 mismatch: expected ${EXPECTED_BANK_SHA256}, found ${bankHash}`);
    }
  }

  // 5. Script Entry File
  const mainJsPath = resolve(bpDir, 'scripts/main.js');
  if (!existsSync(mainJsPath)) {
    errors.push(`Missing compiled script at ${mainJsPath} (run build first)`);
  } else {
    const jsContent = readFileSync(mainJsPath, 'utf8');
    if (!jsContent.includes('@minecraft/server')) {
      errors.push(`Compiled main.js does not contain externalized @minecraft/server reference`);
    }
  }

  // 6. Item Definition & Texture Atlas
  const itemPath = resolve(bpDir, 'items/bank_card.json');
  if (!existsSync(itemPath)) {
    errors.push(`Missing item definition at ${itemPath}`);
  } else {
    try {
      const itemJson = JSON.parse(readFileSync(itemPath, 'utf8'));
      const id = itemJson['minecraft:item']?.description?.identifier;
      if (id !== 'economy:bank_card') {
        errors.push(`bank_card.json identifier expected 'economy:bank_card', found '${id}'`);
      }
    } catch (e) {
      errors.push(`Error parsing bank_card.json: ${e.message}`);
    }
  }

  const itemTexturePath = resolve(rpDir, 'textures/item_texture.json');
  if (!existsSync(itemTexturePath)) {
    errors.push(`Missing item_texture.json at ${itemTexturePath}`);
  } else {
    try {
      const atlas = JSON.parse(readFileSync(itemTexturePath, 'utf8'));
      if (!atlas.texture_data?.economy_bank_card?.textures) {
        errors.push(`item_texture.json missing texture_data entry for 'economy_bank_card'`);
      }
    } catch (e) {
      errors.push(`Error parsing item_texture.json: ${e.message}`);
    }
  }

  // 7. Textures & Pack Icons
  const cardPngPath = resolve(rpDir, 'textures/items/bank_card.png');
  if (!existsSync(cardPngPath)) {
    errors.push(`Missing bank card texture at ${cardPngPath}`);
  } else {
    const pngBuf = readFileSync(cardPngPath);
    const dims = parsePNGDimensions(pngBuf);
    if (!dims) {
      errors.push(`bank_card.png is not a valid PNG image`);
    } else if (dims.width !== 16 || dims.height !== 16) {
      errors.push(`bank_card.png dimensions expected 16x16, found ${dims.width}x${dims.height}`);
    }
  }

  const bpIconPath = resolve(bpDir, 'pack_icon.png');
  if (!existsSync(bpIconPath)) {
    errors.push(`Missing BP pack_icon.png at ${bpIconPath}`);
  } else {
    const pngBuf = readFileSync(bpIconPath);
    if (!parsePNGDimensions(pngBuf)) {
      errors.push(`BP pack_icon.png is not a valid PNG`);
    }
  }

  const rpIconPath = resolve(rpDir, 'pack_icon.png');
  if (!existsSync(rpIconPath)) {
    errors.push(`Missing RP pack_icon.png at ${rpIconPath}`);
  } else {
    const pngBuf = readFileSync(rpIconPath);
    if (!parsePNGDimensions(pngBuf)) {
      errors.push(`RP pack_icon.png is not a valid PNG`);
    }
  }

  // 8. Localization
  const rpLangPath = resolve(rpDir, 'texts/en_US.lang');
  if (!existsSync(rpLangPath)) {
    errors.push(`Missing RP en_US.lang at ${rpLangPath}`);
  } else {
    const lang = readFileSync(rpLangPath, 'utf8');
    if (!lang.includes('item.economy:bank_card.name=')) {
      errors.push(`RP en_US.lang missing translation for item.economy:bank_card.name`);
    }
  }

  // 9. Entities
  const tellerBpPath = resolve(bpDir, 'entities/teller.json');
  if (!existsSync(tellerBpPath)) {
    errors.push(`Missing teller entity at ${tellerBpPath}`);
  }
  const displayBpPath = resolve(bpDir, 'entities/display.json');
  if (!existsSync(displayBpPath)) {
    errors.push(`Missing display entity at ${displayBpPath}`);
  }

  // 10. Release Qualification & Canonical Provenance Verification
  // Note: Raw baseline bank hash never satisfies release qualification!
  if (options.validateSource || options.requireQualification) {
    const pythonBin = process.env.PYTHON || 'python3';
    const scriptCandidates = [
      resolve(customEconomyDir, 'tools/packaging/packager.py'),
      resolve(customEconomyDir, 'tools/packager.py'),
      resolve(customEconomyDir, '..', '..', 'tools/packaging/packager.py'),
    ];
    const resolvedScript = scriptCandidates.find(p => existsSync(p));
    if (!resolvedScript) {
      errors.push('Unable to locate packager.py to execute Python qualification checks');
    } else {
      try {
        execFileSync(pythonBin, [resolvedScript, '--validate-source', customEconomyDir], {
          timeout: 120000,
          stdio: ['pipe', 'pipe', 'pipe'],
          encoding: 'utf8',
        });
      } catch (err) {
        errors.push(`Source qualification check failed via python: ${err.stderr || err.message}`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

if (process.argv[1] === __filename) {
  const isValidateSource = process.argv.includes('--validate-source') || process.argv.includes('--release');
  const explicitDir = process.argv.slice(2).find(arg => !arg.startsWith('--'));
  const targetDir = explicitDir ? resolve(explicitDir) : economyDir;
  const result = validatePack(targetDir, { validateSource: isValidateSource });
  if (!result.valid) {
    console.error('Pack validation FAILED with errors:');
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  } else {
    console.log('Pack validation PASSED: all manifests, UUIDs, assets, scripts, and integrity verified.');
  }
}
