/**
 * Node Qualification Tests for Persistence Envelope
 * Independently validates Unicode byte math against Buffer.byteLength,
 * record boundaries, max-shard/meta admissibility, deterministic data generation,
 * metadata readback error injection, and statistical percentile calculation.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';

import {
  PERSISTENCE_CEILINGS,
  CATEGORY_DEFINITIONS,
  computeChecksum,
  utf8ByteLength,
  packRecordsIntoShards,
  buildPersistenceEnvelope,
  verifyPersistenceEnvelope,
  publishPersistenceEnvelope,
  pruneOldGenerations,
  calculatePercentiles,
  generateDeterministicDataSet,
  createMulberry32,
} from '../../tools/qualification/persistence_envelope.mjs';

/**
 * Independent unoptimized quadratic reference implementation.
 * Used exclusively for differential verification against the linear packer.
 */
function slowReferencePackRecordsIntoShards(prefix, generation, records, maxShardBytes = PERSISTENCE_CEILINGS.MAX_SHARD_BYTES) {
  if (!Array.isArray(records)) {
    throw new TypeError(`Records for prefix '${prefix}' must be an array`);
  }

  const chunks = [];
  let currentChunk = [];

  for (let idx = 0; idx < records.length; idx++) {
    const record = records[idx];
    const singleRaw = JSON.stringify([record]);
    const singleBytes = utf8ByteLength(singleRaw);
    if (singleBytes >= 30000 || singleBytes > maxShardBytes) {
      throw new Error(
        `STORAGE_ERROR: Single record at index ${idx} in category '${prefix}' exceeds maxShardBytes (${singleBytes} >= 30000 or > ${maxShardBytes})`
      );
    }

    currentChunk.push(record);
    const chunkRaw = JSON.stringify(currentChunk);
    const chunkBytes = utf8ByteLength(chunkRaw);

    if (chunkBytes >= 30000 || chunkBytes > maxShardBytes) {
      currentChunk.pop();
      if (currentChunk.length === 0) {
        throw new Error(
          `STORAGE_ERROR: Record at index ${idx} in category '${prefix}' cannot fit in empty shard (${chunkBytes} >= 30000 or > ${maxShardBytes})`
        );
      }
      chunks.push(currentChunk);
      currentChunk = [record];
    }
  }

  if (currentChunk.length > 0 || chunks.length === 0) {
    chunks.push(currentChunk);
  }

  const shards = [];
  const descriptors = [];

  for (let i = 0; i < chunks.length; i++) {
    const key = `${prefix}_g${generation}_${i}`;
    const raw = JSON.stringify(chunks[i]);
    const byteLength = utf8ByteLength(raw);
    if (byteLength >= 30000) {
      throw new Error(
        `STORAGE_ERROR: Shard '${key}' byte length ${byteLength} violates strict < 30000 byte limit`
      );
    }
    const checksum = computeChecksum(raw);

    shards.push({ key, raw, byteLength, checksum, records: chunks[i] });
    descriptors.push({ key, byteLength, checksum });
  }

  return { shards, descriptors };
}

function slowReferenceBuildEnvelope(dataset, generation, options = {}) {
  const maxShardBytes = options.maxShardBytes ?? PERSISTENCE_CEILINGS.MAX_SHARD_BYTES;
  const metaByteCeiling = options.metaByteCeiling ?? PERSISTENCE_CEILINGS.METADATA_BYTE_CEILING;

  const dataShards = [];
  const allDescriptors = [];
  const counts = {};

  for (const cat of CATEGORY_DEFINITIONS) {
    const records = dataset[cat.field] || [];
    const { shards, descriptors } = slowReferencePackRecordsIntoShards(cat.prefix, generation, records, maxShardBytes);
    counts[cat.countField] = shards.length;
    for (const sh of shards) dataShards.push(sh);
    for (const desc of descriptors) allDescriptors.push(desc);
  }

  const metaChecksum = computeChecksum(JSON.stringify(allDescriptors));

  const metaData = {
    schemaVersion: 3,
    generation,
    reserveDiamonds: dataset.reserveDiamonds ?? 0,
    withdrawalBurnCoins: dataset.withdrawalBurnCoins ?? 0,
    marketTaxBurnCoins: dataset.marketTaxBurnCoins ?? 0,
    jobHeldCoins: dataset.jobHeldCoins ?? 0,
    lotteryPotCoins: dataset.lotteryPotCoins ?? 0,
    lotteryReservedCoins: dataset.lotteryReservedCoins ?? 0,
    lotteryClaimsCoins: dataset.lotteryClaimsCoins ?? 0,
    marketTaxSplitBit: dataset.marketTaxSplitBit ?? 0,
    accountShardCount: counts['accountShardCount'],
    stallShardCount: counts['stallShardCount'],
    lotShardCount: counts['lotShardCount'],
    recoveryShardCount: counts['recoveryShardCount'],
    opShardCount: counts['opShardCount'],
    jobShardCount: counts['jobShardCount'],
    restockTemplateShardCount: counts['restockTemplateShardCount'],
    saleShardCount: counts['saleShardCount'],
    returnManifestShardCount: counts['returnManifestShardCount'],
    lotteryShardCount: counts['lotteryShardCount'],
    shards: allDescriptors,
    metaChecksum,
  };

  const metaRaw = JSON.stringify(metaData);
  const metaBytes = utf8ByteLength(metaRaw);

  const metaShard = {
    key: 'econ_meta',
    raw: metaRaw,
    byteLength: metaBytes,
    checksum: computeChecksum(metaRaw),
    data: metaData,
  };

  const allShards = [...dataShards, metaShard];
  let totalDataBytes = 0;
  for (const sh of dataShards) {
    totalDataBytes += sh.byteLength;
  }

  return {
    metaShard,
    dataShards,
    allShards,
    publicationShards: allShards,
    descriptors: allDescriptors,
    totalBytes: totalDataBytes + metaBytes,
    dataBytes: totalDataBytes,
    metaBytes,
    shardCount: allShards.length,
    counts,
  };
}

