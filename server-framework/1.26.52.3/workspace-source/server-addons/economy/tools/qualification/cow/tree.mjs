/**
 * Central Bank & Player Economy - COW Hierarchical B+ Tree Index
 * Implements immutable path-copying, bounded fanout (16), bounded depth (4),
 * target page size (4 KiB), and safety ceiling (16 KiB).
 * Supports incremental async boot building in bounded tick-metered batches.
 */

import { COW_CONSTANTS, COW_OPTIMIZATIONS, computeChecksum, utf8ByteLength, getMonotonicNow } from './constants.mjs';
import { clearReachablePageCache } from './gc.mjs';

function deepFreeze(obj) {
  if (obj === null || typeof obj !== 'object' || Object.isFrozen(obj)) {
    return obj;
  }
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    deepFreeze(obj[key]);
  }
  return obj;
}

// Scoped per-store verified page cache: WeakMap<storagePort, Map<pageKey, { node: any, checksum: string }>>
const storePageCaches = new WeakMap();
const activeCaches = new Set();
const fallbackPageCache = new Map();
const MAX_PAGE_CACHE_SIZE = 500;

export const COW_COUNTERS = {
  encodeCount: 0,
  hashCount: 0,
  pageWriteCount: 0,
};

export function resetCowCounters() {
  COW_COUNTERS.encodeCount = 0;
  COW_COUNTERS.hashCount = 0;
  COW_COUNTERS.pageWriteCount = 0;
}

export function getCowCounters() {
  return { ...COW_COUNTERS };
}

function getStorePageCache(storagePort) {
  if (!storagePort) return fallbackPageCache;
  if (typeof storagePort === 'object' || typeof storagePort === 'function') {
    let cache = storePageCaches.get(storagePort);
    if (!cache) {
      cache = new Map();
      storePageCaches.set(storagePort, cache);
      activeCaches.add(new WeakRef(cache));
    }
    return cache;
  }
  return fallbackPageCache;
}

export function clearVerifiedPageCache(storagePort = null, pageKey = null) {
  if (typeof storagePort === 'string') {
    pageKey = storagePort;
    storagePort = null;
  }
  if (storagePort) {
    const cache = getStorePageCache(storagePort);
    if (pageKey) {
      cache.delete(pageKey);
    } else {
      cache.clear();
      clearReachablePageCache(storagePort);
    }
  } else {
    for (const ref of activeCaches) {
      const c = ref.deref();
      if (c) {
        if (pageKey) c.delete(pageKey);
        else c.clear();
      } else {
        activeCaches.delete(ref);
      }
    }
    if (pageKey) {
      fallbackPageCache.delete(pageKey);
    } else {
      fallbackPageCache.clear();
      clearReachablePageCache();
    }
  }
}

export function cacheVerifiedPage(storagePortOrKey, pageKeyOrNode, nodeOrChecksum, checksum = null) {
  let storagePort = null;
  let pageKey, node, chk;
  if (typeof storagePortOrKey === 'string') {
    pageKey = storagePortOrKey;
    node = pageKeyOrNode;
    chk = nodeOrChecksum;
  } else {
    storagePort = storagePortOrKey;
    pageKey = pageKeyOrNode;
    node = nodeOrChecksum;
    chk = checksum;
  }
  if (pageKey && node) {
    const cache = getStorePageCache(storagePort);
    if (cache.size >= MAX_PAGE_CACHE_SIZE) {
      const firstKey = cache.keys().next().value;
      cache.delete(firstKey);
    }
    cache.set(pageKey, { node: deepFreeze(node), checksum: chk });
  }
}

/**
 * Loads and verifies a page from storage port or verified page cache.
 * Scoped by storagePort to prevent cross-store cache pollution or bypass.
 * @param {{ loadShard: (k: string) => string | null }} storagePort
 * @param {string} pageKey
 * @param {string} [expectedChecksum]
 * @param {number} [expectedDepth]
 * @returns {any}
 */
