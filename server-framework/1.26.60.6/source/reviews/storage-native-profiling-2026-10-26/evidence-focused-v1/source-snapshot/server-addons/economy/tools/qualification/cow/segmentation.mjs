import { FOCUSED_OPTIMIZATIONS } from "./profiling.mjs";
/**
 * Large Record Segmentation & Reassembly for COW Storage
 * Multi-slot manifests (e.g. 162-slot returns) chunk into linked segments <= 4 KiB.
 */

import { COW_CONSTANTS, COW_OPTIMIZATIONS, computeChecksum, utf8ByteLength } from './constants.mjs';
import { parseKey } from './keys.mjs';
import { COW_COUNTERS } from './tree.mjs';

// Checkpoint-based FNV Checksum Constants
const INIT_H1 = 0x811c9dc5;
const INIT_H2 = 0x9e3779b9;
const CHECKPOINT_INTERVAL = 1024;
const MAX_CACHED_RECORDS = 32;
const MAX_RECORD_CHARS = 65536; // 64 KiB

// Cache scope WeakMap keyAllocator (same gateway lifetime)
let allocatorChecksumCaches = new WeakMap();
const fallbackRecordChecksumCache = new Map();

export const CHECKSUM_PREFIX_COUNTERS = {
  processedCodeUnits: 0,
  savedCodeUnits: 0,
  fullHashCount: 0,
  prefixReuseCount: 0,
  exactMatchCount: 0,
};

export function resetChecksumPrefixCounters() {
  CHECKSUM_PREFIX_COUNTERS.processedCodeUnits = 0;
  CHECKSUM_PREFIX_COUNTERS.savedCodeUnits = 0;
  CHECKSUM_PREFIX_COUNTERS.fullHashCount = 0;
  CHECKSUM_PREFIX_COUNTERS.prefixReuseCount = 0;
  CHECKSUM_PREFIX_COUNTERS.exactMatchCount = 0;
}

export function getChecksumPrefixCounters() {
  return { ...CHECKSUM_PREFIX_COUNTERS };
}

function getAllocatorRecordCache(keyAllocator) {
  if (!keyAllocator) return fallbackRecordChecksumCache;
  if (typeof keyAllocator === 'object' || typeof keyAllocator === 'function') {
    let cache = allocatorChecksumCaches.get(keyAllocator);
    if (!cache) {
      cache = new Map();
      allocatorChecksumCaches.set(keyAllocator, cache);
    }
    return cache;
  }
  return fallbackRecordChecksumCache;
}

function cacheRecordEntry(keyAllocator, recordKey, entry) {
  const cache = getAllocatorRecordCache(keyAllocator);
  if (cache.has(recordKey)) {
    cache.delete(recordKey);
  }
  cache.set(recordKey, entry);
  if (cache.size > MAX_CACHED_RECORDS) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
}

// Factor A: Memoized verified segment encodings scoped to keyAllocator
let allocatorSegmentEncodings = new WeakMap();
const fallbackSegmentEncodings = new Map();
const MAX_CACHED_SEGMENT_RECORDS = 32;

function getAllocatorSegmentEncodings(keyAllocator) {
  if (!keyAllocator) return fallbackSegmentEncodings;
  if (typeof keyAllocator === 'object' || typeof keyAllocator === 'function') {
    let cache = allocatorSegmentEncodings.get(keyAllocator);
    if (!cache) {
      cache = new Map();
      allocatorSegmentEncodings.set(keyAllocator, cache);
    }
    return cache;
  }
  return fallbackSegmentEncodings;
}

export function clearRecordChecksumCache(keyAllocator = null) {
  if (keyAllocator && (typeof keyAllocator === 'object' || typeof keyAllocator === 'function')) {
    const cache = allocatorChecksumCaches.get(keyAllocator);
    if (cache) cache.clear();
    allocatorChecksumCaches.delete(keyAllocator);

    const segCache = allocatorSegmentEncodings.get(keyAllocator);
    if (segCache) segCache.clear();
    allocatorSegmentEncodings.delete(keyAllocator);
  } else {
    allocatorChecksumCaches = new WeakMap();
    fallbackRecordChecksumCache.clear();
    allocatorSegmentEncodings = new WeakMap();
    fallbackSegmentEncodings.clear();
  }
}

