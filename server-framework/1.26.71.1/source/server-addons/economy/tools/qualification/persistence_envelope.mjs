import { FOCUSED_OPTIMIZATIONS } from "./cow/profiling.mjs";
const NON_ASCII = /[^\x00-\x7f]/;
/**
 * Central Bank & Player Economy - Stage 0 Persistence Qualification Envelope
 * Reusable portable module providing UTF-8 byte checking, whole-record shard packing,
 * descriptor/metadata checksumming, deterministic qualification workload generation,
 * envelope validation, and statistical percentile calculation.
 * Zero external dependencies; safe for both Node qualification tests and Bedrock Script API.
 */

export const PERSISTENCE_CEILINGS = Object.freeze({
  MAX_SHARD_BYTES: 29999,
  METADATA_BYTE_CEILING: 29999,
  MAX_ACCOUNTS: 256,
  MAX_RECEIPTS_PER_ACCOUNT: 20,
  MAX_RECEIPT_BYTES: 1024,
  MAX_UNRESOLVED_LIFECYCLES: 1000,
  MAX_OPERATIONS: 1000,
  MAX_RECOVERIES: 1000,
  MAX_STALLS: 20,
  BUFFER_SLOTS_PER_STALL: 162,
  MAX_JOB_SLOTS_PER_STALL: 54,
  TOTAL_BUFFER_SLOTS_CEILING: 3240,
  TOTAL_JOB_SLOTS_CEILING: 1080,
  LOTTERY_TICKETS_PER_ROUND: 1280,
  LOTTERY_MAX_TICKETS_PER_ACCOUNT: 5,
  LOTTERY_PROTECTED_CLAIMS_CEILING: 128,
  LOTTERY_HISTORY_CEILING: 50,
  PER_ACCOUNT_BYTES_LIMIT: 29999,
});

/**
 * Dual 32-bit FNV-1a / Murmur inspired checksum algorithm.
 * Identical bit-for-bit to storage.ts computeChecksum.
 * Optimized with local Math.imul caching and 8-way unrolled loop for Bedrock runtime speed.
 * @param {string} str
 * @returns {string} 16-character hexadecimal checksum
 */
export function computeChecksum(str) {
  const len = str.length;
  const imul = Math.imul;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let i = 0;
  const unrolled = len & ~7;
  for (; i < unrolled; i += 8) {
    let c = str.charCodeAt(i);
    h1 = imul(h1 ^ (c & 0xff), 0x01000193);
    h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
    c = str.charCodeAt(i + 1);
    h1 = imul(h1 ^ (c & 0xff), 0x01000193);
    h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
    c = str.charCodeAt(i + 2);
    h1 = imul(h1 ^ (c & 0xff), 0x01000193);
    h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
    c = str.charCodeAt(i + 3);
    h1 = imul(h1 ^ (c & 0xff), 0x01000193);
    h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
    c = str.charCodeAt(i + 4);
    h1 = imul(h1 ^ (c & 0xff), 0x01000193);
    h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
    c = str.charCodeAt(i + 5);
    h1 = imul(h1 ^ (c & 0xff), 0x01000193);
    h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
    c = str.charCodeAt(i + 6);
    h1 = imul(h1 ^ (c & 0xff), 0x01000193);
    h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
    c = str.charCodeAt(i + 7);
    h1 = imul(h1 ^ (c & 0xff), 0x01000193);
    h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
  }
  for (; i < len; i++) {
    const c = str.charCodeAt(i);
    h1 = imul(h1 ^ (c & 0xff), 0x01000193);
    h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/**
 * Calculates exact UTF-8 byte length for any JavaScript string,
 * correctly handling ASCII (1B), Latin/Greek (2B), BMP/CJK (3B),
 * and astral-plane surrogate pairs (4B). Also safely handles unpaired surrogates.
 * @param {string} str
 * @returns {number} UTF-8 byte length
 */
export function utf8ByteLength(str) {
  if (FOCUSED_OPTIMIZATIONS.enabled && !NON_ASCII.test(str)) return str.length;
  const len = str.length;
  let s = 0;
  for (let i = 0; i < len; i++) {
    const code = str.charCodeAt(i);
    if (code <= 0x7f) {
      s += 1;
    } else if (code <= 0x7ff) {
      s += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < len) {
        const next = str.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          s += 4;
          i++; // Skip low surrogate
          continue;
        }
      }
      s += 3; // Unpaired high surrogate
    } else {
      s += 3;
    }
  }
  return s;
}

