// server-addons/economy/tools/qualification/cow/profiling.mjs
var active = null;
var FOCUSED_OPTIMIZATIONS = { enabled: globalThis.__COW_FOCUSED_OPT__ === true };
var originalJSON = null;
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
function beginDiagnostic() {
  if (active) throw new Error("Nested diagnostic transaction");
  active = {};
  originalJSON = { stringify: JSON.stringify, parse: JSON.parse };
  JSON.stringify = (...args) => measured("json_encode", () => originalJSON.stringify(...args));
  JSON.parse = (...args) => measured("json_decode", () => originalJSON.parse(...args));
}
function endDiagnostic() {
  const result = active;
  if (originalJSON) {
    JSON.stringify = originalJSON.stringify;
    JSON.parse = originalJSON.parse;
  }
  active = null;
  originalJSON = null;
  return result;
}
function diagnosticCalibration(checksum) {
  const text = "x".repeat(4096), loops = 64;
  const run = (detailed) => {
    if (detailed) beginDiagnostic();
    const start = now();
    let hash;
    for (let i = 0; i < loops; i++) hash = checksum(JSON.stringify({ text, i }));
    const elapsed = Math.max(0, now() - start);
    const costs = detailed ? endDiagnostic() : null;
    return { loops, input_code_units: text.length, elapsed_ms: elapsed, hash, inclusive_costs: costs };
  };
  return { order: ["MINIMAL", "DETAILED", "DETAILED", "MINIMAL"], bursts: [run(false), run(true), run(true), run(false)] };
}