/**
 * Computes exact dual 32-bit UTF-16 FNV checksum with prefix checkpoint reuse.
 * Compares actual raw prefix using exact native string slice equality.
 * Derives immutable mathematical state directly from raw characters;
 * never trusts stored checksum assertions.
 * @param {string} recordKey
 * @param {string} raw
 * @param {object | null} [keyAllocator=null]
 * @returns {string} 16-character hexadecimal checksum
 */
export function computeRecordChecksumWithCheckpoints(recordKey, raw, keyAllocator = null) {
  if (typeof raw !== 'string') {
    throw new TypeError('raw payload must be a string');
  }

  const len = raw.length;
  const imul = Math.imul;
  const key = typeof recordKey === 'string' ? recordKey : '';
  const cache = getAllocatorRecordCache(keyAllocator);
  const entry = key ? cache.get(key) : null;

  // 1. Exact full string match (native C++ equality)
  if (entry && entry.raw === raw) {
    CHECKSUM_PREFIX_COUNTERS.exactMatchCount++;
    CHECKSUM_PREFIX_COUNTERS.savedCodeUnits += len;
    // Refresh LRU order
    cache.delete(key);
    cache.set(key, entry);
    return entry.checksum;
  }

  // 2. Binary search for longest matching prefix checkpoint
  let matchOffset = 0;
  let h1 = INIT_H1;
  let h2 = INIT_H2;
  const newCheckpoints = [];

  if (entry && entry.raw && Array.isArray(entry.checkpoints) && entry.checkpoints.length > 0) {
    let bestCp = null;
    let low = 0;
    let high = entry.checkpoints.length - 1;

    while (low <= high) {
      const mid = (low + high) >> 1;
      const cp = entry.checkpoints[mid];
      if (len >= cp.offset && entry.raw.length >= cp.offset) {
        // Native string slice equality on the full prefix from 0 to cp.offset
        if (raw.slice(0, cp.offset) === entry.raw.slice(0, cp.offset)) {
          bestCp = cp;
          low = mid + 1; // Try longer prefix
        } else {
          high = mid - 1;
        }
      } else {
        high = mid - 1;
      }
    }

    if (bestCp !== null) {
      matchOffset = bestCp.offset;
      h1 = bestCp.h1;
      h2 = bestCp.h2;
      CHECKSUM_PREFIX_COUNTERS.prefixReuseCount++;
      CHECKSUM_PREFIX_COUNTERS.savedCodeUnits += matchOffset;

      for (let i = 0; i < entry.checkpoints.length; i++) {
        const cp = entry.checkpoints[i];
        if (cp.offset <= matchOffset) {
          newCheckpoints.push(cp);
        } else {
          break;
        }
      }
    } else {
      CHECKSUM_PREFIX_COUNTERS.fullHashCount++;
    }
  } else {
    CHECKSUM_PREFIX_COUNTERS.fullHashCount++;
  }

  CHECKSUM_PREFIX_COUNTERS.processedCodeUnits += (len - matchOffset);

  // 3. Continue original FNV algorithm from matchOffset to len
  let currentOffset = matchOffset;
  while (currentOffset < len) {
    const nextBoundary = Math.min(
      len,
      (Math.floor(currentOffset / CHECKPOINT_INTERVAL) + 1) * CHECKPOINT_INTERVAL
    );

    const unrolled = currentOffset + ((nextBoundary - currentOffset) & ~7);
    for (; currentOffset < unrolled; currentOffset += 8) {
      let c = raw.charCodeAt(currentOffset);
      h1 = imul(h1 ^ (c & 0xff), 0x01000193);
      h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
      c = raw.charCodeAt(currentOffset + 1);
      h1 = imul(h1 ^ (c & 0xff), 0x01000193);
      h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
      c = raw.charCodeAt(currentOffset + 2);
      h1 = imul(h1 ^ (c & 0xff), 0x01000193);
      h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
      c = raw.charCodeAt(currentOffset + 3);
      h1 = imul(h1 ^ (c & 0xff), 0x01000193);
      h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
      c = raw.charCodeAt(currentOffset + 4);
      h1 = imul(h1 ^ (c & 0xff), 0x01000193);
      h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
      c = raw.charCodeAt(currentOffset + 5);
      h1 = imul(h1 ^ (c & 0xff), 0x01000193);
      h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
      c = raw.charCodeAt(currentOffset + 6);
      h1 = imul(h1 ^ (c & 0xff), 0x01000193);
      h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
      c = raw.charCodeAt(currentOffset + 7);
      h1 = imul(h1 ^ (c & 0xff), 0x01000193);
      h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
    }
    for (; currentOffset < nextBoundary; currentOffset++) {
      const c = raw.charCodeAt(currentOffset);
      h1 = imul(h1 ^ (c & 0xff), 0x01000193);
      h2 = imul(h2 ^ ((c >> 8) & 0xff), 0x5bd1e995);
    }

    if (currentOffset % CHECKPOINT_INTERVAL === 0) {
      newCheckpoints.push({
        offset: currentOffset,
        h1,
        h2,
      });
    }
  }

  const checksum = (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');

  if (key && len <= MAX_RECORD_CHARS) {
    cacheRecordEntry(keyAllocator, key, {
      raw,
      checkpoints: newCheckpoints,
      checksum,
    });
  }

  return checksum;
}

/**
 * Splits a serialized record string into UTF-8 safe chunks.
 * @param {string} raw
 * @param {number} maxChunkBytes
 * @returns {string[]}
 */
export function chunkUtf8String(raw, maxChunkBytes) {
  const chunks = [];
  let curStart = 0;
  let curBytes = 0;

  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    let charBytes = 1;
    let nextIdx = i;
    if (code <= 0x7f) {
      charBytes = 1;
    } else if (code <= 0x7ff) {
      charBytes = 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < raw.length) {
        const next = raw.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          charBytes = 4;
          nextIdx = i + 1;
        } else {
          charBytes = 3;
        }
      } else {
        charBytes = 3;
      }
    } else {
      charBytes = 3;
    }

    if (curBytes + charBytes > maxChunkBytes && curBytes > 0) {
      chunks.push(raw.slice(curStart, i));
      curStart = i;
      curBytes = 0;
    }

    curBytes += charBytes;
    if (nextIdx > i) {
      i = nextIdx;
    }
  }

  if (curStart < raw.length) {
    chunks.push(raw.slice(curStart));
  }

  return chunks;
}