test('Unicode byte length matches Buffer.byteLength exactly across code planes', () => {
  const testCases = [
    '',
    'a',
    'hello world',
    '1234567890!@#$%^&*()_+-=[]{}|;:,.<>?',
    'café résumé façade',
    'Γειά σου Κόσμε',
    'Привет, мир',
    'こんにちは世界',
    '한국어 테스트',
    '🦊💰💎✨🔥🏰⚔️🛡️',
    '§6Merchant_🦊_acc_0001 §a[VIP] §rBalance: 1,000¢',
    '\u{10000}', // 4-byte astral code point (SMP)
    '\u{20000}', // 4-byte SIP
    'Mixed: Hello, 世界! 🦊 emoji with accents: naïve señor.',
  ];

  for (const str of testCases) {
    const customLen = utf8ByteLength(str);
    const bufferLen = Buffer.byteLength(str, 'utf8');
    assert.equal(
      customLen,
      bufferLen,
      `Mismatch for string "${str}": custom ${customLen} !== Buffer ${bufferLen}`
    );
  }

  // Large generated string with diverse Unicode code points
  let diverseString = '';
  for (let i = 0; i < 500; i++) {
    diverseString += `Item_${i}_§e★_🦊_Цена:100_価格_`;
  }
  assert.equal(utf8ByteLength(diverseString), Buffer.byteLength(diverseString, 'utf8'));
});

