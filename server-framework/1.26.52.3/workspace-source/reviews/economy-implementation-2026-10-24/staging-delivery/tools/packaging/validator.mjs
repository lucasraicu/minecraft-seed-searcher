/**
 * Pack Validator for Bedrock Central Bank & Player Economy Addon
 *
 * Validates manifests, dependencies, source baseline preservation,
 * canonical native-export asset provenance, NBT integrity, and qualification.
 */

import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const economyDir = resolve(__dirname, '..', '..');

export const EXPECTED_ORIGINAL_BANK_SHA256 = '6b88ac76da283002f465f0094832d6f50b1cb070996280ca75f2f153aad3b7f3';
export const EXPECTED_ORIGINAL_BANK_SIZE = 271242;
export const EXPECTED_BANK_SHA256 = EXPECTED_ORIGINAL_BANK_SHA256;
export const EXPECTED_BANK_SIZE = EXPECTED_ORIGINAL_BANK_SIZE;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parsePNGDimensions(buffer) {
  if (buffer.length < 24) return null;
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  if (!isPng) return null;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  return { width, height };
}

function parseNBT(buf) {
  let offset = 0;
  function readByte() { const val = buf.readInt8(offset); offset += 1; return val; }
  function readUShort() { const val = buf.readUInt16LE(offset); offset += 2; return val; }
  function readInt() { const val = buf.readInt32LE(offset); offset += 4; return val; }
  function readString() { const len = readUShort(); const s = buf.toString('utf8', offset, offset + len); offset += len; return s; }
  function readPayload(type) {
    if (type === 1) return readByte();
    if (type === 2) { const v = buf.readInt16LE(offset); offset += 2; return v; }
    if (type === 3) return readInt();
    if (type === 4) { const v = buf.readBigInt64LE(offset); offset += 8; return v; }
    if (type === 5) { const v = buf.readFloatLE(offset); offset += 4; return v; }
    if (type === 6) { const v = buf.readDoubleLE(offset); offset += 8; return v; }
    if (type === 7) { const len = readInt(); const b = buf.subarray(offset, offset + len); offset += len; return b; }
    if (type === 8) return readString();
    if (type === 9) {
      const elemType = readByte();
      const len = readInt();
      if (elemType === 3) {
        const arr = [];
        for (let i = 0; i < len; i++) arr.push(buf.readInt32LE(offset + i * 4));
        offset += len * 4;
        return arr;
      }
      const arr = [];
      for (let i = 0; i < len; i++) arr.push(readPayload(elemType));
      return arr;
    }
    if (type === 10) {
      const comp = {};
      while (true) {
        const subType = readByte();
        if (subType === 0) break;
        const name = readString();
        comp[name] = readPayload(subType);
      }
      return comp;
    }
    if (type === 11) {
      const len = readInt();
      const arr = [];
      for (let i = 0; i < len; i++) arr.push(buf.readInt32LE(offset + i * 4));
      offset += len * 4;
      return arr;
    }
    if (type === 12) {
      const len = readInt();
      const arr = [];
      for (let i = 0; i < len; i++) arr.push(buf.readBigInt64LE(offset + i * 8));
      offset += len * 8;
      return arr;
    }
    throw new Error(`Unsupported NBT tag type: ${type}`);
  }
  const rootType = readByte();
  if (rootType !== 10) throw new Error(`Root tag must be TAG_Compound (10), got ${rootType}`);
  readString();
  return readPayload(10);
}