export function loadVerifiedPage(storagePort, pageKey, expectedChecksum, expectedDepth) {
  const storeCache = getStorePageCache(storagePort);
  if (storeCache.has(pageKey)) {
    const cached = storeCache.get(pageKey);
    if (expectedChecksum && cached.checksum && cached.checksum !== expectedChecksum) {
      throw new Error(`STORAGE_ERROR: Checksum mismatch on cached page '${pageKey}' (expected ${expectedChecksum}, got ${cached.checksum})`);
    }
    if (expectedDepth !== undefined && cached.node && cached.node.depth !== expectedDepth) {
      throw new Error(`STORAGE_ERROR: Depth mismatch on cached page '${pageKey}' (expected ${expectedDepth}, got ${cached.node.depth})`);
    }
    return cached.node;
  }

  const raw = storagePort.loadShard(pageKey);
  if (raw === null) {
    throw new Error(`STORAGE_ERROR: Missing tree page '${pageKey}'`);
  }
  const actualBytes = utf8ByteLength(raw);
  if (actualBytes > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES) {
    throw new Error(`STORAGE_ERROR: Page '${pageKey}' exceeds 16KiB ceiling (${actualBytes} > ${COW_CONSTANTS.MAX_PAGE_CEILING_BYTES})`);
  }
  if (actualBytes > COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES) {
    throw new Error(`STORAGE_ERROR: Page '${pageKey}' exceeds property limit (${actualBytes} > 29999)`);
  }
  const actualChecksum = computeChecksum(raw);
  if (expectedChecksum && actualChecksum !== expectedChecksum) {
    throw new Error(
      `STORAGE_ERROR: Checksum mismatch on page '${pageKey}' (expected ${expectedChecksum}, got ${actualChecksum})`
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`STORAGE_ERROR: Corrupted JSON in page '${pageKey}': ${err}`);
  }
  if (expectedDepth !== undefined && parsed.depth !== expectedDepth) {
    throw new Error(`STORAGE_ERROR: Depth mismatch on page '${pageKey}' (expected ${expectedDepth}, got ${parsed.depth})`);
  }
  if (parsed && parsed.type === 'cow_leaf' && Array.isArray(parsed.entries)) {
    for (const ent of parsed.entries) {
      if (ent && typeof ent._bytes !== 'number') {
        COW_COUNTERS.encodeCount++;
        Object.defineProperty(ent, '_bytes', {
          value: utf8ByteLength(JSON.stringify(ent)),
          writable: false,
          enumerable: false,
          configurable: true,
        });
      }
    }
  }
  deepFreeze(parsed);
  if (storeCache.size >= MAX_PAGE_CACHE_SIZE) {
    const firstKey = storeCache.keys().next().value;
    storeCache.delete(firstKey);
  }
  storeCache.set(pageKey, { node: parsed, checksum: actualChecksum });
  return parsed;
}

/**
 * Helper to serialize, bound-check, and allocate a tree node page.
 * Enforces both the 16 KiB node ceiling and strict 30 KB limit.
 * Uses getMonotonicNow clock fallback when performance is undefined.
 * @param {string} category
 * @param {number} generation
 * @param {any} node
 * @param {import('./keys.mjs').MonotonicKeyAllocator} keyAllocator
 * @param {object} [timing]
 * @param {object} [storagePort=null]
 * @returns {{ pageKey: string, raw: string, byteLength: number, checksum: string, count: number, keyRangeEnd: string }}
 */
export function packNode(category, generation, node, keyAllocator, timing = null, storagePort = null) {
  const now = (timing && timing.now) ? timing.now : getMonotonicNow;
  function safeNow() {
    try {
      const v = now();
      return typeof v === 'number' ? v : 0;
    } catch (_) {
      return 0;
    }
  }
  const tStart = timing ? safeNow() : 0;
  let raw;
  let byteLength;

  if (COW_OPTIMIZATIONS.factorD && node.type === 'cow_leaf' && Array.isArray(node.entries)) {
    const entryRaws = new Array(node.entries.length);
    for (let ei = 0; ei < node.entries.length; ei++) {
      const ent = node.entries[ei];
      if (ent._raw && typeof ent._raw === 'string') {
        entryRaws[ei] = ent._raw;
      } else {
        COW_COUNTERS.encodeCount++;
        const s = JSON.stringify(ent);
        try {
          Object.defineProperty(ent, '_raw', { value: s, enumerable: false, writable: false, configurable: true });
        } catch (_) {}
        entryRaws[ei] = s;
      }
    }
    raw = '{"type":"cow_leaf","category":' + JSON.stringify(category) + ',"depth":1,"entries":[' + entryRaws.join(',') + ']}';
    byteLength = utf8ByteLength(raw);
  } else if (COW_OPTIMIZATIONS.factorD && node.type === 'cow_index' && Array.isArray(node.children)) {
    const childRaws = new Array(node.children.length);
    for (let ci = 0; ci < node.children.length; ci++) {
      const ch = node.children[ci];
      if (ch._raw && typeof ch._raw === 'string') {
        childRaws[ci] = ch._raw;
      } else {
        COW_COUNTERS.encodeCount++;
        const s = JSON.stringify(ch);
        try {
          Object.defineProperty(ch, '_raw', { value: s, enumerable: false, writable: false, configurable: true });
        } catch (_) {}
        childRaws[ci] = s;
      }
    }
    raw = '{"type":"cow_index","category":' + JSON.stringify(category) + ',"depth":' + node.depth + ',"children":[' + childRaws.join(',') + ']}';
    byteLength = utf8ByteLength(raw);
  } else {
    COW_COUNTERS.encodeCount++;
    raw = JSON.stringify(node);
    byteLength = utf8ByteLength(raw);
  }

  if (byteLength > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES) {
    throw new Error(`STORAGE_ERROR: Packed node for ${category} exceeds 16KiB ceiling: ${byteLength} > ${COW_CONSTANTS.MAX_PAGE_CEILING_BYTES}`);
  }
  if (byteLength > COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES) {
    throw new Error(`STORAGE_ERROR: Packed node for ${category} exceeds 30k limit: ${byteLength}`);
  }
  COW_COUNTERS.hashCount++;
  const checksum = computeChecksum(raw);
  const pageKey = keyAllocator.allocatePageKey(generation, raw, 'econ_p', checksum);

  let keyRangeEnd = '';
  let count = 0;
  if (node.type === 'cow_leaf') {
    count = node.entries.length;
    keyRangeEnd = count > 0 ? node.entries[count - 1].key : '';
  } else {
    count = node.children.reduce((acc, c) => acc + c.count, 0);
    keyRangeEnd = node.children.length > 0 ? node.children[node.children.length - 1].keyRangeEnd : '';
  }

  // Candidate pages are not cached in verified store cache until publication is COMMITTED
  if (timing) {
    timing.serializeHashMs = (timing.serializeHashMs || 0) + Math.max(0, safeNow() - tStart);
  }
  deepFreeze(node);
  return { pageKey, raw, byteLength, checksum, count, keyRangeEnd, node };
}