test('Record boundaries and whole-record shard packing', () => {
  const generation = 1;

  // 1. Normal records are packed into shards and never split
  const records = [];
  for (let i = 0; i < 50; i++) {
    records.push({
      id: `rec_${i}`,
      data: 'x'.repeat(1000), // ~1020 bytes with JSON overhead
    });
  }

  const { shards, descriptors } = packRecordsIntoShards('econ_test', generation, records, 10000);
  assert.ok(shards.length > 1, 'Should pack across multiple shards');
  assert.equal(shards.length, descriptors.length);

  let totalReconstructed = 0;
  for (const shard of shards) {
    assert.ok(shard.byteLength <= 10000, `Shard ${shard.key} exceeded max bytes: ${shard.byteLength}`);
    assert.equal(shard.byteLength, Buffer.byteLength(shard.raw, 'utf8'));
    assert.equal(shard.checksum, computeChecksum(shard.raw));

    const parsed = JSON.parse(shard.raw);
    assert.ok(Array.isArray(parsed));
    for (const rec of parsed) {
      assert.ok(rec.id.startsWith('rec_'));
      assert.equal(rec.data.length, 1000);
      totalReconstructed++;
    }
  }
  assert.equal(totalReconstructed, 50, 'All records must be preserved intact');

  // 2. Single oversized record exceeding maxShardBytes throws immediately
  const oversizedRecord = [{ id: 'oversized', payload: 'y'.repeat(31000) }];
  assert.throws(
    () => packRecordsIntoShards('econ_oversized', generation, oversizedRecord, 30000),
    /exceeds maxShardBytes/
  );

  // 3. Empty records array handles safely
  const emptyResult = packRecordsIntoShards('econ_empty', generation, [], 30000);
  assert.equal(emptyResult.shards.length, 1);
  assert.equal(emptyResult.shards[0].raw, '[]');
  assert.equal(emptyResult.shards[0].byteLength, 2);

  // 4. Bit-for-bit differential comparison against independent slow reference
  function assertDifferentialParity(prefix, gen, testDataset, maxBytes = 29999) {
    const optimized = packRecordsIntoShards(prefix, gen, testDataset, maxBytes);
    const reference = slowReferencePackRecordsIntoShards(prefix, gen, testDataset, maxBytes);
    assert.equal(optimized.shards.length, reference.shards.length, `Shard count mismatch for ${prefix}`);
    assert.equal(optimized.descriptors.length, reference.descriptors.length, `Descriptor count mismatch for ${prefix}`);

    for (let i = 0; i < optimized.shards.length; i++) {
      const opt = optimized.shards[i];
      const ref = reference.shards[i];
      assert.equal(opt.key, ref.key, `Key mismatch at shard ${i}`);
      assert.equal(opt.raw, ref.raw, `Raw content mismatch at shard ${i}`);
      assert.equal(opt.byteLength, ref.byteLength, `byteLength mismatch at shard ${i}`);
      assert.equal(opt.checksum, ref.checksum, `checksum mismatch at shard ${i}`);
      assert.deepEqual(opt.records, ref.records, `records array mismatch at shard ${i}`);
    }

    for (let i = 0; i < optimized.descriptors.length; i++) {
      const optDesc = optimized.descriptors[i];
      const refDesc = reference.descriptors[i];
      assert.equal(optDesc.key, refDesc.key);
      assert.equal(optDesc.byteLength, refDesc.byteLength);
      assert.equal(optDesc.checksum, refDesc.checksum);
    }
  }

  // Differential case A: Empty dataset
  assertDifferentialParity('diff_empty', 1, []);

  // Differential case B: Seeded Unicode records (BMP, Latin, astral 4B, emoji)
  const unicodeRecords = [
    { id: 'u_0', title: '§6Merchant_🦊', desc: 'Item with accents: naïve café señor' },
    { id: 'u_1', symbol: '§b★', smp: '\u{10000}', sip: '\u{20000}' },
    { id: 'u_2', cjk: 'こんにちは世界', korean: '한국어 테스트', greek: 'Γειά σου', cyrillic: 'Привет мир' },
    { id: 'u_3', emojis: '🦊💰💎✨🔥🏰⚔️🛡️', repeated: '§e★_'.repeat(100) },
  ];
  assertDifferentialParity('diff_unicode', 2, unicodeRecords, 1000);

  // Differential case C: Seeded random records with varying sizes
  const rng = createMulberry32(424242);
  const randomRecords = [];
  for (let r = 0; r < 120; r++) {
    randomRecords.push({
      idx: r,
      key: `rec_rnd_${r}`,
      val: Math.floor(rng() * 10000),
      tag: rng() > 0.5 ? 'ALPHA_§a' : 'BETA_§c',
      payload: 'z'.repeat(Math.floor(rng() * 400)),
    });
  }
  assertDifferentialParity('diff_random', 3, randomRecords, 5000);

  // Differential case D: Boundary condition records (tightly packing up to shard boundary)
  const boundaryRecords = [];
  for (let b = 0; b < 20; b++) {
    boundaryRecords.push({
      bId: b,
      chunkData: 'B'.repeat(2450),
    });
  }
  assertDifferentialParity('diff_boundary', 4, boundaryRecords, 5000);

  // Differential case E: Exact 30000 byte boundary testing
  // [{"p":"..."}] overhead: '[' (1) + '{"p":"' (6) + '"}' (2) + ']' (1) = 10 bytes
  // Payload of 29989 characters makes singleBytes exactly 29999 bytes:
  const exact29999Record = [{ p: 'e'.repeat(29989) }];
  assertDifferentialParity('diff_exact29999', 5, exact29999Record, 29999);

  // Payload of 29990 characters makes singleBytes exactly 30000 bytes:
  const exact30000Record = [{ p: 'e'.repeat(29990) }];
  assert.throws(
    () => packRecordsIntoShards('diff_exact30000', 6, exact30000Record, 29999),
    /exceeds maxShardBytes \(30000 >= 30000 or > 29999\)/
  );
  assert.throws(
    () => slowReferencePackRecordsIntoShards('diff_exact30000', 6, exact30000Record, 29999),
    /exceeds maxShardBytes \(30000 >= 30000 or > 29999\)/
  );

  // Differential case F: Large workload (350 records across multiple categories)
  const largeRecords = [];
  for (let l = 0; l < 350; l++) {
    largeRecords.push({
      id: `large_${l}`,
      sequence: l,
      blob: 'L'.repeat(150 + (l % 100)),
    });
  }
  assertDifferentialParity('diff_large', 7, largeRecords, 8000);

  // Differential case G: Full Schema v3 Persistence Envelope bit-for-bit comparison
  const testDataset = generateDeterministicDataSet(16, { seed: 9999 });
  const optEnv = buildPersistenceEnvelope(testDataset, 10);
  const refEnv = slowReferenceBuildEnvelope(testDataset, 10);
  assert.equal(optEnv.metaShard.raw, refEnv.metaShard.raw);
  assert.equal(optEnv.metaShard.checksum, refEnv.metaShard.checksum);
  assert.equal(optEnv.metaShard.byteLength, refEnv.metaShard.byteLength);
  assert.equal(optEnv.totalBytes, refEnv.totalBytes);
  assert.equal(optEnv.dataBytes, refEnv.dataBytes);
  assert.equal(optEnv.shardCount, refEnv.shardCount);
  assert.deepEqual(optEnv.descriptors, refEnv.descriptors);
  for (let s = 0; s < optEnv.allShards.length; s++) {
    assert.equal(optEnv.allShards[s].key, refEnv.allShards[s].key);
    assert.equal(optEnv.allShards[s].raw, refEnv.allShards[s].raw);
    assert.equal(optEnv.allShards[s].byteLength, refEnv.allShards[s].byteLength);
    assert.equal(optEnv.allShards[s].checksum, refEnv.allShards[s].checksum);
  }

  // 5. Fail-closed tests on invalid non-JSON types, prototypes, and cycles
  assert.throws(
    () => packRecordsIntoShards('fail_undef', 1, [undefined]),
    /STORAGE_ERROR: Record at index 0 in category 'fail_undef' is not serializable to JSON/
  );
  assert.throws(
    () => packRecordsIntoShards('fail_fn', 1, [() => {}]),
    /STORAGE_ERROR: Record at index 0 in category 'fail_fn' is not serializable to JSON/
  );
  assert.throws(
    () => packRecordsIntoShards('fail_sym', 1, [Symbol('bad')]),
    /STORAGE_ERROR: Record at index 0 in category 'fail_sym' is not serializable to JSON/
  );
  const circularObj = {};
  circularObj.cycle = circularObj;
  assert.throws(
    () => packRecordsIntoShards('fail_cycle', 1, [circularObj]),
    /STORAGE_ERROR: Failed to serialize record at index 0 in category 'fail_cycle'/
  );
  assert.throws(
    () => packRecordsIntoShards('fail_tojson', 1, [{ toJSON: () => 'override' }]),
    /STORAGE_ERROR: Record at index 0 in category 'fail_tojson' defines custom toJSON; unsupported/
  );
  assert.throws(
    () => packRecordsIntoShards('fail_proto', 1, [Object.create({ prototypeProp: true })]),
    /STORAGE_ERROR: Record at index 0 in category 'fail_proto' has unsupported prototype/
  );
});