/**
 * Packs whole records into shards under prefix and generation, ensuring no shard
 * exceeds maxShardBytes. Throws if any single record exceeds maxShardBytes.
 * Serializes each plain JSON record once and accumulates shard byte counts linearly.
 * Preserves exact canonical JSON formatting, ordering, descriptors, and checksums.
 * @template T
 * @param {string} prefix
 * @param {number} generation
 * @param {T[]} records
 * @param {number} [maxShardBytes=30000]
 * @returns {{ shards: Array<{ key: string, raw: string, byteLength: number, checksum: string, records: T[] }>, descriptors: Array<{ key: string, byteLength: number, checksum: string }> }}
 */
export function packRecordsIntoShards(prefix, generation, records, maxShardBytes = PERSISTENCE_CEILINGS.MAX_SHARD_BYTES) {
  if (!Array.isArray(records)) {
    throw new TypeError(`Records for prefix '${prefix}' must be an array`);
  }

  const shards = [];
  const descriptors = [];

  if (records.length === 0) {
    const key = `${prefix}_g${generation}_0`;
    const raw = '[]';
    const byteLength = 2;
    const checksum = computeChecksum(raw);
    shards.push({ key, raw, byteLength, checksum, records: [] });
    descriptors.push({ key, byteLength, checksum });
    return { shards, descriptors };
  }

  let currentRecords = [];
  let currentRaws = [];
  let currentChunkBytes = 2;

  for (let idx = 0; idx < records.length; idx++) {
    const record = records[idx];

    if (record === undefined || typeof record === 'function' || typeof record === 'symbol') {
      throw new TypeError(
        `STORAGE_ERROR: Record at index ${idx} in category '${prefix}' is not serializable to JSON`
      );
    }
    if (typeof record === 'object' && record !== null) {
      const proto = Object.getPrototypeOf(record);
      if (proto !== Object.prototype && proto !== Array.prototype && proto !== null) {
        throw new TypeError(
          `STORAGE_ERROR: Record at index ${idx} in category '${prefix}' has unsupported prototype`
        );
      }
      if (typeof record.toJSON === 'function') {
        throw new TypeError(
          `STORAGE_ERROR: Record at index ${idx} in category '${prefix}' defines custom toJSON; unsupported`
        );
      }
    }

    let recordRaw;
    try {
      recordRaw = JSON.stringify(record);
    } catch (err) {
      throw new Error(
        `STORAGE_ERROR: Failed to serialize record at index ${idx} in category '${prefix}': ${err}`
      );
    }
    if (typeof recordRaw !== 'string') {
      throw new TypeError(
        `STORAGE_ERROR: Record at index ${idx} in category '${prefix}' did not serialize to string`
      );
    }

    const recordBytes = utf8ByteLength(recordRaw);
    const singleBytes = recordBytes + 2;

    if (singleBytes >= 30000 || singleBytes > maxShardBytes) {
      throw new Error(
        `STORAGE_ERROR: Single record at index ${idx} in category '${prefix}' exceeds maxShardBytes (${singleBytes} >= 30000 or > ${maxShardBytes})`
      );
    }

    if (currentRecords.length === 0) {
      currentRecords.push(record);
      currentRaws.push(recordRaw);
      currentChunkBytes = singleBytes;
    } else {
      const candidateBytes = currentChunkBytes + 1 + recordBytes;
      if (candidateBytes >= 30000 || candidateBytes > maxShardBytes) {
        const shardKey = `${prefix}_g${generation}_${shards.length}`;
        const raw = `[${currentRaws.join(',')}]`;
        const byteLength = currentChunkBytes;
        if (byteLength >= 30000) {
          throw new Error(
            `STORAGE_ERROR: Shard '${shardKey}' byte length ${byteLength} violates strict < 30000 byte limit`
          );
        }
        const checksum = computeChecksum(raw);
        shards.push({ key: shardKey, raw, byteLength, checksum, records: currentRecords });
        descriptors.push({ key: shardKey, byteLength, checksum });

        currentRecords = [record];
        currentRaws = [recordRaw];
        currentChunkBytes = singleBytes;
      } else {
        currentRecords.push(record);
        currentRaws.push(recordRaw);
        currentChunkBytes = candidateBytes;
      }
    }
  }

  if (currentRecords.length > 0) {
    const shardKey = `${prefix}_g${generation}_${shards.length}`;
    const raw = `[${currentRaws.join(',')}]`;
    const byteLength = currentChunkBytes;
    if (byteLength >= 30000) {
      throw new Error(
        `STORAGE_ERROR: Shard '${shardKey}' byte length ${byteLength} violates strict < 30000 byte limit`
      );
    }
    const checksum = computeChecksum(raw);
    shards.push({ key: shardKey, raw, byteLength, checksum, records: currentRecords });
    descriptors.push({ key: shardKey, byteLength, checksum });
  }

  return { shards, descriptors };
}