/**
 * Packs sorted entries into leaf page nodes targeting <= TARGET_PAGE_BYTES (4096 bytes).
 * Uses linear estimation to avoid quadratic JSON stringification.
 * @param {string} category
 * @param {number} generation
 * @param {Array<{ key: string, data: any, isSegmented?: boolean, segmentKeys?: string[], totalBytes?: number, checksum?: string }>} sortedEntries
 * @param {import('./keys.mjs').MonotonicKeyAllocator} keyAllocator
 * @param {Array<{ key: string, raw: string, byteLength: number, checksum: string }>} outPages
 * @param {object} [timing]
 * @returns {Array<{ keyRangeEnd: string, pageKey: string, checksum: string, byteLength: number, count: number }>}
 */
function packEntriesIntoLeafPointers(category, generation, sortedEntries, keyAllocator, outPages, timing = null, storagePort = null) {
  if (sortedEntries.length === 0) {
    const emptyLeaf = { type: 'cow_leaf', category, depth: 1, entries: [] };
    const packed = packNode(category, generation, emptyLeaf, keyAllocator, timing, storagePort);
    outPages.push({ key: packed.pageKey, raw: packed.raw, byteLength: packed.byteLength, checksum: packed.checksum, node: packed.node });
    return [{
      keyRangeEnd: packed.keyRangeEnd,
      pageKey: packed.pageKey,
      checksum: packed.checksum,
      byteLength: packed.byteLength,
      count: 0,
    }];
  }

  const leafPointers = [];
  let curLeafEntries = [];
  let curEstimatedBytes = 60; // approximate overhead of leaf envelope

  for (let i = 0; i < sortedEntries.length; i++) {
    const entry = sortedEntries[i];
    const entryEst = typeof entry._bytes === 'number'
      ? (entry._bytes + 1)
      : (COW_COUNTERS.encodeCount++, utf8ByteLength(JSON.stringify(entry)) + 1);

    if (curEstimatedBytes + entryEst > COW_CONSTANTS.TARGET_PAGE_BYTES && curLeafEntries.length > 0) {
      // Test actual JSON size
      const testLeaf = { type: 'cow_leaf', category, depth: 1, entries: curLeafEntries };
      const packed = packNode(category, generation, testLeaf, keyAllocator, timing, storagePort);
      outPages.push({ key: packed.pageKey, raw: packed.raw, byteLength: packed.byteLength, checksum: packed.checksum, node: packed.node });
      leafPointers.push({
        keyRangeEnd: packed.keyRangeEnd,
        pageKey: packed.pageKey,
        checksum: packed.checksum,
        byteLength: packed.byteLength,
        count: packed.count,
      });

      curLeafEntries = [entry];
      curEstimatedBytes = 60 + entryEst;
    } else {
      curLeafEntries.push(entry);
      curEstimatedBytes += entryEst;
    }
  }

  if (curLeafEntries.length > 0) {
    const testLeaf = { type: 'cow_leaf', category, depth: 1, entries: curLeafEntries };
    const packed = packNode(category, generation, testLeaf, keyAllocator, timing, storagePort);
    outPages.push({ key: packed.pageKey, raw: packed.raw, byteLength: packed.byteLength, checksum: packed.checksum, node: packed.node });
    leafPointers.push({
      keyRangeEnd: packed.keyRangeEnd,
      pageKey: packed.pageKey,
      checksum: packed.checksum,
      byteLength: packed.byteLength,
      count: packed.count,
    });
  }

  return leafPointers;
}

/**
 * Builds index levels bottom-up from leaf pointers with fanout <= NODE_FANOUT (16).
 * @param {string} category
 * @param {number} generation
 * @param {Array<{ keyRangeEnd: string, pageKey: string, checksum: string, byteLength: number, count: number }>} leafPointers
 * @param {import('./keys.mjs').MonotonicKeyAllocator} keyAllocator
 * @param {Array<{ key: string, raw: string, byteLength: number, checksum: string }>} outPages
 * @param {object} [timing]
 * @param {object} [storagePort=null]
 * @returns {{ pageKey: string, checksum: string, byteLength: number, count: number, depth: number }}
 */