test('Deterministic generation produces bit-for-bit identical outputs with same seed', () => {
  const datasetA = generateDeterministicDataSet(64, { seed: 42 });
  const datasetB = generateDeterministicDataSet(64, { seed: 42 });
  const datasetC = generateDeterministicDataSet(64, { seed: 999 });

  const rawA = JSON.stringify(datasetA);
  const rawB = JSON.stringify(datasetB);
  const rawC = JSON.stringify(datasetC);

  assert.equal(rawA, rawB, 'Datasets with identical seeds must be identical');
  assert.notEqual(rawA, rawC, 'Datasets with different seeds must differ');

  // Checksums of packed envelopes
  const envA = buildPersistenceEnvelope(datasetA, 1);
  const envB = buildPersistenceEnvelope(datasetB, 1);
  assert.equal(envA.metaShard.checksum, envB.metaShard.checksum);
  assert.equal(envA.metaShard.raw, envB.metaShard.raw);
});

test('Max-shard and metadata admissibility under engineering test ceilings', () => {
  // Test maximum declared ceiling: 256 accounts x 20 receipts each, 20 stalls (162 buffer slots),
  // 1000 admissions, 1000 ops, 1000 recoveries, lottery 1280 tickets
  const maxDataset = generateDeterministicDataSet(256, {
    seed: 12345,
    boundaryReceipts: true,
    operationsCount: 1000,
    recoveriesCount: 1000,
    admissionsCount: 1000,
  });

  const envelope = buildPersistenceEnvelope(maxDataset, 1);

  // 1. Verify metadata shard fits strictly under 30000 bytes (< 30000)
  assert.ok(
    envelope.metaBytes < 30000,
    `econ_meta byte length ${envelope.metaBytes} violated strict < 30000 limit`
  );
  assert.ok(envelope.metaBytes > 1000, 'econ_meta should contain realistic descriptor set');

  // 2. Verify all shards are strictly < 30000 bytes
  for (const sh of envelope.allShards) {
    assert.ok(
      sh.byteLength < 30000,
      `Shard ${sh.key} byte length ${sh.byteLength} violated strict < 30000 bytes`
    );
  }

  // 3. Verify fail-closed behavior when descriptors exceed metadata ceiling
  assert.throws(
    () => buildPersistenceEnvelope(maxDataset, 1, { metaByteCeiling: 500 }),
    /STORAGE_ERROR: Metadata shard 'econ_meta' exceeds byte ceiling/
  );
});