/**
 * Checks if a record requires segmentation.
 * @param {any} record
 * @returns {boolean}
 */
export function requiresSegmentation(record) {
  const raw = JSON.stringify(record);
  return utf8ByteLength(raw) > COW_CONSTANTS.MAX_SEGMENT_BYTES;
}

/**
 * Segments a large record into segment descriptors and page writes <= 4 KiB.
 * @param {string} recordKey
 * @param {any} record
 * @param {number} generation
 * @param {import('./keys.mjs').MonotonicKeyAllocator} keyAllocator
 * @returns {{
 *   descriptor: { key: string, isSegmented: true, segmentKeys: string[], totalBytes: number, checksum: string },
 *   segmentPages: Array<{ key: string, raw: string, byteLength: number, checksum: string }>
 * }}
 */
/**
 * Splits a serialized JSON string stably using natural delimiters (},{" or ,")
 * targeting <= COW_CONSTANTS.MAX_SEGMENT_BYTES with exact escaping overhead checks.
 * @param {string} raw
 * @param {string} recordKey
 * @returns {string[]}
 */
function splitRawRecordIntoChunks(raw, recordKey, cachedRecord = null) {
  const rawChunks = [];
  let idx = 0;

  while (idx < raw.length) {
    if (idx >= raw.length) break;
    // The entire delimiter-search/size-check lookahead must be identical.
    // Last chunks are deliberately recomputed: length changes can change splitting.
    const previousChunk = cachedRecord?.chunks?.[rawChunks.length];
    if (FOCUSED_OPTIMIZATIONS.enabled && previousChunk && cachedRecord.offsets?.[rawChunks.length] === idx &&
        cachedRecord.raw.length - idx > 2400 && raw.length - idx > 2400 &&
        cachedRecord.raw.slice(idx, idx + 2400) === raw.slice(idx, idx + 2400)) {
      rawChunks.push(previousChunk);
      idx += previousChunk.length;
      continue;
    }
    const maxCandidateLen = Math.min(2400, raw.length - idx);
    let cut = idx + maxCandidateLen;

    if (cut < raw.length) {
      const minSearch = Math.max(idx + 1, cut - 600);
      const searchWindow = raw.slice(minSearch, cut);

      const d1 = '},{"';
      const idxD1 = searchWindow.lastIndexOf(d1);
      if (idxD1 !== -1) {
        cut = minSearch + idxD1 + 2; // cut after '},' so next chunk starts with '{"'
      } else {
        const d2 = ',"';
        const idxD2 = searchWindow.lastIndexOf(d2);
        if (idxD2 !== -1) {
          cut = minSearch + idxD2 + 1; // cut after ','
        } else {
          const idxComma = searchWindow.lastIndexOf(',');
          if (idxComma !== -1) {
            cut = minSearch + idxComma + 1;
          }
        }
      }

      const code = raw.charCodeAt(cut - 1);
      if (code >= 0xd800 && code <= 0xdbff) {
        cut--;
      }
    }

    let chunkData = raw.slice(idx, cut);
    if (cut - idx > 1800) {
      COW_COUNTERS.encodeCount++;
      let testRaw = JSON.stringify({
        type: 'segment',
        recordKey,
        segmentIndex: rawChunks.length,
        totalSegments: 9999,
        chunkBytes: utf8ByteLength(chunkData),
        data: chunkData,
      });

      while (utf8ByteLength(testRaw) > COW_CONSTANTS.MAX_SEGMENT_BYTES && cut > idx + 50) {
        cut = Math.floor(idx + (cut - idx) * 0.85);
        const code = raw.charCodeAt(cut - 1);
        if (code >= 0xd800 && code <= 0xdbff) {
          cut--;
        }
        chunkData = raw.slice(idx, cut);
        COW_COUNTERS.encodeCount++;
        testRaw = JSON.stringify({
          type: 'segment',
          recordKey,
          segmentIndex: rawChunks.length,
          totalSegments: 9999,
          chunkBytes: utf8ByteLength(chunkData),
          data: chunkData,
        });
      }
    }

    rawChunks.push(chunkData);
    idx = cut;
  }

  return rawChunks;
}