function buildIndexLevels(category, generation, leafPointers, keyAllocator, outPages, timing = null, storagePort = null) {
  if (leafPointers.length === 1) {
    const rootPtr = leafPointers[0];
    return {
      pageKey: rootPtr.pageKey,
      checksum: rootPtr.checksum,
      byteLength: rootPtr.byteLength,
      count: rootPtr.count,
      depth: 1,
    };
  }

  let currentLevelPointers = leafPointers;
  let currentDepth = 1;

  while (currentLevelPointers.length > 1) {
    currentDepth += 1;
    if (currentDepth > COW_CONSTANTS.MAX_TREE_DEPTH) {
      throw new Error(
        `STORAGE_ERROR: Tree depth exceeded ceiling (${currentDepth} > ${COW_CONSTANTS.MAX_TREE_DEPTH}) for category '${category}'`
      );
    }

    const nextLevelPointers = [];
    for (let i = 0; i < currentLevelPointers.length; i += COW_CONSTANTS.NODE_FANOUT) {
      const childrenSlice = currentLevelPointers.slice(i, i + COW_CONSTANTS.NODE_FANOUT);
      const indexNode = {
        type: 'cow_index',
        category,
        depth: currentDepth,
        children: childrenSlice,
      };
      const packed = packNode(category, generation, indexNode, keyAllocator, timing, storagePort);
      outPages.push({ key: packed.pageKey, raw: packed.raw, byteLength: packed.byteLength, checksum: packed.checksum, node: packed.node });
      nextLevelPointers.push({
        keyRangeEnd: packed.keyRangeEnd,
        pageKey: packed.pageKey,
        checksum: packed.checksum,
        byteLength: packed.byteLength,
        count: packed.count,
      });
    }

    currentLevelPointers = nextLevelPointers;
  }

  const rootPtr = currentLevelPointers[0];
  return {
    pageKey: rootPtr.pageKey,
    checksum: rootPtr.checksum,
    byteLength: rootPtr.byteLength,
    count: rootPtr.count,
    depth: currentDepth,
  };
}

/**
 * Builds an initial COW tree synchronously from a list of entries for a category.
 * @param {string} category
 * @param {number} generation
 * @param {Array<{ key: string, data: any, isSegmented?: boolean, segmentKeys?: string[], totalBytes?: number, checksum?: string }>} entries
 * @param {import('./keys.mjs').MonotonicKeyAllocator} keyAllocator
 * @param {Array<{ key: string, raw: string, byteLength: number, checksum: string }>} outPages
 * @param {object} [options]
 * @returns {{ pageKey: string, checksum: string, byteLength: number, count: number, depth: number }}
 */
export function buildTreeFromEntries(category, generation, entries, keyAllocator, outPages, options = {}) {
  const timing = options?.timing || null;
  const storagePort = options?.storagePort || null;
  for (const ent of entries) {
    if (ent && typeof ent._bytes !== 'number') {
      COW_COUNTERS.encodeCount++;
      Object.defineProperty(ent, '_bytes', {
        value: utf8ByteLength(JSON.stringify(ent)),
        writable: false,
        enumerable: false,
        configurable: true,
      });
    }
  }
  const sorted = [...entries].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const leafPointers = packEntriesIntoLeafPointers(category, generation, sorted, keyAllocator, outPages, timing, storagePort);
  return buildIndexLevels(category, generation, leafPointers, keyAllocator, outPages, timing, storagePort);
}

/**
 * Asynchronously builds a COW tree from sorted entries in bounded tick-metered batches.
 * Yields ticks outside transactions, reports actual progress ticks (nodes created, bytes encoded),
 * publishes pages to storage in bounded batches with verified readback,
 * and directly hydrates an in-memory cache to eliminate duplicate scan overhead.
 *
 * @param {string} category
 * @param {number} generation
 * @param {Array<{ key: string, data: any, isSegmented?: boolean, segmentKeys?: string[], totalBytes?: number, checksum?: string }>} entries
 * @param {import('./keys.mjs').MonotonicKeyAllocator} keyAllocator
 * @param {{ loadShard: (k: string) => string | null, saveShard: (k: string, v: string) => void }} storagePort
 * @param {object} [options]
 * @param {(ticks: number) => Promise<void>} [options.sleepTicks]
 * @param {(progress: object) => void} [options.onProgress]
 * @param {number} [options.batchSize=16]
 * @param {Map<string, any>} [options.hydrateCache]
 * @param {Array<{ key: string, raw: string, byteLength: number, checksum: string }>} [options.stagedSegmentPages=[]]
 * @returns {Promise<{ pageKey: string, checksum: string, byteLength: number, count: number, depth: number }>}
 */