test('Metadata readback error injection detects corruption and fails closed', () => {
  const dataset = generateDeterministicDataSet(16, { seed: 777 });
  const generation = 1;
  const envelope = buildPersistenceEnvelope(dataset, generation);

  function createMockStoragePort(envelope) {
    const storage = new Map();
    for (const sh of envelope.allShards) {
      storage.set(sh.key, sh.raw);
    }
    return {
      loadShard: (k) => (storage.has(k) ? storage.get(k) : null),
      saveShard: (k, v) => storage.set(k, v),
      deleteShard: (k) => storage.delete(k),
      listShardKeys: () => Array.from(storage.keys()),
    };
  }

  // 1. Unmodified storage validates successfully
  const validPort = createMockStoragePort(envelope);
  const validated = verifyPersistenceEnvelope(validPort, generation);
  assert.equal(validated.meta.schemaVersion, 3);
  assert.equal(validated.meta.generation, generation);

  // 2. Checksum mismatch in data shard is detected
  const corruptShardPort = createMockStoragePort(envelope);
  const targetShardKey = envelope.dataShards[0].key;
  corruptShardPort.saveShard(targetShardKey, JSON.stringify([{ tampered: true }]));
  assert.throws(
    () => verifyPersistenceEnvelope(corruptShardPort, generation),
    /Checksum mismatch|Byte length mismatch/
  );

  // 3. Byte length mismatch in data shard is detected
  const corruptLenPort = createMockStoragePort(envelope);
  const metaObj = JSON.parse(corruptLenPort.loadShard('econ_meta'));
  metaObj.shards[0].byteLength += 99;
  metaObj.metaChecksum = computeChecksum(JSON.stringify(metaObj.shards));
  corruptLenPort.saveShard('econ_meta', JSON.stringify(metaObj));
  assert.throws(
    () => verifyPersistenceEnvelope(corruptLenPort, generation),
    /Byte length mismatch/
  );

  // 4. Meta checksum mismatch is detected
  const corruptMetaChecksumPort = createMockStoragePort(envelope);
  const metaObj2 = JSON.parse(corruptMetaChecksumPort.loadShard('econ_meta'));
  metaObj2.metaChecksum = 'deadbeefdeadbeef';
  corruptMetaChecksumPort.saveShard('econ_meta', JSON.stringify(metaObj2));
  assert.throws(
    () => verifyPersistenceEnvelope(corruptMetaChecksumPort, generation),
    /Shard descriptor checksum mismatch/
  );

  // 5. Missing referenced shard is detected
  const missingShardPort = createMockStoragePort(envelope);
  missingShardPort.deleteShard(envelope.dataShards[0].key);
  assert.throws(
    () => verifyPersistenceEnvelope(missingShardPort, generation),
    /Missing referenced shard/
  );

  // 6. Schema version mismatch is detected
  const wrongVersionPort = createMockStoragePort(envelope);
  const metaObj3 = JSON.parse(wrongVersionPort.loadShard('econ_meta'));
  metaObj3.schemaVersion = 2;
  wrongVersionPort.saveShard('econ_meta', JSON.stringify(metaObj3));
  assert.throws(
    () => verifyPersistenceEnvelope(wrongVersionPort, generation),
    /Unsupported schema version/
  );
});