/**
 * Schema v3 Category Definitions
 */
export const CATEGORY_DEFINITIONS = Object.freeze([
  { prefix: 'econ_acc', field: 'accounts', countField: 'accountShardCount' },
  { prefix: 'econ_stl', field: 'stalls', countField: 'stallShardCount' },
  { prefix: 'econ_lot', field: 'lots', countField: 'lotShardCount' },
  { prefix: 'econ_rec', field: 'recoveries', countField: 'recoveryShardCount' },
  { prefix: 'econ_op', field: 'operations', countField: 'opShardCount' },
  { prefix: 'econ_job', field: 'jobs', countField: 'jobShardCount' },
  { prefix: 'econ_tpl', field: 'templates', countField: 'restockTemplateShardCount' },
  { prefix: 'econ_sale', field: 'sales', countField: 'saleShardCount' },
  { prefix: 'econ_ret', field: 'returns', countField: 'returnManifestShardCount' },
  { prefix: 'econ_lottery', field: 'lottery', countField: 'lotteryShardCount' },
]);

/**
 * Builds a complete Schema v3 persistence envelope across all 10 categories,
 * assembling the metadata shard and descriptor checksums. Fails closed if econ_meta
 * exceeds METADATA_BYTE_CEILING (30000 bytes).
 * @param {Record<string, any>} dataset
 * @param {number} generation
 * @param {object} [options]
 * @returns {object} Full envelope
 */