export async function buildTreeFromEntriesChunked(
  category,
  generation,
  entries,
  keyAllocator,
  storagePort,
  options = {}
) {
  const sleepFn = options.sleepTicks || (async () => {});
  const progressFn = options.onProgress || (() => {});
  const batchSize = options.batchSize || 16;
  const hydrateCache = options.hydrateCache || null;
  const stagedSegmentPages = options.stagedSegmentPages || [];

  // Publish any segmented pages for this category in bounded batches
  for (let sIdx = 0; sIdx < stagedSegmentPages.length; sIdx += batchSize) {
    const sBatch = stagedSegmentPages.slice(sIdx, sIdx + batchSize);
    for (const sp of sBatch) {
      storagePort.saveShard(sp.key, sp.raw);
      const rb = storagePort.loadShard(sp.key);
      if (rb !== sp.raw) {
        throw new Error(`Readback mismatch on segment page '${sp.key}' during chunked boot`);
      }
    }
    await sleepFn(1);
  }

  const sorted = [...entries].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  let nodesCreated = 0;
  let bytesEncoded = 0;

  if (sorted.length === 0) {
    const emptyLeaf = { type: 'cow_leaf', category, depth: 1, entries: [] };
    const packed = packNode(category, generation, emptyLeaf, keyAllocator, null, storagePort);
    storagePort.saveShard(packed.pageKey, packed.raw);
    const rb = storagePort.loadShard(packed.pageKey);
    if (rb !== packed.raw) {
      throw new Error(`Readback mismatch on empty leaf '${packed.pageKey}'`);
    }
    progressFn({
      event: 'boot_category_empty',
      category,
      nodesCreated: 1,
      bytesEncoded: packed.byteLength,
    });
    return {
      pageKey: packed.pageKey,
      checksum: packed.checksum,
      byteLength: packed.byteLength,
      count: 0,
      depth: 1,
    };
  }

  // 1. Pack and publish leaf pages in bounded tick-metered batches
  const leafPointers = [];
  let curLeafEntries = [];
  let curEstimatedBytes = 60;
  const pendingLeavesToWrite = [];

  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i];
    const entryEst = typeof entry._bytes === 'number'
      ? (entry._bytes + 1)
      : (COW_COUNTERS.encodeCount++, utf8ByteLength(JSON.stringify(entry)) + 1);

    if (curEstimatedBytes + entryEst > COW_CONSTANTS.TARGET_PAGE_BYTES && curLeafEntries.length > 0) {
      const leafNode = { type: 'cow_leaf', category, depth: 1, entries: curLeafEntries };
      const packed = packNode(category, generation, leafNode, keyAllocator, null, storagePort);
      pendingLeavesToWrite.push(packed);
      leafPointers.push({
        keyRangeEnd: packed.keyRangeEnd,
        pageKey: packed.pageKey,
        checksum: packed.checksum,
        byteLength: packed.byteLength,
        count: packed.count,
      });

      // Directly hydrate in-memory cache
      if (hydrateCache) {
        for (const ent of curLeafEntries) {
          const record = ent.isSegmented ? (ent._fullRecord || ent.data || ent) : ent.data;
          hydrateCache.set(ent.key, deepFreeze(record));
        }
      }

      curLeafEntries = [entry];
      curEstimatedBytes = 60 + entryEst;
    } else {
      curLeafEntries.push(entry);
      curEstimatedBytes += entryEst;
    }

    // Flush and publish if batch threshold reached
    if (pendingLeavesToWrite.length >= batchSize) {
      for (const p of pendingLeavesToWrite) {
        storagePort.saveShard(p.pageKey, p.raw);
        const rb = storagePort.loadShard(p.pageKey);
        if (rb !== p.raw) {
          throw new Error(`Readback mismatch on leaf page '${p.pageKey}' during chunked boot`);
        }
        if (COW_OPTIMIZATIONS.factorC) {
          cacheVerifiedPage(storagePort, p.pageKey, p.node, p.checksum);
        }
        nodesCreated++;
        bytesEncoded += p.byteLength;
      }
      pendingLeavesToWrite.length = 0;
      progressFn({
        event: 'boot_leaf_step',
        category,
        nodesCreated,
        bytesEncoded,
        processedEntries: i + 1,
        totalEntries: sorted.length,
      });
      await sleepFn(1);
    }
  }

  if (curLeafEntries.length > 0) {
    const leafNode = { type: 'cow_leaf', category, depth: 1, entries: curLeafEntries };
    const packed = packNode(category, generation, leafNode, keyAllocator, null, storagePort);
    pendingLeavesToWrite.push(packed);
    leafPointers.push({
      keyRangeEnd: packed.keyRangeEnd,
      pageKey: packed.pageKey,
      checksum: packed.checksum,
      byteLength: packed.byteLength,
      count: packed.count,
    });
    if (hydrateCache) {
      for (const ent of curLeafEntries) {
        const record = ent.isSegmented ? (ent._fullRecord || ent.data || ent) : ent.data;
        hydrateCache.set(ent.key, deepFreeze(record));
      }
    }
  }

  if (pendingLeavesToWrite.length > 0) {
    for (const p of pendingLeavesToWrite) {
      storagePort.saveShard(p.pageKey, p.raw);
      const rb = storagePort.loadShard(p.pageKey);
      if (rb !== p.raw) {
        throw new Error(`Readback mismatch on leaf page '${p.pageKey}' during chunked boot`);
      }
      if (COW_OPTIMIZATIONS.factorC) {
        cacheVerifiedPage(storagePort, p.pageKey, p.node, p.checksum);
      }
      nodesCreated++;
      bytesEncoded += p.byteLength;
    }
    pendingLeavesToWrite.length = 0;
    progressFn({
      event: 'boot_leaf_step',
      category,
      nodesCreated,
      bytesEncoded,
      processedEntries: sorted.length,
      totalEntries: sorted.length,
    });
    await sleepFn(1);
  }

  if (leafPointers.length === 1) {
    const rootPtr = leafPointers[0];
    progressFn({
      event: 'boot_category_complete',
      category,
      rootKey: rootPtr.pageKey,
      depth: 1,
      count: rootPtr.count,
      nodesCreated,
      bytesEncoded,
    });
    return {
      pageKey: rootPtr.pageKey,
      checksum: rootPtr.checksum,
      byteLength: rootPtr.byteLength,
      count: rootPtr.count,
      depth: 1,
    };
  }

  // 2. Build and publish ancestor index levels bottom-up
  let currentLevelPointers = leafPointers;
  let currentDepth = 1;

  while (currentLevelPointers.length > 1) {
    currentDepth += 1;
    if (currentDepth > COW_CONSTANTS.MAX_TREE_DEPTH) {
      throw new Error(
        `STORAGE_ERROR: Tree depth exceeded ceiling (${currentDepth} > ${COW_CONSTANTS.MAX_TREE_DEPTH}) for category '${category}'`
      );
    }

    const nextLevelPointers = [];
    const pendingIndexToWrite = [];

    for (let i = 0; i < currentLevelPointers.length; i += COW_CONSTANTS.NODE_FANOUT) {
      const childrenSlice = currentLevelPointers.slice(i, i + COW_CONSTANTS.NODE_FANOUT);
      const indexNode = {
        type: 'cow_index',
        category,
        depth: currentDepth,
        children: childrenSlice,
      };
      const packed = packNode(category, generation, indexNode, keyAllocator, null, storagePort);
      pendingIndexToWrite.push(packed);
      nextLevelPointers.push({
        keyRangeEnd: packed.keyRangeEnd,
        pageKey: packed.pageKey,
        checksum: packed.checksum,
        byteLength: packed.byteLength,
        count: packed.count,
      });

      if (pendingIndexToWrite.length >= batchSize) {
        for (const p of pendingIndexToWrite) {
          storagePort.saveShard(p.pageKey, p.raw);
          const rb = storagePort.loadShard(p.pageKey);
          if (rb !== p.raw) {
            throw new Error(`Readback mismatch on index page '${p.pageKey}' during chunked boot`);
          }
          if (COW_OPTIMIZATIONS.factorC) {
            cacheVerifiedPage(storagePort, p.pageKey, p.node, p.checksum);
          }
          nodesCreated++;
          bytesEncoded += p.byteLength;
        }
        pendingIndexToWrite.length = 0;
        progressFn({
          event: 'boot_index_step',
          category,
          depth: currentDepth,
          nodesCreated,
          bytesEncoded,
        });
        await sleepFn(1);
      }
    }

    if (pendingIndexToWrite.length > 0) {
      for (const p of pendingIndexToWrite) {
        storagePort.saveShard(p.pageKey, p.raw);
        const rb = storagePort.loadShard(p.pageKey);
        if (rb !== p.raw) {
          throw new Error(`Readback mismatch on index page '${p.pageKey}' during chunked boot`);
        }
        if (COW_OPTIMIZATIONS.factorC) {
          cacheVerifiedPage(storagePort, p.pageKey, p.node, p.checksum);
        }
        nodesCreated++;
        bytesEncoded += p.byteLength;
      }
      pendingIndexToWrite.length = 0;
      progressFn({
        event: 'boot_index_step',
        category,
        depth: currentDepth,
        nodesCreated,
        bytesEncoded,
      });
      await sleepFn(1);
    }

    currentLevelPointers = nextLevelPointers;
  }

  const rootPtr = currentLevelPointers[0];
  progressFn({
    event: 'boot_category_complete',
    category,
    rootKey: rootPtr.pageKey,
    depth: currentDepth,
    count: rootPtr.count,
    nodesCreated,
    bytesEncoded,
  });

  return {
    pageKey: rootPtr.pageKey,
    checksum: rootPtr.checksum,
    byteLength: rootPtr.byteLength,
    count: rootPtr.count,
    depth: currentDepth,
  };
}