test('Statistical percentile calculation with exact pre-computed references', () => {
  // Hand-calculated test case 1: 10 elements [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]
  // With linear interpolation (N=10):
  // p50: index = 9 * 0.5 = 4.5 -> value = 50 + 0.5 * (60 - 50) = 55.0
  // p95: index = 9 * 0.95 = 8.55 -> value = 90 + 0.55 * (100 - 90) = 95.5
  // min: 10, max: 100, avg: 55.0
  const set10 = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  const stats10 = calculatePercentiles(set10);
  assert.equal(stats10.count, 10);
  assert.equal(stats10.min, 10);
  assert.equal(stats10.max, 100);
  assert.equal(stats10.avg, 55.0);
  assert.equal(stats10.p50, 55.0);
  assert.equal(stats10.p95, 95.5);

  // Hand-calculated test case 2: 100 elements 1..100
  // p50: index = 99 * 0.5 = 49.5 -> value = 50 + 0.5 * 1 = 50.5
  // p95: index = 99 * 0.95 = 94.05 -> value = 95 + 0.05 * 1 = 95.05
  // min: 1, max: 100, avg: 50.5
  const set100 = Array.from({ length: 100 }, (_, i) => i + 1);
  const stats100 = calculatePercentiles(set100);
  assert.equal(stats100.count, 100);
  assert.equal(stats100.min, 1);
  assert.equal(stats100.max, 100);
  assert.equal(stats100.avg, 50.5);
  assert.equal(stats100.p50, 50.5);
  assert.equal(stats100.p95, 95.05);

  // Single element
  const single = calculatePercentiles([42]);
  assert.equal(single.count, 1);
  assert.equal(single.min, 42);
  assert.equal(single.max, 42);
  assert.equal(single.p50, 42);
  assert.equal(single.p95, 42);
  assert.equal(single.avg, 42);

  // Empty array
  const empty = calculatePercentiles([]);
  assert.equal(empty.count, 0);
  assert.equal(empty.p50, 0);
  assert.equal(empty.p95, 0);
});

test('Descriptor checksum parity against storage.ts reference with known test vectors', () => {
  function referenceStorageChecksum(str) {
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ (code & 0xff), 0x01000193);
      h2 = Math.imul(h2 ^ ((code >> 8) & 0xff), 0x5bd1e995);
    }
    return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
  }

  const knownVectors = [
    { input: '', expected: '811c9dc59e3779b9' },
    { input: 'a', expected: referenceStorageChecksum('a') },
    { input: 'econ_acc_g1_0', expected: referenceStorageChecksum('econ_acc_g1_0') },
    { input: '{"schemaVersion":3,"generation":1}', expected: referenceStorageChecksum('{"schemaVersion":3,"generation":1}') },
    { input: '§6Merchant_🦊_acc_0001', expected: referenceStorageChecksum('§6Merchant_🦊_acc_0001') },
  ];

  for (const vec of knownVectors) {
    const actual = computeChecksum(vec.input);
    assert.equal(actual, vec.expected, `Checksum mismatch for input: "${vec.input}"`);
    assert.equal(actual.length, 16, 'Checksum must be 16-hex characters');
    assert.match(actual, /^[0-9a-f]{16}$/, 'Checksum must be lowercase hex');
  }

  for (let i = 0; i < 100; i++) {
    const testStr = `descriptor_key_${i}_§b★_shard_data_${i * 37}`;
    assert.equal(computeChecksum(testStr), referenceStorageChecksum(testStr));
  }
});

