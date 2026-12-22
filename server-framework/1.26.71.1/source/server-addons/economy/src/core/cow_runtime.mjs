// server-addons/economy/tools/qualification/cow/profiling.mjs
var active = null;
var FOCUSED_OPTIMIZATIONS = { enabled: globalThis.__COW_FOCUSED_OPT__ === true };
var now = () => typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
function measured(label, action) {
  if (!active) return action();
  const start = now();
  try {
    return action();
  } finally {
    const entry = active[label] || (active[label] = { calls: 0, ms: 0 });
    entry.calls++;
    entry.ms += Math.max(0, now() - start);
  }
}

// server-addons/economy/tools/qualification/persistence_envelope.mjs
var NON_ASCII = /[^\x00-\x7f]/;
var PERSISTENCE_CEILINGS = Object.freeze({
  MAX_SHARD_BYTES: 29999,
  METADATA_BYTE_CEILING: 29999,
  MAX_ACCOUNTS: 256,
  MAX_RECEIPTS_PER_ACCOUNT: 20,
  MAX_RECEIPT_BYTES: 1024,
  MAX_UNRESOLVED_LIFECYCLES: 1e3,
  MAX_OPERATIONS: 1e3,
  MAX_RECOVERIES: 1e3,
  MAX_STALLS: 20,
  BUFFER_SLOTS_PER_STALL: 162,
  MAX_JOB_SLOTS_PER_STALL: 54,
  TOTAL_BUFFER_SLOTS_CEILING: 3240,
  TOTAL_JOB_SLOTS_CEILING: 1080,
  LOTTERY_TICKETS_PER_ROUND: 1280,
  LOTTERY_MAX_TICKETS_PER_ACCOUNT: 5,
  LOTTERY_PROTECTED_CLAIMS_CEILING: 128,
  LOTTERY_HISTORY_CEILING: 50,
  PER_ACCOUNT_BYTES_LIMIT: 29999
});
function computeChecksum(str) {
  const len = str.length;
  const imul = Math.imul;
  let h1 = 2166136261;
  let h2 = 2654435769;
  let i = 0;
  const unrolled = len & ~7;
  for (; i < unrolled; i += 8) {
    let c = str.charCodeAt(i);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    c = str.charCodeAt(i + 1);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    c = str.charCodeAt(i + 2);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    c = str.charCodeAt(i + 3);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    c = str.charCodeAt(i + 4);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    c = str.charCodeAt(i + 5);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    c = str.charCodeAt(i + 6);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    c = str.charCodeAt(i + 7);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
  }
  for (; i < len; i++) {
    const c = str.charCodeAt(i);
    h1 = imul(h1 ^ c & 255, 16777619);
    h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}
function utf8ByteLength(str) {
  if (FOCUSED_OPTIMIZATIONS.enabled && !NON_ASCII.test(str)) return str.length;
  const len = str.length;
  let s = 0;
  for (let i = 0; i < len; i++) {
    const code = str.charCodeAt(i);
    if (code <= 127) {
      s += 1;
    } else if (code <= 2047) {
      s += 2;
    } else if (code >= 55296 && code <= 56319) {
      if (i + 1 < len) {
        const next = str.charCodeAt(i + 1);
        if (next >= 56320 && next <= 57343) {
          s += 4;
          i++;
          continue;
        }
      }
      s += 3;
    } else {
      s += 3;
    }
  }
  return s;
}
var CATEGORY_DEFINITIONS = Object.freeze([
  { prefix: "econ_acc", field: "accounts", countField: "accountShardCount" },
  { prefix: "econ_stl", field: "stalls", countField: "stallShardCount" },
  { prefix: "econ_lot", field: "lots", countField: "lotShardCount" },
  { prefix: "econ_rec", field: "recoveries", countField: "recoveryShardCount" },
  { prefix: "econ_op", field: "operations", countField: "opShardCount" },
  { prefix: "econ_job", field: "jobs", countField: "jobShardCount" },
  { prefix: "econ_tpl", field: "templates", countField: "restockTemplateShardCount" },
  { prefix: "econ_sale", field: "sales", countField: "saleShardCount" },
  { prefix: "econ_ret", field: "returns", countField: "returnManifestShardCount" },
  { prefix: "econ_lottery", field: "lottery", countField: "lotteryShardCount" }
]);

// server-addons/economy/tools/qualification/cow/constants.mjs
function computeChecksum2(text) {
  return measured("checksum", () => computeChecksum(text));
}
function getMonotonicNow() {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}
var COW_CONSTANTS = Object.freeze({
  SCHEMA_VERSION: 3,
  LAYOUT_DISCRIMINATOR: "cow_v1",
  TARGET_PAGE_BYTES: 4096,
  MAX_PAGE_CEILING_BYTES: 16384,
  STRICT_PROPERTY_LIMIT_BYTES: 29999,
  MAX_SEGMENT_BYTES: 4096,
  NODE_FANOUT: 16,
  MAX_TREE_DEPTH: 4,
  MAX_RECEIPTS_RING: 20,
  TARGET_TX_P50_MS: 15,
  TARGET_TX_P95_MS: 25,
  TARGET_TX_MAX_MS: 50,
  TARGET_NOTIFICATION_P95_MS: 10
});
var PUBLICATION_OUTCOMES = Object.freeze({
  COMMITTED: "COMMITTED",
  PROVEN_NOT_PUBLISHED: "PROVEN_NOT_PUBLISHED",
  AMBIGUOUS: "AMBIGUOUS"
});
var TRANSACTION_PHASES = Object.freeze({
  INTENT: "INTENT",
  FINAL: "FINAL"
});
var CATEGORY_PREFIXES = Object.freeze([
  "econ_acc",
  "econ_stl",
  "econ_lot",
  "econ_rec",
  "econ_op",
  "econ_job",
  "econ_tpl",
  "econ_sale",
  "econ_ret",
  "econ_lottery",
  "econ_cfg",
  "econ_hold",
  "econ_auction"
]);
var COW_OPTIMIZATIONS = {
  factorA: false,
  // Segment memoization (segmentation.mjs)
  factorB: false,
  // Share gateway-owned immutable subtrees (gateway.mjs)
  factorC: false,
  // Verified boot page cache promotion (tree.mjs)
  factorD: false,
  // Canonical encoded node/entry reuse (tree.mjs)
  factorE: false
  // Revision-bound verified financial aggregates (gateway.mjs)
};
function setOptimizationMask(mask) {
  let num = 0;
  if (typeof mask === "string") {
    if (mask.length === 5) {
      num = parseInt(mask, 2);
    } else {
      num = parseInt(mask, 10);
    }
  } else if (typeof mask === "number") {
    num = mask;
  }
  COW_OPTIMIZATIONS.factorA = Boolean(num >> 4 & 1);
  COW_OPTIMIZATIONS.factorB = Boolean(num >> 3 & 1);
  COW_OPTIMIZATIONS.factorC = Boolean(num >> 2 & 1);
  COW_OPTIMIZATIONS.factorD = Boolean(num >> 1 & 1);
  COW_OPTIMIZATIONS.factorE = Boolean(num & 1);
}
var initialMask = typeof process !== "undefined" && process.env && process.env.COW_FACTOR_MASK || typeof globalThis !== "undefined" && globalThis.__COW_FACTOR_MASK__ || "00000";
setOptimizationMask(initialMask);

// server-addons/economy/tools/qualification/cow/keys.mjs
var MonotonicKeyAllocator = class {
  /**
   * @param {number} [initialSeqHWM=0]
   */
  constructor(initialSeqHWM = 0) {
    if (!Number.isSafeInteger(initialSeqHWM) || initialSeqHWM < 0) {
      throw new TypeError(`initialSeqHWM must be a non-negative safe integer; got ${initialSeqHWM}`);
    }
    this._seqHWM = initialSeqHWM;
  }
  getSeqHWM() {
    return this._seqHWM;
  }
  advanceSeqHWM(seq) {
    if (Number.isSafeInteger(seq) && seq > this._seqHWM) {
      this._seqHWM = seq;
    }
  }
  /**
   * Allocates next unique monotonic sequence number.
   * @returns {number}
   */
  nextSequence() {
    this._seqHWM += 1;
    return this._seqHWM;
  }
  /**
   * Allocates an immutable page key: econ_p_<generation>_<seq>_<hash8>
   * @param {number} generation
   * @param {string} payloadRaw
   * @param {string} [prefix='econ_p']
   * @param {string} [precomputedChecksum=null]
   * @returns {string}
   */
  allocatePageKey(generation, payloadRaw, prefix = "econ_p", precomputedChecksum = null) {
    if (!Number.isSafeInteger(generation) || generation < 0) {
      throw new TypeError(`generation must be non-negative integer; got ${generation}`);
    }
    const seq = this.nextSequence();
    const hash8 = (precomputedChecksum || computeChecksum2(payloadRaw)).slice(0, 8);
    return `${prefix}_${generation}_${seq}_${hash8}`;
  }
  /**
   * Allocates an immutable master root key: econ_root_<generation>_<seq>_<hash8>
   * @param {number} generation
   * @param {string} payloadRaw
   * @param {string} [precomputedChecksum=null]
   * @returns {string}
   */
  allocateRootKey(generation, payloadRaw, precomputedChecksum = null) {
    return this.allocatePageKey(generation, payloadRaw, "econ_root", precomputedChecksum);
  }
  /**
   * Allocates an immutable segment key: econ_seg_<generation>_<seq>_<hash8>
   * @param {number} generation
   * @param {string} payloadRaw
   * @param {string} [precomputedChecksum=null]
   * @returns {string}
   */
  allocateSegmentKey(generation, payloadRaw, precomputedChecksum = null) {
    return this.allocatePageKey(generation, payloadRaw, "econ_seg", precomputedChecksum);
  }
};
function parseKey(key) {
  if (typeof key !== "string") return null;
  const match = /^(econ_[a-z0-9]+)_(\d+)_(\d+)_([0-9a-f]{8})$/.exec(key);
  if (!match) return null;
  return {
    prefix: match[1],
    generation: parseInt(match[2], 10),
    sequence: parseInt(match[3], 10),
    hash8: match[4]
  };
}

// server-addons/economy/tools/qualification/cow/gc.mjs
function verifySegmentIntegrity(storagePort, segKey, expectedRecordKey = null) {
  const segRaw = storagePort.loadShard(segKey);
  if (segRaw === null) {
    throw new Error(`STORAGE_ERROR: Missing segment page '${segKey}'`);
  }
  const segBytes = utf8ByteLength(segRaw);
  if (segBytes > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES) {
    throw new Error(`STORAGE_ERROR: Segment page '${segKey}' exceeds 16KiB ceiling: ${segBytes}`);
  }
  if (segBytes > COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES) {
    throw new Error(`STORAGE_ERROR: Segment page '${segKey}' exceeds property limit: ${segBytes}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(segRaw);
  } catch (e) {
    throw new Error(`STORAGE_ERROR: Corrupted JSON in segment page '${segKey}': ${e.message}`);
  }
  if (!parsed || parsed.type !== "segment") {
    throw new Error(`STORAGE_ERROR: Invalid segment header type in '${segKey}'`);
  }
  if (expectedRecordKey && parsed.recordKey !== expectedRecordKey) {
    throw new Error(`STORAGE_ERROR: Segment '${segKey}' recordKey mismatch: expected ${expectedRecordKey}, got ${parsed.recordKey}`);
  }
  const parsedKey = parseKey(segKey);
  if (parsedKey && parsedKey.hash8) {
    const calcHash8 = computeChecksum2(segRaw).slice(0, 8);
    if (calcHash8 !== parsedKey.hash8) {
      throw new Error(`STORAGE_ERROR: Segment '${segKey}' hash8 mismatch: declared ${parsedKey.hash8}, calculated ${calcHash8}`);
    }
  }
  return parsed;
}
var storeSubtreeCaches = /* @__PURE__ */ new WeakMap();
var fallbackSubtreeCache = /* @__PURE__ */ new Map();
var MAX_SUBTREE_CACHE_SIZE = 500;
function getStoreCache(storagePort) {
  if (!storagePort) return null;
  if (typeof storagePort === "object" || typeof storagePort === "function") {
    let cache = storeSubtreeCaches.get(storagePort);
    if (!cache) {
      cache = /* @__PURE__ */ new Map();
      storeSubtreeCaches.set(storagePort, cache);
    }
    return cache;
  }
  return fallbackSubtreeCache;
}
function clearReachablePageCache(storagePort = null) {
  if (storagePort) {
    const cache = getStoreCache(storagePort);
    if (cache) cache.clear();
  } else {
    fallbackSubtreeCache.clear();
  }
}
function getCachedSubtree(storagePort, pageKey, checksum, depth) {
  const cache = getStoreCache(storagePort);
  if (!cache) return null;
  const cacheKey = `${pageKey}:${checksum || ""}:${depth ?? ""}`;
  return cache.get(cacheKey) || null;
}
function setCachedSubtree(storagePort, pageKey, checksum, depth, keys) {
  const cache = getStoreCache(storagePort);
  if (!cache) return;
  if (cache.size >= MAX_SUBTREE_CACHE_SIZE) {
    const firstKey = cache.keys().next().value;
    cache.delete(firstKey);
  }
  const cacheKey = `${pageKey}:${checksum || ""}:${depth ?? ""}`;
  cache.set(cacheKey, new Set(keys));
}
var GCSession = class _GCSession {
  /**
   * @param {{
   *   loadShard: (k: string) => string | null,
   *   deleteShard: (k: string) => void,
   *   listShardKeys?: (prefix: string) => string[]
   * }} storagePort
   * @param {object} [options]
   */
  constructor(storagePort, options = {}) {
    this.storagePort = storagePort;
    this.phase = "IDLE";
    this.markQueue = [];
    this.pinnedKeys = /* @__PURE__ */ new Set();
    this.pinnedKeys.add("econ_meta");
    this.scannedCandidateKeys = null;
    this.sweepCursor = 0;
    this.sweptKeys = [];
    this.currentRootKey = null;
    this.previousRootKey = null;
    this.auditRootKeys = /* @__PURE__ */ new Set();
    this.generationBarrier = null;
    this.aborted = false;
    this.abortReason = "";
    this.markSteps = 0;
    this.sweepSteps = 0;
    this.pendingCachedKeys = null;
    this.pendingSegmentVerifications = null;
    this.listShardKeysCostMs = 0;
  }
  /**
   * Starts a fresh GC cycle.
   */
  startCycle(currentMasterRoot, previousMasterRoot, options = {}) {
    this.phase = "MARK";
    this.aborted = false;
    this.abortReason = "";
    this.markQueue = [];
    this.pinnedKeys = /* @__PURE__ */ new Set();
    this.pinnedKeys.add("econ_meta");
    this.scannedCandidateKeys = null;
    this.sweepCursor = 0;
    this.sweptKeys = [];
    this.currentRootKey = null;
    this.previousRootKey = null;
    this.auditRootKeys.clear();
    this.generationBarrier = options.generationBarrier ?? null;
    this.markSteps = 0;
    this.sweepSteps = 0;
    this.pendingCachedKeys = null;
    this.pendingSegmentVerifications = null;
    this.listShardKeysCostMs = 0;
    this.registerRoots(currentMasterRoot, previousMasterRoot, options);
  }
  /**
   * Registers or updates roots, detecting interleaved root commits.
   * If a new root was published, pins it immediately and queues its category roots
   * so newly published refs are NEVER swept!
   */
  registerRoots(currentMasterRoot, previousMasterRoot, options = {}) {
    const inFlightKeys = options.inFlightKeys || [];
    const pinnedKeysExtra = options.pinnedKeys || [];
    const auditRoots = options.auditRoots || [];
    if (options.generationBarrier !== void 0 && options.generationBarrier !== null) {
      this.generationBarrier = options.generationBarrier;
    }
    for (const k of inFlightKeys) this.pinnedKeys.add(k);
    for (const k of pinnedKeysExtra) this.pinnedKeys.add(k);
    let newRootsEnqueued = false;
    if (currentMasterRoot) {
      const curKey = currentMasterRoot.pageKey || currentMasterRoot.currentRootKey;
      if (curKey && curKey !== this.currentRootKey) {
        this.currentRootKey = curKey;
        this.pinnedKeys.add(curKey);
        this._enqueueRoot(currentMasterRoot);
        newRootsEnqueued = true;
      } else if (!this.currentRootKey && curKey) {
        this.currentRootKey = curKey;
        this.pinnedKeys.add(curKey);
        this._enqueueRoot(currentMasterRoot);
        newRootsEnqueued = true;
      }
    }
    if (previousMasterRoot) {
      const prevKey = previousMasterRoot.pageKey || previousMasterRoot.currentRootKey;
      if (prevKey && prevKey !== this.previousRootKey) {
        this.previousRootKey = prevKey;
        this.pinnedKeys.add(prevKey);
        this._enqueueRoot(previousMasterRoot);
        newRootsEnqueued = true;
      } else if (!this.previousRootKey && prevKey) {
        this.previousRootKey = prevKey;
        this.pinnedKeys.add(prevKey);
        this._enqueueRoot(previousMasterRoot);
        newRootsEnqueued = true;
      }
    }
    for (const auditRoot of auditRoots) {
      const aKey = auditRoot.pageKey || auditRoot.currentRootKey;
      if (aKey && !this.auditRootKeys.has(aKey)) {
        this.auditRootKeys.add(aKey);
        this.pinnedKeys.add(aKey);
        this._enqueueRoot(auditRoot);
        newRootsEnqueued = true;
      }
    }
    if (newRootsEnqueued || this.markQueue.length > 0 || this.pendingCachedKeys && this.pendingCachedKeys.length > 0 || this.pendingSegmentVerifications) {
      if (this.phase === "SWEEP") {
        this.phase = "MARK";
      }
    }
  }
  _enqueueRoot(root) {
    if (!root || typeof root !== "object") return;
    if (root.pageKey) this.pinnedKeys.add(root.pageKey);
    if (root.currentRootKey) this.pinnedKeys.add(root.currentRootKey);
    const categoryRoots = root.categoryRoots || {};
    for (const catKey of Object.keys(categoryRoots)) {
      const catDesc = categoryRoots[catKey];
      if (catDesc && catDesc.pageKey) {
        this.pinnedKeys.add(catDesc.pageKey);
        this.markQueue.push({
          pageKey: catDesc.pageKey,
          checksum: catDesc.checksum,
          depth: catDesc.depth,
          byteLength: catDesc.byteLength
        });
      }
    }
  }
  /**
   * Executes a bounded slice of mark work.
   * @param {number} budget Max nodes to process
   * @returns {{ stepsDone: number, done: boolean, error?: Error }}
   */
  stepMark(budget = 50) {
    if (this.phase !== "MARK") {
      return { stepsDone: 0, done: this.phase !== "MARK" };
    }
    let steps = 0;
    try {
      if (this.pendingCachedKeys && this.pendingCachedKeys.length > 0) {
        while (this.pendingCachedKeys.length > 0 && steps < budget) {
          const k = this.pendingCachedKeys.shift();
          this.pinnedKeys.add(k);
          steps++;
          this.markSteps++;
        }
        if (this.pendingCachedKeys.length > 0) {
          return { stepsDone: steps, done: false };
        }
        this.pendingCachedKeys = null;
      }
      if (this.pendingSegmentVerifications) {
        const p = this.pendingSegmentVerifications;
        while (p.segIndex < p.segments.length && steps < budget) {
          const { segKey, recordKey } = p.segments[p.segIndex];
          this.pinnedKeys.add(segKey);
          p.leafKeys.push(segKey);
          verifySegmentIntegrity(this.storagePort, segKey, recordKey);
          p.segIndex++;
          steps++;
          this.markSteps++;
        }
        if (p.segIndex < p.segments.length) {
          return { stepsDone: steps, done: false };
        }
        setCachedSubtree(this.storagePort, p.leafKey, p.checksum, p.depth, p.leafKeys);
        this.pendingSegmentVerifications = null;
      }
      while (this.markQueue.length > 0 && steps < budget) {
        const item = this.markQueue.shift();
        if (!item || !item.pageKey) continue;
        const cached = getCachedSubtree(this.storagePort, item.pageKey, item.checksum, item.depth);
        if (cached) {
          const keys = Array.from(cached);
          const take = Math.min(keys.length, budget - steps);
          for (let i = 0; i < take; i++) {
            this.pinnedKeys.add(keys[i]);
            steps++;
            this.markSteps++;
          }
          if (take < keys.length) {
            this.pendingCachedKeys = keys.slice(take);
            return { stepsDone: steps, done: false };
          }
          continue;
        }
        this.pinnedKeys.add(item.pageKey);
        steps++;
        this.markSteps++;
        const node = loadVerifiedPage(this.storagePort, item.pageKey, item.checksum, item.depth);
        if (node.type === "cow_index") {
          if (!Array.isArray(node.children)) {
            throw new Error(`STORAGE_ERROR: Index page '${item.pageKey}' missing children array`);
          }
          for (const child of node.children) {
            if (!child || !child.pageKey) {
              throw new Error(`STORAGE_ERROR: Corrupted child pointer in index page '${item.pageKey}'`);
            }
            if (child.byteLength > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES) {
              throw new Error(`STORAGE_ERROR: Child page '${child.pageKey}' exceeds 16KiB ceiling: ${child.byteLength}`);
            }
            this.pinnedKeys.add(child.pageKey);
            this.markQueue.push({
              pageKey: child.pageKey,
              checksum: child.checksum,
              depth: node.depth - 1,
              byteLength: child.byteLength
            });
          }
        } else if (node.type === "cow_leaf") {
          if (!Array.isArray(node.entries)) {
            throw new Error(`STORAGE_ERROR: Leaf page '${item.pageKey}' missing entries array`);
          }
          const leafKeys = [item.pageKey];
          const segmentsToVerify = [];
          for (const entry of node.entries) {
            if (entry && entry.isSegmented && Array.isArray(entry.segmentKeys)) {
              for (const segKey of entry.segmentKeys) {
                segmentsToVerify.push({ segKey, recordKey: entry.key });
              }
            }
          }
          if (segmentsToVerify.length === 0) {
            setCachedSubtree(this.storagePort, item.pageKey, item.checksum, item.depth, leafKeys);
          } else {
            let segIdx = 0;
            while (segIdx < segmentsToVerify.length && steps < budget) {
              const { segKey, recordKey } = segmentsToVerify[segIdx];
              this.pinnedKeys.add(segKey);
              leafKeys.push(segKey);
              verifySegmentIntegrity(this.storagePort, segKey, recordKey);
              segIdx++;
              steps++;
              this.markSteps++;
            }
            if (segIdx < segmentsToVerify.length) {
              this.pendingSegmentVerifications = {
                leafKey: item.pageKey,
                checksum: item.checksum,
                depth: item.depth,
                segments: segmentsToVerify,
                segIndex: segIdx,
                leafKeys
              };
              return { stepsDone: steps, done: false };
            }
            setCachedSubtree(this.storagePort, item.pageKey, item.checksum, item.depth, leafKeys);
          }
        } else {
          throw new Error(`STORAGE_ERROR: Unknown node type '${node.type}' in page '${item.pageKey}'`);
        }
      }
      if (this.markQueue.length === 0 && !this.pendingCachedKeys && !this.pendingSegmentVerifications) {
        this.phase = "SWEEP";
        return { stepsDone: steps, done: true };
      }
      return { stepsDone: steps, done: false };
    } catch (err) {
      this.aborted = true;
      this.abortReason = `Mark traversal verification failed: ${err.message}`;
      this.phase = "ABORTED";
      this.markQueue = [];
      this.pendingCachedKeys = null;
      this.pendingSegmentVerifications = null;
      clearReachablePageCache(this.storagePort);
      return { stepsDone: steps, done: true, error: err };
    }
  }
  /**
   * Executes a bounded slice of sweep work.
   * @param {number} maxDeletions Max keys to delete in this slice
   * @param {number} batchSize Max keys to inspect in this slice
   * @param {string[]} [keysToScan]
   * @returns {{ sweptKeys: string[], done: boolean, unpinnedRemaining: number, listKeysCostMs?: number }}
   */
  stepSweep(maxDeletions = 50, batchSize = 100, keysToScan = null) {
    if (this.phase !== "SWEEP") {
      return { sweptKeys: [], done: this.phase === "IDLE" || this.aborted, unpinnedRemaining: 0 };
    }
    if (this.markQueue.length > 0 || this.pendingCachedKeys && this.pendingCachedKeys.length > 0 || this.pendingSegmentVerifications) {
      this.phase = "MARK";
      return { sweptKeys: [], done: false, unpinnedRemaining: 0 };
    }
    if (this.scannedCandidateKeys === null) {
      const tListStart = getMonotonicNow();
      if (keysToScan) {
        this.scannedCandidateKeys = keysToScan;
      } else if (typeof this.storagePort.listShardKeys === "function") {
        this.scannedCandidateKeys = this.storagePort.listShardKeys("econ_") || [];
      } else {
        this.phase = "IDLE";
        return { sweptKeys: [], done: true, unpinnedRemaining: 0 };
      }
      this.listShardKeysCostMs = Math.max(0, getMonotonicNow() - tListStart);
      this.sweepCursor = 0;
    }
    const allKeys = this.scannedCandidateKeys;
    let inspected = 0;
    const sliceSwept = [];
    while (this.sweepCursor < allKeys.length && inspected < batchSize && sliceSwept.length < maxDeletions) {
      const key = allKeys[this.sweepCursor];
      this.sweepCursor++;
      inspected++;
      if (key.startsWith("econ_p_") || key.startsWith("econ_seg_") || key.startsWith("econ_root_")) {
        if (!this.pinnedKeys.has(key)) {
          if (this.generationBarrier !== null && this.generationBarrier !== void 0) {
            const parsed = parseKey(key);
            if (parsed && parsed.generation >= this.generationBarrier) {
              continue;
            }
          }
          this.storagePort.deleteShard(key);
          sliceSwept.push(key);
          this.sweptKeys.push(key);
        }
      }
    }
    this.sweepSteps += sliceSwept.length;
    const done = this.sweepCursor >= allKeys.length;
    if (done) {
      this.phase = "IDLE";
    }
    return {
      sweptKeys: sliceSwept,
      done,
      unpinnedRemaining: Math.max(0, allKeys.length - this.sweepCursor),
      listKeysCostMs: this.listShardKeysCostMs || 0
    };
  }
  /**
   * Serializes session state to plain JSON-serializable object for optional persistence.
   */
  serialize() {
    return {
      phase: this.phase,
      markQueue: this.markQueue,
      pinnedKeys: Array.from(this.pinnedKeys),
      currentRootKey: this.currentRootKey,
      previousRootKey: this.previousRootKey,
      auditRootKeys: Array.from(this.auditRootKeys),
      generationBarrier: this.generationBarrier,
      sweepCursor: this.sweepCursor,
      sweptKeys: this.sweptKeys,
      aborted: this.aborted,
      abortReason: this.abortReason,
      markSteps: this.markSteps,
      sweepSteps: this.sweepSteps,
      pendingCachedKeys: this.pendingCachedKeys ? [...this.pendingCachedKeys] : null,
      pendingSegmentVerifications: this.pendingSegmentVerifications ? JSON.parse(JSON.stringify(this.pendingSegmentVerifications)) : null,
      listShardKeysCostMs: this.listShardKeysCostMs || 0
    };
  }
  /**
   * Restores session state from serialized object.
   */
  static deserialize(data, storagePort) {
    const session = new _GCSession(storagePort);
    if (!data || typeof data !== "object") return session;
    session.phase = data.phase || "IDLE";
    session.markQueue = Array.isArray(data.markQueue) ? [...data.markQueue] : [];
    session.pinnedKeys = new Set(data.pinnedKeys || ["econ_meta"]);
    session.currentRootKey = data.currentRootKey || null;
    session.previousRootKey = data.previousRootKey || null;
    session.auditRootKeys = new Set(data.auditRootKeys || []);
    session.generationBarrier = data.generationBarrier ?? null;
    session.sweepCursor = data.sweepCursor || 0;
    session.sweptKeys = Array.isArray(data.sweptKeys) ? [...data.sweptKeys] : [];
    session.aborted = !!data.aborted;
    session.abortReason = data.abortReason || "";
    session.markSteps = data.markSteps || 0;
    session.sweepSteps = data.sweepSteps || 0;
    session.pendingCachedKeys = Array.isArray(data.pendingCachedKeys) ? [...data.pendingCachedKeys] : null;
    session.pendingSegmentVerifications = data.pendingSegmentVerifications ? JSON.parse(JSON.stringify(data.pendingSegmentVerifications)) : null;
    session.listShardKeysCostMs = data.listShardKeysCostMs || 0;
    return session;
  }
};
var activeSessions = /* @__PURE__ */ new WeakMap();
var fallbackSessionMap = /* @__PURE__ */ new Map();
function getOrCreateGCSession(storagePort, options = {}) {
  let session = null;
  if (storagePort && (typeof storagePort === "object" || typeof storagePort === "function")) {
    session = activeSessions.get(storagePort);
    if (!session) {
      session = new GCSession(storagePort, options);
      activeSessions.set(storagePort, session);
    }
  } else {
    session = fallbackSessionMap.get("default");
    if (!session) {
      session = new GCSession(storagePort, options);
      fallbackSessionMap.set("default", session);
    }
  }
  return session;
}
function runDualRootMarkSweepGC(storagePort, currentMasterRoot, previousMasterRoot, options = {}) {
  const session = options.session || getOrCreateGCSession(storagePort, options);
  if (session.phase === "IDLE" || options.freshCycle) {
    session.startCycle(currentMasterRoot, previousMasterRoot, options);
  } else {
    session.registerRoots(currentMasterRoot, previousMasterRoot, options);
  }
  if (session.aborted) {
    return {
      phase: session.phase,
      pinnedCount: session.pinnedKeys.size,
      sweptKeys: [],
      unpinnedRemaining: 0,
      nextCursor: 0,
      hasMore: false,
      aborted: true,
      reason: session.abortReason,
      session
    };
  }
  const markBudget = options.markBudget ?? (options.incremental ? options.batchSize ?? 50 : 500);
  const maxDeletions = options.maxDeletions ?? 500;
  const batchSize = options.batchSize ?? 100;
  let markFinishedThisSlice = false;
  if (session.phase === "MARK") {
    session.stepMark(markBudget);
    if (session.phase === "SWEEP") {
      markFinishedThisSlice = true;
    }
  }
  if (session.aborted) {
    return {
      phase: session.phase,
      pinnedCount: session.pinnedKeys.size,
      sweptKeys: [],
      unpinnedRemaining: 0,
      nextCursor: 0,
      hasMore: false,
      aborted: true,
      reason: session.abortReason,
      session
    };
  }
  let sweepRes = { sweptKeys: [], done: false, unpinnedRemaining: 0 };
  if (session.phase === "SWEEP" && (!options.incremental || !markFinishedThisSlice)) {
    sweepRes = session.stepSweep(maxDeletions, batchSize, options.keysToScan);
  }
  const hasMore = (session.phase === "MARK" || session.phase === "SWEEP") && !session.aborted;
  return {
    phase: session.phase,
    pinnedCount: session.pinnedKeys.size,
    sweptKeys: sweepRes.sweptKeys,
    unpinnedRemaining: sweepRes.unpinnedRemaining,
    nextCursor: session.sweepCursor,
    hasMore,
    aborted: false,
    session
  };
}

// server-addons/economy/tools/qualification/cow/tree.mjs
function deepFreeze(obj) {
  if (obj === null || typeof obj !== "object" || Object.isFrozen(obj)) {
    return obj;
  }
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    deepFreeze(obj[key]);
  }
  return obj;
}
var storePageCaches = /* @__PURE__ */ new WeakMap();
var activeCaches = /* @__PURE__ */ new Set();
var fallbackPageCache = /* @__PURE__ */ new Map();
var MAX_PAGE_CACHE_SIZE = 500;
var COW_COUNTERS = {
  encodeCount: 0,
  hashCount: 0,
  pageWriteCount: 0
};
function getStorePageCache(storagePort) {
  if (!storagePort) return fallbackPageCache;
  if (typeof storagePort === "object" || typeof storagePort === "function") {
    let cache = storePageCaches.get(storagePort);
    if (!cache) {
      cache = /* @__PURE__ */ new Map();
      storePageCaches.set(storagePort, cache);
      activeCaches.add(new WeakRef(cache));
    }
    return cache;
  }
  return fallbackPageCache;
}
function clearVerifiedPageCache(storagePort = null, pageKey = null) {
  if (typeof storagePort === "string") {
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
function cacheVerifiedPage(storagePortOrKey, pageKeyOrNode, nodeOrChecksum, checksum = null) {
  let storagePort = null;
  let pageKey, node, chk;
  if (typeof storagePortOrKey === "string") {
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
function loadVerifiedPage(storagePort, pageKey, expectedChecksum, expectedDepth) {
  const storeCache = getStorePageCache(storagePort);
  if (storeCache.has(pageKey)) {
    const cached = storeCache.get(pageKey);
    if (expectedChecksum && cached.checksum && cached.checksum !== expectedChecksum) {
      throw new Error(`STORAGE_ERROR: Checksum mismatch on cached page '${pageKey}' (expected ${expectedChecksum}, got ${cached.checksum})`);
    }
    if (expectedDepth !== void 0 && cached.node && cached.node.depth !== expectedDepth) {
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
  const actualChecksum = computeChecksum2(raw);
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
  if (expectedDepth !== void 0 && parsed.depth !== expectedDepth) {
    throw new Error(`STORAGE_ERROR: Depth mismatch on page '${pageKey}' (expected ${expectedDepth}, got ${parsed.depth})`);
  }
  if (parsed && parsed.type === "cow_leaf" && Array.isArray(parsed.entries)) {
    for (const ent of parsed.entries) {
      if (ent && typeof ent._bytes !== "number" && Object.isExtensible(ent)) {
        COW_COUNTERS.encodeCount++;
        Object.defineProperty(ent, "_bytes", {
          value: utf8ByteLength(JSON.stringify(ent)),
          writable: false,
          enumerable: false,
          configurable: true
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
function packNode(category, generation, node, keyAllocator, timing = null, storagePort = null) {
  const now2 = timing && timing.now ? timing.now : getMonotonicNow;
  function safeNow() {
    try {
      const v = now2();
      return typeof v === "number" ? v : 0;
    } catch (_) {
      return 0;
    }
  }
  const tStart = timing ? safeNow() : 0;
  let raw;
  let byteLength;
  if (COW_OPTIMIZATIONS.factorD && node.type === "cow_leaf" && Array.isArray(node.entries)) {
    const entryRaws = new Array(node.entries.length);
    for (let ei = 0; ei < node.entries.length; ei++) {
      const ent = node.entries[ei];
      if (ent._raw && typeof ent._raw === "string") {
        entryRaws[ei] = ent._raw;
      } else {
        COW_COUNTERS.encodeCount++;
        const s = JSON.stringify(ent);
        try {
          Object.defineProperty(ent, "_raw", { value: s, enumerable: false, writable: false, configurable: true });
        } catch (_) {
        }
        entryRaws[ei] = s;
      }
    }
    raw = '{"type":"cow_leaf","category":' + JSON.stringify(category) + ',"depth":1,"entries":[' + entryRaws.join(",") + "]}";
    byteLength = utf8ByteLength(raw);
  } else if (COW_OPTIMIZATIONS.factorD && node.type === "cow_index" && Array.isArray(node.children)) {
    const childRaws = new Array(node.children.length);
    for (let ci = 0; ci < node.children.length; ci++) {
      const ch = node.children[ci];
      if (ch._raw && typeof ch._raw === "string") {
        childRaws[ci] = ch._raw;
      } else {
        COW_COUNTERS.encodeCount++;
        const s = JSON.stringify(ch);
        try {
          Object.defineProperty(ch, "_raw", { value: s, enumerable: false, writable: false, configurable: true });
        } catch (_) {
        }
        childRaws[ci] = s;
      }
    }
    raw = '{"type":"cow_index","category":' + JSON.stringify(category) + ',"depth":' + node.depth + ',"children":[' + childRaws.join(",") + "]}";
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
  const checksum = computeChecksum2(raw);
  const pageKey = keyAllocator.allocatePageKey(generation, raw, "econ_p", checksum);
  let keyRangeEnd = "";
  let count = 0;
  if (node.type === "cow_leaf") {
    count = node.entries.length;
    keyRangeEnd = count > 0 ? node.entries[count - 1].key : "";
  } else {
    count = node.children.reduce((acc, c) => acc + c.count, 0);
    keyRangeEnd = node.children.length > 0 ? node.children[node.children.length - 1].keyRangeEnd : "";
  }
  if (timing) {
    timing.serializeHashMs = (timing.serializeHashMs || 0) + Math.max(0, safeNow() - tStart);
  }
  deepFreeze(node);
  return { pageKey, raw, byteLength, checksum, count, keyRangeEnd, node };
}
var TreeDepthShapeError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "TreeDepthShapeError";
  }
};
var JSON_ESCAPE_RE = /["\\\x00-\x1f\uD800-\uDFFF]/;
function jsonStringByteLength(str) {
  if (typeof str !== "string") return 0;
  return JSON_ESCAPE_RE.test(str) ? utf8ByteLength(JSON.stringify(str)) : utf8ByteLength(str) + 2;
}
function splitBalanced(items, maxPerGroup) {
  const n = items.length;
  if (n <= maxPerGroup) return [items];
  const groupCount = Math.ceil(n / maxPerGroup);
  const baseSize = Math.floor(n / groupCount);
  const extra = n % groupCount;
  const groups = [];
  let offset = 0;
  for (let g = 0; g < groupCount; g++) {
    const size = baseSize + (g < extra ? 1 : 0);
    groups.push(items.slice(offset, offset + size));
    offset += size;
  }
  return groups;
}
function estimateIndexPointerBytes(ptr) {
  const kLen = jsonStringByteLength(ptr.keyRangeEnd);
  const pLen = typeof ptr.pageKey === "string" ? ptr.pageKey.length : 0;
  const cLen = typeof ptr.checksum === "string" ? ptr.checksum.length : 0;
  return kLen + pLen + cLen + 80;
}
function splitIndexGroupByBytes(category, depth, group, outGroups) {
  if (group.length <= 1) {
    outGroups.push(group);
    return;
  }
  let est = 68 + jsonStringByteLength(category);
  for (let i = 0; i < group.length; i++) {
    est += estimateIndexPointerBytes(group[i]);
  }
  if (est > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES - 2048) {
    const actual = utf8ByteLength(JSON.stringify({ type: "cow_index", category, depth, children: group }));
    if (actual > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES) {
      const mid = Math.ceil(group.length / 2);
      splitIndexGroupByBytes(category, depth, group.slice(0, mid), outGroups);
      splitIndexGroupByBytes(category, depth, group.slice(mid), outGroups);
      return;
    }
  }
  outGroups.push(group);
}
function groupIndexChildren(category, depth, pointers) {
  const fanoutGroups = splitBalanced(pointers, COW_CONSTANTS.NODE_FANOUT);
  const outGroups = [];
  for (const g of fanoutGroups) {
    splitIndexGroupByBytes(category, depth, g, outGroups);
  }
  return outGroups;
}
function packLeafEntriesChunk(category, generation, chunk, keyAllocator, outPages, timing, storagePort, leafPointers) {
  let est = 54 + jsonStringByteLength(category);
  for (let i = 0; i < chunk.length; i++) {
    const entry = chunk[i];
    est += typeof entry._bytes === "number" ? entry._bytes + 1 : utf8ByteLength(JSON.stringify(entry)) + 1;
  }
  if (chunk.length > 1 && est > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES - 1024) {
    const testLeaf = { type: "cow_leaf", category, depth: 1, entries: chunk };
    const actual = utf8ByteLength(JSON.stringify(testLeaf));
    if (actual > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES) {
      const mid = Math.ceil(chunk.length / 2);
      packLeafEntriesChunk(category, generation, chunk.slice(0, mid), keyAllocator, outPages, timing, storagePort, leafPointers);
      packLeafEntriesChunk(category, generation, chunk.slice(mid), keyAllocator, outPages, timing, storagePort, leafPointers);
      return;
    }
  }
  const leafNode = { type: "cow_leaf", category, depth: 1, entries: chunk };
  const packed = packNode(category, generation, leafNode, keyAllocator, timing, storagePort);
  outPages.push({ key: packed.pageKey, raw: packed.raw, byteLength: packed.byteLength, checksum: packed.checksum, node: packed.node });
  leafPointers.push({
    keyRangeEnd: packed.keyRangeEnd,
    pageKey: packed.pageKey,
    checksum: packed.checksum,
    byteLength: packed.byteLength,
    count: packed.count
  });
}
function packEntriesIntoLeafPointers(category, generation, sortedEntries, keyAllocator, outPages, timing = null, storagePort = null, options = {}) {
  if (sortedEntries.length === 0) {
    const emptyLeaf = { type: "cow_leaf", category, depth: 1, entries: [] };
    const packed = packNode(category, generation, emptyLeaf, keyAllocator, timing, storagePort);
    outPages.push({ key: packed.pageKey, raw: packed.raw, byteLength: packed.byteLength, checksum: packed.checksum, node: packed.node });
    return [{
      keyRangeEnd: packed.keyRangeEnd,
      pageKey: packed.pageKey,
      checksum: packed.checksum,
      byteLength: packed.byteLength,
      count: 0
    }];
  }
  const leafEnvelopeOverhead = 54 + jsonStringByteLength(category);
  const balancedSplit = Boolean(options && options.balancedSplit);
  if (balancedSplit && sortedEntries.length > 1) {
    const n = sortedEntries.length;
    const prefix = new Array(n + 1);
    prefix[0] = 0;
    for (let i = 0; i < n; i++) {
      const entry = sortedEntries[i];
      const est = typeof entry._bytes === "number" ? entry._bytes + 1 : (COW_COUNTERS.encodeCount++, utf8ByteLength(JSON.stringify(entry)) + 1);
      prefix[i + 1] = prefix[i] + est;
    }
    if (leafEnvelopeOverhead + prefix[n] <= COW_CONSTANTS.TARGET_PAGE_BYTES) {
      const leafPointers3 = [];
      packLeafEntriesChunk(category, generation, sortedEntries, keyAllocator, outPages, timing, storagePort, leafPointers3);
      return leafPointers3;
    }
    const limit = Math.max(1, COW_CONSTANTS.TARGET_PAGE_BYTES - leafEnvelopeOverhead);
    const rightmost = new Array(n);
    let r = 0;
    for (let i = 0; i < n; i++) {
      if (r < i) r = i;
      while (r + 1 < n && prefix[r + 2] - prefix[i] <= limit) {
        r++;
      }
      rightmost[i] = r;
    }
    const dp = new Array(n + 1);
    dp[n] = 0;
    for (let i = n - 1; i >= 0; i--) {
      dp[i] = 1 + dp[rightmost[i] + 1];
    }
    const leafPointers2 = [];
    let start = 0;
    let remLeaves = dp[0];
    while (start < n) {
      const maxEnd = rightmost[start] + 1;
      let bestCut = maxEnd;
      if (remLeaves > 1) {
        const remBytes = prefix[n] - prefix[start];
        const target = remBytes / remLeaves;
        let bestDiff = Infinity;
        for (let cut = start + 1; cut <= maxEnd; cut++) {
          if (dp[cut] <= remLeaves - 1) {
            const chunkBytes = prefix[cut] - prefix[start];
            const diff = Math.abs(chunkBytes - target);
            if (diff < bestDiff) {
              bestDiff = diff;
              bestCut = cut;
            }
          }
        }
      } else {
        bestCut = n;
      }
      const chunk = sortedEntries.slice(start, bestCut);
      packLeafEntriesChunk(category, generation, chunk, keyAllocator, outPages, timing, storagePort, leafPointers2);
      start = bestCut;
      remLeaves--;
    }
    return leafPointers2;
  }
  const leafPointers = [];
  let curLeafEntries = [];
  let curEstimatedBytes = leafEnvelopeOverhead;
  for (let i = 0; i < sortedEntries.length; i++) {
    const entry = sortedEntries[i];
    const entryEst = typeof entry._bytes === "number" ? entry._bytes + 1 : (COW_COUNTERS.encodeCount++, utf8ByteLength(JSON.stringify(entry)) + 1);
    if (curEstimatedBytes + entryEst > COW_CONSTANTS.TARGET_PAGE_BYTES && curLeafEntries.length > 0) {
      packLeafEntriesChunk(category, generation, curLeafEntries, keyAllocator, outPages, timing, storagePort, leafPointers);
      curLeafEntries = [entry];
      curEstimatedBytes = leafEnvelopeOverhead + entryEst;
    } else {
      curLeafEntries.push(entry);
      curEstimatedBytes += entryEst;
    }
  }
  if (curLeafEntries.length > 0) {
    packLeafEntriesChunk(category, generation, curLeafEntries, keyAllocator, outPages, timing, storagePort, leafPointers);
  }
  return leafPointers;
}
function buildIndexLevels(category, generation, leafPointers, keyAllocator, outPages, timing = null, storagePort = null) {
  if (leafPointers.length === 1) {
    const rootPtr2 = leafPointers[0];
    return {
      pageKey: rootPtr2.pageKey,
      checksum: rootPtr2.checksum,
      byteLength: rootPtr2.byteLength,
      count: rootPtr2.count,
      depth: 1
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
    const groups = groupIndexChildren(category, currentDepth, currentLevelPointers);
    for (const childrenSlice of groups) {
      const indexNode = {
        type: "cow_index",
        category,
        depth: currentDepth,
        children: childrenSlice
      };
      const packed = packNode(category, generation, indexNode, keyAllocator, timing, storagePort);
      outPages.push({ key: packed.pageKey, raw: packed.raw, byteLength: packed.byteLength, checksum: packed.checksum, node: packed.node });
      nextLevelPointers.push({
        keyRangeEnd: packed.keyRangeEnd,
        pageKey: packed.pageKey,
        checksum: packed.checksum,
        byteLength: packed.byteLength,
        count: packed.count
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
    depth: currentDepth
  };
}
function buildTreeFromEntries(category, generation, entries, keyAllocator, outPages, options = {}) {
  const timing = options?.timing || null;
  const storagePort = options?.storagePort || null;
  for (const ent of entries) {
    if (ent && typeof ent._bytes !== "number" && Object.isExtensible(ent)) {
      COW_COUNTERS.encodeCount++;
      Object.defineProperty(ent, "_bytes", {
        value: utf8ByteLength(JSON.stringify(ent)),
        writable: false,
        enumerable: false,
        configurable: true
      });
    }
  }
  const sorted = [...entries].sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  const leafPointers = packEntriesIntoLeafPointers(category, generation, sorted, keyAllocator, outPages, timing, storagePort);
  return buildIndexLevels(category, generation, leafPointers, keyAllocator, outPages, timing, storagePort);
}
async function buildTreeFromEntriesChunked(category, generation, entries, keyAllocator, storagePort, options = {}) {
  const sleepFn = options.sleepTicks || (async () => {
  });
  const progressFn = options.onProgress || (() => {
  });
  const batchSize = options.batchSize || 16;
  const hydrateCache = options.hydrateCache || null;
  const stagedSegmentPages = options.stagedSegmentPages || [];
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
  const sorted = [...entries].sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  let nodesCreated = 0;
  let bytesEncoded = 0;
  if (sorted.length === 0) {
    const emptyLeaf = { type: "cow_leaf", category, depth: 1, entries: [] };
    const packed = packNode(category, generation, emptyLeaf, keyAllocator, null, storagePort);
    storagePort.saveShard(packed.pageKey, packed.raw);
    const rb = storagePort.loadShard(packed.pageKey);
    if (rb !== packed.raw) {
      throw new Error(`Readback mismatch on empty leaf '${packed.pageKey}'`);
    }
    progressFn({
      event: "boot_category_empty",
      category,
      nodesCreated: 1,
      bytesEncoded: packed.byteLength
    });
    return {
      pageKey: packed.pageKey,
      checksum: packed.checksum,
      byteLength: packed.byteLength,
      count: 0,
      depth: 1
    };
  }
  const leafEnvelopeOverhead = 54 + jsonStringByteLength(category);
  const leafPointers = [];
  let curLeafEntries = [];
  let curEstimatedBytes = leafEnvelopeOverhead;
  const pendingLeavesToWrite = [];
  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i];
    const entryEst = typeof entry._bytes === "number" ? entry._bytes + 1 : (COW_COUNTERS.encodeCount++, utf8ByteLength(JSON.stringify(entry)) + 1);
    if (curEstimatedBytes + entryEst > COW_CONSTANTS.TARGET_PAGE_BYTES && curLeafEntries.length > 0) {
      const leafNode = { type: "cow_leaf", category, depth: 1, entries: curLeafEntries };
      const packed = packNode(category, generation, leafNode, keyAllocator, null, storagePort);
      pendingLeavesToWrite.push(packed);
      leafPointers.push({
        keyRangeEnd: packed.keyRangeEnd,
        pageKey: packed.pageKey,
        checksum: packed.checksum,
        byteLength: packed.byteLength,
        count: packed.count
      });
      if (hydrateCache) {
        for (const ent of curLeafEntries) {
          const record = ent.isSegmented ? ent._fullRecord || ent.data || ent : ent.data;
          hydrateCache.set(ent.key, deepFreeze(record));
        }
      }
      curLeafEntries = [entry];
      curEstimatedBytes = leafEnvelopeOverhead + entryEst;
    } else {
      curLeafEntries.push(entry);
      curEstimatedBytes += entryEst;
    }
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
        event: "boot_leaf_step",
        category,
        nodesCreated,
        bytesEncoded,
        processedEntries: i + 1,
        totalEntries: sorted.length
      });
      await sleepFn(1);
    }
  }
  if (curLeafEntries.length > 0) {
    const leafNode = { type: "cow_leaf", category, depth: 1, entries: curLeafEntries };
    const packed = packNode(category, generation, leafNode, keyAllocator, null, storagePort);
    pendingLeavesToWrite.push(packed);
    leafPointers.push({
      keyRangeEnd: packed.keyRangeEnd,
      pageKey: packed.pageKey,
      checksum: packed.checksum,
      byteLength: packed.byteLength,
      count: packed.count
    });
    if (hydrateCache) {
      for (const ent of curLeafEntries) {
        const record = ent.isSegmented ? ent._fullRecord || ent.data || ent : ent.data;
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
      event: "boot_leaf_step",
      category,
      nodesCreated,
      bytesEncoded,
      processedEntries: sorted.length,
      totalEntries: sorted.length
    });
    await sleepFn(1);
  }
  if (leafPointers.length === 1) {
    const rootPtr2 = leafPointers[0];
    progressFn({
      event: "boot_category_complete",
      category,
      rootKey: rootPtr2.pageKey,
      depth: 1,
      count: rootPtr2.count,
      nodesCreated,
      bytesEncoded
    });
    return {
      pageKey: rootPtr2.pageKey,
      checksum: rootPtr2.checksum,
      byteLength: rootPtr2.byteLength,
      count: rootPtr2.count,
      depth: 1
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
    const pendingIndexToWrite = [];
    const groups = groupIndexChildren(category, currentDepth, currentLevelPointers);
    for (const childrenSlice of groups) {
      const indexNode = {
        type: "cow_index",
        category,
        depth: currentDepth,
        children: childrenSlice
      };
      const packed = packNode(category, generation, indexNode, keyAllocator, null, storagePort);
      pendingIndexToWrite.push(packed);
      nextLevelPointers.push({
        keyRangeEnd: packed.keyRangeEnd,
        pageKey: packed.pageKey,
        checksum: packed.checksum,
        byteLength: packed.byteLength,
        count: packed.count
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
          event: "boot_index_step",
          category,
          depth: currentDepth,
          nodesCreated,
          bytesEncoded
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
        event: "boot_index_step",
        category,
        depth: currentDepth,
        nodesCreated,
        bytesEncoded
      });
      await sleepFn(1);
    }
    currentLevelPointers = nextLevelPointers;
  }
  const rootPtr = currentLevelPointers[0];
  progressFn({
    event: "boot_category_complete",
    category,
    rootKey: rootPtr.pageKey,
    depth: currentDepth,
    count: rootPtr.count,
    nodesCreated,
    bytesEncoded
  });
  return {
    pageKey: rootPtr.pageKey,
    checksum: rootPtr.checksum,
    byteLength: rootPtr.byteLength,
    count: rootPtr.count,
    depth: currentDepth
  };
}
function lookupRecordInTree(storagePort, rootDesc, recordKey) {
  if (!rootDesc || !rootDesc.pageKey) return null;
  let pageKey = rootDesc.pageKey;
  let expectedChecksum = rootDesc.checksum;
  let expectedDepth = rootDesc.depth;
  while (true) {
    const node = loadVerifiedPage(storagePort, pageKey, expectedChecksum, expectedDepth);
    if (node.type === "cow_leaf") {
      const found = node.entries.find((e) => e.key === recordKey);
      return found ? found : null;
    }
    if (node.type === "cow_index") {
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
function scanAllEntriesInTree(storagePort, rootDesc) {
  if (!rootDesc || !rootDesc.pageKey) return [];
  const results = [];
  function traverse(pageKey, checksum, depth) {
    const node = loadVerifiedPage(storagePort, pageKey, checksum, depth);
    if (node.type === "cow_leaf") {
      for (const entry of node.entries) {
        results.push(entry);
      }
      return;
    }
    if (node.type === "cow_index") {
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
function applyTreeMutations(category, generation, rootDesc, dirtyMutations, storagePort, keyAllocator, outPages, options = {}) {
  const timing = options?.timing || null;
  const now2 = timing && timing.now ? timing.now : options?.now || getMonotonicNow;
  function safeNow() {
    try {
      const v = now2();
      return typeof v === "number" ? v : 0;
    } catch (_) {
      return 0;
    }
  }
  const tStart = timing ? safeNow() : 0;
  const sHashStart = timing ? timing.serializeHashMs || 0 : 0;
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
  function updateSubtree(pageKey, checksum, depth, mutMap) {
    const node = loadVerifiedPage(storagePort, pageKey, checksum, depth);
    if (node.type === "cow_leaf") {
      const entryMap = /* @__PURE__ */ new Map();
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
      const updatedEntries = Array.from(entryMap.values()).sort(
        (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0
      );
      if (updatedEntries.length === 0) {
        return [];
      }
      return packEntriesIntoLeafPointers(category, generation, updatedEntries, keyAllocator, outPages, timing, storagePort, { balancedSplit: true });
    }
    if (node.type === "cow_index") {
      const childMutationsMap = /* @__PURE__ */ new Map();
      for (const [k, v] of mutMap.entries()) {
        let childIdx = node.children.findIndex((c) => k <= c.keyRangeEnd);
        if (childIdx === -1) {
          childIdx = node.children.length - 1;
        }
        if (!childMutationsMap.has(childIdx)) {
          childMutationsMap.set(childIdx, /* @__PURE__ */ new Map());
        }
        childMutationsMap.get(childIdx).set(k, v);
      }
      const newChildren = [];
      for (let i = 0; i < node.children.length; i++) {
        const child = node.children[i];
        const childMuts = childMutationsMap.get(i);
        if (!childMuts || childMuts.size === 0) {
          newChildren.push(child);
        } else {
          const updatedPointers = updateSubtree(child.pageKey, child.checksum, node.depth - 1, childMuts);
          for (const ptr of updatedPointers) {
            newChildren.push(ptr);
          }
        }
      }
      if (newChildren.length === 0) {
        return [];
      }
      const resultIndexPointers = [];
      const groups = groupIndexChildren(category, node.depth, newChildren);
      for (const slice of groups) {
        const indexNode = {
          type: "cow_index",
          category,
          depth: node.depth,
          children: slice
        };
        const packed = packNode(category, generation, indexNode, keyAllocator, timing, storagePort);
        outPages.push({
          key: packed.pageKey,
          raw: packed.raw,
          byteLength: packed.byteLength,
          checksum: packed.checksum,
          node: packed.node
        });
        resultIndexPointers.push({
          keyRangeEnd: packed.keyRangeEnd,
          pageKey: packed.pageKey,
          checksum: packed.checksum,
          byteLength: packed.byteLength,
          count: packed.count
        });
      }
      return resultIndexPointers;
    }
    throw new Error(`STORAGE_ERROR: Unknown tree node type '${node.type}'`);
  }
  const outPagesStartLen = outPages.length;
  try {
    const topPointers = updateSubtree(rootDesc.pageKey, rootDesc.checksum, rootDesc.depth, dirtyMutations);
    if (topPointers.length === 0) {
      const emptyLeaf = { type: "cow_leaf", category, depth: 1, entries: [] };
      const packed = packNode(category, generation, emptyLeaf, keyAllocator, timing, storagePort);
      outPages.push({
        key: packed.pageKey,
        raw: packed.raw,
        byteLength: packed.byteLength,
        checksum: packed.checksum,
        node: packed.node
      });
      recordTreeTiming();
      return {
        pageKey: packed.pageKey,
        checksum: packed.checksum,
        byteLength: packed.byteLength,
        count: 0,
        depth: 1
      };
    }
    if (topPointers.length === 1) {
      if (rootDesc.depth > COW_CONSTANTS.MAX_TREE_DEPTH) {
        throw new TreeDepthShapeError(
          `Tree depth exceeded ceiling (${rootDesc.depth} > ${COW_CONSTANTS.MAX_TREE_DEPTH}) for category '${category}'`
        );
      }
      const ptr = topPointers[0];
      recordTreeTiming();
      return {
        pageKey: ptr.pageKey,
        checksum: ptr.checksum,
        byteLength: ptr.byteLength,
        count: ptr.count,
        depth: rootDesc.depth
      };
    }
    let curPointers = topPointers;
    let curDepth = rootDesc.depth;
    while (curPointers.length > 1) {
      curDepth += 1;
      if (curDepth > COW_CONSTANTS.MAX_TREE_DEPTH) {
        throw new TreeDepthShapeError(
          `Tree depth exceeded ceiling (${curDepth} > ${COW_CONSTANTS.MAX_TREE_DEPTH}) for category '${category}'`
        );
      }
      const nextPointers = [];
      const groups = groupIndexChildren(category, curDepth, curPointers);
      for (const slice of groups) {
        const indexNode = {
          type: "cow_index",
          category,
          depth: curDepth,
          children: slice
        };
        const packed = packNode(category, generation, indexNode, keyAllocator, timing, storagePort);
        outPages.push({
          key: packed.pageKey,
          raw: packed.raw,
          byteLength: packed.byteLength,
          checksum: packed.checksum,
          node: packed.node
        });
        nextPointers.push({
          keyRangeEnd: packed.keyRangeEnd,
          pageKey: packed.pageKey,
          checksum: packed.checksum,
          byteLength: packed.byteLength,
          count: packed.count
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
      depth: curDepth
    };
  } catch (err) {
    if (err instanceof TreeDepthShapeError) {
      outPages.length = outPagesStartLen;
      const verifiedEntries = scanAllEntriesInTree(storagePort, rootDesc);
      const mergedMap = /* @__PURE__ */ new Map();
      for (const entry of verifiedEntries) {
        mergedMap.set(entry.key, entry);
      }
      for (const [k, v] of dirtyMutations.entries()) {
        if (v === null) {
          mergedMap.delete(k);
        } else {
          mergedMap.set(k, v);
        }
      }
      const rebuilt = buildTreeFromEntries(
        category,
        generation,
        Array.from(mergedMap.values()),
        keyAllocator,
        outPages,
        { timing, storagePort }
      );
      recordTreeTiming();
      return rebuilt;
    }
    throw err;
  }
}

// server-addons/economy/tools/qualification/cow/segmentation.mjs
var INIT_H1 = 2166136261;
var INIT_H2 = 2654435769;
var CHECKPOINT_INTERVAL = 1024;
var MAX_CACHED_RECORDS = 32;
var MAX_RECORD_CHARS = 65536;
var allocatorChecksumCaches = /* @__PURE__ */ new WeakMap();
var fallbackRecordChecksumCache = /* @__PURE__ */ new Map();
var CHECKSUM_PREFIX_COUNTERS = {
  processedCodeUnits: 0,
  savedCodeUnits: 0,
  fullHashCount: 0,
  prefixReuseCount: 0,
  exactMatchCount: 0
};
function getAllocatorRecordCache(keyAllocator) {
  if (!keyAllocator) return fallbackRecordChecksumCache;
  if (typeof keyAllocator === "object" || typeof keyAllocator === "function") {
    let cache = allocatorChecksumCaches.get(keyAllocator);
    if (!cache) {
      cache = /* @__PURE__ */ new Map();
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
var allocatorSegmentEncodings = /* @__PURE__ */ new WeakMap();
var fallbackSegmentEncodings = /* @__PURE__ */ new Map();
var MAX_CACHED_SEGMENT_RECORDS = 32;
function getAllocatorSegmentEncodings(keyAllocator) {
  if (!keyAllocator) return fallbackSegmentEncodings;
  if (typeof keyAllocator === "object" || typeof keyAllocator === "function") {
    let cache = allocatorSegmentEncodings.get(keyAllocator);
    if (!cache) {
      cache = /* @__PURE__ */ new Map();
      allocatorSegmentEncodings.set(keyAllocator, cache);
    }
    return cache;
  }
  return fallbackSegmentEncodings;
}
function computeRecordChecksumWithCheckpoints(recordKey, raw, keyAllocator = null) {
  if (typeof raw !== "string") {
    throw new TypeError("raw payload must be a string");
  }
  const len = raw.length;
  const imul = Math.imul;
  const key = typeof recordKey === "string" ? recordKey : "";
  const cache = getAllocatorRecordCache(keyAllocator);
  const entry = key ? cache.get(key) : null;
  if (entry && entry.raw === raw) {
    CHECKSUM_PREFIX_COUNTERS.exactMatchCount++;
    CHECKSUM_PREFIX_COUNTERS.savedCodeUnits += len;
    cache.delete(key);
    cache.set(key, entry);
    return entry.checksum;
  }
  let matchOffset = 0;
  let h1 = INIT_H1;
  let h2 = INIT_H2;
  const newCheckpoints = [];
  if (entry && entry.raw && Array.isArray(entry.checkpoints) && entry.checkpoints.length > 0) {
    let bestCp = null;
    let low = 0;
    let high = entry.checkpoints.length - 1;
    while (low <= high) {
      const mid = low + high >> 1;
      const cp = entry.checkpoints[mid];
      if (len >= cp.offset && entry.raw.length >= cp.offset) {
        if (raw.slice(0, cp.offset) === entry.raw.slice(0, cp.offset)) {
          bestCp = cp;
          low = mid + 1;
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
  CHECKSUM_PREFIX_COUNTERS.processedCodeUnits += len - matchOffset;
  let currentOffset = matchOffset;
  while (currentOffset < len) {
    const nextBoundary = Math.min(
      len,
      (Math.floor(currentOffset / CHECKPOINT_INTERVAL) + 1) * CHECKPOINT_INTERVAL
    );
    const unrolled = currentOffset + (nextBoundary - currentOffset & ~7);
    for (; currentOffset < unrolled; currentOffset += 8) {
      let c = raw.charCodeAt(currentOffset);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
      c = raw.charCodeAt(currentOffset + 1);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
      c = raw.charCodeAt(currentOffset + 2);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
      c = raw.charCodeAt(currentOffset + 3);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
      c = raw.charCodeAt(currentOffset + 4);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
      c = raw.charCodeAt(currentOffset + 5);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
      c = raw.charCodeAt(currentOffset + 6);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
      c = raw.charCodeAt(currentOffset + 7);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    }
    for (; currentOffset < nextBoundary; currentOffset++) {
      const c = raw.charCodeAt(currentOffset);
      h1 = imul(h1 ^ c & 255, 16777619);
      h2 = imul(h2 ^ c >> 8 & 255, 1540483477);
    }
    if (currentOffset % CHECKPOINT_INTERVAL === 0) {
      newCheckpoints.push({
        offset: currentOffset,
        h1,
        h2
      });
    }
  }
  const checksum = (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
  if (key && len <= MAX_RECORD_CHARS) {
    cacheRecordEntry(keyAllocator, key, {
      raw,
      checkpoints: newCheckpoints,
      checksum
    });
  }
  return checksum;
}
function splitRawRecordIntoChunks(raw, recordKey, cachedRecord = null) {
  const rawChunks = [];
  let idx = 0;
  while (idx < raw.length) {
    if (idx >= raw.length) break;
    const previousChunk = cachedRecord?.chunks?.[rawChunks.length];
    if (FOCUSED_OPTIMIZATIONS.enabled && previousChunk && cachedRecord.offsets?.[rawChunks.length] === idx && cachedRecord.raw.length - idx > 2400 && raw.length - idx > 2400 && cachedRecord.raw.slice(idx, idx + 2400) === raw.slice(idx, idx + 2400)) {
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
        cut = minSearch + idxD1 + 2;
      } else {
        const d2 = ',"';
        const idxD2 = searchWindow.lastIndexOf(d2);
        if (idxD2 !== -1) {
          cut = minSearch + idxD2 + 1;
        } else {
          const idxComma = searchWindow.lastIndexOf(",");
          if (idxComma !== -1) {
            cut = minSearch + idxComma + 1;
          }
        }
      }
      const code = raw.charCodeAt(cut - 1);
      if (code >= 55296 && code <= 56319) {
        cut--;
      }
    }
    let chunkData = raw.slice(idx, cut);
    if (cut - idx > 1800) {
      COW_COUNTERS.encodeCount++;
      let testRaw = JSON.stringify({
        type: "segment",
        recordKey,
        segmentIndex: rawChunks.length,
        totalSegments: 9999,
        chunkBytes: utf8ByteLength(chunkData),
        data: chunkData
      });
      while (utf8ByteLength(testRaw) > COW_CONSTANTS.MAX_SEGMENT_BYTES && cut > idx + 50) {
        cut = Math.floor(idx + (cut - idx) * 0.85);
        const code = raw.charCodeAt(cut - 1);
        if (code >= 55296 && code <= 56319) {
          cut--;
        }
        chunkData = raw.slice(idx, cut);
        COW_COUNTERS.encodeCount++;
        testRaw = JSON.stringify({
          type: "segment",
          recordKey,
          segmentIndex: rawChunks.length,
          totalSegments: 9999,
          chunkBytes: utf8ByteLength(chunkData),
          data: chunkData
        });
      }
    }
    rawChunks.push(chunkData);
    idx = cut;
  }
  return rawChunks;
}
function segmentRecord(recordKey, record, generation, keyAllocator, existingDescriptor = null, storagePort = null, options = null) {
  let raw;
  let totalBytes;
  let totalChecksum;
  if (options && typeof options.encodedPayload === "string") {
    raw = options.encodedPayload;
    totalBytes = typeof options.byteLength === "number" ? options.byteLength : utf8ByteLength(raw);
    COW_COUNTERS.hashCount++;
    totalChecksum = computeRecordChecksumWithCheckpoints(recordKey, raw, keyAllocator);
  } else {
    COW_COUNTERS.encodeCount++;
    raw = JSON.stringify(record);
    totalBytes = utf8ByteLength(raw);
    COW_COUNTERS.hashCount++;
    totalChecksum = computeRecordChecksumWithCheckpoints(recordKey, raw, keyAllocator);
  }
  const segCache = COW_OPTIMIZATIONS.factorA ? getAllocatorSegmentEncodings(keyAllocator) : null;
  const cachedRecord = COW_OPTIMIZATIONS.factorA && segCache ? segCache.get(recordKey) : null;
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
    if (COW_OPTIMIZATIONS.factorA && cachedRecord && cachedRecord.totalSegments === totalSegments && cachedRecord.segments[i] && cachedRecord.segments[i].chunkData === chunkData) {
      const cachedSeg = cachedRecord.segments[i];
      segRaw = cachedSeg.segRaw;
      segBytes = cachedSeg.segBytes;
      segChecksum = cachedSeg.checksum;
      if (existingDescriptor && existingDescriptor.isSegmented && Array.isArray(existingDescriptor.segmentKeys) && i < existingDescriptor.segmentKeys.length && storagePort) {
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
        type: "segment",
        recordKey,
        segmentIndex: i,
        totalSegments,
        chunkBytes: utf8ByteLength(chunkData),
        data: chunkData
      };
      COW_COUNTERS.encodeCount++;
      segRaw = JSON.stringify(segPayload);
      segBytes = utf8ByteLength(segRaw);
      if (segBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
        throw new Error(
          `SEGMENTATION_ERROR: Segment ${i} for record ${recordKey} exceeds ${COW_CONSTANTS.MAX_SEGMENT_BYTES} bytes (${segBytes})`
        );
      }
      if (existingDescriptor && existingDescriptor.isSegmented && Array.isArray(existingDescriptor.segmentKeys) && i < existingDescriptor.segmentKeys.length && storagePort) {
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
          segKey: reusedKey
        });
      }
    } else {
      if (!FOCUSED_OPTIMIZATIONS.enabled || segChecksum === null) {
        COW_COUNTERS.hashCount++;
        segChecksum = computeChecksum2(segRaw);
      }
      const segKey = keyAllocator.allocateSegmentKey(generation, segRaw, segChecksum);
      segmentKeys.push(segKey);
      segmentPages.push({
        key: segKey,
        raw: segRaw,
        byteLength: segBytes,
        checksum: segChecksum
      });
      if (COW_OPTIMIZATIONS.factorA) {
        newCachedSegments.push({
          chunkData,
          segRaw,
          segBytes,
          checksum: segChecksum,
          segKey
        });
      }
    }
  }
  if (COW_OPTIMIZATIONS.factorA && segCache) {
    let chunkOffset = 0;
    const offsets = rawChunks.map((chunk) => {
      const offset = chunkOffset;
      chunkOffset += chunk.length;
      return offset;
    });
    if (segCache.has(recordKey)) segCache.delete(recordKey);
    segCache.set(recordKey, {
      raw,
      chunks: raw.length <= MAX_RECORD_CHARS ? rawChunks : null,
      offsets: raw.length <= MAX_RECORD_CHARS ? offsets : null,
      totalSegments,
      segments: newCachedSegments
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
    checksum: totalChecksum
  };
  COW_COUNTERS.encodeCount++;
  descriptor._bytes = utf8ByteLength(JSON.stringify(descriptor));
  return {
    descriptor,
    segmentPages
  };
}
function reassembleSegmentedRecord(descriptor, storagePort) {
  if (!descriptor || !descriptor.isSegmented || !Array.isArray(descriptor.segmentKeys)) {
    throw new TypeError("Invalid segmented record descriptor");
  }
  let fullString = "";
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
    if (parsed.type !== "segment" || parsed.segmentIndex !== i || parsed.recordKey !== descriptor.key) {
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
  const actualChecksum = computeChecksum2(fullString);
  if (actualChecksum !== descriptor.checksum) {
    throw new Error(
      `SEGMENTATION_ERROR: Checksum mismatch for ${descriptor.key} (expected ${descriptor.checksum}, got ${actualChecksum})`
    );
  }
  return JSON.parse(fullString);
}

// server-addons/economy/tools/qualification/cow/publication.mjs
var AmbiguousPublicationError = class extends Error {
  /**
   * @param {string} message
   * @param {string} candidateRootKey
   * @param {string | null} previousRootKey
   * @param {any} [dualEvidence]
   */
  constructor(message, candidateRootKey, previousRootKey, dualEvidence = null) {
    super(message);
    this.name = "AmbiguousPublicationError";
    this.outcome = PUBLICATION_OUTCOMES.AMBIGUOUS;
    this.candidateRootKey = candidateRootKey;
    this.previousRootKey = previousRootKey;
    this.dualEvidence = dualEvidence;
  }
};
var ExecutionFence = class {
  constructor() {
    this._isFenced = false;
    this._fenceReason = "";
    this._dualEvidence = null;
  }
  isFenced() {
    return this._isFenced;
  }
  getReason() {
    return this._fenceReason;
  }
  getDualEvidence() {
    return this._dualEvidence;
  }
  /**
   * Enters fail-closed execution fence.
   * @param {string} reason
   * @param {any} [dualEvidence]
   */
  fence(reason, dualEvidence = null) {
    this._isFenced = true;
    this._fenceReason = reason;
    this._dualEvidence = dualEvidence;
  }
  clearFence() {
    this._isFenced = false;
    this._fenceReason = "";
    this._dualEvidence = null;
  }
  assertNotFenced() {
    if (this._isFenced) {
      throw new Error(
        `EXECUTION_FENCED: Economic engine is fenced due to ambiguous publication state: ${this._fenceReason}`
      );
    }
  }
};
function safeTimestamp(clockFn) {
  try {
    const t = clockFn();
    return typeof t === "number" ? t : 0;
  } catch (_) {
    return 0;
  }
}
function deepFreeze2(obj) {
  if (obj === null || typeof obj !== "object" || Object.isFrozen(obj)) {
    return obj;
  }
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    deepFreeze2(obj[key]);
  }
  return obj;
}
var ROOT_TOTAL_FIELDS = Object.freeze([
  "reserveDiamonds",
  "withdrawalBurnCoins",
  "marketTaxBurnCoins",
  "ticketBurnCoins",
  "otherFeeBurnCoins",
  "jobHeldCoins",
  "lotteryPotCoins",
  "lotteryReservedCoins",
  "lotteryClaimsCoins",
  "publicHeldCoins",
  "marketTaxSplitBit"
]);
function extractTotalsSnapshot(root) {
  const snapshot = {};
  for (const f of ROOT_TOTAL_FIELDS) {
    snapshot[f] = root[f] ?? 0;
  }
  return snapshot;
}
function extractCategoryDescriptors(categoryRoots) {
  if (!categoryRoots || typeof categoryRoots !== "object") return null;
  const snapshot = {};
  for (const [prefix, desc] of Object.entries(categoryRoots)) {
    if (desc && typeof desc === "object") {
      snapshot[prefix] = {
        pageKey: desc.pageKey,
        checksum: desc.checksum,
        depth: desc.depth,
        count: desc.count
      };
    }
  }
  return snapshot;
}
var opaqueEncodedRoots = /* @__PURE__ */ new WeakMap();
function createEncodedRoot(masterRoot, keyAllocator, generation = null) {
  if (!masterRoot || typeof masterRoot !== "object") {
    throw new TypeError("STORAGE_ERROR: Invalid masterRoot provided to createEncodedRoot");
  }
  if (!keyAllocator || typeof keyAllocator.allocateRootKey !== "function") {
    throw new TypeError("STORAGE_ERROR: Invalid keyAllocator provided to createEncodedRoot");
  }
  const gen = Number.isSafeInteger(generation) ? generation : masterRoot.generation;
  if (!Number.isSafeInteger(gen) || gen < 0) {
    throw new TypeError(`STORAGE_ERROR: Invalid generation provided to createEncodedRoot (${gen})`);
  }
  const candidate = Object.isFrozen(masterRoot) ? { ...masterRoot } : masterRoot;
  candidate.generation = gen;
  delete candidate.pageKey;
  COW_COUNTERS.encodeCount++;
  const rootRaw = JSON.stringify(candidate);
  const rootBytes = utf8ByteLength(rootRaw);
  COW_COUNTERS.hashCount++;
  const rootChecksum = computeChecksum2(rootRaw);
  const rootKey = keyAllocator.allocateRootKey(gen, rootRaw, rootChecksum);
  candidate.pageKey = rootKey;
  deepFreeze2(candidate);
  const descriptor = {
    rootRaw,
    byteLength: rootBytes,
    checksum: rootChecksum,
    rootKey,
    generation: gen,
    phase: candidate.phase || "FINAL",
    seqHWM: candidate.seqHWM,
    totals: Object.freeze(extractTotalsSnapshot(candidate)),
    categoryRoots: extractCategoryDescriptors(candidate.categoryRoots)
  };
  opaqueEncodedRoots.set(candidate, descriptor);
  if (masterRoot !== candidate && !Object.isFrozen(masterRoot)) {
    masterRoot.pageKey = rootKey;
    deepFreeze2(masterRoot);
    opaqueEncodedRoots.set(masterRoot, descriptor);
  }
  return {
    candidate,
    masterRoot: candidate,
    rootKey,
    rootRaw,
    rootBytes,
    bytes: rootBytes,
    rootChecksum,
    hash: rootChecksum,
    checksum: rootChecksum
  };
}
function publishCandidateRoot(storagePort, candidateMasterRoot, candidateRootKey, candidatePages, previousMeta, fence, options = {}) {
  fence.assertNotFenced();
  if (!candidateMasterRoot || typeof candidateMasterRoot !== "object") {
    throw new TypeError("STORAGE_ERROR: Invalid candidateMasterRoot");
  }
  if (!candidateRootKey || typeof candidateRootKey !== "string") {
    throw new TypeError("STORAGE_ERROR: Invalid candidateRootKey");
  }
  if (options && options.candidateRootKey && options.candidateRootKey !== candidateRootKey) {
    throw new Error(
      `STORAGE_ERROR: candidateRootKey option mismatch (expected '${candidateRootKey}', got '${options.candidateRootKey}')`
    );
  }
  if (!Object.isFrozen(candidateMasterRoot)) {
    candidateMasterRoot.pageKey = candidateRootKey;
  } else if (candidateMasterRoot.pageKey && candidateMasterRoot.pageKey !== candidateRootKey) {
    throw new Error(
      `STORAGE_ERROR: candidateRootKey mismatch with candidateMasterRoot.pageKey (expected '${candidateRootKey}', got '${candidateMasterRoot.pageKey}')`
    );
  }
  const now2 = options && options.now ? options.now : getMonotonicNow;
  const safeNow = options.detailedTiming === false ? () => 0 : () => safeTimestamp(now2);
  const writtenKeys = [];
  let candidateRootRaw;
  let candidateRootBytes;
  let candidateRootChecksum;
  const opaque = opaqueEncodedRoots.get(candidateMasterRoot);
  const hasOptionsRaw = options && typeof options.rootRaw === "string";
  if (opaque) {
    if (hasOptionsRaw && options.rootRaw !== opaque.rootRaw) {
      throw new Error(
        `STORAGE_ERROR: rootRaw option mismatch (expected '${opaque.rootRaw}', got '${options.rootRaw}')`
      );
    }
    if (opaque.rootKey !== candidateRootKey) {
      throw new Error(
        `STORAGE_ERROR: candidateRootKey mismatch with preencoded rootKey (expected '${opaque.rootKey}', got '${candidateRootKey}')`
      );
    }
    if (opaque.generation !== candidateMasterRoot.generation) {
      throw new Error(
        `STORAGE_ERROR: generation mismatch with preencoded root (expected ${opaque.generation}, got ${candidateMasterRoot.generation})`
      );
    }
    if (opaque.phase !== (candidateMasterRoot.phase || "FINAL")) {
      throw new Error(
        `STORAGE_ERROR: phase mismatch with preencoded root (expected '${opaque.phase}', got '${candidateMasterRoot.phase}')`
      );
    }
    if (opaque.seqHWM !== void 0 && candidateMasterRoot.seqHWM !== void 0 && opaque.seqHWM !== candidateMasterRoot.seqHWM) {
      throw new Error(
        `STORAGE_ERROR: seqHWM mismatch with preencoded root (expected ${opaque.seqHWM}, got ${candidateMasterRoot.seqHWM})`
      );
    }
    if (opaque.totals) {
      for (const f of ROOT_TOTAL_FIELDS) {
        if ((candidateMasterRoot[f] ?? 0) !== (opaque.totals[f] ?? 0)) {
          throw new Error(
            `STORAGE_ERROR: rootRaw total mismatch for ${f} (${opaque.totals[f]} !== ${candidateMasterRoot[f]})`
          );
        }
      }
    }
    if (opaque.categoryRoots && candidateMasterRoot.categoryRoots) {
      for (const prefix of Object.keys(opaque.categoryRoots)) {
        const curDesc = candidateMasterRoot.categoryRoots[prefix];
        const origDesc = opaque.categoryRoots[prefix];
        if (!curDesc && origDesc) {
          throw new Error(`STORAGE_ERROR: categoryRoots mismatch with preencoded root: missing ${prefix}`);
        }
        if (curDesc && origDesc) {
          if (curDesc.pageKey !== origDesc.pageKey || curDesc.checksum !== origDesc.checksum) {
            throw new Error(`STORAGE_ERROR: categoryRoots mismatch with preencoded root for ${prefix}`);
          }
        }
      }
    }
    if (options && typeof options.rootBytes === "number" && options.rootBytes !== opaque.byteLength) {
      throw new Error(
        `STORAGE_ERROR: rootBytes option mismatch (${options.rootBytes} !== ${opaque.byteLength})`
      );
    }
    if (options && typeof options.rootChecksum === "string" && options.rootChecksum !== opaque.checksum) {
      throw new Error(
        `STORAGE_ERROR: rootChecksum option mismatch (${options.rootChecksum} !== ${opaque.checksum})`
      );
    }
    if (options && options.candidateRootKey && options.candidateRootKey !== candidateRootKey) {
      throw new Error(
        `STORAGE_ERROR: candidateRootKey option mismatch (expected '${candidateRootKey}', got '${options.candidateRootKey}')`
      );
    }
    candidateRootRaw = opaque.rootRaw;
    candidateRootBytes = opaque.byteLength;
    candidateRootChecksum = opaque.checksum;
  } else if (hasOptionsRaw) {
    candidateRootRaw = options.rootRaw;
    const actualBytes = utf8ByteLength(candidateRootRaw);
    if (typeof options.rootBytes === "number" && options.rootBytes !== actualBytes) {
      throw new Error(
        `STORAGE_ERROR: rootBytes option mismatch (${options.rootBytes} !== ${actualBytes})`
      );
    }
    candidateRootBytes = actualBytes;
    COW_COUNTERS.hashCount++;
    const actualChecksum = computeChecksum2(candidateRootRaw);
    if (typeof options.rootChecksum === "string" && options.rootChecksum !== actualChecksum) {
      throw new Error(
        `STORAGE_ERROR: rootChecksum option mismatch (${options.rootChecksum} !== ${actualChecksum})`
      );
    }
    candidateRootChecksum = actualChecksum;
    if (options.candidateRootKey && options.candidateRootKey !== candidateRootKey) {
      throw new Error(
        `STORAGE_ERROR: candidateRootKey option mismatch (expected '${candidateRootKey}', got '${options.candidateRootKey}')`
      );
    }
    let parsedRoot;
    try {
      parsedRoot = JSON.parse(candidateRootRaw);
    } catch (err) {
      throw new Error(`STORAGE_ERROR: Corrupted candidate rootRaw JSON: ${err}`);
    }
    if (parsedRoot.generation !== candidateMasterRoot.generation) {
      throw new Error(
        `STORAGE_ERROR: rootRaw generation mismatch (${parsedRoot.generation} !== ${candidateMasterRoot.generation})`
      );
    }
    if (parsedRoot.pageKey && parsedRoot.pageKey !== candidateRootKey) {
      throw new Error(
        `STORAGE_ERROR: rootRaw pageKey mismatch (expected '${candidateRootKey}', got '${parsedRoot.pageKey}')`
      );
    }
    if (parsedRoot.currentRootKey && parsedRoot.currentRootKey !== candidateRootKey) {
      throw new Error(
        `STORAGE_ERROR: rootRaw currentRootKey mismatch (expected '${candidateRootKey}', got '${parsedRoot.currentRootKey}')`
      );
    }
    if (parsedRoot.phase && candidateMasterRoot.phase && parsedRoot.phase !== candidateMasterRoot.phase) {
      throw new Error(
        `STORAGE_ERROR: rootRaw phase mismatch (${parsedRoot.phase} !== ${candidateMasterRoot.phase})`
      );
    }
    if (parsedRoot.schemaVersion !== candidateMasterRoot.schemaVersion || parsedRoot.layout !== candidateMasterRoot.layout) {
      throw new Error("STORAGE_ERROR: rootRaw schema/layout mismatch");
    }
    for (const f of ROOT_TOTAL_FIELDS) {
      if (candidateMasterRoot[f] !== void 0 && parsedRoot[f] !== candidateMasterRoot[f]) {
        throw new Error(
          `STORAGE_ERROR: rootRaw total mismatch for ${f} (${parsedRoot[f]} !== ${candidateMasterRoot[f]})`
        );
      }
    }
  } else {
    COW_COUNTERS.encodeCount++;
    candidateRootRaw = JSON.stringify(candidateMasterRoot);
    candidateRootBytes = utf8ByteLength(candidateRootRaw);
    COW_COUNTERS.hashCount++;
    candidateRootChecksum = computeChecksum2(candidateRootRaw);
  }
  if (candidateRootBytes > COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES) {
    throw new Error(
      `STORAGE_ERROR: Master root exceeds property limit (${candidateRootBytes} > ${COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES})`
    );
  }
  const tPagesStart = safeNow();
  for (const page of candidatePages) {
    try {
      COW_COUNTERS.pageWriteCount++;
      storagePort.saveShard(page.key, page.raw);
    } catch (err) {
      return {
        outcome: PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED,
        meta: previousMeta,
        writtenKeys,
        error: err
      };
    }
    writtenKeys.push(page.key);
    const readback = storagePort.loadShard(page.key);
    if (readback !== page.raw) {
      return {
        outcome: PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED,
        meta: previousMeta,
        writtenKeys,
        error: new Error(`Readback mismatch on child page '${page.key}'`)
      };
    }
  }
  const pagePublishReadbackMs = Math.max(0, safeNow() - tPagesStart);
  const tRootStart = safeNow();
  try {
    COW_COUNTERS.pageWriteCount++;
    storagePort.saveShard(candidateRootKey, candidateRootRaw);
  } catch (err) {
    return {
      outcome: PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED,
      meta: previousMeta,
      writtenKeys,
      error: err
    };
  }
  writtenKeys.push(candidateRootKey);
  const readMaster = storagePort.loadShard(candidateRootKey);
  if (readMaster !== candidateRootRaw) {
    return {
      outcome: PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED,
      meta: previousMeta,
      writtenKeys,
      error: new Error(`Readback mismatch on master root '${candidateRootKey}'`)
    };
  }
  const rootPublishReadbackMs = Math.max(0, safeNow() - tRootStart);
  const tMetaStart = safeNow();
  const candidateMeta = {
    schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
    layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
    generation: candidateMasterRoot.generation,
    phase: candidateMasterRoot.phase || "FINAL",
    currentRootKey: candidateRootKey,
    previousRootKey: previousMeta ? previousMeta.currentRootKey : null,
    rootChecksum: candidateRootChecksum,
    rootByteLength: candidateRootBytes
  };
  COW_COUNTERS.encodeCount++;
  const candidateMetaRaw = JSON.stringify(candidateMeta);
  let metaWriteThrew = false;
  let metaWriteError = null;
  try {
    COW_COUNTERS.pageWriteCount++;
    storagePort.saveShard("econ_meta", candidateMetaRaw);
  } catch (err) {
    metaWriteThrew = true;
    metaWriteError = err;
  }
  let readMeta = null;
  try {
    readMeta = storagePort.loadShard("econ_meta");
  } catch (readErr) {
    fence.fence(
      `Failed to read back econ_meta after write: ${readErr}`,
      { previousMeta, candidateMeta, candidateMasterRoot }
    );
    throw new AmbiguousPublicationError(
      `AMBIGUOUS publication: readback of econ_meta failed: ${readErr}`,
      candidateRootKey,
      previousMeta ? previousMeta.currentRootKey : null,
      { previousMeta, candidateMeta }
    );
  }
  const metaPublishReadbackMs = Math.max(0, safeNow() - tMetaStart);
  if (readMeta === candidateMetaRaw) {
    writtenKeys.push("econ_meta");
    return {
      outcome: PUBLICATION_OUTCOMES.COMMITTED,
      meta: candidateMeta,
      writtenKeys,
      timing: {
        pagePublishReadbackMs,
        rootPublishReadbackMs,
        metaPublishReadbackMs,
        totalPublishMs: pagePublishReadbackMs + rootPublishReadbackMs + metaPublishReadbackMs
      }
    };
  }
  const previousMetaRaw = previousMeta ? JSON.stringify(previousMeta) : null;
  if (!metaWriteThrew && previousMetaRaw && readMeta === previousMetaRaw) {
    return {
      outcome: PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED,
      meta: previousMeta,
      writtenKeys,
      timing: {
        pagePublishReadbackMs,
        rootPublishReadbackMs,
        metaPublishReadbackMs,
        totalPublishMs: pagePublishReadbackMs + rootPublishReadbackMs + metaPublishReadbackMs
      }
    };
  }
  const fenceMsg = metaWriteThrew ? `Write threw (${metaWriteError}) and readback did not confirm COMMITTED` : `Readback mismatch on econ_meta (unexpected state: ${readMeta})`;
  fence.fence(fenceMsg, { previousMeta, candidateMeta, candidateMasterRoot });
  throw new AmbiguousPublicationError(
    `AMBIGUOUS publication: ${fenceMsg}`,
    candidateRootKey,
    previousMeta ? previousMeta.currentRootKey : null,
    { previousMeta, candidateMeta }
  );
}
function recoverPublicationState(storagePort) {
  const metaRaw = storagePort.loadShard("econ_meta");
  if (metaRaw === null) {
    return null;
  }
  let meta;
  try {
    meta = JSON.parse(metaRaw);
  } catch (e) {
    throw new Error(`RECOVERY_ERROR: Malformed econ_meta JSON: ${e}`);
  }
  if (meta.schemaVersion !== COW_CONSTANTS.SCHEMA_VERSION) {
    throw new Error(`RECOVERY_ERROR: Unsupported schemaVersion ${meta.schemaVersion}; expected 3`);
  }
  if (meta.layout !== COW_CONSTANTS.LAYOUT_DISCRIMINATOR) {
    throw new Error(`RECOVERY_ERROR: Unknown layout '${meta.layout}'; expected '${COW_CONSTANTS.LAYOUT_DISCRIMINATOR}'`);
  }
  const rootRaw = storagePort.loadShard(meta.currentRootKey);
  if (rootRaw === null) {
    throw new Error(`RECOVERY_ERROR: Missing currentRootKey '${meta.currentRootKey}'`);
  }
  const actualBytes = utf8ByteLength(rootRaw);
  if (meta.rootByteLength && actualBytes !== meta.rootByteLength) {
    throw new Error(`RECOVERY_ERROR: Root byte length mismatch (expected ${meta.rootByteLength}, got ${actualBytes})`);
  }
  const actualChecksum = computeChecksum2(rootRaw);
  if (actualChecksum !== meta.rootChecksum) {
    throw new Error(`RECOVERY_ERROR: Root checksum mismatch (expected ${meta.rootChecksum}, got ${actualChecksum})`);
  }
  let masterRoot;
  try {
    masterRoot = JSON.parse(rootRaw);
  } catch (e) {
    throw new Error(`RECOVERY_ERROR: Corrupted master root JSON: ${e}`);
  }
  if (masterRoot.pageKey && masterRoot.pageKey !== meta.currentRootKey) {
    throw new Error(
      `RECOVERY_ERROR: Embedded pageKey mismatch in master root (expected '${meta.currentRootKey}', got '${masterRoot.pageKey}')`
    );
  }
  if (masterRoot.currentRootKey && masterRoot.currentRootKey !== meta.currentRootKey) {
    throw new Error(
      `RECOVERY_ERROR: Embedded currentRootKey mismatch in master root (expected '${meta.currentRootKey}', got '${masterRoot.currentRootKey}')`
    );
  }
  masterRoot.pageKey = meta.currentRootKey;
  let previousMasterRoot = null;
  if (meta.previousRootKey) {
    const prevRaw = storagePort.loadShard(meta.previousRootKey);
    if (prevRaw === null) {
      throw new Error(`RECOVERY_ERROR: Missing previousRootKey '${meta.previousRootKey}'`);
    }
    const prevBytes = utf8ByteLength(prevRaw);
    if (prevBytes > COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES) {
      throw new Error(`RECOVERY_ERROR: Previous root exceeds property limit (${prevBytes} > 29999)`);
    }
    try {
      previousMasterRoot = JSON.parse(prevRaw);
    } catch (e) {
      throw new Error(`RECOVERY_ERROR: Corrupted previous master root JSON: ${e}`);
    }
    if (previousMasterRoot.schemaVersion !== COW_CONSTANTS.SCHEMA_VERSION || previousMasterRoot.layout !== COW_CONSTANTS.LAYOUT_DISCRIMINATOR) {
      throw new Error("RECOVERY_ERROR: Invalid schemaVersion or layout in previous master root");
    }
    if (previousMasterRoot.pageKey && previousMasterRoot.pageKey !== meta.previousRootKey) {
      throw new Error(
        `RECOVERY_ERROR: Embedded pageKey mismatch in previous master root (expected '${meta.previousRootKey}', got '${previousMasterRoot.pageKey}')`
      );
    }
    if (previousMasterRoot.currentRootKey && previousMasterRoot.currentRootKey !== meta.previousRootKey) {
      throw new Error(
        `RECOVERY_ERROR: Embedded currentRootKey mismatch in previous master root (expected '${meta.previousRootKey}', got '${previousMasterRoot.currentRootKey}')`
      );
    }
    previousMasterRoot.pageKey = meta.previousRootKey;
  }
  return { meta, masterRoot, previousMasterRoot, phase: masterRoot.phase || meta.phase || "FINAL" };
}
function rollbackUnfinishedIntent(storagePort, recoveredIntent) {
  if (!recoveredIntent || recoveredIntent.state !== "INTENT_PENDING") {
    throw new Error("RECOVERY_ERROR: Can only roll back when in INTENT_PENDING state");
  }
  const prevRootKey = recoveredIntent.previousRootKey;
  if (!prevRootKey) {
    throw new Error("RECOVERY_ERROR: No previousRootKey found in intent metadata");
  }
  const prevRootRaw = storagePort.loadShard(prevRootKey);
  if (!prevRootRaw) {
    throw new Error(`RECOVERY_ERROR: Missing previous root '${prevRootKey}'`);
  }
  let prevRoot;
  try {
    prevRoot = JSON.parse(prevRootRaw);
  } catch (e) {
    throw new Error(`RECOVERY_ERROR: Corrupted previous master root JSON: ${e}`);
  }
  if (prevRoot.pageKey && prevRoot.pageKey !== prevRootKey) {
    throw new Error(
      `RECOVERY_ERROR: Embedded pageKey mismatch in previous master root (expected '${prevRootKey}', got '${prevRoot.pageKey}')`
    );
  }
  if (prevRoot.currentRootKey && prevRoot.currentRootKey !== prevRootKey) {
    throw new Error(
      `RECOVERY_ERROR: Embedded currentRootKey mismatch in previous master root (expected '${prevRootKey}', got '${prevRoot.currentRootKey}')`
    );
  }
  prevRoot.pageKey = prevRootKey;
  const rollbackMeta = {
    schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
    layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
    generation: prevRoot.generation,
    phase: prevRoot.phase || "FINAL",
    currentRootKey: prevRootKey,
    previousRootKey: null,
    rootChecksum: computeChecksum2(prevRootRaw),
    rootByteLength: utf8ByteLength(prevRootRaw)
  };
  storagePort.saveShard("econ_meta", JSON.stringify(rollbackMeta));
  return { meta: rollbackMeta, masterRoot: prevRoot };
}

// server-addons/economy/tools/qualification/cow/gateway.mjs
var GATEWAY_IMMUTABLE_TAG = Symbol.for("COW_GATEWAY_IMMUTABLE");
function isGatewayOwnedImmutable(obj) {
  if (!obj || typeof obj !== "object") return false;
  if (!Object.isFrozen(obj)) return false;
  return obj[GATEWAY_IMMUTABLE_TAG] === true;
}
function deepFreeze3(obj) {
  if (obj === null || typeof obj !== "object") {
    return obj;
  }
  if (obj[GATEWAY_IMMUTABLE_TAG]) {
    return obj;
  }
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (val !== null && typeof val === "object" && !Object.isFrozen(val)) {
      deepFreeze3(val);
    }
  }
  try {
    Object.defineProperty(obj, GATEWAY_IMMUTABLE_TAG, {
      value: true,
      enumerable: false,
      writable: false,
      configurable: false
    });
  } catch (_) {
  }
  Object.freeze(obj);
  return obj;
}
function resolveAuthoritativeRecord(gateway, prefix, key, candidate) {
  if (!candidate) return null;
  if (candidate.isSegmented) {
    const hydrated = gateway.getRecord(prefix, key);
    if (!hydrated) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Failed to resolve segmented record ${prefix}:${key}`);
    }
    return hydrated;
  }
  return candidate;
}
function assertMonetaryConservation(gateway, label = "") {
  const baseRoot = gateway.getActiveMasterRoot();
  if (!baseRoot) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: No active master root [${label}]`);
  }
  const root = gateway.activeDraft?.totals ? { ...baseRoot, ...gateway.activeDraft.totals } : baseRoot;
  if (COW_OPTIMIZATIONS.factorE && !(root.publicHeldCoins ?? 0) && !gateway.cache.get("econ_hold")?.size && !gateway.activeDraft?.dirtyRecords?.get("econ_hold")?.size && gateway.activeDraft && gateway.verifiedAggregates && gateway.verifiedAggregates.revision === baseRoot.generation) {
    const accMap2 = gateway.cache.get("econ_acc");
    const draftAccMap2 = gateway.activeDraft?.dirtyRecords?.get("econ_acc");
    let deltaC = 0;
    if (draftAccMap2 && draftAccMap2.size > 0) {
      for (const [accId, newAcc] of draftAccMap2.entries()) {
        const oldAcc = accMap2?.get(accId);
        const oldVal = oldAcc ? (oldAcc.coins ?? 0) + (oldAcc.pendingCoins ?? 0) : 0;
        const newVal = newAcc ? (newAcc.coins ?? 0) + (newAcc.pendingCoins ?? 0) : 0;
        if (newAcc) {
          if (!Number.isSafeInteger(newAcc.coins) || newAcc.coins < 0) {
            throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe coins in ${accId}: ${newAcc.coins} [${label}]`);
          }
          const pending = newAcc.pendingCoins ?? 0;
          if (!Number.isSafeInteger(pending) || pending < 0) {
            throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe pendingCoins in ${accId}: ${pending} [${label}]`);
          }
        }
        deltaC += newVal - oldVal;
      }
    }
    const jobMap2 = gateway.cache.get("econ_job");
    const draftJobMap2 = gateway.activeDraft?.dirtyRecords?.get("econ_job");
    let deltaJ = 0;
    if (draftJobMap2 && draftJobMap2.size > 0) {
      for (const [jobId, newJob] of draftJobMap2.entries()) {
        const oldJob = jobMap2?.get(jobId);
        let oldEsc = 0;
        if (oldJob && oldJob.status !== "CANCELLED" && oldJob.status !== "REFUNDED" && Array.isArray(oldJob.jobSlots)) {
          for (const s of oldJob.jobSlots) {
            if (s.status === "OPEN" || s.status === "FUNDED" || s.status === "ESCROWED") oldEsc += s.escrowCoins ?? 0;
          }
        }
        let newEsc = 0;
        if (newJob && newJob.status !== "CANCELLED" && newJob.status !== "REFUNDED" && Array.isArray(newJob.jobSlots)) {
          for (const s of newJob.jobSlots) {
            if (s.status === "OPEN" || s.status === "FUNDED" || s.status === "ESCROWED") newEsc += s.escrowCoins ?? 0;
          }
        }
        deltaJ += newEsc - oldEsc;
      }
    }
    const lotMap2 = gateway.cache.get("econ_lottery");
    const draftLotMap2 = gateway.activeDraft?.dirtyRecords?.get("econ_lottery");
    let deltaPot = 0;
    let deltaReserved = 0;
    let deltaClaims = 0;
    if (draftLotMap2 && draftLotMap2.size > 0) {
      for (const [lotId, newLot] of draftLotMap2.entries()) {
        const oldLot = lotMap2?.get(lotId);
        if (oldLot?.type === "ACTIVE_ROUND") {
          deltaPot -= oldLot.potCoins ?? 0;
          deltaReserved -= oldLot.reservedCoins ?? 0;
        } else if (oldLot?.type === "WINNER_CLAIM" && oldLot.status === "PROTECTED") {
          deltaClaims -= oldLot.prizeCoins ?? 0;
        }
        if (newLot?.type === "ACTIVE_ROUND") {
          deltaPot += newLot.potCoins ?? 0;
          deltaReserved += newLot.reservedCoins ?? 0;
        } else if (newLot?.type === "WINNER_CLAIM" && newLot.status === "PROTECTED") {
          deltaClaims += newLot.prizeCoins ?? 0;
        }
      }
    }
    const deltaL = deltaPot + deltaReserved + deltaClaims;
    const baseTotals = baseRoot;
    const baseB = (baseTotals.withdrawalBurnCoins ?? 0) + (baseTotals.marketTaxBurnCoins ?? 0) + (baseTotals.ticketBurnCoins ?? 0) + (baseTotals.otherFeeBurnCoins ?? 0);
    const rootB = (root.withdrawalBurnCoins ?? 0) + (root.marketTaxBurnCoins ?? 0) + (root.ticketBurnCoins ?? 0) + (root.otherFeeBurnCoins ?? 0);
    const deltaB = rootB - baseB;
    const deltaR = (root.reserveDiamonds ?? 0) - (baseTotals.reserveDiamonds ?? 0);
    const candC = gateway.verifiedAggregates.C + deltaC;
    const candJ = gateway.verifiedAggregates.J + deltaJ;
    const candL = gateway.verifiedAggregates.L + deltaL;
    const candB = gateway.verifiedAggregates.B + deltaB;
    const candR = gateway.verifiedAggregates.R + deltaR;
    if (!Number.isSafeInteger(candC) || candC < 0 || !Number.isSafeInteger(candJ) || candJ < 0 || !Number.isSafeInteger(candL) || candL < 0 || !Number.isSafeInteger(candB) || candB < 0 || !Number.isSafeInteger(candR) || candR < 0) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Non-safe integer in delta aggregates [${label}]`);
    }
    if (candJ !== (root.jobHeldCoins ?? 0)) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Job escrow mismatch [${label}]: actual funded job slots(${candJ}) !== root.jobHeldCoins(${root.jobHeldCoins ?? 0})`);
    }
    const rootPot = root.lotteryPotCoins ?? 0;
    const rootReserved = root.lotteryReservedCoins ?? 0;
    const rootClaims = root.lotteryClaimsCoins ?? 0;
    const expectedPot = (baseTotals.lotteryPotCoins ?? 0) + deltaPot;
    const expectedReserved = (baseTotals.lotteryReservedCoins ?? 0) + deltaReserved;
    const expectedClaims = (baseTotals.lotteryClaimsCoins ?? 0) + deltaClaims;
    if (rootPot !== expectedPot) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery pot mismatch [${label}]: record(${expectedPot}) !== root(${rootPot})`);
    }
    if (rootReserved !== expectedReserved) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery reserved mismatch [${label}]: record(${expectedReserved}) !== root(${rootReserved})`);
    }
    if (rootClaims !== expectedClaims) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery claims mismatch [${label}]: record(${expectedClaims}) !== root(${rootClaims})`);
    }
    const candTotal = candC + candJ + candL + candB;
    const candExpected = 10 * candR;
    if (candTotal !== candExpected) {
      throw new Error(`MONETARY_CONSERVATION_BROKEN [${label}]: C(${candC}) + J(${candJ}) + L(${candL}) + B(${candB}) = ${candTotal} !== 10 * R(${candR}) = ${candExpected}`);
    }
    return { C: candC, J: candJ, L: candL, B: candB, R: candR, totalLiabilities: candTotal };
  }
  let C = 0;
  const accMap = gateway.cache.get("econ_acc");
  const draftAccMap = gateway.activeDraft?.dirtyRecords?.get("econ_acc");
  if (!draftAccMap || draftAccMap.size === 0) {
    if (accMap) {
      for (const [accId, rawAcc] of accMap.entries()) {
        const acc = resolveAuthoritativeRecord(gateway, "econ_acc", accId, rawAcc);
        if (!acc) continue;
        if (!Number.isSafeInteger(acc.coins) || acc.coins < 0) {
          throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe coins in ${acc.accountId}: ${acc.coins} [${label}]`);
        }
        const pending = acc.pendingCoins ?? 0;
        if (!Number.isSafeInteger(pending) || pending < 0) {
          throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe pendingCoins in ${acc.accountId}: ${pending} [${label}]`);
        }
        C += acc.coins + pending;
      }
    }
  } else {
    const allAccountIds = /* @__PURE__ */ new Set();
    if (accMap) for (const k of accMap.keys()) allAccountIds.add(k);
    for (const k of draftAccMap.keys()) allAccountIds.add(k);
    for (const accId of allAccountIds) {
      const rawAcc = draftAccMap.has(accId) ? draftAccMap.get(accId) : accMap?.get(accId);
      const acc = resolveAuthoritativeRecord(gateway, "econ_acc", accId, rawAcc);
      if (!acc) continue;
      if (!Number.isSafeInteger(acc.coins) || acc.coins < 0) {
        throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe coins in ${acc.accountId}: ${acc.coins} [${label}]`);
      }
      const pending = acc.pendingCoins ?? 0;
      if (!Number.isSafeInteger(pending) || pending < 0) {
        throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe pendingCoins in ${acc.accountId}: ${pending} [${label}]`);
      }
      C += acc.coins + pending;
    }
  }
  if (!Number.isSafeInteger(C)) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: Non-safe integer total circulation C: ${C} [${label}]`);
  }
  let actualJobEscrow = 0;
  const jobMap = gateway.cache.get("econ_job");
  const draftJobMap = gateway.activeDraft?.dirtyRecords?.get("econ_job");
  if (jobMap && jobMap.size > 0 || draftJobMap && draftJobMap.size > 0) {
    if (!draftJobMap || draftJobMap.size === 0) {
      if (jobMap) {
        for (const [jobId, rawJob] of jobMap.entries()) {
          const job = resolveAuthoritativeRecord(gateway, "econ_job", jobId, rawJob);
          if (!job) continue;
          if (job.status !== "CANCELLED" && job.status !== "REFUNDED") {
            if (Array.isArray(job.jobSlots)) {
              for (const slot of job.jobSlots) {
                if (slot.status === "OPEN" || slot.status === "FUNDED" || slot.status === "ESCROWED") {
                  const esc = slot.escrowCoins ?? 0;
                  if (!Number.isSafeInteger(esc) || esc < 0) {
                    throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid escrowCoins in job ${job.jobId}: ${esc} [${label}]`);
                  }
                  actualJobEscrow += esc;
                }
              }
            }
          }
        }
      }
    } else {
      const allJobIds = /* @__PURE__ */ new Set();
      if (jobMap) for (const k of jobMap.keys()) allJobIds.add(k);
      for (const k of draftJobMap.keys()) allJobIds.add(k);
      for (const jobId of allJobIds) {
        const rawJob = draftJobMap.has(jobId) ? draftJobMap.get(jobId) : jobMap?.get(jobId);
        const job = resolveAuthoritativeRecord(gateway, "econ_job", jobId, rawJob);
        if (!job) continue;
        if (job.status !== "CANCELLED" && job.status !== "REFUNDED") {
          if (Array.isArray(job.jobSlots)) {
            for (const slot of job.jobSlots) {
              if (slot.status === "OPEN" || slot.status === "FUNDED" || slot.status === "ESCROWED") {
                const esc = slot.escrowCoins ?? 0;
                if (!Number.isSafeInteger(esc) || esc < 0) {
                  throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid escrowCoins in job ${job.jobId}: ${esc} [${label}]`);
                }
                actualJobEscrow += esc;
              }
            }
          }
        }
      }
    }
    const rootJobHeld = root.jobHeldCoins ?? 0;
    if (!Number.isSafeInteger(rootJobHeld) || rootJobHeld < 0) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid root.jobHeldCoins: ${rootJobHeld} [${label}]`);
    }
    if (actualJobEscrow !== rootJobHeld) {
      throw new Error(
        `MONETARY_CONSERVATION_ERROR: Job escrow mismatch [${label}]: actual funded job slots(${actualJobEscrow}) !== root.jobHeldCoins(${rootJobHeld})`
      );
    }
  }
  const J = root.jobHeldCoins ?? 0;
  const lotMap = gateway.cache.get("econ_lottery");
  const draftLotMap = gateway.activeDraft?.dirtyRecords?.get("econ_lottery");
  if (lotMap && lotMap.size > 0 || draftLotMap && draftLotMap.size > 0) {
    let recPot = 0;
    let recReserved = 0;
    let recClaims = 0;
    if (!draftLotMap || draftLotMap.size === 0) {
      if (lotMap) {
        for (const [recId, rawRec] of lotMap.entries()) {
          const rec = resolveAuthoritativeRecord(gateway, "econ_lottery", recId, rawRec);
          if (!rec) continue;
          if (rec.type === "ACTIVE_ROUND") {
            if (!Number.isSafeInteger(rec.potCoins ?? 0) || (rec.potCoins ?? 0) < 0 || !Number.isSafeInteger(rec.reservedCoins ?? 0) || (rec.reservedCoins ?? 0) < 0) throw new Error("MONETARY_CONSERVATION_ERROR: Invalid lottery record component");
            recPot += rec.potCoins ?? 0;
            recReserved += rec.reservedCoins ?? 0;
          } else if (rec.type === "WINNER_CLAIM" && rec.status === "PROTECTED") {
            const prize = rec.prizeCoins ?? 0;
            if (!Number.isSafeInteger(prize) || prize < 0) {
              throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid prizeCoins in claim ${rec.claimId}: ${prize} [${label}]`);
            }
            recClaims += prize;
          }
        }
      }
    } else {
      const allLotKeys = /* @__PURE__ */ new Set();
      if (lotMap) for (const k of lotMap.keys()) allLotKeys.add(k);
      for (const k of draftLotMap.keys()) allLotKeys.add(k);
      for (const lotKey of allLotKeys) {
        const rawRec = draftLotMap.has(lotKey) ? draftLotMap.get(lotKey) : lotMap?.get(lotKey);
        const rec = resolveAuthoritativeRecord(gateway, "econ_lottery", lotKey, rawRec);
        if (!rec) continue;
        if (rec.type === "ACTIVE_ROUND") {
          if (!Number.isSafeInteger(rec.potCoins ?? 0) || (rec.potCoins ?? 0) < 0 || !Number.isSafeInteger(rec.reservedCoins ?? 0) || (rec.reservedCoins ?? 0) < 0) throw new Error("MONETARY_CONSERVATION_ERROR: Invalid lottery record component");
          recPot += rec.potCoins ?? 0;
          recReserved += rec.reservedCoins ?? 0;
        } else if (rec.type === "WINNER_CLAIM" && rec.status === "PROTECTED") {
          const prize = rec.prizeCoins ?? 0;
          if (!Number.isSafeInteger(prize) || prize < 0) {
            throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid prizeCoins in claim ${rec.claimId}: ${prize} [${label}]`);
          }
          recClaims += prize;
        }
      }
    }
    const rootPot = root.lotteryPotCoins ?? 0;
    const rootReserved = root.lotteryReservedCoins ?? 0;
    const rootClaims = root.lotteryClaimsCoins ?? 0;
    if (recPot !== rootPot) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery pot mismatch [${label}]: record(${recPot}) !== root(${rootPot})`);
    }
    if (recReserved !== rootReserved) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery reserved mismatch [${label}]: record(${recReserved}) !== root(${rootReserved})`);
    }
    if (recClaims !== rootClaims) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery claims mismatch [${label}]: record(${recClaims}) !== root(${rootClaims})`);
    }
  }
  const pot = root.lotteryPotCoins ?? 0;
  const reserved = root.lotteryReservedCoins ?? 0;
  const claims = root.lotteryClaimsCoins ?? 0;
  if (!Number.isSafeInteger(pot) || !Number.isSafeInteger(reserved) || !Number.isSafeInteger(claims)) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: Non-safe integer lottery fields in root [${label}]`);
  }
  const L = pot + reserved + claims;
  if (pot < 0 || reserved < 0 || claims < 0 || !Number.isSafeInteger(root.jobHeldCoins ?? 0) || (root.jobHeldCoins ?? 0) < 0) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or invalid escrow component [${label}]`);
  }
  const wBurn = root.withdrawalBurnCoins ?? 0;
  const mBurn = root.marketTaxBurnCoins ?? 0;
  const tBurn = root.ticketBurnCoins ?? 0;
  const oBurn = root.otherFeeBurnCoins ?? 0;
  if (!Number.isSafeInteger(wBurn) || wBurn < 0 || !Number.isSafeInteger(mBurn) || mBurn < 0 || !Number.isSafeInteger(tBurn) || tBurn < 0 || !Number.isSafeInteger(oBurn) || oBurn < 0) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: Non-safe integer burn counters in root [${label}]`);
  }
  const B = wBurn + mBurn + tBurn + oBurn;
  const R = root.reserveDiamonds ?? 0;
  if (!Number.isSafeInteger(R) || R < 0) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: Non-safe integer reserveDiamonds in root: ${R} [${label}]`);
  }
  const holdMap = gateway.cache.get("econ_hold");
  const dirtyHolds = gateway.activeDraft?.dirtyRecords?.get("econ_hold");
  const holdKeys = /* @__PURE__ */ new Set([...holdMap?.keys() ?? [], ...dirtyHolds?.keys() ?? []]);
  let H = 0;
  for (const key of holdKeys) {
    const raw = dirtyHolds?.has(key) ? dirtyHolds.get(key) : holdMap?.get(key);
    const hold = resolveAuthoritativeRecord(gateway, "econ_hold", key, raw);
    if (!hold) continue;
    if (!["HELD", "SETTLED"].includes(hold.status) || !Number.isSafeInteger(hold.coins) || hold.coins < 0 || hold.status === "SETTLED" && hold.coins !== 0) throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid public hold ${key}`);
    if (hold.status === "HELD") H += hold.coins;
    if (!Number.isSafeInteger(H)) throw new Error("MONETARY_CONSERVATION_ERROR: Public hold total overflow");
  }
  if (H !== (root.publicHeldCoins ?? 0)) throw new Error("MONETARY_CONSERVATION_ERROR: Public holds mismatch");
  const totalLiabilities = C + J + L + H + B;
  const expectedTotal = 10 * R;
  if (![C, J, L, B, totalLiabilities, expectedTotal].every(Number.isSafeInteger)) throw new Error("MONETARY_CONSERVATION_ERROR: Total overflow");
  if (totalLiabilities !== expectedTotal) {
    throw new Error(
      `MONETARY_CONSERVATION_BROKEN [${label}]: C(${C}) + J(${J}) + L(${L}) + B(${B}) = ${totalLiabilities} !== 10 * R(${R}) = ${expectedTotal}`
    );
  }
  return { C, J, L, B, R, totalLiabilities };
}
var StorageGateway = class _StorageGateway {
  /**
   * @param {{
   *   loadShard: (k: string) => string | null,
   *   saveShard: (k: string, v: string) => void,
   *   deleteShard?: (k: string) => void,
   *   listShardKeys?: (prefix: string) => string[]
   * }} storagePort
   * @param {object} [options]
   */
  constructor(storagePort, options = {}) {
    this.storagePort = storagePort;
    this.fence = new ExecutionFence();
    this.keyAllocator = new MonotonicKeyAllocator(options.initialSeqHWM ?? 0);
    this.activeMeta = null;
    this.activeMasterRoot = null;
    this.previousMasterRoot = null;
    this.cache = /* @__PURE__ */ new Map();
    for (const prefix of CATEGORY_PREFIXES) {
      this.cache.set(prefix, /* @__PURE__ */ new Map());
    }
    this.activeDraft = null;
    this.verifiedAggregates = null;
  }
  _recomputeAggregates() {
    return measured("aggregate_rebuild", () => {
      let C = 0;
      const accMap = this.cache.get("econ_acc");
      if (accMap) {
        for (const [accId, rawAcc] of accMap.entries()) {
          const acc = resolveAuthoritativeRecord(this, "econ_acc", accId, rawAcc);
          if (!acc) continue;
          C += (acc.coins ?? 0) + (acc.pendingCoins ?? 0);
        }
      }
      let J = 0;
      const jobMap = this.cache.get("econ_job");
      if (jobMap) {
        for (const [jobId, rawJob] of jobMap.entries()) {
          const job = resolveAuthoritativeRecord(this, "econ_job", jobId, rawJob);
          if (!job || job.status === "CANCELLED" || job.status === "REFUNDED") continue;
          if (Array.isArray(job.jobSlots)) {
            for (const s of job.jobSlots) {
              if (s.status === "OPEN" || s.status === "FUNDED" || s.status === "ESCROWED") {
                J += s.escrowCoins ?? 0;
              }
            }
          }
        }
      }
      let L = 0;
      const lotMap = this.cache.get("econ_lottery");
      if (lotMap) {
        for (const [recId, rawLot] of lotMap.entries()) {
          const rec = resolveAuthoritativeRecord(this, "econ_lottery", recId, rawLot);
          if (!rec) continue;
          if (rec.type === "ACTIVE_ROUND") {
            if (!Number.isSafeInteger(rec.potCoins ?? 0) || (rec.potCoins ?? 0) < 0 || !Number.isSafeInteger(rec.reservedCoins ?? 0) || (rec.reservedCoins ?? 0) < 0) throw new Error("MONETARY_CONSERVATION_ERROR: Invalid lottery record component");
            L += (rec.potCoins ?? 0) + (rec.reservedCoins ?? 0);
          } else if (rec.type === "WINNER_CLAIM" && rec.status === "PROTECTED") {
            L += rec.prizeCoins ?? 0;
          }
        }
      }
      const totals = this.getTotals();
      const B = (totals.withdrawalBurnCoins ?? 0) + (totals.marketTaxBurnCoins ?? 0) + (totals.ticketBurnCoins ?? 0) + (totals.otherFeeBurnCoins ?? 0);
      const R = totals.reserveDiamonds ?? 0;
      const revision = this.activeMasterRoot?.generation ?? 0;
      this.verifiedAggregates = { revision, C, J, L, B, R };
      return this.verifiedAggregates;
    });
  }
  getFence() {
    return this.fence;
  }
  getKeyAllocator() {
    return this.keyAllocator;
  }
  getActiveMasterRoot() {
    return this.activeMasterRoot;
  }
  getPreviousMasterRoot() {
    return this.previousMasterRoot;
  }
  getActiveMeta() {
    return this.activeMeta;
  }
  assertConservation(label = "") {
    return assertMonetaryConservation(this, label);
  }
  /**
   * Initializes gateway from an existing master root and meta pointer,
   * warming up in-memory cache with deep-frozen records.
   * @param {object} masterRoot
   * @param {object} meta
   * @param {object | null} [previousMasterRoot=null]
   */
  initFromRoot(masterRoot, meta, previousMasterRoot = null) {
    this.fence.assertNotFenced();
    if (!masterRoot || typeof masterRoot !== "object") {
      throw new TypeError("STORAGE_ERROR: Invalid masterRoot provided to initFromRoot");
    }
    if (!meta || typeof meta !== "object") {
      throw new TypeError("STORAGE_ERROR: Invalid meta provided to initFromRoot");
    }
    if (meta.currentRootKey) {
      if (masterRoot.pageKey && masterRoot.pageKey !== meta.currentRootKey) {
        throw new Error(
          `STORAGE_ERROR: Master root pageKey mismatch (expected '${meta.currentRootKey}', got '${masterRoot.pageKey}')`
        );
      }
      if (masterRoot.currentRootKey && masterRoot.currentRootKey !== meta.currentRootKey) {
        throw new Error(
          `STORAGE_ERROR: Master root currentRootKey mismatch (expected '${meta.currentRootKey}', got '${masterRoot.currentRootKey}')`
        );
      }
      if (!Object.isFrozen(masterRoot) && masterRoot.pageKey !== meta.currentRootKey) {
        masterRoot.pageKey = meta.currentRootKey;
      }
    }
    if (previousMasterRoot && meta.previousRootKey) {
      if (previousMasterRoot.pageKey && previousMasterRoot.pageKey !== meta.previousRootKey) {
        throw new Error(
          `STORAGE_ERROR: Previous master root pageKey mismatch (expected '${meta.previousRootKey}', got '${previousMasterRoot.pageKey}')`
        );
      }
      if (previousMasterRoot.currentRootKey && previousMasterRoot.currentRootKey !== meta.previousRootKey) {
        throw new Error(
          `STORAGE_ERROR: Previous master root currentRootKey mismatch (expected '${meta.previousRootKey}', got '${previousMasterRoot.currentRootKey}')`
        );
      }
      if (!Object.isFrozen(previousMasterRoot) && previousMasterRoot.pageKey !== meta.previousRootKey) {
        previousMasterRoot.pageKey = meta.previousRootKey;
      }
    }
    this.activeMasterRoot = deepFreeze3(masterRoot);
    this.activeMeta = deepFreeze3(meta);
    this.previousMasterRoot = previousMasterRoot ? deepFreeze3(previousMasterRoot) : null;
    this.keyAllocator.advanceSeqHWM(masterRoot.seqHWM || 0);
    if (previousMasterRoot && previousMasterRoot.seqHWM) {
      this.keyAllocator.advanceSeqHWM(previousMasterRoot.seqHWM);
    }
    for (const prefix of CATEGORY_PREFIXES) {
      const catDesc = masterRoot.categoryRoots ? masterRoot.categoryRoots[prefix] : null;
      const catMap = /* @__PURE__ */ new Map();
      if (catDesc && catDesc.pageKey) {
        const rawEntries = scanAllEntriesInTree(this.storagePort, catDesc);
        for (const entry of rawEntries) {
          let record = entry.data;
          if (entry.isSegmented) {
            record = reassembleSegmentedRecord(entry, this.storagePort);
          }
          catMap.set(entry.key, deepFreeze3(record));
        }
      }
      this.cache.set(prefix, catMap);
    }
    if (!FOCUSED_OPTIMIZATIONS.enabled || COW_OPTIMIZATIONS.factorE) this._recomputeAggregates();
    else this.verifiedAggregates = null;
  }
  /**
   * Recovers gateway state from storagePort using authoritative econ_meta pointer.
   * Warms up in-memory cache and rehydrates active and previous master roots.
   * @returns {{ meta: object, masterRoot: object, previousMasterRoot: object | null } | null}
   */
  recover() {
    this.fence.assertNotFenced();
    const recovered = recoverPublicationState(this.storagePort);
    if (!recovered) {
      return null;
    }
    this.initFromRoot(recovered.masterRoot, recovered.meta, recovered.previousMasterRoot);
    return recovered;
  }
  /**
   * Static helper to create and recover a StorageGateway in one step.
   * @param {object} storagePort
   * @param {object} [options={}]
   * @returns {StorageGateway | null}
   */
  static recover(storagePort, options = {}) {
    const gw = new _StorageGateway(storagePort, options);
    const rec = gw.recover();
    if (!rec) return null;
    return gw;
  }
  /**
   * Initializes a fresh database with the provided initial dataset.
   * @param {number} generation
   * @param {Record<string, any[]>} initialCategories
   * @param {object} totals
   * @returns {{ meta: object, masterRoot: object }}
   */
  initFresh(generation, initialCategories, totals) {
    this.fence.assertNotFenced();
    const candidatePages = [];
    const categoryRoots = {};
    for (const prefix of CATEGORY_PREFIXES) {
      const records = initialCategories[prefix] || [];
      const treeEntries = [];
      for (const rec of records) {
        const recordKey = this._extractRecordKey(prefix, rec);
        const clonedRec = JSON.parse(JSON.stringify(rec));
        COW_COUNTERS.encodeCount++;
        const encodedPayload = JSON.stringify(clonedRec);
        const encodedBytes = utf8ByteLength(encodedPayload);
        if (encodedBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
          const { descriptor, segmentPages } = segmentRecord(
            recordKey,
            clonedRec,
            generation,
            this.keyAllocator,
            null,
            null,
            { encodedPayload, byteLength: encodedBytes }
          );
          for (const sp of segmentPages) candidatePages.push(sp);
          treeEntries.push(descriptor);
        } else {
          const entryObj = { key: recordKey, data: clonedRec };
          Object.defineProperty(entryObj, "_bytes", {
            value: 16 + jsonStringByteLength(recordKey) + encodedBytes,
            writable: false,
            enumerable: false,
            configurable: true
          });
          treeEntries.push(entryObj);
        }
      }
      const catDesc = buildTreeFromEntries(prefix, generation, treeEntries, this.keyAllocator, candidatePages);
      categoryRoots[prefix] = catDesc;
    }
    const seqHWM = this.keyAllocator.getSeqHWM();
    const masterRoot = {
      type: "master_root",
      schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
      layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
      generation,
      seqHWM,
      reserveDiamonds: totals.reserveDiamonds ?? 0,
      withdrawalBurnCoins: totals.withdrawalBurnCoins ?? 0,
      marketTaxBurnCoins: totals.marketTaxBurnCoins ?? 0,
      ticketBurnCoins: totals.ticketBurnCoins ?? 0,
      otherFeeBurnCoins: totals.otherFeeBurnCoins ?? 0,
      jobHeldCoins: totals.jobHeldCoins ?? 0,
      lotteryPotCoins: totals.lotteryPotCoins ?? 0,
      lotteryReservedCoins: totals.lotteryReservedCoins ?? 0,
      lotteryClaimsCoins: totals.lotteryClaimsCoins ?? 0,
      publicHeldCoins: totals.publicHeldCoins ?? 0,
      marketTaxSplitBit: totals.marketTaxSplitBit ?? 0,
      categoryRoots,
      timestamp: Date.now(),
      phase: "FINAL"
    };
    const encoded = createEncodedRoot(masterRoot, this.keyAllocator, generation);
    const pubResult = publishCandidateRoot(
      this.storagePort,
      encoded.candidate,
      encoded.rootKey,
      candidatePages,
      null,
      this.fence,
      { rootRaw: encoded.rootRaw, rootBytes: encoded.rootBytes, rootChecksum: encoded.rootChecksum }
    );
    if (pubResult.outcome !== PUBLICATION_OUTCOMES.COMMITTED) {
      throw new Error(`Failed to initialize fresh COW store: outcome ${pubResult.outcome}`);
    }
    this.initFromRoot(encoded.candidate, pubResult.meta);
    return { meta: this.activeMeta, masterRoot: this.activeMasterRoot };
  }
  /**
   * Incremental async boot builder that publishes pages in tick-metered batches,
   * yielding only outside transactions and fencing execution until verified and complete.
   * Eliminates Bedrock script watchdog timeouts for 256 accounts.
   *
   * @param {number} generation
   * @param {Record<string, any[]>} initialCategories
   * @param {object} totals
   * @param {object} [options]
   * @param {(ticks: number) => Promise<void>} [options.sleepTicks]
   * @param {(progress: object) => void} [options.onProgress]
   * @param {number} [options.publishBatchSize=16]
   * @returns {Promise<{ meta: object, masterRoot: object }>}
   */
  async initFreshChunked(generation, initialCategories, totals, options = {}) {
    this.fence.fence("BOOTSTRAP_IN_PROGRESS");
    const sleepFn = options.sleepTicks || (async () => {
    });
    const progressFn = options.onProgress || (() => {
    });
    const batchSize = options.publishBatchSize || 16;
    const categoryRoots = {};
    progressFn({ event: "boot_builder_start", generation });
    for (const prefix of CATEGORY_PREFIXES) {
      const records = initialCategories[prefix] || [];
      const treeEntries = [];
      const stagedSegmentPages = [];
      for (let rIdx = 0; rIdx < records.length; rIdx++) {
        const rec = records[rIdx];
        const recordKey = this._extractRecordKey(prefix, rec);
        const clonedRec = JSON.parse(JSON.stringify(rec));
        COW_COUNTERS.encodeCount++;
        const encodedPayload = JSON.stringify(clonedRec);
        const encodedBytes = utf8ByteLength(encodedPayload);
        if (encodedBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
          const { descriptor, segmentPages } = segmentRecord(
            recordKey,
            clonedRec,
            generation,
            this.keyAllocator,
            null,
            null,
            { encodedPayload, byteLength: encodedBytes }
          );
          Object.defineProperty(descriptor, "_fullRecord", {
            value: clonedRec,
            writable: false,
            enumerable: false,
            configurable: true
          });
          for (const sp of segmentPages) stagedSegmentPages.push(sp);
          treeEntries.push(descriptor);
        } else {
          const entryObj = { key: recordKey, data: clonedRec };
          Object.defineProperty(entryObj, "_bytes", {
            value: 16 + jsonStringByteLength(recordKey) + encodedBytes,
            writable: false,
            enumerable: false,
            configurable: true
          });
          treeEntries.push(entryObj);
        }
        if (records.length > 50 && (rIdx + 1) % 50 === 0) {
          await sleepFn(1);
        }
      }
      const catMap = this.cache.get(prefix);
      catMap.clear();
      const catDesc = await buildTreeFromEntriesChunked(
        prefix,
        generation,
        treeEntries,
        this.keyAllocator,
        this.storagePort,
        {
          sleepTicks: sleepFn,
          onProgress: progressFn,
          batchSize,
          hydrateCache: catMap,
          stagedSegmentPages
        }
      );
      categoryRoots[prefix] = catDesc;
      await sleepFn(1);
    }
    const seqHWM = this.keyAllocator.getSeqHWM();
    const masterRoot = {
      type: "master_root",
      schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
      layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
      generation,
      seqHWM,
      reserveDiamonds: totals.reserveDiamonds ?? 0,
      withdrawalBurnCoins: totals.withdrawalBurnCoins ?? 0,
      marketTaxBurnCoins: totals.marketTaxBurnCoins ?? 0,
      ticketBurnCoins: totals.ticketBurnCoins ?? 0,
      otherFeeBurnCoins: totals.otherFeeBurnCoins ?? 0,
      jobHeldCoins: totals.jobHeldCoins ?? 0,
      lotteryPotCoins: totals.lotteryPotCoins ?? 0,
      lotteryReservedCoins: totals.lotteryReservedCoins ?? 0,
      lotteryClaimsCoins: totals.lotteryClaimsCoins ?? 0,
      publicHeldCoins: totals.publicHeldCoins ?? 0,
      marketTaxSplitBit: totals.marketTaxSplitBit ?? 0,
      categoryRoots,
      timestamp: Date.now(),
      phase: "FINAL"
    };
    const encoded = createEncodedRoot(masterRoot, this.keyAllocator, generation);
    this.fence.clearFence();
    const pubResult = publishCandidateRoot(
      this.storagePort,
      encoded.candidate,
      encoded.rootKey,
      [],
      // candidatePages already written and verified
      null,
      this.fence,
      { rootRaw: encoded.rootRaw, rootBytes: encoded.rootBytes, rootChecksum: encoded.rootChecksum }
    );
    if (pubResult.outcome !== PUBLICATION_OUTCOMES.COMMITTED) {
      this.fence.fence(`BOOTSTRAP_FAILED: outcome ${pubResult.outcome}`);
      throw new Error(`Failed to initialize fresh chunked COW store: outcome ${pubResult.outcome}`);
    }
    this.activeMasterRoot = deepFreeze3(encoded.candidate);
    this.activeMeta = deepFreeze3(pubResult.meta);
    this.keyAllocator.advanceSeqHWM(encoded.candidate.seqHWM || 0);
    if (!FOCUSED_OPTIMIZATIONS.enabled || COW_OPTIMIZATIONS.factorE) this._recomputeAggregates();
    else this.verifiedAggregates = null;
    this.fence.clearFence();
    progressFn({ event: "boot_builder_complete", rootKey: encoded.rootKey, generation });
    return { meta: this.activeMeta, masterRoot: this.activeMasterRoot };
  }
  _extractRecordKey(prefix, record) {
    if (!record || typeof record !== "object") {
      throw new TypeError(`Cannot extract key from invalid record in ${prefix}`);
    }
    let key = null;
    switch (prefix) {
      case "econ_acc":
        key = record.accountId;
        break;
      case "econ_stl":
        key = record.stallId;
        break;
      case "econ_lot":
        key = record.lotId;
        break;
      case "econ_rec":
        key = record.recoveryId;
        break;
      case "econ_op":
        key = record.opId;
        break;
      case "econ_job":
        key = record.jobId;
        break;
      case "econ_hold":
        key = record.holdId;
        break;
      case "econ_tpl":
        key = record.templateId;
        break;
      case "econ_sale":
        key = record.saleId || record.receiptId;
        break;
      case "econ_ret":
        key = record.manifestId;
        break;
      case "econ_lottery":
        key = record.ticketId || record.claimId || (record.roundId !== void 0 ? `round_${record.roundId}` : null) || record.entityKey || record.id || record.key;
        break;
      default:
        key = record.id || record.key;
        break;
    }
    if (!key || typeof key !== "string") {
      throw new TypeError(`Record in ${prefix} missing required unique identifier string key: ${JSON.stringify(record).slice(0, 80)}`);
    }
    return key;
  }
  /**
   * Retrieves a record by category and key (returns deep-frozen cached object).
   * Falls back to verified lookup from storage tree on cache miss, preventing
   * a cold or partial cache from silently returning null for an existing account.
   * @param {string} prefix
   * @param {string} key
   * @returns {any | null}
   */
  getRecord(prefix, key) {
    if (this.activeDraft) {
      if (this.activeDraft.dirtyRecords.has(prefix)) {
        const draftCat = this.activeDraft.dirtyRecords.get(prefix);
        if (draftCat.has(key)) {
          return draftCat.get(key);
        }
      }
      if (this.activeDraft.intentRecords.has(prefix)) {
        const intentCat = this.activeDraft.intentRecords.get(prefix);
        if (intentCat.has(key)) {
          return intentCat.get(key);
        }
      }
    }
    const catMap = this.cache.get(prefix);
    if (catMap && catMap.has(key)) {
      let cached = catMap.get(key);
      if (cached && cached.isSegmented) {
        cached = deepFreeze3(reassembleSegmentedRecord(cached, this.storagePort));
        catMap.set(key, cached);
      }
      return cached;
    }
    const root = this.activeDraft?.intentRoot || this.activeMasterRoot;
    if (root && root.categoryRoots && root.categoryRoots[prefix]) {
      const catDesc = root.categoryRoots[prefix];
      const entry = lookupRecordInTree(this.storagePort, catDesc, key);
      if (entry) {
        let record = entry.data;
        if (entry.isSegmented) {
          record = reassembleSegmentedRecord(entry, this.storagePort);
        }
        const frozen = deepFreeze3(record);
        if (catMap) {
          catMap.set(key, frozen);
        }
        return frozen;
      }
    }
    return null;
  }
  getAccount(accountId) {
    return this.getRecord("econ_acc", accountId);
  }
  getStall(stallId) {
    return this.getRecord("econ_stl", stallId);
  }
  getLot(lotId) {
    return this.getRecord("econ_lot", lotId);
  }
  getJob(jobId) {
    return this.getRecord("econ_job", jobId);
  }
  getSale(saleId) {
    return this.getRecord("econ_sale", saleId);
  }
  getTotals() {
    const root = this.activeDraft?.totals || this.activeMasterRoot;
    if (!root) {
      return {
        reserveDiamonds: 0,
        withdrawalBurnCoins: 0,
        marketTaxBurnCoins: 0,
        ticketBurnCoins: 0,
        otherFeeBurnCoins: 0,
        jobHeldCoins: 0,
        lotteryPotCoins: 0,
        lotteryReservedCoins: 0,
        lotteryClaimsCoins: 0,
        publicHeldCoins: 0,
        marketTaxSplitBit: 0
      };
    }
    return {
      reserveDiamonds: root.reserveDiamonds,
      withdrawalBurnCoins: root.withdrawalBurnCoins,
      marketTaxBurnCoins: root.marketTaxBurnCoins,
      ticketBurnCoins: root.ticketBurnCoins,
      otherFeeBurnCoins: root.otherFeeBurnCoins,
      jobHeldCoins: root.jobHeldCoins,
      lotteryPotCoins: root.lotteryPotCoins,
      lotteryReservedCoins: root.lotteryReservedCoins,
      lotteryClaimsCoins: root.lotteryClaimsCoins,
      publicHeldCoins: root.publicHeldCoins ?? 0,
      marketTaxSplitBit: root.marketTaxSplitBit
    };
  }
  /**
   * Begins an isolated per-transaction dirty draft with distinct monotonic generations
   * for INTENT and FINAL commits.
   * @param {number} genIntent
   * @param {number} [genFinal]
   */
  beginTransactionDraft(genIntent, genFinal) {
    this.fence.assertNotFenced();
    if (this.activeDraft) {
      throw new Error("STORAGE_ERROR: Cannot begin transaction draft; transaction already active");
    }
    const intentGen = Number.isSafeInteger(genIntent) ? genIntent : 1;
    const finalGen = Number.isSafeInteger(genFinal) ? genFinal : intentGen + 1;
    if (finalGen <= intentGen) {
      throw new Error(`STORAGE_ERROR: genFinal (${finalGen}) must be strictly greater than genIntent (${intentGen})`);
    }
    this.activeDraft = {
      genIntent: intentGen,
      genFinal: finalGen,
      dirtyRecords: /* @__PURE__ */ new Map(),
      // Staged for FINAL
      intentRecords: /* @__PURE__ */ new Map(),
      // Staged for INTENT (e.g. econ_op intent journal)
      preEncoded: /* @__PURE__ */ new Map(),
      // Cached { raw, byteLength } for staged records
      totals: { ...this.getTotals() },
      // Final totals
      intentTotals: { ...this.getTotals() },
      // Intent totals (unchanged balances)
      intentCommitted: false,
      intentRoot: null,
      intentRootKey: null,
      intentPages: []
    };
  }
  /**
   * Stages a mutation specifically for the INTENT commit (e.g. econ_op intent journal).
   * External input is cloned and deep-frozen to guarantee alias immutability.
   * @param {string} prefix
   * @param {string} key
   * @param {any | null} record
   */
  stageIntentRecord(prefix, key, record) {
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft");
    }
    if (!this.activeDraft.intentRecords.has(prefix)) {
      this.activeDraft.intentRecords.set(prefix, /* @__PURE__ */ new Map());
    }
    if (record === null) {
      this.activeDraft.intentRecords.get(prefix).set(key, null);
      this.activeDraft.preEncoded?.delete(`intent:${prefix}:${key}`);
      return;
    }
    COW_COUNTERS.encodeCount++;
    const raw = JSON.stringify(record);
    const byteLength = utf8ByteLength(raw);
    let cloned;
    if (COW_OPTIMIZATIONS.factorB && isGatewayOwnedImmutable(record)) {
      cloned = record;
    } else {
      cloned = deepFreeze3(JSON.parse(raw));
    }
    this.activeDraft.intentRecords.get(prefix).set(key, cloned);
    this.activeDraft.preEncoded?.set(`intent:${prefix}:${key}`, { raw, byteLength });
  }
  /**
   * Updates monetary totals for the INTENT commit (e.g. pending liabilities).
   * @param {Partial<object>} totalsDelta
   */
  stageIntentTotals(totalsDelta) {
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft");
    }
    Object.assign(this.activeDraft.intentTotals, totalsDelta);
  }
  /**
   * Stages a mutation in the active draft context for FINAL commit.
   * External input is cloned and deep-frozen to guarantee alias immutability.
   * @param {string} prefix
   * @param {string} key
   * @param {any | null} record
   */
  stageRecord(prefix, key, record) {
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft");
    }
    if (!this.activeDraft.dirtyRecords.has(prefix)) {
      this.activeDraft.dirtyRecords.set(prefix, /* @__PURE__ */ new Map());
    }
    if (record === null) {
      this.activeDraft.dirtyRecords.get(prefix).set(key, null);
      this.activeDraft.preEncoded?.delete(`final:${prefix}:${key}`);
      return;
    }
    COW_COUNTERS.encodeCount++;
    const raw = JSON.stringify(record);
    const byteLength = utf8ByteLength(raw);
    let cloned;
    if (COW_OPTIMIZATIONS.factorB && isGatewayOwnedImmutable(record)) {
      cloned = record;
    } else {
      cloned = deepFreeze3(JSON.parse(raw));
    }
    this.activeDraft.dirtyRecords.get(prefix).set(key, cloned);
    this.activeDraft.preEncoded?.set(`final:${prefix}:${key}`, { raw, byteLength });
  }
  /**
   * Updates monetary / balance conservation totals in draft for FINAL commit.
   * @param {Partial<object>} totalsDelta
   */
  stageTotals(totalsDelta) {
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft");
    }
    Object.assign(this.activeDraft.totals, totalsDelta);
  }
  /**
   * Synchronous Commit 1 (INTENT Generation Commit):
   * Copies changed paths for dirty intent records (e.g. op journal), builds candidate intent master root,
   * writes child pages, and publishes stable pointer econ_meta LAST with verified 3-way readback.
   * Balances remain unchanged (no half-applied financial effects).
   * @param {object} [options]
   * @returns {{ outcome: string, writtenKeys: string[], intentRootKey: string, meta?: object, timing?: object }}
   */
  commitIntent(options = {}) {
    this.fence.assertNotFenced();
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft to commit intent");
    }
    if (this.activeDraft.intentCommitted) {
      throw new Error("STORAGE_ERROR: Intent already committed for current draft");
    }
    const detailedTiming = options && options.detailedTiming === false ? false : true;
    const now2 = options && options.now ? options.now : getMonotonicNow;
    function safeNow() {
      try {
        const v = now2();
        return typeof v === "number" ? v : 0;
      } catch (_) {
        return 0;
      }
    }
    const tCommitStart = safeNow();
    let totalSegMs = 0;
    const generation = this.activeDraft.genIntent;
    const candidatePages = [];
    const baseCategoryRoots = this.activeMasterRoot?.categoryRoots || {};
    const intentCategoryRoots = { ...baseCategoryRoots };
    const intentMapToApply = new Map(this.activeDraft.intentRecords);
    if (intentMapToApply.size === 0 && this.activeDraft.dirtyRecords.has("econ_op")) {
      intentMapToApply.set("econ_op", this.activeDraft.dirtyRecords.get("econ_op"));
    }
    const treeTiming = detailedTiming ? { pathcopyMs: 0, serializeHashMs: 0, treeMs: 0, now: now2 } : null;
    const tTreeStart = detailedTiming ? safeNow() : 0;
    for (const [prefix, dirtyMap] of intentMapToApply.entries()) {
      if (dirtyMap.size === 0) continue;
      const currentCatDesc = intentCategoryRoots[prefix] || null;
      const formattedDirty = /* @__PURE__ */ new Map();
      for (const [key, rec] of dirtyMap.entries()) {
        if (rec === null) {
          formattedDirty.set(key, null);
        } else {
          const tSegSingleStart = detailedTiming ? safeNow() : 0;
          const cached = this.activeDraft?.preEncoded?.get(`intent:${prefix}:${key}`);
          let encodedPayload;
          let encodedBytes;
          if (cached && typeof cached.raw === "string") {
            encodedPayload = cached.raw;
            encodedBytes = cached.byteLength;
          } else {
            COW_COUNTERS.encodeCount++;
            encodedPayload = JSON.stringify(rec);
            encodedBytes = utf8ByteLength(encodedPayload);
          }
          if (encodedBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
            let existingDescriptor = null;
            if (currentCatDesc) {
              const existingEntry = lookupRecordInTree(this.storagePort, currentCatDesc, key);
              if (existingEntry && existingEntry.isSegmented) {
                existingDescriptor = existingEntry;
              }
            }
            const { descriptor, segmentPages } = segmentRecord(
              key,
              rec,
              generation,
              this.keyAllocator,
              existingDescriptor,
              this.storagePort,
              { encodedPayload, byteLength: encodedBytes }
            );
            if (detailedTiming) totalSegMs += Math.max(0, safeNow() - tSegSingleStart);
            for (const sp of segmentPages) candidatePages.push(sp);
            formattedDirty.set(key, descriptor);
          } else {
            const entryObj = { key, data: rec };
            Object.defineProperty(entryObj, "_bytes", {
              value: 16 + jsonStringByteLength(key) + encodedBytes,
              writable: false,
              enumerable: false,
              configurable: true
            });
            formattedDirty.set(key, entryObj);
          }
        }
      }
      const updatedDesc = applyTreeMutations(
        prefix,
        generation,
        currentCatDesc,
        formattedDirty,
        this.storagePort,
        this.keyAllocator,
        candidatePages,
        { timing: treeTiming, now: now2 }
      );
      intentCategoryRoots[prefix] = updatedDesc;
    }
    const treeMs = detailedTiming ? Math.max(0, safeNow() - tTreeStart) : 0;
    const seqHWM = this.keyAllocator.getSeqHWM();
    const intentMasterRoot = {
      type: "master_root",
      schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
      layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
      generation,
      seqHWM,
      ...this.activeDraft.intentTotals,
      categoryRoots: intentCategoryRoots,
      timestamp: Date.now(),
      phase: "INTENT"
    };
    const tRootSerStart = detailedTiming ? safeNow() : 0;
    const encoded = createEncodedRoot(intentMasterRoot, this.keyAllocator, generation);
    const intentRootKey = encoded.rootKey;
    const intentRaw = encoded.rootRaw;
    const intentBytes = encoded.rootBytes;
    const intentChecksum = encoded.rootChecksum;
    const rootSerializeHashMs = detailedTiming ? Math.max(0, safeNow() - tRootSerStart) : 0;
    const pubResult = publishCandidateRoot(
      this.storagePort,
      encoded.candidate,
      intentRootKey,
      candidatePages,
      this.activeMeta,
      this.fence,
      { ...options, rootRaw: intentRaw, rootBytes: intentBytes, rootChecksum: intentChecksum }
    );
    const pagePublishReadbackMs = pubResult.timing?.pagePublishReadbackMs ?? 0;
    const rootPublishReadbackMs = pubResult.timing?.rootPublishReadbackMs ?? 0;
    const metaPublishReadbackMs = pubResult.timing?.metaPublishReadbackMs ?? 0;
    const totalPublishMs = pubResult.timing?.totalPublishMs ?? pagePublishReadbackMs + rootPublishReadbackMs + metaPublishReadbackMs;
    let cachePromotionMs = 0;
    if (pubResult.outcome === PUBLICATION_OUTCOMES.COMMITTED) {
      const tCacheStart = safeNow();
      for (const page of candidatePages) {
        const nodeToCache = page.node || null;
        if (nodeToCache && (nodeToCache.type === "cow_leaf" || nodeToCache.type === "cow_index")) {
          cacheVerifiedPage(this.storagePort, page.key, nodeToCache, page.checksum);
        } else {
          try {
            const parsed = JSON.parse(page.raw);
            if (parsed && (parsed.type === "cow_leaf" || parsed.type === "cow_index")) {
              cacheVerifiedPage(this.storagePort, page.key, parsed, page.checksum);
            }
          } catch (_) {
          }
        }
      }
      this.previousMasterRoot = this.activeMasterRoot;
      this.activeMasterRoot = deepFreeze3(intentMasterRoot);
      this.activeMeta = deepFreeze3(pubResult.meta);
      this.activeDraft.intentCommitted = true;
      this.activeDraft.intentRoot = intentMasterRoot;
      this.activeDraft.intentRootKey = intentRootKey;
      this.activeDraft.intentPages = candidatePages;
      cachePromotionMs = Math.max(0, safeNow() - tCacheStart);
      const totalCommitMs2 = Math.max(0, safeNow() - tCommitStart);
      const segmentationMs2 = totalSegMs;
      const accountedMs2 = treeMs + segmentationMs2 + rootSerializeHashMs + totalPublishMs + cachePromotionMs;
      const residualMs2 = Math.max(0, totalCommitMs2 - accountedMs2);
      const timing2 = {
        totalCommitMs: totalCommitMs2,
        treeMs,
        pathcopyMs: treeTiming?.pathcopyMs ?? 0,
        serializeHashMs: treeTiming?.serializeHashMs ?? 0,
        segmentationMs: segmentationMs2,
        rootSerializeHashMs,
        pagePublishReadbackMs,
        rootPublishReadbackMs,
        metaPublishReadbackMs,
        totalPublishMs,
        cachePromotionMs,
        residualMs: residualMs2
      };
      return {
        outcome: PUBLICATION_OUTCOMES.COMMITTED,
        writtenKeys: pubResult.writtenKeys,
        intentRootKey,
        meta: this.activeMeta,
        timing: timing2
      };
    }
    const totalCommitMs = Math.max(0, safeNow() - tCommitStart);
    const segmentationMs = totalSegMs;
    const accountedMs = treeMs + segmentationMs + rootSerializeHashMs + totalPublishMs;
    const residualMs = Math.max(0, totalCommitMs - accountedMs);
    const timing = {
      totalCommitMs,
      treeMs,
      pathcopyMs: treeTiming?.pathcopyMs ?? 0,
      serializeHashMs: treeTiming?.serializeHashMs ?? 0,
      segmentationMs,
      rootSerializeHashMs,
      pagePublishReadbackMs,
      rootPublishReadbackMs,
      metaPublishReadbackMs,
      totalPublishMs,
      cachePromotionMs: 0,
      residualMs
    };
    const outcome = pubResult.outcome;
    return {
      outcome,
      writtenKeys: pubResult.writtenKeys,
      intentRootKey,
      meta: this.activeMeta,
      timing
    };
  }
  /**
   * Synchronous Commit 2 (FINAL Generation Commit):
   * Copies changed final paths, builds candidate final master root, publishes child pages,
   * and updates stable pointer econ_meta LAST with verified 3-way readback.
   * @param {object} [options]
   * @returns {{ outcome: string, writtenKeys: string[], finalRootKey: string, meta: object, timing?: object }}
   */
  commitFinal(options = {}) {
    this.fence.assertNotFenced();
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft to commit final");
    }
    if (!this.activeDraft.intentCommitted) {
      throw new Error("STORAGE_ERROR: Cannot commit final before intent is committed");
    }
    const detailedTiming = options && options.detailedTiming === false ? false : true;
    const now2 = options && options.now ? options.now : getMonotonicNow;
    function safeNow() {
      try {
        const v = now2();
        return typeof v === "number" ? v : 0;
      } catch (_) {
        return 0;
      }
    }
    const tCommitStart = safeNow();
    let totalSegMs = 0;
    const treeTiming = detailedTiming ? { pathcopyMs: 0, serializeHashMs: 0, treeMs: 0, now: now2 } : null;
    const tTreeStart = detailedTiming ? safeNow() : 0;
    const generation = this.activeDraft.genFinal;
    const candidatePages = [];
    const baseCategoryRoots = this.activeDraft.intentRoot?.categoryRoots || this.activeMasterRoot?.categoryRoots || {};
    const finalCategoryRoots = { ...baseCategoryRoots };
    for (const [prefix, dirtyMap] of this.activeDraft.dirtyRecords.entries()) {
      if (dirtyMap.size === 0) continue;
      const currentCatDesc = finalCategoryRoots[prefix] || null;
      const formattedDirty = /* @__PURE__ */ new Map();
      for (const [key, rec] of dirtyMap.entries()) {
        if (rec === null) {
          formattedDirty.set(key, null);
        } else {
          const tSegSingleStart = detailedTiming ? safeNow() : 0;
          const cached = this.activeDraft?.preEncoded?.get(`final:${prefix}:${key}`);
          let encodedPayload;
          let encodedBytes;
          if (cached && typeof cached.raw === "string") {
            encodedPayload = cached.raw;
            encodedBytes = cached.byteLength;
          } else {
            COW_COUNTERS.encodeCount++;
            encodedPayload = JSON.stringify(rec);
            encodedBytes = utf8ByteLength(encodedPayload);
          }
          if (encodedBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
            let existingDescriptor = null;
            if (currentCatDesc) {
              const existingEntry = lookupRecordInTree(this.storagePort, currentCatDesc, key);
              if (existingEntry && existingEntry.isSegmented) {
                existingDescriptor = existingEntry;
              }
            }
            const { descriptor, segmentPages } = segmentRecord(
              key,
              rec,
              generation,
              this.keyAllocator,
              existingDescriptor,
              this.storagePort,
              { encodedPayload, byteLength: encodedBytes }
            );
            if (detailedTiming) totalSegMs += Math.max(0, safeNow() - tSegSingleStart);
            for (const sp of segmentPages) candidatePages.push(sp);
            formattedDirty.set(key, descriptor);
          } else {
            const entryObj = { key, data: rec };
            Object.defineProperty(entryObj, "_bytes", {
              value: 16 + jsonStringByteLength(key) + encodedBytes,
              writable: false,
              enumerable: false,
              configurable: true
            });
            formattedDirty.set(key, entryObj);
          }
        }
      }
      const updatedDesc = applyTreeMutations(
        prefix,
        generation,
        currentCatDesc,
        formattedDirty,
        this.storagePort,
        this.keyAllocator,
        candidatePages,
        { timing: treeTiming, now: now2 }
      );
      finalCategoryRoots[prefix] = updatedDesc;
    }
    const treeMs = detailedTiming ? Math.max(0, safeNow() - tTreeStart) : 0;
    const seqHWM = this.keyAllocator.getSeqHWM();
    const finalMasterRoot = {
      type: "master_root",
      schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
      layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
      generation,
      seqHWM,
      ...this.activeDraft.totals,
      categoryRoots: finalCategoryRoots,
      timestamp: Date.now(),
      phase: "FINAL"
    };
    const tRootSerStart = detailedTiming ? safeNow() : 0;
    const encoded = createEncodedRoot(finalMasterRoot, this.keyAllocator, generation);
    const finalRootKey = encoded.rootKey;
    const finalRaw = encoded.rootRaw;
    const finalBytes = encoded.rootBytes;
    const finalChecksum = encoded.rootChecksum;
    const rootSerializeHashMs = detailedTiming ? Math.max(0, safeNow() - tRootSerStart) : 0;
    const pubResult = publishCandidateRoot(
      this.storagePort,
      encoded.candidate,
      finalRootKey,
      candidatePages,
      this.activeMeta,
      this.fence,
      { ...options, rootRaw: finalRaw, rootBytes: finalBytes, rootChecksum: finalChecksum }
    );
    const pagePublishReadbackMs = pubResult.timing?.pagePublishReadbackMs ?? 0;
    const rootPublishReadbackMs = pubResult.timing?.rootPublishReadbackMs ?? 0;
    const metaPublishReadbackMs = pubResult.timing?.metaPublishReadbackMs ?? 0;
    const totalPublishMs = pubResult.timing?.totalPublishMs ?? pagePublishReadbackMs + rootPublishReadbackMs + metaPublishReadbackMs;
    let cachePromotionMs = 0;
    if (pubResult.outcome === PUBLICATION_OUTCOMES.COMMITTED) {
      const tCacheStart = safeNow();
      for (const page of candidatePages) {
        const nodeToCache = page.node || null;
        if (nodeToCache && (nodeToCache.type === "cow_leaf" || nodeToCache.type === "cow_index")) {
          cacheVerifiedPage(this.storagePort, page.key, nodeToCache, page.checksum);
        } else {
          try {
            const parsed = JSON.parse(page.raw);
            if (parsed && (parsed.type === "cow_leaf" || parsed.type === "cow_index")) {
              cacheVerifiedPage(this.storagePort, page.key, parsed, page.checksum);
            }
          } catch (_) {
          }
        }
      }
      for (const [prefix, dirtyMap] of this.activeDraft.dirtyRecords.entries()) {
        const catMap = this.cache.get(prefix);
        if (catMap) {
          for (const [key, rec] of dirtyMap.entries()) {
            if (rec === null) {
              catMap.delete(key);
            } else {
              catMap.set(key, deepFreeze3(rec));
            }
          }
        }
      }
      this.previousMasterRoot = this.activeMasterRoot;
      this.activeMasterRoot = deepFreeze3(finalMasterRoot);
      this.activeMeta = deepFreeze3(pubResult.meta);
      this.activeDraft = null;
      if (FOCUSED_OPTIMIZATIONS.enabled && !COW_OPTIMIZATIONS.factorE) {
        this.verifiedAggregates = null;
      } else if (this.verifiedAggregates) {
        this._recomputeAggregates();
      }
      cachePromotionMs = Math.max(0, safeNow() - tCacheStart);
      const totalCommitMs2 = Math.max(0, safeNow() - tCommitStart);
      const segmentationMs2 = totalSegMs;
      const accountedMs2 = treeMs + segmentationMs2 + rootSerializeHashMs + totalPublishMs + cachePromotionMs;
      const residualMs2 = Math.max(0, totalCommitMs2 - accountedMs2);
      const timing2 = {
        totalCommitMs: totalCommitMs2,
        treeMs,
        pathcopyMs: treeTiming?.pathcopyMs ?? 0,
        serializeHashMs: treeTiming?.serializeHashMs ?? 0,
        segmentationMs: segmentationMs2,
        rootSerializeHashMs,
        pagePublishReadbackMs,
        rootPublishReadbackMs,
        metaPublishReadbackMs,
        totalPublishMs,
        cachePromotionMs,
        residualMs: residualMs2
      };
      return {
        outcome: PUBLICATION_OUTCOMES.COMMITTED,
        writtenKeys: pubResult.writtenKeys,
        finalRootKey,
        meta: this.activeMeta,
        timing: timing2
      };
    }
    const totalCommitMs = Math.max(0, safeNow() - tCommitStart);
    const segmentationMs = totalSegMs;
    const accountedMs = treeMs + segmentationMs + rootSerializeHashMs + totalPublishMs;
    const residualMs = Math.max(0, totalCommitMs - accountedMs);
    const timing = {
      totalCommitMs,
      treeMs,
      pathcopyMs: treeTiming?.pathcopyMs ?? 0,
      serializeHashMs: treeTiming?.serializeHashMs ?? 0,
      segmentationMs,
      rootSerializeHashMs,
      pagePublishReadbackMs,
      rootPublishReadbackMs,
      metaPublishReadbackMs,
      totalPublishMs,
      cachePromotionMs: 0,
      residualMs
    };
    const outcome = pubResult.outcome;
    this.activeDraft = null;
    return {
      outcome,
      writtenKeys: pubResult.writtenKeys,
      finalRootKey,
      meta: this.activeMeta,
      timing
    };
  }
  /**
   * Discards the active in-memory transaction draft without modifying persistent storage.
   * If intent was committed to storage, the published INTENT root, meta, and journal evidence
   * are preserved in storage and in activeMasterRoot/activeMeta.
   */
  rollbackDraft() {
    this.activeDraft = null;
  }
  /**
   * Explicit operator / qualification recovery API to roll back an unfinished INTENT to previous root.
   * Must ONLY be invoked from clearly proven safe operator / qualification recovery flows,
   * NOT from generic error catches.
   * @param {{ state: string, previousRootKey: string }} [recoveredIntent]
   * @returns {{ meta: object, masterRoot: object }}
   */
  rollbackUnfinishedIntent(recoveredIntent = null) {
    const intent = recoveredIntent || (this.activeMeta?.phase === "INTENT" ? {
      state: "INTENT_PENDING",
      previousRootKey: this.previousMasterRoot?.pageKey || this.activeMeta.previousRootKey
    } : null);
    if (!intent || intent.state !== "INTENT_PENDING") {
      throw new Error("RECOVERY_ERROR: Can only roll back when in INTENT_PENDING state");
    }
    const rb = rollbackUnfinishedIntent(this.storagePort, intent);
    this.activeMasterRoot = this.previousMasterRoot || deepFreeze3(rb.masterRoot);
    this.activeMeta = deepFreeze3(rb.meta);
    this.previousMasterRoot = null;
    this.activeDraft = null;
    for (const prefix of CATEGORY_PREFIXES) {
      const catDesc = this.activeMasterRoot.categoryRoots ? this.activeMasterRoot.categoryRoots[prefix] : null;
      const catMap = /* @__PURE__ */ new Map();
      if (catDesc && catDesc.pageKey) {
        const rawEntries = scanAllEntriesInTree(this.storagePort, catDesc);
        for (const entry of rawEntries) {
          let record = entry.data;
          if (entry.isSegmented) {
            record = reassembleSegmentedRecord(entry, this.storagePort);
          }
          catMap.set(entry.key, deepFreeze3(record));
        }
      }
      this.cache.set(prefix, catMap);
    }
    return rb;
  }
};

// server-addons/economy/tools/qualification/selected_runtime_entry.mjs
function createSelectedGateway(storagePort) {
  setOptimizationMask("10100");
  FOCUSED_OPTIMIZATIONS.enabled = true;
  clearVerifiedPageCache(storagePort);
  return new StorageGateway(storagePort);
}
function createSelectedGarbageCollector(storagePort, gateway) {
  const session = new GCSession(storagePort);
  return () => {
    if (gateway.activeDraft || gateway.getFence().isFenced()) return { phase: "HELD", sweptKeys: [], aborted: false };
    const root = gateway.getActiveMasterRoot();
    if (!root) return { phase: "HELD", sweptKeys: [], aborted: false };
    const result = runDualRootMarkSweepGC(storagePort, root, gateway.previousMasterRoot, {
      session,
      incremental: true,
      markBudget: 20,
      maxDeletions: 20,
      batchSize: 50,
      generationBarrier: root.generation
    });
    return { phase: result.phase, sweptKeys: result.sweptKeys, aborted: result.aborted, reason: result.reason };
  };
}
export {
  createSelectedGarbageCollector,
  createSelectedGateway
};