/**
 * Searches for a record key in the COW tree.
 * @param {{ loadShard: (k: string) => string | null }} storagePort
 * @param {CategoryRootDesc} rootDesc
 * @param {string} recordKey
 * @returns {any | null} The record entry (or null if not found)
 */
export function lookupRecordInTree(storagePort, rootDesc, recordKey) {
  if (!rootDesc || !rootDesc.pageKey) return null;

  let pageKey = rootDesc.pageKey;
  let expectedChecksum = rootDesc.checksum;
  let expectedDepth = rootDesc.depth;

  while (true) {
    const node = loadVerifiedPage(storagePort, pageKey, expectedChecksum, expectedDepth);
    if (node.type === 'cow_leaf') {
      const found = node.entries.find((e) => e.key === recordKey);
      return found ? found : null;
    }

    if (node.type === 'cow_index') {
      const child = node.children.find((c) => recordKey <= c.keyRangeEnd);
      if (!child) {
        const lastChild = node.children[node.children.length - 1];
        if (!lastChild) return null;
        pageKey = lastChild.pageKey;
        expectedChecksum = lastChild.checksum;
        expectedDepth = node.depth - 1;
      } else {
        pageKey = child.pageKey;
        expectedChecksum = child.checksum;
        expectedDepth = node.depth - 1;
      }
    } else {
      throw new Error(`STORAGE_ERROR: Unknown tree node type '${node.type}'`);
    }
  }
}