test('Generational publication order, atomic readback, and fault injection', () => {
  const dataset1 = generateDeterministicDataSet(16, { seed: 101 });
  const env1 = buildPersistenceEnvelope(dataset1, 1);
  const dataset2 = generateDeterministicDataSet(16, { seed: 102 });
  const env2 = buildPersistenceEnvelope(dataset2, 2);
  const dataset3 = generateDeterministicDataSet(16, { seed: 103 });
  const env3 = buildPersistenceEnvelope(dataset3, 3);

  // 1. Verify publication order: data shards are FIRST, econ_meta is strictly LAST
  assert.equal(env1.allShards[env1.allShards.length - 1].key, 'econ_meta');
  assert.equal(env1.publicationShards[env1.publicationShards.length - 1].key, 'econ_meta');
  for (let i = 0; i < env1.allShards.length - 1; i++) {
    assert.notEqual(env1.allShards[i].key, 'econ_meta', `Shard at index ${i} should not be econ_meta`);
  }

  function createMemoryStorage() {
    const map = new Map();
    return {
      map,
      loadShard: (k) => (map.has(k) ? map.get(k) : null),
      saveShard: (k, v) => map.set(k, v),
      deleteShard: (k) => map.delete(k),
      listShardKeys: (prefix) => Array.from(map.keys()).filter((k) => k.startsWith(prefix)),
    };
  }

  // 2. Normal publication sequence: gen 1 -> gen 2 -> gen 3
  const storage = createMemoryStorage();
  const pub1 = publishPersistenceEnvelope(storage, env1);
  assert.equal(pub1.metaPublished, true);
  assert.equal(storage.loadShard('econ_meta'), env1.metaShard.raw);
  assert.equal(pub1.prunedShards.length, 0);

  const pub2 = publishPersistenceEnvelope(storage, env2);
  assert.equal(pub2.metaPublished, true);
  assert.equal(storage.loadShard('econ_meta'), env2.metaShard.raw);
  assert.equal(pub2.prunedShards.length, 0);

  // Verify gen 1 shards are still present in storage (N-1 generation retained!)
  for (const sh of env1.dataShards) {
    assert.ok(storage.loadShard(sh.key) !== null, `Gen 1 shard ${sh.key} must be retained under N-1`);
  }

  // Publish gen 3: should prune gen 1 (<= gen - 2 = 1), while retaining gen 2 (N-1)
  const pub3 = publishPersistenceEnvelope(storage, env3);
  assert.equal(pub3.metaPublished, true);
  assert.equal(storage.loadShard('econ_meta'), env3.metaShard.raw);
  assert.ok(pub3.prunedShards.length > 0, 'Gen 1 shards should be pruned when publishing gen 3');

  // Verify gen 1 shards are pruned and gen 2 shards are still retained
  for (const sh of env1.dataShards) {
    assert.equal(storage.loadShard(sh.key), null, `Gen 1 shard ${sh.key} should be pruned`);
  }
  for (const sh of env2.dataShards) {
    assert.ok(storage.loadShard(sh.key) !== null, `Gen 2 shard ${sh.key} must be retained under N-1`);
  }

  // 3. Fault Injection: Throw on writing data shard
  const failDataStorage = {
    loadShard: (k) => storage.loadShard(k),
    saveShard: (k, v) => {
      if (k.startsWith('econ_acc_g4_')) {
        throw new Error('DISK_FAULT: Injected I/O error during data shard write');
      }
      storage.saveShard(k, v);
    },
    deleteShard: (k) => storage.deleteShard(k),
    listShardKeys: (p) => storage.listShardKeys(p),
  };
  const env4 = buildPersistenceEnvelope(dataset1, 4);
  assert.throws(
    () => publishPersistenceEnvelope(failDataStorage, env4),
    /DISK_FAULT/
  );
  // econ_meta MUST remain gen 3! No early publication!
  assert.equal(storage.loadShard('econ_meta'), env3.metaShard.raw);
  const parsedMeta = JSON.parse(storage.loadShard('econ_meta'));
  assert.equal(parsedMeta.generation, 3, 'Metadata generation must remain 3 after failed data write');

  // 4. Fault Injection: Readback mismatch on data shard
  const mismatchStorage = {
    loadShard: (k) => {
      if (k.startsWith('econ_stl_g5_')) {
        return 'CORRUPTED_READBACK';
      }
      return storage.loadShard(k);
    },
    saveShard: (k, v) => storage.saveShard(k, v),
    deleteShard: (k) => storage.deleteShard(k),
    listShardKeys: (p) => storage.listShardKeys(p),
  };
  const env5 = buildPersistenceEnvelope(dataset1, 5);
  assert.throws(
    () => publishPersistenceEnvelope(mismatchStorage, env5),
    /readback mismatch/
  );
  assert.equal(JSON.parse(storage.loadShard('econ_meta')).generation, 3, 'Metadata generation must remain 3');

  // 5. Fault Injection: Throw during econ_meta write (truthful ambiguous outcome)
  const failMetaStorage = {
    loadShard: (k) => storage.loadShard(k),
    saveShard: (k, v) => {
      if (k === 'econ_meta') {
        throw new Error('ATOMIC_GATE_FAULT: Injected failure writing econ_meta');
      }
      storage.saveShard(k, v);
    },
    deleteShard: (k) => storage.deleteShard(k),
    listShardKeys: (p) => storage.listShardKeys(p),
  };
  const env6 = buildPersistenceEnvelope(dataset1, 6);
  assert.throws(
    () => publishPersistenceEnvelope(failMetaStorage, env6),
    /ATOMIC_GATE_FAULT/
  );
  assert.equal(JSON.parse(storage.loadShard('econ_meta')).generation, 3);
});