export function validatePack(customEconomyDir = economyDir) {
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
    if (!bpDeps.find(d => d.uuid === rpManifest.header.uuid)) {
      errors.push(`BP manifest dependencies do not link to RP header UUID (${rpManifest.header.uuid})`);
    }
    if (!rpDeps.find(d => d.uuid === bpManifest.header.uuid)) {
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

  // 4. Source Baseline Bank Structure Check (original malformed binary preserved in source)
  const origBankPath = resolve(bpDir, 'structures/bank.mcstructure');
  if (!existsSync(origBankPath)) {
    errors.push(`Missing source baseline bank structure at ${origBankPath}`);
  } else {
    const origBuf = readFileSync(origBankPath);
    const origHash = createHash('sha256').update(origBuf).digest('hex');
    if (origBuf.length !== EXPECTED_ORIGINAL_BANK_SIZE) {
      errors.push(`Source bank size mismatch: expected ${EXPECTED_ORIGINAL_BANK_SIZE}, found ${origBuf.length}`);
    }
    if (origHash !== EXPECTED_ORIGINAL_BANK_SHA256) {
      errors.push(`Source bank sha256 mismatch: expected ${EXPECTED_ORIGINAL_BANK_SHA256}, found ${origHash}`);
    }
  }

  // 5. Canonical Native-Export Asset & Provenance Validation
  const provPath = resolve(customEconomyDir, 'generated/bank-provenance.json');
  const canonBankPath = resolve(customEconomyDir, 'generated/bank.mcstructure');
  if (!existsSync(provPath)) {
    errors.push(`Missing canonical bank provenance at ${provPath}`);
  } else if (!existsSync(canonBankPath)) {
    errors.push(`Missing canonical bank structure at ${canonBankPath}`);
  } else {
    try {
      const prov = JSON.parse(readFileSync(provPath, 'utf8'));
      for (const field of ['candidate_sha256', 'size', 'dimensions', 'native_bds_export', 'source_world_sha256', 'runtime_load_verified']) {
        if (prov[field] === undefined) {
          errors.push(`bank-provenance.json missing required field: ${field}`);
        }
      }
      if (prov.native_bds_export !== true) {
        errors.push(`bank-provenance.json native_bds_export must be true`);
      }
      if (prov.runtime_load_verified !== true) {
        errors.push(`bank-provenance.json runtime_load_verified must be true`);
      }
      if (!Array.isArray(prov.dimensions) || prov.dimensions[0] !== 33 || prov.dimensions[1] !== 32 || prov.dimensions[2] !== 37) {
        errors.push(`bank-provenance.json dimensions expected [33, 32, 37], found ${JSON.stringify(prov.dimensions)}`);
      }
      const canonBuf = readFileSync(canonBankPath);
      if (canonBuf.length !== prov.size) {
        errors.push(`Canonical bank size mismatch: provenance ${prov.size} != actual ${canonBuf.length}`);
      }
      const canonHash = createHash('sha256').update(canonBuf).digest('hex');
      if (canonHash !== prov.candidate_sha256) {
        errors.push(`Canonical bank sha256 mismatch: provenance ${prov.candidate_sha256} != actual ${canonHash}`);
      }
      try {
        const nbt = parseNBT(canonBuf);
        if (nbt.format_version !== 2) {
          errors.push(`Canonical bank format_version must be 2, found ${nbt.format_version}`);
        }
        if (!Array.isArray(nbt.size) || nbt.size[0] !== 33 || nbt.size[1] !== 32 || nbt.size[2] !== 37) {
          errors.push(`Canonical bank NBT size expected [33, 32, 37], found ${JSON.stringify(nbt.size)}`);
        }
        if (!Array.isArray(nbt.structure_world_origin) || nbt.structure_world_origin.length !== 3) {
          errors.push(`Canonical bank structure_world_origin must be a list of 3 integers`);
        }
      } catch (nbtErr) {
        errors.push(`Canonical bank NBT parse error: ${nbtErr.message}`);
      }
    } catch (e) {
      errors.push(`Error reading bank provenance: ${e.message}`);
    }
  }

  // 6. Qualification Report Validation
  const qualPath = resolve(customEconomyDir, 'generated/qualification.json');
  if (!existsSync(qualPath)) {
    errors.push(`Missing required qualification report at ${qualPath}`);
  } else {
    try {
      const qual = JSON.parse(readFileSync(qualPath, 'utf8'));
      if (!qual.release_status || !Array.isArray(qual.passed_checks) || !Array.isArray(qual.remaining_checks)) {
        errors.push(`qualification.json schema invalid: missing release_status, passed_checks, or remaining_checks`);
      }
    } catch (e) {
      errors.push(`Error parsing qualification.json: ${e.message}`);
    }
  }

  // 7. Script Entry File & Module Externalization
  const mainJsPath = resolve(bpDir, 'scripts/main.js');
  if (!existsSync(mainJsPath)) {
    errors.push(`Missing compiled script at ${mainJsPath}`);
  } else {
    const jsContent = readFileSync(mainJsPath, 'utf8');
    if (!jsContent.includes('@minecraft/server')) {
      errors.push(`Compiled main.js does not contain externalized @minecraft/server reference`);
    }
    if (!jsContent.includes('@minecraft/server-ui')) {
      errors.push(`Compiled main.js does not contain externalized @minecraft/server-ui reference`);
    }
    if (jsContent.trim().length < 100) {
      errors.push(`Compiled main.js appears to be an unbuilt or empty stub`);
    }
  }

  // 8. Item Definition & Texture Atlas
  const itemPath = resolve(bpDir, 'items/bank_card.json');
  if (!existsSync(itemPath)) {
    errors.push(`Missing item definition at ${itemPath}`);
  } else {
    try {
      const itemJson = JSON.parse(readFileSync(itemPath, 'utf8'));
      if (itemJson['minecraft:item']?.description?.identifier !== 'economy:bank_card') {
        errors.push(`bank_card.json identifier expected 'economy:bank_card'`);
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

  // 9. Textures & Pack Icons
  const cardPngPath = resolve(rpDir, 'textures/items/bank_card.png');
  if (!existsSync(cardPngPath)) {
    errors.push(`Missing bank card texture at ${cardPngPath}`);
  } else {
    const dims = parsePNGDimensions(readFileSync(cardPngPath));
    if (!dims || dims.width !== 16 || dims.height !== 16) {
      errors.push(`bank_card.png dimensions expected 16x16`);
    }
  }

  for (const [name, iconPath] of [['BP', resolve(bpDir, 'pack_icon.png')], ['RP', resolve(rpDir, 'pack_icon.png')]]) {
    if (!existsSync(iconPath)) {
      errors.push(`Missing ${name} pack_icon.png at ${iconPath}`);
    } else if (!parsePNGDimensions(readFileSync(iconPath))) {
      errors.push(`${name} pack_icon.png is not a valid PNG`);
    }
  }

  // 10. Localization & Entities
  const rpLangPath = resolve(rpDir, 'texts/en_US.lang');
  if (!existsSync(rpLangPath) || !readFileSync(rpLangPath, 'utf8').includes('item.economy:bank_card.name=')) {
    errors.push(`RP en_US.lang missing translation for item.economy:bank_card.name`);
  }
  if (!existsSync(resolve(bpDir, 'entities/teller.json'))) {
    errors.push(`Missing teller entity definition`);
  }
  if (!existsSync(resolve(bpDir, 'entities/display.json'))) {
    errors.push(`Missing display entity definition`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

if (process.argv[1] === __filename) {
  const result = validatePack();
  if (!result.valid) {
    console.error('Pack validation FAILED:');
    for (const err of result.errors) console.error(`  - ${err}`);
    process.exit(1);
  } else {
    console.log('Pack validation PASSED: all manifests, assets, provenance, and scripts verified.');
  }
}