/**
 * Scans all record entries in a category tree.
 * @param {{ loadShard: (k: string) => string | null }} storagePort
 * @param {CategoryRootDesc} rootDesc
 * @returns {Array<{ key: string, data: any, isSegmented?: boolean, segmentKeys?: string[], totalBytes?: number, checksum?: string }>}
 */
export function scanAllEntriesInTree(storagePort, rootDesc) {
  if (!rootDesc || !rootDesc.pageKey) return [];

  const results = [];
  function traverse(pageKey, checksum, depth) {
    const node = loadVerifiedPage(storagePort, pageKey, checksum, depth);
    if (node.type === 'cow_leaf') {
      for (const entry of node.entries) {
        results.push(entry);
      }
      return;
    }
    if (node.type === 'cow_index') {
      for (const child of node.children) {
        traverse(child.pageKey, child.checksum, depth - 1);
      }
      return;
    }
    throw new Error(`STORAGE_ERROR: Unknown node type '${node.type}'`);
  }

  traverse(rootDesc.pageKey, rootDesc.checksum, rootDesc.depth);
  return results;
}

/**
 * Applies a batch of dirty mutations (key -> entry or null for delete) to a category tree,
 * copying ONLY the changed leaf and ancestor index nodes (true Copy-On-Write).
 * Unchanged sibling leaves and subtrees are reused by pointer key without rewriting.
 * @param {string} category
 * @param {number} generation
 * @param {CategoryRootDesc} rootDesc
 * @param {Map<string, any | null>} dirtyMutations
 * @param {{ loadShard: (k: string) => string | null }} storagePort
 * @param {import('./keys.mjs').MonotonicKeyAllocator} keyAllocator
 * @param {Array<{ key: string, raw: string, byteLength: number, checksum: string }>} outPages
 * @returns {CategoryRootDesc} New category root descriptor
 */