/**
 * Segments a large record into segment descriptors and page writes <= 4 KiB.
 * Reuses immutable unchanged segments when an existing descriptor and storage port are provided.
 * @param {string} recordKey
 * @param {any} record
 * @param {number} generation
 * @param {import('./keys.mjs').MonotonicKeyAllocator} keyAllocator
 * @param {object | null} [existingDescriptor=null]
 * @param {{ loadShard: (k: string) => string | null } | null} [storagePort=null]
 * @param {{ encodedPayload?: string, byteLength?: number, checksum?: string } | null} [options=null]
 * @returns {{
 *   descriptor: { key: string, isSegmented: true, segmentKeys: string[], totalBytes: number, checksum: string, _bytes?: number },
 *   segmentPages: Array<{ key: string, raw: string, byteLength: number, checksum: string }>
 * }}
 */
export function segmentRecord(
  recordKey,
  record,
  generation,
  keyAllocator,
  existingDescriptor = null,
  storagePort = null,
  options = null
) {
  let raw;
  let totalBytes;
  let totalChecksum;

  if (options && typeof options.encodedPayload === 'string') {
    // Explicit pre-encoded JSON payload passed by caller to eliminate duplicate serialization
    raw = options.encodedPayload;
    totalBytes = typeof options.byteLength === 'number' ? options.byteLength : utf8ByteLength(raw);
    COW_COUNTERS.hashCount++;
    totalChecksum = computeRecordChecksumWithCheckpoints(recordKey, raw, keyAllocator);
  } else {
    // Standard public API: serialize record to JSON string (correctly preserves string records)
    COW_COUNTERS.encodeCount++;
    raw = JSON.stringify(record);
    totalBytes = utf8ByteLength(raw);
    COW_COUNTERS.hashCount++;
    totalChecksum = computeRecordChecksumWithCheckpoints(recordKey, raw, keyAllocator);
  }

  const segCache = COW_OPTIMIZATIONS.factorA ? getAllocatorSegmentEncodings(keyAllocator) : null;
  const cachedRecord = (COW_OPTIMIZATIONS.factorA && segCache) ? segCache.get(recordKey) : null;

  const rawChunks = splitRawRecordIntoChunks(raw, recordKey, cachedRecord);
  const totalSegments = rawChunks.length;
  const segmentPages = [];
  const segmentKeys = [];
  const newCachedSegments = [];

  for (let i = 0; i < rawChunks.length; i++) {
    const chunkData = rawChunks[i];
    let segRaw = null;
    let segBytes = null;
    let reusedKey = null;
    let segChecksum = null;

    if (
      COW_OPTIMIZATIONS.factorA &&
      cachedRecord &&
      cachedRecord.totalSegments === totalSegments &&
      cachedRecord.segments[i] &&
      cachedRecord.segments[i].chunkData === chunkData
    ) {
      const cachedSeg = cachedRecord.segments[i];
      segRaw = cachedSeg.segRaw;
      segBytes = cachedSeg.segBytes;
      segChecksum = cachedSeg.checksum;

      if (
        existingDescriptor &&
        existingDescriptor.isSegmented &&
        Array.isArray(existingDescriptor.segmentKeys) &&
        i < existingDescriptor.segmentKeys.length &&
        storagePort
      ) {
        const candidateKey = existingDescriptor.segmentKeys[i];
        if (candidateKey === cachedSeg.segKey || parseKey(candidateKey)) {
          const existingRaw = storagePort.loadShard(candidateKey);
          if (existingRaw === segRaw) {
            reusedKey = candidateKey;
          }
        }
      }
    } else {
      const segPayload = {
        type: 'segment',
        recordKey,
        segmentIndex: i,
        totalSegments,
        chunkBytes: utf8ByteLength(chunkData),
        data: chunkData,
      };
      COW_COUNTERS.encodeCount++;
      segRaw = JSON.stringify(segPayload);
      segBytes = utf8ByteLength(segRaw);

      if (segBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
        throw new Error(
          `SEGMENTATION_ERROR: Segment ${i} for record ${recordKey} exceeds ${COW_CONSTANTS.MAX_SEGMENT_BYTES} bytes (${segBytes})`
        );
      }

      if (
        existingDescriptor &&
        existingDescriptor.isSegmented &&
        Array.isArray(existingDescriptor.segmentKeys) &&
        i < existingDescriptor.segmentKeys.length &&
        storagePort
      ) {
        const candidateKey = existingDescriptor.segmentKeys[i];
        const parsed = parseKey(candidateKey);
        if (parsed) {
          const existingRaw = storagePort.loadShard(candidateKey);
          if (existingRaw === segRaw) {
            reusedKey = candidateKey;
          }
        }
      }
    }

    if (reusedKey) {
      segmentKeys.push(reusedKey);
      if (COW_OPTIMIZATIONS.factorA) {
        newCachedSegments.push({
          chunkData,
          segRaw,
          segBytes,
          checksum: segChecksum || (cachedRecord?.segments[i]?.checksum ?? null),
          segKey: reusedKey,
        });
      }
    } else {
      // Private allocator-scoped encoding cache established this checksum from
      // the exact same segRaw; new key identity does not change content hash.
      if (!FOCUSED_OPTIMIZATIONS.enabled || segChecksum === null) {
        COW_COUNTERS.hashCount++;
        segChecksum = computeChecksum(segRaw);
      }
      const segKey = keyAllocator.allocateSegmentKey(generation, segRaw, segChecksum);
      segmentKeys.push(segKey);
      segmentPages.push({
        key: segKey,
        raw: segRaw,
        byteLength: segBytes,
        checksum: segChecksum,
      });
      if (COW_OPTIMIZATIONS.factorA) {
        newCachedSegments.push({
          chunkData,
          segRaw,
          segBytes,
          checksum: segChecksum,
          segKey,
        });
      }
    }
  }

  if (COW_OPTIMIZATIONS.factorA && segCache) {
    let chunkOffset = 0;
    const offsets = rawChunks.map(chunk => { const offset = chunkOffset; chunkOffset += chunk.length; return offset; });
    if (segCache.has(recordKey)) segCache.delete(recordKey);
    segCache.set(recordKey, {
      raw,
      chunks: raw.length <= MAX_RECORD_CHARS ? rawChunks : null,
      offsets: raw.length <= MAX_RECORD_CHARS ? offsets : null,
      totalSegments,
      segments: newCachedSegments,
    });
    if (segCache.size > MAX_CACHED_SEGMENT_RECORDS) {
      const oldest = segCache.keys().next().value;
      segCache.delete(oldest);
    }
  }

  const descriptor = {
    key: recordKey,
    isSegmented: true,
    segmentKeys,
    totalBytes,
    checksum: totalChecksum,
  };
  COW_COUNTERS.encodeCount++;
  descriptor._bytes = utf8ByteLength(JSON.stringify(descriptor));

  return {
    descriptor,
    segmentPages,
  };
}