test('Strict byte budget enforcement and real observed ceilings across 256 accounts', () => {
  const maxDataset = generateDeterministicDataSet(256, {
    seed: 424242,
    boundaryReceipts: true,
    operationsCount: 1000,
    recoveriesCount: 1000,
    admissionsCount: 1000,
  });

  // 1. Verify entity counts exactly match declared engineering ceilings
  assert.equal(maxDataset.accounts.length, 256, 'Must generate exactly 256 accounts');
  assert.equal(maxDataset.stalls.length, 20, 'Must generate exactly 20 stalls');

  let totalBufferSlots = 0;
  for (const st of maxDataset.stalls) {
    assert.equal(st.bufferSlots.length, PERSISTENCE_CEILINGS.BUFFER_SLOTS_PER_STALL);
    totalBufferSlots += st.bufferSlots.length;
    const sBytes = Buffer.byteLength(JSON.stringify(st), 'utf8');
    assert.ok(sBytes < 30000, `Stall ${st.stallId} violated strict < 30000`);
  }
  assert.equal(totalBufferSlots, PERSISTENCE_CEILINGS.TOTAL_BUFFER_SLOTS_CEILING, 'Must match 3240 buffer slots');

  let totalJobSlots = 0;
  for (const j of maxDataset.jobs) {
    totalJobSlots += j.jobSlots.length;
  }
  assert.equal(totalJobSlots, PERSISTENCE_CEILINGS.TOTAL_JOB_SLOTS_CEILING, 'Must match 1080 job slots');
  assert.equal(maxDataset.jobs.length, 1000, 'Must match 1000 jobs');
  assert.equal(maxDataset.operations.length, 1000, 'Must match 1000 operations');
  assert.equal(maxDataset.recoveries.length, 1000, 'Must match 1000 recoveries');
  assert.equal(maxDataset.sales.length, 1000, 'Must match 1000 sales admissions');

  // Verify lottery counts
  const tickets = maxDataset.lottery.filter((e) => e.type === 'TICKET_ENTRY');
  const claims = maxDataset.lottery.filter((e) => e.type === 'WINNER_CLAIM');
  const history = maxDataset.lottery.filter((e) => e.type === 'ROUND_HISTORY');
  assert.equal(tickets.length, PERSISTENCE_CEILINGS.LOTTERY_TICKETS_PER_ROUND, '1280 tickets ceiling');
  assert.equal(claims.length, PERSISTENCE_CEILINGS.LOTTERY_PROTECTED_CLAIMS_CEILING, '128 claims ceiling');
  assert.equal(history.length, PERSISTENCE_CEILINGS.LOTTERY_HISTORY_CEILING, '50 history ceiling');

  // 2. Verify all boundary receipts are strictly <= 1024 bytes and target exactly 1024 or 1023
  let totalReceiptsCount = 0;
  for (const acc of maxDataset.accounts) {
    assert.equal(acc.receipts.length, PERSISTENCE_CEILINGS.MAX_RECEIPTS_PER_ACCOUNT);
    totalReceiptsCount += acc.receipts.length;

    for (const r of acc.receipts) {
      const rJson = JSON.stringify(r);
      const rBytes = Buffer.byteLength(rJson, 'utf8');
      assert.ok(rBytes <= PERSISTENCE_CEILINGS.MAX_RECEIPT_BYTES, `Receipt ${r.receiptId} exceeded 1024 bytes: ${rBytes}`);
      assert.ok(rBytes === 1024 || rBytes === 1023, `Boundary receipt must target exact 1024 or 1023 bytes; got ${rBytes}`);
    }

    const accBytes = Buffer.byteLength(JSON.stringify(acc), 'utf8');
    assert.ok(accBytes < 30000, `Account ${acc.accountId} byte length ${accBytes} violated strict < 30000 bytes`);
  }
  assert.equal(totalReceiptsCount, 256 * 20, 'Must have 5120 total receipts');

  // 3. Build envelope and verify all shards are strictly < 30000 bytes
  const envelope = buildPersistenceEnvelope(maxDataset, 1);
  assert.ok(envelope.metaBytes < 30000, `Metadata shard bytes ${envelope.metaBytes} violated strict < 30000`);
  for (const sh of envelope.allShards) {
    assert.ok(sh.byteLength < 30000, `Shard ${sh.key} byte length ${sh.byteLength} violated strict < 30000`);
    assert.equal(Buffer.byteLength(sh.raw, 'utf8'), sh.byteLength, 'Byte length must match Buffer.byteLength');
  }

  console.log(`OBSERVED_ENVELOPE_STATS: totalShards=${envelope.shardCount}, metaBytes=${envelope.metaBytes}, totalDataBytes=${envelope.dataBytes}, totalBytes=${envelope.totalBytes}`);
});