export function applyTreeMutations(
  category,
  generation,
  rootDesc,
  dirtyMutations,
  storagePort,
  keyAllocator,
  outPages,
  options = {}
) {
  const timing = options?.timing || null;
  const now = (timing && timing.now) ? timing.now : (options?.now || getMonotonicNow);
  function safeNow() {
    try {
      const v = now();
      return typeof v === 'number' ? v : 0;
    } catch (_) {
      return 0;
    }
  }
  const tStart = timing ? safeNow() : 0;
  const sHashStart = timing ? (timing.serializeHashMs || 0) : 0;

  function recordTreeTiming() {
    if (!timing) return;
    const tTotal = Math.max(0, safeNow() - tStart);
    const localSHash = Math.max(0, (timing.serializeHashMs || 0) - sHashStart);
    const localPathcopy = Math.max(0, tTotal - localSHash);
    timing.pathcopyMs = (timing.pathcopyMs || 0) + localPathcopy;
    timing.treeMs = (timing.treeMs || 0) + tTotal;
  }

  if (!dirtyMutations || dirtyMutations.size === 0) {
    return rootDesc;
  }

  if (!rootDesc || !rootDesc.pageKey) {
    const entries = [];
    for (const [key, val] of dirtyMutations.entries()) {
      if (val !== null) {
        entries.push(val);
      }
    }
    const res = buildTreeFromEntries(category, generation, entries, keyAllocator, outPages, { timing, storagePort });
    recordTreeTiming();
    return res;
  }

  /**
   * Recursively updates a subtree, returning new ChildPointer(s).
   * Unchanged children are preserved by pointer reference without disk I/O.
   * @param {string} pageKey
   * @param {string} checksum
   * @param {number} depth
   * @param {Map<string, any | null>} mutMap
   * @returns {Array<{ keyRangeEnd: string, pageKey: string, checksum: string, byteLength: number, count: number }>}
   */
  function updateSubtree(pageKey, checksum, depth, mutMap) {
    const node = loadVerifiedPage(storagePort, pageKey, checksum, depth);

    if (node.type === 'cow_leaf') {
      const entryMap = new Map();
      if (Array.isArray(node.entries)) {
        for (const e of node.entries) {
          entryMap.set(e.key, e);
        }
      }

      for (const [k, v] of mutMap.entries()) {
        if (v === null) {
          entryMap.delete(k);
        } else {
          entryMap.set(k, v);
        }
      }

      const updatedEntries = Array.from(entryMap.values()).sort((a, b) =>
        a.key < b.key ? -1 : a.key > b.key ? 1 : 0
      );

      if (updatedEntries.length === 0) {
        return [];
      }

      return packEntriesIntoLeafPointers(category, generation, updatedEntries, keyAllocator, outPages, timing, storagePort);
    }

    if (node.type === 'cow_index') {
      const childMutationsMap = new Map();
      for (const [k, v] of mutMap.entries()) {
        let childIdx = node.children.findIndex((c) => k <= c.keyRangeEnd);
        if (childIdx === -1) {
          childIdx = node.children.length - 1;
        }
        if (!childMutationsMap.has(childIdx)) {
          childMutationsMap.set(childIdx, new Map());
        }
        childMutationsMap.get(childIdx).set(k, v);
      }

      const newChildren = [];
      for (let i = 0; i < node.children.length; i++) {
        const child = node.children[i];
        const childMuts = childMutationsMap.get(i);
        if (!childMuts || childMuts.size === 0) {
          // UNCHANGED SUBTREE: Reused directly by reference!
          newChildren.push(child);
        } else {
          // Changed child: recurse
          const updatedPointers = updateSubtree(child.pageKey, child.checksum, node.depth - 1, childMuts);
          for (const ptr of updatedPointers) {
            newChildren.push(ptr);
          }
        }
      }

      if (newChildren.length === 0) {
        return [];
      }

      if (newChildren.length <= COW_CONSTANTS.NODE_FANOUT) {
        const indexNode = {
          type: 'cow_index',
          category,
          depth: node.depth,
          children: newChildren,
        };
        const packed = packNode(category, generation, indexNode, keyAllocator, timing, storagePort);
        outPages.push({
          key: packed.pageKey,
          raw: packed.raw,
          byteLength: packed.byteLength,
          checksum: packed.checksum,
          node: packed.node,
        });
        return [
          {
            keyRangeEnd: packed.keyRangeEnd,
            pageKey: packed.pageKey,
            checksum: packed.checksum,
            byteLength: packed.byteLength,
            count: packed.count,
          },
        ];
      }

      // Fanout exceeded: split index node
      const resultIndexPointers = [];
      for (let i = 0; i < newChildren.length; i += COW_CONSTANTS.NODE_FANOUT) {
        const slice = newChildren.slice(i, i + COW_CONSTANTS.NODE_FANOUT);
        const indexNode = {
          type: 'cow_index',
          category,
          depth: node.depth,
          children: slice,
        };
        const packed = packNode(category, generation, indexNode, keyAllocator, timing, storagePort);
        outPages.push({
          key: packed.pageKey,
          raw: packed.raw,
          byteLength: packed.byteLength,
          checksum: packed.checksum,
          node: packed.node,
        });
        resultIndexPointers.push({
          keyRangeEnd: packed.keyRangeEnd,
          pageKey: packed.pageKey,
          checksum: packed.checksum,
          byteLength: packed.byteLength,
          count: packed.count,
        });
      }
      return resultIndexPointers;
    }

    throw new Error(`STORAGE_ERROR: Unknown tree node type '${node.type}'`);
  }

  const topPointers = updateSubtree(rootDesc.pageKey, rootDesc.checksum, rootDesc.depth, dirtyMutations);

  if (topPointers.length === 0) {
    const emptyLeaf = { type: 'cow_leaf', category, depth: 1, entries: [] };
    const packed = packNode(category, generation, emptyLeaf, keyAllocator, timing, storagePort);
    outPages.push({
      key: packed.pageKey,
      raw: packed.raw,
      byteLength: packed.byteLength,
      checksum: packed.checksum,
      node: packed.node,
    });
    recordTreeTiming();
    return {
      pageKey: packed.pageKey,
      checksum: packed.checksum,
      byteLength: packed.byteLength,
      count: 0,
      depth: 1,
    };
  }

  if (topPointers.length === 1) {
    const ptr = topPointers[0];
    recordTreeTiming();
    return {
      pageKey: ptr.pageKey,
      checksum: ptr.checksum,
      byteLength: ptr.byteLength,
      count: ptr.count,
      depth: rootDesc.depth,
    };
  }

  // Root split: create new parent index node(s)
  let curPointers = topPointers;
  let curDepth = rootDesc.depth;

  while (curPointers.length > 1) {
    curDepth += 1;
    if (curDepth > COW_CONSTANTS.MAX_TREE_DEPTH) {
      throw new Error(
        `STORAGE_ERROR: Tree depth exceeded ceiling (${curDepth} > ${COW_CONSTANTS.MAX_TREE_DEPTH}) for category '${category}'`
      );
    }
    const nextPointers = [];
    for (let i = 0; i < curPointers.length; i += COW_CONSTANTS.NODE_FANOUT) {
      const slice = curPointers.slice(i, i + COW_CONSTANTS.NODE_FANOUT);
      const indexNode = {
        type: 'cow_index',
        category,
        depth: curDepth,
        children: slice,
      };
      const packed = packNode(category, generation, indexNode, keyAllocator, timing, storagePort);
      outPages.push({
        key: packed.pageKey,
        raw: packed.raw,
        byteLength: packed.byteLength,
        checksum: packed.checksum,
        node: packed.node,
      });
      nextPointers.push({
        keyRangeEnd: packed.keyRangeEnd,
        pageKey: packed.pageKey,
        checksum: packed.checksum,
        byteLength: packed.byteLength,
        count: packed.count,
      });
    }
    curPointers = nextPointers;
  }

  const finalRoot = curPointers[0];
  recordTreeTiming();
  return {
    pageKey: finalRoot.pageKey,
    checksum: finalRoot.checksum,
    byteLength: finalRoot.byteLength,
    count: finalRoot.count,
    depth: curDepth,
  };
}