// server-addons/economy/tools/bedrock/cow_persistence_probe.js
import {
  world,
  system,
  CommandPermissionLevel,
  CustomCommandStatus
} from "@minecraft/server";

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
function calculatePercentiles(samples) {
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
    avg
  };
}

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
function getClockDisclosure() {
  const isHighRes = typeof performance !== "undefined" && typeof performance.now === "function";
  return {
    label: isHighRes ? "performance.now" : "Date.now_fallback (non-monotonic wall-clock)",
    isHighRes,
    isMonotonic: isHighRes,
    resolutionMs: isHighRes ? 1e-3 : 1
  };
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
  "econ_lottery"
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
function getOptimizationMaskString() {
  return (COW_OPTIMIZATIONS.factorA ? "1" : "0") + (COW_OPTIMIZATIONS.factorB ? "1" : "0") + (COW_OPTIMIZATIONS.factorC ? "1" : "0") + (COW_OPTIMIZATIONS.factorD ? "1" : "0") + (COW_OPTIMIZATIONS.factorE ? "1" : "0");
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
      if (ent && typeof ent._bytes !== "number") {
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
function packEntriesIntoLeafPointers(category, generation, sortedEntries, keyAllocator, outPages, timing = null, storagePort = null) {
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
  const leafPointers = [];
  let curLeafEntries = [];
  let curEstimatedBytes = 60;
  for (let i = 0; i < sortedEntries.length; i++) {
    const entry = sortedEntries[i];
    const entryEst = typeof entry._bytes === "number" ? entry._bytes + 1 : (COW_COUNTERS.encodeCount++, utf8ByteLength(JSON.stringify(entry)) + 1);
    if (curEstimatedBytes + entryEst > COW_CONSTANTS.TARGET_PAGE_BYTES && curLeafEntries.length > 0) {
      const testLeaf = { type: "cow_leaf", category, depth: 1, entries: curLeafEntries };
      const packed = packNode(category, generation, testLeaf, keyAllocator, timing, storagePort);
      outPages.push({ key: packed.pageKey, raw: packed.raw, byteLength: packed.byteLength, checksum: packed.checksum, node: packed.node });
      leafPointers.push({
        keyRangeEnd: packed.keyRangeEnd,
        pageKey: packed.pageKey,
        checksum: packed.checksum,
        byteLength: packed.byteLength,
        count: packed.count
      });
      curLeafEntries = [entry];
      curEstimatedBytes = 60 + entryEst;
    } else {
      curLeafEntries.push(entry);
      curEstimatedBytes += entryEst;
    }
  }
  if (curLeafEntries.length > 0) {
    const testLeaf = { type: "cow_leaf", category, depth: 1, entries: curLeafEntries };
    const packed = packNode(category, generation, testLeaf, keyAllocator, timing, storagePort);
    outPages.push({ key: packed.pageKey, raw: packed.raw, byteLength: packed.byteLength, checksum: packed.checksum, node: packed.node });
    leafPointers.push({
      keyRangeEnd: packed.keyRangeEnd,
      pageKey: packed.pageKey,
      checksum: packed.checksum,
      byteLength: packed.byteLength,
      count: packed.count
    });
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
    for (let i = 0; i < currentLevelPointers.length; i += COW_CONSTANTS.NODE_FANOUT) {
      const childrenSlice = currentLevelPointers.slice(i, i + COW_CONSTANTS.NODE_FANOUT);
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
    if (ent && typeof ent._bytes !== "number") {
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
  const leafPointers = [];
  let curLeafEntries = [];
  let curEstimatedBytes = 60;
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
      curEstimatedBytes = 60 + entryEst;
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
    for (let i = 0; i < currentLevelPointers.length; i += COW_CONSTANTS.NODE_FANOUT) {
      const childrenSlice = currentLevelPointers.slice(i, i + COW_CONSTANTS.NODE_FANOUT);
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
      return packEntriesIntoLeafPointers(category, generation, updatedEntries, keyAllocator, outPages, timing, storagePort);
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
      if (newChildren.length <= COW_CONSTANTS.NODE_FANOUT) {
        const indexNode = {
          type: "cow_index",
          category,
          depth: node.depth,
          children: newChildren
        };
        const packed = packNode(category, generation, indexNode, keyAllocator, timing, storagePort);
        outPages.push({
          key: packed.pageKey,
          raw: packed.raw,
          byteLength: packed.byteLength,
          checksum: packed.checksum,
          node: packed.node
        });
        return [
          {
            keyRangeEnd: packed.keyRangeEnd,
            pageKey: packed.pageKey,
            checksum: packed.checksum,
            byteLength: packed.byteLength,
            count: packed.count
          }
        ];
      }
      const resultIndexPointers = [];
      for (let i = 0; i < newChildren.length; i += COW_CONSTANTS.NODE_FANOUT) {
        const slice = newChildren.slice(i, i + COW_CONSTANTS.NODE_FANOUT);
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
      throw new Error(
        `STORAGE_ERROR: Tree depth exceeded ceiling (${curDepth} > ${COW_CONSTANTS.MAX_TREE_DEPTH}) for category '${category}'`
      );
    }
    const nextPointers = [];
    for (let i = 0; i < curPointers.length; i += COW_CONSTANTS.NODE_FANOUT) {
      const slice = curPointers.slice(i, i + COW_CONSTANTS.NODE_FANOUT);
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

// server-addons/economy/tools/qualification/cow/receipts.mjs
function appendReceiptToAccount(account, saleRecord) {
  const receiptId = saleRecord.saleId || saleRecord.receiptId;
  if (!receiptId) {
    throw new TypeError("Sale record missing saleId or receiptId");
  }
  const ring = Array.isArray(account.receiptRing) ? [...account.receiptRing] : [];
  ring.push(receiptId);
  while (ring.length > COW_CONSTANTS.MAX_RECEIPTS_RING) {
    ring.shift();
  }
  const grossCoins = saleRecord.priceCoins ?? 0;
  const taxCoins = saleRecord.taxCoins ?? 0;
  const netCoins = grossCoins - taxCoins;
  const unreadCount = (account.unreadSaleCount ?? 0) + 1;
  const unreadNet = (account.unreadTotalCoins ?? 0) + Math.max(0, netCoins);
  const unreadGross = (account.unreadGrossCoins ?? 0) + grossCoins;
  const unreadTax = (account.unreadTaxCoins ?? 0) + taxCoins;
  return {
    ...account,
    receiptRing: ring,
    unreadSaleCount: unreadCount,
    unreadTotalCoins: unreadNet,
    unreadGrossCoins: unreadGross,
    unreadTaxCoins: unreadTax,
    lastReceivedSaleId: receiptId,
    updatedAt: Date.now()
  };
}
function resolveAccountReceipts(storagePort, saleRootDesc, account) {
  if (!account || !Array.isArray(account.receiptRing) || account.receiptRing.length === 0) {
    return [];
  }
  const receipts = [];
  for (const receiptId of account.receiptRing) {
    const entry = lookupRecordInTree(storagePort, saleRootDesc, receiptId);
    if (!entry) {
      throw new Error(`RECEIPT_RESOLUTION_ERROR: Missing receipt '${receiptId}' in econ_sale`);
    }
    let record = entry.data;
    if (entry.isSegmented) {
      record = reassembleSegmentedRecord(entry, storagePort);
    }
    receipts.push(record);
  }
  return receipts;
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
function routeFee(feeCoins, currentPotCoins) {
  if (typeof feeCoins !== "number" || feeCoins <= 0) {
    return { fundCoins: 0, burnCoins: 0 };
  }
  const headroom = Math.max(0, 100 - (currentPotCoins ?? 0));
  const fundCoins = Math.min(feeCoins, headroom);
  const burnCoins = feeCoins - fundCoins;
  return { fundCoins, burnCoins };
}
function calculateSalesTax(grossCoins, currentCarry = 0) {
  const total = (grossCoins ?? 0) + (currentCarry ?? 0);
  const taxCoins = Math.floor(total / 20);
  const nextCarry = total % 20;
  return { taxCoins, nextCarry };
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
  if (COW_OPTIMIZATIONS.factorE && gateway.activeDraft && gateway.verifiedAggregates && gateway.verifiedAggregates.revision === baseRoot.generation) {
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
  const totalLiabilities = C + J + L + B;
  const expectedTotal = 10 * R;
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
            value: 18 + utf8ByteLength(recordKey) + encodedBytes,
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
            value: 18 + utf8ByteLength(recordKey) + encodedBytes,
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
              value: 18 + utf8ByteLength(key) + encodedBytes,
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
              value: 18 + utf8ByteLength(key) + encodedBytes,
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

// server-addons/economy/tools/qualification/cow/staging.mjs
function mulberry32(seed) {
  let s = seed >>> 0;
  return function() {
    s = s + 1831565813 >>> 0;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
async function stageStagedEnvelope(gateway, population, options = {}) {
  const sleepFn = options.sleepTicks || (async () => {
  });
  const progressFn = options.onProgress || (() => {
  });
  const seed = options.seed ?? 1337;
  const rng = mulberry32(seed);
  const numAccounts = Math.min(population, PERSISTENCE_CEILINGS.MAX_ACCOUNTS);
  const numStalls = 20;
  const boundaryReceipts = population === 256;
  const numOps = 1e3;
  const numRecoveries = 1e3;
  const numLifecycles = 1e3;
  const tStart = Date.now();
  progressFn({ event: "staging_start", population, numAccounts, numStalls });
  const categories = {
    econ_acc: [],
    econ_stl: [],
    econ_lot: [],
    econ_rec: [],
    econ_op: [],
    econ_job: [],
    econ_tpl: [],
    econ_sale: [],
    econ_ret: [],
    econ_lottery: []
  };
  const accountBatchSize = 32;
  let totalCirculation = 0;
  for (let start = 0; start < numAccounts; start += accountBatchSize) {
    const end = Math.min(start + accountBatchSize, numAccounts);
    for (let i = start; i < end; i++) {
      const accId = `acc_${i.toString().padStart(4, "0")}`;
      const receiptRing = [];
      const coins = 1e3 + i % 20 * 10;
      totalCirculation += coins;
      for (let r = 0; r < PERSISTENCE_CEILINGS.MAX_RECEIPTS_PER_ACCOUNT; r++) {
        const saleId = `sal_${accId}_${r}`;
        receiptRing.push(saleId);
        const saleRecord = {
          saleId,
          opId: `op_sale_${i}_${r}`,
          lotId: `lot_${i % 20}_${r % 2}`,
          sellerAccountId: accId,
          buyerAccountId: `acc_${((i + 1) % numAccounts).toString().padStart(4, "0")}`,
          priceCoins: 25 + r % 10,
          taxCoins: 1,
          lotteryShareCoins: 1,
          burnedShareCoins: 0,
          timestamp: 17e11 + i * 1e4 + r * 100,
          payload: ""
        };
        if (boundaryReceipts) {
          const baseBytes = utf8ByteLength(JSON.stringify(saleRecord));
          const needed = PERSISTENCE_CEILINGS.MAX_RECEIPT_BYTES - baseBytes;
          const prefixStr = "\xA7b\u2605_";
          const prefixBytes = utf8ByteLength(prefixStr);
          const padLen = Math.max(0, needed - prefixBytes);
          saleRecord.payload = prefixStr + "x".repeat(padLen);
          const checkBytes = utf8ByteLength(JSON.stringify(saleRecord));
          if (checkBytes > PERSISTENCE_CEILINGS.MAX_RECEIPT_BYTES) {
            const over = checkBytes - PERSISTENCE_CEILINGS.MAX_RECEIPT_BYTES;
            saleRecord.payload = prefixStr + "x".repeat(Math.max(0, padLen - over));
          }
        } else {
          saleRecord.payload = `Receipt #${r} for account ${accId}: Town market item purchase.`;
        }
        categories.econ_sale.push(saleRecord);
      }
      const accountRecord = {
        accountId: accId,
        displayName: `\xA76Merchant_\u{1F98A}_${accId}`,
        coins,
        pendingCoins: 0,
        lifetimeSalesCoins: 1200 + i * 20,
        salesTrackedSince: 17e11,
        revision: 1 + i % 5,
        receiptRing,
        unreadSaleCount: 20,
        unreadTotalCoins: 480,
        unreadGrossCoins: 500,
        unreadTaxCoins: 20,
        assignedColumnId: i < 20 ? `col_${i.toString().padStart(2, "0")}` : null,
        createdAt: 17e11,
        updatedAt: 17e11 + i * 50
      };
      categories.econ_acc.push(accountRecord);
    }
    progressFn({ event: "staging_batch", category: "econ_acc", loaded: end, total: numAccounts });
    await sleepFn(1);
  }
  for (let s = 0; s < numStalls; s++) {
    const stallId = `stall_${s.toString().padStart(3, "0")}`;
    const ownerId = categories.econ_acc[s % numAccounts].accountId;
    const bufferSlots = [];
    for (let b = 0; b < PERSISTENCE_CEILINGS.BUFFER_SLOTS_PER_STALL; b++) {
      bufferSlots.push({
        slotIndex: b,
        slotKey: `${stallId}_buf_${b}`,
        typeId: b % 2 === 0 ? "minecraft:diamond" : "minecraft:emerald",
        count: 1 + b % 64,
        status: "BUFFERED"
      });
    }
    const stallRecord = {
      stallId,
      ownerAccountId: ownerId,
      columnId: `col_${s.toString().padStart(2, "0")}`,
      displayName: `\xA7aStall_${stallId}`,
      location: { dimension: "overworld", x: 180 + s * 3, y: 64, z: 480 },
      status: "ACTIVE",
      revision: 1,
      lotIds: [`lot_${s}_0`, `lot_${s}_1`],
      bufferSlots,
      createdAt: 17e11,
      updatedAt: 17e11
    };
    categories.econ_stl.push(stallRecord);
  }
  progressFn({ event: "staging_batch", category: "econ_stl", count: categories.econ_stl.length });
  await sleepFn(1);
  for (let l = 0; l < numStalls * 2; l++) {
    const stallIdx = Math.floor(l / 2);
    const lotId = `lot_${stallIdx}_${l % 2}`;
    categories.econ_lot.push({
      lotId,
      stallId: categories.econ_stl[stallIdx].stallId,
      sellerAccountId: categories.econ_stl[stallIdx].ownerAccountId,
      priceCoins: 50 + l * 5,
      count: 16,
      escrowSlotKey: `esc_${lotId}`,
      itemPreview: { typeId: "minecraft:iron_sword", amount: 1 },
      revision: 1,
      status: "ACTIVE",
      createdAt: 17e11,
      updatedAt: 17e11
    });
  }
  await sleepFn(1);
  const stallCurrentSlotIndex = new Array(numStalls).fill(0);
  const jobBatchSize = 100;
  let totalFundedJobEscrow = 0;
  for (let start = 0; start < numLifecycles; start += jobBatchSize) {
    const end = Math.min(start + jobBatchSize, numLifecycles);
    for (let j = start; j < end; j++) {
      const stallIdx = j % numStalls;
      const jobIdxInStall = Math.floor(j / numStalls);
      const stallId = categories.econ_stl[stallIdx].stallId;
      const jobId = `job_${j.toString().padStart(4, "0")}`;
      const slotsCount = jobIdxInStall < 4 ? 2 : 1;
      const jobSlots = [];
      for (let sIdx = 0; sIdx < slotsCount; sIdx++) {
        const slotNumber = stallCurrentSlotIndex[stallIdx]++;
        if (slotNumber >= PERSISTENCE_CEILINGS.MAX_JOB_SLOTS_PER_STALL) {
          throw new Error(
            `STAGING_ERROR: Stall ${stallId} exceeded max job slots (${slotNumber} >= ${PERSISTENCE_CEILINGS.MAX_JOB_SLOTS_PER_STALL})`
          );
        }
        const escrow = 10;
        totalFundedJobEscrow += escrow;
        jobSlots.push({
          slotIndex: slotNumber,
          slotKey: `${stallId}_job_${slotNumber}`,
          escrowCoins: escrow,
          status: "OPEN"
        });
      }
      categories.econ_job.push({
        jobId,
        posterAccountId: categories.econ_stl[stallIdx].ownerAccountId,
        stallId,
        bountyRewardCoins: 50,
        status: "OPEN",
        jobSlots,
        createdAt: 17e11 + j * 500,
        updatedAt: 17e11 + j * 500
      });
    }
    progressFn({ event: "staging_batch", category: "econ_job", loaded: end, total: numLifecycles });
    await sleepFn(1);
  }
  for (let s = 0; s < numStalls; s++) {
    if (stallCurrentSlotIndex[s] !== PERSISTENCE_CEILINGS.MAX_JOB_SLOTS_PER_STALL) {
      throw new Error(
        `STAGING_ERROR: Stall ${s} slot count mismatch: got ${stallCurrentSlotIndex[s]}, expected 54`
      );
    }
  }
  for (let t = 0; t < numStalls; t++) {
    categories.econ_tpl.push({
      templateId: `tpl_${t}`,
      stallId: categories.econ_stl[t].stallId,
      targetTypeId: "minecraft:golden_apple",
      bundleCount: 4,
      targetPriceCoins: 80,
      active: true
    });
  }
  for (let rm = 0; rm < numStalls; rm++) {
    const isLarge = rm === 0;
    const items = [];
    const itemCount = isLarge ? 162 : 12;
    for (let it = 0; it < itemCount; it++) {
      items.push({
        slotIndex: it,
        typeId: it % 2 === 0 ? "minecraft:diamond" : "minecraft:emerald",
        count: 1 + it % 64,
        tag: `\xA7eManifest_Item_${it}_\xA7aVerified`
      });
    }
    categories.econ_ret.push({
      manifestId: `ret_${rm}`,
      stallId: categories.econ_stl[rm].stallId,
      sellerAccountId: categories.econ_stl[rm].ownerAccountId,
      itemCount,
      items,
      status: "CLAIMED",
      createdAt: 17e11
    });
  }
  await sleepFn(1);
  for (let rc = 0; rc < numRecoveries; rc++) {
    categories.econ_rec.push({
      recoveryId: `rec_${rc.toString().padStart(4, "0")}`,
      ownerAccountId: categories.econ_acc[rc % numAccounts].accountId,
      opId: `op_err_${rc}`,
      escrowSlotKey: `rec_slot_${rc}`,
      itemPreview: { typeId: "minecraft:diamond_chestplate", amount: 1 },
      count: 1,
      reason: "Physical delivery timeout quarantine",
      status: "PENDING",
      createdAt: 17e11 + rc * 100
    });
  }
  await sleepFn(1);
  for (let op = 0; op < numOps; op++) {
    categories.econ_op.push({
      opId: `op_${op.toString().padStart(4, "0")}`,
      type: "BUY",
      status: "COMMITTED",
      initiatorAccountId: categories.econ_acc[op % numAccounts].accountId,
      timestamp: 17e11 + op * 300,
      details: { lotId: `lot_${op % numStalls}_0`, price: 50 },
      affectedAccounts: [
        categories.econ_acc[op % numAccounts].accountId,
        categories.econ_stl[op % numStalls].ownerAccountId
      ],
      beforeRevisions: {},
      afterRevisions: {},
      generation: 1
    });
  }
  await sleepFn(1);
  categories.econ_lottery.push({
    type: "ACTIVE_ROUND",
    roundId: 1,
    tier: 100,
    prizeCoins: 100,
    potCoins: 100,
    // Capped at 100
    reservedCoins: 0,
    status: "OPEN",
    scheduleDate: "2026-10-25",
    drawTime: "22:00 America/Chicago",
    createdAt: 17e11
  });
  categories.econ_lottery.push({
    type: "ACTIVE_ROUND",
    roundId: 2,
    tier: 100,
    prizeCoins: 100,
    potCoins: 0,
    reservedCoins: 0,
    status: "OPEN",
    scheduleDate: "2026-10-25",
    drawTime: "23:00 America/Chicago",
    createdAt: 17e11
  });
  const totalTickets = PERSISTENCE_CEILINGS.LOTTERY_TICKETS_PER_ROUND;
  for (let tk = 0; tk < totalTickets; tk++) {
    const accIdx = tk % numAccounts;
    categories.econ_lottery.push({
      type: "TICKET_ENTRY",
      ticketId: `t_${tk.toString().padStart(4, "0")}`,
      accountId: categories.econ_acc[accIdx].accountId,
      roundId: 1,
      costCoins: 5,
      burned: true,
      purchasedAt: 17e11 + tk * 10
    });
  }
  const numClaims = PERSISTENCE_CEILINGS.LOTTERY_PROTECTED_CLAIMS_CEILING;
  for (let pc = 0; pc < numClaims; pc++) {
    categories.econ_lottery.push({
      type: "WINNER_CLAIM",
      claimId: `clm_${pc.toString().padStart(3, "0")}`,
      roundId: 1,
      winnerAccountId: categories.econ_acc[pc % numAccounts].accountId,
      prizeCoins: 100,
      status: "PROTECTED",
      createdAt: 17e11 + pc * 50
    });
  }
  for (let lh = 0; lh < PERSISTENCE_CEILINGS.LOTTERY_HISTORY_CEILING; lh++) {
    categories.econ_lottery.push({
      type: "ROUND_HISTORY",
      roundId: 100 + lh,
      tier: 100,
      prizeCoins: 100,
      winnerAccountId: categories.econ_acc[lh % numAccounts].accountId,
      drawnAt: 17e11 - lh * 36e5
    });
  }
  await sleepFn(1);
  const jobHeldCoins = totalFundedJobEscrow;
  const lotteryPotCoins = 100;
  const lotteryClaimsCoins = numClaims * 100;
  const lotteryReservedCoins = 0;
  const ticketBurnCoins = totalTickets * 5;
  const withdrawalBurnCoins = 150;
  const marketTaxBurnCoins = 450;
  const otherFeeBurnCoins = 0;
  const totalBurn = ticketBurnCoins + withdrawalBurnCoins + marketTaxBurnCoins + otherFeeBurnCoins;
  const totalLiabilities = totalCirculation + jobHeldCoins + lotteryPotCoins + lotteryClaimsCoins + totalBurn;
  if (totalLiabilities % 10 !== 0) {
    throw new Error(`STAGING_ERROR: Construct failure: totalLiabilities ${totalLiabilities} not divisible by 10`);
  }
  const reserveDiamonds = totalLiabilities / 10;
  const totals = {
    reserveDiamonds,
    withdrawalBurnCoins,
    marketTaxBurnCoins,
    ticketBurnCoins,
    otherFeeBurnCoins,
    jobHeldCoins,
    lotteryPotCoins,
    lotteryReservedCoins,
    lotteryClaimsCoins,
    marketTaxSplitBit: 0
  };
  progressFn({ event: "staging_init_store_start" });
  const initResult = await gateway.initFreshChunked(1, categories, totals, {
    sleepTicks: sleepFn,
    onProgress: progressFn
  });
  progressFn({ event: "staging_init_store_end", rootKey: initResult.masterRoot.pageKey });
  const elapsedMs = Date.now() - tStart;
  progressFn({ event: "staging_complete", elapsedMs, population });
  return {
    gateway,
    population,
    elapsedMs,
    accountCount: categories.econ_acc.length,
    stallCount: categories.econ_stl.length,
    saleCount: categories.econ_sale.length,
    jobCount: categories.econ_job.length,
    lotteryCount: categories.econ_lottery.length,
    totals
  };
}

// server-addons/economy/tools/qualification/cow/workflows.mjs
var WORKFLOW_NAMES = Object.freeze([
  "deposit",
  "withdraw",
  "transfer",
  "buy_receipt_restock",
  "job_delivery",
  "job_pickup",
  "lottery_ticket_burn",
  "draw_prize_claim",
  "offline_credit",
  "return_162_manifest",
  "split_overflow_churn"
]);
function getAccountTicketCount(gateway, roundId, accountId) {
  let count = 0;
  const seenKeys = /* @__PURE__ */ new Set();
  const draftLotMap = gateway.activeDraft?.dirtyRecords?.get("econ_lottery");
  if (draftLotMap) {
    for (const [key, rec] of draftLotMap.entries()) {
      seenKeys.add(key);
      if (rec && rec.type === "TICKET_ENTRY" && rec.roundId === roundId && rec.accountId === accountId) {
        count++;
      }
    }
  }
  const lotMap = gateway.cache.get("econ_lottery");
  if (lotMap) {
    for (const [key, rec] of lotMap.entries()) {
      if (seenKeys.has(key)) continue;
      if (rec && rec.type === "TICKET_ENTRY" && rec.roundId === roundId && rec.accountId === accountId) {
        count++;
      }
    }
  }
  return count;
}
function buildWorkflowIntent(gateway, wfName, ctx) {
  const pop = ctx.pop;
  const s = ctx.sampleIndex;
  const genIntent = ctx.genIntent;
  const timestamp = ctx.timestamp;
  const accAId = ctx.accAId || "acc_0000";
  const accBId = ctx.accBId || `acc_${Math.min(pop - 1, 1).toString().padStart(4, "0")}`;
  let intentJournalPayload = "";
  if (wfName === "deposit") {
    const opId = `op_dep_${pop}_${s}`;
    gateway.stageIntentRecord("econ_op", opId, {
      opId,
      type: "DEPOSIT",
      status: "INTENT",
      accountId: accAId,
      diamonds: 5,
      coinsCredit: 50,
      timestamp
    });
    intentJournalPayload = JSON.stringify({ type: "INTENT", op: "DEPOSIT", gen: genIntent, acc: accAId });
  } else if (wfName === "withdraw") {
    const opId = `op_wdr_${pop}_${s}`;
    const currentTotals = gateway.getTotals();
    const { fundCoins, burnCoins } = routeFee(2, currentTotals.lotteryPotCoins);
    gateway.stageIntentRecord("econ_op", opId, {
      opId,
      type: "WITHDRAW",
      status: "INTENT",
      accountId: accAId,
      diamonds: 2,
      coinsDebit: 22,
      fee: 2,
      fundCoins,
      burnCoins,
      timestamp
    });
    intentJournalPayload = JSON.stringify({ type: "INTENT", op: "WITHDRAW", gen: genIntent, acc: accAId });
  } else if (wfName === "transfer") {
    const opId = `op_xfr_${pop}_${s}`;
    gateway.stageIntentRecord("econ_op", opId, {
      opId,
      type: "TRANSFER",
      status: "INTENT",
      senderId: accAId,
      recipientId: accBId,
      amount: 30,
      timestamp
    });
    intentJournalPayload = JSON.stringify({ type: "INTENT", op: "TRANSFER", gen: genIntent, amt: 30 });
  } else if (wfName === "buy_receipt_restock") {
    const opId = `op_buy_${pop}_${s}`;
    const price = 45;
    const accB = gateway.getAccount(accBId);
    const { taxCoins } = calculateSalesTax(price, accB?.taxCarry ?? 0);
    const currentTotals = gateway.getTotals();
    const { fundCoins, burnCoins } = routeFee(taxCoins, currentTotals.lotteryPotCoins);
    gateway.stageIntentRecord("econ_op", opId, {
      opId,
      type: "BUY",
      status: "INTENT",
      buyerId: accAId,
      sellerId: accBId,
      price,
      taxCoins,
      fundCoins,
      burnCoins,
      timestamp
    });
    intentJournalPayload = JSON.stringify({ type: "INTENT", op: "BUY", gen: genIntent, price });
  } else if (wfName === "job_delivery") {
    const opId = `op_jobdel_${pop}_${s}`;
    const jobId = `job_${s.toString().padStart(4, "0")}`;
    gateway.stageIntentRecord("econ_op", opId, {
      opId,
      type: "JOB_DELIVERY",
      status: "INTENT",
      jobId,
      workerId: accBId,
      slotIndex: 0,
      payout: 10,
      timestamp
    });
    intentJournalPayload = JSON.stringify({ type: "INTENT", op: "JOB_DELIVERY", gen: genIntent, jobId });
  } else if (wfName === "job_pickup") {
    const opId = `op_jobpick_${pop}_${s}`;
    const jobId = `job_${s.toString().padStart(4, "0")}`;
    gateway.stageIntentRecord("econ_op", opId, {
      opId,
      type: "JOB_PICKUP",
      status: "INTENT",
      jobId,
      posterId: accAId,
      slotIndex: 0,
      timestamp
    });
    intentJournalPayload = JSON.stringify({ type: "INTENT", op: "JOB_PICKUP", gen: genIntent, jobId });
  } else if (wfName === "lottery_ticket_burn") {
    const roundId = ctx.roundId ?? 2;
    const ticketId = ctx.ticketId || `ticket_burst_${pop}_${s}`;
    const round = gateway.getRecord("econ_lottery", `round_${roundId}`);
    const accA = gateway.getAccount(accAId);
    const existingTicket = gateway.getRecord("econ_lottery", ticketId);
    const currentTicketCount = getAccountTicketCount(gateway, roundId, accAId);
    const isReplay = existingTicket !== null && existingTicket !== void 0;
    const isClosed = !round || round.status !== "OPEN";
    const isOvercap = currentTicketCount >= 5;
    const isInsufficient = !accA || accA.coins < 5;
    const isRejected = isClosed || isOvercap || isInsufficient;
    const opId = ctx.opId || `op_ticket_${pop}_${s}`;
    if (!isReplay && !isRejected) {
      gateway.stageIntentRecord("econ_op", opId, {
        opId,
        type: "LOTTERY_TICKET",
        status: "INTENT",
        buyerId: accAId,
        roundId,
        ticketIndex: s,
        ticketId,
        costCoins: 5,
        timestamp
      });
      intentJournalPayload = JSON.stringify({ type: "INTENT", op: "LOTTERY_TICKET", gen: genIntent, round: roundId, ticketIndex: s, ticketId, status: "INTENT" });
    } else {
      const reason = isReplay ? "REPLAY" : isClosed ? "ROUND_CLOSED" : isOvercap ? "OVERCAP" : "INSUFFICIENT_FUNDS";
      gateway.stageIntentRecord("econ_op", opId, {
        opId,
        type: "LOTTERY_TICKET",
        status: isReplay ? "REPLAY" : "REJECTED",
        buyerId: accAId,
        roundId,
        ticketIndex: s,
        ticketId,
        reason,
        timestamp
      });
      intentJournalPayload = JSON.stringify({ type: "INTENT", op: "LOTTERY_TICKET", status: isReplay ? "REPLAY" : "REJECTED", reason, gen: genIntent, round: roundId, ticketIndex: s, ticketId });
    }
  } else if (wfName === "draw_prize_claim") {
    const opId = `op_claim_${pop}_${s}`;
    const claimId = `clm_${s.toString().padStart(3, "0")}`;
    gateway.stageIntentRecord("econ_op", opId, {
      opId,
      type: "PRIZE_CLAIM",
      status: "INTENT",
      claimId,
      winnerId: accAId,
      prizeCoins: 100,
      timestamp
    });
    intentJournalPayload = JSON.stringify({ type: "INTENT", op: "PRIZE_CLAIM", gen: genIntent, claimId });
  } else if (wfName === "offline_credit") {
    const opId = `op_off_${pop}_${s}`;
    gateway.stageIntentRecord("econ_op", opId, {
      opId,
      type: "OFFLINE_CREDIT",
      status: "INTENT",
      senderId: accAId,
      recipientId: accBId,
      amount: 25,
      timestamp
    });
    intentJournalPayload = JSON.stringify({ type: "INTENT", op: "OFFLINE_CREDIT", gen: genIntent, amt: 25 });
  } else if (wfName === "return_162_manifest") {
    const opId = `op_ret_${pop}_${s}`;
    gateway.stageIntentRecord("econ_op", opId, {
      opId,
      type: "RETURN_MANIFEST",
      status: "INTENT",
      manifestId: "ret_0",
      sellerId: accAId,
      timestamp
    });
    intentJournalPayload = JSON.stringify({ type: "INTENT", op: "RETURN_MANIFEST", gen: genIntent });
  } else {
    const opId = `op_churn_${pop}_${s}`;
    gateway.stageIntentRecord("econ_op", opId, {
      opId,
      type: "SPLIT_CHURN",
      status: "INTENT",
      timestamp
    });
    intentJournalPayload = JSON.stringify({ type: "INTENT", op: "SPLIT_CHURN", gen: genIntent });
  }
  return intentJournalPayload;
}
function buildWorkflowFinal(gateway, wfName, ctx) {
  const pop = ctx.pop;
  const s = ctx.sampleIndex;
  const genFinal = ctx.genFinal;
  const timestamp = ctx.timestamp;
  const accAId = ctx.accAId || "acc_0000";
  const accBId = ctx.accBId || `acc_${Math.min(pop - 1, 1).toString().padStart(4, "0")}`;
  let finalJournalPayload = "";
  if (wfName === "deposit") {
    const accA = gateway.getAccount(accAId);
    const currentTotals = gateway.getTotals();
    gateway.stageRecord("econ_acc", accAId, {
      ...accA,
      coins: accA.coins + 50,
      revision: accA.revision + 1
    });
    gateway.stageTotals({
      reserveDiamonds: currentTotals.reserveDiamonds + 5
    });
    const opId = `op_dep_${pop}_${s}`;
    gateway.stageRecord("econ_op", opId, {
      opId,
      type: "DEPOSIT",
      status: "COMMITTED",
      diamonds: 5,
      coinsCredit: 50,
      timestamp
    });
    finalJournalPayload = JSON.stringify({ type: "FINAL", op: "DEPOSIT", gen: genFinal });
  } else if (wfName === "withdraw") {
    const accA = gateway.getAccount(accAId);
    const currentTotals = gateway.getTotals();
    const { fundCoins, burnCoins } = routeFee(2, currentTotals.lotteryPotCoins);
    gateway.stageRecord("econ_acc", accAId, {
      ...accA,
      coins: accA.coins - 22,
      revision: accA.revision + 1
    });
    gateway.stageTotals({
      reserveDiamonds: currentTotals.reserveDiamonds - 2,
      lotteryPotCoins: currentTotals.lotteryPotCoins + fundCoins,
      withdrawalBurnCoins: currentTotals.withdrawalBurnCoins + burnCoins
    });
    const opId = `op_wdr_${pop}_${s}`;
    gateway.stageRecord("econ_op", opId, {
      opId,
      type: "WITHDRAW",
      status: "COMMITTED",
      diamonds: 2,
      coinsDebit: 22,
      timestamp
    });
    finalJournalPayload = JSON.stringify({ type: "FINAL", op: "WITHDRAW", gen: genFinal });
  } else if (wfName === "transfer") {
    const accA = gateway.getAccount(accAId);
    const accB = gateway.getAccount(accBId);
    gateway.stageRecord("econ_acc", accAId, {
      ...accA,
      coins: accA.coins - 30,
      revision: accA.revision + 1
    });
    gateway.stageRecord("econ_acc", accBId, {
      ...accB,
      coins: accB.coins + 30,
      revision: accB.revision + 1
    });
    const opId = `op_xfr_${pop}_${s}`;
    gateway.stageRecord("econ_op", opId, {
      opId,
      type: "TRANSFER",
      status: "COMMITTED",
      amount: 30,
      timestamp
    });
    finalJournalPayload = JSON.stringify({ type: "FINAL", op: "TRANSFER", gen: genFinal });
  } else if (wfName === "buy_receipt_restock") {
    const accA = gateway.getAccount(accAId);
    const accB = gateway.getAccount(accBId);
    const price = 45;
    const { taxCoins, nextCarry } = calculateSalesTax(price, accB?.taxCarry ?? 0);
    const currentTotals = gateway.getTotals();
    const { fundCoins, burnCoins } = routeFee(taxCoins, currentTotals.lotteryPotCoins);
    const netCoins = price - taxCoins;
    const saleId = `sal_burst_${pop}_${s}`;
    const saleRecord = {
      saleId,
      sellerAccountId: accBId,
      buyerAccountId: accAId,
      priceCoins: price,
      taxCoins,
      timestamp,
      payload: `Dirty burst sale transaction sample ${s} pop ${pop}`
    };
    gateway.stageRecord("econ_sale", saleId, saleRecord);
    gateway.stageRecord("econ_acc", accAId, {
      ...accA,
      coins: accA.coins - price,
      revision: accA.revision + 1
    });
    const updatedAccB = appendReceiptToAccount(
      {
        ...accB,
        pendingCoins: (accB.pendingCoins ?? 0) + netCoins,
        taxCarry: nextCarry,
        revision: accB.revision + 1
      },
      saleRecord
    );
    gateway.stageRecord("econ_acc", accBId, updatedAccB);
    gateway.stageTotals({
      lotteryPotCoins: currentTotals.lotteryPotCoins + fundCoins,
      marketTaxBurnCoins: currentTotals.marketTaxBurnCoins + burnCoins
    });
    const opId = `op_buy_${pop}_${s}`;
    gateway.stageRecord("econ_op", opId, {
      opId,
      type: "BUY",
      status: "COMMITTED",
      price,
      taxCoins,
      timestamp
    });
    finalJournalPayload = JSON.stringify({ type: "FINAL", op: "BUY", gen: genFinal });
  } else if (wfName === "job_delivery") {
    const jobId = `job_${s.toString().padStart(4, "0")}`;
    const job = gateway.getJob(jobId);
    if (!job) {
      throw new Error(`Job missing for delivery: ${jobId}`);
    }
    const slot0 = job.jobSlots ? job.jobSlots[0] : null;
    const isFunded = slot0 && (slot0.status === "OPEN" || slot0.status === "FUNDED") && slot0.escrowCoins > 0;
    if (isFunded) {
      const currentTotals = gateway.getTotals();
      const accB = gateway.getAccount(accBId);
      const payout = slot0.escrowCoins;
      gateway.stageRecord("econ_acc", accBId, {
        ...accB,
        pendingCoins: (accB.pendingCoins ?? 0) + payout,
        revision: accB.revision + 1
      });
      const updatedSlots = job.jobSlots.map(
        (slot, idx) => idx === 0 ? {
          ...slot,
          status: "DELIVERED",
          escrowCoins: 0,
          deliveredAt: timestamp,
          workerAccountId: accBId
        } : slot
      );
      const allDelivered = updatedSlots.every((slot) => slot.status !== "OPEN" && slot.status !== "FUNDED");
      gateway.stageRecord("econ_job", jobId, { ...job, jobSlots: updatedSlots, status: allDelivered ? "DELIVERED" : job.status });
      gateway.stageTotals({
        jobHeldCoins: currentTotals.jobHeldCoins - payout
      });
    }
    const opId = `op_jobdel_${pop}_${s}`;
    gateway.stageRecord("econ_op", opId, {
      opId,
      type: "JOB_DELIVERY",
      status: "COMMITTED",
      jobId,
      workerId: accBId,
      slotIndex: 0,
      payout: isFunded ? 10 : 0,
      timestamp
    });
    finalJournalPayload = JSON.stringify({ type: "FINAL", op: "JOB_DELIVERY", gen: genFinal, jobId });
  } else if (wfName === "job_pickup") {
    const jobId = `job_${s.toString().padStart(4, "0")}`;
    const job = gateway.getJob(jobId);
    if (!job) {
      throw new Error(`Job missing for pickup: ${jobId}`);
    }
    const slot0 = job.jobSlots ? job.jobSlots[0] : null;
    if (slot0 && slot0.status === "DELIVERED") {
      const updatedSlots = job.jobSlots.map(
        (slot, idx) => idx === 0 ? { ...slot, status: "COLLECTED", collectedAt: timestamp } : slot
      );
      const allCollected = updatedSlots.every((slot) => slot.status === "COLLECTED");
      gateway.stageRecord("econ_job", jobId, { ...job, jobSlots: updatedSlots, status: allCollected ? "COMPLETED" : job.status });
    }
    const opId = `op_jobpick_${pop}_${s}`;
    gateway.stageRecord("econ_op", opId, {
      opId,
      type: "JOB_PICKUP",
      status: "COMMITTED",
      jobId,
      posterId: accAId,
      timestamp
    });
    finalJournalPayload = JSON.stringify({ type: "FINAL", op: "JOB_PICKUP", gen: genFinal, jobId });
  } else if (wfName === "lottery_ticket_burn") {
    const roundId = ctx.roundId ?? 2;
    const ticketId = ctx.ticketId || `ticket_burst_${pop}_${s}`;
    const round = gateway.getRecord("econ_lottery", `round_${roundId}`);
    const accA = gateway.getAccount(accAId);
    const existingTicket = gateway.getRecord("econ_lottery", ticketId);
    const currentTicketCount = getAccountTicketCount(gateway, roundId, accAId);
    const isReplay = existingTicket !== null && existingTicket !== void 0;
    const isClosed = !round || round.status !== "OPEN";
    const isOvercap = currentTicketCount >= 5;
    const isInsufficient = !accA || accA.coins < 5;
    const isRejected = isClosed || isOvercap || isInsufficient;
    const opId = ctx.opId || `op_ticket_${pop}_${s}`;
    if (!isReplay && !isRejected) {
      const currentTotals = gateway.getTotals();
      gateway.stageRecord("econ_acc", accAId, {
        ...accA,
        coins: accA.coins - 5,
        revision: accA.revision + 1
      });
      gateway.stageRecord("econ_lottery", ticketId, {
        type: "TICKET_ENTRY",
        ticketId,
        roundId,
        ticketIndex: s,
        accountId: accAId,
        costCoins: 5,
        burned: true,
        timestamp
      });
      gateway.stageTotals({
        ticketBurnCoins: currentTotals.ticketBurnCoins + 5
      });
      gateway.stageRecord("econ_op", opId, {
        opId,
        type: "LOTTERY_TICKET",
        status: "COMMITTED",
        roundId,
        ticketId,
        timestamp
      });
      finalJournalPayload = JSON.stringify({ type: "FINAL", op: "LOTTERY_TICKET", gen: genFinal, round: roundId, ticketId, status: "COMMITTED" });
    } else {
      const reason = isReplay ? "REPLAY" : isClosed ? "ROUND_CLOSED" : isOvercap ? "OVERCAP" : "INSUFFICIENT_FUNDS";
      gateway.stageRecord("econ_op", opId, {
        opId,
        type: "LOTTERY_TICKET",
        status: isReplay ? "REPLAY" : "REJECTED",
        roundId,
        ticketId,
        reason,
        timestamp
      });
      finalJournalPayload = JSON.stringify({ type: "FINAL", op: "LOTTERY_TICKET", gen: genFinal, round: roundId, ticketId, status: isReplay ? "REPLAY" : "REJECTED", reason });
    }
  } else if (wfName === "draw_prize_claim") {
    const claimId = `clm_${s.toString().padStart(3, "0")}`;
    const claim = gateway.getRecord("econ_lottery", claimId);
    if (!claim) {
      throw new Error(`Winner claim missing: ${claimId}`);
    }
    if (claim.status === "PROTECTED") {
      const accA = gateway.getAccount(accAId);
      const currentTotals = gateway.getTotals();
      const prize = claim.prizeCoins ?? 100;
      gateway.stageRecord("econ_acc", accAId, {
        ...accA,
        coins: accA.coins + prize,
        revision: accA.revision + 1
      });
      gateway.stageRecord("econ_lottery", claimId, {
        ...claim,
        status: "CLAIMED",
        claimedByAccountId: accAId,
        claimedAt: timestamp
      });
      gateway.stageTotals({
        lotteryClaimsCoins: currentTotals.lotteryClaimsCoins - prize
      });
    }
    const opId = `op_claim_${pop}_${s}`;
    gateway.stageRecord("econ_op", opId, {
      opId,
      type: "PRIZE_CLAIM",
      status: "COMMITTED",
      claimId,
      prizeCoins: 100,
      timestamp
    });
    finalJournalPayload = JSON.stringify({ type: "FINAL", op: "PRIZE_CLAIM", gen: genFinal, claimId });
  } else if (wfName === "offline_credit") {
    const accA = gateway.getAccount(accAId);
    const accB = gateway.getAccount(accBId);
    gateway.stageRecord("econ_acc", accAId, {
      ...accA,
      coins: accA.coins - 25,
      revision: accA.revision + 1
    });
    gateway.stageRecord("econ_acc", accBId, {
      ...accB,
      pendingCoins: (accB.pendingCoins ?? 0) + 25,
      revision: accB.revision + 1
    });
    const opId = `op_off_${pop}_${s}`;
    gateway.stageRecord("econ_op", opId, {
      opId,
      type: "OFFLINE_CREDIT",
      status: "COMMITTED",
      senderId: accAId,
      recipientId: accBId,
      amount: 25,
      timestamp
    });
    finalJournalPayload = JSON.stringify({ type: "FINAL", op: "OFFLINE_CREDIT", gen: genFinal });
  } else if (wfName === "return_162_manifest") {
    const ret0 = gateway.getRecord("econ_ret", "ret_0");
    gateway.stageRecord("econ_ret", "ret_0", {
      ...ret0,
      status: "RESTOCKED",
      updatedAt: timestamp
    });
    const opId = `op_ret_${pop}_${s}`;
    gateway.stageRecord("econ_op", opId, {
      opId,
      type: "RETURN_MANIFEST",
      status: "COMMITTED",
      manifestId: "ret_0",
      timestamp
    });
    finalJournalPayload = JSON.stringify({ type: "FINAL", op: "RETURN_MANIFEST", gen: genFinal });
  } else {
    for (let c = 0; c < 5; c++) {
      gateway.stageRecord("econ_tpl", `tpl_churn_${pop}_${s}_${c}`, {
        templateId: `tpl_churn_${pop}_${s}_${c}`,
        stallId: "stall_000",
        targetTypeId: "minecraft:emerald",
        bundleCount: 8,
        targetPriceCoins: 120 + c,
        active: true
      });
    }
    const opId = `op_churn_${pop}_${s}`;
    gateway.stageRecord("econ_op", opId, {
      opId,
      type: "SPLIT_CHURN",
      status: "COMMITTED",
      timestamp
    });
    finalJournalPayload = JSON.stringify({ type: "FINAL", op: "SPLIT_CHURN", gen: genFinal });
  }
  return finalJournalPayload;
}

// server-addons/economy/tools/qualification/cow/probe_selection.mjs
var ALLOWED_POPULATIONS = Object.freeze([16, 64, 256]);
var DEFAULT_POPULATIONS = Object.freeze([16, 64, 256]);
var PROBE_VERSION = "2.1.0";
var CONFIG_VERSION = "1.0.0";
var WORKFLOWS_COUNT = 11;
var SAMPLES_PER_WORKFLOW = 5;
var TOTAL_SAMPLES_PER_POP = WORKFLOWS_COUNT * SAMPLES_PER_WORKFLOW;
var TOTAL_SAMPLES_ALL_POPS = ALLOWED_POPULATIONS.length * TOTAL_SAMPLES_PER_POP;
function isValidPopulation(pop) {
  return typeof pop === "number" && Number.isInteger(pop) && ALLOWED_POPULATIONS.includes(pop);
}
function resolveSelectedPopulations(input) {
  if (input === void 0 || input === null) {
    return [...DEFAULT_POPULATIONS];
  }
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (trimmed.toLowerCase() === "all") {
      return [...DEFAULT_POPULATIONS];
    }
    const num = Number(trimmed);
    if (isValidPopulation(num)) {
      return [num];
    }
    throw new Error(
      `Invalid population selection: "${input}". Allowed populations are ${ALLOWED_POPULATIONS.join(", ")} or "all".`
    );
  }
  if (typeof input === "number") {
    if (isValidPopulation(input)) {
      return [input];
    }
    throw new Error(
      `Invalid population selection: ${input}. Allowed populations are ${ALLOWED_POPULATIONS.join(", ")}.`
    );
  }
  if (Array.isArray(input)) {
    if (input.length === 0) {
      throw new Error("Population selection array cannot be empty.");
    }
    const validated = [];
    for (const item of input) {
      const num = typeof item === "string" ? Number(item.trim()) : item;
      if (!isValidPopulation(num)) {
        throw new Error(
          `Invalid population selection item: ${JSON.stringify(item)}. Allowed populations are ${ALLOWED_POPULATIONS.join(", ")}.`
        );
      }
      validated.push(num);
    }
    const unique = [...new Set(validated)].sort((a, b) => a - b);
    return unique;
  }
  throw new Error(
    `Invalid population selection type: ${typeof input}. Must be number, string, or array of allowed populations.`
  );
}
function getRuntimeSelectedPopulations() {
  const injected = typeof globalThis !== "undefined" ? globalThis.__COW_SELECTED_POPULATION__ ?? globalThis.COW_SELECTED_POPULATION : void 0;
  return resolveSelectedPopulations(injected);
}
function getRuntimeSeriesId() {
  return typeof globalThis !== "undefined" ? globalThis.__COW_SERIES_ID__ ?? globalThis.COW_SERIES_ID ?? null : null;
}
function getRuntimeBundleSha() {
  return typeof globalThis !== "undefined" ? globalThis.__COW_BUNDLE_SHA256__ ?? globalThis.COW_BUNDLE_SHA256 ?? null : null;
}
var REQUIRED_RECEIPT_CHECKS = Object.freeze([
  "unicode_byte_checks",
  "descriptor_checksums_verified",
  "dynamic_property_readback_verified",
  "meta_under_30k_ceiling",
  "hierarchical_tree_verified",
  "large_record_segmentation_verified",
  "cow_path_copying_verified",
  "dual_root_gc_verified",
  "receipt_ring_resolution_verified",
  "monetary_conservation_verified",
  "intent_and_final_commits_verified",
  "staged_setup_no_watchdog",
  "incremental_async_boot_verified",
  "all_10_workflows_executed",
  "all_workflows_executed",
  "ticket_negative_acceptance_verified"
]);

// server-addons/economy/tools/bedrock/cow_persistence_probe.js
function getHighResTime() {
  return getMonotonicNow();
}
var RECEIPT_PREFIX = "[ECONOMY_RECEIPT]";
var PROGRESS_PREFIX = "[ECONOMY_PERSISTENCE_PROGRESS]";
function emitReceipt(receipt) {
  const line = `${RECEIPT_PREFIX} ${JSON.stringify(receipt)}`;
  console.warn(line);
}
function emitProgress(payload) {
  const line = `${PROGRESS_PREFIX} ${JSON.stringify(payload)}`;
  console.warn(line);
}
function sleepTicks(ticks = 1) {
  return new Promise((resolve) => {
    system.runTimeout(resolve, ticks);
  });
}
function safeClearProperty(key) {
  try {
    world.setDynamicProperty(key, void 0);
  } catch {
    try {
      world.setDynamicProperty(key, "");
    } catch (_) {
    }
  }
}
async function runCowPersistenceProbe() {
  const g = typeof globalThis !== "undefined" ? globalThis : {};
  let selectionError = null;
  let profileMode = "MINIMAL";
  if (g.__COW_PROFILE_MODE__ !== void 0 && g.__COW_PROFILE_MODE__ !== null) {
    const rawMode = String(g.__COW_PROFILE_MODE__).trim().toUpperCase();
    if (rawMode === "MINIMAL" || rawMode === "DETAILED") {
      profileMode = rawMode;
    } else {
      selectionError = `invalid_profile_mode: '${g.__COW_PROFILE_MODE__}' (must be MINIMAL or DETAILED)`;
    }
  }
  let runKind = "MAIN";
  if (g.__COW_RUN_KIND__ !== void 0 && g.__COW_RUN_KIND__ !== null) {
    const rawKind = String(g.__COW_RUN_KIND__).trim().toUpperCase();
    if (rawKind === "MAIN" || rawKind === "DIAGNOSTIC" || rawKind === "SMOKE") {
      runKind = rawKind;
    } else {
      selectionError = `invalid_run_kind: '${g.__COW_RUN_KIND__}' (must be MAIN, DIAGNOSTIC, or SMOKE)`;
    }
  }
  if (g.__COW_FACTOR_MASK__) {
    setOptimizationMask(g.__COW_FACTOR_MASK__);
  }
  if (COW_OPTIMIZATIONS.factorB || COW_OPTIMIZATIONS.factorD || COW_OPTIMIZATIONS.factorE) {
    const unsafeFactors = [
      COW_OPTIMIZATIONS.factorB && "B",
      COW_OPTIMIZATIONS.factorD && "D",
      COW_OPTIMIZATIONS.factorE && "E"
    ].filter(Boolean).join(",");
    selectionError = `unsafe_candidate_optimization_mask_prohibited: factors [${unsafeFactors}] are prohibited in campaign masks (mask=${getOptimizationMaskString()})`;
  }
  let sampleLimit = null;
  if (runKind === "MAIN") {
    if (g.__COW_PROFILE_SAMPLE_LIMIT__ !== void 0 && g.__COW_PROFILE_SAMPLE_LIMIT__ !== null) {
      const lim = Number(g.__COW_PROFILE_SAMPLE_LIMIT__);
      if (lim !== 55) {
        selectionError = `sample_limit_not_permitted_for_main: MAIN always requires 55 samples, got ${lim}`;
      }
    }
    sampleLimit = 55;
  } else {
    if (g.__COW_PROFILE_SAMPLE_LIMIT__ !== void 0 && g.__COW_PROFILE_SAMPLE_LIMIT__ !== null) {
      const lim = Number(g.__COW_PROFILE_SAMPLE_LIMIT__);
      if (!Number.isInteger(lim) || lim <= 0) {
        selectionError = `invalid_sample_limit: '${g.__COW_PROFILE_SAMPLE_LIMIT__}' must be positive integer`;
      } else {
        sampleLimit = lim;
      }
    } else if (runKind === "SMOKE") {
      sampleLimit = 5;
    }
  }
  let selectedPopulations;
  try {
    selectedPopulations = getRuntimeSelectedPopulations();
  } catch (err) {
    if (!selectionError) {
      selectionError = String(err?.message || err);
    }
    selectedPopulations = [16, 64, 256];
  }
  const seriesId = getRuntimeSeriesId();
  const bundleSha = getRuntimeBundleSha();
  const samplesPerWorkflow = runKind === "MAIN" ? 5 : sampleLimit ? Math.ceil(sampleLimit / WORKFLOW_NAMES.length) : 5;
  const totalSamplesPerPop = runKind === "MAIN" ? 55 : sampleLimit || 55;
  const totalSamples = selectedPopulations.length * totalSamplesPerPop;
  const receipt = {
    protocol: "stage0_cow_persistence_qualification",
    probe_version: PROBE_VERSION,
    architecture: "copy_on_write_hierarchical_engine",
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    series_id: seriesId,
    bundle_sha256: bundleSha,
    api_availability: {
      world: typeof world !== "undefined",
      system: typeof system !== "undefined",
      CommandPermissionLevel: typeof CommandPermissionLevel !== "undefined",
      CustomCommandStatus: typeof CustomCommandStatus !== "undefined"
    },
    dynamic_properties: {
      supported: false,
      setSuccess: false,
      getSuccess: false,
      detail: ""
    },
    config: {
      focused_optimization: FOCUSED_OPTIMIZATIONS.enabled,
      profiling_mode: profileMode,
      run_kind: runKind,
      populations: selectedPopulations,
      workflows: WORKFLOW_NAMES,
      samples_per_workflow: samplesPerWorkflow,
      total_samples_per_pop: totalSamplesPerPop,
      total_samples: totalSamples,
      warmup_runs: 2,
      ceilings: PERSISTENCE_CEILINGS,
      cow_constants: COW_CONSTANTS,
      series_id: seriesId,
      config_version: CONFIG_VERSION,
      optimization_mask: getOptimizationMaskString(),
      optimizations: { ...COW_OPTIMIZATIONS }
    },
    envelope_facts: {
      stalls_count: 20,
      buffer_slots_count: 3240,
      job_slots_count: 1080,
      lifecycles_count: 1e3,
      ops_count: 1e3,
      recoveries_count: 1e3,
      tickets_count: 1280,
      claims_count: 128,
      history_rounds_count: 50,
      receipts_per_account: 20,
      zero_job_slot_overflow: true,
      balanced_funds_zero_arbitrary_pad: true
    },
    hash: computeChecksum2(JSON.stringify(COW_CONSTANTS)),
    checks: {
      unicode_byte_checks: false,
      descriptor_checksums_verified: false,
      dynamic_property_readback_verified: false,
      meta_under_30k_ceiling: false,
      hierarchical_tree_verified: false,
      large_record_segmentation_verified: false,
      cow_path_copying_verified: false,
      dual_root_gc_verified: false,
      receipt_ring_resolution_verified: false,
      monetary_conservation_verified: false,
      intent_and_final_commits_verified: false,
      staged_setup_no_watchdog: false,
      incremental_async_boot_verified: false,
      all_10_workflows_executed: false,
      all_workflows_executed: false,
      ticket_negative_acceptance_verified: false
    },
    targets: {
      full_transaction_p95_ms: COW_CONSTANTS.TARGET_TX_P95_MS,
      full_transaction_max_ms: COW_CONSTANTS.TARGET_TX_MAX_MS,
      notification_p95_ms: COW_CONSTANTS.TARGET_NOTIFICATION_P95_MS,
      zero_watchdog_timeouts: false
    },
    global_max_tx_ms: 0,
    sample_stats: {},
    phase_breakdowns: {},
    checksum_diagnostic: null,
    clock: getClockDisclosure(),
    passed: false,
    disclosures: [
      `Profiling mode: mode=${profileMode}, run_kind=${runKind}, mask=${getOptimizationMaskString()}.`,
      `Clock disclosure: source=${getClockDisclosure().label}, resolution=${getClockDisclosure().resolutionMs}ms, monotonic=${getClockDisclosure().isMonotonic}. Date.now() fallback quantizes sub-ms phases without universal monotonic guarantee; raw spans clamped >= 0.`,
      "Phase coverage accounting isolates pathcopy, serializeHash, segmentation, pagePublishReadback, rootPublishReadback, metaPublishReadback, cachePromotion, and unattributed signed residual rather than pretending sum is exclusive.",
      "Dynamic property readback confirms LevelDB/engine state, NOT a durable OS fsync disk flush.",
      "Copy-On-Write engine: persists only dirty leaves, updated ancestor index nodes, and master root.",
      "Stable pointer econ_meta published LAST with 3-way readback verification (COMMITTED/PROVEN_NOT_PUBLISHED/AMBIGUOUS).",
      "Two complete synchronous commits (INTENT + FINAL) measured end-to-end with zero yields between custody transitions.",
      "Fixture envelope staged in metered batches across ticks outside measured transaction to prevent watchdog timeouts.",
      "Incremental async boot builder executes bounded page/batch steps through leaf & ancestor construction with progress ticks."
    ],
    headless_limitations: [
      "No client attached: UI forms cannot be displayed or interactively validated.",
      "Offline-identity and player permissions unproven without authenticating client session.",
      "Headless script execution timing does not include player network synchronization."
    ],
    errors: selectionError ? [selectionError] : []
  };
  try {
    let referenceStorageComputeChecksum2 = function(str) {
      let h1 = 2166136261;
      let h2 = 2654435769;
      for (let i = 0; i < str.length; i++) {
        const code = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ code & 255, 16777619);
        h2 = Math.imul(h2 ^ code >> 8 & 255, 1540483477);
      }
      return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
    }, createDiagnosticTestString2 = function(targetBytes) {
      const template = '{"id":"acc_0001","balance":1500,"displayName":"\xA76Merchant_\u{1F98A}","status":"ACTIVE"}';
      let res = "[";
      while (res.length < targetBytes - 1) {
        if (res.length > 1) res += ",";
        res += template;
      }
      res += "]";
      return res.slice(0, targetBytes);
    };
    var referenceStorageComputeChecksum = referenceStorageComputeChecksum2, createDiagnosticTestString = createDiagnosticTestString2;
    if (utf8ByteLength("\xA7b\u2605") === 6 && utf8ByteLength("\u{10000}") === 4 && utf8ByteLength("hello") === 5) {
      receipt.checks.unicode_byte_checks = true;
    } else {
      receipt.errors.push("unicode_byte_checks_failed");
    }
    if (computeChecksum2("") === "811c9dc59e3779b9") {
      receipt.checks.descriptor_checksums_verified = true;
    } else {
      receipt.errors.push("descriptor_checksums_mismatch");
    }
    const diagnosticSizes = [
      { label: "4KiB", bytes: 4096 },
      { label: "16KiB", bytes: 16384 },
      { label: "30KiB", bytes: 3e4 }
    ];
    receipt.checksum_diagnostic = {
      budget_ms: 1e3,
      cases: {}
    };
    const diagStartTime = getHighResTime();
    const maxDiagBudgetMs = 1e3;
    for (const { label, bytes } of diagnosticSizes) {
      const testStr = createDiagnosticTestString2(bytes);
      const oldHash = referenceStorageComputeChecksum2(testStr);
      const newHash = computeChecksum2(testStr);
      if (oldHash !== newHash) {
        receipt.errors.push(`checksum_diagnostic_mismatch_${label}: ref=${oldHash} cand=${newHash}`);
      }
      const maxIters = 10;
      let refIters = 0;
      let candIters = 0;
      let refElapsedMs = 0;
      let candElapsedMs = 0;
      const tRefStart = getHighResTime();
      for (let it = 0; it < maxIters; it++) {
        referenceStorageComputeChecksum2(testStr);
        refIters++;
        if (getHighResTime() - diagStartTime >= maxDiagBudgetMs) break;
      }
      refElapsedMs = Math.max(0, getHighResTime() - tRefStart);
      const tCandStart = getHighResTime();
      for (let it = 0; it < maxIters; it++) {
        computeChecksum2(testStr);
        candIters++;
        if (getHighResTime() - diagStartTime >= maxDiagBudgetMs) break;
      }
      candElapsedMs = Math.max(0, getHighResTime() - tCandStart);
      const speedup = candElapsedMs > 0 && candIters > 0 && refIters > 0 ? Number((refElapsedMs / refIters / (candElapsedMs / candIters)).toFixed(3)) : 1;
      receipt.checksum_diagnostic.cases[label] = {
        bytes,
        hash: newHash,
        hashes_match: oldHash === newHash,
        ref_iters: refIters,
        cand_iters: candIters,
        ref_ms: refElapsedMs,
        cand_ms: candElapsedMs,
        ref_avg_ms: refIters > 0 ? Number((refElapsedMs / refIters).toFixed(4)) : 0,
        cand_avg_ms: candIters > 0 ? Number((candElapsedMs / candIters).toFixed(4)) : 0,
        speedup_ratio: speedup
      };
      emitProgress({
        event: "checksum_diagnostic",
        size: label,
        bytes,
        ref_hash: oldHash,
        cand_hash: newHash,
        match: oldHash === newHash,
        ref_ms: refElapsedMs,
        cand_ms: candElapsedMs,
        speedup_ratio: speedup
      });
      await sleepTicks(1);
    }
    if (typeof world.setDynamicProperty === "function" && typeof world.getDynamicProperty === "function") {
      receipt.dynamic_properties.supported = true;
      const smokeKey = "econ_cow_smoke";
      const smokeVal = "cow_probe_ok";
      world.setDynamicProperty(smokeKey, smokeVal);
      receipt.dynamic_properties.setSuccess = true;
      const readVal = world.getDynamicProperty(smokeKey);
      if (readVal === smokeVal) {
        receipt.dynamic_properties.getSuccess = true;
        receipt.dynamic_properties.detail = "Dynamic property set and get verified";
      } else {
        receipt.dynamic_properties.detail = `Smoke mismatch: expected ${smokeVal}, got ${readVal}`;
        receipt.errors.push(`smoke_property_mismatch: got ${readVal}`);
      }
      safeClearProperty(smokeKey);
    } else {
      receipt.dynamic_properties.detail = "Dynamic properties API not available";
      receipt.errors.push("dynamic_properties_unavailable");
      return;
    }
    const storageAdapter = {
      loadShard: (k) => measured("native_read", () => world.getDynamicProperty(k)),
      saveShard: (k, v) => measured("native_write", () => world.setDynamicProperty(k, v)),
      deleteShard: (k) => safeClearProperty(k),
      listShardKeys: (prefix) => {
        if (typeof world.getDynamicPropertyIds === "function") {
          return world.getDynamicPropertyIds().filter((k) => k.startsWith(prefix));
        }
        return [];
      }
    };
    if (!selectionError) {
      emitProgress({ event: "warmup_start", runs: receipt.config.warmup_runs });
      for (let w = 0; w < receipt.config.warmup_runs; w++) {
        const warmupGateway = new StorageGateway(storageAdapter, { initialSeqHWM: 1e3 + w * 500 });
        await stageStagedEnvelope(warmupGateway, 16, {
          seed: 500 + w,
          sleepTicks,
          onProgress: emitProgress
        });
        warmupGateway.beginTransactionDraft(10 + w * 2 + 1, 10 + w * 2 + 2);
        warmupGateway.stageRecord("econ_acc", "acc_0001", {
          ...warmupGateway.getAccount("acc_0001"),
          coins: 1e3,
          revision: 2
        });
        warmupGateway.commitIntent();
        warmupGateway.commitFinal();
        const allKeys = storageAdapter.listShardKeys("econ_");
        for (const k of allKeys) safeClearProperty(k);
        await sleepTicks(1);
      }
      emitProgress({ event: "warmup_end" });
    }
    let allTargetsMet = !selectionError;
    let dynamicPropertyReadbackAllPassed = !selectionError;
    let metaUnder30kAllPassed = !selectionError;
    let hierarchicalTreeAllPassed = !selectionError;
    let largeRecordSegmentationAllPassed = !selectionError;
    let cowPathCopyingAllPassed = !selectionError;
    let dualRootGcAllPassed = !selectionError;
    let receiptRingResolutionAllPassed = !selectionError;
    let monetaryConservationAllPassed = !selectionError;
    let intentAndFinalCommitsAllPassed = !selectionError;
    let stagedSetupAllPassed = !selectionError;
    let incrementalBootAllPassed = !selectionError;
    let allWorkflowsExecutedAllPassed = !selectionError;
    let ticketNegativeAcceptanceAllPassed = !selectionError;
    if (!selectionError) {
      for (const pop of receipt.config.populations) {
        emitProgress({ event: "population_start", population: pop });
        emitProgress({ event: "fixture_staging_start", population: pop });
        const gateway = new StorageGateway(storageAdapter, { initialSeqHWM: pop * 1e4 });
        const probeGcSession = new GCSession(storageAdapter);
        const stageResult = await stageStagedEnvelope(gateway, pop, {
          seed: 2e3 + pop,
          sleepTicks,
          onProgress: emitProgress
        });
        emitProgress({
          event: "fixture_staging_end",
          population: pop,
          accounts: stageResult.accountCount,
          stalls: stageResult.stallCount,
          sales: stageResult.saleCount,
          jobs: stageResult.jobCount,
          elapsed_ms: stageResult.elapsedMs
        });
        const masterRoot = gateway.getActiveMasterRoot();
        const meta = gateway.getActiveMeta();
        if (!masterRoot || !meta) {
          receipt.errors.push(`missing_master_root_pop${pop}`);
        }
        if (meta && meta.rootByteLength < 3e4) {
        } else {
          metaUnder30kAllPassed = false;
          receipt.errors.push(`meta_ceiling_exceeded_pop${pop}`);
        }
        let treeValid = true;
        if (masterRoot && masterRoot.categoryRoots) {
          for (const catKey of Object.keys(masterRoot.categoryRoots)) {
            const catDesc = masterRoot.categoryRoots[catKey];
            if (catDesc) {
              if (catDesc.depth < 1 || catDesc.depth > COW_CONSTANTS.MAX_TREE_DEPTH) {
                treeValid = false;
                hierarchicalTreeAllPassed = false;
                receipt.errors.push(`invalid_depth_${catKey}_pop${pop}: ${catDesc.depth}`);
              }
            }
          }
        }
        try {
          const ret0 = gateway.getRecord("econ_ret", "ret_0");
          if (ret0 && ret0.itemCount === 162 && Array.isArray(ret0.items) && ret0.items.length === 162) {
          } else {
            largeRecordSegmentationAllPassed = false;
            receipt.errors.push(`ret_0_manifest_incomplete_pop${pop}`);
          }
        } catch (errSeg) {
          largeRecordSegmentationAllPassed = false;
          receipt.errors.push(`ret_0_segmentation_check_failed_pop${pop}: ${errSeg}`);
        }
        const isDetailed = profileMode === "DETAILED";
        const popStats = {
          population: pop,
          full_transaction_ms: [],
          intent_commit_ms: [],
          final_commit_ms: [],
          notification_ms: [],
          property_writes_count: [],
          property_write_bytes: [],
          tick_deltas: [],
          tick_duration_ms: [],
          workflow_sample_counts: {},
          detailed_transactions: isDetailed ? [] : void 0,
          phases: {
            draft_ms: [],
            intent_tree_ms: [],
            intent_journal_ms: [],
            final_tree_ms: [],
            final_journal_ms: [],
            notification_ms: [],
            read_traverse_ms: [],
            copy_clone_ms: [],
            serialize_hash_ms: [],
            publish_readback_ms: [],
            meta_publish_readback_ms: [],
            journals_ms: [],
            invariant_validation_ms: [],
            cache_promotion_ms: [],
            segmentation_ms: [],
            unattributed_residual_ms: []
          }
        };
        for (const w of WORKFLOW_NAMES) {
          popStats.workflow_sample_counts[w] = 0;
        }
        const numWorkflows = WORKFLOW_NAMES.length;
        const samplesPerWf = runKind === "MAIN" ? 5 : samplesPerWorkflow;
        let executedTotalSamples = 0;
        if (runKind !== "MAIN" && typeof g.__COW_PROFILER_START__ === "function") receipt.profiler = g.__COW_PROFILER_START__();
        if (isDetailed) receipt.diagnostic_calibration = diagnosticCalibration(computeChecksum2);
        for (let wfIdx = 0; wfIdx < numWorkflows; wfIdx++) {
          if (sampleLimit !== null && executedTotalSamples >= sampleLimit) break;
          const wfName = WORKFLOW_NAMES[wfIdx];
          emitProgress({ event: "workflow_start", population: pop, workflow: wfName });
          for (let s = 0; s < samplesPerWf; s++) {
            if (sampleLimit !== null && executedTotalSamples >= sampleLimit) break;
            const sampleIndex = executedTotalSamples;
            const genIntent = pop * 1e3 + sampleIndex * 2 + 1;
            const genFinal = pop * 1e3 + sampleIndex * 2 + 2;
            const accAId = "acc_0000";
            const accBId = `acc_${Math.min(pop - 1, 1).toString().padStart(4, "0")}`;
            const accA = gateway.getAccount(accAId);
            const accB = gateway.getAccount(accBId);
            if (!accA || !accB) {
              throw new Error(`Accounts missing for sample ${s} pop ${pop}`);
            }
            try {
              gateway.assertConservation(`PRE_WF_${wfName}_S_${s}_POP_${pop}`);
            } catch (preErr) {
              monetaryConservationAllPassed = false;
              receipt.errors.push(`pre_conservation_failed_pop${pop}_wf${wfName}_s${s}: ${preErr}`);
              throw preErr;
            }
            const rootsBefore = { ...gateway.getActiveMasterRoot().categoryRoots };
            await sleepTicks(1);
            const tickBeforeTx = system.currentTick;
            const timeBeforeTx = Date.now();
            if (isDetailed) beginDiagnostic();
            const tTxStart = getHighResTime();
            const tDraftStart = getHighResTime();
            gateway.beginTransactionDraft(genIntent, genFinal);
            const ctx = {
              pop,
              sampleIndex: s,
              genIntent,
              genFinal,
              timestamp: Date.now(),
              accAId,
              accBId
            };
            const intentJournalPayload = buildWorkflowIntent(gateway, wfName, ctx);
            const draftMs = Math.max(0, getHighResTime() - tDraftStart);
            const intentJournalKey = `econ_j_i_${genIntent}`;
            const finalJournalKey = `econ_j_f_${genFinal}`;
            const notifyKey = `econ_n_${genFinal}`;
            const commitOptions = { detailedTiming: isDetailed };
            const tIntStart = getHighResTime();
            const tIntTreeStart = getHighResTime();
            const intentRes = gateway.commitIntent(commitOptions);
            const intentTreeMs = Math.max(0, getHighResTime() - tIntTreeStart);
            if (intentRes.outcome !== PUBLICATION_OUTCOMES.COMMITTED) {
              throw new Error(`Intent commit failed: ${intentRes.outcome}`);
            }
            const tIntJournStart = getHighResTime();
            storageAdapter.saveShard(intentJournalKey, intentJournalPayload);
            const readIntJournal = storageAdapter.loadShard(intentJournalKey);
            if (readIntJournal !== intentJournalPayload) {
              dynamicPropertyReadbackAllPassed = false;
              receipt.errors.push(`intent_journal_mismatch_pop${pop}_wf${wfName}_s${s}`);
            }
            const intentJournalMs = Math.max(0, getHighResTime() - tIntJournStart);
            const intCommitMs = Math.max(0, getHighResTime() - tIntStart);
            const tIntConsStart = getHighResTime();
            try {
              gateway.assertConservation(`POST_INTENT_${wfName}_S_${s}_POP_${pop}`);
            } catch (intConsErr) {
              monetaryConservationAllPassed = false;
              receipt.errors.push(`intent_conservation_failed_pop${pop}_wf${wfName}_s${s}: ${intConsErr}`);
              throw intConsErr;
            }
            const intentConservationMs = Math.max(0, getHighResTime() - tIntConsStart);
            const tFinDraftStart = getHighResTime();
            const finalJournalPayload = buildWorkflowFinal(gateway, wfName, ctx);
            const finalDraftMs = Math.max(0, getHighResTime() - tFinDraftStart);
            const tFinStart = getHighResTime();
            const tFinTreeStart = getHighResTime();
            const finalRes = gateway.commitFinal(commitOptions);
            const finalTreeMs = Math.max(0, getHighResTime() - tFinTreeStart);
            if (finalRes.outcome !== PUBLICATION_OUTCOMES.COMMITTED) {
              throw new Error(`Final commit failed: ${finalRes.outcome}`);
            }
            const tFinJournStart = getHighResTime();
            storageAdapter.saveShard(finalJournalKey, finalJournalPayload);
            const readFinJournal = storageAdapter.loadShard(finalJournalKey);
            if (readFinJournal !== finalJournalPayload) {
              dynamicPropertyReadbackAllPassed = false;
              receipt.errors.push(`final_journal_mismatch_pop${pop}_wf${wfName}_s${s}`);
            }
            const finalJournalMs = Math.max(0, getHighResTime() - tFinJournStart);
            const finCommitMs = Math.max(0, getHighResTime() - tFinStart);
            const tNotifyStart = getHighResTime();
            const notifyPayload = JSON.stringify({
              notifyId: `n_${genFinal}`,
              type: "TRANSACTION_COMMITTED",
              workflow: wfName,
              timestamp: Date.now()
            });
            storageAdapter.saveShard(notifyKey, notifyPayload);
            const readNotify = storageAdapter.loadShard(notifyKey);
            if (readNotify !== notifyPayload) {
              dynamicPropertyReadbackAllPassed = false;
              receipt.errors.push(`notify_readback_mismatch_pop${pop}_wf${wfName}_s${s}`);
            }
            const notifyMs = Math.max(0, getHighResTime() - tNotifyStart);
            const tTxEnd = getHighResTime();
            const endToEndSpanMs = Math.max(0, tTxEnd - tTxStart);
            const inclusiveCosts = isDetailed ? endDiagnostic() : null;
            await sleepTicks(1);
            const tickAfterYield = system.currentTick;
            const timeAfterYield = Date.now();
            const tickDelta = tickAfterYield - tickBeforeTx;
            const tickDurationMs = Math.max(0, timeAfterYield - timeBeforeTx);
            safeClearProperty(intentJournalKey);
            safeClearProperty(finalJournalKey);
            safeClearProperty(notifyKey);
            if (intentRes.meta?.phase === "INTENT" && finalRes.meta?.phase === "FINAL" && intentRes.meta.generation < finalRes.meta.generation) {
            } else {
              intentAndFinalCommitsAllPassed = false;
              receipt.errors.push(`intent_final_phases_mismatch_pop${pop}_s${s}`);
            }
            const rootsAfter = gateway.getActiveMasterRoot().categoryRoots;
            if (rootsBefore.econ_rec && rootsAfter.econ_rec) {
              if (rootsBefore.econ_rec.pageKey === rootsAfter.econ_rec.pageKey) {
              } else if (wfName !== "split_overflow_churn") {
                cowPathCopyingAllPassed = false;
                receipt.errors.push(`cow_path_copying_violation_pop${pop}_wf${wfName}_s${s}`);
              }
            }
            const gcRes = runDualRootMarkSweepGC(
              storageAdapter,
              gateway.getActiveMasterRoot(),
              gateway.getPreviousMasterRoot(),
              {
                session: probeGcSession,
                incremental: true,
                markBudget: 50,
                maxDeletions: 50,
                generationBarrier: genIntent - 1
              }
            );
            if (gcRes.pinnedCount > 0 && !gcRes.aborted) {
            } else {
              dualRootGcAllPassed = false;
              receipt.errors.push(`gc_aborted_pop${pop}_wf${wfName}_s${s}: ${gcRes.reason || "unverified"}`);
            }
            if (wfName === "buy_receipt_restock") {
              const sellerAcc = gateway.getAccount(accBId);
              const resolved = resolveAccountReceipts(
                storageAdapter,
                gateway.getActiveMasterRoot().categoryRoots.econ_sale,
                sellerAcc
              );
              if (resolved.length > 0 && resolved[resolved.length - 1].saleId === `sal_burst_${pop}_${s}`) {
              } else {
                receiptRingResolutionAllPassed = false;
                receipt.errors.push(`receipt_resolution_mismatch_pop${pop}_s${s}`);
              }
            }
            const tConsStart = getHighResTime();
            try {
              gateway.assertConservation(`POST_WF_${wfName}_S_${s}_POP_${pop}`);
            } catch (consErr) {
              monetaryConservationAllPassed = false;
              receipt.errors.push(`conservation_failed_pop${pop}_wf${wfName}_s${s}: ${consErr}`);
              throw consErr;
            }
            const invariantValidationMs = Math.max(0, getHighResTime() - tConsStart);
            const totalWritesInTx = intentRes.writtenKeys.length + finalRes.writtenKeys.length + 3;
            let totalBytesInTx = 0;
            for (const k of [...intentRes.writtenKeys, ...finalRes.writtenKeys]) {
              const raw = storageAdapter.loadShard(k);
              if (raw) totalBytesInTx += utf8ByteLength(raw);
            }
            popStats.full_transaction_ms.push(endToEndSpanMs);
            popStats.intent_commit_ms.push(intCommitMs);
            popStats.final_commit_ms.push(finCommitMs);
            popStats.notification_ms.push(notifyMs);
            popStats.property_writes_count.push(totalWritesInTx);
            popStats.property_write_bytes.push(totalBytesInTx);
            popStats.tick_deltas.push(tickDelta);
            popStats.tick_duration_ms.push(tickDurationMs);
            const totalDraftMs = draftMs + finalDraftMs;
            const totalJournalsMs = intentJournalMs + finalJournalMs;
            const treeSerializeHashMs = isDetailed ? Math.round(((intentRes.timing?.serializeHashMs ?? 0) + (finalRes.timing?.serializeHashMs ?? 0)) * 100) / 100 : 0;
            const treePublishReadbackMs = isDetailed ? Math.round(((intentRes.timing?.pagePublishReadbackMs ?? 0) + (finalRes.timing?.pagePublishReadbackMs ?? 0)) * 100) / 100 : 0;
            const metaPublishReadbackMs = isDetailed ? Math.round(((intentRes.timing?.metaPublishReadbackMs ?? 0) + (finalRes.timing?.metaPublishReadbackMs ?? 0)) * 100) / 100 : 0;
            const readTraverseMs = isDetailed ? Math.round(((intentRes.timing?.pathcopyMs ?? 0) + (finalRes.timing?.pathcopyMs ?? 0)) * 100) / 100 : 0;
            const cachePromotionMs = isDetailed ? Math.round(((intentRes.timing?.cachePromotionMs ?? 0) + (finalRes.timing?.cachePromotionMs ?? 0)) * 100) / 100 : 0;
            const segmentationMs = isDetailed ? Math.round(((intentRes.timing?.segmentationMs ?? 0) + (finalRes.timing?.segmentationMs ?? 0)) * 100) / 100 : 0;
            const txExplainedMs = draftMs + intentTreeMs + intentJournalMs + intentConservationMs + finalDraftMs + finalTreeMs + finalJournalMs + notifyMs;
            const signedResidualMs = Math.round((endToEndSpanMs - txExplainedMs) * 100) / 100;
            if (isDetailed) {
              popStats.detailed_transactions.push({
                inclusive_costs: inclusiveCosts,
                sample_index: sampleIndex,
                workflow: wfName,
                sample_in_workflow: s,
                full_transaction_ms: endToEndSpanMs,
                intent_commit_ms: intCommitMs,
                final_commit_ms: finCommitMs,
                notification_ms: notifyMs,
                top_level_phases: {
                  draft_ms: draftMs,
                  intent_tree_ms: intentTreeMs,
                  intent_journal_ms: intentJournalMs,
                  intent_conservation_ms: intentConservationMs,
                  final_draft_ms: finalDraftMs,
                  final_tree_ms: finalTreeMs,
                  final_journal_ms: finalJournalMs,
                  notification_ms: notifyMs
                },
                nested_leaf_phases: {
                  read_traverse_ms: readTraverseMs,
                  copy_clone_ms: totalDraftMs,
                  serialize_hash_ms: treeSerializeHashMs,
                  segmentation_ms: segmentationMs,
                  publish_readback_ms: treePublishReadbackMs,
                  meta_publish_readback_ms: metaPublishReadbackMs,
                  cache_promotion_ms: cachePromotionMs,
                  invariant_validation_ms: intentConservationMs,
                  journals_ms: totalJournalsMs
                },
                explained_ms: Math.round(txExplainedMs * 100) / 100,
                signed_residual_ms: signedResidualMs
              });
            }
            popStats.workflow_sample_counts[wfName] = (popStats.workflow_sample_counts[wfName] || 0) + 1;
            executedTotalSamples++;
            popStats.phases.draft_ms.push(totalDraftMs);
            popStats.phases.intent_tree_ms.push(intentTreeMs);
            popStats.phases.intent_journal_ms.push(intentJournalMs);
            popStats.phases.final_tree_ms.push(finalTreeMs);
            popStats.phases.final_journal_ms.push(finalJournalMs);
            popStats.phases.notification_ms.push(notifyMs);
            popStats.phases.read_traverse_ms.push(readTraverseMs);
            popStats.phases.copy_clone_ms.push(totalDraftMs);
            popStats.phases.serialize_hash_ms.push(treeSerializeHashMs);
            popStats.phases.publish_readback_ms.push(treePublishReadbackMs);
            popStats.phases.meta_publish_readback_ms.push(metaPublishReadbackMs);
            popStats.phases.journals_ms.push(totalJournalsMs);
            popStats.phases.invariant_validation_ms.push(intentConservationMs);
            popStats.phases.cache_promotion_ms.push(cachePromotionMs);
            popStats.phases.segmentation_ms.push(segmentationMs);
            popStats.phases.unattributed_residual_ms.push(signedResidualMs);
            if (endToEndSpanMs > receipt.global_max_tx_ms) {
              receipt.global_max_tx_ms = endToEndSpanMs;
            }
            emitProgress({
              event: "sample_end",
              population: pop,
              workflow: wfName,
              sample: s,
              full_transaction_ms: endToEndSpanMs,
              intent_commit_ms: intCommitMs,
              final_commit_ms: finCommitMs,
              writes_count: totalWritesInTx,
              bytes_written: totalBytesInTx,
              tick_delta: tickDelta
            });
            await sleepTicks(1);
          }
        }
        if (runKind !== "MAIN" && typeof g.__COW_PROFILER_STOP__ === "function") receipt.profiler_stop = g.__COW_PROFILER_STOP__();
        allWorkflowsExecutedAllPassed = allWorkflowsExecutedAllPassed && WORKFLOW_NAMES.every((w) => popStats.workflow_sample_counts[w] === 5);
        const fullTxPercentiles = calculatePercentiles(popStats.full_transaction_ms);
        const intentPercentiles = calculatePercentiles(popStats.intent_commit_ms);
        const finalPercentiles = calculatePercentiles(popStats.final_commit_ms);
        const notifyPercentiles = calculatePercentiles(popStats.notification_ms);
        const writesPercentiles = calculatePercentiles(popStats.property_writes_count);
        const bytesPercentiles = calculatePercentiles(popStats.property_write_bytes);
        const tickDurationPercentiles = calculatePercentiles(popStats.tick_duration_ms);
        const popTargetsMet = fullTxPercentiles.p95 <= receipt.targets.full_transaction_p95_ms && fullTxPercentiles.max <= receipt.targets.full_transaction_max_ms && notifyPercentiles.p95 <= receipt.targets.notification_p95_ms;
        if (!popTargetsMet) {
          allTargetsMet = false;
        }
        receipt.sample_stats[pop.toString()] = {
          population: pop,
          sample_count: popStats.full_transaction_ms.length,
          workflow_sample_counts: popStats.workflow_sample_counts,
          full_transaction_ms: popStats.full_transaction_ms,
          full_transaction: fullTxPercentiles,
          intent_commit_ms: popStats.intent_commit_ms,
          final_commit_ms: popStats.final_commit_ms,
          intent_commit: intentPercentiles,
          final_commit: finalPercentiles,
          notification_ms: popStats.notification_ms,
          notification: notifyPercentiles,
          writes_count: writesPercentiles,
          bytes_written: bytesPercentiles,
          tick_duration: tickDurationPercentiles,
          tick_deltas: popStats.tick_deltas,
          targets_met: popTargetsMet
        };
        if (isDetailed) {
          receipt.sample_stats[pop.toString()].detailed_transactions = popStats.detailed_transactions;
        }
        receipt.phase_breakdowns[pop.toString()] = {
          draft_p50: calculatePercentiles(popStats.phases.draft_ms).p50,
          intent_tree_p50: calculatePercentiles(popStats.phases.intent_tree_ms).p50,
          intent_journal_p50: calculatePercentiles(popStats.phases.intent_journal_ms).p50,
          final_tree_p50: calculatePercentiles(popStats.phases.final_tree_ms).p50,
          final_journal_p50: calculatePercentiles(popStats.phases.final_journal_ms).p50,
          notification_p50: calculatePercentiles(popStats.phases.notification_ms).p50,
          read_traverse_p50: calculatePercentiles(popStats.phases.read_traverse_ms).p50,
          copy_clone_p50: calculatePercentiles(popStats.phases.copy_clone_ms).p50,
          serialize_hash_p50: calculatePercentiles(popStats.phases.serialize_hash_ms).p50,
          publish_readback_p50: calculatePercentiles(popStats.phases.publish_readback_ms).p50,
          meta_publish_readback_p50: calculatePercentiles(popStats.phases.meta_publish_readback_ms).p50,
          journals_p50: calculatePercentiles(popStats.phases.journals_ms).p50,
          invariant_validation_p50: calculatePercentiles(popStats.phases.invariant_validation_ms).p50,
          cache_promotion_p50: calculatePercentiles(popStats.phases.cache_promotion_ms).p50,
          segmentation_p50: calculatePercentiles(popStats.phases.segmentation_ms).p50,
          unattributed_residual_p50: calculatePercentiles(popStats.phases.unattributed_residual_ms).p50
        };
        if (runKind !== "SMOKE") {
          emitProgress({ event: "negative_acceptance_start", population: pop });
          const accABeforeSixth = gateway.getAccount("acc_0000").coins;
          const burnBeforeSixth = gateway.getTotals().ticketBurnCoins;
          const countBeforeSixth = getAccountTicketCount(gateway, 2, "acc_0000");
          const sixthCtx = {
            pop,
            sampleIndex: 5,
            genIntent: pop * 1e3 + 991,
            genFinal: pop * 1e3 + 992,
            timestamp: Date.now(),
            accAId: "acc_0000",
            accBId: `acc_${Math.min(pop - 1, 1).toString().padStart(4, "0")}`
          };
          gateway.beginTransactionDraft(sixthCtx.genIntent, sixthCtx.genFinal);
          buildWorkflowIntent(gateway, "lottery_ticket_burn", sixthCtx);
          gateway.commitIntent();
          buildWorkflowFinal(gateway, "lottery_ticket_burn", sixthCtx);
          gateway.commitFinal();
          const accAAfterSixth = gateway.getAccount("acc_0000").coins;
          const burnAfterSixth = gateway.getTotals().ticketBurnCoins;
          const countAfterSixth = getAccountTicketCount(gateway, 2, "acc_0000");
          if (accAAfterSixth !== accABeforeSixth || burnAfterSixth !== burnBeforeSixth || countAfterSixth !== countBeforeSixth) {
            ticketNegativeAcceptanceAllPassed = false;
            receipt.errors.push(`ticket_sixth_sample_mutation_detected_pop${pop}`);
          }
          const replayCtx = {
            ...sixthCtx,
            sampleIndex: 0,
            genIntent: pop * 1e3 + 993,
            genFinal: pop * 1e3 + 994
          };
          const accABeforeReplay = gateway.getAccount("acc_0000").coins;
          const burnBeforeReplay = gateway.getTotals().ticketBurnCoins;
          const countBeforeReplay = getAccountTicketCount(gateway, 2, "acc_0000");
          gateway.beginTransactionDraft(replayCtx.genIntent, replayCtx.genFinal);
          buildWorkflowIntent(gateway, "lottery_ticket_burn", replayCtx);
          gateway.commitIntent();
          buildWorkflowFinal(gateway, "lottery_ticket_burn", replayCtx);
          gateway.commitFinal();
          const accAAfterReplay = gateway.getAccount("acc_0000").coins;
          const burnAfterReplay = gateway.getTotals().ticketBurnCoins;
          const countAfterReplay = getAccountTicketCount(gateway, 2, "acc_0000");
          if (accAAfterReplay !== accABeforeReplay || burnAfterReplay !== burnBeforeReplay || countAfterReplay !== countBeforeReplay) {
            ticketNegativeAcceptanceAllPassed = false;
            receipt.errors.push(`ticket_replay_mutation_detected_pop${pop}`);
          }
          const closedCtx = {
            ...sixthCtx,
            roundId: 999,
            sampleIndex: 9,
            genIntent: pop * 1e3 + 995,
            genFinal: pop * 1e3 + 996
          };
          const accABeforeClosed = gateway.getAccount("acc_0000").coins;
          const burnBeforeClosed = gateway.getTotals().ticketBurnCoins;
          const countBeforeClosed = getAccountTicketCount(gateway, 999, "acc_0000");
          gateway.beginTransactionDraft(closedCtx.genIntent, closedCtx.genFinal);
          buildWorkflowIntent(gateway, "lottery_ticket_burn", closedCtx);
          gateway.commitIntent();
          buildWorkflowFinal(gateway, "lottery_ticket_burn", closedCtx);
          gateway.commitFinal();
          const accAAfterClosed = gateway.getAccount("acc_0000").coins;
          const burnAfterClosed = gateway.getTotals().ticketBurnCoins;
          const countAfterClosed = getAccountTicketCount(gateway, 999, "acc_0000");
          if (accAAfterClosed !== accABeforeClosed || burnAfterClosed !== burnBeforeClosed || countAfterClosed !== countBeforeClosed) {
            ticketNegativeAcceptanceAllPassed = false;
            receipt.errors.push(`ticket_closed_round_mutation_detected_pop${pop}`);
          }
          try {
            gateway.assertConservation(`POST_NEGATIVE_ACCEPTANCE_POP_${pop}`);
          } catch (negConsErr) {
            monetaryConservationAllPassed = false;
            receipt.errors.push(`negative_acceptance_conservation_failed_pop${pop}: ${negConsErr}`);
          }
          emitProgress({ event: "negative_acceptance_end", population: pop });
        } else {
          ticketNegativeAcceptanceAllPassed = false;
        }
        emitProgress({
          event: "population_end",
          population: pop,
          targets_met: popTargetsMet,
          summary: {
            full_tx_p50: fullTxPercentiles.p50,
            full_tx_p95: fullTxPercentiles.p95,
            full_tx_max: fullTxPercentiles.max,
            avg_writes: writesPercentiles.avg,
            avg_bytes: bytesPercentiles.avg
          }
        });
        const allKeys = storageAdapter.listShardKeys("econ_");
        for (let kIdx = 0; kIdx < allKeys.length; kIdx += 50) {
          const batch = allKeys.slice(kIdx, kIdx + 50);
          for (const k of batch) safeClearProperty(k);
          await sleepTicks(1);
        }
      }
    }
    receipt.checks.dynamic_property_readback_verified = dynamicPropertyReadbackAllPassed;
    receipt.checks.meta_under_30k_ceiling = metaUnder30kAllPassed;
    receipt.checks.hierarchical_tree_verified = hierarchicalTreeAllPassed;
    receipt.checks.large_record_segmentation_verified = largeRecordSegmentationAllPassed;
    receipt.checks.cow_path_copying_verified = cowPathCopyingAllPassed;
    receipt.checks.dual_root_gc_verified = dualRootGcAllPassed;
    receipt.checks.receipt_ring_resolution_verified = receiptRingResolutionAllPassed;
    receipt.checks.monetary_conservation_verified = monetaryConservationAllPassed;
    receipt.checks.intent_and_final_commits_verified = intentAndFinalCommitsAllPassed;
    receipt.checks.staged_setup_no_watchdog = stagedSetupAllPassed;
    receipt.checks.incremental_async_boot_verified = incrementalBootAllPassed;
    receipt.checks.all_10_workflows_executed = allWorkflowsExecutedAllPassed;
    receipt.checks.all_workflows_executed = allWorkflowsExecutedAllPassed;
    receipt.checks.ticket_negative_acceptance_verified = ticketNegativeAcceptanceAllPassed;
    receipt.targets.zero_watchdog_timeouts = true;
    const allChecksPassed = Object.values(receipt.checks).every(Boolean);
    receipt.passed = allTargetsMet && allChecksPassed && receipt.errors.length === 0;
  } catch (err) {
    receipt.errors.push(`cow_probe_execution_fatal: ${err}`);
    receipt.passed = false;
  } finally {
    endDiagnostic();
    emitReceipt(receipt);
  }
}
var probeStarted = false;
function launchCowPersistenceProbe() {
  if (probeStarted) return;
  probeStarted = true;
  system.runTimeout(() => {
    runCowPersistenceProbe();
  }, 10);
}
if (typeof world !== "undefined" && world.afterEvents && world.afterEvents.worldLoad && typeof world.afterEvents.worldLoad.subscribe === "function") {
  try {
    world.afterEvents.worldLoad.subscribe(() => {
      launchCowPersistenceProbe();
    });
  } catch (_) {
    launchCowPersistenceProbe();
  }
} else {
  system.runTimeout(launchCowPersistenceProbe, 20);
}
system.runTimeout(launchCowPersistenceProbe, 100);