export function buildPersistenceEnvelope(dataset, generation, options = {}) {
  const maxShardBytes = options.maxShardBytes ?? PERSISTENCE_CEILINGS.MAX_SHARD_BYTES;
  const metaByteCeiling = options.metaByteCeiling ?? PERSISTENCE_CEILINGS.METADATA_BYTE_CEILING;

  const dataShards = [];
  const allDescriptors = [];
  const counts = {};

  for (const cat of CATEGORY_DEFINITIONS) {
    const records = dataset[cat.field] || [];
    const { shards, descriptors } = packRecordsIntoShards(cat.prefix, generation, records, maxShardBytes);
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

  if (metaBytes >= 30000 || metaBytes > metaByteCeiling) {
    throw new Error(
      `STORAGE_ERROR: Metadata shard 'econ_meta' exceeds byte ceiling (${metaBytes} >= 30000 or > ${metaByteCeiling} bytes). Descriptor count: ${allDescriptors.length}`
    );
  }

  const metaShard = {
    key: 'econ_meta',
    raw: metaRaw,
    byteLength: metaBytes,
    checksum: computeChecksum(metaRaw),
    data: metaData,
  };

  // Publication order: data shards FIRST, metadata shard LAST (atomicity gate)
  const allShards = [...dataShards, metaShard];
  const publicationShards = allShards;
  let totalDataBytes = 0;
  for (const sh of dataShards) {
    totalDataBytes += sh.byteLength;
  }

  return {
    metaShard,
    dataShards,
    allShards,
    publicationShards,
    descriptors: allDescriptors,
    totalBytes: totalDataBytes + metaBytes,
    dataBytes: totalDataBytes,
    metaBytes,
    shardCount: allShards.length,
    counts,
  };
}

/**
 * Validates a storage port against Schema v3 generation shards and metadata descriptors.
 * Throws on any corruption, checksum mismatch, or missing shard.
 * @param {{ loadShard: (key: string) => string | null }} storagePort
 * @param {number} generation
 * @returns {object} Validated loaded data
 */
export function verifyPersistenceEnvelope(storagePort, generation) {
  const metaRaw = storagePort.loadShard('econ_meta');
  if (metaRaw === null) {
    throw new Error('CORRUPTED_DATA: Missing meta shard econ_meta');
  }

  let meta;
  try {
    meta = JSON.parse(metaRaw);
  } catch (err) {
    throw new Error(`CORRUPTED_DATA: Meta shard is malformed JSON: ${err}`);
  }

  if (typeof meta !== 'object' || meta === null) {
    throw new Error('CORRUPTED_DATA: Meta shard is not an object');
  }

  if (meta.schemaVersion !== 3) {
    throw new Error(`CORRUPTED_DATA: Unsupported schema version ${meta.schemaVersion}; expected 3`);
  }

  if (meta.generation !== generation) {
    throw new Error(`CORRUPTED_DATA: Generation mismatch in meta: ${meta.generation} !== ${generation}`);
  }

  if (!Array.isArray(meta.shards)) {
    throw new Error('CORRUPTED_DATA: Meta shard missing shards descriptor array');
  }

  const calculatedMetaChecksum = computeChecksum(JSON.stringify(meta.shards));
  if (meta.metaChecksum !== calculatedMetaChecksum) {
    throw new Error(
      `CORRUPTED_DATA: Shard descriptor checksum mismatch (expected ${meta.metaChecksum}, calculated ${calculatedMetaChecksum})`
    );
  }

  const loadedShards = {};
  for (const desc of meta.shards) {
    if (!desc || typeof desc.key !== 'string' || typeof desc.byteLength !== 'number' || typeof desc.checksum !== 'string') {
      throw new Error('CORRUPTED_DATA: Malformed shard descriptor');
    }
    const raw = storagePort.loadShard(desc.key);
    if (raw === null) {
      throw new Error(`CORRUPTED_DATA: Missing referenced shard '${desc.key}' for generation ${generation}`);
    }
    const actualBytes = utf8ByteLength(raw);
    if (actualBytes !== desc.byteLength) {
      throw new Error(
        `CORRUPTED_DATA: Byte length mismatch on shard '${desc.key}': declared ${desc.byteLength}, actual ${actualBytes}`
      );
    }
    const actualChecksum = computeChecksum(raw);
    if (actualChecksum !== desc.checksum) {
      throw new Error(
        `CORRUPTED_DATA: Checksum mismatch on shard '${desc.key}': declared ${desc.checksum}, actual ${actualChecksum}`
      );
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      throw new Error(`CORRUPTED_DATA: Shard '${desc.key}' contains malformed JSON: ${e}`);
    }
    if (!Array.isArray(parsed)) {
      throw new Error(`CORRUPTED_DATA: Shard '${desc.key}' root is not an array`);
    }
    loadedShards[desc.key] = parsed;
  }

  return { meta, loadedShards };
}

/**
 * Prunes historical generation shards strictly older than maxRetainedOldGen (i.e. <= maxRetainedOldGen).
 * Retains N-1 generations intact; only called after new generation is published and verified.
 * @param {{ listShardKeys?: (prefix: string) => string[], deleteShard?: (key: string) => void }} storagePort
 * @param {number} maxRetainedOldGen
 * @returns {string[]} Array of deleted shard keys
 */
export function pruneOldGenerations(storagePort, maxRetainedOldGen) {
  if (maxRetainedOldGen < 1) return [];
  if (!storagePort || typeof storagePort.listShardKeys !== 'function' || typeof storagePort.deleteShard !== 'function') {
    return [];
  }
  const allKeys = storagePort.listShardKeys('econ_') || [];
  const genRegex = /^econ_[a-z0-9_]+_g(\d+)_\d+$/;
  const pruned = [];

  for (const key of allKeys) {
    if (key === 'econ_meta') continue;
    const match = genRegex.exec(key);
    if (match) {
      const gen = parseInt(match[1], 10);
      if (gen <= maxRetainedOldGen) {
        storagePort.deleteShard(key);
        pruned.push(key);
      }
    }
  }
  return pruned;
}

/**
 * Synchronously publishes a persistence envelope to a storage port following
 * the strict generational publication contract:
 * 1. Data shards are written first, with immediate readback verification.
 * 2. If any data shard write or readback fails, execution throws immediately;
 *    econ_meta is NEVER written, leaving previous metadata pointing to prior generation.
 * 3. econ_meta is written LAST, with immediate readback verification.
 * 4. Only after econ_meta is verified, older generations (<= gen - 2) are pruned,
 *    retaining N-1 intact until the new commit is established.
 *
 * @param {{
 *   saveShard: (key: string, raw: string) => void,
 *   loadShard: (key: string) => string | null,
 *   deleteShard?: (key: string) => void,
 *   listShardKeys?: (prefix: string) => string[]
 * }} storagePort
 * @param {object} envelope
 * @param {object} [options]
 * @returns {{ writtenShards: string[], metaPublished: boolean, prunedShards: string[] }}
 */
export function publishPersistenceEnvelope(storagePort, envelope, options = {}) {
  if (!storagePort || typeof storagePort.saveShard !== 'function' || typeof storagePort.loadShard !== 'function') {
    throw new TypeError('Invalid storagePort supplied to publishPersistenceEnvelope');
  }
  if (!envelope || !envelope.metaShard || !Array.isArray(envelope.dataShards)) {
    throw new TypeError('Invalid envelope supplied to publishPersistenceEnvelope');
  }

  const writtenShards = [];

  // Step 1: Publish all data shards first, verifying readback on each write
  for (const sh of envelope.dataShards) {
    storagePort.saveShard(sh.key, sh.raw);
    const read = storagePort.loadShard(sh.key);
    if (read !== sh.raw) {
      throw new Error(`STORAGE_ERROR: Data shard write readback mismatch for '${sh.key}'`);
    }
    writtenShards.push(sh.key);
  }

  // Step 2: Publish metadata shard LAST (atomicity transition gate)
  storagePort.saveShard('econ_meta', envelope.metaShard.raw);
  const readMeta = storagePort.loadShard('econ_meta');
  if (readMeta !== envelope.metaShard.raw) {
    throw new Error('STORAGE_ERROR: Metadata shard write readback mismatch for econ_meta');
  }
  writtenShards.push('econ_meta');

  // Step 3: Retain N-1 intact; prune generations <= gen - 2 only after publish is complete
  const generation = envelope.metaShard.data?.generation ?? envelope.metaData?.generation;
  let prunedShards = [];
  if (typeof generation === 'number' && generation >= 2) {
    prunedShards = pruneOldGenerations(storagePort, generation - 2);
  }

  return {
    writtenShards,
    metaPublished: true,
    prunedShards,
  };
}

/**
 * Standard linear-interpolation percentile calculator.
 * Returns exact statistics for arbitrary latency samples.
 * @param {number[]} samples
 * @returns {{ count: number, min: number, max: number, p50: number, p95: number, avg: number }}
 */
export function calculatePercentiles(samples) {
  if (!Array.isArray(samples) || samples.length === 0) {
    return { count: 0, min: 0, max: 0, p50: 0, p95: 0, avg: 0 };
  }

  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  const min = sorted[0];
  const max = sorted[n - 1];
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const avg = Number((sum / n).toFixed(3));

  function interp(p) {
    if (n === 1) return sorted[0];
    const index = (n - 1) * p;
    const lower = Math.floor(index);
    const upper = Math.ceil(index);
    const weight = index - lower;
    const val = sorted[lower] + weight * (sorted[upper] - sorted[lower]);
    return Number(val.toFixed(3));
  }

  return {
    count: n,
    min,
    max,
    p50: interp(0.5),
    p95: interp(0.95),
    avg,
  };
}

/**
 * Lightweight deterministic pseudo-random number generator (Mulberry32).
 * @param {number} seed
 * @returns {() => number} Returns float in [0, 1)
 */
export function createMulberry32(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a deterministic qualification dataset sized for a given population.
 * Adheres strictly to declared engineering ceilings:
 * - Up to 256 accounts x 20 receipts each <= 1024 bytes
 * - 20 stalls x 162 buffer slot evidence
 * - Up to 20 x 54 job slot evidence
 * - 1000 combined sale/job lifecycle admissions, 1000 separate ops, 1000 recoveries (or scaled)
 * - Lottery: 1280 tickets, 128 protected claims ceiling, 50 history ceiling
 * - Whole accounts capped < 30000 bytes
 * @param {number} populationSize
 * @param {object} [options]
 * @returns {Record<string, any>} Complete dataset
 */
export function generateDeterministicDataSet(populationSize, options = {}) {
  const seed = options.seed ?? 1337;
  const rng = createMulberry32(seed);

  const numAccounts = Math.min(populationSize, PERSISTENCE_CEILINGS.MAX_ACCOUNTS);
  const boundaryReceipts = Boolean(options.boundaryReceipts);
  const numStalls = Math.min(20, Math.max(1, Math.floor(numAccounts / 10)));
  const numOps = options.operationsCount ?? Math.min(PERSISTENCE_CEILINGS.MAX_OPERATIONS, Math.max(10, numAccounts * 4));
  const numRecoveries = options.recoveriesCount ?? Math.min(PERSISTENCE_CEILINGS.MAX_RECOVERIES, Math.max(5, numAccounts * 4));
  const numLifecycles = options.admissionsCount ?? Math.min(PERSISTENCE_CEILINGS.MAX_UNRESOLVED_LIFECYCLES, Math.max(10, numAccounts * 4));

  // 1. Accounts with 20 receipts each
  const accounts = [];
  for (let i = 0; i < numAccounts; i++) {
    const accId = `acc_${i.toString().padStart(4, '0')}`;
    const receipts = [];
    for (let r = 0; r < PERSISTENCE_CEILINGS.MAX_RECEIPTS_PER_ACCOUNT; r++) {
      const receipt = {
        receiptId: `rcpt_${accId}_${r}`,
        opId: `op_sale_${i}_${r}`,
        lotId: `lot_${(i % 100)}_${r}`,
        sellerAccountId: accId,
        buyerAccountId: `acc_${((i + 1) % numAccounts).toString().padStart(4, '0')}`,
        priceCoins: 25 + (r % 10),
        taxCoins: 1,
        lotteryShareCoins: 1,
        burnedShareCoins: 0,
        timestamp: 1700000000000 + i * 10000 + r * 100,
        payload: '',
      };

      if (boundaryReceipts) {
        // Target exact 1024 bytes (or 1023) for the entire UTF-8 serialized receipt JSON
        const baseBytes = utf8ByteLength(JSON.stringify(receipt));
        const needed = PERSISTENCE_CEILINGS.MAX_RECEIPT_BYTES - baseBytes;
        // '§b★' in UTF-8: § (2B) + b (1B) + ★ (3B) = 6B
        const unicodePrefix = '§b★';
        const prefixBytes = utf8ByteLength(unicodePrefix);
        const padLen = Math.max(0, needed - prefixBytes);
        receipt.payload = unicodePrefix + 'x'.repeat(padLen);
        const checkBytes = utf8ByteLength(JSON.stringify(receipt));
        if (checkBytes > PERSISTENCE_CEILINGS.MAX_RECEIPT_BYTES) {
          const over = checkBytes - PERSISTENCE_CEILINGS.MAX_RECEIPT_BYTES;
          receipt.payload = unicodePrefix + 'x'.repeat(Math.max(0, padLen - over));
        }
      } else {
        receipt.payload = `Receipt #${r} for account ${accId}: Item purchased at town stall.`;
      }

      const receiptBytes = utf8ByteLength(JSON.stringify(receipt));
      if (receiptBytes > PERSISTENCE_CEILINGS.MAX_RECEIPT_BYTES) {
        throw new Error(
          `RECEIPT_ADMISSION_ERROR: Serialized receipt exceeds ceiling (${receiptBytes} > ${PERSISTENCE_CEILINGS.MAX_RECEIPT_BYTES})`
        );
      }
      receipts.push(receipt);
    }

    const accountRecord = {
      accountId: accId,
      displayName: `§6Merchant_🦊_${accId}`,
      coins: 500 + Math.floor(rng() * 2000),
      pendingCoins: Math.floor(rng() * 200),
      lifetimeSalesCoins: 1200 + i * 20,
      salesTrackedSince: 1700000000000,
      revision: 1 + (i % 5),
      firstListingMilestonePending: false,
      hasListedBefore: true,
      receipts,
      createdAt: 1700000000000,
      updatedAt: 1700000000000 + i * 50,
    };

    // Ensure whole account fits strictly < 30000 bytes
    const accBytes = utf8ByteLength(JSON.stringify(accountRecord));
    if (accBytes >= PERSISTENCE_CEILINGS.PER_ACCOUNT_BYTES_LIMIT || accBytes >= 30000) {
      throw new Error(`Account ${accId} exceeds PER_ACCOUNT_BYTES_LIMIT (${accBytes} >= 30000)`);
    }

    accounts.push(accountRecord);
  }

  // 2. Stalls with 162 buffer slot evidence items
  const stalls = [];
  for (let s = 0; s < numStalls; s++) {
    const stallId = `stall_${s.toString().padStart(3, '0')}`;
    const ownerId = accounts[s % numAccounts].accountId;
    const bufferSlots = [];
    for (let b = 0; b < PERSISTENCE_CEILINGS.BUFFER_SLOTS_PER_STALL; b++) {
      bufferSlots.push({
        slotIndex: b,
        slotKey: `${stallId}_buf_${b}`,
        typeId: b % 2 === 0 ? 'minecraft:diamond' : 'minecraft:emerald',
        count: 1 + (b % 64),
        status: 'BUFFERED',
      });
    }
    const stallRecord = {
      stallId,
      ownerAccountId: ownerId,
      displayName: `§aStall_${stallId}`,
      location: { dimension: 'overworld', x: 180 + s * 3, y: 64, z: 480 },
      status: 'ACTIVE',
      revision: 1,
      lotIds: [`lot_${s}_0`, `lot_${s}_1`],
      bufferSlots,
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    };
    const stallBytes = utf8ByteLength(JSON.stringify(stallRecord));
    if (stallBytes >= 30000) {
      throw new Error(`Stall ${stallId} exceeds 30000 byte limit (${stallBytes} >= 30000)`);
    }
    stalls.push(stallRecord);
  }

  // 3. Lots
  const lots = [];
  for (let l = 0; l < numStalls * 2; l++) {
    const stallIdx = Math.floor(l / 2);
    const lotId = `lot_${stallIdx}_${l % 2}`;
    lots.push({
      lotId,
      stallId: stalls[stallIdx].stallId,
      sellerAccountId: stalls[stallIdx].ownerAccountId,
      priceCoins: 50 + l * 5,
      count: 16,
      escrowSlotKey: `esc_${lotId}`,
      itemPreview: { typeId: 'minecraft:iron_sword', amount: 1 },
      revision: 1,
      status: 'ACTIVE',
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    });
  }

  // 4. Jobs with up to 54 job slot evidence items per stall (1080 total ceiling across 20 stalls)
  const jobs = [];
  const remJobsForStall = new Array(numStalls).fill(0);
  for (let j = 0; j < numLifecycles; j++) remJobsForStall[j % numStalls]++;
  const stallSlotsAllocated = new Array(numStalls).fill(0);

  for (let j = 0; j < numLifecycles; j++) {
    const stallIdx = j % numStalls;
    const jobId = `job_${j.toString().padStart(4, '0')}`;
    remJobsForStall[stallIdx]--;
    const neededForStall = PERSISTENCE_CEILINGS.MAX_JOB_SLOTS_PER_STALL - stallSlotsAllocated[stallIdx];
    const rem = remJobsForStall[stallIdx];
    let slotsCount = 1;
    if (rem === 0) {
      slotsCount = Math.min(PERSISTENCE_CEILINGS.MAX_JOB_SLOTS_PER_STALL, Math.max(1, neededForStall));
    } else if (neededForStall > rem) {
      slotsCount = Math.min(PERSISTENCE_CEILINGS.MAX_JOB_SLOTS_PER_STALL, Math.max(1, neededForStall - rem));
    }
    stallSlotsAllocated[stallIdx] += slotsCount;

    const jobSlots = [];
    for (let js = 0; js < slotsCount; js++) {
      jobSlots.push({
        slotIndex: js,
        slotKey: `${stalls[stallIdx].stallId}_job_${js}`,
        escrowCoins: 15,
        status: 'OPEN',
      });
    }
    jobs.push({
      jobId,
      posterAccountId: stalls[stallIdx].ownerAccountId,
      stallId: stalls[stallIdx].stallId,
      bountyRewardCoins: 50,
      status: 'OPEN',
      jobSlots,
      createdAt: 1700000000000 + j * 500,
      updatedAt: 1700000000000 + j * 500,
    });
  }

  // 5. Restock templates
  const templates = [];
  for (let t = 0; t < numStalls; t++) {
    templates.push({
      templateId: `tpl_${t}`,
      stallId: stalls[t].stallId,
      targetTypeId: 'minecraft:golden_apple',
      bundleCount: 4,
      targetPriceCoins: 80,
      active: true,
    });
  }

  // 6. Sales lifecycles
  const sales = [];
  for (let sl = 0; sl < numLifecycles; sl++) {
    sales.push({
      saleId: `sale_${sl.toString().padStart(4, '0')}`,
      stallId: stalls[sl % numStalls].stallId,
      lotId: `lot_${sl % numStalls}_0`,
      sellerAccountId: stalls[sl % numStalls].ownerAccountId,
      buyerAccountId: accounts[(sl + 1) % numAccounts].accountId,
      priceCoins: 60,
      taxCoins: 3,
      status: 'DELIVERED',
      deliveredAt: 1700000000000 + sl * 200,
    });
  }

  // 7. Returns manifests
  const returns = [];
  for (let rm = 0; rm < numStalls; rm++) {
    returns.push({
      manifestId: `ret_${rm}`,
      stallId: stalls[rm].stallId,
      sellerAccountId: stalls[rm].ownerAccountId,
      itemCount: 12,
      status: 'CLAIMED',
      createdAt: 1700000000000,
    });
  }

  // 8. Recoveries
  const recoveries = [];
  for (let rc = 0; rc < numRecoveries; rc++) {
    recoveries.push({
      recoveryId: `rec_${rc.toString().padStart(4, '0')}`,
      ownerAccountId: accounts[rc % numAccounts].accountId,
      opId: `op_err_${rc}`,
      escrowSlotKey: `rec_slot_${rc}`,
      itemPreview: { typeId: 'minecraft:diamond_chestplate', amount: 1 },
      count: 1,
      reason: 'Physical delivery timeout quarantine',
      status: 'PENDING',
      createdAt: 1700000000000 + rc * 100,
    });
  }

  // 9. Operations journal
  const operations = [];
  for (let op = 0; op < numOps; op++) {
    operations.push({
      opId: `op_${op.toString().padStart(4, '0')}`,
      type: 'BUY',
      status: 'COMMITTED',
      initiatorAccountId: accounts[op % numAccounts].accountId,
      timestamp: 1700000000000 + op * 300,
      details: { lotId: `lot_${op % numStalls}_0`, price: 50 },
      affectedAccounts: [accounts[op % numAccounts].accountId, stalls[op % numStalls].ownerAccountId],
      beforeRevisions: {},
      afterRevisions: {},
      generation: 1,
    });
  }

  // 10. Lottery Subledger: 1280 tickets ceiling, 128 protected claims, 50 history
  const lottery = [
    {
      type: 'ACTIVE_ROUND',
      roundId: 1,
      tier: 100,
      prizeCoins: 100,
      potCoins: 250,
      reservedCoins: 0,
      status: 'OPEN',
      createdAt: 1700000000000,
    },
  ];

  const totalTickets = Math.min(PERSISTENCE_CEILINGS.LOTTERY_TICKETS_PER_ROUND, numAccounts * 5);
  for (let tk = 0; tk < totalTickets; tk++) {
    const accIdx = tk % numAccounts;
    lottery.push({
      type: 'TICKET_ENTRY',
      ticketId: `t_${tk.toString().padStart(4, '0')}`,
      accountId: accounts[accIdx].accountId,
      roundId: 1,
      purchasedAt: 1700000000000 + tk * 10,
    });
  }

  for (let pc = 0; pc < PERSISTENCE_CEILINGS.LOTTERY_PROTECTED_CLAIMS_CEILING; pc++) {
    lottery.push({
      type: 'WINNER_CLAIM',
      claimId: `clm_${pc.toString().padStart(3, '0')}`,
      roundId: 1,
      winnerAccountId: accounts[pc % numAccounts].accountId,
      prizeCoins: 100,
      status: 'PROTECTED',
      createdAt: 1700000000000 + pc * 50,
    });
  }

  for (let lh = 0; lh < PERSISTENCE_CEILINGS.LOTTERY_HISTORY_CEILING; lh++) {
    lottery.push({
      type: 'ROUND_HISTORY',
      roundId: 100 + lh,
      tier: 100,
      prizeCoins: 100,
      winnerAccountId: accounts[lh % numAccounts].accountId,
      drawnAt: 1700000000000 - lh * 3600000,
    });
  }

  return {
    accounts,
    stalls,
    lots,
    jobs,
    templates,
    sales,
    returns,
    recoveries,
    operations,
    lottery,
    reserveDiamonds: 10000,
    withdrawalBurnCoins: 150,
    marketTaxBurnCoins: 450,
    jobHeldCoins: 1200,
    lotteryPotCoins: 250,
    lotteryReservedCoins: 0,
    lotteryClaimsCoins: 12800,
    marketTaxSplitBit: 0,
  };
}