/**
 * Reassembles a segmented record from storage.
 * @param {{ key: string, isSegmented: true, segmentKeys: string[], totalBytes: number, checksum: string }} descriptor
 * @param {{ loadShard: (k: string) => string | null }} storagePort
 * @returns {any} Reassembled parsed record
 */
export function reassembleSegmentedRecord(descriptor, storagePort) {
  if (!descriptor || !descriptor.isSegmented || !Array.isArray(descriptor.segmentKeys)) {
    throw new TypeError('Invalid segmented record descriptor');
  }

  let fullString = '';
  for (let i = 0; i < descriptor.segmentKeys.length; i++) {
    const segKey = descriptor.segmentKeys[i];
    const segRaw = storagePort.loadShard(segKey);
    if (segRaw === null) {
      throw new Error(`SEGMENTATION_ERROR: Missing segment ${i} (key: '${segKey}') for record ${descriptor.key}`);
    }

    let parsed;
    try {
      parsed = JSON.parse(segRaw);
    } catch (e) {
      throw new Error(`SEGMENTATION_ERROR: Malformed segment ${i} (key: '${segKey}'): ${e}`);
    }

    if (parsed.type !== 'segment' || parsed.segmentIndex !== i || parsed.recordKey !== descriptor.key) {
      throw new Error(`SEGMENTATION_ERROR: Corrupted segment header for key '${segKey}'`);
    }

    fullString += parsed.data;
  }

  const actualBytes = utf8ByteLength(fullString);
  if (actualBytes !== descriptor.totalBytes) {
    throw new Error(
      `SEGMENTATION_ERROR: Total byte length mismatch for ${descriptor.key} (expected ${descriptor.totalBytes}, got ${actualBytes})`
    );
  }

  const actualChecksum = computeChecksum(fullString);
  if (actualChecksum !== descriptor.checksum) {
    throw new Error(
      `SEGMENTATION_ERROR: Checksum mismatch for ${descriptor.key} (expected ${descriptor.checksum}, got ${actualChecksum})`
    );
  }

  return JSON.parse(fullString);
}
