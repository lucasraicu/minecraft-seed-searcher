// source/reviews/competitive-survival-2026-10-28/competitive_policy_restore.ts
import { world as world27, system as system20 } from "@minecraft/server";

// source/server-addons/economy/src/runtime/competitive_qualification.ts
var COMPETITIVE_NATIVE_PROOF_SHA256 = "38df6d67b110ed755dfddaa1bf62a3aaf62e6eed7239fca54f1ba43a2df05885";
function isNativeArenaHeightMoveQualified() {
  return true;
}
function isNativeShelfDisplayQualified() {
  return true;
}
function isNativeCatalogQualified() {
  return true;
}
function isNativeHuntingCacheQualified() {
  return true;
}
function isNativeStaffReserveQualified() {
  return true;
}
function isNativePracticeQualified() {
  return true;
}
function isNativeCompetitivePolicyQualified() {
  return true;
}

// source/server-addons/economy/src/core/listing_policy.ts
function listingBlockReason(typeId) {
  const id2 = typeId.trim().toLowerCase();
  if (id2.startsWith("effect99:")) return "Gravestones and grave keys can\u2019t be sold.";
  if (id2.startsWith("ba:")) return "The Advancements book can\u2019t be sold.";
  if (id2.startsWith("economy:")) return "Bank cards, compasses and other server items can\u2019t be sold.";
  return void 0;
}

// source/server-addons/economy/src/core/market_listing.ts
var MAX_PACK_COMPONENTS = 6;
var MAX_CHECKOUT_COPIES = 16;
var MAX_QUANTITY_OFFERS = 3;
var integer = (value, min, max, label) => {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw Error(`Invalid ${label}`);
};
var clone = (value) => JSON.parse(JSON.stringify(value));
function total(base, copies, offers) {
  let result = base * copies;
  for (const offer of offers) if (copies >= offer.minimumCopies) result = Math.min(result, Math.ceil(offer.totalCoins * copies / offer.minimumCopies));
  return result;
}
function validateQuantityOffers(base, offers) {
  integer(base, 1, 9999, "whole-listing price");
  if (!Array.isArray(offers) || offers.length > MAX_QUANTITY_OFFERS) throw Error("At most three quantity offers are allowed");
  const seen = /* @__PURE__ */ new Set();
  let previousQuantity = 1, previousTotal = base;
  for (const offer of offers) {
    if (!offer || typeof offer !== "object") throw Error("Invalid quantity offer");
    integer(offer.minimumCopies, 2, MAX_CHECKOUT_COPIES, "offer quantity");
    integer(offer.totalCoins, 1, 9999 * MAX_CHECKOUT_COPIES, "offer total");
    if (seen.has(offer.minimumCopies) || offer.minimumCopies <= previousQuantity || offer.totalCoins < previousTotal || offer.totalCoins * previousQuantity >= previousTotal * offer.minimumCopies || offer.totalCoins >= base * offer.minimumCopies) throw Error("Offers must have increasing quantities and totals below the base price");
    seen.add(offer.minimumCopies);
    previousQuantity = offer.minimumCopies;
    previousTotal = offer.totalCoins;
  }
  let previous = 0;
  for (let quantity = 1; quantity <= MAX_CHECKOUT_COPIES; quantity++) {
    const current2 = total(base, quantity, offers);
    if (current2 < previous) throw Error("A larger checkout cannot cost less than a smaller checkout");
    previous = current2;
  }
}
function validateListingCatalog(catalog, base) {
  if (!catalog || catalog.version !== 1 || catalog.kind !== void 0 && !["PACK", "LOT"].includes(catalog.kind) || typeof catalog.name !== "string" || !catalog.name.trim() || Array.from(catalog.name).length > 48 || /[\x00-\x1f\x7f§]/.test(catalog.name)) throw Error("Choose a listing name of at most48plain characters");
  if (!Array.isArray(catalog.components) || catalog.components.length < 1 || catalog.components.length > MAX_PACK_COMPONENTS) throw Error("A listing requires one to six exact components");
  for (const component of catalog.components) {
    if (!component || typeof component.identity !== "string" || !component.identity || component.identity.length > 12e3 || !component.preview || typeof component.preview.typeId !== "string" || !component.preview.typeId) throw Error("Exact component identity is unavailable");
    integer(component.nativeMaxStack, 1, 255, "native maximum stack");
    integer(component.quantity, 1, component.nativeMaxStack, "component quantity");
    if (component.preview.amount !== component.quantity) throw Error("Component preview quantity changed");
  }
  if (!Array.isArray(catalog.stock) || catalog.stock.length > MAX_CHECKOUT_COPIES) throw Error("A listing holds at most16complete copies");
  const copyIds = /* @__PURE__ */ new Set(), addresses = /* @__PURE__ */ new Set();
  for (const copy of catalog.stock) {
    if (!copy || typeof copy.copyId !== "string" || !copy.copyId || copy.copyId.length > 128 || copyIds.has(copy.copyId) || !Array.isArray(copy.escrowSlotKeys) || copy.escrowSlotKeys.length !== catalog.components.length) throw Error("Every stock copy needs one distinct custody address per component");
    copyIds.add(copy.copyId);
    for (const key2 of copy.escrowSlotKeys) {
      if (typeof key2 !== "string" || !key2.startsWith("esc_") || key2.length > 256 || addresses.has(key2)) throw Error("Sale stock cannot share custody addresses or use display samples");
      addresses.add(key2);
    }
  }
  validateQuantityOffers(base, catalog.offers);
}
function normalizeListing(lot, catalog) {
  if (catalog) {
    validateListingCatalog(catalog, lot.priceCoins);
    return clone(catalog);
  }
  return { version: 1, name: lot.itemPreview.nameTag || lot.itemPreview.typeId, components: [{ quantity: lot.count, nativeMaxStack: lot.count, identity: "legacy-native-slot", preview: { ...clone(lot.itemPreview), amount: lot.count } }], stock: lot.status === "ACTIVE" ? [{ copyId: lot.lotId, escrowSlotKeys: [lot.escrowSlotKey] }] : [], offers: [] };
}
function quoteListing(lot, copies, catalog) {
  integer(copies, 1, MAX_CHECKOUT_COPIES, "checkout quantity");
  if (lot.status !== "ACTIVE") throw Error("This listing is no longer available");
  const listing = normalizeListing(lot, catalog);
  if (listing.stock.length < copies) throw Error("Not enough complete listing copies remain");
  const priceCoins = total(lot.priceCoins, copies, listing.offers), baseCoins = lot.priceCoins * copies;
  return {
    lotId: lot.lotId,
    revision: lot.revision,
    copies,
    priceCoins,
    baseCoins,
    savingCoins: baseCoins - priceCoins,
    components: listing.components.map((c) => ({ quantity: c.quantity * copies, identity: c.identity, preview: { ...clone(c.preview), amount: c.quantity * copies } })),
    stock: clone(listing.stock.slice(0, copies))
  };
}

// source/server-addons/economy/src/core/market_recovery.ts
var clone2 = (value) => JSON.parse(JSON.stringify(value));
function validateRecoveryCargo(cargo) {
  if (!cargo || cargo.version !== 1) throw Error("Unsupported composite recovery");
  validateListingCatalog({ version: 1, name: cargo.name, components: cargo.components, stock: [], offers: [] }, 1);
  if (!Array.isArray(cargo.pieces) || cargo.pieces.length < 1 || cargo.pieces.length > 96) throw Error("Composite recovery requires one to96actual stock pieces");
  const keys = /* @__PURE__ */ new Set();
  for (const piece of cargo.pieces) {
    if (!piece || typeof piece.copyId !== "string" || !piece.copyId || piece.copyId.length > 128 || !Number.isSafeInteger(piece.component) || piece.component < 0 || piece.component >= cargo.components.length || typeof piece.escrowSlotKey !== "string" || !piece.escrowSlotKey.startsWith("esc_") || piece.escrowSlotKey.length > 256 || keys.has(piece.escrowSlotKey)) throw Error("Composite recovery custody identity changed");
    keys.add(piece.escrowSlotKey);
    if (piece.count !== cargo.components[piece.component].quantity || !Number.isSafeInteger(piece.delivered) || piece.delivered < 0 || piece.delivered > piece.count || !["PENDING", "INTENT", "CLAIMED", "BLOCKED"].includes(piece.phase) || piece.phase === "CLAIMED" !== (piece.delivered === piece.count)) throw Error("Composite recovery quantity evidence changed");
  }
}
function cargoFromListing(catalog) {
  const cargo = { version: 1, name: catalog.name, components: clone2(catalog.components), pieces: catalog.stock.flatMap((copy) => copy.escrowSlotKeys.map((escrowSlotKey, component) => ({ copyId: copy.copyId, component, escrowSlotKey, count: catalog.components[component].quantity, delivered: 0, phase: "PENDING" }))) };
  validateRecoveryCargo(cargo);
  return cargo;
}
function cargoRemaining(cargo) {
  validateRecoveryCargo(cargo);
  return cargo.pieces.reduce((sum, piece) => sum + piece.count - piece.delivered, 0);
}
function cargoClaimable(cargo) {
  validateRecoveryCargo(cargo);
  return cargo.pieces.some((piece) => piece.phase === "PENDING");
}

// source/server-addons/economy/src/core/types.ts
var DEFAULT_ECONOMY_CONFIG = {
  maxBalanceCoins: 2e9,
  minPriceCoins: 1,
  maxPriceCoins: 9999,
  maxLotsPerStall: 20,
  maxStallsPerAccount: 1,
  diamondToCoinRate: 10,
  maxShardBytes: 3e4,
  maxAuditLogEntries: 100,
  maxDisplayNameLength: 32,
  maxRecoveriesPerAccount: 50,
  maxTotalRecoveries: 1e3
};
var EconomyError = class extends Error {
  constructor(code, message, context) {
    super(message);
    this.code = code;
    this.context = context;
    this.name = "EconomyError";
  }
};
function ok(value) {
  return { ok: true, value };
}
function fail(code, message, context) {
  return { ok: false, error: new EconomyError(code, message, context) };
}

// source/server-addons/economy/src/core/cow_runtime.mjs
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
function parseKey(key2) {
  if (typeof key2 !== "string") return null;
  const match = /^(econ_[a-z0-9]+)_(\d+)_(\d+)_([0-9a-f]{8})$/.exec(key2);
  if (!match) return null;
  return {
    prefix: match[1],
    generation: parseInt(match[2], 10),
    sequence: parseInt(match[3], 10),
    hash8: match[4]
  };
}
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
function getCachedSubtree(storagePort, pageKey2, checksum, depth) {
  const cache = getStoreCache(storagePort);
  if (!cache) return null;
  const cacheKey = `${pageKey2}:${checksum || ""}:${depth ?? ""}`;
  return cache.get(cacheKey) || null;
}
function setCachedSubtree(storagePort, pageKey2, checksum, depth, keys) {
  const cache = getStoreCache(storagePort);
  if (!cache) return;
  if (cache.size >= MAX_SUBTREE_CACHE_SIZE) {
    const firstKey = cache.keys().next().value;
    cache.delete(firstKey);
  }
  const cacheKey = `${pageKey2}:${checksum || ""}:${depth ?? ""}`;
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
          const { segKey, recordKey: recordKey2 } = p.segments[p.segIndex];
          this.pinnedKeys.add(segKey);
          p.leafKeys.push(segKey);
          verifySegmentIntegrity(this.storagePort, segKey, recordKey2);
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
        const item2 = this.markQueue.shift();
        if (!item2 || !item2.pageKey) continue;
        const cached = getCachedSubtree(this.storagePort, item2.pageKey, item2.checksum, item2.depth);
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
        this.pinnedKeys.add(item2.pageKey);
        steps++;
        this.markSteps++;
        const node = loadVerifiedPage(this.storagePort, item2.pageKey, item2.checksum, item2.depth);
        if (node.type === "cow_index") {
          if (!Array.isArray(node.children)) {
            throw new Error(`STORAGE_ERROR: Index page '${item2.pageKey}' missing children array`);
          }
          for (const child of node.children) {
            if (!child || !child.pageKey) {
              throw new Error(`STORAGE_ERROR: Corrupted child pointer in index page '${item2.pageKey}'`);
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
            throw new Error(`STORAGE_ERROR: Leaf page '${item2.pageKey}' missing entries array`);
          }
          const leafKeys = [item2.pageKey];
          const segmentsToVerify = [];
          for (const entry of node.entries) {
            if (entry && entry.isSegmented && Array.isArray(entry.segmentKeys)) {
              for (const segKey of entry.segmentKeys) {
                segmentsToVerify.push({ segKey, recordKey: entry.key });
              }
            }
          }
          if (segmentsToVerify.length === 0) {
            setCachedSubtree(this.storagePort, item2.pageKey, item2.checksum, item2.depth, leafKeys);
          } else {
            let segIdx = 0;
            while (segIdx < segmentsToVerify.length && steps < budget) {
              const { segKey, recordKey: recordKey2 } = segmentsToVerify[segIdx];
              this.pinnedKeys.add(segKey);
              leafKeys.push(segKey);
              verifySegmentIntegrity(this.storagePort, segKey, recordKey2);
              segIdx++;
              steps++;
              this.markSteps++;
            }
            if (segIdx < segmentsToVerify.length) {
              this.pendingSegmentVerifications = {
                leafKey: item2.pageKey,
                checksum: item2.checksum,
                depth: item2.depth,
                segments: segmentsToVerify,
                segIndex: segIdx,
                leafKeys
              };
              return { stepsDone: steps, done: false };
            }
            setCachedSubtree(this.storagePort, item2.pageKey, item2.checksum, item2.depth, leafKeys);
          }
        } else {
          throw new Error(`STORAGE_ERROR: Unknown node type '${node.type}' in page '${item2.pageKey}'`);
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
      const key2 = allKeys[this.sweepCursor];
      this.sweepCursor++;
      inspected++;
      if (key2.startsWith("econ_p_") || key2.startsWith("econ_seg_") || key2.startsWith("econ_root_")) {
        if (!this.pinnedKeys.has(key2)) {
          if (this.generationBarrier !== null && this.generationBarrier !== void 0) {
            const parsed = parseKey(key2);
            if (parsed && parsed.generation >= this.generationBarrier) {
              continue;
            }
          }
          this.storagePort.deleteShard(key2);
          sliceSwept.push(key2);
          this.sweptKeys.push(key2);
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
function deepFreeze(obj) {
  if (obj === null || typeof obj !== "object" || Object.isFrozen(obj)) {
    return obj;
  }
  Object.freeze(obj);
  for (const key2 of Object.keys(obj)) {
    deepFreeze(obj[key2]);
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
function clearVerifiedPageCache(storagePort = null, pageKey2 = null) {
  if (typeof storagePort === "string") {
    pageKey2 = storagePort;
    storagePort = null;
  }
  if (storagePort) {
    const cache = getStorePageCache(storagePort);
    if (pageKey2) {
      cache.delete(pageKey2);
    } else {
      cache.clear();
      clearReachablePageCache(storagePort);
    }
  } else {
    for (const ref of activeCaches) {
      const c = ref.deref();
      if (c) {
        if (pageKey2) c.delete(pageKey2);
        else c.clear();
      } else {
        activeCaches.delete(ref);
      }
    }
    if (pageKey2) {
      fallbackPageCache.delete(pageKey2);
    } else {
      fallbackPageCache.clear();
      clearReachablePageCache();
    }
  }
}
function cacheVerifiedPage(storagePortOrKey, pageKeyOrNode, nodeOrChecksum, checksum = null) {
  let storagePort = null;
  let pageKey2, node, chk;
  if (typeof storagePortOrKey === "string") {
    pageKey2 = storagePortOrKey;
    node = pageKeyOrNode;
    chk = nodeOrChecksum;
  } else {
    storagePort = storagePortOrKey;
    pageKey2 = pageKeyOrNode;
    node = nodeOrChecksum;
    chk = checksum;
  }
  if (pageKey2 && node) {
    const cache = getStorePageCache(storagePort);
    if (cache.size >= MAX_PAGE_CACHE_SIZE) {
      const firstKey = cache.keys().next().value;
      cache.delete(firstKey);
    }
    cache.set(pageKey2, { node: deepFreeze(node), checksum: chk });
  }
}
function loadVerifiedPage(storagePort, pageKey2, expectedChecksum, expectedDepth) {
  const storeCache = getStorePageCache(storagePort);
  if (storeCache.has(pageKey2)) {
    const cached = storeCache.get(pageKey2);
    if (expectedChecksum && cached.checksum && cached.checksum !== expectedChecksum) {
      throw new Error(`STORAGE_ERROR: Checksum mismatch on cached page '${pageKey2}' (expected ${expectedChecksum}, got ${cached.checksum})`);
    }
    if (expectedDepth !== void 0 && cached.node && cached.node.depth !== expectedDepth) {
      throw new Error(`STORAGE_ERROR: Depth mismatch on cached page '${pageKey2}' (expected ${expectedDepth}, got ${cached.node.depth})`);
    }
    return cached.node;
  }
  const raw = storagePort.loadShard(pageKey2);
  if (raw === null) {
    throw new Error(`STORAGE_ERROR: Missing tree page '${pageKey2}'`);
  }
  const actualBytes = utf8ByteLength(raw);
  if (actualBytes > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES) {
    throw new Error(`STORAGE_ERROR: Page '${pageKey2}' exceeds 16KiB ceiling (${actualBytes} > ${COW_CONSTANTS.MAX_PAGE_CEILING_BYTES})`);
  }
  if (actualBytes > COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES) {
    throw new Error(`STORAGE_ERROR: Page '${pageKey2}' exceeds property limit (${actualBytes} > 29999)`);
  }
  const actualChecksum = computeChecksum2(raw);
  if (expectedChecksum && actualChecksum !== expectedChecksum) {
    throw new Error(
      `STORAGE_ERROR: Checksum mismatch on page '${pageKey2}' (expected ${expectedChecksum}, got ${actualChecksum})`
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`STORAGE_ERROR: Corrupted JSON in page '${pageKey2}': ${err}`);
  }
  if (expectedDepth !== void 0 && parsed.depth !== expectedDepth) {
    throw new Error(`STORAGE_ERROR: Depth mismatch on page '${pageKey2}' (expected ${expectedDepth}, got ${parsed.depth})`);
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
  storeCache.set(pageKey2, { node: parsed, checksum: actualChecksum });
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
  const pageKey2 = keyAllocator.allocatePageKey(generation, raw, "econ_p", checksum);
  let keyRangeEnd = "";
  let count2 = 0;
  if (node.type === "cow_leaf") {
    count2 = node.entries.length;
    keyRangeEnd = count2 > 0 ? node.entries[count2 - 1].key : "";
  } else {
    count2 = node.children.reduce((acc, c) => acc + c.count, 0);
    keyRangeEnd = node.children.length > 0 ? node.children[node.children.length - 1].keyRangeEnd : "";
  }
  if (timing) {
    timing.serializeHashMs = (timing.serializeHashMs || 0) + Math.max(0, safeNow() - tStart);
  }
  deepFreeze(node);
  return { pageKey: pageKey2, raw, byteLength, checksum, count: count2, keyRangeEnd, node };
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
function lookupRecordInTree(storagePort, rootDesc, recordKey2) {
  if (!rootDesc || !rootDesc.pageKey) return null;
  let pageKey2 = rootDesc.pageKey;
  let expectedChecksum = rootDesc.checksum;
  let expectedDepth = rootDesc.depth;
  while (true) {
    const node = loadVerifiedPage(storagePort, pageKey2, expectedChecksum, expectedDepth);
    if (node.type === "cow_leaf") {
      const found = node.entries.find((e) => e.key === recordKey2);
      return found ? found : null;
    }
    if (node.type === "cow_index") {
      const child = node.children.find((c) => recordKey2 <= c.keyRangeEnd);
      if (!child) {
        const lastChild = node.children[node.children.length - 1];
        if (!lastChild) return null;
        pageKey2 = lastChild.pageKey;
        expectedChecksum = lastChild.checksum;
        expectedDepth = node.depth - 1;
      } else {
        pageKey2 = child.pageKey;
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
  function traverse(pageKey2, checksum, depth) {
    const node = loadVerifiedPage(storagePort, pageKey2, checksum, depth);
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
    for (const [key2, val] of dirtyMutations.entries()) {
      if (val !== null) {
        entries.push(val);
      }
    }
    const res = buildTreeFromEntries(category, generation, entries, keyAllocator, outPages, { timing, storagePort });
    recordTreeTiming();
    return res;
  }
  function updateSubtree(pageKey2, checksum, depth, mutMap) {
    const node = loadVerifiedPage(storagePort, pageKey2, checksum, depth);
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
function cacheRecordEntry(keyAllocator, recordKey2, entry) {
  const cache = getAllocatorRecordCache(keyAllocator);
  if (cache.has(recordKey2)) {
    cache.delete(recordKey2);
  }
  cache.set(recordKey2, entry);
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
function computeRecordChecksumWithCheckpoints(recordKey2, raw, keyAllocator = null) {
  if (typeof raw !== "string") {
    throw new TypeError("raw payload must be a string");
  }
  const len = raw.length;
  const imul = Math.imul;
  const key2 = typeof recordKey2 === "string" ? recordKey2 : "";
  const cache = getAllocatorRecordCache(keyAllocator);
  const entry = key2 ? cache.get(key2) : null;
  if (entry && entry.raw === raw) {
    CHECKSUM_PREFIX_COUNTERS.exactMatchCount++;
    CHECKSUM_PREFIX_COUNTERS.savedCodeUnits += len;
    cache.delete(key2);
    cache.set(key2, entry);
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
  if (key2 && len <= MAX_RECORD_CHARS) {
    cacheRecordEntry(keyAllocator, key2, {
      raw,
      checkpoints: newCheckpoints,
      checksum
    });
  }
  return checksum;
}
function splitRawRecordIntoChunks(raw, recordKey2, cachedRecord = null) {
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
        recordKey: recordKey2,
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
          recordKey: recordKey2,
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
function segmentRecord(recordKey2, record, generation, keyAllocator, existingDescriptor = null, storagePort = null, options = null) {
  let raw;
  let totalBytes;
  let totalChecksum;
  if (options && typeof options.encodedPayload === "string") {
    raw = options.encodedPayload;
    totalBytes = typeof options.byteLength === "number" ? options.byteLength : utf8ByteLength(raw);
    COW_COUNTERS.hashCount++;
    totalChecksum = computeRecordChecksumWithCheckpoints(recordKey2, raw, keyAllocator);
  } else {
    COW_COUNTERS.encodeCount++;
    raw = JSON.stringify(record);
    totalBytes = utf8ByteLength(raw);
    COW_COUNTERS.hashCount++;
    totalChecksum = computeRecordChecksumWithCheckpoints(recordKey2, raw, keyAllocator);
  }
  const segCache = COW_OPTIMIZATIONS.factorA ? getAllocatorSegmentEncodings(keyAllocator) : null;
  const cachedRecord = COW_OPTIMIZATIONS.factorA && segCache ? segCache.get(recordKey2) : null;
  const rawChunks = splitRawRecordIntoChunks(raw, recordKey2, cachedRecord);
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
        recordKey: recordKey2,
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
          `SEGMENTATION_ERROR: Segment ${i} for record ${recordKey2} exceeds ${COW_CONSTANTS.MAX_SEGMENT_BYTES} bytes (${segBytes})`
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
    if (segCache.has(recordKey2)) segCache.delete(recordKey2);
    segCache.set(recordKey2, {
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
    key: recordKey2,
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
  for (const key2 of Object.keys(obj)) {
    deepFreeze2(obj[key2]);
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
  for (const key2 of Object.keys(obj)) {
    const val = obj[key2];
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
function resolveAuthoritativeRecord(gateway, prefix, key2, candidate) {
  if (!candidate) return null;
  if (candidate.isSegmented) {
    const hydrated = gateway.getRecord(prefix, key2);
    if (!hydrated) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Failed to resolve segmented record ${prefix}:${key2}`);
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
  for (const key2 of holdKeys) {
    const raw = dirtyHolds?.has(key2) ? dirtyHolds.get(key2) : holdMap?.get(key2);
    const hold = resolveAuthoritativeRecord(gateway, "econ_hold", key2, raw);
    if (!hold) continue;
    if (!["HELD", "SETTLED"].includes(hold.status) || !Number.isSafeInteger(hold.coins) || hold.coins < 0 || hold.status === "SETTLED" && hold.coins !== 0) throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid public hold ${key2}`);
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
        const recordKey2 = this._extractRecordKey(prefix, rec);
        const clonedRec = JSON.parse(JSON.stringify(rec));
        COW_COUNTERS.encodeCount++;
        const encodedPayload = JSON.stringify(clonedRec);
        const encodedBytes = utf8ByteLength(encodedPayload);
        if (encodedBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
          const { descriptor, segmentPages } = segmentRecord(
            recordKey2,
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
          const entryObj = { key: recordKey2, data: clonedRec };
          Object.defineProperty(entryObj, "_bytes", {
            value: 18 + utf8ByteLength(recordKey2) + encodedBytes,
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
        const recordKey2 = this._extractRecordKey(prefix, rec);
        const clonedRec = JSON.parse(JSON.stringify(rec));
        COW_COUNTERS.encodeCount++;
        const encodedPayload = JSON.stringify(clonedRec);
        const encodedBytes = utf8ByteLength(encodedPayload);
        if (encodedBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
          const { descriptor, segmentPages } = segmentRecord(
            recordKey2,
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
          const entryObj = { key: recordKey2, data: clonedRec };
          Object.defineProperty(entryObj, "_bytes", {
            value: 18 + utf8ByteLength(recordKey2) + encodedBytes,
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
    let key2 = null;
    switch (prefix) {
      case "econ_acc":
        key2 = record.accountId;
        break;
      case "econ_stl":
        key2 = record.stallId;
        break;
      case "econ_lot":
        key2 = record.lotId;
        break;
      case "econ_rec":
        key2 = record.recoveryId;
        break;
      case "econ_op":
        key2 = record.opId;
        break;
      case "econ_job":
        key2 = record.jobId;
        break;
      case "econ_hold":
        key2 = record.holdId;
        break;
      case "econ_tpl":
        key2 = record.templateId;
        break;
      case "econ_sale":
        key2 = record.saleId || record.receiptId;
        break;
      case "econ_ret":
        key2 = record.manifestId;
        break;
      case "econ_lottery":
        key2 = record.ticketId || record.claimId || (record.roundId !== void 0 ? `round_${record.roundId}` : null) || record.entityKey || record.id || record.key;
        break;
      default:
        key2 = record.id || record.key;
        break;
    }
    if (!key2 || typeof key2 !== "string") {
      throw new TypeError(`Record in ${prefix} missing required unique identifier string key: ${JSON.stringify(record).slice(0, 80)}`);
    }
    return key2;
  }
  /**
   * Retrieves a record by category and key (returns deep-frozen cached object).
   * Falls back to verified lookup from storage tree on cache miss, preventing
   * a cold or partial cache from silently returning null for an existing account.
   * @param {string} prefix
   * @param {string} key
   * @returns {any | null}
   */
  getRecord(prefix, key2) {
    if (this.activeDraft) {
      if (this.activeDraft.dirtyRecords.has(prefix)) {
        const draftCat = this.activeDraft.dirtyRecords.get(prefix);
        if (draftCat.has(key2)) {
          return draftCat.get(key2);
        }
      }
      if (this.activeDraft.intentRecords.has(prefix)) {
        const intentCat = this.activeDraft.intentRecords.get(prefix);
        if (intentCat.has(key2)) {
          return intentCat.get(key2);
        }
      }
    }
    const catMap = this.cache.get(prefix);
    if (catMap && catMap.has(key2)) {
      let cached = catMap.get(key2);
      if (cached && cached.isSegmented) {
        cached = deepFreeze3(reassembleSegmentedRecord(cached, this.storagePort));
        catMap.set(key2, cached);
      }
      return cached;
    }
    const root = this.activeDraft?.intentRoot || this.activeMasterRoot;
    if (root && root.categoryRoots && root.categoryRoots[prefix]) {
      const catDesc = root.categoryRoots[prefix];
      const entry = lookupRecordInTree(this.storagePort, catDesc, key2);
      if (entry) {
        let record = entry.data;
        if (entry.isSegmented) {
          record = reassembleSegmentedRecord(entry, this.storagePort);
        }
        const frozen = deepFreeze3(record);
        if (catMap) {
          catMap.set(key2, frozen);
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
  stageIntentRecord(prefix, key2, record) {
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft");
    }
    if (!this.activeDraft.intentRecords.has(prefix)) {
      this.activeDraft.intentRecords.set(prefix, /* @__PURE__ */ new Map());
    }
    if (record === null) {
      this.activeDraft.intentRecords.get(prefix).set(key2, null);
      this.activeDraft.preEncoded?.delete(`intent:${prefix}:${key2}`);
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
    this.activeDraft.intentRecords.get(prefix).set(key2, cloned);
    this.activeDraft.preEncoded?.set(`intent:${prefix}:${key2}`, { raw, byteLength });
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
  stageRecord(prefix, key2, record) {
    if (!this.activeDraft) {
      throw new Error("STORAGE_ERROR: No active transaction draft");
    }
    if (!this.activeDraft.dirtyRecords.has(prefix)) {
      this.activeDraft.dirtyRecords.set(prefix, /* @__PURE__ */ new Map());
    }
    if (record === null) {
      this.activeDraft.dirtyRecords.get(prefix).set(key2, null);
      this.activeDraft.preEncoded?.delete(`final:${prefix}:${key2}`);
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
    this.activeDraft.dirtyRecords.get(prefix).set(key2, cloned);
    this.activeDraft.preEncoded?.set(`final:${prefix}:${key2}`, { raw, byteLength });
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
      for (const [key2, rec] of dirtyMap.entries()) {
        if (rec === null) {
          formattedDirty.set(key2, null);
        } else {
          const tSegSingleStart = detailedTiming ? safeNow() : 0;
          const cached = this.activeDraft?.preEncoded?.get(`intent:${prefix}:${key2}`);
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
              const existingEntry = lookupRecordInTree(this.storagePort, currentCatDesc, key2);
              if (existingEntry && existingEntry.isSegmented) {
                existingDescriptor = existingEntry;
              }
            }
            const { descriptor, segmentPages } = segmentRecord(
              key2,
              rec,
              generation,
              this.keyAllocator,
              existingDescriptor,
              this.storagePort,
              { encodedPayload, byteLength: encodedBytes }
            );
            if (detailedTiming) totalSegMs += Math.max(0, safeNow() - tSegSingleStart);
            for (const sp of segmentPages) candidatePages.push(sp);
            formattedDirty.set(key2, descriptor);
          } else {
            const entryObj = { key: key2, data: rec };
            Object.defineProperty(entryObj, "_bytes", {
              value: 18 + utf8ByteLength(key2) + encodedBytes,
              writable: false,
              enumerable: false,
              configurable: true
            });
            formattedDirty.set(key2, entryObj);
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
      for (const [key2, rec] of dirtyMap.entries()) {
        if (rec === null) {
          formattedDirty.set(key2, null);
        } else {
          const tSegSingleStart = detailedTiming ? safeNow() : 0;
          const cached = this.activeDraft?.preEncoded?.get(`final:${prefix}:${key2}`);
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
              const existingEntry = lookupRecordInTree(this.storagePort, currentCatDesc, key2);
              if (existingEntry && existingEntry.isSegmented) {
                existingDescriptor = existingEntry;
              }
            }
            const { descriptor, segmentPages } = segmentRecord(
              key2,
              rec,
              generation,
              this.keyAllocator,
              existingDescriptor,
              this.storagePort,
              { encodedPayload, byteLength: encodedBytes }
            );
            if (detailedTiming) totalSegMs += Math.max(0, safeNow() - tSegSingleStart);
            for (const sp of segmentPages) candidatePages.push(sp);
            formattedDirty.set(key2, descriptor);
          } else {
            const entryObj = { key: key2, data: rec };
            Object.defineProperty(entryObj, "_bytes", {
              value: 18 + utf8ByteLength(key2) + encodedBytes,
              writable: false,
              enumerable: false,
              configurable: true
            });
            formattedDirty.set(key2, entryObj);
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
          for (const [key2, rec] of dirtyMap.entries()) {
            if (rec === null) {
              catMap.delete(key2);
            } else {
              catMap.set(key2, deepFreeze3(rec));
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

// source/server-addons/economy/src/core/financial_state.ts
function emptyMonetaryState() {
  return {
    withdrawalBurnCoins: 0,
    marketTaxBurnCoins: 0,
    ticketBurnCoins: 0,
    otherFeeBurnCoins: 0,
    jobHeldCoins: 0,
    lotteryPotCoins: 0,
    lotteryReservedCoins: 0,
    lotteryClaimsCoins: 0,
    publicHeldCoins: 0
  };
}
function checkedCoins(value, field) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error(`Invalid nonnegative coin integer: ${field}`);
  return value;
}
function checkedCoinSum(values, field) {
  let total2 = 0;
  for (const value of values) {
    checkedCoins(value, field);
    total2 += value;
    checkedCoins(total2, field);
  }
  return total2;
}
function validateMonetaryState(value) {
  if (!value || typeof value !== "object") throw new Error("Invalid monetary state");
  const record = value, result = emptyMonetaryState();
  for (const key2 of Object.keys(result)) result[key2] = checkedCoins(record[key2], key2);
  if (result.lotteryPotCoins > 100) throw new Error("Unallocated lottery prize fund exceeds 100 coins");
  checkedCoinSum(Object.values(result), "monetary total");
  return result;
}
var HOLD_KINDS = ["ROYAL_TREASURY", "ARENA_ESCROW", "BOUNTY_ESCROW", "MEGA_LOTTERY", "AUCTION_ESCROW", "PROTECTED_REFUND", "SALE_ESCROW", "SERVICE_STATE"];
function jsonBytes(text) {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0);
    bytes += code <= 127 ? 1 : code <= 2047 ? 2 : code <= 65535 ? 3 : 4;
  }
  return bytes;
}
function validatePublicHold(value) {
  if (!value || typeof value !== "object") throw new Error("Invalid public hold");
  const r = value;
  if (typeof r.holdId !== "string" || !r.holdId || !HOLD_KINDS.includes(r.kind) || !["HELD", "SETTLED"].includes(r.status) || r.ownerAccountId !== void 0 && (typeof r.ownerAccountId !== "string" || !r.ownerAccountId)) throw new Error("Invalid public hold identity");
  checkedCoins(r.coins, "public hold coins");
  checkedCoins(r.revision, "public hold revision");
  checkedCoins(r.createdAt, "public hold timestamp");
  if (r.status === "SETTLED" && r.coins !== 0) throw new Error("Settled public hold still contains coins");
  if (r.operationId !== void 0 && (typeof r.operationId !== "string" || !r.operationId)) throw new Error("Invalid hold operation binding");
  if (r.kind === "SERVICE_STATE" && r.coins !== 0) throw new Error("Service metadata cannot hide currency");
  if (r.payload !== void 0) {
    if (typeof r.payload !== "string" || jsonBytes(r.payload) > 2e4) throw new Error("Public hold payload exceeds limit");
    const p = JSON.parse(r.payload);
    if (!p || typeof p !== "object" || Array.isArray(p) || Object.keys(p).sort().join(",") !== "data,version" || p.version !== 1 || !p.data || typeof p.data !== "object") throw new Error("Invalid public hold payload");
  }
  return {
    holdId: r.holdId,
    kind: r.kind,
    ownerAccountId: r.ownerAccountId,
    operationId: r.operationId,
    coins: r.coins,
    status: r.status,
    revision: r.revision,
    createdAt: r.createdAt,
    ...r.payload !== void 0 ? { payload: r.payload } : {}
  };
}

// source/server-addons/economy/src/core/lottery_schedule.ts
var LOTTERY_MIN_SUPPORTED_YEAR = 2020;
var LOTTERY_MAX_SUPPORTED_YEAR = 2099;
var LOTTERY_MIN_SUPPORTED_EPOCH_MS = 15778584e5;
var LOTTERY_MAX_SUPPORTED_EPOCH_MS = 4102466399999;
var CST_OFFSET_MINUTES = -360;
var CDT_OFFSET_MINUTES = -300;
var CST_OFFSET_MS = CST_OFFSET_MINUTES * 6e4;
var CDT_OFFSET_MS = CDT_OFFSET_MINUTES * 6e4;
var LotteryScheduleError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "LotteryScheduleError";
  }
};
var LotteryScheduleHorizonError = class extends LotteryScheduleError {
  constructor(message) {
    super(message);
    this.name = "LotteryScheduleHorizonError";
  }
};
function isValidEpoch(epochMs) {
  return Number.isSafeInteger(epochMs) && epochMs >= LOTTERY_MIN_SUPPORTED_EPOCH_MS && epochMs <= LOTTERY_MAX_SUPPORTED_EPOCH_MS;
}
function assertValidEpoch(epochMs, context = "epochMs") {
  if (!Number.isSafeInteger(epochMs)) {
    throw new LotteryScheduleError(`${context} must be a safe integer: ${epochMs}`);
  }
  if (epochMs < LOTTERY_MIN_SUPPORTED_EPOCH_MS || epochMs > LOTTERY_MAX_SUPPORTED_EPOCH_MS) {
    throw new LotteryScheduleHorizonError(
      `${context} ${epochMs} is outside supported horizon [${LOTTERY_MIN_SUPPORTED_EPOCH_MS}, ${LOTTERY_MAX_SUPPORTED_EPOCH_MS}] (years 2020-2099)`
    );
  }
}
var DATE_KEY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
function parseDateKey(dateKey) {
  if (typeof dateKey !== "string") {
    throw new LotteryScheduleError(`dateKey must be a string: ${String(dateKey)}`);
  }
  const match = DATE_KEY_REGEX.exec(dateKey);
  if (!match) {
    throw new LotteryScheduleError(`Invalid dateKey format (expected YYYY-MM-DD): "${dateKey}"`);
  }
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (year < LOTTERY_MIN_SUPPORTED_YEAR || year > LOTTERY_MAX_SUPPORTED_YEAR) {
    throw new LotteryScheduleHorizonError(
      `Year ${year} is outside supported horizon [${LOTTERY_MIN_SUPPORTED_YEAR}, ${LOTTERY_MAX_SUPPORTED_YEAR}]`
    );
  }
  if (month < 1 || month > 12) {
    throw new LotteryScheduleError(`Invalid month ${month} in dateKey "${dateKey}"`);
  }
  const maxDays = getDaysInMonth(year, month);
  if (day < 1 || day > maxDays) {
    throw new LotteryScheduleError(`Invalid day ${day} for month ${month} (max ${maxDays}) in dateKey "${dateKey}"`);
  }
  return { year, month, day };
}
function formatDateKey(year, month, day) {
  const y = String(year).padStart(4, "0");
  const m = String(month).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function isLeapYear(year) {
  return year % 4 === 0 && year % 100 !== 0 || year % 400 === 0;
}
function getDaysInMonth(year, month) {
  switch (month) {
    case 1:
      return 31;
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 3:
      return 31;
    case 4:
      return 30;
    case 5:
      return 31;
    case 6:
      return 30;
    case 7:
      return 31;
    case 8:
      return 31;
    case 9:
      return 30;
    case 10:
      return 31;
    case 11:
      return 30;
    case 12:
      return 31;
    default:
      throw new LotteryScheduleError(`Invalid month: ${month}`);
  }
}
function civilToDays(year, month, day) {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 9;
  } else {
    m -= 3;
  }
  const era = Math.floor(y >= 0 ? y / 400 : (y - 399) / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * m + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}
function daysToCivil(days) {
  const z = days + 719468;
  const era = Math.floor(z >= 0 ? z / 146097 : (z - 146096) / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return {
    year: m <= 2 ? y + 1 : y,
    month: m,
    day: d
  };
}
function dayOfWeek(year, month, day) {
  const days = civilToDays(year, month, day);
  return ((days + 4) % 7 + 7) % 7;
}
function getSecondSundayOfMarch(year) {
  const dow = dayOfWeek(year, 3, 1);
  const firstSunday = 1 + (7 - dow) % 7;
  return firstSunday + 7;
}
function getFirstSundayOfNovember(year) {
  const dow = dayOfWeek(year, 11, 1);
  return 1 + (7 - dow) % 7;
}
function getDstTransitionsForYear(year) {
  if (year < LOTTERY_MIN_SUPPORTED_YEAR || year > LOTTERY_MAX_SUPPORTED_YEAR) {
    throw new LotteryScheduleHorizonError(
      `Year ${year} is outside supported horizon [${LOTTERY_MIN_SUPPORTED_YEAR}, ${LOTTERY_MAX_SUPPORTED_YEAR}]`
    );
  }
  const springDay = getSecondSundayOfMarch(year);
  const springStartUtcMs = civilToDays(year, 3, springDay) * 864e5 + 8 * 36e5;
  const fallDay = getFirstSundayOfNovember(year);
  const fallEndUtcMs = civilToDays(year, 11, fallDay) * 864e5 + 7 * 36e5;
  return { springStartUtcMs, fallEndUtcMs };
}
function isChicagoDst(epochMs) {
  assertValidEpoch(epochMs, "epochMs");
  const approxDays = Math.floor(epochMs / 864e5);
  const approxYear = daysToCivil(approxDays).year;
  const year = Math.max(LOTTERY_MIN_SUPPORTED_YEAR, Math.min(LOTTERY_MAX_SUPPORTED_YEAR, approxYear));
  const { springStartUtcMs, fallEndUtcMs } = getDstTransitionsForYear(year);
  return epochMs >= springStartUtcMs && epochMs < fallEndUtcMs;
}
function utcEpochToChicagoCivil(epochMs) {
  assertValidEpoch(epochMs, "epochMs");
  const isDst = isChicagoDst(epochMs);
  const offsetMinutes = isDst ? CDT_OFFSET_MINUTES : CST_OFFSET_MINUTES;
  const offsetMs = offsetMinutes * 6e4;
  const localEpochMs = epochMs + offsetMs;
  const localDays = Math.floor(localEpochMs / 864e5);
  let msOfDay = localEpochMs - localDays * 864e5;
  if (msOfDay < 0) msOfDay += 864e5;
  const hour = Math.floor(msOfDay / 36e5);
  const remHour = msOfDay % 36e5;
  const minute = Math.floor(remHour / 6e4);
  const remMin = remHour % 6e4;
  const second = Math.floor(remMin / 1e3);
  const millisecond = remMin % 1e3;
  const civil = daysToCivil(localDays);
  const dateKey = formatDateKey(civil.year, civil.month, civil.day);
  const pad2 = (n) => String(n).padStart(2, "0");
  const pad3 = (n) => String(n).padStart(3, "0");
  const timeString = `${pad2(hour)}:${pad2(minute)}:${pad2(second)}`;
  const tzOffsetSuffix = isDst ? "-05:00" : "-06:00";
  const isoString = `${dateKey}T${timeString}.${pad3(millisecond)}${tzOffsetSuffix}`;
  return {
    year: civil.year,
    month: civil.month,
    day: civil.day,
    hour,
    minute,
    second,
    millisecond,
    isDst,
    offsetMinutes,
    dateKey,
    timeString,
    isoString
  };
}
function chicagoCivilToUtcEpoch(year, month, day, hour, minute, second = 0, millisecond = 0, preferDst = true) {
  if (year < LOTTERY_MIN_SUPPORTED_YEAR || year > LOTTERY_MAX_SUPPORTED_YEAR) {
    throw new LotteryScheduleHorizonError(
      `Year ${year} is outside supported horizon [${LOTTERY_MIN_SUPPORTED_YEAR}, ${LOTTERY_MAX_SUPPORTED_YEAR}]`
    );
  }
  if (month < 1 || month > 12) {
    throw new LotteryScheduleError(`Invalid month: ${month}`);
  }
  const maxDay = getDaysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    throw new LotteryScheduleError(`Invalid day ${day} for month ${month}`);
  }
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59 || millisecond < 0 || millisecond > 999) {
    throw new LotteryScheduleError(`Invalid time components: ${hour}:${minute}:${second}.${millisecond}`);
  }
  const baseLocalMs = civilToDays(year, month, day) * 864e5 + hour * 36e5 + minute * 6e4 + second * 1e3 + millisecond;
  const candidateCdtUtc = baseLocalMs - CDT_OFFSET_MS;
  const candidateCstUtc = baseLocalMs - CST_OFFSET_MS;
  const cdtValid = isValidEpoch(candidateCdtUtc) && isChicagoDst(candidateCdtUtc);
  const cstValid = isValidEpoch(candidateCstUtc) && !isChicagoDst(candidateCstUtc);
  if (cdtValid && !cstValid) {
    return { epochMs: candidateCdtUtc, isDst: true, offsetMinutes: CDT_OFFSET_MINUTES };
  }
  if (!cdtValid && cstValid) {
    return { epochMs: candidateCstUtc, isDst: false, offsetMinutes: CST_OFFSET_MINUTES };
  }
  if (cdtValid && cstValid) {
    return preferDst ? { epochMs: candidateCdtUtc, isDst: true, offsetMinutes: CDT_OFFSET_MINUTES } : { epochMs: candidateCstUtc, isDst: false, offsetMinutes: CST_OFFSET_MINUTES };
  }
  throw new LotteryScheduleError(
    `Civil time ${year}-${month}-${day} ${hour}:${minute}:${second} does not exist in America/Chicago due to DST spring forward.`
  );
}
function shiftDateKey(dateKey, dayDelta) {
  const { year, month, day } = parseDateKey(dateKey);
  const days = civilToDays(year, month, day) + dayDelta;
  const civil = daysToCivil(days);
  if (civil.year < LOTTERY_MIN_SUPPORTED_YEAR || civil.year > LOTTERY_MAX_SUPPORTED_YEAR) {
    throw new LotteryScheduleHorizonError(
      `Shifted date ${civil.year} is outside supported horizon [${LOTTERY_MIN_SUPPORTED_YEAR}, ${LOTTERY_MAX_SUPPORTED_YEAR}]`
    );
  }
  return formatDateKey(civil.year, civil.month, civil.day);
}

// source/server-addons/economy/src/core/auction_calendar.ts
var item = (id2, amount = 1, enchantments) => ({ typeId: `minecraft:${id2}`, amount, ...enchantments ? { enchantments } : {} });
var CROWN_LOTS = Object.freeze([
  { day: 1, name: "Diamond Pickaxe", delivery: "ITEMS", items: [item("diamond_pickaxe", 1, { efficiency: 4, unbreaking: 3 })] },
  { day: 2, name: "Master Angler\u2019s Rod", delivery: "ITEMS", items: [item("fishing_rod", 1, { luck_of_the_sea: 3, lure: 3, unbreaking: 3, mending: 1 })] },
  { day: 3, name: "The Equestrian Pack", delivery: "ITEMS", items: [item("diamond_horse_armor"), item("saddle")] },
  { day: 4, name: "Private Vault", delivery: "ITEMS", items: [item("ender_chest", 2)] },
  { day: 5, name: "Sniper Bow", delivery: "ITEMS", items: [item("bow", 1, { power: 4, flame: 1, infinity: 1, unbreaking: 3 })] },
  { day: 6, name: "Enchanting Bundle", delivery: "BUNDLE", items: [item("bookshelf", 15), item("enchanting_table"), item("lapis_lazuli", 48)] },
  { day: 7, name: "Netherite Ingot", delivery: "ITEMS", items: [item("netherite_ingot")] },
  { day: 8, name: "Gold Reserve", delivery: "ITEMS", items: [item("gold_block", 8)] },
  { day: 9, name: "Fortune III Book", delivery: "ITEMS", items: [item("enchanted_book", 1, { fortune: 3 })] },
  { day: 10, name: "Feather Falling Boots", delivery: "ITEMS", items: [item("diamond_boots", 1, { feather_falling: 4, unbreaking: 3 })] },
  { day: 11, name: "Alchemist\u2019s Bundle", delivery: "BUNDLE", items: [item("brewing_stand"), item("blaze_powder", 8), item("nether_wart", 8), item("fermented_spider_eye", 8), item("gunpowder", 8), item("glass_bottle", 16)] },
  { day: 12, name: "Ender Cache", delivery: "ITEMS", items: [item("ender_pearl", 16), item("ender_pearl", 16)] },
  { day: 13, name: "Totem of Undying", delivery: "ITEMS", items: [item("totem_of_undying")] },
  { day: 14, name: "Curing Pack", delivery: "ITEMS", items: [item("golden_apple", 2), { typeId: "minecraft:splash_potion", amount: 1, potion: "weakness" }, { typeId: "minecraft:splash_potion", amount: 1, potion: "weakness" }] },
  { day: 15, name: "Automation Bundle", delivery: "BUNDLE", items: [item("hopper", 8), item("observer", 8), item("sticky_piston", 8), item("repeater", 8), item("comparator", 8), item("redstone_block", 8)] },
  { day: 16, name: "Silk Touch Book", delivery: "ITEMS", items: [item("enchanted_book", 1, { silk_touch: 1 })] },
  { day: 17, name: "Tidal Striker", delivery: "ITEMS", items: [item("trident", 1, { impaling: 4, loyalty: 3, unbreaking: 3 })] },
  { day: 18, name: "Loyal Guardian Pack", delivery: "ITEMS", items: [item("wolf_armor"), item("armadillo_scute", 32)] },
  { day: 19, name: "Mending Book", delivery: "ITEMS", items: [item("enchanted_book", 1, { mending: 1 })] },
  { day: 20, name: "Nether Highway", delivery: "ITEMS", items: [item("blue_ice", 64)] },
  { day: 21, name: "Deep Diver\u2019s Helmet", delivery: "ITEMS", items: [item("diamond_helmet", 1, { respiration: 3, aqua_affinity: 1, unbreaking: 3 })] },
  { day: 22, name: "Experience Reserve", delivery: "ITEMS", items: [item("experience_bottle", 64)] },
  { day: 23, name: "Enchanted Golden Apple", delivery: "ITEMS", items: [item("enchanted_golden_apple")] },
  { day: 24, name: "Champion\u2019s Blade", delivery: "ITEMS", items: [item("diamond_sword", 1, { sharpness: 5, looting: 3, unbreaking: 3, mending: 1 })] }
]);
function crownAuctionWindow(firstDate, day, timingPolicyVersion = 2) {
  if (!Number.isInteger(day) || day < 1 || day > 24) throw new Error("Auction day outside 24-day calendar");
  if (timingPolicyVersion !== 2 && timingPolicyVersion !== 3) throw Error("Unknown Crown auction timing policy");
  const date = parseDateKey(shiftDateKey(firstDate, day - 1));
  return {
    startEpochMs: chicagoCivilToUtcEpoch(date.year, date.month, date.day, 0, 0).epochMs,
    endEpochMs: chicagoCivilToUtcEpoch(date.year, date.month, date.day, timingPolicyVersion === 3 ? 22 : 21, timingPolicyVersion === 3 ? 0 : 30).epochMs,
    settlementEpochMs: chicagoCivilToUtcEpoch(date.year, date.month, date.day, 22, 0).epochMs
  };
}
function crownDayAt(firstDate, now2) {
  const key2 = utcEpochToChicagoCivil(now2).dateKey;
  for (let day = 1; day <= 24; day++) if (shiftDateKey(firstDate, day - 1) === key2) return day;
  return null;
}
function crownMinimumBid(current2) {
  if (!Number.isSafeInteger(current2) || current2 < 0) throw new Error("Invalid current auction bid");
  const result = current2 === 0 ? 10 : current2 + Math.max(2, Math.ceil(current2 / 20));
  if (!Number.isSafeInteger(result)) throw new Error("Auction bid overflow");
  return result;
}
function validateAuctionCalendar(value) {
  if (!value || typeof value !== "object") throw new Error("Invalid auction calendar");
  const c = value;
  if (typeof c.calendarId !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(c.calendarId) || typeof c.configuredBy !== "string" || !c.configuredBy || !Number.isSafeInteger(c.configuredAt) || c.configuredAt < 0) throw new Error("Invalid auction calendar identity");
  parseDateKey(c.firstChicagoDate);
  crownAuctionWindow(c.firstChicagoDate, 24);
  return { ...c };
}
function validateCrownRecord(value) {
  if (!value || typeof value !== "object") throw new Error("Invalid crown record");
  const r = value;
  if (typeof r.id !== "string" || !r.id || !Number.isSafeInteger(r.day) || r.day < 1 || r.day > 24) throw new Error("Invalid crown record identity");
  if (r.recordType === "AUCTION") {
    const a = value;
    for (const n of [a.startEpochMs, a.scheduledEndEpochMs, a.endEpochMs, a.extensionsCount, a.revision, a.currentBid]) if (!Number.isSafeInteger(n) || n < 0) throw new Error("Invalid auction integer");
    if (a.startEpochMs >= a.scheduledEndEpochMs || a.endEpochMs < a.scheduledEndEpochMs || a.endEpochMs > a.scheduledEndEpochMs + 9e5 || a.extensionsCount > 5 || a.endEpochMs !== a.scheduledEndEpochMs + a.extensionsCount * 18e4 || !["OPEN", "SETTLED", "NO_BIDS"].includes(a.status) || typeof a.calendarId !== "string" || !a.calendarId || a.currentBid === 0 !== (a.highBidderAccountId === null) || a.highBidderAccountId !== null && (typeof a.highBidderAccountId !== "string" || !a.highBidderAccountId)) throw new Error("Invalid auction state");
    if (a.status !== "OPEN" && (!Number.isSafeInteger(a.settledAt) || a.settledAt < a.endEpochMs)) throw new Error("Invalid auction settlement time");
    if (a.timingPolicyVersion !== void 0) {
      const date = utcEpochToChicagoCivil(a.startEpochMs);
      if (![2, 3].includes(a.timingPolicyVersion) || a.extensionsCount !== 0 || a.endEpochMs !== a.scheduledEndEpochMs || a.endEpochMs !== chicagoCivilToUtcEpoch(date.year, date.month, date.day, a.timingPolicyVersion === 3 ? 22 : 21, a.timingPolicyVersion === 3 ? 0 : 30).epochMs || a.settlementEpochMs !== chicagoCivilToUtcEpoch(date.year, date.month, date.day, 22, 0).epochMs || a.status !== "OPEN" && a.settledAt < a.settlementEpochMs) throw new Error("Invalid hard-close auction timing");
    }
    return { ...a };
  }
  if (r.recordType === "AUCTION_CLAIM") {
    const c = value;
    if (typeof c.auctionId !== "string" || !c.auctionId || typeof c.winnerAccountId !== "string" || !c.winnerAccountId || !Number.isSafeInteger(c.winningBidAmount) || c.winningBidAmount < 10 || !Number.isSafeInteger(c.settledAt) || c.settledAt < 0 || !["PENDING", "DELIVERY_INTENT", "CLAIMED", "BLOCKED"].includes(c.status)) throw new Error("Invalid auction claim");
    if (c.status !== "PENDING" && (typeof c.operationId !== "string" || !c.operationId)) throw new Error("Auction claim missing operation evidence");
    if (c.catalogVersion !== void 0 && (c.catalogVersion !== 1 || typeof c.rewardSpec !== "string" || c.rewardSpec.length > 5e3)) throw new Error("Invalid claim catalog binding");
    if (c.status === "CLAIMED" && (!Number.isSafeInteger(c.claimedAt) || c.claimedAt < c.settledAt)) throw new Error("Invalid auction claim time");
    return { ...c };
  }
  throw new Error("Unknown Crown record type");
}

// source/server-addons/economy/src/core/cow_storage.ts
var CATEGORIES = ["econ_acc", "econ_stl", "econ_lot", "econ_rec", "econ_op"];
var ID_FIELDS = ["accountId", "stallId", "lotId", "recoveryId", "opId"];
var clone3 = (value) => JSON.parse(JSON.stringify(value));
var CowLedgerStorage = class {
  constructor(port2, validate4) {
    this.port = port2;
    this.validate = validate4;
  }
  gateway = null;
  usage = {};
  collector = null;
  collectGarbage() {
    if (!this.gateway || this.gateway.activeDraft) return { phase: "HELD", swept: 0 };
    this.collector ??= createSelectedGarbageCollector(this.port, this.gateway);
    const result = this.collector();
    if (result.aborted) throw new EconomyError("CORRUPTED_DATA", `COW garbage collection fenced: ${result.reason}`);
    for (const key2 of result.sweptKeys) delete this.usage[key2];
    return { phase: result.phase, swept: result.sweptKeys.length };
  }
  loadAll() {
    const gateway = createSelectedGateway(this.port);
    const recovered = gateway.recover();
    if (!recovered) return null;
    gateway.assertConservation("development storage startup");
    const config = gateway.getRecord("econ_cfg", "ledger_state");
    if (!config || config.id !== "ledger_state" || !Number.isSafeInteger(config.logicalGeneration) || config.logicalGeneration < 0 || !("bankCommission" in config)) {
      throw new EconomyError("CORRUPTED_DATA", "COW ledger state configuration missing or invalid");
    }
    const categories = CATEGORIES.map((category) => {
      const records = [];
      for (const key2 of gateway.cache.get(category)?.keys() ?? []) {
        const record = gateway.getRecord(category, key2);
        records.push(this.validate(category, record));
      }
      return clone3(records);
    });
    this.gateway = gateway;
    const loadedStallColumns = /* @__PURE__ */ new Set();
    for (const stall of categories[1]) {
      if (stall.columnId) {
        if (loadedStallColumns.has(stall.columnId)) {
          throw new EconomyError("CORRUPTED_DATA", "Duplicate stall column identity");
        }
        loadedStallColumns.add(stall.columnId);
      }
    }
    const crownRecords = Array.from(gateway.cache.get("econ_auction")?.keys() ?? [], (key2) => validateCrownRecord(gateway.getRecord("econ_auction", key2)));
    this.usage = {};
    for (const key2 of this.port.listShardKeys("econ_")) {
      const raw = this.port.loadShard(key2);
      if (raw !== null) this.usage[key2] = this.bytes(raw);
    }
    return {
      schemaVersion: 3,
      generation: config.logicalGeneration,
      reserveDiamonds: gateway.getTotals().reserveDiamonds,
      monetary: validateMonetaryState(Object.fromEntries(Object.keys(emptyMonetaryState()).map((key2) => [key2, gateway.getTotals()[key2]]))),
      publicHolds: Array.from(gateway.cache.get("econ_hold")?.keys() ?? [], (key2) => clone3(validatePublicHold(gateway.getRecord("econ_hold", key2)))),
      auctionCalendar: config.auctionCalendar ? validateAuctionCalendar(config.auctionCalendar) : null,
      auctions: crownRecords.filter((r) => r.recordType === "AUCTION"),
      auctionClaims: crownRecords.filter((r) => r.recordType === "AUCTION_CLAIM"),
      bankCommission: clone3(config.bankCommission),
      accounts: categories[0],
      stalls: categories[1],
      lots: categories[2],
      recoveries: categories[3],
      operations: categories[4],
      shardBytesUsage: { ...this.usage }
    };
  }
  bytes(value) {
    let bytes = 0;
    for (const char of value) {
      const code = char.codePointAt(0);
      bytes += code <= 127 ? 1 : code <= 2047 ? 2 : code <= 65535 ? 3 : 4;
    }
    return bytes;
  }
  categories(data) {
    return {
      econ_acc: data.accounts,
      econ_stl: data.stalls,
      econ_lot: data.lots,
      econ_rec: data.recoveries,
      econ_op: data.operations
    };
  }
  validateSnapshot(data) {
    if (!Number.isSafeInteger(data.generation) || data.generation < 0 || !Number.isSafeInteger(data.reserveDiamonds) || data.reserveDiamonds < 0) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid COW snapshot generation/reserve");
    }
    let liabilities = 0;
    for (const account2 of data.accounts) {
      liabilities += account2.coins + account2.pendingCoins;
      if (!Number.isSafeInteger(liabilities)) throw new EconomyError("CORRUPTED_DATA", "Coin total overflow");
    }
    const monetary = validateMonetaryState(data.monetary ?? emptyMonetaryState());
    const holds = (data.publicHolds ?? []).map(validatePublicHold);
    if (data.auctionCalendar) validateAuctionCalendar(data.auctionCalendar);
    for (const record of [...data.auctions ?? [], ...data.auctionClaims ?? []]) validateCrownRecord(record);
    if (new Set(holds.map((hold) => hold.holdId)).size !== holds.length) throw new EconomyError("CORRUPTED_DATA", "Duplicate public hold");
    if (checkedCoinSum(holds.map((hold) => hold.status === "HELD" ? hold.coins : 0), "public hold sum") !== monetary.publicHeldCoins) {
      throw new EconomyError("CORRUPTED_DATA", "Public hold/root mismatch");
    }
    liabilities = checkedCoinSum([liabilities, ...Object.values(monetary)], "snapshot liabilities");
    if (!Number.isSafeInteger(10 * data.reserveDiamonds) || liabilities !== 10 * data.reserveDiamonds) {
      throw new EconomyError("CORRUPTED_DATA", "Legacy account reserve invariant failed before COW publication");
    }
    const categories = this.categories(data);
    const stallColumnIds = /* @__PURE__ */ new Set();
    for (const stall of data.stalls) {
      if (stall.columnId) {
        if (stallColumnIds.has(stall.columnId)) {
          throw new EconomyError("CORRUPTED_DATA", "Duplicate stall column identity");
        }
        stallColumnIds.add(stall.columnId);
      }
    }
    CATEGORIES.forEach((category, index3) => {
      const identities = /* @__PURE__ */ new Set();
      for (const record of categories[category]) {
        this.validate(category, record);
        const key2 = record[ID_FIELDS[index3]];
        if (typeof key2 !== "string" || !key2 || identities.has(key2)) {
          throw new EconomyError("CORRUPTED_DATA", `Duplicate/invalid ${category} record identity`);
        }
        identities.add(key2);
      }
    });
  }
  saveAll(data, phase) {
    this.validateSnapshot(data);
    const categories = this.categories(data);
    const monetary = validateMonetaryState(data.monetary ?? emptyMonetaryState());
    const state2 = { id: "ledger_state", logicalGeneration: data.generation, bankCommission: data.bankCommission, auctionCalendar: data.auctionCalendar ?? null };
    const crownRecords = [...data.auctions ?? [], ...data.auctionClaims ?? []];
    if (new Set(crownRecords.map((r) => r.id)).size !== crownRecords.length) throw new EconomyError("CORRUPTED_DATA", "Duplicate crown record identity");
    if (!this.gateway) {
      if (phase === "INTENT") throw new EconomyError("STORAGE_ERROR", "COW must bootstrap before first operation intent");
      const oldMeta = this.port.loadShard("econ_meta");
      if (oldMeta !== null) {
        const backup = this.port.loadShard("econ_migration_legacy_meta");
        if (backup !== null && backup !== oldMeta) throw new EconomyError("STORAGE_ERROR", "Conflicting legacy migration backup");
        this.port.saveShard("econ_migration_legacy_meta", oldMeta);
        if (this.port.loadShard("econ_migration_legacy_meta") !== oldMeta) throw new EconomyError("STORAGE_ERROR", "Legacy metadata backup readback failed");
      }
      const gateway2 = createSelectedGateway(this.port);
      gateway2.initFresh(1, { ...categories, econ_cfg: [state2], econ_hold: data.publicHolds ?? [], econ_auction: crownRecords }, { reserveDiamonds: data.reserveDiamonds, ...monetary });
      gateway2.assertConservation("development bootstrap");
      this.gateway = gateway2;
      for (const key2 of this.port.listShardKeys("econ_")) {
        const raw = this.port.loadShard(key2);
        if (raw !== null) this.usage[key2] = this.bytes(raw);
      }
      return { ...this.usage };
    }
    const gateway = this.gateway;
    if (phase === "INTENT" && gateway.activeDraft) throw new EconomyError("STORAGE_ERROR", "Second intent while COW draft active");
    if (!gateway.activeDraft) {
      const gen = gateway.getActiveMasterRoot().generation;
      gateway.beginTransactionDraft(gen + 1, gen + 2);
    }
    const stage = phase === "INTENT" ? gateway.stageIntentRecord.bind(gateway) : gateway.stageRecord.bind(gateway);
    CATEGORIES.forEach((category, index3) => {
      const present = /* @__PURE__ */ new Set();
      for (const record of categories[category]) {
        const key2 = record[ID_FIELDS[index3]];
        present.add(key2);
        if (JSON.stringify(gateway.getRecord(category, key2)) !== JSON.stringify(record)) stage(category, key2, record);
      }
      for (const key2 of gateway.cache.get(category)?.keys() ?? []) {
        if (!present.has(key2)) stage(category, key2, null);
      }
    });
    stage("econ_cfg", "ledger_state", state2);
    const holdIds = /* @__PURE__ */ new Set();
    for (const hold of data.publicHolds ?? []) {
      holdIds.add(hold.holdId);
      if (JSON.stringify(gateway.getRecord("econ_hold", hold.holdId)) !== JSON.stringify(hold)) stage("econ_hold", hold.holdId, hold);
    }
    for (const id2 of gateway.cache.get("econ_hold")?.keys() ?? []) if (!holdIds.has(id2)) stage("econ_hold", id2, null);
    const crownIds = /* @__PURE__ */ new Set();
    for (const record of crownRecords) {
      crownIds.add(record.id);
      if (JSON.stringify(gateway.getRecord("econ_auction", record.id)) !== JSON.stringify(record)) stage("econ_auction", record.id, record);
    }
    for (const id2 of gateway.cache.get("econ_auction")?.keys() ?? []) if (!crownIds.has(id2)) stage("econ_auction", id2, null);
    const written = [];
    if (phase === "INTENT") {
      if (data.reserveDiamonds !== gateway.getTotals().reserveDiamonds) throw new EconomyError("STORAGE_ERROR", "Intent changed diamond reserve");
      for (const key2 of Object.keys(monetary)) {
        if (monetary[key2] !== gateway.getTotals()[key2]) {
          throw new EconomyError("STORAGE_ERROR", `Intent changed monetary obligation ${key2}`);
        }
      }
      const savedHolds = gateway.cache.get("econ_hold") ?? /* @__PURE__ */ new Map();
      if (savedHolds.size !== holdIds.size || (data.publicHolds ?? []).some((hold) => JSON.stringify(gateway.getRecord("econ_hold", hold.holdId)) !== JSON.stringify(hold))) {
        throw new EconomyError("STORAGE_ERROR", "Intent changed public liabilities before final settlement");
      }
      for (const account2 of data.accounts) {
        const old = gateway.getRecord("econ_acc", account2.accountId);
        if (!old || account2.coins !== old.coins || account2.pendingCoins !== old.pendingCoins) {
          throw new EconomyError("STORAGE_ERROR", "Intent changed account balances");
        }
      }
      const intent = gateway.commitIntent({ detailedTiming: false });
      if (intent.outcome !== "COMMITTED") throw new EconomyError("STORAGE_ERROR", "COW intent not proven committed");
      written.push(...intent.writtenKeys);
      gateway.assertConservation("development post-intent");
    } else {
      if (!gateway.activeDraft.intentCommitted) {
        const intent = gateway.commitIntent({ detailedTiming: false });
        if (intent.outcome !== "COMMITTED") throw new EconomyError("STORAGE_ERROR", "COW standalone intent not proven committed");
        written.push(...intent.writtenKeys);
      }
      gateway.stageTotals({ reserveDiamonds: data.reserveDiamonds, ...monetary });
      gateway.assertConservation("development pre-final");
      const final = gateway.commitFinal({ detailedTiming: false });
      if (final.outcome !== "COMMITTED") throw new EconomyError("STORAGE_ERROR", "COW final not proven committed");
      written.push(...final.writtenKeys);
      gateway.assertConservation("development post-final");
    }
    for (const key2 of [...written, "econ_meta"]) {
      const raw = this.port.loadShard(key2);
      if (raw !== null) this.usage[key2] = this.bytes(raw);
    }
    return { ...this.usage };
  }
};

// source/server-addons/economy/src/core/sale_receipts.ts
function validatedSalesFields(record) {
  const marketTaxRemainder = checkedCoins(record.marketTaxRemainder ?? 0, "marketTaxRemainder");
  if (marketTaxRemainder > 19) throw new Error("Market tax carry exceeds 19");
  const salesCompletionSequence = checkedCoins(record.salesCompletionSequence ?? 0, "salesCompletionSequence");
  const salesAcknowledgedSequence = checkedCoins(record.salesAcknowledgedSequence ?? 0, "salesAcknowledgedSequence");
  const unreadSaleCount = checkedCoins(record.unreadSaleCount ?? 0, "unreadSaleCount");
  const unreadSaleGrossCoins = checkedCoins(record.unreadSaleGrossCoins ?? 0, "unreadSaleGrossCoins");
  const unreadSaleTaxCoins = checkedCoins(record.unreadSaleTaxCoins ?? 0, "unreadSaleTaxCoins");
  const unreadSaleNetCoins = checkedCoins(record.unreadSaleNetCoins ?? 0, "unreadSaleNetCoins");
  const unreadSaleRebateCoins = checkedCoins(record.unreadSaleRebateCoins ?? 0, "unreadSaleRebateCoins");
  if (salesAcknowledgedSequence > salesCompletionSequence || unreadSaleCount !== salesCompletionSequence - salesAcknowledgedSequence || unreadSaleGrossCoins !== checkedCoinSum([unreadSaleTaxCoins, unreadSaleNetCoins], "unread total") || unreadSaleCount === 0 && (unreadSaleGrossCoins !== 0 || unreadSaleRebateCoins !== 0) || unreadSaleRebateCoins > unreadSaleTaxCoins) throw new Error("Invalid sale acknowledgement totals");
  const receipts = record.recentSales ?? [];
  if (!Array.isArray(receipts) || receipts.length > 20) throw new Error("Invalid recent sale receipt window");
  let last = 0;
  const ids = /* @__PURE__ */ new Set();
  const recentSales = receipts.map((raw) => {
    const r = raw;
    if (!r || typeof r.saleId !== "string" || !r.saleId || ids.has(r.saleId) || typeof r.buyerDisplayName !== "string" || typeof r.itemDisplayName !== "string" || r.buyerDisplayName.length > 96 || r.itemDisplayName.length > 160) throw new Error("Invalid sale receipt identity");
    for (const field of ["completionSequence", "bundleCount", "grossCoins", "taxCoins", "netCoins", "timestamp"]) checkedCoins(r[field], field);
    if (r.charterRebateCoins !== void 0 && (checkedCoins(r.charterRebateCoins, "Charter rebate") > r.taxCoins || r.charterRebateCoins > 20)) throw Error("Invalid sale Charter rebate");
    if (r.bundleCount < 1 || r.completionSequence <= last || r.completionSequence > salesCompletionSequence || r.grossCoins !== checkedCoinSum([r.taxCoins, r.netCoins], "receipt total")) throw new Error("Invalid sale receipt amounts/order");
    last = r.completionSequence;
    ids.add(r.saleId);
    return { ...r };
  });
  return {
    marketTaxRemainder,
    recentSales,
    salesCompletionSequence,
    salesAcknowledgedSequence,
    unreadSaleCount,
    unreadSaleGrossCoins,
    unreadSaleTaxCoins,
    unreadSaleNetCoins,
    unreadSaleRebateCoins
  };
}
function appendCompletedSale(account2, receipt) {
  const fields = validatedSalesFields(account2);
  const sequence = checkedCoinSum([fields.salesCompletionSequence, 1], "sale sequence");
  const completed = { ...receipt, completionSequence: sequence };
  Object.assign(account2, fields, {
    salesCompletionSequence: sequence,
    recentSales: [...fields.recentSales, completed].slice(-20),
    unreadSaleCount: checkedCoinSum([fields.unreadSaleCount, 1], "unread sales"),
    unreadSaleGrossCoins: checkedCoinSum([fields.unreadSaleGrossCoins, receipt.grossCoins], "unread gross"),
    unreadSaleTaxCoins: checkedCoinSum([fields.unreadSaleTaxCoins, receipt.taxCoins], "unread tax"),
    unreadSaleNetCoins: checkedCoinSum([fields.unreadSaleNetCoins, receipt.netCoins], "unread net"),
    unreadSaleRebateCoins: checkedCoinSum([fields.unreadSaleRebateCoins, receipt.charterRebateCoins ?? 0], "unread Charter rebate")
  });
  validatedSalesFields(account2);
  return completed;
}

// source/server-addons/economy/src/core/storage.ts
var CURRENT_SCHEMA_VERSION = 2;
function computeChecksum3(str) {
  let h1 = 2166136261;
  let h2 = 2654435769;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ code & 255, 16777619);
    h2 = Math.imul(h2 ^ code >> 8 & 255, 1540483477);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}
function utf8ByteLength2(str) {
  let s = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 127) s += 1;
    else if (code <= 2047) s += 2;
    else if (code >= 55296 && code <= 56319) {
      s += 4;
      i++;
    } else s += 3;
  }
  return s;
}
var LegacyStorageManager = class {
  constructor(storagePort, config) {
    this.storagePort = storagePort;
    this.config = config;
  }
  validateCowRecord(category, record) {
    switch (category) {
      case "econ_acc":
        return this.validateAccountRecord(record, 2);
      case "econ_stl":
        return this.validateStallRecord(record, 2);
      case "econ_lot":
        return this.validateLotRecord(record, 2);
      case "econ_rec":
        return this.validateQuarantineRecord(record, 2);
      case "econ_op":
        return this.validateOperationRecord(record, 2);
    }
  }
  loadAll() {
    const allKeys = this.storagePort.listShardKeys("econ_");
    for (const key2 of allKeys) {
      if (key2 === "econ_meta") continue;
      const raw = this.storagePort.loadShard(key2);
      if (raw !== null) {
        try {
          JSON.parse(raw);
        } catch (err) {
          throw new EconomyError(
            "CORRUPTED_DATA",
            `Shard '${key2}' contains malformed JSON: ${String(err)}`
          );
        }
      }
    }
    const metaRaw = this.storagePort.loadShard("econ_meta");
    if (metaRaw === null) {
      return null;
    }
    let meta;
    try {
      meta = JSON.parse(metaRaw);
    } catch (err) {
      throw new EconomyError(
        "CORRUPTED_DATA",
        `Meta shard 'econ_meta' is malformed JSON: ${String(err)}`
      );
    }
    if (typeof meta !== "object" || meta === null) {
      throw new EconomyError("CORRUPTED_DATA", "Meta shard 'econ_meta' is not an object");
    }
    if (meta.schemaVersion !== 1 && meta.schemaVersion !== CURRENT_SCHEMA_VERSION) {
      throw new EconomyError(
        "CORRUPTED_DATA",
        `Unsupported schema version ${meta.schemaVersion}; expected ${CURRENT_SCHEMA_VERSION}`
      );
    }
    if (!Number.isSafeInteger(meta.generation) || meta.generation < 0) {
      throw new EconomyError("CORRUPTED_DATA", `Invalid generation in meta: ${meta.generation}`);
    }
    if (!Number.isSafeInteger(meta.reserveDiamonds) || meta.reserveDiamonds < 0) {
      throw new EconomyError(
        "CORRUPTED_DATA",
        `Invalid reserveDiamonds in meta: ${meta.reserveDiamonds}`
      );
    }
    const shardBytesUsage = {
      econ_meta: utf8ByteLength2(metaRaw)
    };
    const categories = [
      ["econ_acc", meta.accountShardCount],
      ["econ_stl", meta.stallShardCount],
      ["econ_lot", meta.lotShardCount],
      ["econ_rec", meta.recoveryShardCount],
      ["econ_op", meta.opShardCount]
    ];
    for (const [prefix, count2] of categories) {
      if (!Number.isSafeInteger(count2) || count2 < 0 || count2 > allKeys.length) {
        throw new EconomyError("CORRUPTED_DATA", `Invalid shard count for ${prefix}`);
      }
    }
    if (meta.shards !== void 0 && !Array.isArray(meta.shards)) throw new EconomyError("CORRUPTED_DATA", "Invalid shard descriptors");
    if (meta.schemaVersion === 2 && (!Array.isArray(meta.shards) || !meta.metaChecksum)) {
      throw new EconomyError("CORRUPTED_DATA", "Version 2 requires checksummed shard descriptors");
    }
    if (meta.metaChecksum !== void 0 && (!Array.isArray(meta.shards) || meta.metaChecksum !== computeChecksum3(JSON.stringify(meta.shards)))) {
      throw new EconomyError("CORRUPTED_DATA", "Shard descriptor checksum mismatch");
    }
    if (Array.isArray(meta.shards)) {
      const expected = /* @__PURE__ */ new Set();
      for (const [prefix, count2] of categories) for (let i = 0; i < count2; i++) expected.add(`${prefix}_g${meta.generation}_${i}`);
      if (meta.shards.length !== expected.size) throw new EconomyError("CORRUPTED_DATA", "Shard descriptor count mismatch");
      for (const desc of meta.shards) {
        if (!desc || !expected.delete(desc.key) || !Number.isSafeInteger(desc.byteLength) || desc.byteLength < 0 || typeof desc.checksum !== "string") {
          throw new EconomyError("CORRUPTED_DATA", "Invalid or duplicate shard descriptor");
        }
        const raw = this.storagePort.loadShard(desc.key);
        if (raw === null) throw new EconomyError("CORRUPTED_DATA", `Missing expected referenced shard '${desc.key}' for generation ${meta.generation}`);
        if (utf8ByteLength2(raw) !== desc.byteLength || computeChecksum3(raw) !== desc.checksum) {
          throw new EconomyError("CORRUPTED_DATA", `Checksum or byte length mismatch on shard '${desc.key}'`);
        }
      }
    }
    const accounts = this.loadCategoryShards(
      "econ_acc",
      meta.generation,
      meta.accountShardCount,
      shardBytesUsage,
      (item2) => this.validateAccountRecord(item2, meta.schemaVersion),
      meta.shards
    );
    const stalls = this.loadCategoryShards(
      "econ_stl",
      meta.generation,
      meta.stallShardCount,
      shardBytesUsage,
      (item2) => this.validateStallRecord(item2, meta.schemaVersion),
      meta.shards
    );
    const lots = this.loadCategoryShards(
      "econ_lot",
      meta.generation,
      meta.lotShardCount,
      shardBytesUsage,
      (item2) => this.validateLotRecord(item2, meta.schemaVersion),
      meta.shards
    );
    const recoveries = this.loadCategoryShards(
      "econ_rec",
      meta.generation,
      meta.recoveryShardCount,
      shardBytesUsage,
      (item2) => this.validateQuarantineRecord(item2, meta.schemaVersion),
      meta.shards
    );
    const operations = this.loadCategoryShards(
      "econ_op",
      meta.generation,
      meta.opShardCount,
      shardBytesUsage,
      (item2) => this.validateOperationRecord(item2, meta.schemaVersion),
      meta.shards
    );
    for (const ids of [
      accounts.map((r) => r.accountId),
      stalls.map((r) => r.stallId),
      lots.map((r) => r.lotId),
      recoveries.map((r) => r.recoveryId),
      operations.map((r) => r.opId)
    ]) {
      if (new Set(ids).size !== ids.length) throw new EconomyError("CORRUPTED_DATA", "Duplicate persisted record identity");
    }
    const definedColumns = stalls.map((r) => r.columnId).filter((c) => typeof c === "string" && c.length > 0);
    if (new Set(definedColumns).size !== definedColumns.length) {
      throw new EconomyError("CORRUPTED_DATA", "Duplicate persisted stall column identity");
    }
    return {
      schemaVersion: meta.schemaVersion,
      generation: meta.generation,
      reserveDiamonds: meta.reserveDiamonds,
      bankCommission: meta.bankCommission,
      accounts,
      stalls,
      lots,
      recoveries,
      operations,
      shardBytesUsage
    };
  }
  saveAll(data) {
    const shardBytesUsage = {};
    const shardDescriptors = [];
    const generation = data.generation;
    const saveStallColumns = data.stalls.map((r) => r.columnId).filter((c) => typeof c === "string" && c.length > 0);
    if (new Set(saveStallColumns).size !== saveStallColumns.length) {
      throw new EconomyError("CORRUPTED_DATA", "Duplicate stall column identity");
    }
    const accountShardCount = this.saveCategoryShards(
      "econ_acc",
      generation,
      data.accounts,
      shardBytesUsage,
      shardDescriptors
    );
    const stallShardCount = this.saveCategoryShards(
      "econ_stl",
      generation,
      data.stalls,
      shardBytesUsage,
      shardDescriptors
    );
    const lotShardCount = this.saveCategoryShards(
      "econ_lot",
      generation,
      data.lots,
      shardBytesUsage,
      shardDescriptors
    );
    const recoveryShardCount = this.saveCategoryShards(
      "econ_rec",
      generation,
      data.recoveries,
      shardBytesUsage,
      shardDescriptors
    );
    const opShardCount = this.saveCategoryShards(
      "econ_op",
      generation,
      data.operations,
      shardBytesUsage,
      shardDescriptors
    );
    const meta = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      generation,
      reserveDiamonds: data.reserveDiamonds,
      bankCommission: data.bankCommission,
      accountShardCount,
      stallShardCount,
      lotShardCount,
      recoveryShardCount,
      opShardCount,
      shards: shardDescriptors,
      metaChecksum: computeChecksum3(JSON.stringify(shardDescriptors))
    };
    const metaRaw = JSON.stringify(meta);
    this.storagePort.saveShard("econ_meta", metaRaw);
    if (this.storagePort.loadShard("econ_meta") !== metaRaw) throw new EconomyError("STORAGE_ERROR", "Meta write read-back mismatch");
    shardBytesUsage["econ_meta"] = utf8ByteLength2(metaRaw);
    this.cleanupOldGenerations(generation - 2);
    return shardBytesUsage;
  }
  loadCategoryShards(prefix, generation, shardCount, shardBytesUsage, validator, explicitDescriptors) {
    const items = [];
    let keys = [];
    if (explicitDescriptors && explicitDescriptors.length > 0) {
      keys = explicitDescriptors.filter((d) => d.key.startsWith(`${prefix}_g${generation}_`)).map((d) => d.key);
    }
    if (keys.length === 0) {
      for (let i = 0; i < shardCount; i++) {
        const genKey = `${prefix}_g${generation}_${i}`;
        const legacyKey = `${prefix}_${i}`;
        if (this.storagePort.loadShard(genKey) !== null) {
          keys.push(genKey);
        } else {
          keys.push(legacyKey);
        }
      }
    }
    for (const key2 of keys) {
      const raw = this.storagePort.loadShard(key2);
      if (raw === null) {
        throw new EconomyError(
          "CORRUPTED_DATA",
          `Missing expected shard '${key2}' (declared count: ${shardCount})`
        );
      }
      shardBytesUsage[key2] = utf8ByteLength2(raw);
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        throw new EconomyError(
          "CORRUPTED_DATA",
          `Shard '${key2}' contains malformed JSON: ${String(err)}`
        );
      }
      if (!Array.isArray(parsed)) {
        throw new EconomyError("CORRUPTED_DATA", `Shard '${key2}' is not an array`);
      }
      for (const item2 of parsed) {
        items.push(validator(item2));
      }
    }
    return items;
  }
  saveCategoryShards(prefix, generation, items, shardBytesUsage, shardDescriptors) {
    const chunks = [];
    let currentChunk = [];
    for (const item2 of items) {
      if (utf8ByteLength2(JSON.stringify([item2])) > this.config.maxShardBytes) {
        throw new EconomyError("STORAGE_ERROR", `Single item in category '${prefix}' exceeds maxShardBytes`);
      }
      currentChunk.push(item2);
      const testJson = JSON.stringify(currentChunk);
      const bytes = utf8ByteLength2(testJson);
      if (bytes > this.config.maxShardBytes) {
        currentChunk.pop();
        if (currentChunk.length === 0) {
          throw new EconomyError(
            "STORAGE_ERROR",
            `Single item in category '${prefix}' exceeds maxShardBytes (${bytes} > ${this.config.maxShardBytes})`
          );
        }
        chunks.push(currentChunk);
        currentChunk = [item2];
      }
    }
    if (currentChunk.length > 0 || chunks.length === 0) {
      chunks.push(currentChunk);
    }
    for (let i = 0; i < chunks.length; i++) {
      const key2 = `${prefix}_g${generation}_${i}`;
      const raw = JSON.stringify(chunks[i]);
      this.storagePort.saveShard(key2, raw);
      if (this.storagePort.loadShard(key2) !== raw) throw new EconomyError("STORAGE_ERROR", `Shard '${key2}' write read-back mismatch`);
      const byteLen = utf8ByteLength2(raw);
      const chk = computeChecksum3(raw);
      shardBytesUsage[key2] = byteLen;
      shardDescriptors.push({ key: key2, byteLength: byteLen, checksum: chk });
    }
    return chunks.length;
  }
  cleanupOldGenerations(maxRetainedOldGen) {
    if (maxRetainedOldGen < 1) return;
    const allKeys = this.storagePort.listShardKeys("econ_");
    const genRegex = /^econ_[a-z]+_g(\d+)_\d+$/;
    for (const key2 of allKeys) {
      const match = genRegex.exec(key2);
      if (match) {
        const gen = parseInt(match[1], 10);
        if (gen <= maxRetainedOldGen) {
          this.storagePort.deleteShard(key2);
        }
      }
    }
  }
  validateAccountRecord(val, schemaVersion) {
    if (typeof val !== "object" || val === null) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid account record: not an object");
    }
    const rec = val;
    if (typeof rec.accountId !== "string" || rec.accountId.length === 0) {
      throw new EconomyError("CORRUPTED_DATA", "Account record missing accountId");
    }
    if (typeof rec.coins !== "number" || !Number.isSafeInteger(rec.coins) || rec.coins < 0 || rec.coins > 2e9) {
      throw new EconomyError("CORRUPTED_DATA", `Account ${rec.accountId} has invalid coins: ${rec.coins}`);
    }
    if (typeof rec.revision !== "number" || !Number.isSafeInteger(rec.revision) || rec.revision < 0) {
      throw new EconomyError("CORRUPTED_DATA", `Account ${rec.accountId} has invalid revision`);
    }
    const pendingCoins = schemaVersion === 1 ? 0 : rec.pendingCoins;
    const lifetimeSalesCoins = schemaVersion === 1 ? 0 : rec.lifetimeSalesCoins;
    const salesTrackedSince = schemaVersion === 1 ? Date.now() : rec.salesTrackedSince;
    for (const [name, value] of Object.entries({ pendingCoins, lifetimeSalesCoins, salesTrackedSince })) {
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new EconomyError("CORRUPTED_DATA", `Account ${rec.accountId} has invalid ${name}`);
    }
    if (rec.coins + pendingCoins > this.config.maxBalanceCoins) throw new EconomyError("CORRUPTED_DATA", "Combined account balance exceeds cap");
    if (rec.lastTransferSequence !== void 0 && (!Number.isSafeInteger(rec.lastTransferSequence) || rec.lastTransferSequence < 0)) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid persisted transfer sequence");
    }
    if (rec.lastRoyalDepositSequence !== void 0 && (!Number.isSafeInteger(rec.lastRoyalDepositSequence) || rec.lastRoyalDepositSequence < 0)) throw new EconomyError("CORRUPTED_DATA", "Invalid Royal deposit sequence");
    if (rec.lastAuctionBidSequence !== void 0 && (!Number.isSafeInteger(rec.lastAuctionBidSequence) || rec.lastAuctionBidSequence < 0)) throw new EconomyError("CORRUPTED_DATA", "Invalid auction bid sequence");
    if (rec.lastUpgradeSequence !== void 0 && (!Number.isSafeInteger(rec.lastUpgradeSequence) || rec.lastUpgradeSequence < 0)) throw new EconomyError("CORRUPTED_DATA", "Invalid persisted upgrade sequence");
    if (rec.centralBankerMilestoneEligible !== void 0 && typeof rec.centralBankerMilestoneEligible !== "boolean") throw new EconomyError("CORRUPTED_DATA", "Invalid Central Banker eligibility");
    return {
      ...rec.centralBankerMilestoneEligible !== void 0 ? { centralBankerMilestoneEligible: rec.centralBankerMilestoneEligible } : {},
      accountId: rec.accountId,
      lastRoyalDepositSequence: rec.lastRoyalDepositSequence,
      pendingCoins,
      lifetimeSalesCoins,
      salesTrackedSince,
      displayName: typeof rec.displayName === "string" ? rec.displayName : rec.accountId,
      coins: rec.coins,
      revision: rec.revision,
      lastTransferSequence: rec.lastTransferSequence ?? 0,
      lastAuctionBidSequence: rec.lastAuctionBidSequence ?? 0,
      lastUpgradeSequence: rec.lastUpgradeSequence ?? 0,
      bankCardActivated: rec.bankCardActivated === true,
      ...validatedSalesFields(rec),
      firstListingMilestonePending: Boolean(rec.firstListingMilestonePending),
      hasListedBefore: Boolean(rec.hasListedBefore),
      createdAt: typeof rec.createdAt === "number" ? rec.createdAt : Date.now(),
      updatedAt: typeof rec.updatedAt === "number" ? rec.updatedAt : Date.now()
    };
  }
  validateStallRecord(val, schemaVersion) {
    if (typeof val !== "object" || val === null) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid stall record");
    }
    const rec = val;
    if (typeof rec.stallId !== "string" || typeof rec.ownerAccountId !== "string") {
      throw new EconomyError("CORRUPTED_DATA", "Stall record missing stallId or ownerAccountId");
    }
    if (!Array.isArray(rec.lotIds)) {
      throw new EconomyError("CORRUPTED_DATA", `Stall ${rec.stallId} lotIds must be an array`);
    }
    if (rec.tier !== void 0 && (typeof rec.tier !== "number" || !Number.isSafeInteger(rec.tier) || rec.tier !== 5 && rec.tier !== 10 && rec.tier !== 20)) {
      throw new EconomyError("CORRUPTED_DATA", `Stall ${rec.stallId} has invalid tier: ${rec.tier}`);
    }
    if (rec.columnId !== void 0 && (typeof rec.columnId !== "string" || rec.columnId.length === 0 || rec.columnId.length > 64)) {
      throw new EconomyError("CORRUPTED_DATA", `Stall ${rec.stallId} has invalid columnId: ${rec.columnId}`);
    }
    if (schemaVersion === 2 && (!["ACTIVE", "DRAINING"].includes(rec.status) || !Number.isSafeInteger(rec.revision) || rec.revision < 0 || rec.stallId.length === 0 || rec.ownerAccountId.length === 0 || rec.lotIds.some((id2) => typeof id2 !== "string" || id2.length === 0) || new Set(rec.lotIds).size !== rec.lotIds.length)) throw new EconomyError("CORRUPTED_DATA", `Invalid version 2 stall ${rec.stallId}`);
    const tier = rec.tier !== void 0 ? rec.tier : 5;
    return {
      status: rec.status === "DRAINING" ? "DRAINING" : "ACTIVE",
      stallId: rec.stallId,
      ownerAccountId: rec.ownerAccountId,
      displayName: typeof rec.displayName === "string" ? rec.displayName : rec.stallId,
      location: rec.location ?? { dimension: "overworld", x: 0, y: 0, z: 0 },
      revision: typeof rec.revision === "number" ? rec.revision : 1,
      tier,
      ...rec.columnId !== void 0 ? { columnId: rec.columnId } : {},
      lotIds: rec.lotIds,
      createdAt: typeof rec.createdAt === "number" ? rec.createdAt : Date.now(),
      updatedAt: typeof rec.updatedAt === "number" ? rec.updatedAt : Date.now()
    };
  }
  validateLotRecord(val, schemaVersion) {
    if (typeof val !== "object" || val === null) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid lot record");
    }
    const rec = val;
    if (typeof rec.lotId !== "string" || typeof rec.stallId !== "string" || typeof rec.sellerAccountId !== "string") {
      throw new EconomyError("CORRUPTED_DATA", "Lot record missing IDs");
    }
    if (typeof rec.priceCoins !== "number" || !Number.isSafeInteger(rec.priceCoins) || rec.priceCoins < 1 || rec.priceCoins > 9999) {
      throw new EconomyError("CORRUPTED_DATA", `Lot ${rec.lotId} has invalid price: ${rec.priceCoins}`);
    }
    if (typeof rec.count !== "number" || !Number.isSafeInteger(rec.count) || rec.count < 1) {
      throw new EconomyError("CORRUPTED_DATA", `Lot ${rec.lotId} has invalid count: ${rec.count}`);
    }
    if (schemaVersion === 2 && (!["ACTIVE", "SOLD", "DELISTED", "FORECLOSED"].includes(rec.status) || !Number.isSafeInteger(rec.revision) || rec.revision < 0 || !rec.lotId || !rec.stallId || !rec.sellerAccountId || typeof rec.escrowSlotKey !== "string" || !rec.escrowSlotKey)) throw new EconomyError("CORRUPTED_DATA", `Invalid version 2 lot ${rec.lotId}`);
    if (rec.catalog !== void 0) {
      try {
        validateListingCatalog(rec.catalog, rec.priceCoins);
        if (rec.catalog.components.reduce((sum, c) => sum + c.quantity, 0) !== rec.count || rec.status === "ACTIVE" && (!rec.catalog.stock.length || rec.escrowSlotKey !== rec.catalog.stock[0].escrowSlotKeys[0])) throw Error("Catalog quantities or primary custody address changed");
      } catch (error) {
        throw new EconomyError("CORRUPTED_DATA", `Invalid catalog for lot ${rec.lotId}: ${String(error)}`);
      }
    }
    return {
      ...rec.catalog !== void 0 ? { catalog: JSON.parse(JSON.stringify(rec.catalog)) } : {},
      lotId: rec.lotId,
      stallId: rec.stallId,
      sellerAccountId: rec.sellerAccountId,
      priceCoins: rec.priceCoins,
      count: rec.count,
      escrowSlotKey: typeof rec.escrowSlotKey === "string" ? rec.escrowSlotKey : `esc_${rec.lotId}`,
      itemPreview: rec.itemPreview ?? { typeId: "unknown", amount: rec.count },
      revision: typeof rec.revision === "number" ? rec.revision : 1,
      status: rec.status ?? "ACTIVE",
      createdAt: typeof rec.createdAt === "number" ? rec.createdAt : Date.now(),
      updatedAt: typeof rec.updatedAt === "number" ? rec.updatedAt : Date.now()
    };
  }
  validateQuarantineRecord(val, schemaVersion) {
    if (typeof val !== "object" || val === null) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid quarantine record");
    }
    const rec = val;
    if (typeof rec.recoveryId !== "string" || typeof rec.ownerAccountId !== "string") {
      throw new EconomyError("CORRUPTED_DATA", "Quarantine record missing recoveryId or ownerAccountId");
    }
    const validStatuses = ["PENDING", "CLAIMED", "WRITTEN_OFF", "BLOCKED"];
    if (schemaVersion === 2 && (!validStatuses.includes(rec.status) || !rec.recoveryId || !rec.ownerAccountId || !Number.isSafeInteger(rec.count) || rec.count < (rec.cargo && rec.status === "CLAIMED" ? 0 : 1) || rec.originStallId !== void 0 && (typeof rec.originStallId !== "string" || !rec.originStallId))) throw new EconomyError("CORRUPTED_DATA", `Invalid version 2 recovery ${rec.recoveryId}`);
    if (rec.cargo !== void 0) {
      try {
        validateRecoveryCargo(rec.cargo);
        const remaining = cargoRemaining(rec.cargo);
        if (rec.count !== remaining || rec.status === "CLAIMED" !== (remaining === 0)) throw Error("Composite recovery total changed");
      } catch (error) {
        throw new EconomyError("CORRUPTED_DATA", String(error));
      }
    }
    const status = validStatuses.includes(rec.status) ? rec.status : "PENDING";
    return {
      ...rec.cargo ? { cargo: JSON.parse(JSON.stringify(rec.cargo)) } : {},
      recoveryId: rec.recoveryId,
      originStallId: rec.originStallId,
      ownerAccountId: rec.ownerAccountId,
      opId: typeof rec.opId === "string" ? rec.opId : "",
      escrowSlotKey: typeof rec.escrowSlotKey === "string" ? rec.escrowSlotKey : "",
      itemPreview: rec.itemPreview ?? { typeId: "unknown", amount: 1 },
      count: typeof rec.count === "number" ? rec.count : 1,
      reason: typeof rec.reason === "string" ? rec.reason : "unknown",
      status,
      createdAt: typeof rec.createdAt === "number" ? rec.createdAt : Date.now(),
      claimedAt: rec.claimedAt
    };
  }
  validateOperationRecord(val, schemaVersion) {
    if (typeof val !== "object" || val === null) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid operation record");
    }
    const rec = val;
    if (typeof rec.opId !== "string" || typeof rec.type !== "string") {
      throw new EconomyError("CORRUPTED_DATA", "Operation record missing opId or type");
    }
    const validStatuses = ["COMMITTED", "FAILED", "QUARANTINED", "PENDING"];
    const validTypes = [
      "ROYAL_DEPOSIT",
      "AUCTION_CONFIGURE",
      "AUCTION_OPEN",
      "AUCTION_BID",
      "AUCTION_SETTLE",
      "AUCTION_CLAIM",
      "ACTIVATE_CARD",
      "TRANSFER",
      "COLLECT_EARNINGS",
      "DEPOSIT",
      "WITHDRAW",
      "CLAIM_STALL",
      "UPGRADE_STALL",
      "RENAME_STALL",
      "ABANDON_STALL",
      "FORECLOSE_STALL",
      "LIST",
      "REPRICE",
      "DELIST",
      "BUY",
      "RECOVERY_CLAIM",
      "ADMIN_GIVE",
      "ADMIN_TAKE",
      "COMMISSION_BANK",
      "DECOMMISSION_BANK"
    ];
    if (schemaVersion === 2 && (!validStatuses.includes(rec.status) || !validTypes.includes(rec.type) || !rec.opId || !Number.isSafeInteger(rec.generation) || rec.generation < 0 || !Array.isArray(rec.affectedAccounts) || rec.affectedAccounts.some((id2) => typeof id2 !== "string" || !id2))) throw new EconomyError("CORRUPTED_DATA", `Invalid version 2 operation ${rec.opId}`);
    const status = validStatuses.includes(rec.status) ? rec.status : "COMMITTED";
    if (rec.type === "TRANSFER") {
      const details = rec.details;
      if (!details || typeof details.requestId !== "string" || !/^[1-9][0-9]{0,14}$/.test(details.requestId) || typeof details.recipientId !== "string" || !details.recipientId || details.recipientId === rec.initiatorAccountId || !Number.isSafeInteger(details.amountCoins) || details.amountCoins < 1 || !Array.isArray(rec.affectedAccounts) || !rec.affectedAccounts.includes(rec.initiatorAccountId) || !rec.affectedAccounts.includes(details.recipientId)) {
        throw new EconomyError("CORRUPTED_DATA", `Invalid transfer journal ${rec.opId}`);
      }
      if (details.receipt !== void 0) {
        const receipt = details.receipt;
        if (!receipt || typeof receipt !== "object" || receipt.opId !== rec.opId || receipt.requestId !== details.requestId || receipt.senderAccountId !== rec.initiatorAccountId || receipt.recipientAccountId !== details.recipientId || receipt.amountCoins !== details.amountCoins || receipt.timestamp !== rec.timestamp || !Number.isSafeInteger(receipt.senderAvailableCoins) || receipt.senderAvailableCoins < 0 || !Number.isSafeInteger(receipt.recipientAvailableCoins) || receipt.recipientAvailableCoins < 0) {
          throw new EconomyError("CORRUPTED_DATA", `Invalid transfer receipt ${rec.opId}`);
        }
      }
    }
    if (rec.type === "UPGRADE_STALL") {
      const details = rec.details;
      if (details && details.receipt !== void 0) {
        const receipt = details.receipt;
        if (!receipt || typeof receipt !== "object" || receipt.opId !== rec.opId || receipt.accountId !== rec.initiatorAccountId || !Number.isSafeInteger(receipt.previousTier) || !Number.isSafeInteger(receipt.newTier) || !Number.isSafeInteger(receipt.cost)) {
          throw new EconomyError("CORRUPTED_DATA", `Invalid upgrade receipt ${rec.opId}`);
        }
      }
    }
    return {
      opId: rec.opId,
      type: rec.type,
      status,
      initiatorAccountId: typeof rec.initiatorAccountId === "string" ? rec.initiatorAccountId : "system",
      timestamp: typeof rec.timestamp === "number" ? rec.timestamp : Date.now(),
      details: typeof rec.details === "object" && rec.details !== null ? rec.details : {},
      affectedAccounts: Array.isArray(rec.affectedAccounts) ? rec.affectedAccounts : [],
      beforeRevisions: typeof rec.beforeRevisions === "object" && rec.beforeRevisions !== null ? rec.beforeRevisions : {},
      afterRevisions: typeof rec.afterRevisions === "object" && rec.afterRevisions !== null ? rec.afterRevisions : {},
      generation: typeof rec.generation === "number" ? rec.generation : 0,
      failureReason: rec.failureReason
    };
  }
};
var StorageManager = class {
  constructor(port2, config) {
    this.port = port2;
    this.legacy = new LegacyStorageManager(port2, config);
    this.cow = new CowLedgerStorage(port2, (category, record) => this.legacy.validateCowRecord(category, record));
    this.useCow = config.storageBackend === "cow";
  }
  legacy;
  cow;
  useCow;
  loadAll() {
    const raw = this.port.loadShard("econ_meta");
    if (raw !== null) {
      const meta = JSON.parse(raw);
      if (meta && typeof meta === "object" && "schemaVersion" in meta && meta.schemaVersion === 3) {
        this.useCow = true;
        return this.cow.loadAll();
      }
    }
    return this.legacy.loadAll();
  }
  saveAll(data, phase = "FINAL") {
    if (!this.useCow && (Object.values(data.monetary ?? {}).some((value) => value !== 0) || data.publicHolds?.length)) {
      throw new EconomyError("STORAGE_ERROR", "Extended financial liabilities require the COW backend");
    }
    if (!this.useCow && (data.auctionCalendar || data.auctions?.length || data.auctionClaims?.length)) {
      throw new EconomyError("STORAGE_ERROR", "Auction records require the COW backend");
    }
    return this.useCow ? this.cow.saveAll(data, phase) : this.legacy.saveAll(data);
  }
  collectGarbage() {
    return this.useCow ? this.cow.collectGarbage() : { phase: "LEGACY", swept: 0 };
  }
  isCowEnabled() {
    return this.useCow;
  }
};

// source/server-addons/economy/src/runtime/item_fingerprint.ts
function metadata(item2, includeAmount) {
  const durability = item2.getComponent("durability");
  const enchantable = item2.getComponent("enchantable");
  return JSON.stringify({
    type: item2.typeId,
    ...includeAmount ? { amount: item2.amount } : {},
    name: item2.nameTag,
    lore: item2.getLore(),
    damage: durability?.damage,
    enchants: enchantable?.getEnchantments().map((e) => [e.type.id, e.level]).sort(),
    dynamic: item2.getDynamicPropertyIds().sort().map((k) => [k, item2.getDynamicProperty(k)]),
    canDestroy: item2.getCanDestroy().sort(),
    canPlace: item2.getCanPlaceOn().sort(),
    tags: item2.getTags().sort(),
    lock: item2.lockMode,
    keep: item2.keepOnDeath
  });
}
function itemIdentity(item2) {
  return metadata(item2, false);
}
function itemFingerprint(item2) {
  return computeChecksum3(metadata(item2, true));
}

// source/server-addons/economy/src/runtime/display_sample_identity.ts
function displaySampleIdentity(item2) {
  const potion = item2.getComponent("minecraft:potion");
  return JSON.stringify({ item: itemIdentity(item2), amount: item2.amount, ...potion ? { potion: { effect: potion.potionEffectType.id, delivery: potion.potionDeliveryType.id, duration: potion.potionEffectType.durationTicks } } : {} });
}
function prepareDisplaySampleIdentity(item2, sampleId) {
  if (item2.amount !== 1 || !/^[-a-zA-Z0-9_:]{1,120}$/.test(sampleId)) throw Error("Split one actual item into its own inventory slot for a display sample");
  const originalLore = item2.getLore();
  if (originalLore.length > 20) throw Error("This sample has unsupported native lore");
  return { version: 1, sampleId, original: displaySampleIdentity(item2), originalLore, marker: `\xA70[economy-display:${sampleId}]` };
}
var markedLore = (identity2) => identity2.originalLore.length === 20 ? [...identity2.originalLore.slice(0, 19), identity2.marker] : [...identity2.originalLore, identity2.marker];
function markDisplaySample(item2, identity2) {
  if (identity2.version !== 1 || displaySampleIdentity(item2) !== identity2.original || JSON.stringify(item2.getLore()) !== JSON.stringify(identity2.originalLore)) throw Error("Original display sample changed before marking");
  const marked = item2.clone();
  marked.setLore(markedLore(identity2));
  if (marked.amount !== 1 || !marked.getLore().includes(identity2.marker)) throw Error("Display custody marker could not be applied");
  return marked;
}
function restoreDisplaySample(item2, identity2) {
  if (identity2.version !== 1 || item2.amount !== 1 || JSON.stringify(item2.getLore()) !== JSON.stringify(markedLore(identity2))) throw Error("Display sample marker changed; native item remains held");
  const restored = item2.clone();
  restored.setLore(identity2.originalLore);
  if (displaySampleIdentity(restored) !== identity2.original) throw Error("Display sample metadata changed; native item remains held");
  return restored;
}

// source/server-addons/economy/src/core/inventory_capacity.ts
function canFitCheckout(slots, deliveries, port2) {
  if (slots.length < 1 || slots.length > 256 || deliveries.length < 1 || deliveries.length > 96) return false;
  try {
    const valid = (count2, max) => Number.isSafeInteger(max) && max >= 1 && max <= 255 && Number.isSafeInteger(count2) && count2 >= 1 && count2 <= max;
    const virtual = slots.map((item2) => {
      if (item2 === void 0) return void 0;
      const count2 = port2.amount(item2), max = port2.maximum(item2);
      if (!valid(count2, max)) throw Error("Invalid inventory stack");
      return { item: item2, count: count2, max };
    });
    for (const item2 of deliveries) {
      const max = port2.maximum(item2);
      let remaining = port2.amount(item2);
      if (!valid(remaining, max)) return false;
      for (const slot of virtual) {
        if (!slot || slot.max !== max || slot.count >= max || !port2.stackable(slot.item, item2)) continue;
        const moved = Math.min(remaining, max - slot.count);
        slot.count += moved;
        remaining -= moved;
        if (!remaining) break;
      }
      if (remaining) {
        const empty = virtual.findIndex((slot) => slot === void 0);
        if (empty < 0) return false;
        virtual[empty] = { item: item2, count: remaining, max };
      }
    }
    return true;
  } catch {
    return false;
  }
}

// source/server-addons/economy/src/runtime/inventory.ts
import {
  world,
  system,
  ItemStack
} from "@minecraft/server";
function isOrdinaryDiamond(item2) {
  if (!item2 || item2.typeId !== "minecraft:diamond" || item2.nameTag !== void 0 && item2.nameTag !== "") return false;
  if (item2.getLore()?.length || item2.getDynamicPropertyIds()?.length) return false;
  const enchant = item2.getComponent("enchantable");
  if (enchant && typeof enchant.getEnchantments === "function" && enchant.getEnchantments()?.length) return false;
  const durability = item2.getComponent("durability");
  return !durability || typeof durability.damage !== "number" || durability.damage <= 0;
}
var MinecraftInventory = class {
  activeBindings = /* @__PURE__ */ new Map();
  getPlayer(holderId) {
    if (!holderId || typeof holderId !== "string") {
      throw new Error("Invalid holderId: account ID must be a non-empty string");
    }
    const matching = [];
    for (const p of world.getAllPlayers()) {
      if (p.getDynamicProperty("bedrock_econ:account_id") === holderId) {
        matching.push(p);
      }
    }
    if (matching.length === 0) {
      throw new Error(`Player with account ID ${holderId} not found`);
    }
    if (matching.length > 1) {
      throw new Error(`Duplicate players found for account ID ${holderId}`);
    }
    const player = matching[0];
    const worldPlayerId = world.getDynamicProperty(`bedrock_econ:account_binding:${holderId}`);
    if (typeof worldPlayerId === "string" && worldPlayerId !== player.id) {
      throw new Error(`Conflicting world reverse binding for account ${holderId}`);
    }
    const worldAccountId = world.getDynamicProperty(`bedrock_econ:player_binding:${player.id}`);
    if (typeof worldAccountId === "string" && worldAccountId !== holderId) {
      throw new Error(`Conflicting world reverse binding for player ${player.id}`);
    }
    return player;
  }
  isOrdinaryDiamond(item2) {
    return isOrdinaryDiamond(item2);
  }
  selectStack(holderId, slot) {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) throw new Error("Player inventory container unavailable");
    if (slot < 0 || slot >= inv.container.size) {
      throw new Error(`Invalid slot index ${slot}`);
    }
    const item2 = inv.container.getItem(slot);
    if (!item2) throw new Error(`No item at slot ${slot}`);
    const handle = item2.clone();
    this.activeBindings.set(holderId, [{
      slot,
      tick: system.currentTick,
      handle
    }]);
    return handle;
  }
  selectStacks(holderId, slots) {
    this.activeBindings.delete(holderId);
    if (!Array.isArray(slots) || slots.length < 1 || slots.length > 6 || new Set(slots).size !== slots.length) throw Error("Choose one to six distinct inventory slots");
    const container2 = this.getPlayer(holderId).getComponent("minecraft:inventory")?.container;
    if (!container2) throw Error("Player inventory container unavailable");
    const bindings = slots.map((slot) => {
      if (!Number.isSafeInteger(slot) || slot < 0 || slot >= container2.size) throw Error("Invalid component slot");
      const item2 = container2.getItem(slot);
      if (!item2) throw Error("A component slot is empty");
      return { slot, tick: system.currentTick, handle: item2.clone() };
    });
    this.activeBindings.set(holderId, bindings);
    return bindings.map((b) => b.handle);
  }
  /** Bind an exact stackable variant across inventory slots for one synchronous
   * listing transaction. Each removal revalidates every remaining native slot. */
  selectStockGroup(holderId, slots) {
    this.activeBindings.delete(holderId);
    if (!Array.isArray(slots) || !slots.length || slots.length > 36 || new Set(slots).size !== slots.length) throw Error("Choose distinct inventory stock slots");
    const container2 = this.getPlayer(holderId).getComponent("minecraft:inventory")?.container;
    if (!container2) throw Error("Inventory is unavailable");
    const group = slots.map((slot) => {
      if (!Number.isSafeInteger(slot) || slot < 0 || slot >= container2.size) throw Error("Invalid stock slot");
      const item2 = container2.getItem(slot);
      if (!item2 || !this.isSupportedItem(item2).supported) throw Error("Selected stock changed");
      return { slot, expected: item2.clone() };
    });
    const first = group[0].expected, unit = first.clone();
    unit.amount = 1;
    const identity2 = displaySampleIdentity(unit);
    for (const entry of group) {
      const other = entry.expected.clone();
      other.amount = 1;
      if (displaySampleIdentity(other) !== identity2 || group.length > 1 && !first.isStackableWith(entry.expected)) throw Error("Group only truly equivalent native stackable items");
    }
    const handle = first.clone();
    handle.amount = 1;
    this.activeBindings.set(holderId, [{ slot: slots[0], tick: system.currentTick, handle, group }]);
    return handle;
  }
  stockBinding(item2) {
    for (const bindings of this.activeBindings.values()) {
      const binding = bindings.find((binding2) => binding2.handle === item2 && binding2.group);
      if (binding) return binding;
    }
    return;
  }
  selectionEvidence(item2) {
    const binding = this.stockBinding(item2);
    if (!binding?.group) return;
    return { identity: this.describeExactItem(item2).identity, slots: binding.group.map((entry) => ({ slot: entry.slot, count: entry.expected.amount })) };
  }
  verifyStockGroup(holderId, binding) {
    if (binding.tick !== system.currentTick) throw Error("Stock selection expired");
    const container2 = this.getPlayer(holderId).getComponent("minecraft:inventory")?.container;
    if (!container2) throw Error("Inventory unavailable");
    for (const entry of binding.group ?? []) {
      const current2 = container2.getItem(entry.slot);
      if (!current2 || displaySampleIdentity(current2) !== displaySampleIdentity(entry.expected)) throw Error("Exact inventory stock changed");
    }
  }
  removeStockGroup(holderId, binding, count2) {
    this.verifyStockGroup(holderId, binding);
    const group = binding.group, total2 = group.reduce((sum, entry) => sum + entry.expected.amount, 0);
    if (!Number.isSafeInteger(count2) || count2 < 1 || count2 > binding.handle.maxAmount || count2 > total2) return { success: false, errorReason: "INVALID_STOCK_QUANTITY" };
    const container2 = this.getPlayer(holderId).getComponent("minecraft:inventory").container, result = binding.handle.clone();
    result.amount = count2;
    let remaining = count2;
    for (const entry of group) {
      if (!remaining) break;
      const take = Math.min(entry.expected.amount, remaining), left = entry.expected.amount - take;
      if (left) {
        const next = entry.expected.clone();
        next.amount = left;
        container2.setItem(entry.slot, next);
        const actual = container2.getItem(entry.slot);
        if (!actual || displaySampleIdentity(actual) !== displaySampleIdentity(next)) throw Error("Stock source write is uncertain");
        entry.expected = next;
      } else {
        container2.setItem(entry.slot, void 0);
        if (container2.getItem(entry.slot) !== void 0) throw Error("Stock source removal is uncertain");
        entry.expected = entry.expected.clone();
        entry.expected.amount = 1;
      }
      remaining -= take;
      if (!left) entry.slot = -1;
    }
    binding.group = group.filter((entry) => entry.slot >= 0);
    if (!binding.group.length) this.activeBindings.delete(holderId);
    return { success: true, item: result };
  }
  describeExactItem(item2) {
    const unit = item2.clone();
    unit.amount = 1;
    const binding = this.stockBinding(item2);
    return { identity: displaySampleIdentity(unit), count: binding?.group?.reduce((sum, entry) => sum + entry.expected.amount, 0) ?? item2.amount, nativeMaxStack: item2.maxAmount };
  }
  isSupportedItem(item2) {
    if (!item2 || item2.typeId === "minecraft:air") {
      return { supported: false, reason: "Air or empty item is not supported" };
    }
    if (item2.typeId.includes("shulker_box") || item2.typeId.includes("bundle")) {
      return { supported: false, reason: "Nested containers (all shulker boxes and bundles, including empty ones) are not qualified for listing" };
    }
    return { supported: true };
  }
  createPreview(item2) {
    const durability = item2.getComponent("durability");
    const enchantable = item2.getComponent("enchantable");
    let enchants;
    if (enchantable && typeof enchantable.getEnchantments === "function") {
      enchants = enchantable.getEnchantments().map((e) => {
        const typeId = e?.type?.id ?? "unknown";
        return `${typeId}:${e.level}`;
      });
    }
    const potion = item2.getComponent("minecraft:potion");
    return {
      ...potion ? { potion: { effectId: potion.potionEffectType.id, deliveryId: potion.potionDeliveryType.id, durationTicks: potion.potionEffectType.durationTicks } } : {},
      typeId: item2.typeId,
      nameTag: item2.nameTag,
      amount: item2.amount,
      damage: durability ? durability.damage : void 0,
      enchantmentsSummary: enchants,
      lore: item2.getLore()
    };
  }
  deliveryTarget(holderId) {
    const player = this.getPlayer(holderId), container2 = player.getComponent("minecraft:inventory")?.container;
    if (!player.isValid || !container2) throw Error("Authenticated recipient inventory is unavailable");
    return { container: container2, playerId: player.id };
  }
  canReceiveItems(holderId, items) {
    try {
      const container2 = this.getPlayer(holderId).getComponent("minecraft:inventory")?.container;
      if (!container2) return false;
      return canFitCheckout(Array.from({ length: container2.size }, (_, slot) => container2.getItem(slot)), items, { amount: (item2) => item2.amount, maximum: (item2) => item2.maxAmount, stackable: (left, right) => left.isStackableWith(right) });
    } catch {
      return false;
    }
  }
  getAvailableCapacity(holderId, itemTemplate, requestedCount) {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return 0;
    const maxStack = itemTemplate.maxAmount || 64;
    let space = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item2 = inv.container.getItem(i);
      if (!item2) {
        space += maxStack;
      } else if (item2.isStackableWith(itemTemplate)) {
        space += Math.max(0, maxStack - item2.amount);
      }
      if (space >= requestedCount) return requestedCount;
    }
    return space;
  }
  getDiamondCapacity(holderId) {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return 0;
    let space = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item2 = inv.container.getItem(i);
      if (!item2) {
        space += 64;
      } else if (this.isOrdinaryDiamond(item2)) {
        space += Math.max(0, 64 - item2.amount);
      }
    }
    return space;
  }
  countDiamonds(holderId) {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return 0;
    let count2 = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item2 = inv.container.getItem(i);
      if (item2 && this.isOrdinaryDiamond(item2)) {
        count2 += item2.amount;
      }
    }
    return count2;
  }
  removeDiamonds(holderId, count2) {
    if (count2 <= 0) return { success: true, removedCount: 0 };
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return { success: false, removedCount: 0 };
    if (this.countDiamonds(holderId) < count2) {
      return { success: false, removedCount: 0 };
    }
    let remaining = count2;
    for (let i = 0; i < inv.container.size && remaining > 0; i++) {
      const item2 = inv.container.getItem(i);
      if (item2 && this.isOrdinaryDiamond(item2)) {
        if (item2.amount <= remaining) {
          remaining -= item2.amount;
          inv.container.setItem(i, void 0);
        } else {
          item2.amount -= remaining;
          inv.container.setItem(i, item2);
          remaining = 0;
        }
      }
    }
    return { success: remaining === 0, removedCount: count2 - remaining };
  }
  addDiamonds(holderId, count2) {
    if (count2 <= 0) return { success: true, addedCount: 0 };
    if (this.getDiamondCapacity(holderId) < count2) {
      return { success: false, addedCount: 0 };
    }
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return { success: false, addedCount: 0 };
    let remaining = count2;
    while (remaining > 0) {
      const chunk = Math.min(remaining, 64);
      const stack = new ItemStack("minecraft:diamond", chunk);
      const rem = inv.container.addItem(stack);
      if (rem && rem.amount > 0) {
        remaining -= chunk - rem.amount;
        break;
      }
      remaining -= chunk;
    }
    return { success: remaining === 0, addedCount: count2 - remaining };
  }
  hasItem(holderId, itemMatcher, count2) {
    if (count2 <= 0) return true;
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return false;
    const bindings = this.activeBindings.get(holderId) ?? [];
    for (const binding of bindings) if (binding.tick === system.currentTick && itemMatcher(binding.handle)) {
      if (binding.group) {
        try {
          this.verifyStockGroup(holderId, binding);
          return binding.group.reduce((sum, entry) => sum + entry.expected.amount, 0) >= count2;
        } catch {
          return false;
        }
      }
      const actual = inv.container.getItem(binding.slot);
      if (actual && displaySampleIdentity(actual) === displaySampleIdentity(binding.handle) && actual.amount >= count2) return true;
    }
    let total2 = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item2 = inv.container.getItem(i);
      if (item2 && itemMatcher(item2)) {
        total2 += item2.amount;
        if (total2 >= count2) return true;
      }
    }
    return false;
  }
  removeItem(holderId, matcherOrSlot, count2) {
    if (count2 <= 0) {
      return { success: false, errorReason: "INVALID_COUNT" };
    }
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) {
      return { success: false, errorReason: "INVENTORY_UNAVAILABLE" };
    }
    let targetSlot = -1;
    let expectedHandle;
    if (typeof matcherOrSlot === "number") {
      targetSlot = matcherOrSlot;
    } else {
      const bindings = this.activeBindings.get(holderId);
      if (!bindings?.length) return { success: false, errorReason: "NO_ACTIVE_BINDING" };
      if (bindings.some((binding2) => binding2.tick !== system.currentTick)) {
        this.activeBindings.delete(holderId);
        return { success: false, errorReason: "SELECTION_EXPIRED" };
      }
      const matches2 = bindings.filter((binding2) => matcherOrSlot(binding2.handle));
      if (matches2.length !== 1) return { success: false, errorReason: matches2.length ? "MATCHER_AMBIGUOUS" : "MATCHER_MISMATCH" };
      const binding = matches2[0];
      if (binding.group) return this.removeStockGroup(holderId, binding, count2);
      targetSlot = binding.slot;
      expectedHandle = binding.handle;
      const rest = bindings.filter((b) => b !== binding);
      if (rest.length) this.activeBindings.set(holderId, rest);
      else this.activeBindings.delete(holderId);
    }
    if (typeof matcherOrSlot === "number") this.activeBindings.delete(holderId);
    if (targetSlot < 0 || targetSlot >= inv.container.size) {
      return { success: false, errorReason: "ITEM_NOT_FOUND" };
    }
    const currentStack = inv.container.getItem(targetSlot);
    if (!currentStack) {
      return { success: false, errorReason: "SLOT_EMPTY" };
    }
    if (expectedHandle) {
      if (displaySampleIdentity(currentStack) !== displaySampleIdentity(expectedHandle)) {
        return { success: false, errorReason: "SLOT_MUTATED" };
      }
    }
    if (currentStack.amount < count2) {
      return { success: false, errorReason: "INSUFFICIENT_ITEMS" };
    }
    const removedPayload = currentStack.clone();
    removedPayload.amount = count2;
    if (currentStack.amount === count2) {
      inv.container.setItem(targetSlot, void 0);
    } else {
      currentStack.amount -= count2;
      inv.container.setItem(targetSlot, currentStack);
    }
    return { success: true, item: removedPayload };
  }
  addItem(holderId, item2) {
    if (!item2 || item2.amount <= 0) {
      return { success: true, overflowCount: 0, deliveredCount: 0, remainderCount: 0, ambiguous: false };
    }
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) {
      return {
        success: false,
        overflowCount: item2.amount,
        deliveredCount: 0,
        remainderCount: item2.amount,
        remainderItem: item2.clone(),
        ambiguous: false
      };
    }
    const original = item2.amount;
    const capacity = this.getAvailableCapacity(holderId, item2, original);
    if (capacity === 0) {
      return {
        success: false,
        overflowCount: original,
        deliveredCount: 0,
        remainderCount: original,
        remainderItem: item2.clone(),
        ambiguous: false
      };
    }
    try {
      const toAdd = item2.clone();
      const remainder = inv.container.addItem(toAdd);
      if (!remainder || remainder.amount === 0) {
        return {
          success: true,
          overflowCount: 0,
          deliveredCount: original,
          remainderCount: 0,
          ambiguous: false
        };
      }
      const remCount = remainder.amount;
      const delivered = original - remCount;
      return {
        success: false,
        overflowCount: remCount,
        deliveredCount: delivered,
        remainderCount: remCount,
        remainderItem: remainder.clone(),
        ambiguous: false
      };
    } catch (err) {
      return {
        success: false,
        overflowCount: original,
        deliveredCount: 0,
        remainderCount: original,
        remainderItem: item2.clone(),
        errorReason: err instanceof Error ? err.message : String(err),
        ambiguous: true
      };
    }
  }
};

// source/server-addons/economy/src/runtime/listing_guarded_inventory.ts
var ListingGuardedInventory = class extends MinecraftInventory {
  isSupportedItem(item2) {
    const blocked = item2 ? listingBlockReason(item2.typeId) : void 0;
    return blocked ? { supported: false, reason: blocked } : super.isSupportedItem(item2);
  }
};

// source/server-addons/economy/src/runtime/bank_setup_evidence.ts
var BANK_SETUP_NATIVE_PROOF_SHA256 = "485d4416cb53bc863a815c25e52bc9d496ba91f8c18741dbaf2074ab3dfbb66d";

// source/server-addons/economy/src/runtime/auction_qualification.ts
var AUCTION_NATIVE_QUALIFICATION_SHA256 = "659853ab855a8b8292f5492940bc8a64fba8a93f9504d2ae0dc856ec12deac81";
function isNativeAuctionDeliveryQualified(day) {
  return AUCTION_NATIVE_QUALIFICATION_SHA256.length === 64 && Number.isSafeInteger(day) && day >= 1 && day <= 24;
}

// source/server-addons/economy/src/runtime/listing_shelves.ts
var ListingShelves = class {
  constructor(store, engine2, native, escrow, qualified) {
    this.store = store;
    this.engine = engine2;
    this.native = native;
    this.escrow = escrow;
    this.qualified = qualified;
  }
  busy = /* @__PURE__ */ new Set();
  mutating = /* @__PURE__ */ new Set();
  refreshFinished = /* @__PURE__ */ new Map();
  waitingForRefresh = /* @__PURE__ */ new Set();
  // Every stall shares the bank's physical transfer blocks. Serialize only
  // calls that actually move originals through those blocks.
  workspaceTail = Promise.resolve();
  async transfer(operation) {
    const previous = this.workspaceTail;
    let release;
    this.workspaceTail = new Promise((resolve) => {
      release = resolve;
    });
    try {
      await previous;
      await operation();
    } finally {
      release();
    }
  }
  key(stall) {
    return `listing_shelf_v1_${stall}`;
  }
  state(stall) {
    const shop = this.engine.getLedger().stalls.get(stall);
    if (!shop) throw Error("Shop is unavailable");
    const raw = this.store.loadShard(this.key(stall));
    if (raw === null) return { version: 1, owner: shop.ownerAccountId, choices: [], cursor: 0, nextRotationAt: 0 };
    const value = JSON.parse(raw);
    if (value.version !== 1 || typeof value.owner !== "string" || !Array.isArray(value.choices) || value.choices.length > 9 || new Set(value.choices.map((row) => `${row.lotId}:${row.component}`)).size !== value.choices.length || value.choices.some((row) => typeof row.lotId !== "string" || !row.lotId || !Number.isSafeInteger(row.component) || row.component < 0 || row.component > 5) || !Number.isSafeInteger(value.cursor) || value.cursor < 0 || !Number.isSafeInteger(value.nextRotationAt) || value.nextRotationAt < 0) throw Error("Listing shelf selection is invalid");
    if (value.owner !== shop.ownerAccountId) {
      if (!this.native.canRelink(stall)) throw Error("Old shelf custody still belongs to its original owner");
      return { version: 1, owner: shop.ownerAccountId, choices: [], cursor: 0, nextRotationAt: 0 };
    }
    return value;
  }
  save(stall, value) {
    const raw = JSON.stringify(value);
    this.store.saveShard(this.key(stall), raw);
    if (this.store.loadShard(this.key(stall)) !== raw) throw Error("Shelf selection save unverified");
  }
  choices(stall) {
    const shop = this.engine.getLedger().stalls.get(stall);
    if (!shop || shop.status !== "ACTIVE") return [];
    return shop.lotIds.flatMap((id2) => {
      const lot = this.engine.getLedger().lots.get(id2);
      if (!lot || lot.status !== "ACTIVE" || lot.sellerAccountId !== shop.ownerAccountId || lot.catalog && !lot.catalog.stock.length) return [];
      return lot.catalog ? lot.catalog.components.map((component, index3) => ({ lotId: id2, component: index3, label: `${lot.catalog.name}: ${component.preview.nameTag || component.preview.typeId.replace("minecraft:", "").replace(/_/g, " ")}` })) : [{ lotId: id2, component: 0, label: lot.itemPreview.nameTag || lot.itemPreview.typeId.replace("minecraft:", "").replace(/_/g, " ") }];
    });
  }
  ready(stall) {
    try {
      if (this.native.isMoving(stall) || this.busy.has(stall) && !this.mutating.has(stall)) return false;
      const record = this.native.snapshot(stall);
      return record.status === "READY" && !record.pending && this.escrow.stockReady(stall) && !record.samples.some((sample) => sample.sourceKey);
    } catch {
      return false;
    }
  }
  async recall(stall) {
    const record = this.native.snapshot(stall);
    if (record.samples.some((sample) => !sample.sourceKey)) {
      if (record.status !== "READY") throw Error("Legacy sample return needs owner recovery");
      return;
    }
    if (record.samples.length || record.pending || this.escrow.stockLoans(stall).length) await this.transfer(() => this.native.recallListingStock(stall));
  }
  async draw(stall, rotate = false) {
    if (!this.qualified()) return;
    const shop = this.engine.getLedger().stalls.get(stall);
    if (!shop || shop.status !== "ACTIVE") return;
    const record = this.native.snapshot(stall);
    if (record.samples.some((sample) => !sample.sourceKey)) return;
    if (record.samples.length || record.pending) throw Error("Recall shelf stock before redrawing");
    const state2 = this.state(stall), available = this.choices(stall), limit = (shop.tier ?? 5) >= 10 ? 9 : 3;
    let pool = state2.choices.length ? state2.choices.map((row) => available.find((choice) => choice.lotId === row.lotId && choice.component === row.component)).filter((row) => !!row) : available.slice(0, limit);
    if (!pool.length) pool = available.slice(0, limit);
    if (rotate && pool.length > 3) state2.cursor = (state2.cursor + 3) % pool.length;
    const selected = Array.from({ length: Math.min(3, pool.length) }, (_, index3) => pool[(state2.cursor + index3) % pool.length]);
    const keys = selected.map((choice) => {
      const lot = this.engine.getLedger().lots.get(choice.lotId);
      return lot.catalog ? lot.catalog.stock[0].escrowSlotKeys[choice.component] : lot.escrowSlotKey;
    });
    state2.nextRotationAt = Date.now() + 6e4;
    this.save(stall, state2);
    if (keys.length) await this.transfer(() => this.native.showListingStock(stall, keys));
  }
  async withStockReady(stall, guard, action) {
    const refresh = this.refreshFinished.get(stall);
    if (refresh && !this.waitingForRefresh.has(stall)) {
      this.waitingForRefresh.add(stall);
      try {
        await refresh;
      } finally {
        this.waitingForRefresh.delete(stall);
      }
    }
    if (this.native.isMoving(stall) || this.busy.has(stall) || this.waitingForRefresh.has(stall)) throw Error("Another shelf transaction is finishing; reopen to check the saved result");
    this.busy.add(stall);
    try {
      guard();
      await this.recall(stall);
      guard();
      this.mutating.add(stall);
      if (!this.ready(stall)) throw Error("Shelf originals remain held; inspect their native custody");
      let result;
      try {
        result = action();
      } finally {
        this.mutating.delete(stall);
      }
      try {
        await this.draw(stall);
      } catch (error) {
        console.warn(`[LISTING_SHELF_DRAW] Saved transaction result retained; display requires recovery: ${String(error)}`);
      }
      return result;
    } finally {
      this.mutating.delete(stall);
      this.busy.delete(stall);
    }
  }
  async select(stall, choices, guard) {
    if (this.busy.has(stall) || this.waitingForRefresh.has(stall)) throw Error("Another shelf transaction is finishing");
    this.busy.add(stall);
    try {
      guard();
      const shop = this.engine.getLedger().stalls.get(stall), available = this.choices(stall), limit = (shop?.tier ?? 5) >= 10 ? 9 : 3;
      if (!shop || choices.length > limit || new Set(choices.map((row) => `${row.lotId}:${row.component}`)).size !== choices.length || choices.some((row) => !available.some((option) => option.lotId === row.lotId && option.component === row.component))) throw Error(`Choose up to ${limit} distinct available listing components`);
      await this.recall(stall);
      guard();
      const state2 = this.state(stall);
      state2.choices = choices.map((row) => ({ ...row }));
      state2.cursor = 0;
      state2.nextRotationAt = 0;
      this.save(stall, state2);
      await this.draw(stall);
    } finally {
      this.busy.delete(stall);
    }
  }
  async migrateLegacy(stall, player, guard) {
    if (this.busy.has(stall) || this.waitingForRefresh.has(stall)) throw Error("Another shelf transaction is finishing");
    this.busy.add(stall);
    try {
      guard();
      const record = this.native.snapshot(stall);
      if (record.samples.some((sample) => !sample.sourceKey)) await this.transfer(() => {
        guard();
        return this.native.returnAll(stall, player);
      });
      else await this.recall(stall);
      guard();
      await this.draw(stall);
    } finally {
      this.busy.delete(stall);
    }
  }
  async refresh(stall) {
    if (this.busy.has(stall) || this.waitingForRefresh.has(stall) || !this.qualified()) return;
    const shop = this.engine.getLedger().stalls.get(stall);
    if (!shop || shop.status !== "ACTIVE") return;
    const state2 = this.state(stall), record = this.native.snapshot(stall);
    if (record.samples.some((sample) => !sample.sourceKey) || record.status !== "READY" || record.pending) return;
    if (record.samples.length && ((shop.tier ?? 5) < 10 || Date.now() < state2.nextRotationAt)) return;
    let release;
    this.refreshFinished.set(stall, new Promise((resolve) => {
      release = resolve;
    }));
    this.busy.add(stall);
    try {
      await this.recall(stall);
      await this.draw(stall, true);
    } finally {
      this.busy.delete(stall);
      this.refreshFinished.delete(stall);
      release();
    }
  }
};

// source/server-addons/economy/src/runtime/shelf_displays.ts
import { world as world2, system as system2, BlockPermutation } from "@minecraft/server";
var wait = () => new Promise((resolve) => system2.runTimeout(resolve, 1));
var entityProperty = "economy:display_transit";
var NativeShelfDisplays = class {
  constructor(store, escrow, context, qualified, account2) {
    this.store = store;
    this.escrow = escrow;
    this.context = context;
    this.qualified = qualified;
    this.account = account2;
  }
  busy = /* @__PURE__ */ new Set();
  failed = /* @__PURE__ */ new Set();
  rotatingLoaded = false;
  key(stall) {
    return `shelf_samples_${stall}`;
  }
  workKey(ctx) {
    return `shelf_workspace_${ctx.bankId}`;
  }
  buffers(stall) {
    return Array.from({ length: 6 }, (_, i) => `display:${stall}:buffer:${i}`);
  }
  ownedBuffers(stall) {
    return this.buffers(stall).filter((key2) => this.escrow.owns(key2, stall));
  }
  load(ctx) {
    const raw = this.store.loadShard(this.key(ctx.stallId));
    if (raw === null) return {
      version: 1,
      bankId: ctx.bankId,
      stallId: ctx.stallId,
      owner: ctx.owner,
      fixtureRevision: ctx.binding.revision,
      fixtureSlot: ctx.binding.slotId,
      revision: 1,
      nextSample: 1,
      status: "READY",
      cursor: 0,
      nextRotationAt: 0,
      samples: []
    };
    if (utf8ByteLength2(raw) > 3e4) throw Error("Display custody evidence exceeds its bound");
    const value = JSON.parse(raw);
    if (value.version !== 1 || value.bankId !== ctx.bankId || value.stallId !== ctx.stallId || value.owner !== ctx.owner && (value.samples?.length || value.pending) || !Number.isSafeInteger(value.revision) || value.revision < 1 || !Number.isSafeInteger(value.nextSample) || value.nextSample < 1 || !Number.isSafeInteger(value.cursor) || value.cursor < 0 || !Number.isSafeInteger(value.nextRotationAt) || value.nextRotationAt < 0 || !["READY", "INTENT", "HELD"].includes(value.status) || !Array.isArray(value.samples) || value.samples.length > 9 || new Set(value.samples.map((s) => s.identity?.sampleId)).size !== value.samples.length || value.samples.some((s) => s.identity?.version !== 1 || typeof s.identity.original !== "string" || !s.identity.original || !Array.isArray(s.identity.originalLore) || s.identity.originalLore.length > 20 || typeof s.identity.marker !== "string" || s.identity.marker !== `\xA70[economy-display:${s.identity.sampleId}]` || s.sourceKey !== void 0 && (!s.sourceKey.startsWith("esc_") || typeof s.sourceOriginal !== "string") || !["SHELF", "BUFFER"].includes(s.place) || s.place === "BUFFER" && !this.buffers(ctx.stallId).includes(s.buffer ?? ""))) throw Error("Display ownership or custody journal is invalid");
    if (value.samples.length || value.pending) {
      if (value.fixtureRevision !== ctx.binding.revision || value.fixtureSlot !== ctx.binding.slotId) throw Error("The display fixture changed while it still owns items");
    }
    if (value.status !== "READY" && !value.pending || value.pending && (!["DEPOSIT", "ROTATE", "RETURN", "BORROW", "RECALL"].includes(value.pending.kind) || typeof value.pending.nonce !== "string" || !value.pending.nonce || typeof value.pending.hopper !== "boolean")) throw Error("Display transfer evidence is missing");
    if (value.pending && value.pending.workspace !== JSON.stringify(ctx.workspace)) throw Error("The saved private workspace changed; inspect existing custody");
    if (value.status === "READY" && (value.pending || value.samples.filter((s) => s.place === "SHELF").length > 3 || value.samples.filter((s) => s.place === "BUFFER").length > 6 || new Set(value.samples.filter((s) => s.place === "BUFFER").map((s) => s.buffer)).size !== value.samples.filter((s) => s.place === "BUFFER").length)) throw Error("Ready display positions are inconsistent");
    if (!value.samples.length && !value.pending) {
      value.owner = ctx.owner;
      value.fixtureRevision = ctx.binding.revision;
      value.fixtureSlot = ctx.binding.slotId;
    }
    return value;
  }
  save(record) {
    if (this.failed.has(record.stallId)) throw Error("Display journal is fenced after a persistence failure");
    try {
      const raw = JSON.stringify(record);
      if (utf8ByteLength2(raw) > 3e4) throw Error("Display custody evidence exceeds its bound");
      this.store.saveShard(this.key(record.stallId), raw);
      if (this.store.loadShard(this.key(record.stallId)) !== raw) throw Error("Display journal readback failed");
    } catch (error) {
      this.failed.add(record.stallId);
      throw error;
    }
  }
  isMoving(stall) {
    return this.busy.has(stall);
  }
  snapshot(stall) {
    return this.load(this.context(stall));
  }
  canRelink(stall) {
    try {
      const record = this.load(this.context(stall));
      return record.status === "READY" && !record.samples.length && !record.pending;
    } catch {
      return false;
    }
  }
  releaseEmptyBuffers(stall) {
    const record = this.load(this.context(stall));
    if (record.status !== "READY" || record.samples.length || record.pending || this.busy.has(stall)) throw Error("Return or resolve all display custody before releasing its addresses");
    for (const key2 of this.buffers(stall)) if (this.escrow.owns(key2, stall)) {
      const evidence = this.escrow.inspectDisplay(key2);
      if (evidence.item || !["RESERVED", "WITHDRAWN"].includes(evidence.phase)) throw Error("Display buffer is not proven empty");
      this.escrow.release(key2);
    }
  }
  guard(ctx, player) {
    if (!this.qualified()) throw Error("Native shelf custody is awaiting qualification");
    const current2 = this.context(ctx.stallId);
    if (![5, 10, 20].includes(ctx.tier)) throw Error("The saved market tier is unavailable");
    if (!ctx.owner) throw Error("This stall does not have an active sample owner");
    if (current2.bankId !== ctx.bankId || current2.owner !== ctx.owner || current2.binding.revision !== ctx.binding.revision || current2.binding.slotId !== ctx.binding.slotId || JSON.stringify(current2.slot) !== JSON.stringify(ctx.slot) || JSON.stringify(current2.workspace) !== JSON.stringify(ctx.workspace)) throw Error("Display ownership, bank or fixture changed");
    if (player && (!player.isValid || !world2.getAllPlayers().some((p) => p === player) || this.account(player) !== ctx.owner || player.dimension.id !== ctx.bank.dimension || Math.hypot(player.location.x - ctx.slot.approach.x, player.location.y - ctx.slot.approach.y, player.location.z - ctx.slot.approach.z) > 8)) throw Error("Return to your own storefront before managing samples");
    const dimension = world2.getDimension(ctx.bank.dimension), counter = dimension.getBlock(ctx.slot.counter), shelf = dimension.getBlock(ctx.slot.shelf);
    if (counter?.typeId !== "economy:market_stall" || shelf?.typeId !== "minecraft:birch_shelf" || shelf.permutation.getState("minecraft:cardinal_direction") !== ctx.slot.facing) throw Error("The linked counter and birch shelf are unavailable");
  }
  inventory(player) {
    const value = player.getComponent("minecraft:inventory")?.container;
    if (!value || value.size !== 36) throw Error("Native player inventory is unavailable");
    return value;
  }
  top(ctx) {
    return world2.getDimension(ctx.bank.dimension).getBlock(ctx.workspace.input);
  }
  work(ctx) {
    return world2.getDimension(ctx.bank.dimension).getBlock(ctx.workspace.shelf);
  }
  acquireWorkspace(ctx, record) {
    const expected = JSON.stringify({ bankId: ctx.bankId, stallId: ctx.stallId, nonce: record.pending.nonce, workspace: ctx.workspace }), key2 = this.workKey(ctx), saved = this.store.loadShard(key2);
    if (saved !== null && saved !== expected) throw Error("Another display owns the private transfer workspace; complete its saved recovery first");
    if (saved === null) {
      this.store.saveShard(key2, expected);
      if (this.store.loadShard(key2) !== expected) throw Error("Private workspace ownership could not be verified");
    }
  }
  prepareWorkShelf(ctx, record) {
    const block = this.work(ctx);
    if (!block) throw Error("The private transfer workspace is unloaded");
    if (!record.pending.workShelf) {
      if (!block.isAir) throw Error("The private workspace is occupied; no block will be replaced");
      record.pending.workShelf = true;
      record.pending.workEmpty = true;
      this.save(record);
    }
    if (block.isAir) {
      if (record.pending.workEmpty === false && !record.pending.cloning) throw Error("The owned private shelf disappeared while it may contain samples");
      record.pending.workEmpty = true;
      this.save(record);
      block.setPermutation(BlockPermutation.resolve("minecraft:birch_shelf", { "minecraft:cardinal_direction": ctx.slot.facing }));
    }
    if (block.typeId !== "minecraft:birch_shelf" || block.permutation.getState("minecraft:cardinal_direction") !== ctx.slot.facing) throw Error("The owned private shelf changed");
  }
  hopper(ctx, record) {
    const block = this.top(ctx);
    if (!block) throw Error("Load the storefront before moving samples");
    this.prepareWorkShelf(ctx, record);
    if (!record.pending.hopper) {
      if (!block.isAir) throw Error("Keep the space above the shelf clear");
      record.pending.hopper = true;
      this.save(record);
    }
    if (block.isAir) block.setPermutation(BlockPermutation.resolve("minecraft:hopper", { facing_direction: 0, toggle_bit: true }));
    if (block.typeId !== "minecraft:hopper") throw Error("Display transit block changed");
    block.setPermutation(BlockPermutation.resolve("minecraft:hopper", { facing_direction: 0, toggle_bit: true }));
    const container2 = block.getComponent("minecraft:inventory")?.container;
    if (!container2 || container2.size !== 5) throw Error("Display transit inventory is unavailable");
    return container2;
  }
  cart(ctx, record, create) {
    const pending = record.pending, dimension = world2.getDimension(ctx.bank.dimension), proof = JSON.stringify([ctx.bankId, ctx.stallId, pending.nonce]);
    let entity = pending.cartId ? world2.getEntity(pending.cartId) : void 0;
    if (!entity) {
      const matches2 = dimension.getEntities({ type: "economy:display_extractor" }).filter((e) => e.getDynamicProperty(entityProperty) === proof);
      if (matches2.length > 1) throw Error("Duplicate display transit identity needs review");
      entity = matches2[0];
    }
    if (entity) {
      if (entity.typeId !== "economy:display_extractor" || entity.dimension.id !== ctx.bank.dimension || entity.getDynamicProperty(entityProperty) !== proof) throw Error("Display extraction identity changed");
      return entity;
    }
    if (pending.cartId) {
      if (!pending.cartEmpty) throw Error("A recorded display extraction entity is missing; never replace its contents");
      delete pending.cartId;
      delete pending.cartEmpty;
      this.save(record);
    }
    if (!create) return;
    if (dimension.getEntities({ location: ctx.slot.counter, maxDistance: 3 }).some((entity2) => ["minecraft:hopper_minecart", "economy:display_extractor"].includes(entity2.typeId))) throw Error("Another extraction cart is near the storefront");
    entity = dimension.spawnEntity("economy:display_extractor", { x: ctx.slot.counter.x + 0.5, y: ctx.slot.counter.y + 0.5, z: ctx.slot.counter.z + 0.5 });
    entity.setDynamicProperty(entityProperty, proof);
    entity.addTag("economy:bank");
    pending.cartId = entity.id;
    this.save(record);
    return entity;
  }
  cartInventory(entity) {
    if (!entity.isValid) throw Error("The owned display extraction entity disappeared; native custody needs review");
    const value = entity.getComponent("minecraft:inventory")?.container;
    if (!value || value.size !== 9) throw Error("Display extraction inventory is unavailable");
    return value;
  }
  sampleFor(record, item2) {
    const matches2 = record.samples.filter((s) => item2.getLore().includes(s.identity.marker));
    if (matches2.length > 1) throw Error("A sample contains conflicting display markers");
    return matches2[0];
  }
  references(ctx, record, player) {
    const refs = [];
    const add = (item2, location) => {
      if (!item2) return;
      let sample = this.sampleFor(record, item2);
      if (sample) {
        restoreDisplaySample(item2, sample.identity);
      } else {
        const pending = record.pending, added = pending.added, restoring = pending.restoring;
        const expected = added && location.buffer === added.buffer ? added.id : restoring && location.buffer && location.buffer === restoring.buffer ? restoring.id : restoring && location.container && location.kind === restoring.kind && location.slot === restoring.cartSlot ? restoring.id : void 0;
        sample = record.samples.find((s) => s.identity.sampleId === expected && s.identity.original === displaySampleIdentity(item2));
      }
      if (!sample) throw Error("Unrecognized native item in display custody; it cannot be assigned or replaced");
      if (refs.some((r) => r.id === sample.identity.sampleId)) throw Error("Duplicate physical sample identity needs review");
      refs.push({ id: sample.identity.sampleId, item: item2, ...location });
    };
    for (const key2 of this.ownedBuffers(ctx.stallId)) {
      const inspected = this.escrow.inspectDisplay(key2);
      add(inspected.item, { buffer: key2 });
    }
    if (record.pending?.hopper) {
      const block = this.top(ctx);
      if (block?.typeId === "minecraft:hopper") {
        const container2 = block.getComponent("minecraft:inventory")?.container;
        if (!container2) throw Error("Display input inventory unavailable");
        for (let slot = 0; slot < container2.size; slot++) add(container2.getItem(slot), { container: container2, slot, kind: "INPUT" });
      } else if (!block?.isAir) throw Error("Display input block is altered");
    }
    const cart = this.cart(ctx, record, false);
    if (cart) {
      const container2 = this.cartInventory(cart);
      for (let slot = 0; slot < container2.size; slot++) add(container2.getItem(slot), { container: container2, slot, kind: "CART" });
    }
    if (player) {
      const owner = this.inventory(player);
      for (const destination of record.pending?.destinations ?? []) {
        const sample2 = record.samples.find((s) => s.identity.sampleId === destination.id), item3 = owner.getItem(destination.slot);
        if (sample2 && item3 && displaySampleIdentity(item3) === sample2.identity.original) {
          if (refs.some((r) => r.id === destination.id)) throw Error("A delivered sample also exists in native custody");
          refs.push({ id: destination.id, item: item3, container: owner, slot: destination.slot, delivered: true });
        }
      }
      const added = record.pending?.added, sample = record.samples.find((s) => s.identity.sampleId === added?.id), item2 = added ? owner.getItem(added.sourceSlot) : void 0;
      if (added && sample && item2 && !refs.some((r) => r.id === added.id) && displaySampleIdentity(item2) === sample.identity.original) refs.push({ id: added.id, item: item2, container: owner, slot: added.sourceSlot, delivered: true });
    }
    return refs;
  }
  async drain(ctx, record, expected, player, site = "SURFACE") {
    if (expected < 0 || expected > 3) throw Error("Native shelf evidence exceeds three physical positions");
    const entity = this.cart(ctx, record, true);
    let container2 = this.cartInventory(entity);
    const before = container2.size - container2.emptySlotsCount;
    if (container2.emptySlotsCount < expected) throw Error("Extraction capacity is unavailable");
    let quiet = 0, previous = before;
    for (let tick = 0; tick < 50; tick++) {
      const point = site === "SURFACE" ? ctx.slot.shelf : ctx.workspace.shelf;
      this.guard(ctx, player);
      entity.teleport({ x: point.x + 0.5, y: point.y - 0.5, z: point.z + 0.5 });
      entity.clearVelocity();
      await wait();
      container2 = this.cartInventory(entity);
      const count2 = container2.size - container2.emptySlotsCount;
      quiet = count2 === previous ? quiet + 1 : 0;
      previous = count2;
      if (count2 - before > expected) throw Error("Unexpected extra shelf contents remain protected for review");
      if (count2 - before === expected && quiet >= 16) break;
    }
    if (container2.size - container2.emptySlotsCount - before !== expected) throw Error("The shelf contents differ from saved custody; native items remain held");
    if (site === "WORKSPACE") record.pending.workEmpty = true;
    else record.pending.surfaceEmpty = true;
    this.save(record);
  }
  cleanup(ctx, record) {
    const entity = this.cart(ctx, record, false);
    if (entity) {
      const contents = this.cartInventory(entity);
      if (contents.emptySlotsCount !== contents.size) throw Error("Cannot remove extraction with items");
      record.pending.cartEmpty = true;
      this.save(record);
      entity.remove();
      delete record.pending.cartId;
      delete record.pending.cartEmpty;
      this.save(record);
    }
    if (record.pending.hopper) {
      const block = this.top(ctx);
      if (block?.typeId === "minecraft:hopper") {
        const contents = block.getComponent("minecraft:inventory")?.container;
        if (!contents || contents.emptySlotsCount !== contents.size) throw Error("Cannot remove transit with items");
        block.setType("minecraft:air");
      } else if (!block?.isAir) throw Error("Transit block changed");
      record.pending.hopper = false;
      this.save(record);
    }
    if (record.pending.workShelf) {
      const block = this.work(ctx);
      if (block?.typeId === "minecraft:birch_shelf") {
        if (!record.pending.workEmpty) throw Error("Private shelf contents are not proven empty");
        block.setType("minecraft:air");
      } else if (!block?.isAir) throw Error("The private shelf changed");
      record.pending.workShelf = false;
      this.save(record);
    }
    const key2 = this.workKey(ctx), lease = this.store.loadShard(key2), expected = JSON.stringify({ bankId: ctx.bankId, stallId: ctx.stallId, nonce: record.pending.nonce, workspace: ctx.workspace });
    if (lease !== null && lease !== expected) throw Error("Private workspace ownership changed");
    if (lease !== null) {
      this.store.deleteShard(key2);
      if (this.store.loadShard(key2) !== null) throw Error("Private workspace release could not be verified");
    }
  }
  async push(ctx, record, player) {
    const input = this.hopper(ctx, record), block = this.top(ctx);
    record.pending.workEmpty = false;
    this.save(record);
    block.setPermutation(BlockPermutation.resolve("minecraft:hopper", { facing_direction: 0, toggle_bit: false }));
    for (let tick = 0; tick < 40 && input.emptySlotsCount !== input.size; tick++) {
      this.guard(ctx, player);
      await wait();
    }
    block.setPermutation(BlockPermutation.resolve("minecraft:hopper", { facing_direction: 0, toggle_bit: true }));
    if (input.emptySlotsCount !== input.size) throw Error("Display insertion did not finish; samples remain protected");
  }
  begin(ctx, record, kind) {
    if (record.status !== "READY" || record.pending) throw Error("Resolve the saved display transfer before another action");
    if (this.store.loadShard(this.workKey(ctx)) !== null) throw Error("Another display is using the private transfer workspace. Try again after it finishes.");
    const dimension = world2.getDimension(ctx.bank.dimension);
    for (const point of [ctx.workspace.shelf, ctx.workspace.input, { ...ctx.workspace.shelf, y: ctx.workspace.shelf.y - 1 }]) if (!dimension.getBlock(point)?.isAir) throw Error("The private transfer workspace is occupied or unloaded; no existing block will be replaced");
    if (dimension.getEntities({ type: "economy:display_extractor", location: ctx.workspace.shelf, maxDistance: 3 }).length) throw Error("A previous private extraction still needs review");
    record.status = "INTENT";
    record.fixtureRevision = ctx.binding.revision;
    record.fixtureSlot = ctx.binding.slotId;
    record.pending = { kind, nonce: `${ctx.stallId}_${Date.now()}_${record.revision}`, hopper: false, workspace: JSON.stringify(ctx.workspace) };
    this.save(record);
    this.acquireWorkspace(ctx, record);
  }
  async cycle(ctx, record, desired, player) {
    const input = this.hopper(ctx, record);
    let next = 0;
    for (const sample of desired) if (sample.place === "BUFFER") this.escrow.moveDisplayOut(sample.buffer, input, next++);
    await this.drain(ctx, record, record.samples.filter((sample) => sample.place === "SHELF").length, player);
    const entity = this.cart(ctx, record, false), cart = this.cartInventory(entity);
    for (let slot = 0; slot < cart.size; slot++) {
      const item2 = cart.getItem(slot);
      if (!item2) continue;
      const sample = this.sampleFor(record, item2);
      if (!sample) throw Error("Unknown item extracted from shelf");
      if (desired.includes(sample)) cart.moveItem(slot, next++, input);
      else {
        const key2 = this.ownedBuffers(ctx.stallId).find((k) => !this.escrow.inspectDisplay(k).item && ["RESERVED", "WITHDRAWN"].includes(this.escrow.inspectDisplay(k).phase));
        if (!key2) throw Error("No owned hidden display address available");
        this.escrow.moveDisplayIn(key2, cart, slot);
        sample.place = "BUFFER";
        sample.buffer = key2;
      }
    }
    if (cart.emptySlotsCount !== cart.size) throw Error("Shelf extraction is not empty");
    record.pending.cartEmpty = true;
    this.save(record);
    entity.remove();
    delete record.pending.cartId;
    delete record.pending.cartEmpty;
    this.save(record);
    await this.push(ctx, record, player);
    this.guard(ctx, player);
    if (!record.pending.surfaceEmpty || this.work(ctx)?.typeId !== "minecraft:birch_shelf") throw Error("Native shelf move source or emptied surface changed");
    const source = ctx.workspace.shelf, target = ctx.slot.shelf;
    if (![source.x, source.y, source.z, target.x, target.y, target.z].every(Number.isSafeInteger)) throw Error("Native display transfer coordinates are invalid");
    record.pending.cloning = true;
    this.save(record);
    const moved = world2.getDimension(ctx.bank.dimension).runCommand(`clone ${source.x} ${source.y} ${source.z} ${source.x} ${source.y} ${source.z} ${target.x} ${target.y} ${target.z} replace move`);
    if (moved.successCount !== 1 || !this.work(ctx)?.isAir || world2.getDimension(ctx.bank.dimension).getBlock(target)?.typeId !== "minecraft:birch_shelf") throw Error("The complete native shelf move could not be verified; do not repeat it");
    record.pending.workEmpty = true;
    record.pending.workShelf = false;
    this.save(record);
    for (const sample of desired) {
      sample.place = "SHELF";
      delete sample.buffer;
    }
    this.finish(ctx, record);
  }
  finish(ctx, record) {
    this.cleanup(ctx, record);
    record.status = "READY";
    delete record.pending;
    delete record.reason;
    record.revision++;
    record.nextRotationAt = Date.now() + 6e4;
    this.save(record);
  }
  async run(stall, action, player) {
    if (this.busy.has(stall)) throw Error("This shelf is already moving samples");
    this.busy.add(stall);
    let record;
    try {
      const ctx = this.context(stall);
      this.guard(ctx, player);
      record = this.load(ctx);
      await action(ctx, record);
    } catch (error) {
      if (record?.pending && !this.failed.has(stall)) {
        record.status = "HELD";
        record.reason = String(error instanceof Error ? error.message : error).slice(0, 400);
        this.save(record);
      }
      throw error;
    } finally {
      this.busy.delete(stall);
    }
  }
  /** Borrowed display originals remain part of the exact listing stock. */
  async showListingStock(stall, keys) {
    await this.run(stall, async (ctx, record) => {
      if (!ctx.active) throw Error("Only active shops can display listing stock");
      if (record.samples.length || record.pending || record.status !== "READY") throw Error("Recall listing originals or return legacy samples before changing the display");
      if (!Array.isArray(keys) || keys.length > 3 || new Set(keys).size !== keys.length) throw Error("Choose up to three distinct listing components");
      if (!keys.length) return;
      this.escrow.reserveDisplayBuffers(stall);
      const selected = keys.map((key2) => {
        if (!key2.startsWith("esc_") || !this.escrow.owns(key2, stall)) throw Error("Choose stock owned by this storefront");
        const item2 = this.escrow.peek(key2);
        if (!item2) throw Error("Selected listing is sold out");
        const unit = item2.clone();
        unit.amount = 1;
        return { key: key2, item: item2, unit };
      });
      this.begin(ctx, record, "BORROW");
      for (const selectedItem of selected) {
        this.guard(ctx);
        const buffer = this.ownedBuffers(stall).find((key2) => !this.escrow.inspectDisplay(key2).item && ["RESERVED", "WITHDRAWN"].includes(this.escrow.inspectDisplay(key2).phase));
        if (!buffer) throw Error("No owned stock-display transit address is free");
        const identity2 = prepareDisplaySampleIdentity(selectedItem.unit, `${stall}_${record.nextSample++}`), sample = { identity: identity2, place: "BUFFER", buffer, sourceKey: selectedItem.key, sourceOriginal: itemFingerprint(selectedItem.item) };
        record.samples.push(sample);
        record.pending.added = { id: identity2.sampleId, sourceSlot: -1, buffer };
        this.save(record);
        this.escrow.borrowStockUnit(selectedItem.key, buffer, identity2.sampleId);
        const actual = this.escrow.inspectDisplay(buffer).item;
        if (!actual || displaySampleIdentity(actual) !== identity2.original) throw Error("Borrowed stock identity differs from the listing");
        this.escrow.replaceOwned(buffer, itemFingerprint(actual), markDisplaySample(actual, identity2));
        delete record.pending.added;
        this.save(record);
      }
      await this.cycle(ctx, record, [...record.samples]);
    });
  }
  /** Recall all displayed sale originals before finance/restock. Legacy inventory
   * samples use their separate original-owner return flow and are never converted. */
  async recallListingStock(stall) {
    await this.run(stall, async (ctx, record) => {
      if (record.samples.some((sample) => !sample.sourceKey)) throw Error("Legacy display samples must return to their original owner first");
      if (record.status === "READY") {
        if (!record.samples.length) return;
        this.begin(ctx, record, "RECALL");
      } else if (!record.pending) throw Error("Saved stock recall evidence is missing");
      this.acquireWorkspace(ctx, record);
      for (const sample of [...record.samples]) {
        const loan = this.escrow.stockLoans(stall).find((row) => row.key === sample.sourceKey && row.loan.id === sample.identity.sampleId);
        if (loan?.loan.phase === "BORROWING") {
          const result = this.escrow.reconcileStockBorrow(sample.sourceKey, sample.identity.sampleId);
          if (result === "NO_EFFECT") {
            record.samples = record.samples.filter((row) => row !== sample);
            this.save(record);
          }
        } else if (loan?.loan.phase === "RETURNING") {
          this.escrow.reconcileStockReturn(sample.sourceKey, sample.identity.sampleId);
          record.samples = record.samples.filter((row) => row !== sample);
          this.save(record);
        } else if (!loan) {
          const original = this.escrow.peek(sample.sourceKey);
          if (!original || itemFingerprint(original) !== sample.sourceOriginal || record.pending.restoring?.id !== sample.identity.sampleId && !(record.pending.added?.id === sample.identity.sampleId && !this.escrow.inspectDisplay(record.pending.added.buffer).item)) throw Error("Missing stock loan cannot be inferred or recreated");
          record.samples = record.samples.filter((row) => row !== sample);
          this.save(record);
        }
      }
      const fromWork = record.pending.surfaceEmpty === true && record.pending.workEmpty !== true && this.work(ctx)?.typeId === "minecraft:birch_shelf";
      const input = this.hopper(ctx, record);
      let refs = this.references(ctx, record), missing = record.samples.length - refs.length;
      if (missing > 0) {
        await this.drain(ctx, record, missing, void 0, fromWork ? "WORKSPACE" : "SURFACE");
        refs = this.references(ctx, record);
      }
      if (fromWork) await this.drain(ctx, record, 0, void 0, "SURFACE");
      else if (record.pending.workEmpty === false) await this.drain(ctx, record, 0, void 0, "WORKSPACE");
      if (refs.length !== record.samples.length) throw Error("Some original listing display units are missing; retain custody for review");
      for (const ref of refs) {
        const sample = record.samples.find((row) => row.identity.sampleId === ref.id);
        const loan = this.escrow.stockLoans(stall).find((row) => row.key === sample.sourceKey && row.loan.id === ref.id);
        if (!loan) throw Error("Original listing loan identity changed");
        const buffer = loan.loan.bufferKey;
        const evidence = this.escrow.inspectDisplay(buffer);
        if (["WRITE_INTENT", "TAKE_INTENT"].includes(evidence.phase)) {
          if (ref.container && ref.slot !== void 0) this.escrow.reconcileDisplayMove(buffer, ref.container, ref.slot, evidence.fingerprint);
          else if (evidence.item) {
            const empty = Array.from({ length: input.size }, (_, slot) => slot).find((slot) => !input.getItem(slot));
            if (empty === void 0) throw Error("No recall reconciliation position is free");
            this.escrow.reconcileDisplayMove(buffer, input, empty, evidence.fingerprint);
          } else throw Error("Uncertain listing-display transit needs review");
        }
        record.pending.restoring = { id: ref.id, buffer, ...ref.container ? { cartSlot: ref.slot, kind: ref.kind } : {} };
        this.save(record);
        const restored = ref.item.getLore().includes(sample.identity.marker) ? restoreDisplaySample(ref.item, sample.identity) : ref.item;
        if (displaySampleIdentity(restored) !== sample.identity.original) throw Error("Exact original listing unit changed");
        if (ref.buffer) {
          if (ref.buffer !== buffer) throw Error("Recalled stock buffer changed");
          if (itemFingerprint(ref.item) !== itemFingerprint(restored)) this.escrow.replaceOwned(buffer, itemFingerprint(ref.item), restored);
        } else {
          ref.container.setItem(ref.slot, restored);
          if (displaySampleIdentity(ref.container.getItem(ref.slot)) !== sample.identity.original) throw Error("Native unmark readback failed");
          this.escrow.moveDisplayIn(buffer, ref.container, ref.slot);
        }
        this.escrow.returnStockUnit(sample.sourceKey, ref.id);
        record.samples = record.samples.filter((row) => row !== sample);
        this.save(record);
      }
      this.cleanup(ctx, record);
      record.samples = [];
      record.cursor = 0;
      this.finish(ctx, record);
    });
  }
  async deposit(stall, player, slot) {
    await this.run(stall, async (ctx, record) => {
      if (!ctx.active) throw Error("A closed shop can only return its remaining display samples");
      const maximum = ctx.tier >= 10 ? 9 : 3;
      if (record.samples.length >= maximum) throw Error(`This storefront permits ${maximum} samples; nine-sample rotation requires ten listing slots`);
      this.escrow.reserveDisplayBuffers(stall, ctx.tier >= 10 ? 6 : 1);
      let inventory = this.inventory(player);
      const item2 = inventory.getItem(slot);
      if (!item2 || !Number.isSafeInteger(slot) || slot < 0 || slot >= 36 || item2.typeId.includes("shulker_box") || item2.typeId.includes("bundle")) throw Error("Choose one supported actual item in your inventory");
      const key2 = this.ownedBuffers(stall).find((key3) => !this.escrow.inspectDisplay(key3).item && ["RESERVED", "WITHDRAWN"].includes(this.escrow.inspectDisplay(key3).phase));
      if (!key2) throw Error("No hidden display transit address is free");
      const identity2 = prepareDisplaySampleIdentity(item2, `${ctx.stallId}_${record.nextSample++}`), sample = { identity: identity2, place: "BUFFER", buffer: key2 };
      this.begin(ctx, record, "DEPOSIT");
      record.pending.added = { id: identity2.sampleId, sourceSlot: slot, buffer: key2 };
      record.samples.push(sample);
      this.save(record);
      this.guard(ctx, player);
      inventory = this.inventory(player);
      const current2 = inventory.getItem(slot);
      if (!current2 || displaySampleIdentity(current2) !== identity2.original) throw Error("Selected inventory sample changed");
      this.escrow.moveDisplayIn(key2, inventory, slot);
      this.escrow.replaceOwned(key2, itemFingerprint(current2), markDisplaySample(current2, identity2));
      if (record.samples.filter((s) => s.place === "SHELF").length < 3) await this.cycle(ctx, record, [...record.samples.filter((s) => s.place === "SHELF"), sample], player);
      else this.finish(ctx, record);
      if (ctx.tier === 5) for (const key3 of this.ownedBuffers(stall)) {
        const evidence = this.escrow.inspectDisplay(key3);
        if (evidence.item || !["RESERVED", "WITHDRAWN"].includes(evidence.phase)) throw Error("Manual display transport is not empty");
        this.escrow.release(key3);
      }
    }, player);
  }
  async rotate(stall) {
    const snapshot = this.snapshot(stall);
    if (snapshot.samples.some((sample) => sample.sourceKey)) throw Error("Listing stock rotation requires the shared shelf coordinator");
    if (snapshot.status !== "READY" || snapshot.samples.length <= 3 || Date.now() < snapshot.nextRotationAt) return;
    await this.run(stall, async (ctx, record) => {
      if (!ctx.active || ctx.tier < 10 || record.status !== "READY" || record.samples.length <= 3 || Date.now() < record.nextRotationAt) return;
      this.escrow.reserveDisplayBuffers(stall);
      const desired = Array.from({ length: Math.min(3, record.samples.length) }, (_, i) => record.samples[(record.cursor + 3 + i) % record.samples.length]);
      this.begin(ctx, record, "ROTATE");
      record.cursor = (record.cursor + 3) % record.samples.length;
      await this.cycle(ctx, record, desired);
    });
  }
  /** One bounded pass over the registered bank's loaded displays. Do not spend
   * forty seconds polling forty not-yet-due shelves, or overlap native workspace
   * operations when several shelves become due together. rotate() retains each
   * shelf's own60second deadline and all current ownership/custody checks. */
  async rotateLoaded(stalls, isLoaded) {
    if (stalls.length > 40) throw Error("Rotating displays exceed the reviewed forty-stall capacity");
    if (this.rotatingLoaded || !this.qualified()) return;
    this.rotatingLoaded = true;
    try {
      for (const stall of stalls) {
        if (!this.qualified()) return;
        if (!isLoaded(stall)) continue;
        try {
          const ctx = this.context(stall);
          if (this.store.loadShard(this.workKey(ctx)) !== null) return;
          await this.rotate(stall);
        } catch (error) {
          console.warn(`[Display ${stall}] ${String(error)}`);
        }
      }
    } finally {
      this.rotatingLoaded = false;
    }
  }
  async returnAll(stall, player) {
    const before = this.snapshot(stall);
    if (before.samples.some((sample) => sample.sourceKey)) {
      await this.recallListingStock(stall);
      return;
    }
    if (before.status === "READY") {
      const inventory = this.inventory(player);
      if (inventory.emptySlotsCount < before.samples.length) throw Error(`Keep ${before.samples.length} inventory slots empty before returning legacy samples`);
    }
    await this.run(stall, async (ctx, record) => {
      if (record.status === "READY") this.begin(ctx, record, "RETURN");
      else if (!record.pending) throw Error("Display recovery evidence is missing");
      this.acquireWorkspace(ctx, record);
      const fromWork = record.pending.surfaceEmpty === true && record.pending.workEmpty !== true && this.work(ctx)?.typeId === "minecraft:birch_shelf";
      const owner = this.inventory(player), input = this.hopper(ctx, record);
      let refs = this.references(ctx, record, player), missing = record.samples.length - refs.length;
      if (missing > 0) {
        await this.drain(ctx, record, missing, player, fromWork ? "WORKSPACE" : "SURFACE");
        refs = this.references(ctx, record, player);
      }
      if (fromWork) await this.drain(ctx, record, 0, player, "SURFACE");
      else if (record.pending.workEmpty === false) await this.drain(ctx, record, 0, player, "WORKSPACE");
      if (refs.length !== record.samples.length) throw Error("Not every real sample could be located; never replace missing items");
      for (const key2 of this.ownedBuffers(stall)) {
        const evidence = this.escrow.inspectDisplay(key2);
        if (!["WRITE_INTENT", "TAKE_INTENT"].includes(evidence.phase)) continue;
        const matching = refs.find((r) => itemFingerprint(r.item) === evidence.fingerprint && !r.delivered), empty2 = Array.from({ length: input.size }, (_, i) => i).find((slot) => !input.getItem(slot));
        if (evidence.item && empty2 !== void 0) this.escrow.reconcileDisplayMove(key2, input, empty2, evidence.fingerprint);
        else if (matching?.container && matching.slot !== void 0) this.escrow.reconcileDisplayMove(key2, matching.container, matching.slot, evidence.fingerprint);
        else throw Error("An uncertain sample transfer still needs native review");
      }
      const waiting = refs.filter((r) => !r.delivered), empty = Array.from({ length: owner.size }, (_, i) => i).filter((slot) => !owner.getItem(slot));
      if (empty.length < waiting.length) throw Error(`Keep ${waiting.length} inventory slots empty to return every sample`);
      const retained = (record.pending.destinations ?? []).filter((d) => refs.some((r) => r.id === d.id && r.delivered));
      record.pending.destinations = [...retained, ...waiting.map((r, i) => ({ id: r.id, slot: empty[i] }))];
      this.save(record);
      for (const ref of waiting) {
        this.guard(ctx, player);
        const sample = record.samples.find((s) => s.identity.sampleId === ref.id), destination = record.pending.destinations.find((d) => d.id === ref.id).slot;
        if (owner.getItem(destination)) throw Error("Return inventory destination changed");
        record.pending.restoring = { id: ref.id, ...ref.buffer ? { buffer: ref.buffer } : { cartSlot: ref.slot, kind: ref.kind } };
        this.save(record);
        const restored = ref.item.getLore().includes(sample.identity.marker) ? restoreDisplaySample(ref.item, sample.identity) : ref.item;
        if (displaySampleIdentity(restored) !== sample.identity.original) throw Error("Original sample metadata could not be verified");
        if (ref.buffer) {
          this.escrow.replaceOwned(ref.buffer, itemFingerprint(ref.item), restored);
          this.escrow.moveDisplayOut(ref.buffer, owner, destination);
        } else {
          ref.container.setItem(ref.slot, restored);
          if (displaySampleIdentity(ref.container.getItem(ref.slot)) !== sample.identity.original) throw Error("Native restored sample readback failed");
          ref.container.moveItem(ref.slot, destination, owner);
        }
        const actual = owner.getItem(destination);
        if (!actual || displaySampleIdentity(actual) !== sample.identity.original) throw Error("Returned sample could not be verified");
      }
      this.cleanup(ctx, record);
      record.samples = [];
      record.cursor = 0;
      this.finish(ctx, record);
      for (const key2 of this.ownedBuffers(stall)) {
        const evidence = this.escrow.inspectDisplay(key2);
        if (evidence.item || !["RESERVED", "WITHDRAWN"].includes(evidence.phase)) throw Error("Display buffer is not proven empty");
        this.escrow.release(key2);
      }
    }, player);
  }
};

// source/server-addons/economy/src/runtime/storefronts.ts
import { world as world5 } from "@minecraft/server";

// source/server-addons/economy/src/runtime/player_columns.ts
import { world as world4, ItemStack as ItemStack2 } from "@minecraft/server";

// source/server-addons/economy/src/core/player_storage_columns.ts
var TOTAL_COLUMNS = 20;
var MAX_COLUMNS = 40;
var UNITS_PER_COLUMN = 4;
var SLOTS_PER_DOUBLE_CHEST = 54;
var VALID_FACINGS = Object.freeze([2, 3, 4, 5]);
var COLUMN_UNIT_ROLES = Object.freeze([
  "market1",
  "market2",
  "market3",
  "job"
]);
var MARKET_ROLES = Object.freeze([
  "market1",
  "market2",
  "market3"
]);
function columnCapacity(registry) {
  if (registry.capacity !== void 0 && registry.capacity !== 20 && registry.capacity !== 40) throw new ColumnError("INVALID_REGISTRY", "Unsupported storage capacity");
  return registry.capacity ?? TOTAL_COLUMNS;
}
var VALID_BINDING_STATUSES = Object.freeze([
  "RESERVED",
  "ACTIVE",
  "HELD",
  "PENDING"
]);
var ColumnError = class extends Error {
  constructor(code, message, details) {
    super(message);
    this.code = code;
    this.details = details;
    this.name = "ColumnError";
  }
};
function validateColumnId(id2) {
  if (typeof id2 !== "string") {
    throw new ColumnError("INVALID_REGISTRY", "columnId must be a string");
  }
  const trimmed = id2.trim();
  if (trimmed.length === 0 || trimmed.length > 128 || trimmed.includes("\n") || trimmed.includes("\r")) {
    throw new ColumnError("INVALID_REGISTRY", "columnId invalid format or length out of range (1..128)");
  }
  return trimmed;
}
function validateStallId(id2) {
  if (typeof id2 !== "string") {
    throw new ColumnError("INVALID_REGISTRY", "stallId must be a string");
  }
  const trimmed = id2.trim();
  if (trimmed.length === 0 || trimmed.length > 128 || trimmed.includes("\n") || trimmed.includes("\r")) {
    throw new ColumnError("INVALID_REGISTRY", "stallId invalid format or length out of range (1..128)");
  }
  return trimmed;
}
function validateUnitId(id2) {
  if (typeof id2 !== "string") {
    throw new ColumnError("INVALID_REGISTRY", "unitId must be a string");
  }
  const trimmed = id2.trim();
  if (trimmed.length === 0 || trimmed.length > 128 || trimmed.includes("\n") || trimmed.includes("\r")) {
    throw new ColumnError("INVALID_REGISTRY", "unitId invalid format or length out of range (1..128)");
  }
  return trimmed;
}
function coordKey(p) {
  return `${p.x},${p.y},${p.z}`;
}
function isValidIntegerCoord(p) {
  if (!p || typeof p !== "object") return false;
  const c = p;
  return typeof c.x === "number" && Number.isSafeInteger(c.x) && typeof c.y === "number" && Number.isSafeInteger(c.y) && typeof c.z === "number" && Number.isSafeInteger(c.z);
}
function validateChestPairing(a, b, facing) {
  if (!isValidIntegerCoord(a) || !isValidIntegerCoord(b)) {
    throw new ColumnError("INVALID_CHEST_PAIR", "Chest coordinates must be safe integers", { a, b });
  }
  if (!VALID_FACINGS.includes(facing)) {
    throw new ColumnError("INVALID_CHEST_PAIR", `Invalid chest facing ${facing}; must be 2, 3, 4, or 5`, { facing });
  }
  if (a.y !== b.y) {
    throw new ColumnError("INVALID_CHEST_PAIR", "Chest halves must reside on the same Y elevation", { aY: a.y, bY: b.y });
  }
  const dx = Math.abs(a.x - b.x);
  const dz = Math.abs(a.z - b.z);
  if (dx + dz !== 1) {
    throw new ColumnError("INVALID_CHEST_PAIR", "Chest halves must be directly adjacent (Manhattan distance exactly 1)", { dx, dz });
  }
  if (facing === 2 || facing === 3) {
    if (a.z !== b.z || dx !== 1) {
      throw new ColumnError("INVALID_CHEST_PAIR", `Chest facing ${facing} (North/South) requires halves side-by-side along X axis`, { a, b, facing });
    }
  } else {
    if (a.x !== b.x || dz !== 1) {
      throw new ColumnError("INVALID_CHEST_PAIR", `Chest facing ${facing} (West/East) requires halves side-by-side along Z axis`, { a, b, facing });
    }
  }
}
function validateColumnRegistry(registry) {
  if (!registry || typeof registry !== "object") {
    throw new ColumnError("INVALID_REGISTRY", "Registry must be an object");
  }
  if (registry.version !== 1) {
    throw new ColumnError("INVALID_REGISTRY", `Unsupported registry version ${registry.version}`);
  }
  if (typeof registry.bankId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(registry.bankId)) {
    throw new ColumnError("INVALID_REGISTRY", "Invalid bankId format");
  }
  if (typeof registry.dimension !== "string" || registry.dimension.trim().length === 0) {
    throw new ColumnError("INVALID_REGISTRY", "Invalid dimension string");
  }
  if (!Number.isSafeInteger(registry.revision) || registry.revision < 0) {
    throw new ColumnError("INVALID_REGISTRY", "Invalid revision; must be non-negative integer");
  }
  if (registry.phase !== "BUILDING" && registry.phase !== "READY") {
    throw new ColumnError("INVALID_REGISTRY", `Unknown registry phase: ${registry.phase}`);
  }
  if (!Array.isArray(registry.columns)) {
    throw new ColumnError("INVALID_REGISTRY", "Columns must be an array");
  }
  const capacity = columnCapacity(registry);
  if (registry.phase === "BUILDING") {
    if (registry.columns.length > capacity) {
      throw new ColumnError("INVALID_REGISTRY", `Registry exceeds maximum ${capacity} columns in BUILDING phase`, {
        count: registry.columns.length
      });
    }
  } else {
    if (registry.columns.length !== capacity) {
      throw new ColumnError("REGISTRY_NOT_READY", `READY phase requires exactly ${capacity} complete columns (found ${registry.columns.length})`, {
        count: registry.columns.length,
        required: capacity
      });
    }
  }
  const seenColumnIds = /* @__PURE__ */ new Set();
  const seenStallIds = /* @__PURE__ */ new Set();
  const seenUnitIds = /* @__PURE__ */ new Set();
  const seenCoords = /* @__PURE__ */ new Set();
  for (const col of registry.columns) {
    if (!col || typeof col !== "object") {
      throw new ColumnError("INVALID_REGISTRY", "Column specification must be an object");
    }
    const colId = validateColumnId(col.columnId);
    if (seenColumnIds.has(colId)) {
      throw new ColumnError("INVALID_REGISTRY", `Duplicate columnId: ${colId}`);
    }
    seenColumnIds.add(colId);
    const stallId = validateStallId(col.stallId);
    if (seenStallIds.has(stallId)) {
      throw new ColumnError("INVALID_REGISTRY", `Duplicate stallId: ${stallId}`);
    }
    seenStallIds.add(stallId);
    if (!Array.isArray(col.units) || col.units.length !== UNITS_PER_COLUMN) {
      throw new ColumnError("ROLE_COLLISION", `Column ${colId} must contain exactly ${UNITS_PER_COLUMN} units (3 market + 1 job)`, {
        columnId: colId,
        unitCount: Array.isArray(col.units) ? col.units.length : 0
      });
    }
    const columnRoles = /* @__PURE__ */ new Set();
    for (const unit of col.units) {
      if (!unit || typeof unit !== "object") {
        throw new ColumnError("INVALID_REGISTRY", `Invalid unit in column ${colId}`);
      }
      const unitId = validateUnitId(unit.unitId);
      if (seenUnitIds.has(unitId)) {
        throw new ColumnError("INVALID_REGISTRY", `Globally duplicate unitId: ${unitId}`);
      }
      seenUnitIds.add(unitId);
      if (!COLUMN_UNIT_ROLES.includes(unit.role)) {
        throw new ColumnError("ROLE_COLLISION", `Invalid unit role ${unit.role} in column ${colId}`, { role: unit.role });
      }
      if (columnRoles.has(unit.role)) {
        throw new ColumnError("ROLE_COLLISION", `Duplicate role ${unit.role} within column ${colId}`, { role: unit.role });
      }
      columnRoles.add(unit.role);
      validateChestPairing(unit.a, unit.b, unit.facing);
      for (const p of [unit.a, unit.b]) {
        const key2 = coordKey(p);
        if (seenCoords.has(key2)) {
          throw new ColumnError("COORDINATE_COLLISION", `Coordinate ${key2} overlaps another registered storage chest`, {
            coord: key2,
            unitId,
            columnId: colId
          });
        }
        seenCoords.add(key2);
      }
    }
    for (const requiredRole of COLUMN_UNIT_ROLES) {
      if (!columnRoles.has(requiredRole)) {
        throw new ColumnError("ROLE_COLLISION", `Column ${colId} is missing required role: ${requiredRole}`, {
          columnId: colId,
          missingRole: requiredRole
        });
      }
    }
  }
}
function validateNativeWitness(unit, witness, options) {
  if (!witness || witness.loaded !== true) {
    throw new ColumnError("STORAGE_NATIVE_UNAVAILABLE", `Native chest witness unavailable or unloaded for unit ${unit.unitId}`, {
      unitId: unit.unitId,
      error: witness?.error
    });
  }
  if (witness.size !== SLOTS_PER_DOUBLE_CHEST) {
    throw new ColumnError(
      "INVALID_CHEST_PAIR",
      `Chest unit ${unit.unitId} is not a joined 54-slot pair (found ${witness.size} slots)`,
      { unitId: unit.unitId, size: witness.size, expectedSize: SLOTS_PER_DOUBLE_CHEST }
    );
  }
  if (witness.halvesMatched !== true) {
    throw new ColumnError(
      "INVALID_CHEST_PAIR",
      `Chest unit ${unit.unitId} halves do not resolve to the same native container`,
      { unitId: unit.unitId }
    );
  }
  if (typeof witness.emptySlotsCount !== "number" || !Number.isSafeInteger(witness.emptySlotsCount) || witness.emptySlotsCount < 0 || witness.emptySlotsCount > SLOTS_PER_DOUBLE_CHEST) {
    throw new ColumnError(
      "STORAGE_NATIVE_UNAVAILABLE",
      `Chest unit ${unit.unitId} reports invalid empty slot count: ${witness.emptySlotsCount}`,
      { unitId: unit.unitId, emptySlotsCount: witness.emptySlotsCount }
    );
  }
  if (options?.requireEmpty && witness.emptySlotsCount !== SLOTS_PER_DOUBLE_CHEST) {
    throw new ColumnError(
      "STORAGE_NOT_EMPTY",
      `Unit ${unit.unitId} contains items; new column allocation requires empty containers (${witness.emptySlotsCount}/${SLOTS_PER_DOUBLE_CHEST} free slots)`,
      { unitId: unit.unitId, emptySlotsCount: witness.emptySlotsCount, expected: SLOTS_PER_DOUBLE_CHEST }
    );
  }
}

// source/server-addons/economy/src/runtime/native_registry_store.ts
import { world as world3 } from "@minecraft/server";

// source/server-addons/economy/src/core/column_registry_codec.ts
var MAX_BYTES = 128e3;
var CHARS = 4e3;
function envelope(value) {
  return !!value && typeof value === "object" && "pagedRegistry" in value;
}
function readRegistryRecord(port2, key2) {
  const value = port2.get(key2);
  if (!envelope(value)) return value;
  if (value.pagedRegistry !== 1 || typeof value.id !== "string" || !/^[a-f0-9]{16}_\d+$/.test(value.id) || !Number.isSafeInteger(value.bytes) || value.bytes < 1 || value.bytes > MAX_BYTES || !Array.isArray(value.parts) || value.parts.length < 1 || value.parts.length > 40) throw Error("Invalid paged registry manifest");
  let text = "";
  const seen = /* @__PURE__ */ new Set();
  for (let i = 0; i < value.parts.length; i++) {
    const part = value.parts[i], expected = `${key2}:page:${value.id}:${i}`;
    if (!part || part.key !== expected || seen.has(part.key) || typeof part.checksum !== "string") throw Error("Invalid registry page identity");
    seen.add(part.key);
    const packet = port2.get(part.key);
    if (!packet || packet.id !== value.id || packet.index !== i || typeof packet.text !== "string" || packet.text.length > CHARS || computeChecksum3(JSON.stringify(packet)) !== part.checksum) throw Error("Registry page is missing or changed");
    text += packet.text;
  }
  if (utf8ByteLength2(text) !== value.bytes || value.id !== `${computeChecksum3(text)}_${value.bytes}`) throw Error("Paged registry content checksum changed");
  return JSON.parse(text);
}
function writeRegistryRecord(port2, key2, value) {
  const prior = port2.get(key2);
  if (envelope(prior)) readRegistryRecord(port2, key2);
  const text = JSON.stringify(value);
  if (typeof text !== "string") throw Error("Registry value must be serializable");
  const bytes = utf8ByteLength2(text);
  if (bytes > MAX_BYTES) throw Error("Registry exceeds its bounded capacity");
  const oldParts = envelope(prior) ? prior.parts : [], newKeys = /* @__PURE__ */ new Set();
  let root = value;
  if (bytes > 18e3) {
    const id2 = `${computeChecksum3(text)}_${bytes}`, parts = [];
    for (let start = 0, index3 = 0; start < text.length; start += CHARS, index3++) {
      const packet = { id: id2, index: index3, text: text.slice(start, start + CHARS) }, partKey = `${key2}:page:${id2}:${index3}`, raw = JSON.stringify(packet);
      if (utf8ByteLength2(raw) > 26e3) throw Error("Registry fragment exceeds native property bounds");
      const existing = port2.get(partKey);
      if (existing !== void 0 && JSON.stringify(existing) !== raw) throw Error("Registry fragment identity collision; inspect before replacing");
      if (existing === void 0) port2.set(partKey, packet);
      if (JSON.stringify(port2.get(partKey)) !== raw) throw Error("Registry page write could not be verified");
      parts.push({ key: partKey, checksum: computeChecksum3(raw) });
      newKeys.add(partKey);
    }
    root = { pagedRegistry: 1, id: id2, bytes, parts };
  }
  const encoded = JSON.stringify(root);
  if (utf8ByteLength2(encoded) > 26e3) throw Error("Registry manifest exceeds native bounds");
  port2.set(key2, root);
  if (JSON.stringify(port2.get(key2)) !== encoded) throw Error("Registry manifest write could not be verified");
  for (const part of oldParts) if (!newKeys.has(part.key)) {
    port2.remove(part.key);
    if (port2.get(part.key) !== void 0) throw Error("Obsolete registry page could not be retired");
  }
}

// source/server-addons/economy/src/runtime/native_registry_store.ts
var port = {
  get: (key2) => {
    const raw = world3.getDynamicProperty(key2);
    if (raw === void 0) return;
    if (typeof raw !== "string") throw Error("Invalid native registry property");
    return JSON.parse(raw);
  },
  set: (key2, value) => {
    const raw = JSON.stringify(value);
    if (utf8ByteLength2(raw) > 3e4) throw Error("Native registry property exceeds byte limit");
    world3.setDynamicProperty(key2, raw);
    if (world3.getDynamicProperty(key2) !== raw) throw Error("Native registry write could not be verified");
  },
  remove: (key2) => world3.setDynamicProperty(key2, void 0)
};
var verified = /* @__PURE__ */ new Map();
function readNativeRegistry(key2, validate4) {
  let cached = verified.get(key2);
  if (cached && ![...cached.reads].every(([property, raw]) => world3.getDynamicProperty(property) === raw)) {
    verified.delete(key2);
    cached = void 0;
  }
  if (!cached) {
    const reads = /* @__PURE__ */ new Map(), value2 = readRegistryRecord({ ...port, get: (property) => {
      const raw = world3.getDynamicProperty(property);
      reads.set(property, raw);
      if (raw === void 0) return;
      if (typeof raw !== "string") throw Error("Invalid native registry property");
      return JSON.parse(raw);
    } }, key2);
    cached = { reads, json: JSON.stringify(value2), validators: /* @__PURE__ */ new Set() };
    if (verified.size >= 32) verified.delete(verified.keys().next().value);
    verified.set(key2, cached);
  }
  const value = cached.json === void 0 ? void 0 : JSON.parse(cached.json);
  if (value !== void 0 && validate4 && !cached.validators.has(validate4)) {
    validate4(value);
    cached.validators.add(validate4);
  }
  return value;
}

// source/server-addons/economy/src/runtime/player_columns.ts
var DRAFT_KEY = "economy:column_setup";
var pointKey = (p) => `${p.x},${p.y},${p.z}`;
var signature = (dimension, unit) => JSON.stringify({ dimension, ...unit });
var proofKey = (unit) => `economy:column_pair:${unit.unitId}`;
function container(dimension, p) {
  const block = world4.getDimension(dimension).getBlock(p);
  if (block?.typeId !== "minecraft:chest") throw Error(`Place a normal double chest at ${pointKey(p)}`);
  const c = block.getComponent("minecraft:inventory")?.container;
  if (!c || c.size !== 54) throw Error(`The chest at ${pointKey(p)} must be a loaded 54-slot double chest`);
  return c;
}
function inspectPair(dimension, unit) {
  const dimensionRef = world4.getDimension(dimension);
  for (const p of [unit.a, unit.b]) {
    const block = dimensionRef.getBlock(p);
    if (block?.permutation.getState("facing_direction") !== unit.facing) throw Error("Chest facing changed");
    const lid = dimensionRef.getBlock({ ...p, y: p.y + 1 });
    if (!lid?.isAir && lid?.typeId !== "minecraft:chest") throw Error("Clear the space above both chest lids; only a normal chest may be stacked above");
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const q = { x: p.x + dx, y: p.y, z: p.z + dz };
      if (pointKey(q) === pointKey(unit.a) || pointKey(q) === pointKey(unit.b)) continue;
      const neighbor = dimensionRef.getBlock(q);
      if (!neighbor) throw Error("Chest neighbors are not loaded");
      if (neighbor.typeId === "minecraft:chest") throw Error("Leave a gap between different double chests");
    }
  }
  return [container(dimension, unit.a), container(dimension, unit.b)];
}
var NativeColumnWitness = class {
  queryUnitWitness(dimension, unit) {
    try {
      const [a, b] = inspectPair(dimension, unit);
      const proof = JSON.stringify({ status: "READY", signature: signature(dimension, unit) });
      return { unitId: unit.unitId, loaded: true, size: a.size, halvesMatched: world4.getDynamicProperty(proofKey(unit)) === proof && a.emptySlotsCount === b.emptySlotsCount, emptySlotsCount: a.emptySlotsCount };
    } catch (error) {
      return { unitId: unit.unitId, loaded: false, size: 0, halvesMatched: false, emptySlotsCount: 0, error: String(error) };
    }
  }
  commission(dimension, unit) {
    const [a, b] = inspectPair(dimension, unit);
    if (a.emptySlotsCount !== 54 || b.emptySlotsCount !== 54) throw Error("Empty both halves before registering storage");
    const key2 = proofKey(unit), sig = signature(dimension, unit), previous = world4.getDynamicProperty(key2);
    if (previous !== void 0) {
      const parsed = JSON.parse(String(previous));
      if (parsed.status === "INTENT") throw Error("An interrupted chest pairing probe needs operator inspection");
      if (parsed.status === "READY" && parsed.signature === sig) return;
      throw Error("This unit was already registered at another location");
    }
    const marker = new ItemStack2("minecraft:wooden_shovel", 1), token = `pair:${unit.unitId}:${Date.now()}`;
    if (marker.maxAmount !== 1) throw Error("Pair-probe marker must be nonstackable");
    marker.setDynamicProperty("economy:pair_probe", token);
    if (marker.getDynamicProperty("economy:pair_probe") !== token) throw Error("Pair-probe item properties unsupported");
    const intent = JSON.stringify({ status: "INTENT", signature: sig });
    world4.setDynamicProperty(key2, intent);
    if (world4.getDynamicProperty(key2) !== intent) throw Error("Pairing intent could not be saved");
    a.setItem(0, marker);
    if (b.getItem(0)?.getDynamicProperty("economy:pair_probe") !== token) throw Error("Chest halves do not expose the same inventory");
    b.setItem(0, void 0);
    if (a.getItem(0) !== void 0 || a.emptySlotsCount !== 54 || b.emptySlotsCount !== 54) throw Error("Pair-probe removal could not be verified");
    const proof = JSON.stringify({ status: "READY", signature: sig });
    world4.setDynamicProperty(key2, proof);
    if (world4.getDynamicProperty(key2) !== proof) throw Error("Pairing receipt could not be verified");
  }
};
function validateSetup(registry) {
  if (registry.phase === "READY") {
    validateColumnRegistry(registry);
    return;
  }
  validateColumnRegistry({ ...registry, columns: registry.columns.filter((c) => c.units.length === 4) });
  const columns = /* @__PURE__ */ new Set(), stalls = /* @__PURE__ */ new Set(), units2 = /* @__PURE__ */ new Set(), coords = /* @__PURE__ */ new Set();
  if (registry.columns.length > columnCapacity(registry)) throw Error("Storage setup exceeds its declared capacity");
  for (const column of registry.columns) {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(column.columnId) || !column.stallId || columns.has(column.columnId) || stalls.has(column.stallId) || !Array.isArray(column.units) || column.units.length > 4) throw Error("Invalid pending storage column");
    columns.add(column.columnId);
    stalls.add(column.stallId);
    const roles = /* @__PURE__ */ new Set();
    for (const unit of column.units) {
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(unit.unitId) || units2.has(unit.unitId) || !COLUMN_UNIT_ROLES.includes(unit.role) || roles.has(unit.role)) throw Error("Duplicate or invalid storage unit");
      units2.add(unit.unitId);
      roles.add(unit.role);
      validateChestPairing(unit.a, unit.b, unit.facing);
      for (const p of [unit.a, unit.b]) {
        const key2 = pointKey(p);
        if (coords.has(key2)) throw Error("Chest already belongs to another storage unit");
        coords.add(key2);
      }
    }
  }
}
function readColumnSetup(state2) {
  const registry = readNativeRegistry(DRAFT_KEY, validateSetup);
  if (registry === void 0) return { version: 1, bankId: `bank_${computeChecksum3(JSON.stringify({ dimension: state2.dimension, origin: state2.origin }))}`, dimension: state2.dimension, revision: 1, phase: "BUILDING", columns: [] };
  const expected = `bank_${computeChecksum3(JSON.stringify({ dimension: state2.dimension, origin: state2.origin }))}`;
  if (registry.bankId !== expected || registry.dimension !== state2.dimension) throw Error("Storage setup belongs to a different bank placement");
  return registry;
}
function registeredColumnContainer(dimension, unit) {
  const witness = new NativeColumnWitness().queryUnitWitness(dimension, unit);
  if (!witness.loaded || !witness.halvesMatched) throw Error("Assigned storage is unloaded, changed, or awaiting pairing verification");
  return container(dimension, unit.a);
}

// source/server-addons/economy/src/runtime/bank_setup_layout.ts
var BANK_SETUP_TEMPLATE_SHA256 = "5485c52236f2f4f0a48471539e24ed97a400f2f7652ef1b739bffcab57eb5f84";
var BANK_SETUP_BAYS = [{ "bayNumber": 1, "stallId": "retail_x3_y1_z15", "units": [{ "a": { "x": 11, "y": 13, "z": 4 }, "b": { "x": 12, "y": 13, "z": 4 }, "facing": 3, "unitId": "s01A", "role": "market1" }, { "a": { "x": 11, "y": 14, "z": 4 }, "b": { "x": 12, "y": 14, "z": 4 }, "facing": 3, "unitId": "s01B", "role": "market2" }, { "a": { "x": 11, "y": 15, "z": 4 }, "b": { "x": 12, "y": 15, "z": 4 }, "facing": 3, "unitId": "s01C", "role": "market3" }, { "a": { "x": 11, "y": 16, "z": 4 }, "b": { "x": 12, "y": 16, "z": 4 }, "facing": 3, "unitId": "s01J", "role": "job" }] }, { "bayNumber": 2, "stallId": "retail_x3_y1_z17", "units": [{ "a": { "x": 14, "y": 13, "z": 5 }, "b": { "x": 15, "y": 13, "z": 5 }, "facing": 3, "unitId": "s02A", "role": "market1" }, { "a": { "x": 14, "y": 14, "z": 5 }, "b": { "x": 15, "y": 14, "z": 5 }, "facing": 3, "unitId": "s02B", "role": "market2" }, { "a": { "x": 14, "y": 15, "z": 5 }, "b": { "x": 15, "y": 15, "z": 5 }, "facing": 3, "unitId": "s02C", "role": "market3" }, { "a": { "x": 14, "y": 16, "z": 5 }, "b": { "x": 15, "y": 16, "z": 5 }, "facing": 3, "unitId": "s02J", "role": "job" }] }, { "bayNumber": 3, "stallId": "retail_x3_y1_z18", "units": [{ "a": { "x": 5, "y": 13, "z": 6 }, "b": { "x": 6, "y": 13, "z": 6 }, "facing": 3, "unitId": "s03A", "role": "market1" }, { "a": { "x": 5, "y": 14, "z": 6 }, "b": { "x": 6, "y": 14, "z": 6 }, "facing": 3, "unitId": "s03B", "role": "market2" }, { "a": { "x": 5, "y": 15, "z": 6 }, "b": { "x": 6, "y": 15, "z": 6 }, "facing": 3, "unitId": "s03C", "role": "market3" }, { "a": { "x": 5, "y": 16, "z": 6 }, "b": { "x": 6, "y": 16, "z": 6 }, "facing": 3, "unitId": "s03J", "role": "job" }] }, { "bayNumber": 4, "stallId": "retail_x3_y1_z20", "units": [{ "a": { "x": 9, "y": 13, "z": 6 }, "b": { "x": 10, "y": 13, "z": 6 }, "facing": 3, "unitId": "s04A", "role": "market1" }, { "a": { "x": 9, "y": 14, "z": 6 }, "b": { "x": 10, "y": 14, "z": 6 }, "facing": 3, "unitId": "s04B", "role": "market2" }, { "a": { "x": 9, "y": 15, "z": 6 }, "b": { "x": 10, "y": 15, "z": 6 }, "facing": 3, "unitId": "s04C", "role": "market3" }, { "a": { "x": 9, "y": 16, "z": 6 }, "b": { "x": 10, "y": 16, "z": 6 }, "facing": 3, "unitId": "s04J", "role": "job" }] }, { "bayNumber": 5, "stallId": "retail_x5_y1_z15", "units": [{ "a": { "x": 12, "y": 13, "z": 6 }, "b": { "x": 13, "y": 13, "z": 6 }, "facing": 3, "unitId": "s05A", "role": "market1" }, { "a": { "x": 12, "y": 14, "z": 6 }, "b": { "x": 13, "y": 14, "z": 6 }, "facing": 3, "unitId": "s05B", "role": "market2" }, { "a": { "x": 12, "y": 15, "z": 6 }, "b": { "x": 13, "y": 15, "z": 6 }, "facing": 3, "unitId": "s05C", "role": "market3" }, { "a": { "x": 12, "y": 16, "z": 6 }, "b": { "x": 13, "y": 16, "z": 6 }, "facing": 3, "unitId": "s05J", "role": "job" }] }, { "bayNumber": 6, "stallId": "retail_x6_y1_z15", "units": [{ "a": { "x": 9, "y": 13, "z": 9 }, "b": { "x": 10, "y": 13, "z": 9 }, "facing": 3, "unitId": "s06A", "role": "market1" }, { "a": { "x": 9, "y": 14, "z": 9 }, "b": { "x": 10, "y": 14, "z": 9 }, "facing": 3, "unitId": "s06B", "role": "market2" }, { "a": { "x": 9, "y": 15, "z": 9 }, "b": { "x": 10, "y": 15, "z": 9 }, "facing": 3, "unitId": "s06C", "role": "market3" }, { "a": { "x": 9, "y": 16, "z": 9 }, "b": { "x": 10, "y": 16, "z": 9 }, "facing": 3, "unitId": "s06J", "role": "job" }] }, { "bayNumber": 7, "stallId": "retail_x8_y1_z15", "units": [{ "a": { "x": 15, "y": 13, "z": 9 }, "b": { "x": 16, "y": 13, "z": 9 }, "facing": 3, "unitId": "s07A", "role": "market1" }, { "a": { "x": 15, "y": 14, "z": 9 }, "b": { "x": 16, "y": 14, "z": 9 }, "facing": 3, "unitId": "s07B", "role": "market2" }, { "a": { "x": 15, "y": 15, "z": 9 }, "b": { "x": 16, "y": 15, "z": 9 }, "facing": 3, "unitId": "s07C", "role": "market3" }, { "a": { "x": 15, "y": 16, "z": 9 }, "b": { "x": 16, "y": 16, "z": 9 }, "facing": 3, "unitId": "s07J", "role": "job" }] }, { "bayNumber": 8, "stallId": "retail_x9_y1_z16", "units": [{ "a": { "x": 4, "y": 13, "z": 10 }, "b": { "x": 5, "y": 13, "z": 10 }, "facing": 3, "unitId": "s08A", "role": "market1" }, { "a": { "x": 4, "y": 14, "z": 10 }, "b": { "x": 5, "y": 14, "z": 10 }, "facing": 3, "unitId": "s08B", "role": "market2" }, { "a": { "x": 4, "y": 15, "z": 10 }, "b": { "x": 5, "y": 15, "z": 10 }, "facing": 3, "unitId": "s08C", "role": "market3" }, { "a": { "x": 4, "y": 16, "z": 10 }, "b": { "x": 5, "y": 16, "z": 10 }, "facing": 3, "unitId": "s08J", "role": "job" }] }, { "bayNumber": 9, "stallId": "retail_x13_y1_z16", "units": [{ "a": { "x": 15, "y": 13, "z": 11 }, "b": { "x": 16, "y": 13, "z": 11 }, "facing": 3, "unitId": "s09A", "role": "market1" }, { "a": { "x": 15, "y": 14, "z": 11 }, "b": { "x": 16, "y": 14, "z": 11 }, "facing": 3, "unitId": "s09B", "role": "market2" }, { "a": { "x": 15, "y": 15, "z": 11 }, "b": { "x": 16, "y": 15, "z": 11 }, "facing": 3, "unitId": "s09C", "role": "market3" }, { "a": { "x": 15, "y": 16, "z": 11 }, "b": { "x": 16, "y": 16, "z": 11 }, "facing": 3, "unitId": "s09J", "role": "job" }] }, { "bayNumber": 10, "stallId": "retail_x17_y1_z26", "units": [{ "a": { "x": 4, "y": 13, "z": 12 }, "b": { "x": 5, "y": 13, "z": 12 }, "facing": 3, "unitId": "s10A", "role": "market1" }, { "a": { "x": 4, "y": 14, "z": 12 }, "b": { "x": 5, "y": 14, "z": 12 }, "facing": 3, "unitId": "s10B", "role": "market2" }, { "a": { "x": 4, "y": 15, "z": 12 }, "b": { "x": 5, "y": 15, "z": 12 }, "facing": 3, "unitId": "s10C", "role": "market3" }, { "a": { "x": 4, "y": 16, "z": 12 }, "b": { "x": 5, "y": 16, "z": 12 }, "facing": 3, "unitId": "s10J", "role": "job" }] }, { "bayNumber": 11, "stallId": "retail_x21_y1_z16", "units": [{ "a": { "x": 15, "y": 13, "z": 13 }, "b": { "x": 16, "y": 13, "z": 13 }, "facing": 3, "unitId": "s11A", "role": "market1" }, { "a": { "x": 15, "y": 14, "z": 13 }, "b": { "x": 16, "y": 14, "z": 13 }, "facing": 3, "unitId": "s11B", "role": "market2" }, { "a": { "x": 15, "y": 15, "z": 13 }, "b": { "x": 16, "y": 15, "z": 13 }, "facing": 3, "unitId": "s11C", "role": "market3" }, { "a": { "x": 15, "y": 16, "z": 13 }, "b": { "x": 16, "y": 16, "z": 13 }, "facing": 3, "unitId": "s11J", "role": "job" }] }, { "bayNumber": 12, "stallId": "retail_x29_y1_z16", "units": [{ "a": { "x": 16, "y": 13, "z": 17 }, "b": { "x": 17, "y": 13, "z": 17 }, "facing": 3, "unitId": "s12A", "role": "market1" }, { "a": { "x": 16, "y": 14, "z": 17 }, "b": { "x": 17, "y": 14, "z": 17 }, "facing": 3, "unitId": "s12B", "role": "market2" }, { "a": { "x": 16, "y": 15, "z": 17 }, "b": { "x": 17, "y": 15, "z": 17 }, "facing": 3, "unitId": "s12C", "role": "market3" }, { "a": { "x": 16, "y": 16, "z": 17 }, "b": { "x": 17, "y": 16, "z": 17 }, "facing": 3, "unitId": "s12J", "role": "job" }] }, { "bayNumber": 13, "stallId": "retail_x31_y1_z16", "units": [{ "a": { "x": 5, "y": 13, "z": 19 }, "b": { "x": 6, "y": 13, "z": 19 }, "facing": 3, "unitId": "s13A", "role": "market1" }, { "a": { "x": 5, "y": 14, "z": 19 }, "b": { "x": 6, "y": 14, "z": 19 }, "facing": 3, "unitId": "s13B", "role": "market2" }, { "a": { "x": 5, "y": 15, "z": 19 }, "b": { "x": 6, "y": 15, "z": 19 }, "facing": 3, "unitId": "s13C", "role": "market3" }, { "a": { "x": 5, "y": 16, "z": 19 }, "b": { "x": 6, "y": 16, "z": 19 }, "facing": 3, "unitId": "s13J", "role": "job" }] }, { "bayNumber": 14, "stallId": "retail_x31_y1_z17", "units": [{ "a": { "x": 8, "y": 13, "z": 19 }, "b": { "x": 9, "y": 13, "z": 19 }, "facing": 3, "unitId": "s14A", "role": "market1" }, { "a": { "x": 8, "y": 14, "z": 19 }, "b": { "x": 9, "y": 14, "z": 19 }, "facing": 3, "unitId": "s14B", "role": "market2" }, { "a": { "x": 8, "y": 15, "z": 19 }, "b": { "x": 9, "y": 15, "z": 19 }, "facing": 3, "unitId": "s14C", "role": "market3" }, { "a": { "x": 8, "y": 16, "z": 19 }, "b": { "x": 9, "y": 16, "z": 19 }, "facing": 3, "unitId": "s14J", "role": "job" }] }, { "bayNumber": 15, "stallId": "retail_x31_y1_z18", "units": [{ "a": { "x": 14, "y": 13, "z": 20 }, "b": { "x": 15, "y": 13, "z": 20 }, "facing": 3, "unitId": "s15A", "role": "market1" }, { "a": { "x": 14, "y": 14, "z": 20 }, "b": { "x": 15, "y": 14, "z": 20 }, "facing": 3, "unitId": "s15B", "role": "market2" }, { "a": { "x": 14, "y": 15, "z": 20 }, "b": { "x": 15, "y": 15, "z": 20 }, "facing": 3, "unitId": "s15C", "role": "market3" }, { "a": { "x": 14, "y": 16, "z": 20 }, "b": { "x": 15, "y": 16, "z": 20 }, "facing": 3, "unitId": "s15J", "role": "job" }] }, { "bayNumber": 16, "stallId": "retail_x31_y1_z20", "units": [{ "a": { "x": 4, "y": 13, "z": 23 }, "b": { "x": 5, "y": 13, "z": 23 }, "facing": 3, "unitId": "s16A", "role": "market1" }, { "a": { "x": 4, "y": 14, "z": 23 }, "b": { "x": 5, "y": 14, "z": 23 }, "facing": 3, "unitId": "s16B", "role": "market2" }, { "a": { "x": 4, "y": 15, "z": 23 }, "b": { "x": 5, "y": 15, "z": 23 }, "facing": 3, "unitId": "s16C", "role": "market3" }, { "a": { "x": 4, "y": 16, "z": 23 }, "b": { "x": 5, "y": 16, "z": 23 }, "facing": 3, "unitId": "s16J", "role": "job" }] }, { "bayNumber": 17, "stallId": "retail_x22_y2_z15", "units": [{ "a": { "x": 7, "y": 13, "z": 23 }, "b": { "x": 8, "y": 13, "z": 23 }, "facing": 3, "unitId": "s17A", "role": "market1" }, { "a": { "x": 7, "y": 14, "z": 23 }, "b": { "x": 8, "y": 14, "z": 23 }, "facing": 3, "unitId": "s17B", "role": "market2" }, { "a": { "x": 7, "y": 15, "z": 23 }, "b": { "x": 8, "y": 15, "z": 23 }, "facing": 3, "unitId": "s17C", "role": "market3" }, { "a": { "x": 7, "y": 16, "z": 23 }, "b": { "x": 8, "y": 16, "z": 23 }, "facing": 3, "unitId": "s17J", "role": "job" }] }, { "bayNumber": 18, "stallId": "retail_x24_y2_z15", "units": [{ "a": { "x": 4, "y": 13, "z": 25 }, "b": { "x": 5, "y": 13, "z": 25 }, "facing": 3, "unitId": "s18A", "role": "market1" }, { "a": { "x": 4, "y": 14, "z": 25 }, "b": { "x": 5, "y": 14, "z": 25 }, "facing": 3, "unitId": "s18B", "role": "market2" }, { "a": { "x": 4, "y": 15, "z": 25 }, "b": { "x": 5, "y": 15, "z": 25 }, "facing": 3, "unitId": "s18C", "role": "market3" }, { "a": { "x": 4, "y": 16, "z": 25 }, "b": { "x": 5, "y": 16, "z": 25 }, "facing": 3, "unitId": "s18J", "role": "job" }] }, { "bayNumber": 19, "stallId": "retail_x3_y1_z21", "units": [{ "a": { "x": 7, "y": 13, "z": 25 }, "b": { "x": 8, "y": 13, "z": 25 }, "facing": 3, "unitId": "s19A", "role": "market1" }, { "a": { "x": 7, "y": 14, "z": 25 }, "b": { "x": 8, "y": 14, "z": 25 }, "facing": 3, "unitId": "s19B", "role": "market2" }, { "a": { "x": 7, "y": 15, "z": 25 }, "b": { "x": 8, "y": 15, "z": 25 }, "facing": 3, "unitId": "s19C", "role": "market3" }, { "a": { "x": 7, "y": 16, "z": 25 }, "b": { "x": 8, "y": 16, "z": 25 }, "facing": 3, "unitId": "s19J", "role": "job" }] }, { "bayNumber": 20, "stallId": "retail_x3_y1_z24", "units": [{ "a": { "x": 10, "y": 13, "z": 25 }, "b": { "x": 11, "y": 13, "z": 25 }, "facing": 3, "unitId": "s20A", "role": "market1" }, { "a": { "x": 10, "y": 14, "z": 25 }, "b": { "x": 11, "y": 14, "z": 25 }, "facing": 3, "unitId": "s20B", "role": "market2" }, { "a": { "x": 10, "y": 15, "z": 25 }, "b": { "x": 11, "y": 15, "z": 25 }, "facing": 3, "unitId": "s20C", "role": "market3" }, { "a": { "x": 10, "y": 16, "z": 25 }, "b": { "x": 11, "y": 16, "z": 25 }, "facing": 3, "unitId": "s20J", "role": "job" }] }, { "bayNumber": 21, "stallId": "retail_island_a_west_01", "units": [{ "unitId": "s21A", "role": "market1", "a": { "x": 23, "y": 13, "z": 3 }, "b": { "x": 24, "y": 13, "z": 3 }, "facing": 3 }, { "unitId": "s21B", "role": "market2", "a": { "x": 23, "y": 14, "z": 3 }, "b": { "x": 24, "y": 14, "z": 3 }, "facing": 3 }, { "unitId": "s21C", "role": "market3", "a": { "x": 23, "y": 15, "z": 3 }, "b": { "x": 24, "y": 15, "z": 3 }, "facing": 3 }, { "unitId": "s21J", "role": "job", "a": { "x": 23, "y": 16, "z": 3 }, "b": { "x": 24, "y": 16, "z": 3 }, "facing": 3 }] }, { "bayNumber": 22, "stallId": "retail_island_a_west_02", "units": [{ "unitId": "s22A", "role": "market1", "a": { "x": 26, "y": 13, "z": 3 }, "b": { "x": 26, "y": 13, "z": 4 }, "facing": 4 }, { "unitId": "s22B", "role": "market2", "a": { "x": 26, "y": 14, "z": 3 }, "b": { "x": 26, "y": 14, "z": 4 }, "facing": 4 }, { "unitId": "s22C", "role": "market3", "a": { "x": 26, "y": 15, "z": 3 }, "b": { "x": 26, "y": 15, "z": 4 }, "facing": 4 }, { "unitId": "s22J", "role": "job", "a": { "x": 26, "y": 16, "z": 3 }, "b": { "x": 26, "y": 16, "z": 4 }, "facing": 4 }] }, { "bayNumber": 23, "stallId": "retail_island_a_west_03", "units": [{ "unitId": "s23A", "role": "market1", "a": { "x": 29, "y": 13, "z": 8 }, "b": { "x": 30, "y": 13, "z": 8 }, "facing": 3 }, { "unitId": "s23B", "role": "market2", "a": { "x": 29, "y": 14, "z": 8 }, "b": { "x": 30, "y": 14, "z": 8 }, "facing": 3 }, { "unitId": "s23C", "role": "market3", "a": { "x": 29, "y": 15, "z": 8 }, "b": { "x": 30, "y": 15, "z": 8 }, "facing": 3 }, { "unitId": "s23J", "role": "job", "a": { "x": 29, "y": 16, "z": 8 }, "b": { "x": 30, "y": 16, "z": 8 }, "facing": 3 }] }, { "bayNumber": 24, "stallId": "retail_island_a_west_04", "units": [{ "unitId": "s24A", "role": "market1", "a": { "x": 29, "y": 13, "z": 19 }, "b": { "x": 30, "y": 13, "z": 19 }, "facing": 3 }, { "unitId": "s24B", "role": "market2", "a": { "x": 29, "y": 14, "z": 19 }, "b": { "x": 30, "y": 14, "z": 19 }, "facing": 3 }, { "unitId": "s24C", "role": "market3", "a": { "x": 29, "y": 15, "z": 19 }, "b": { "x": 30, "y": 15, "z": 19 }, "facing": 3 }, { "unitId": "s24J", "role": "job", "a": { "x": 29, "y": 16, "z": 19 }, "b": { "x": 30, "y": 16, "z": 19 }, "facing": 3 }] }, { "bayNumber": 25, "stallId": "retail_island_a_west_05", "units": [{ "unitId": "s25A", "role": "market1", "a": { "x": 4, "y": 13, "z": 14 }, "b": { "x": 4, "y": 13, "z": 15 }, "facing": 5 }, { "unitId": "s25B", "role": "market2", "a": { "x": 4, "y": 14, "z": 14 }, "b": { "x": 4, "y": 14, "z": 15 }, "facing": 5 }, { "unitId": "s25C", "role": "market3", "a": { "x": 4, "y": 15, "z": 14 }, "b": { "x": 4, "y": 15, "z": 15 }, "facing": 5 }, { "unitId": "s25J", "role": "job", "a": { "x": 4, "y": 16, "z": 14 }, "b": { "x": 4, "y": 16, "z": 15 }, "facing": 5 }] }, { "bayNumber": 26, "stallId": "retail_island_a_east_01", "units": [{ "unitId": "s26A", "role": "market1", "a": { "x": 17, "y": 13, "z": 4 }, "b": { "x": 18, "y": 13, "z": 4 }, "facing": 3 }, { "unitId": "s26B", "role": "market2", "a": { "x": 17, "y": 14, "z": 4 }, "b": { "x": 18, "y": 14, "z": 4 }, "facing": 3 }, { "unitId": "s26C", "role": "market3", "a": { "x": 17, "y": 15, "z": 4 }, "b": { "x": 18, "y": 15, "z": 4 }, "facing": 3 }, { "unitId": "s26J", "role": "job", "a": { "x": 17, "y": 16, "z": 4 }, "b": { "x": 18, "y": 16, "z": 4 }, "facing": 3 }] }, { "bayNumber": 27, "stallId": "retail_island_a_east_02", "units": [{ "unitId": "s27A", "role": "market1", "a": { "x": 22, "y": 13, "z": 5 }, "b": { "x": 23, "y": 13, "z": 5 }, "facing": 2 }, { "unitId": "s27B", "role": "market2", "a": { "x": 22, "y": 14, "z": 5 }, "b": { "x": 23, "y": 14, "z": 5 }, "facing": 2 }, { "unitId": "s27C", "role": "market3", "a": { "x": 22, "y": 15, "z": 5 }, "b": { "x": 23, "y": 15, "z": 5 }, "facing": 2 }, { "unitId": "s27J", "role": "job", "a": { "x": 22, "y": 16, "z": 5 }, "b": { "x": 23, "y": 16, "z": 5 }, "facing": 2 }] }, { "bayNumber": 28, "stallId": "retail_island_a_east_03", "units": [{ "unitId": "s28A", "role": "market1", "a": { "x": 25, "y": 13, "z": 5 }, "b": { "x": 25, "y": 13, "z": 6 }, "facing": 4 }, { "unitId": "s28B", "role": "market2", "a": { "x": 25, "y": 14, "z": 5 }, "b": { "x": 25, "y": 14, "z": 6 }, "facing": 4 }, { "unitId": "s28C", "role": "market3", "a": { "x": 25, "y": 15, "z": 5 }, "b": { "x": 25, "y": 15, "z": 6 }, "facing": 4 }, { "unitId": "s28J", "role": "job", "a": { "x": 25, "y": 16, "z": 5 }, "b": { "x": 25, "y": 16, "z": 6 }, "facing": 4 }] }, { "bayNumber": 29, "stallId": "retail_island_a_east_04", "units": [{ "unitId": "s29A", "role": "market1", "a": { "x": 27, "y": 13, "z": 6 }, "b": { "x": 27, "y": 13, "z": 7 }, "facing": 4 }, { "unitId": "s29B", "role": "market2", "a": { "x": 27, "y": 14, "z": 6 }, "b": { "x": 27, "y": 14, "z": 7 }, "facing": 4 }, { "unitId": "s29C", "role": "market3", "a": { "x": 27, "y": 15, "z": 6 }, "b": { "x": 27, "y": 15, "z": 7 }, "facing": 4 }, { "unitId": "s29J", "role": "job", "a": { "x": 27, "y": 16, "z": 6 }, "b": { "x": 27, "y": 16, "z": 7 }, "facing": 4 }] }, { "bayNumber": 30, "stallId": "retail_island_a_east_05", "units": [{ "unitId": "s30A", "role": "market1", "a": { "x": 27, "y": 13, "z": 9 }, "b": { "x": 27, "y": 13, "z": 10 }, "facing": 4 }, { "unitId": "s30B", "role": "market2", "a": { "x": 27, "y": 14, "z": 9 }, "b": { "x": 27, "y": 14, "z": 10 }, "facing": 4 }, { "unitId": "s30C", "role": "market3", "a": { "x": 27, "y": 15, "z": 9 }, "b": { "x": 27, "y": 15, "z": 10 }, "facing": 4 }, { "unitId": "s30J", "role": "job", "a": { "x": 27, "y": 16, "z": 9 }, "b": { "x": 27, "y": 16, "z": 10 }, "facing": 4 }] }, { "bayNumber": 31, "stallId": "retail_island_b_west_01", "units": [{ "unitId": "s31A", "role": "market1", "a": { "x": 27, "y": 13, "z": 12 }, "b": { "x": 27, "y": 13, "z": 13 }, "facing": 4 }, { "unitId": "s31B", "role": "market2", "a": { "x": 27, "y": 14, "z": 12 }, "b": { "x": 27, "y": 14, "z": 13 }, "facing": 4 }, { "unitId": "s31C", "role": "market3", "a": { "x": 27, "y": 15, "z": 12 }, "b": { "x": 27, "y": 15, "z": 13 }, "facing": 4 }, { "unitId": "s31J", "role": "job", "a": { "x": 27, "y": 16, "z": 12 }, "b": { "x": 27, "y": 16, "z": 13 }, "facing": 4 }] }, { "bayNumber": 32, "stallId": "retail_island_b_west_02", "units": [{ "unitId": "s32A", "role": "market1", "a": { "x": 27, "y": 13, "z": 15 }, "b": { "x": 27, "y": 13, "z": 16 }, "facing": 4 }, { "unitId": "s32B", "role": "market2", "a": { "x": 27, "y": 14, "z": 15 }, "b": { "x": 27, "y": 14, "z": 16 }, "facing": 4 }, { "unitId": "s32C", "role": "market3", "a": { "x": 27, "y": 15, "z": 15 }, "b": { "x": 27, "y": 15, "z": 16 }, "facing": 4 }, { "unitId": "s32J", "role": "job", "a": { "x": 27, "y": 16, "z": 15 }, "b": { "x": 27, "y": 16, "z": 16 }, "facing": 4 }] }, { "bayNumber": 33, "stallId": "retail_island_b_west_03", "units": [{ "unitId": "s33A", "role": "market1", "a": { "x": 27, "y": 13, "z": 18 }, "b": { "x": 27, "y": 13, "z": 19 }, "facing": 4 }, { "unitId": "s33B", "role": "market2", "a": { "x": 27, "y": 14, "z": 18 }, "b": { "x": 27, "y": 14, "z": 19 }, "facing": 4 }, { "unitId": "s33C", "role": "market3", "a": { "x": 27, "y": 15, "z": 18 }, "b": { "x": 27, "y": 15, "z": 19 }, "facing": 4 }, { "unitId": "s33J", "role": "job", "a": { "x": 27, "y": 16, "z": 18 }, "b": { "x": 27, "y": 16, "z": 19 }, "facing": 4 }] }, { "bayNumber": 34, "stallId": "retail_island_b_west_04", "units": [{ "unitId": "s34A", "role": "market1", "a": { "x": 27, "y": 13, "z": 21 }, "b": { "x": 27, "y": 13, "z": 22 }, "facing": 4 }, { "unitId": "s34B", "role": "market2", "a": { "x": 27, "y": 14, "z": 21 }, "b": { "x": 27, "y": 14, "z": 22 }, "facing": 4 }, { "unitId": "s34C", "role": "market3", "a": { "x": 27, "y": 15, "z": 21 }, "b": { "x": 27, "y": 15, "z": 22 }, "facing": 4 }, { "unitId": "s34J", "role": "job", "a": { "x": 27, "y": 16, "z": 21 }, "b": { "x": 27, "y": 16, "z": 22 }, "facing": 4 }] }, { "bayNumber": 35, "stallId": "retail_island_b_west_05", "units": [{ "unitId": "s35A", "role": "market1", "a": { "x": 27, "y": 13, "z": 24 }, "b": { "x": 27, "y": 13, "z": 25 }, "facing": 4 }, { "unitId": "s35B", "role": "market2", "a": { "x": 27, "y": 14, "z": 24 }, "b": { "x": 27, "y": 14, "z": 25 }, "facing": 4 }, { "unitId": "s35C", "role": "market3", "a": { "x": 27, "y": 15, "z": 24 }, "b": { "x": 27, "y": 15, "z": 25 }, "facing": 4 }, { "unitId": "s35J", "role": "job", "a": { "x": 27, "y": 16, "z": 24 }, "b": { "x": 27, "y": 16, "z": 25 }, "facing": 4 }] }, { "bayNumber": 36, "stallId": "retail_island_b_east_01", "units": [{ "unitId": "s36A", "role": "market1", "a": { "x": 16, "y": 13, "z": 6 }, "b": { "x": 17, "y": 13, "z": 6 }, "facing": 2 }, { "unitId": "s36B", "role": "market2", "a": { "x": 16, "y": 14, "z": 6 }, "b": { "x": 17, "y": 14, "z": 6 }, "facing": 2 }, { "unitId": "s36C", "role": "market3", "a": { "x": 16, "y": 15, "z": 6 }, "b": { "x": 17, "y": 15, "z": 6 }, "facing": 2 }, { "unitId": "s36J", "role": "job", "a": { "x": 16, "y": 16, "z": 6 }, "b": { "x": 17, "y": 16, "z": 6 }, "facing": 2 }] }, { "bayNumber": 37, "stallId": "retail_island_b_east_02", "units": [{ "unitId": "s37A", "role": "market1", "a": { "x": 19, "y": 13, "z": 6 }, "b": { "x": 19, "y": 13, "z": 7 }, "facing": 4 }, { "unitId": "s37B", "role": "market2", "a": { "x": 19, "y": 14, "z": 6 }, "b": { "x": 19, "y": 14, "z": 7 }, "facing": 4 }, { "unitId": "s37C", "role": "market3", "a": { "x": 19, "y": 15, "z": 6 }, "b": { "x": 19, "y": 15, "z": 7 }, "facing": 4 }, { "unitId": "s37J", "role": "job", "a": { "x": 19, "y": 16, "z": 6 }, "b": { "x": 19, "y": 16, "z": 7 }, "facing": 4 }] }, { "bayNumber": 38, "stallId": "retail_island_b_east_03", "units": [{ "unitId": "s38A", "role": "market1", "a": { "x": 23, "y": 13, "z": 7 }, "b": { "x": 23, "y": 13, "z": 8 }, "facing": 5 }, { "unitId": "s38B", "role": "market2", "a": { "x": 23, "y": 14, "z": 7 }, "b": { "x": 23, "y": 14, "z": 8 }, "facing": 5 }, { "unitId": "s38C", "role": "market3", "a": { "x": 23, "y": 15, "z": 7 }, "b": { "x": 23, "y": 15, "z": 8 }, "facing": 5 }, { "unitId": "s38J", "role": "job", "a": { "x": 23, "y": 16, "z": 7 }, "b": { "x": 23, "y": 16, "z": 8 }, "facing": 5 }] }, { "bayNumber": 39, "stallId": "retail_island_b_east_04", "units": [{ "unitId": "s39A", "role": "market1", "a": { "x": 25, "y": 13, "z": 8 }, "b": { "x": 25, "y": 13, "z": 9 }, "facing": 4 }, { "unitId": "s39B", "role": "market2", "a": { "x": 25, "y": 14, "z": 8 }, "b": { "x": 25, "y": 14, "z": 9 }, "facing": 4 }, { "unitId": "s39C", "role": "market3", "a": { "x": 25, "y": 15, "z": 8 }, "b": { "x": 25, "y": 15, "z": 9 }, "facing": 4 }, { "unitId": "s39J", "role": "job", "a": { "x": 25, "y": 16, "z": 8 }, "b": { "x": 25, "y": 16, "z": 9 }, "facing": 4 }] }, { "bayNumber": 40, "stallId": "retail_island_b_east_05", "units": [{ "unitId": "s40A", "role": "market1", "a": { "x": 25, "y": 13, "z": 19 }, "b": { "x": 25, "y": 13, "z": 20 }, "facing": 4 }, { "unitId": "s40B", "role": "market2", "a": { "x": 25, "y": 14, "z": 19 }, "b": { "x": 25, "y": 14, "z": 20 }, "facing": 4 }, { "unitId": "s40C", "role": "market3", "a": { "x": 25, "y": 15, "z": 19 }, "b": { "x": 25, "y": 15, "z": 20 }, "facing": 4 }, { "unitId": "s40J", "role": "job", "a": { "x": 25, "y": 16, "z": 19 }, "b": { "x": 25, "y": 16, "z": 20 }, "facing": 4 }] }];

// source/server-addons/economy/src/runtime/storefront_layout.ts
var STOREFRONT_OFFSETS = [{ "slotId": "left_01", "x": 4, "y": 1, "z": 16, "facing": "east" }, { "slotId": "left_02", "x": 4, "y": 1, "z": 17, "facing": "east" }, { "slotId": "left_03", "x": 4, "y": 1, "z": 18, "facing": "east" }, { "slotId": "left_04", "x": 4, "y": 1, "z": 19, "facing": "east" }, { "slotId": "left_05", "x": 4, "y": 1, "z": 20, "facing": "east" }, { "slotId": "left_06", "x": 4, "y": 1, "z": 21, "facing": "east" }, { "slotId": "left_07", "x": 4, "y": 1, "z": 22, "facing": "east" }, { "slotId": "left_08", "x": 4, "y": 1, "z": 23, "facing": "east" }, { "slotId": "left_09", "x": 4, "y": 1, "z": 24, "facing": "east" }, { "slotId": "left_10", "x": 4, "y": 1, "z": 25, "facing": "east" }, { "slotId": "right_01", "x": 30, "y": 1, "z": 16, "facing": "west" }, { "slotId": "right_02", "x": 30, "y": 1, "z": 17, "facing": "west" }, { "slotId": "right_03", "x": 30, "y": 1, "z": 18, "facing": "west" }, { "slotId": "right_04", "x": 30, "y": 1, "z": 19, "facing": "west" }, { "slotId": "right_05", "x": 30, "y": 1, "z": 20, "facing": "west" }, { "slotId": "right_06", "x": 30, "y": 1, "z": 21, "facing": "west" }, { "slotId": "right_07", "x": 30, "y": 1, "z": 22, "facing": "west" }, { "slotId": "right_08", "x": 30, "y": 1, "z": 23, "facing": "west" }, { "slotId": "right_09", "x": 30, "y": 1, "z": 24, "facing": "west" }, { "slotId": "right_10", "x": 30, "y": 1, "z": 25, "facing": "west" }, { "slotId": "island_a_west_01", "x": 10, "y": 1, "z": 18, "facing": "west" }, { "slotId": "island_a_west_02", "x": 10, "y": 1, "z": 19, "facing": "west" }, { "slotId": "island_a_west_03", "x": 10, "y": 1, "z": 20, "facing": "west" }, { "slotId": "island_a_west_04", "x": 10, "y": 1, "z": 21, "facing": "west" }, { "slotId": "island_a_west_05", "x": 10, "y": 1, "z": 22, "facing": "west" }, { "slotId": "island_a_east_01", "x": 11, "y": 1, "z": 18, "facing": "east" }, { "slotId": "island_a_east_02", "x": 11, "y": 1, "z": 19, "facing": "east" }, { "slotId": "island_a_east_03", "x": 11, "y": 1, "z": 20, "facing": "east" }, { "slotId": "island_a_east_04", "x": 11, "y": 1, "z": 21, "facing": "east" }, { "slotId": "island_a_east_05", "x": 11, "y": 1, "z": 22, "facing": "east" }, { "slotId": "island_b_west_01", "x": 23, "y": 1, "z": 18, "facing": "west" }, { "slotId": "island_b_west_02", "x": 23, "y": 1, "z": 19, "facing": "west" }, { "slotId": "island_b_west_03", "x": 23, "y": 1, "z": 20, "facing": "west" }, { "slotId": "island_b_west_04", "x": 23, "y": 1, "z": 21, "facing": "west" }, { "slotId": "island_b_west_05", "x": 23, "y": 1, "z": 22, "facing": "west" }, { "slotId": "island_b_east_01", "x": 24, "y": 1, "z": 18, "facing": "east" }, { "slotId": "island_b_east_02", "x": 24, "y": 1, "z": 19, "facing": "east" }, { "slotId": "island_b_east_03", "x": 24, "y": 1, "z": 20, "facing": "east" }, { "slotId": "island_b_east_04", "x": 24, "y": 1, "z": 21, "facing": "east" }, { "slotId": "island_b_east_05", "x": 24, "y": 1, "z": 22, "facing": "east" }];

// source/server-addons/economy/src/runtime/storefronts.ts
var KEY = "economy:storefront_registry";
var coord = (p) => `${p.x},${p.y},${p.z}`;
var stamp = (bank) => computeChecksum3(JSON.stringify([bank.dimension, bank.origin, bank.structureHash]));
function storefrontSlots(bank) {
  return STOREFRONT_OFFSETS.map((offset) => {
    const { slotId, facing } = offset, x = bank.origin.x + offset.x, y = bank.origin.y + offset.y, z = bank.origin.z + offset.z;
    return { slotId, counter: { x, y, z }, shelf: { x, y: y + 1, z }, approach: { x: x + (facing === "east" ? 1 : -1), y, z }, facing };
  });
}
function bankBound(bank) {
  if (bank.dimension !== "minecraft:overworld" || bank.structureHash !== BANK_SETUP_TEMPLATE_SHA256 || ![bank.origin.x, bank.origin.y, bank.origin.z].every(Number.isSafeInteger)) throw Error("Storefronts require the current registered bank");
}
function read(bank) {
  bankBound(bank);
  const raw = world5.getDynamicProperty(KEY);
  if (raw === void 0) return { version: 1, bankSignature: stamp(bank), revision: 1, bindings: [] };
  if (typeof raw !== "string") throw Error("Invalid storefront registry");
  const value = JSON.parse(raw);
  if (value.version !== 1 || value.bankSignature !== stamp(bank) || !Number.isSafeInteger(value.revision) || value.revision < 1 || !Array.isArray(value.bindings) || value.bindings.length > BANK_SETUP_BAYS.length) throw Error("Storefront registry belongs to another bank or is corrupt");
  const bays = /* @__PURE__ */ new Set(), slots = /* @__PURE__ */ new Set(), approved = storefrontSlots(bank);
  for (const row of value.bindings) {
    const bay = BANK_SETUP_BAYS.find((b) => b.bayNumber === row.bayNumber);
    if (!bay || bay.stallId !== row.stallId || row.columnId !== `column_${row.bayNumber}` || !approved.some((s) => s.slotId === row.slotId) || bays.has(row.bayNumber) || slots.has(row.slotId) || !Number.isSafeInteger(row.revision) || row.revision < 1 || typeof row.linkedBy !== "string" || !row.linkedBy || !Number.isSafeInteger(row.linkedAt) || row.linkedAt < 0) throw Error("Invalid, duplicate or stale storefront binding");
    bays.add(row.bayNumber);
    slots.add(row.slotId);
  }
  return value;
}
function storefrontBindings(bank) {
  return read(bank).bindings.map((row) => ({ ...row }));
}
function inspectStorefrontSlot(bank, slotId, placed) {
  bankBound(bank);
  const slot = storefrontSlots(bank).find((s) => s.slotId === slotId);
  if (!slot) throw Error("Choose a reviewed storefront position");
  const dimension = world5.getDimension(bank.dimension), counter = dimension.getBlock(slot.counter), shelf = dimension.getBlock(slot.shelf);
  for (const p of [slot.counter, slot.shelf, slot.approach]) if (p.x <= bank.bounds.min.x || p.x >= bank.bounds.max.x || p.z <= bank.bounds.min.z || p.z >= bank.bounds.max.z || p.y >= bank.origin.y + 6) throw Error("Storefront position is outside the approved downstairs area");
  if (!counter || !shelf) throw Error("Load this storefront before setup");
  if (placed) {
    if (counter.typeId !== "economy:market_stall" || shelf.typeId !== "minecraft:birch_shelf") throw Error("Place economy:market_stall with a birch shelf directly above");
    if (shelf.permutation.getState("minecraft:cardinal_direction") !== slot.facing) throw Error(`Face the birch shelf ${slot.facing}, toward the middle aisle`);
  } else if (!counter.isAir && counter.typeId !== "economy:market_stall" || !shelf.isAir && shelf.typeId !== "minecraft:birch_shelf") throw Error("This target contains another fixture; setup does not remove it");
  if (!dimension.getBlock({ ...slot.counter, y: slot.counter.y - 1 })?.isSolid) throw Error("Counter floor support is missing");
  if (!dimension.getBlock({ ...slot.shelf, y: slot.shelf.y + 1 })?.isAir) throw Error("Keep the owner-label space above the shelf clear");
  if (!dimension.getBlock(slot.approach)?.isAir || !dimension.getBlock({ ...slot.approach, y: slot.approach.y + 1 })?.isAir || !dimension.getBlock({ ...slot.approach, y: slot.approach.y - 1 })?.isSolid) throw Error("The storefront aisle must remain clear and supported");
  return slot;
}
function boundStorefrontAt(bank, block) {
  if (!block || block.dimension.id !== bank.dimension) return;
  const slots = storefrontSlots(bank), slot = slots.find((s) => block.typeId === "economy:market_stall" && coord(block.location) === coord(s.counter) || block.typeId === "minecraft:birch_shelf" && coord(block.location) === coord(s.shelf));
  if (!slot) return;
  const binding = read(bank).bindings.find((b) => b.slotId === slot.slotId);
  if (!binding) return;
  try {
    inspectStorefrontSlot(bank, slot.slotId, true);
  } catch {
    return;
  }
  return { binding: { ...binding }, slot };
}

// source/server-addons/economy/src/runtime/bank_storage.ts
import { world as world6, BlockPermutation as BlockPermutation2 } from "@minecraft/server";

// source/server-addons/economy/src/core/ports.ts
var EscrowCapacityError = class extends Error {
  constructor(message = "All 162 slots assigned to this stall are occupied or reserved") {
    super(message);
    this.name = "EscrowCapacityError";
  }
};

// source/server-addons/economy/src/core/registered_storage.ts
var RegisteredStorage = class {
  constructor(store, bankId, units2, container2, clone5, fingerprint2) {
    this.store = store;
    this.bankId = bankId;
    this.units = units2;
    this.container = container2;
    this.clone = clone5;
    this.fingerprint = fingerprint2;
    if (!bankId || ![60, 120].includes(units2.length) || new Set(units2.map((u) => u.unitId)).size !== units2.length) throw new Error("Bank requires three unique market units per declared20or40stalls");
    const counts = /* @__PURE__ */ new Map();
    for (const u of units2) {
      if (!u.stallId || !u.unitId) throw new Error("Missing storage identity");
      counts.set(u.stallId, (counts.get(u.stallId) ?? 0) + 1);
    }
    if (counts.size !== units2.length / 3 || ![20, 40].includes(counts.size) || [...counts.values()].some((n) => n !== 3)) throw new Error("Bank requires three units per each declared20or40stalls");
  }
  journals = /* @__PURE__ */ new Map();
  bindings = /* @__PURE__ */ new Map();
  loaded = false;
  failed = false;
  journalKey(unit) {
    return `stock_${this.bankId}_${unit.unitId}`;
  }
  load() {
    if (this.failed) throw new Error("Stock journal held after persistence failure");
    if (this.loaded) return;
    const journals = /* @__PURE__ */ new Map();
    const bindings = /* @__PURE__ */ new Map();
    const keys = /* @__PURE__ */ new Set();
    for (const unit of this.units) {
      const raw = this.store.loadShard(this.journalKey(unit));
      if (raw !== null && utf8ByteLength2(raw) > 3e4) throw new Error("Stock unit journal exceeds byte limit");
      const journal = raw === null ? { version: 1, bankId: this.bankId, unitId: unit.unitId, records: [] } : JSON.parse(raw);
      if (!journal || journal.version !== 1 || journal.bankId !== this.bankId || journal.unitId !== unit.unitId || !Array.isArray(journal.records) || journal.records.length > 54) throw new Error("Invalid stock journal identity");
      const slots = /* @__PURE__ */ new Set();
      for (const r of journal.records) {
        if (!r || typeof r.key !== "string" || !r.key || keys.has(r.key) || !Number.isInteger(r.slot) || r.slot < 0 || r.slot >= 54 || slots.has(r.slot) || !["RESERVED", "WRITE_INTENT", "STORED", "TAKE_INTENT", "WITHDRAWN"].includes(r.phase) || r.role !== void 0 && r.role !== "DISPLAY") throw new Error("Invalid or duplicate stock binding");
        if (r.role === "DISPLAY" && !Array.from({ length: 6 }, (_, i) => `display:${unit.stallId}:buffer:${i}`).includes(r.key)) throw Error("Display slot is outside the six owned market buffers");
        if (r.beforeFingerprint !== void 0 && (r.role !== "DISPLAY" || r.phase !== "WRITE_INTENT" || typeof r.beforeFingerprint !== "string")) throw Error("Invalid display metadata intent evidence");
        if (["WRITE_INTENT", "STORED", "TAKE_INTENT"].includes(r.phase) && typeof r.fingerprint !== "string") throw new Error("Stock evidence missing");
        if (r.loan && (r.role === "DISPLAY" || typeof r.loan.id !== "string" || !r.loan.id || !["BORROWING", "BORROWED", "RETURNING"].includes(r.loan.phase) || typeof r.loan.original !== "string" || typeof r.loan.unit !== "string" || r.loan.remainder !== null && typeof r.loan.remainder !== "string" || !Array.from({ length: 6 }, (_, i) => `display:${unit.stallId}:buffer:${i}`).includes(r.loan.bufferKey))) throw Error("Invalid stock display loan evidence");
        keys.add(r.key);
        slots.add(r.slot);
        bindings.set(r.key, { unit, record: r });
      }
      journals.set(unit.unitId, journal);
    }
    for (const [id2, journal] of journals) this.journals.set(id2, journal);
    for (const [key2, binding] of bindings) this.bindings.set(key2, binding);
    this.loaded = true;
  }
  save(unit) {
    try {
      const raw = JSON.stringify(this.journals.get(unit.unitId));
      if (utf8ByteLength2(raw) > 3e4) throw new Error("Stock unit journal exceeds byte limit");
      this.store.saveShard(this.journalKey(unit), raw);
      if (this.store.loadShard(this.journalKey(unit)) !== raw) throw new Error("Stock journal read-back mismatch");
    } catch (error) {
      this.failed = true;
      throw error;
    }
  }
  getContainer(unit) {
    const result = this.container(unit);
    if (result.size !== 54) throw new Error("Storage pair must expose one joined 54-slot container");
    return result;
  }
  binding(key2) {
    this.load();
    const value = this.bindings.get(key2);
    if (!value) throw new Error(`Missing stock reservation ${key2}`);
    return value;
  }
  reserve(key2, stallId) {
    if (!key2 || typeof key2 !== "string") throw new Error("Missing stock reservation key");
    if (key2.startsWith("display:")) throw Error("Display buffers require their six-slot reservation");
    this.load();
    if (this.bindings.has(key2)) throw new Error("Duplicate stock reservation");
    const units2 = this.units.filter((u) => u.stallId === stallId);
    if (units2.length !== 3) throw new Error("Unknown stall storage domain");
    for (const unit of units2) {
      const journal = this.journals.get(unit.unitId);
      const c = this.getContainer(unit);
      const reserved = new Set(journal.records.map((r) => r.slot));
      for (let slot = 0; slot < 54; slot++) {
        if (reserved.has(slot) || c.getItem(slot) !== void 0) continue;
        const record = { key: key2, slot, phase: "RESERVED" };
        journal.records.push(record);
        this.save(unit);
        this.bindings.set(key2, { unit, record });
        return;
      }
    }
    throw new EscrowCapacityError();
  }
  /** Six addresses inside the same three54-slot market units. Request chests
   * and other stalls are never eligible, and existing stock is never evicted. */
  reserveDisplayBuffers(stallId, count2 = 6) {
    if (count2 !== 1 && count2 !== 6) throw Error("Display custody reserves one temporary or six pool addresses");
    this.load();
    const keys = Array.from({ length: count2 }, (_, i) => `display:${stallId}:buffer:${i}`), units2 = this.units.filter((u) => u.stallId === stallId);
    if (units2.length !== 3) throw Error("Unknown display storage domain");
    for (const key2 of keys) {
      const existing = this.bindings.get(key2);
      if (existing && (existing.unit.stallId !== stallId || existing.record.role !== "DISPLAY")) throw Error("Display buffer ownership changed");
    }
    const missing = keys.filter((key2) => !this.bindings.has(key2)), free = [];
    for (const unit of units2) {
      const journal = this.journals.get(unit.unitId), reserved = new Set(journal.records.map((r) => r.slot)), container2 = this.getContainer(unit);
      for (let slot = 0; slot < 54; slot++) if (!reserved.has(slot) && container2.getItem(slot) === void 0) free.push({ unit, slot });
    }
    if (free.length < missing.length) throw new EscrowCapacityError();
    for (let i = 0; i < missing.length; i++) {
      const { unit, slot } = free[i], record = { key: missing[i], slot, phase: "RESERVED", role: "DISPLAY" };
      this.journals.get(unit.unitId).records.push(record);
      this.save(unit);
      this.bindings.set(record.key, { unit, record });
    }
    return keys;
  }
  displayBinding(key2) {
    const binding = this.binding(key2);
    if (binding.record.role !== "DISPLAY") throw Error("This address is not an owned display buffer");
    return binding;
  }
  inspectDisplay(key2) {
    const { unit, record } = this.displayBinding(key2), item2 = this.getContainer(unit).getItem(record.slot);
    return { phase: record.phase, ...record.fingerprint ? { fingerprint: record.fingerprint } : {}, ...item2 !== void 0 ? { item: this.clone(item2) } : {} };
  }
  /** Native moveItem transfers the actual stack in one engine operation. The
   * caller persists transit-container identity before invoking this method. */
  moveDisplayOut(key2, target, targetSlot) {
    const { unit, record } = this.displayBinding(key2), source = this.getContainer(unit), item2 = this.peek(key2);
    if (record.phase !== "STORED" || item2 === void 0 || !source.moveItem || !Number.isSafeInteger(targetSlot) || targetSlot < 0 || targetSlot >= target.size || target.getItem(targetSlot) !== void 0) throw Error("Display transfer source, target or native move capability changed");
    record.phase = "TAKE_INTENT";
    this.save(unit);
    source.moveItem(record.slot, targetSlot, target);
    const moved = target.getItem(targetSlot);
    if (source.getItem(record.slot) !== void 0 || moved === void 0 || this.fingerprint(moved) !== record.fingerprint) throw Error("Display native outbound transfer is uncertain");
    record.phase = "WITHDRAWN";
    this.save(unit);
  }
  moveDisplayIn(key2, source, sourceSlot) {
    const { unit, record } = this.displayBinding(key2), target = this.getContainer(unit);
    if (!["RESERVED", "WITHDRAWN"].includes(record.phase) || !source.moveItem || !Number.isSafeInteger(sourceSlot) || sourceSlot < 0 || sourceSlot >= source.size || target.getItem(record.slot) !== void 0) throw Error("Display return target, source or native move capability changed");
    const item2 = source.getItem(sourceSlot);
    if (item2 === void 0) throw Error("Display return has no actual source item");
    record.fingerprint = this.fingerprint(item2);
    record.phase = "WRITE_INTENT";
    this.save(unit);
    source.moveItem(sourceSlot, record.slot, target);
    const moved = target.getItem(record.slot);
    if (source.getItem(sourceSlot) !== void 0 || moved === void 0 || this.fingerprint(moved) !== record.fingerprint) throw Error("Display native inbound transfer is uncertain");
    record.phase = "STORED";
    this.save(unit);
  }
  /** Read-only physical reconciliation, never reconstructing a missing item.
   * Exactly one side must contain the complete expected native stack. */
  reconcileDisplayMove(key2, other, otherSlot, expectedFingerprint) {
    const { unit, record } = this.displayBinding(key2), home = this.getContainer(unit);
    if (!["TAKE_INTENT", "WRITE_INTENT"].includes(record.phase) || record.fingerprint !== expectedFingerprint || !Number.isSafeInteger(otherSlot) || otherSlot < 0 || otherSlot >= other.size) throw Error("Display reconciliation intent changed");
    const here = home.getItem(record.slot), there = other.getItem(otherSlot), isHere = here !== void 0 && this.fingerprint(here) === expectedFingerprint, isThere = there !== void 0 && this.fingerprint(there) === expectedFingerprint;
    if ((isHere || record.phase === "WRITE_INTENT" && here !== void 0 && this.fingerprint(here) === record.beforeFingerprint) && there === void 0) {
      record.fingerprint = this.fingerprint(here);
      record.phase = "STORED";
      delete record.beforeFingerprint;
      this.save(unit);
      return "IN_BUFFER";
    }
    if (isThere && here === void 0) {
      record.phase = "WITHDRAWN";
      delete record.beforeFingerprint;
      this.save(unit);
      return "IN_TRANSIT";
    }
    throw Error("Display custody remains held: neither a missing nor duplicated stack can be replayed");
  }
  deposit(key2, item2) {
    const { unit, record } = this.binding(key2);
    const c = this.getContainer(unit);
    if (record.loan) throw Error("Loaned stock cannot accept deposits");
    if (!["RESERVED", "WITHDRAWN"].includes(record.phase) || c.getItem(record.slot) !== void 0) throw new Error("Stock deposit would overwrite occupied or uncertain slot");
    record.fingerprint = this.fingerprint(item2);
    record.phase = "WRITE_INTENT";
    this.save(unit);
    c.setItem(record.slot, this.clone(item2));
    const written = c.getItem(record.slot);
    if (written === void 0 || this.fingerprint(written) !== record.fingerprint) throw new Error("Stock write verification failed");
    record.phase = "STORED";
    this.save(unit);
  }
  peek(key2) {
    this.load();
    const binding = this.bindings.get(key2);
    if (!binding) return void 0;
    const { unit, record } = binding;
    if (record.loan) throw Error("Listing stock is loaned to its shelf; recall and reconcile the original before sale");
    const item2 = this.getContainer(unit).getItem(record.slot);
    if (record.phase === "STORED") {
      if (item2 === void 0 || this.fingerprint(item2) !== record.fingerprint) throw new Error("Missing or altered physical stock");
      return this.clone(item2);
    }
    if (record.phase === "WRITE_INTENT" || record.phase === "TAKE_INTENT" || item2 !== void 0) throw new Error("Stock effect uncertain; reconciliation required");
    return void 0;
  }
  /** A complete sale component is already one native stack. Move it directly
   * into the recipient container in one engine call; do not clear into JS and
   * subsequently add a copied stack. Source/target evidence brackets the call. */
  prepareNativeTransfer(key2, target, evidence, guard) {
    guard();
    const { unit, record } = this.binding(key2), source = this.getContainer(unit), item2 = this.peek(key2);
    if (record.role === "DISPLAY" || record.phase !== "STORED" || item2 === void 0 || !source.transferItem) throw Error("Native sale transfer is unavailable or source ownership changed");
    const identity2 = evidence.identity(item2), requested = evidence.amount(item2), sourceFingerprint = this.fingerprint(item2);
    if (!Number.isSafeInteger(requested) || requested < 1 || !Number.isSafeInteger(target.size) || target.size < 1 || target.size > 256) throw Error("Native sale source or target is invalid");
    const snapshot = () => Array.from({ length: target.size }, (_, slot) => target.getItem(slot));
    const before = snapshot(), fingerprints = before.map((value) => value === void 0 ? null : this.fingerprint(value));
    const matching = (values) => values.reduce((sum, value) => sum + (value !== void 0 && evidence.identity(value) === identity2 ? evidence.amount(value) : 0), 0);
    const originalMatching = matching(before), manifest = JSON.stringify({ version: 1, bankId: this.bankId, unitId: unit.unitId, key: key2, sourceSlot: record.slot, sourceFingerprint, identity: computeChecksum3(identity2), count: requested, targetBefore: fingerprints, originalMatching });
    if (utf8ByteLength2(manifest) > 12e3) throw Error("Native sale transfer evidence exceeds its bound");
    return { manifest, execute: () => {
      try {
        guard();
      } catch {
        return { status: "NO_EFFECT", deliveredCount: 0, remainderCount: requested };
      }
      const current2 = this.getContainer(unit), actual = this.peek(key2);
      if (record.loan || record.phase !== "STORED" || actual === void 0 || this.fingerprint(actual) !== sourceFingerprint || JSON.stringify(snapshot().map((value) => value === void 0 ? null : this.fingerprint(value))) !== JSON.stringify(fingerprints)) return { status: "NO_EFFECT", deliveredCount: 0, remainderCount: requested };
      if (!current2.transferItem) throw Error("Native transfer capability disappeared");
      record.phase = "TAKE_INTENT";
      this.save(unit);
      const returned = current2.transferItem(record.slot, target), after = snapshot(), remaining = current2.getItem(record.slot), remainderCount = remaining === void 0 ? 0 : evidence.amount(remaining), deliveredCount = matching(after) - originalMatching;
      const otherItemsIntact = before.every((value, slot) => value === void 0 || evidence.identity(value) === identity2 || after[slot] !== void 0 && this.fingerprint(after[slot]) === fingerprints[slot]);
      const valid = otherItemsIntact && Number.isSafeInteger(remainderCount) && remainderCount >= 0 && Number.isSafeInteger(deliveredCount) && deliveredCount >= 0 && deliveredCount + remainderCount === requested && (remaining === void 0 || evidence.identity(remaining) === identity2) && (returned === void 0 || remaining !== void 0 && this.fingerprint(returned) === this.fingerprint(remaining));
      if (!valid) return { status: "AMBIGUOUS", deliveredCount: 0, remainderCount: requested };
      if (remaining !== void 0) {
        record.fingerprint = this.fingerprint(remaining);
        record.phase = "STORED";
      } else record.phase = "WITHDRAWN";
      this.save(unit);
      return { status: remainderCount === 0 ? "DELIVERED" : deliveredCount === 0 ? "NO_EFFECT" : "PARTIAL", deliveredCount, remainderCount };
    } };
  }
  withdraw(key2) {
    const { unit, record } = this.binding(key2);
    const item2 = this.peek(key2);
    if (item2 === void 0 || record.phase !== "STORED") throw new Error("Stock is not available for withdrawal");
    const c = this.getContainer(unit);
    record.phase = "TAKE_INTENT";
    this.save(unit);
    c.setItem(record.slot, void 0);
    if (c.getItem(record.slot) !== void 0) throw new Error("Stock removal verification failed");
    record.phase = "WITHDRAWN";
    this.save(unit);
    return item2;
  }
  /** Only a caller's persisted transfer intent may replace its explicitly owned
   * buffer. A partial write leaves the slot journal uncertain rather than reusable. */
  replaceOwned(key2, expectedFingerprint, replacement) {
    const { unit, record } = this.binding(key2), current2 = this.peek(key2);
    if (record.phase !== "STORED" || current2 === void 0 || this.fingerprint(current2) !== expectedFingerprint) throw new Error("Owned buffer changed");
    const c = this.getContainer(unit);
    if (record.role === "DISPLAY" && replacement !== void 0) record.beforeFingerprint = record.fingerprint;
    record.phase = replacement === void 0 ? "TAKE_INTENT" : "WRITE_INTENT";
    if (replacement !== void 0) record.fingerprint = this.fingerprint(replacement);
    this.save(unit);
    c.setItem(record.slot, replacement === void 0 ? void 0 : this.clone(replacement));
    const actual = c.getItem(record.slot);
    if (replacement === void 0 ? actual !== void 0 : actual === void 0 || this.fingerprint(actual) !== record.fingerprint) throw new Error("Owned buffer replacement unverified");
    record.phase = replacement === void 0 ? "WITHDRAWN" : "STORED";
    delete record.beforeFingerprint;
    this.save(unit);
  }
  stockLoans(stallId) {
    this.load();
    return [...this.bindings].filter(([, binding]) => binding.unit.stallId === stallId && binding.record.loan).map(([key2, { record }]) => ({ key: key2, loan: { ...record.loan } }));
  }
  stockReady(stallId) {
    try {
      return this.stockLoans(stallId).length === 0;
    } catch {
      return false;
    }
  }
  /** Split one actual unit into an owned display buffer. Both physical writes
   * are bracketed by persistent evidence; unknown effects stay inaccessible. */
  borrowStockUnit(key2, bufferKey, id2, items) {
    const source = this.binding(key2), target = this.displayBinding(bufferKey), record = source.record;
    if (record.loan) throw Error("Source already has a display loan; reconcile it first");
    if (source.unit.stallId !== target.unit.stallId || !id2 || id2.length > 120) throw Error("Display loan ownership changed");
    const original = this.peek(key2), buffer = this.getContainer(target.unit);
    if (!original || !Number.isSafeInteger(items.amount(original)) || items.amount(original) < 1 || !["RESERVED", "WITHDRAWN"].includes(target.record.phase) || buffer.getItem(target.record.slot) !== void 0) throw Error("Display loan requires verified original stock and an empty owned buffer");
    const unit = items.withAmount(this.clone(original), 1), remainder = items.amount(original) > 1 ? items.withAmount(this.clone(original), items.amount(original) - 1) : void 0;
    if (items.amount(unit) !== 1 || items.identity(unit) !== items.identity(original) || remainder && (items.amount(remainder) !== items.amount(original) - 1 || items.identity(remainder) !== items.identity(original))) throw Error("Exact unit splitting capability is unavailable");
    record.loan = { id: id2, bufferKey, phase: "BORROWING", original: this.fingerprint(original), unit: this.fingerprint(unit), remainder: remainder ? this.fingerprint(remainder) : null };
    this.save(source.unit);
    target.record.phase = "WRITE_INTENT";
    target.record.fingerprint = record.loan.unit;
    this.save(target.unit);
    buffer.setItem(target.record.slot, unit);
    if (!buffer.getItem(target.record.slot) || this.fingerprint(buffer.getItem(target.record.slot)) !== record.loan.unit) throw Error("Borrowed unit write is uncertain");
    const native = this.getContainer(source.unit);
    native.setItem(record.slot, remainder);
    if ((native.getItem(record.slot) ? this.fingerprint(native.getItem(record.slot)) : null) !== record.loan.remainder) throw Error("Loan source reduction is uncertain");
    target.record.phase = "STORED";
    this.save(target.unit);
    record.loan.phase = "BORROWED";
    this.save(source.unit);
    return this.clone(unit);
  }
  /** Only exact target/source evidence authorizes resolving a split. No item is
   * created by reconciliation. A pre-reduction duplicate is removed from its
   * known owned buffer; modified/missing evidence remains fenced. */
  reconcileStockBorrow(key2, id2) {
    const source = this.binding(key2), loan = source.record.loan;
    if (!loan || loan.id !== id2 || loan.phase === "RETURNING") throw Error("Borrow recovery identity changed");
    const target = this.displayBinding(loan.bufferKey);
    if (source.unit.stallId !== target.unit.stallId) throw Error("Borrow buffer owner changed");
    const sc = this.getContainer(source.unit), tc = this.getContainer(target.unit), a = sc.getItem(source.record.slot), b = tc.getItem(target.record.slot), af = a ? this.fingerprint(a) : null, bf = b ? this.fingerprint(b) : null;
    if (loan.phase === "BORROWED") {
      if (af !== loan.remainder || bf !== loan.unit || target.record.phase !== "STORED") throw Error("Borrowed unit is in transit or changed; recover its native shelf custody first");
      return "BORROWED";
    }
    if (af === loan.original && (bf === null || bf === loan.unit)) {
      if (b) {
        tc.setItem(target.record.slot, void 0);
        if (tc.getItem(target.record.slot) !== void 0) throw Error("Duplicate split rollback is uncertain");
      }
      target.record.phase = "WITHDRAWN";
      this.save(target.unit);
      delete source.record.loan;
      this.save(source.unit);
      return "NO_EFFECT";
    }
    if (af === loan.remainder && bf === loan.unit) {
      target.record.phase = "STORED";
      target.record.fingerprint = loan.unit;
      this.save(target.unit);
      loan.phase = "BORROWED";
      this.save(source.unit);
      return "BORROWED";
    }
    throw Error("Stock split differs from saved pre/post evidence; retain original custody for review");
  }
  /** Return the exact unmarked original unit, available in its owned display
   * buffer, to its still-reserved sale address. Full source first, then remove
   * transit unit; a crash duplicate stays protected by RETURNING evidence. */
  returnStockUnit(key2, id2, items) {
    const source = this.binding(key2), loan = source.record.loan;
    if (!loan || loan.id !== id2) throw Error("Stock return identity changed");
    if (loan.phase === "BORROWING") {
      this.reconcileStockBorrow(key2, id2);
      if (!source.record.loan) return;
    }
    if (loan.phase === "RETURNING") {
      const target2 = this.displayBinding(loan.bufferKey), sourceItem = this.getContainer(source.unit).getItem(source.record.slot), returnedUnit = this.getContainer(target2.unit).getItem(target2.record.slot);
      if ((sourceItem ? this.fingerprint(sourceItem) : null) === loan.remainder && returnedUnit && this.fingerprint(returnedUnit) === loan.unit) {
        loan.phase = "BORROWED";
        this.save(source.unit);
      } else {
        this.reconcileStockReturn(key2, id2);
        return;
      }
    }
    const target = this.displayBinding(loan.bufferKey), sc = this.getContainer(source.unit), tc = this.getContainer(target.unit), remainder = sc.getItem(source.record.slot), unit = tc.getItem(target.record.slot);
    if ((remainder ? this.fingerprint(remainder) : null) !== loan.remainder || !unit || this.fingerprint(unit) !== loan.unit || target.record.phase !== "STORED") throw Error("Recall the exact original shelf unit into its saved buffer before returning stock");
    if (remainder && items.identity(remainder) !== items.identity(unit) || items.amount(unit) !== 1) throw Error("Recalled unit variant changed");
    const restored = items.withAmount(this.clone(remainder ?? unit), (remainder ? items.amount(remainder) : 0) + 1);
    if (this.fingerprint(restored) !== loan.original) throw Error("Recombined stock does not match its original native fingerprint");
    loan.phase = "RETURNING";
    this.save(source.unit);
    sc.setItem(source.record.slot, restored);
    if (!sc.getItem(source.record.slot) || this.fingerprint(sc.getItem(source.record.slot)) !== loan.original) throw Error("Returned stock write is uncertain");
    tc.setItem(target.record.slot, void 0);
    if (tc.getItem(target.record.slot) !== void 0) throw Error("Return transit removal is uncertain");
    this.reconcileStockReturn(key2, id2);
  }
  reconcileStockReturn(key2, id2) {
    const source = this.binding(key2), loan = source.record.loan;
    if (!loan || loan.id !== id2 || loan.phase !== "RETURNING") throw Error("Return recovery identity changed");
    const target = this.displayBinding(loan.bufferKey), sc = this.getContainer(source.unit), tc = this.getContainer(target.unit), a = sc.getItem(source.record.slot), b = tc.getItem(target.record.slot);
    if (!a || this.fingerprint(a) !== loan.original || b && this.fingerprint(b) !== loan.unit) throw Error("Stock return differs from saved original evidence; no automatic replay");
    if (b) {
      tc.setItem(target.record.slot, void 0);
      if (tc.getItem(target.record.slot) !== void 0) throw Error("Owned return duplicate cleanup is uncertain");
    }
    target.record.phase = "WITHDRAWN";
    this.save(target.unit);
    source.record.phase = "STORED";
    source.record.fingerprint = loan.original;
    delete source.record.loan;
    this.save(source.unit);
  }
  owns(key2, stallId) {
    this.load();
    return this.bindings.get(key2)?.unit.stallId === stallId;
  }
  hasFreeSlot(stallId) {
    this.load();
    const units2 = this.units.filter((u) => u.stallId === stallId);
    if (units2.length !== 3) throw new Error("Unknown stall storage domain");
    return units2.some((unit) => {
      const reserved = new Set(this.journals.get(unit.unitId).records.map((r) => r.slot)), c = this.getContainer(unit);
      for (let slot = 0; slot < 54; slot++) if (!reserved.has(slot) && c.getItem(slot) === void 0) return true;
      return false;
    });
  }
  release(key2) {
    const { unit, record } = this.binding(key2);
    if (record.loan) throw Error("Loaned stock cannot be released");
    if (!["RESERVED", "WITHDRAWN"].includes(record.phase) || this.getContainer(unit).getItem(record.slot) !== void 0) throw new Error("Cannot release occupied or uncertain stock");
    const journal = this.journals.get(unit.unitId);
    journal.records = journal.records.filter((r) => r.key !== key2);
    this.save(unit);
    this.bindings.delete(key2);
  }
  isStallEmpty(stallId) {
    this.load();
    const units2 = this.units.filter((u) => u.stallId === stallId);
    if (units2.length !== 3) throw new Error("Unknown stall storage domain");
    for (const unit of units2) {
      if (this.journals.get(unit.unitId).records.length) return false;
      const c = this.getContainer(unit);
      for (let slot = 0; slot < 54; slot++) if (c.getItem(slot) !== void 0) return false;
    }
    return true;
  }
  has(key2) {
    return this.peek(key2) !== void 0;
  }
  cloneItem(item2) {
    return this.clone(item2);
  }
};

// source/server-addons/economy/src/runtime/bank_storage.ts
var KEY2 = "bedrock_econ:bank_storage_registry";
var absolute = (origin, point) => ({ x: origin.x + point.x, y: origin.y + point.y, z: origin.z + point.z });
var coord2 = (p) => `${p.x},${p.y},${p.z}`;
function registryChecksum(reg) {
  const { checksum: _, ...value } = reg;
  return computeChecksum3(JSON.stringify(value));
}
function validPoint(p) {
  return !!p && [p.x, p.y, p.z].every(Number.isSafeInteger);
}
function validateUnits(units2, capacity = 20) {
  if (![20, 40].includes(capacity) || !Array.isArray(units2) || units2.length !== capacity * 3) throw new Error(`Exactly three storage units per ${capacity} stalls required`);
  const seen = /* @__PURE__ */ new Set();
  const owners = /* @__PURE__ */ new Map();
  const ids = /* @__PURE__ */ new Set();
  const counts = /* @__PURE__ */ new Map();
  for (const unit of units2) {
    if (!unit || typeof unit.unitId !== "string" || !unit.unitId || unit.unitId.length > 128 || typeof unit.stallId !== "string" || !unit.stallId || unit.stallId.length > 128 || ids.has(unit.unitId)) throw new Error("Invalid or duplicate storage unit");
    ids.add(unit.unitId);
    counts.set(unit.stallId, (counts.get(unit.stallId) ?? 0) + 1);
    for (const p of [unit.a, unit.b]) {
      if (!validPoint(p) || seen.has(coord2(p))) throw new Error("Duplicate or invalid chest coordinates");
      if (p.y < 6 || p.y > 29 || p.x < 1 || p.x > 31 || p.z < 1 || p.z > 35) throw new Error("Storage coordinates must remain inside the upstairs bank");
      seen.add(coord2(p));
      owners.set(coord2(p), unit.unitId);
    }
    const adjacent = unit.a.y === unit.b.y && Math.abs(unit.a.x - unit.b.x) + Math.abs(unit.a.z - unit.b.z) === 1;
    if (!adjacent || ![2, 3, 4, 5].includes(unit.facing) || (unit.facing < 4 ? unit.a.z !== unit.b.z : unit.a.x !== unit.b.x)) throw new Error("Invalid chest pairing");
    const front = unit.facing === 2 ? { x: 0, z: -1 } : unit.facing === 3 ? { x: 0, z: 1 } : unit.facing === 4 ? { x: -1, z: 0 } : { x: 1, z: 0 };
    if (!validPoint(unit.approach) || ![unit.a, unit.b].some((p) => unit.approach.x === p.x + front.x && unit.approach.y === p.y && unit.approach.z === p.z + front.z)) throw new Error("Storage approach must face its pair");
  }
  if (counts.size !== capacity || [...counts.values()].some((n) => n !== 3)) throw new Error(`Three units per ${capacity} stalls required`);
  for (const unit of units2) {
    if (seen.has(coord2(unit.approach))) throw new Error("Storage blocks another unit approach");
    for (const rel of [unit.a, unit.b]) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const owner = owners.get(coord2({ x: rel.x + dx, y: rel.y, z: rel.z + dz }));
      if (owner !== void 0 && owner !== unit.unitId) throw new Error("Registered storage pairs must have a gap");
    }
  }
}
var expectedColumns;
function validateExpected(reg, pairs) {
  if (reg.columnRegistryHash) {
    const setup = readColumnSetup({ origin: reg.origin, dimension: reg.dimension });
    const market = JSON.stringify(reg), columns = JSON.stringify(setup);
    if (expectedColumns?.market === market && expectedColumns.columns === columns) return;
    if (setup.phase !== "READY" || setup.bankId !== reg.bankId || computeChecksum3(columns) !== reg.columnRegistryHash || JSON.stringify(reg.units) !== JSON.stringify(columnMarketPairs(reg.origin, setup))) throw new Error("Player column registry changed");
    expectedColumns = { market, columns };
    return;
  }
  if (!pairs) return;
  validateUnits(pairs);
  if (reg.layoutHash !== computeChecksum3(JSON.stringify(pairs))) throw new Error("Bank registry layout version mismatch");
  for (const unit of reg.units) {
    const expected = pairs.find((p) => p.unitId === unit.unitId);
    if (!expected || expected.stallId !== unit.stallId || expected.facing !== unit.facing) throw new Error("Storage unit ownership or facing differs from the authoritative layout");
  }
}
function validateMarketRegistry(reg) {
  if (!reg || reg.version !== 1 || typeof reg.bankId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(reg.bankId) || reg.dimension !== "minecraft:overworld" || !validPoint(reg.origin) || typeof reg.layoutHash !== "string" || !reg.layoutHash || !["BUILDING", "READY"].includes(reg.phase) || !Array.isArray(reg.units)) throw new Error("Invalid bank registry schema");
  if (reg.checksum !== registryChecksum(reg)) throw new Error("Bank registry checksum mismatch");
  validateUnits(reg.units, reg.capacity ?? 20);
  if (reg.units.some((u) => !["PLANNED", "BUILDING", "READY"].includes(u.phase)) || reg.phase === "READY" && reg.units.some((u) => u.phase !== "READY")) throw new Error("Invalid storage readiness phases");
}
function parsedRegistry(state2) {
  const reg = readNativeRegistry(KEY2, validateMarketRegistry);
  if (reg === void 0) return;
  if (state2 && (reg.dimension !== state2.dimension || coord2(reg.origin) !== coord2(state2.origin))) throw Error("Bank registry location mismatch");
  return reg;
}
function readStorageRegistry(state2, pairs) {
  const reg = parsedRegistry(state2);
  if (reg) validateExpected(reg, pairs);
  return reg;
}
function columnMarketPairs(origin, registry) {
  const relative = (p) => ({ x: p.x - origin.x, y: p.y - origin.y, z: p.z - origin.z });
  return registry.columns.flatMap((column) => column.units.filter((unit) => unit.role !== "job").map((unit) => {
    const front = unit.facing === 2 ? { x: 0, z: -1 } : unit.facing === 3 ? { x: 0, z: 1 } : unit.facing === 4 ? { x: -1, z: 0 } : { x: 1, z: 0 };
    const a = relative(unit.a), b = relative(unit.b);
    return { unitId: unit.unitId, stallId: column.stallId, a, b, facing: unit.facing, approach: { x: a.x + front.x, y: a.y, z: a.z + front.z }, phase: "READY" };
  }));
}
function containerAt(dim, p) {
  const block = dim.getBlock(p);
  if (!block || block.typeId !== "minecraft:chest") throw new Error(`Native chest unavailable at ${coord2(p)}`);
  const c = block.getComponent("inventory")?.container;
  if (!c || c.size !== 54) throw new Error(`Chest at ${coord2(p)} is not a joined54-slot pair`);
  return c;
}
function pairContainer(reg, unit) {
  const dim = world6.getDimension(reg.dimension);
  const a = absolute(reg.origin, unit.a), b = absolute(reg.origin, unit.b);
  const approach = absolute(reg.origin, unit.approach);
  if (!dim.getBlock(approach)?.isAir || !dim.getBlock({ ...approach, y: approach.y + 1 })?.isAir) throw new Error("Storage approach is obstructed or unsupported");
  let standingY = approach.y;
  while (standingY > approach.y - 3 && dim.getBlock({ ...approach, y: standingY - 1 })?.isAir) standingY--;
  if (!dim.getBlock({ ...approach, y: standingY - 1 })?.isSolid) throw new Error("Storage approach is obstructed or unsupported");
  if (standingY !== approach.y && !reg.columnRegistryHash) throw new Error("Raised chest access requires a verified grouped column registry");
  for (const p of [a, b]) {
    const above = dim.getBlock({ ...p, y: p.y + 1 }), below = dim.getBlock({ ...p, y: p.y - 1 });
    const stackedAbove = !!reg.columnRegistryHash && above?.typeId === "minecraft:chest";
    const stackedBelow = !!reg.columnRegistryHash && below?.typeId === "minecraft:chest";
    if (!above?.isAir && !stackedAbove || !below?.isSolid && !stackedBelow) throw new Error("Storage support or lid clearance changed");
    const block = dim.getBlock(p);
    if (block?.permutation.getState("facing_direction") !== unit.facing) throw new Error("Storage chest facing changed");
    containerAt(dim, p);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const other = { x: p.x + dx, y: p.y, z: p.z + dz };
      if (coord2(other) === coord2(a) || coord2(other) === coord2(b)) continue;
      const n = dim.getBlock(other);
      if (!n) throw new Error("Storage neighbour unloaded");
      if (n.typeId === "minecraft:chest") throw new Error("Unexpected adjacent chest; pair identity uncertain");
    }
  }
  return containerAt(dim, a);
}
function storageReady(state2, pairs) {
  try {
    const reg = readStorageRegistry(state2, pairs);
    return !!reg && reg.phase === "READY" && reg.units.every((u) => u.phase === "READY" && pairContainer(reg, u).size === 54);
  } catch (_) {
    return false;
  }
}
function preflightUnit(reg, unit) {
  const dim = world6.getDimension(reg.dimension);
  const approach = absolute(reg.origin, unit.approach);
  if (!dim.getBlock(approach)?.isAir || !dim.getBlock({ ...approach, y: approach.y + 1 })?.isAir || !dim.getBlock({ ...approach, y: approach.y - 1 })?.isSolid) throw new Error("Storage approach is obstructed or unsupported");
  for (const rel of [unit.a, unit.b]) {
    const p = absolute(reg.origin, rel), block = dim.getBlock(p), above = dim.getBlock({ ...p, y: p.y + 1 }), below = dim.getBlock({ ...p, y: p.y - 1 });
    if (rel.y < 6 || rel.x < 1 || rel.x > 31 || rel.z < 1 || rel.z > 35 || rel.y > 29 || !block?.isAir || !above?.isAir || !below?.isSolid) throw new Error(`Storage needs clear supported upstairs space at ${coord2(p)}`);
    for (const other of reg.units) if (other.unitId !== unit.unitId) {
      for (const q of [other.a, other.b]) if (q.y === rel.y && Math.abs(q.x - rel.x) + Math.abs(q.z - rel.z) <= 1) throw new Error("Registered storage pairs must have a gap");
    }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = dim.getBlock({ x: p.x + dx, y: p.y, z: p.z + dz });
      if (!n) throw new Error("Storage neighbour unloaded");
      if (n.typeId === "minecraft:chest") throw new Error("Existing adjacent chest prevents safe pairing");
    }
  }
}
function proposedRegistry(state2, pairs) {
  if (state2.dimension !== "minecraft:overworld" || !validPoint(state2.origin)) throw new Error("Storage requires an integer Overworld bank origin");
  validateUnits(pairs);
  return { version: 1, bankId: `bank-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`, dimension: state2.dimension, origin: { ...state2.origin }, layoutHash: computeChecksum3(JSON.stringify(pairs)), phase: "BUILDING", units: pairs.map((p) => ({ ...p, a: { ...p.a }, b: { ...p.b }, approach: { ...p.approach }, phase: "PLANNED" })) };
}
function registryForBuild(state2, pairs) {
  return readStorageRegistry(state2, pairs) ?? proposedRegistry(state2, pairs);
}
function preflightStorageConstruction(state2, pairs) {
  const reg = registryForBuild(state2, pairs);
  if (reg.units.some((u) => u.phase === "BUILDING")) throw new Error("Interrupted storage build held for inspection; no automatic retry");
  for (const unit of reg.units) {
    if (unit.phase === "PLANNED") preflightUnit(reg, unit);
    else pairContainer(reg, unit);
  }
}
var BankChestEscrow = class {
  constructor(store, state2, expectedPairs, deliveryInventory) {
    this.store = store;
    this.state = state2;
    this.expectedPairs = expectedPairs;
    this.deliveryInventory = deliveryInventory;
  }
  cached;
  bankId;
  registryStamp;
  active() {
    const state2 = this.state();
    if (!state2) throw new Error("Bank registration required");
    const reg = readStorageRegistry(state2, this.expectedPairs);
    if (!reg || reg.phase !== "READY") throw new Error("Registered upstairs storage is not ready; legacy stock requires migration");
    if (this.bankId !== reg.bankId || this.registryStamp !== reg.checksum) {
      this.cached = new RegisteredStorage(this.store, reg.bankId, reg.units, (u) => {
        const latestState = this.state();
        if (!latestState) throw new Error("Bank registration disappeared");
        const current2 = readStorageRegistry(latestState, this.expectedPairs);
        if (!current2 || current2.bankId !== reg.bankId || current2.phase !== "READY") throw new Error("Bank registry changed");
        const unit = current2.units.find((p) => p.unitId === u.unitId && p.stallId === u.stallId && p.phase === "READY");
        if (!unit) throw new Error("Storage unit identity changed");
        return pairContainer(current2, unit);
      }, (item2) => item2.clone(), itemFingerprint);
      this.bankId = reg.bankId;
      this.registryStamp = reg.checksum;
    }
    return this.cached;
  }
  prepareNativeDelivery(key2, account2) {
    if (!this.deliveryInventory) throw Error("Native recipient binding is unavailable");
    const target = this.deliveryInventory(account2);
    const guard = () => {
      const current2 = this.deliveryInventory(account2);
      if (current2.playerId !== target.playerId) throw Error("Native recipient session changed");
    };
    return this.active().prepareNativeTransfer(key2, target.container, { identity: (item2) => {
      const unit = item2.clone();
      unit.amount = 1;
      return displaySampleIdentity(unit);
    }, amount: (item2) => item2.amount }, guard);
  }
  reserve(key2, stall) {
    this.active().reserve(key2, stall);
  }
  loanItems = { amount: (item2) => item2.amount, withAmount: (item2, count2) => {
    const copy = item2.clone();
    copy.amount = count2;
    return copy;
  }, identity: (item2) => {
    const unit = item2.clone();
    unit.amount = 1;
    return displaySampleIdentity(unit);
  } };
  stockLoans(stall) {
    return this.active().stockLoans(stall);
  }
  stockReady(stall) {
    return this.active().stockReady(stall);
  }
  borrowStockUnit(key2, buffer, id2) {
    return this.active().borrowStockUnit(key2, buffer, id2, this.loanItems);
  }
  reconcileStockBorrow(key2, id2) {
    return this.active().reconcileStockBorrow(key2, id2);
  }
  returnStockUnit(key2, id2) {
    this.active().returnStockUnit(key2, id2, this.loanItems);
  }
  reconcileStockReturn(key2, id2) {
    this.active().returnStockUnit(key2, id2, this.loanItems);
  }
  reserveDisplayBuffers(stall, count2 = 6) {
    return this.active().reserveDisplayBuffers(stall, count2);
  }
  inspectDisplay(key2) {
    return this.active().inspectDisplay(key2);
  }
  moveDisplayOut(key2, target, slot) {
    this.active().moveDisplayOut(key2, target, slot);
  }
  moveDisplayIn(key2, source, slot) {
    this.active().moveDisplayIn(key2, source, slot);
  }
  reconcileDisplayMove(key2, other, slot, fingerprint2) {
    return this.active().reconcileDisplayMove(key2, other, slot, fingerprint2);
  }
  replaceOwned(key2, fingerprint2, item2) {
    this.active().replaceOwned(key2, fingerprint2, item2);
  }
  owns(key2, stall) {
    return this.active().owns(key2, stall);
  }
  hasFreeSlot(stall) {
    return this.active().hasFreeSlot(stall);
  }
  release(key2) {
    this.active().release(key2);
  }
  deposit(key2, item2) {
    this.active().deposit(key2, item2);
  }
  withdraw(key2) {
    return this.active().withdraw(key2);
  }
  peek(key2) {
    return this.active().peek(key2);
  }
  has(key2) {
    return this.active().has(key2);
  }
  isStallEmpty(stall) {
    return this.active().isStallEmpty(stall);
  }
  cloneItem(item2) {
    return item2.clone();
  }
};

// source/server-addons/economy/src/runtime/shelf_workspace.ts
var SHELF_WORKSPACE = { "version": 1, "templateSha256": "5485c52236f2f4f0a48471539e24ed97a400f2f7652ef1b739bffcab57eb5f84", "shelf": { "x": 18, "y": 24, "z": 21 }, "input": { "x": 18, "y": 25, "z": 21 } };

// source/server-addons/economy/src/core/restock_engine.ts
var INDEX = "restock:index";
var BUFFER_INDEX = "restock:buffers";
var AutomaticRestock = class {
  constructor(gateway, custody, catalogQualified = () => false) {
    this.gateway = gateway;
    this.custody = custody;
    this.catalogQualified = catalogQualified;
  }
  templates() {
    return this.records(INDEX).map((t) => {
      if (!t || typeof t.owner !== "string" || typeof t.stallId !== "string" || typeof t.currentLotId !== "string" || !t.identity || typeof t.ordinary !== "boolean" || !Number.isSafeInteger(t.count) || t.count < 1 || !Number.isSafeInteger(t.priceCoins) || t.priceCoins < 1 || !Number.isSafeInteger(t.generation) || t.generation < 0 || !Number.isSafeInteger(t.revision) || t.revision < 1 || !Number.isSafeInteger(t.completedRestockedSales) || t.completedRestockedSales < 0 || typeof t.enabled !== "boolean" || !["READY", "INTENT", "HELD"].includes(t.status)) throw Error("Invalid restock template");
      if (t.catalog) {
        validateListingCatalog(t.catalog, t.priceCoins);
        if (t.catalog.stock.length || !Array.isArray(t.componentOrdinary) || t.componentOrdinary.length !== t.catalog.components.length || t.componentOrdinary.some((value) => typeof value !== "boolean") || t.catalog.components.reduce((sum, c) => sum + c.quantity, 0) !== t.count) throw Error("Invalid composite restock template");
      }
      return t;
    });
  }
  buffers() {
    return this.records(BUFFER_INDEX).map((b) => {
      if (!b || !b.key || !b.owner || !b.stallId || !b.identity || !b.fingerprint || typeof b.ordinary !== "boolean" || !Number.isSafeInteger(b.count) || b.count < 0 || !["INTENT", "STORED", "RESERVED", "HELD", "CONSUMED"].includes(b.status) || b.status === "STORED" && b.count === 0) throw Error("Invalid restock buffer");
      return b;
    });
  }
  records(index3) {
    const ids = this.gateway.read(index3)?.ids ?? [];
    if (!Array.isArray(ids) || ids.length > 2e3 || new Set(ids).size !== ids.length) throw Error("Invalid restock index");
    return ids.map((id2) => {
      if (typeof id2 !== "string" || !id2.startsWith(index3 === INDEX ? "restock:template:" : "restock:buffer:")) throw Error("Invalid restock record identity");
      const value = this.gateway.read(id2);
      if (!value || (index3 === INDEX ? value.id : value.key) !== id2) throw Error("Missing or mismatched restock record");
      return value;
    });
  }
  create(owner, lotId, sequence, now2) {
    const lot = this.gateway.engine.getLedger().lots.get(lotId);
    if (lot && !this.gateway.engine.isStallCustodyReady(lot.stallId)) throw Error("Recall listing shelf originals before creating a restock template");
    if (!lot || lot.sellerAccountId !== owner || lot.status !== "ACTIVE") throw Error("Choose one of your active listings as the exact restock template");
    if (lot.catalog && (this.catalogQualified() !== true || !this.custody.prepareCatalogRestock)) throw Error("Composite restocking is awaiting qualification");
    const shop = this.gateway.engine.getLedger().stalls.get(lot.stallId);
    if (!shop || shop.status !== "ACTIVE" || shop.ownerAccountId !== owner || lot.catalog && (lot.catalog.kind === "PACK" || lot.catalog.components.length > 1 || lot.catalog.offers.length) && (shop.tier ?? 5) !== 20) throw Error("Active shop ownership or pack entitlement changed");
    const description = this.custody.describeListing(lot), id2 = `restock:template:${owner}:${sequence}`;
    if (!description.identity) throw Error("Item identity cannot be verified");
    this.gateway.transact({ issuer: `restock_create:${owner}`, sequence, body: { lotId, revision: lot.revision }, now: now2 }, (draft) => {
      draft.account(owner);
      const current2 = draft.lots.get(lotId), templates = this.templates();
      if (!current2 || current2.revision !== lot.revision || current2.status !== "ACTIVE" || current2.sellerAccountId !== owner) throw Error("Listing changed");
      if (templates.some((t) => t.currentLotId === lotId)) throw Error("This listing already has a restock template");
      if (templates.filter((t) => t.stallId === lot.stallId).length >= 20) throw Error("Maximum twenty restock templates per stall");
      const template = { ...description.catalog ? { catalog: { ...description.catalog, stock: [] }, componentOrdinary: description.componentOrdinary } : {}, id: id2, owner, stallId: lot.stallId, currentLotId: lotId, identity: description.identity, ordinary: description.ordinary, count: lot.count, priceCoins: lot.priceCoins, preview: { ...lot.itemPreview, amount: lot.count }, revision: 1, generation: 0, enabled: true, status: "READY", completedRestockedSales: 0 };
      draft.state(id2, template);
      draft.state(INDEX, { ids: [...templates.map((t) => t.id), id2] });
      return { id: id2 };
    });
    const saved = this.templates().find((template) => template.id === id2);
    if (!saved) throw Error("Committed restock template is unavailable");
    return saved;
  }
  setEnabled(owner, id2, revision, enabled, sequence, now2) {
    this.gateway.transact({ issuer: `restock_toggle:${owner}`, sequence, body: { id: id2, revision, enabled }, now: now2 }, (draft) => {
      draft.account(owner);
      const template = draft.data(id2);
      if (!template || template.owner !== owner || template.revision !== revision || template.status !== "READY") throw Error("Restock template changed or is held");
      template.enabled = enabled;
      template.revision++;
      draft.state(id2, template);
      return { enabled };
    });
  }
  addBuffer(owner, id2, item2, count2, sequence, now2, approveSpecial = false) {
    const template = this.templates().find((t) => t.id === id2 && t.owner === owner);
    if (!template) throw Error("Restock template unavailable");
    const shop = this.gateway.engine.getLedger().stalls.get(template.stallId);
    if (!shop || shop.ownerAccountId !== owner || shop.status !== "ACTIVE" || template.catalog && (template.catalog.kind === "PACK" || template.catalog.components.length > 1 || template.catalog.offers.length) && (shop.tier ?? 5) !== 20) throw Error("Active shop ownership or pack entitlement changed");
    const key2 = `restock:buffer:${owner}:${sequence}`;
    if (this.gateway.read(key2)) throw Error("Buffer request was already submitted; inspect its saved status instead of adding again");
    const prepared = this.custody.prepareBuffer(owner, key2, item2, count2, template), buffer = prepared.buffer;
    if (!prepared.plan.manifest || prepared.plan.manifest.length > 12e3) throw Error("Buffer native evidence unavailable or too large");
    if (template.catalog && this.catalogQualified() !== true) throw Error("Composite restocking is awaiting qualification");
    const component = template.catalog?.components.findIndex((c) => c.identity === buffer.identity), ordinary = template.catalog ? component !== void 0 && component >= 0 ? template.componentOrdinary[component] : void 0 : template.ordinary;
    if (buffer.key !== key2 || buffer.owner !== owner || buffer.stallId !== template.stallId || (template.catalog ? ordinary === void 0 : buffer.identity !== template.identity)) throw Error("Buffer item does not match the chosen template");
    if (!Number.isSafeInteger(buffer.count) || buffer.count < 1 || !buffer.fingerprint || buffer.ordinary !== ordinary) throw Error("Buffer item does not match the chosen template");
    if (!ordinary && !approveSpecial) throw Error("Explicitly approve this individual special item for the template queue");
    if (!ordinary && !template.catalog && (buffer.count !== 1 || template.count !== 1)) throw Error("Special-item queues approve one individual item at a time");
    this.gateway.transact({ issuer: `restock_buffer:${owner}`, sequence, body: { id: id2, count: count2, approveSpecial }, now: now2 }, (draft) => {
      draft.account(owner);
      const buffers = this.buffers();
      if (buffers.length >= 2e3) throw Error("Buffer history capacity reached; operator review required");
      draft.state(key2, { ...buffer, approvedTemplate: ordinary ? void 0 : id2, manifest: prepared.plan.manifest, status: "INTENT" });
      draft.state(BUFFER_INDEX, { ids: [...buffers.map((b) => b.key), key2] });
      return { intent: true };
    });
    let outcome = "AMBIGUOUS";
    try {
      outcome = prepared.plan.execute();
    } catch {
    }
    this.gateway.transact({ issuer: `restock_buffer_ack:${key2}`, sequence: 1, body: { outcome }, now: now2 }, (draft) => {
      const current2 = draft.data(key2);
      if (!current2 || current2.status !== "INTENT") throw Error("Buffer custody intent changed");
      current2.status = outcome === "COMPLETE" ? "STORED" : outcome === "NO_EFFECT" ? "CONSUMED" : "HELD";
      if (outcome === "NO_EFFECT") current2.count = 0;
      draft.state(key2, current2);
      return { status: current2.status };
    });
    if (outcome !== "COMPLETE") throw Error(outcome === "NO_EFFECT" ? "No stock was deposited" : "Buffer transfer held for operator inspection; do not retry");
  }
  returnBuffer(owner, key2, sequence, now2) {
    const buffer = this.buffers().find((b) => b.key === key2 && b.owner === owner);
    if (!buffer || buffer.status !== "STORED") throw Error("Buffer is unavailable or held in another transfer");
    if (!this.custody.prepareReturn) throw Error("Native buffer return is unavailable");
    const plan = this.custody.prepareReturn(buffer);
    if (!plan.manifest || plan.manifest.length > 12e3) throw Error("Buffer return evidence unavailable");
    this.gateway.transact({ issuer: `restock_return:${owner}`, sequence, body: { key: key2, fingerprint: buffer.fingerprint }, now: now2 }, (draft) => {
      draft.account(owner);
      const current2 = draft.data(key2);
      if (!current2 || current2.status !== "STORED" || current2.fingerprint !== buffer.fingerprint) throw Error("Buffer changed");
      current2.status = "RESERVED";
      current2.manifest = plan.manifest;
      draft.state(key2, current2);
      return { intent: true };
    });
    let outcome = "AMBIGUOUS";
    try {
      outcome = plan.execute();
    } catch {
    }
    const issuer = `restock_return_ack:${key2}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { outcome }, now: now2 }, (draft) => {
      const current2 = draft.data(key2);
      if (!current2 || current2.status !== "RESERVED" || current2.manifest !== plan.manifest) throw Error("Buffer return intent changed");
      current2.status = outcome === "COMPLETE" ? "CONSUMED" : outcome === "NO_EFFECT" ? "STORED" : "HELD";
      if (outcome === "COMPLETE") current2.count = 0;
      draft.state(key2, current2);
      return { status: current2.status };
    });
    if (outcome !== "COMPLETE") throw Error(outcome === "NO_EFFECT" ? "Nothing returned; inventory or stock changed" : "Buffer return held for operator inspection; do not retry");
    const drained = this.gateway.engine.reconcileDrainedStorage();
    if (!drained.ok) throw Error(drained.error.message);
  }
  reprice(owner, id2, revision, lotRevision, price, sequence, now2) {
    const guardedTemplate = this.templates().find((row) => row.id === id2);
    if (guardedTemplate && !this.gateway.engine.isStallCustodyReady(guardedTemplate.stallId)) throw Error("Recall listing shelf originals before repricing");
    const config = this.gateway.engine.getConfig();
    if (!Number.isSafeInteger(price) || price < config.minPriceCoins || price > config.maxPriceCoins) throw Error("Invalid restock price");
    this.gateway.transact({ issuer: `restock_price:${owner}`, sequence, body: { id: id2, revision, lotRevision, price }, now: now2 }, (draft) => {
      draft.account(owner);
      const current2 = draft.data(id2);
      if (!current2 || current2.owner !== owner || current2.revision !== revision || current2.status !== "READY") throw Error("Restock template changed");
      const lot = draft.lots.get(current2.currentLotId);
      if (!lot || lot.revision !== lotRevision || lot.status !== "ACTIVE" || lot.sellerAccountId !== owner) throw Error("Listing changed");
      if (lot.catalog) validateQuantityOffers(price, lot.catalog.offers);
      lot.priceCoins = price;
      lot.revision++;
      lot.updatedAt = now2;
      current2.priceCoins = price;
      current2.revision++;
      draft.state(id2, current2);
      return { price };
    });
  }
  recordCompletedSales(now2) {
    const ledger = this.gateway.engine.getLedger();
    for (const template of this.templates()) {
      if (template.catalog) {
        const cutoff = template.lastCountedCompletionSequence ?? 0, completed = ledger.operations.filter((op) => op.type === "BUY" && op.details.lotId === template.currentLotId && op.details.saleCompleted === true && typeof op.details.restockedCopies === "number" && op.details.restockedCopies > 0).map((op) => ({ op, sequence: op.details.saleReceipt?.completionSequence })).filter((entry) => Number.isSafeInteger(entry.sequence) && entry.sequence > cutoff);
        if (completed.length) {
          const through = Math.max(...completed.map((entry) => entry.sequence)), issuer2 = `restock_sale:${template.id}`;
          this.gateway.transact({ issuer: issuer2, sequence: this.gateway.nextSequence(issuer2), body: { through }, now: now2 }, (draft) => {
            const current2 = draft.data(template.id);
            if (!current2 || current2.currentLotId !== template.currentLotId || (current2.lastCountedCompletionSequence ?? 0) !== cutoff) throw Error("Saved restocked sale progress changed");
            current2.completedRestockedSales += completed.length;
            current2.lastCountedCompletionSequence = through;
            current2.revision++;
            draft.state(current2.id, current2);
            return { completed: completed.length };
          });
        }
        continue;
      }
      if (template.generation < 1 || template.lastCountedLotId === template.currentLotId) continue;
      const lot = ledger.lots.get(template.currentLotId);
      if (lot?.status !== "SOLD" || !ledger.operations.some((op) => op.type === "BUY" && op.details.lotId === lot.lotId && op.details.saleCompleted === true)) continue;
      const issuer = `restock_sale:${template.id}`;
      this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { lotId: lot.lotId }, now: now2 }, (draft) => {
        const current2 = draft.data(template.id);
        if (!current2 || current2.currentLotId !== lot.lotId) throw Error("Restocked sale changed");
        if (current2.lastCountedLotId !== lot.lotId) {
          current2.completedRestockedSales++;
          current2.lastCountedLotId = lot.lotId;
          current2.revision++;
          draft.state(current2.id, current2);
        }
        return { completed: true };
      });
    }
  }
  refillCatalog(template, lot, now2) {
    if (!this.catalogQualified() || !this.custody.prepareCatalogRestock || !template.catalog || !lot.catalog) return false;
    const stall = this.gateway.engine.getLedger().stalls.get(template.stallId);
    if (!stall || stall.status !== "ACTIVE" || stall.ownerAccountId !== template.owner || !["ACTIVE", "SOLD"].includes(lot.status) || lot.catalog.stock.length >= 16) return false;
    if ((lot.catalog.kind === "PACK" || lot.catalog.components.length > 1 || lot.catalog.offers.length) && (stall.tier ?? 5) !== 20) return false;
    if (JSON.stringify(lot.catalog.components) !== JSON.stringify(template.catalog.components)) throw Error("Listing component identity changed; review its restock template");
    if (this.gateway.engine.getLedger().operations.some((op) => op.type === "BUY" && op.details.lotId === lot.lotId && op.details.saleCompleted !== true)) return false;
    const limit = Math.min(stall.tier ?? 5, this.gateway.engine.getConfig().maxLotsPerStall);
    if (lot.status === "SOLD" && stall.lotIds.filter((id2) => this.gateway.engine.getLedger().lots.get(id2)?.status === "ACTIVE").length >= limit) return false;
    const buffers = this.buffers().filter((b) => b.owner === template.owner && b.stallId === template.stallId && b.status === "STORED" && template.catalog.components.some((component, index3) => component.identity === b.identity && b.ordinary === template.componentOrdinary[index3] && (b.ordinary || b.approvedTemplate === template.id)));
    const demand = /* @__PURE__ */ new Map();
    for (const component of template.catalog.components) demand.set(component.identity, (demand.get(component.identity) ?? 0) + component.quantity);
    if ([...demand].some(([identity2, count2]) => buffers.filter((b) => b.identity === identity2).reduce((sum, b) => sum + b.count, 0) < count2)) return false;
    const copyId = `restock_${template.id.replace(/:/g, "_")}_${template.generation + 1}`, prepared = this.custody.prepareCatalogRestock({ ...template, priceCoins: lot.priceCoins, catalog: { ...template.catalog, offers: lot.catalog.offers } }, buffers, copyId), remaining = new Map(prepared.remaining.map((b) => [b.key, b]));
    if (!prepared.plan.manifest || prepared.plan.manifest.length > 12e3 || prepared.copy.copyId !== copyId || remaining.size !== prepared.remaining.length) throw Error("Invalid complete-pack native manifest");
    validateListingCatalog({ ...lot.catalog, stock: [...lot.catalog.stock, prepared.copy] }, lot.priceCoins);
    for (const [key2, remainder] of remaining) {
      const original = buffers.find((b) => b.key === key2);
      if (!original || !Number.isSafeInteger(remainder.count) || remainder.count < 0 || remainder.count > original.count || !remainder.fingerprint) throw Error("Invalid composite buffer evidence");
    }
    for (const [identity2, count2] of demand) {
      const consumed = buffers.filter((b) => b.identity === identity2).reduce((sum, b) => sum + b.count - (remaining.get(b.key)?.count ?? b.count), 0);
      if (consumed !== count2) throw Error("Restocking must consume every exact component quantity");
    }
    const issuer = `restock_refill:${template.id}`, sequence = this.gateway.nextSequence(issuer);
    this.gateway.transact({ issuer, sequence, body: { revision: template.revision, lotId: lot.lotId, copyId }, now: now2 }, (draft) => {
      draft.account(template.owner);
      const current2 = draft.data(template.id), target = draft.lots.get(lot.lotId), shop = draft.stalls.get(template.stallId);
      if (!current2 || current2.status !== "READY" || current2.revision !== template.revision || target?.revision !== lot.revision || !shop || shop.ownerAccountId !== template.owner || shop.status !== "ACTIVE" || !target.catalog || target.catalog.stock.length >= 16) throw Error("Composite restock confirmation changed");
      for (const [key2] of remaining) {
        const buffer = draft.data(key2), original = buffers.find((b) => b.key === key2);
        if (!buffer || buffer.status !== "STORED" || buffer.count !== original.count || buffer.fingerprint !== original.fingerprint) throw Error("Component buffer changed");
        buffer.status = "RESERVED";
        draft.state(key2, buffer);
      }
      current2.status = "INTENT";
      current2.manifest = prepared.plan.manifest;
      current2.revision++;
      draft.state(current2.id, current2);
      return { intent: true };
    });
    let outcome = "AMBIGUOUS";
    try {
      outcome = prepared.plan.execute();
    } catch {
    }
    this.gateway.transact({ issuer, sequence: sequence + 1, body: { outcome, copyId }, now: now2 }, (draft) => {
      const current2 = draft.data(template.id), target = draft.lots.get(lot.lotId), shop = draft.stalls.get(template.stallId);
      if (!current2 || current2.status !== "INTENT" || current2.manifest !== prepared.plan.manifest || !target?.catalog || !shop || shop.ownerAccountId !== template.owner || shop.status !== "ACTIVE" || target.revision !== lot.revision) throw Error("Saved composite restock intent changed");
      for (const [key2, remainder] of remaining) {
        const buffer = draft.data(key2);
        if (!buffer || buffer.status !== "RESERVED") throw Error("Reserved component buffer changed");
        if (outcome === "COMPLETE") {
          buffer.count = remainder.count;
          buffer.fingerprint = remainder.fingerprint;
          buffer.status = buffer.count ? "STORED" : "CONSUMED";
        } else buffer.status = outcome === "NO_EFFECT" ? "STORED" : "HELD";
        draft.state(key2, buffer);
      }
      if (outcome === "COMPLETE") {
        target.catalog.stock.push(prepared.copy);
        target.status = "ACTIVE";
        target.revision++;
        target.updatedAt = now2;
        validateListingCatalog(target.catalog, target.priceCoins);
        current2.generation++;
        current2.priceCoins = target.priceCoins;
        current2.catalog = { ...target.catalog, stock: [] };
        draft.lots.set(target.lotId, { ...target, escrowSlotKey: target.catalog.stock[0].escrowSlotKeys[0] });
        shop.revision++;
        shop.updatedAt = now2;
      }
      current2.status = outcome === "AMBIGUOUS" ? "HELD" : "READY";
      current2.revision++;
      draft.state(current2.id, current2);
      return { status: current2.status };
    });
    if (outcome === "AMBIGUOUS") throw Error("Complete-pack transfer held for inspection; no automatic retry");
    return outcome === "COMPLETE";
  }
  refill(id2, now2) {
    const template = this.templates().find((t) => t.id === id2);
    if (template && !this.gateway.engine.isStallCustodyReady(template.stallId)) return false;
    if (!template || !template.enabled || template.status !== "READY") return false;
    const ledger = this.gateway.engine.getLedger(), lot = ledger.lots.get(template.currentLotId), stall = ledger.stalls.get(template.stallId);
    if (lot?.catalog && template.catalog) return this.refillCatalog(template, lot, now2);
    if (!lot || lot.status !== "SOLD" || !stall || stall.status !== "ACTIVE" || stall.ownerAccountId !== template.owner) return false;
    if (!ledger.operations.some((op) => op.type === "BUY" && op.details.lotId === lot.lotId && op.details.saleCompleted === true)) return false;
    const limit = Math.min(stall.tier ?? 5, this.gateway.engine.getConfig().maxLotsPerStall);
    if (stall.lotIds.filter((id3) => ledger.lots.get(id3)?.status === "ACTIVE").length >= limit) return false;
    const buffers = this.buffers().filter((b) => b.owner === template.owner && b.stallId === template.stallId && b.status === "STORED" && b.identity === template.identity && (template.ordinary ? b.ordinary : b.approvedTemplate === template.id));
    if (buffers.reduce((n, b) => n + b.count, 0) < template.count) return false;
    const lotId = `restock_${template.id.replace(/:/g, "_")}_${template.generation + 1}`, destinationKey = `esc_${template.stallId}_${lotId}`;
    const prepared = this.custody.prepareRestock(template, buffers, destinationKey);
    if (!prepared.plan.manifest || prepared.plan.manifest.length > 12e3) throw Error("Restock native evidence unavailable or too large");
    const remaining = new Map(prepared.remaining.map((b) => [b.key, b]));
    if (remaining.size !== prepared.remaining.length || prepared.remaining.some((b) => !buffers.some((original) => original.key === b.key) || !Number.isSafeInteger(b.count) || b.count < 0 || !b.fingerprint)) throw Error("Invalid remaining buffer evidence");
    const before = buffers.reduce((n, b) => n + b.count, 0), after = buffers.reduce((n, b) => n + (remaining.get(b.key)?.count ?? b.count), 0);
    if (prepared.remaining.some((b) => b.count > buffers.find((original) => original.key === b.key).count)) throw Error("A restock plan cannot increase buffer quantities");
    if (before - after !== template.count) throw Error("Native restock plan must consume exactly the seller bundle quantity");
    const issuer = `restock_refill:${id2}`, sequence = this.gateway.nextSequence(issuer);
    this.gateway.transact({ issuer, sequence, body: { revision: template.revision, lotId }, now: now2 }, (draft) => {
      draft.account(template.owner);
      const current2 = draft.data(id2), old = draft.lots.get(template.currentLotId);
      if (!current2 || current2.revision !== template.revision || current2.status !== "READY" || old?.status !== "SOLD") throw Error("Restock state changed");
      for (const key2 of remaining.keys()) {
        const buffer = draft.data(key2), observed = buffers.find((b) => b.key === key2);
        if (!buffer || buffer.status !== "STORED" || buffer.count !== observed.count || buffer.fingerprint !== observed.fingerprint) throw Error("Buffer changed before reservation");
        buffer.status = "RESERVED";
        draft.state(key2, buffer);
      }
      current2.status = "INTENT";
      current2.manifest = prepared.plan.manifest;
      current2.revision++;
      draft.state(id2, current2);
      return { intent: true };
    });
    let outcome = "AMBIGUOUS";
    try {
      outcome = prepared.plan.execute();
    } catch {
    }
    this.gateway.transact({ issuer, sequence: sequence + 1, body: { outcome, lotId }, now: now2 }, (draft) => {
      const current2 = draft.data(id2);
      if (!current2 || current2.status !== "INTENT" || current2.manifest !== prepared.plan.manifest) throw Error("Restock intent changed");
      if (outcome === "COMPLETE") {
        const target = draft.stalls.get(template.stallId);
        if (!target || target.ownerAccountId !== template.owner || target.status !== "ACTIVE") throw Error("Restock stall changed after native transfer");
        for (const [key2, remainder] of remaining) {
          const b = draft.data(key2);
          if (!b || b.status !== "RESERVED") throw Error("Buffer ownership changed");
          b.count = remainder.count;
          b.fingerprint = remainder.fingerprint;
          b.status = b.count ? "STORED" : "CONSUMED";
          draft.state(key2, b);
        }
        draft.lots.set(lotId, { lotId, stallId: template.stallId, sellerAccountId: template.owner, count: template.count, priceCoins: template.priceCoins, itemPreview: template.preview, escrowSlotKey: destinationKey, status: "ACTIVE", revision: 1, createdAt: now2, updatedAt: now2 });
        target.lotIds.push(lotId);
        target.revision++;
        target.updatedAt = now2;
        current2.generation++;
        current2.currentLotId = lotId;
      }
      if (outcome !== "COMPLETE") for (const key2 of remaining.keys()) {
        const buffer = draft.data(key2);
        if (!buffer || buffer.status !== "RESERVED") throw Error("Reserved buffer changed");
        buffer.status = outcome === "AMBIGUOUS" ? "HELD" : "STORED";
        draft.state(key2, buffer);
      }
      current2.status = outcome === "AMBIGUOUS" ? "HELD" : "READY";
      current2.revision++;
      draft.state(id2, current2);
      return { status: current2.status };
    });
    if (outcome === "AMBIGUOUS") throw Error("Restock custody held for inspection; no automatic retry");
    return outcome === "COMPLETE";
  }
};

// source/server-addons/economy/src/runtime/restock_custody.ts
import { ItemStack as ItemStack4 } from "@minecraft/server";
var isOrdinary = (item2) => item2.maxAmount > 1 && item2.isStackableWith(new ItemStack4(item2.typeId, 1));
var NativeRestockCustody = class {
  constructor(escrow, inventory) {
    this.escrow = escrow;
    this.inventory = inventory;
  }
  describeListing(lot) {
    if (lot.catalog) {
      validateListingCatalog(lot.catalog, lot.priceCoins);
      const copy = lot.catalog.stock[0];
      if (!copy) throw Error("Choose an active complete pack as the restock template");
      const componentOrdinary = lot.catalog.components.map((component, index3) => {
        const key2 = copy.escrowSlotKeys[index3], item3 = this.escrow.peek(key2), actual = item3 && this.inventory.describeExactItem(item3);
        if (!item3 || !actual || !this.escrow.owns(key2, lot.stallId) || actual.identity !== component.identity || actual.count !== component.quantity) throw Error("Exact pack stock changed");
        return isOrdinary(item3);
      });
      return { identity: "pack:" + computeChecksum3(JSON.stringify(lot.catalog.components.map((c) => ({ identity: c.identity, quantity: c.quantity })))), ordinary: componentOrdinary.every(Boolean), catalog: JSON.parse(JSON.stringify({ ...lot.catalog, stock: [] })), componentOrdinary };
    }
    if (!this.escrow.owns(lot.escrowSlotKey, lot.stallId)) throw Error("Listing stock ownership is unavailable");
    const item2 = this.escrow.peek(lot.escrowSlotKey);
    if (!item2 || item2.amount !== lot.count) throw Error("Listing stock changed");
    return { identity: itemIdentity(item2), ordinary: isOrdinary(item2) };
  }
  prepareBuffer(owner, key2, item2, count2, template) {
    if (!Number.isSafeInteger(count2) || count2 < 1 || count2 > item2.amount) throw Error("Choose a whole quantity from this inventory stack");
    const support = this.inventory.isSupportedItem(item2);
    if (!support.supported) throw Error(support.reason ?? "Unsupported buffer item");
    if (!this.escrow.hasFreeSlot(template.stallId)) throw new EscrowCapacityError();
    const ordinary = isOrdinary(item2), identity2 = template.catalog ? this.inventory.describeExactItem(item2).identity : itemIdentity(item2);
    const selected = item2.clone();
    selected.amount = count2;
    const fingerprint2 = itemFingerprint(selected);
    return { buffer: { key: key2, owner, stallId: template.stallId, identity: identity2, ordinary, count: count2, fingerprint: fingerprint2 }, plan: { manifest: JSON.stringify({ key: key2, owner, count: count2, fingerprint: fingerprint2 }), execute: () => {
      try {
        this.escrow.reserve(key2, template.stallId);
      } catch (error) {
        if (error instanceof EscrowCapacityError) return "NO_EFFECT";
        throw error;
      }
      const removed = this.inventory.removeItem(owner, (it) => it === item2, count2);
      if (!removed.success || !removed.item) {
        this.escrow.release(key2);
        return "NO_EFFECT";
      }
      this.escrow.deposit(key2, removed.item);
      return itemFingerprint(removed.item) === fingerprint2 ? "COMPLETE" : "AMBIGUOUS";
    } } };
  }
  prepareReturn(buffer) {
    if (!buffer.key.startsWith("restock:buffer:") || !this.escrow.owns(buffer.key, buffer.stallId)) throw Error("Buffer ownership unavailable");
    const item2 = this.escrow.peek(buffer.key);
    if (!item2 || item2.amount !== buffer.count || itemFingerprint(item2) !== buffer.fingerprint) throw Error("Buffer stock changed");
    if (this.inventory.getAvailableCapacity(buffer.owner, item2, item2.amount) < item2.amount) throw Error("Make inventory room for the entire buffer stack before collecting");
    return { manifest: JSON.stringify({ key: buffer.key, fingerprint: buffer.fingerprint, owner: buffer.owner }), execute: () => {
      const actual = this.escrow.peek(buffer.key);
      if (!actual || itemFingerprint(actual) !== buffer.fingerprint || this.inventory.getAvailableCapacity(buffer.owner, actual, actual.amount) < actual.amount) return "NO_EFFECT";
      const removed = this.escrow.withdraw(buffer.key), delivery = this.inventory.addItem(buffer.owner, removed);
      if (!delivery.success || delivery.ambiguous || delivery.overflowCount || delivery.deliveredCount !== removed.amount) return "AMBIGUOUS";
      this.escrow.release(buffer.key);
      return "COMPLETE";
    } };
  }
  prepareCatalogRestock(template, buffers, copyId) {
    const catalog = template.catalog;
    if (!catalog || !template.componentOrdinary) throw Error("Complete component template unavailable");
    validateListingCatalog(catalog, template.priceCoins);
    const sources = /* @__PURE__ */ new Map(), destinations = [], keys = catalog.components.map((_, i) => `esc_${template.stallId}_${copyId}_c${i + 1}`);
    if (!this.escrow.hasFreeSlot(template.stallId)) throw new EscrowCapacityError();
    for (const [index3, component] of catalog.components.entries()) {
      let needed = component.quantity, bundle;
      for (const buffer of buffers) {
        if (!needed) break;
        if (buffer.identity !== component.identity || buffer.ordinary !== template.componentOrdinary[index3] || !buffer.ordinary && buffer.approvedTemplate !== template.id) continue;
        if (!buffer.key.startsWith("restock:buffer:") || buffer.status !== "STORED" || buffer.owner !== template.owner || buffer.stallId !== template.stallId || !this.escrow.owns(buffer.key, template.stallId)) throw Error("Component buffer ownership does not match");
        let source = sources.get(buffer.key);
        if (!source) {
          const item2 = this.escrow.peek(buffer.key), actual = item2 && this.inventory.describeExactItem(item2);
          if (!item2 || !actual || actual.identity !== component.identity || actual.count !== buffer.count || itemFingerprint(item2) !== buffer.fingerprint) throw Error("Exact component buffer changed");
          source = { buffer, item: item2, remaining: item2.amount };
          sources.set(buffer.key, source);
        }
        if (!source.remaining) continue;
        if (bundle && !bundle.isStackableWith(source.item)) continue;
        const take = Math.min(needed, source.remaining);
        needed -= take;
        source.remaining -= take;
        if (!bundle) {
          bundle = source.item.clone();
          bundle.amount = take;
        } else bundle.amount += take;
      }
      if (needed || !bundle || bundle.amount !== component.quantity || bundle.amount > bundle.maxAmount || this.inventory.describeExactItem(bundle).identity !== component.identity) throw Error("A complete exact pack is unavailable; no buffer stock moved");
      destinations.push(bundle);
    }
    const pieces = [...sources.values()].filter((source) => source.remaining !== source.item.amount).map((source) => {
      const remainder = source.remaining ? source.item.clone() : void 0;
      if (remainder) remainder.amount = source.remaining;
      return { ...source, remainder };
    });
    const remaining = pieces.map((piece) => ({ key: piece.buffer.key, count: piece.remaining, fingerprint: piece.remainder ? itemFingerprint(piece.remainder) : piece.buffer.fingerprint }));
    return { copy: { copyId, escrowSlotKeys: keys }, remaining, plan: { manifest: JSON.stringify({ version: 1, copyId, destinations: destinations.map((item2, index3) => ({ key: keys[index3], fingerprint: itemFingerprint(item2) })), buffers: pieces.map((piece) => ({ key: piece.buffer.key, before: piece.buffer.fingerprint, after: piece.remainder ? itemFingerprint(piece.remainder) : null })) }), execute: () => {
      for (const piece of pieces) {
        const actual = this.escrow.peek(piece.buffer.key);
        if (!actual || itemFingerprint(actual) !== piece.buffer.fingerprint || this.inventory.describeExactItem(actual).identity !== piece.buffer.identity) return "NO_EFFECT";
      }
      const reserved = [];
      try {
        for (const key2 of keys) {
          this.escrow.reserve(key2, template.stallId);
          reserved.push(key2);
        }
      } catch (error) {
        if (!(error instanceof EscrowCapacityError)) throw error;
        for (const key2 of reserved) this.escrow.release(key2);
        return "NO_EFFECT";
      }
      for (const piece of pieces) this.escrow.replaceOwned(piece.buffer.key, piece.buffer.fingerprint, piece.remainder);
      for (const [index3, item2] of destinations.entries()) this.escrow.deposit(keys[index3], item2);
      for (const piece of pieces) if (!piece.remainder) this.escrow.release(piece.buffer.key);
      return "COMPLETE";
    } } };
  }
  prepareRestock(template, buffers, destinationKey) {
    if (!this.escrow.hasFreeSlot(template.stallId)) throw new EscrowCapacityError();
    let needed = template.count;
    const pieces = [];
    let bundle;
    for (const buffer of buffers) {
      if (!needed) break;
      if (!buffer.key.startsWith("restock:buffer:") || buffer.owner !== template.owner || buffer.stallId !== template.stallId || !this.escrow.owns(buffer.key, template.stallId)) throw Error("Restock buffer ownership does not match");
      const item2 = this.escrow.peek(buffer.key);
      if (!item2 || item2.amount !== buffer.count || itemFingerprint(item2) !== buffer.fingerprint) throw Error("Restock buffer changed; inspect custody before retrying");
      if (template.ordinary ? !isOrdinary(item2) || itemIdentity(item2) !== template.identity : buffer.approvedTemplate !== template.id || itemIdentity(item2) !== template.identity) throw Error("Restock buffer item identity does not match");
      if (bundle && template.ordinary && !bundle.isStackableWith(item2)) throw Error("Native stack identity differs");
      const taken = Math.min(needed, item2.amount);
      needed -= taken;
      if (!bundle) {
        bundle = item2.clone();
        bundle.amount = taken;
      } else bundle.amount += taken;
      const remainder = item2.amount === taken ? void 0 : item2.clone();
      if (remainder) remainder.amount = item2.amount - taken;
      pieces.push({ buffer, item: item2, remainder });
    }
    if (needed || !bundle || bundle.amount !== template.count || bundle.amount > bundle.maxAmount) throw Error("A complete seller-sized restock bundle is unavailable");
    const prepared = bundle;
    return { remaining: pieces.map((p) => ({ key: p.buffer.key, count: p.remainder?.amount ?? 0, fingerprint: p.remainder ? itemFingerprint(p.remainder) : p.buffer.fingerprint })), plan: {
      manifest: JSON.stringify({ destinationKey, count: template.count, buffers: pieces.map((p) => ({ key: p.buffer.key, before: p.buffer.fingerprint, after: p.remainder ? itemFingerprint(p.remainder) : null })) }),
      execute: () => {
        for (const p of pieces) {
          const item2 = this.escrow.peek(p.buffer.key);
          if (!item2 || itemFingerprint(item2) !== p.buffer.fingerprint) return "NO_EFFECT";
        }
        try {
          this.escrow.reserve(destinationKey, template.stallId);
        } catch (error) {
          if (error instanceof EscrowCapacityError) return "NO_EFFECT";
          throw error;
        }
        for (const p of pieces) this.escrow.replaceOwned(p.buffer.key, p.buffer.fingerprint, p.remainder);
        this.escrow.deposit(destinationKey, prepared);
        for (const p of pieces) if (!p.remainder) this.escrow.release(p.buffer.key);
        return "COMPLETE";
      }
    } };
  }
};

// source/server-addons/economy/src/runtime/platform.ts
import { world as world14, system as system10 } from "@minecraft/server";

// source/server-addons/economy/src/core/auction_bid_evidence.ts
var key = (auctionId, accountId) => `crown-bidder:${auctionId}:${accountId}`;
function read2(record) {
  validatePublicHold(record);
  const value = JSON.parse(record.payload ?? "{}").data;
  if (record.kind !== "SERVICE_STATE" || record.coins !== 0 || !value || value.kind !== "CROWN_BIDDER" || typeof value.auctionId !== "string" || !value.auctionId || typeof value.accountId !== "string" || !value.accountId || record.holdId !== key(value.auctionId, value.accountId) || record.ownerAccountId !== value.accountId || !Number.isSafeInteger(value.acceptedCount) || value.acceptedCount < 1 || !Number.isSafeInteger(value.highest) || value.highest < 10 || !Array.isArray(value.recent) || !value.recent.length || value.recent.length > 16 || value.recent.length > value.acceptedCount || value.recent.some((bid, i) => ![bid.amount, bid.at, bid.revision].every(Number.isSafeInteger) || bid.amount < 10 || bid.at < 0 || bid.revision < 2 || i > 0 && (bid.amount <= value.recent[i - 1].amount || bid.revision <= value.recent[i - 1].revision)) || value.recent.at(-1).amount !== value.highest) throw Error("Accepted auction bidder evidence is corrupt");
  return value;
}
function prepareAcceptedCrownBid(records, auctionId, accountId, amount, revision, now2) {
  const id2 = key(auctionId, accountId), previous = records.get(id2), old = previous ? read2(previous) : void 0;
  if (!previous && records.size >= 8191) throw Error("Financial service capacity reached; auction history needs operator review before further bids");
  const data = { kind: "CROWN_BIDDER", auctionId, accountId, highest: amount, acceptedCount: (old?.acceptedCount ?? 0) + 1, recent: [...old?.recent ?? [], { amount, at: now2, revision }].slice(-16) };
  const proposed = validatePublicHold({ holdId: id2, kind: "SERVICE_STATE", ownerAccountId: accountId, coins: 0, status: "HELD", revision: (previous?.revision ?? 0) + 1, createdAt: previous?.createdAt ?? now2, payload: JSON.stringify({ version: 1, data }) });
  read2(proposed);
  return proposed;
}

// source/server-addons/economy/src/core/ledger.ts
function totalWealth(account2) {
  return account2.coins + account2.pendingCoins;
}
function compareWealth(a, b) {
  return totalWealth(b) - totalWealth(a) || (a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0);
}
var Ledger = class {
  constructor(config) {
    this.config = config;
  }
  accounts = /* @__PURE__ */ new Map();
  stalls = /* @__PURE__ */ new Map();
  lots = /* @__PURE__ */ new Map();
  recoveries = /* @__PURE__ */ new Map();
  operations = [];
  reserveDiamonds = 0;
  monetary = emptyMonetaryState();
  publicHolds = /* @__PURE__ */ new Map();
  auctionCalendar = null;
  auctions = /* @__PURE__ */ new Map();
  auctionClaims = /* @__PURE__ */ new Map();
  generation = 0;
  bankCommission = null;
  corrupted = false;
  corruptionReason;
  loadFromParsed(data) {
    this.generation = data.generation;
    this.reserveDiamonds = data.reserveDiamonds;
    this.bankCommission = data.bankCommission;
    this.monetary = validateMonetaryState(data.monetary ?? emptyMonetaryState());
    this.publicHolds.clear();
    for (const record of data.publicHolds ?? []) {
      const hold = validatePublicHold(record);
      if (this.publicHolds.has(hold.holdId)) throw new Error("Duplicate public hold identity");
      this.publicHolds.set(hold.holdId, hold);
    }
    this.auctionCalendar = data.auctionCalendar ? validateAuctionCalendar(data.auctionCalendar) : null;
    this.auctions.clear();
    this.auctionClaims.clear();
    for (const raw of [...data.auctions ?? [], ...data.auctionClaims ?? []]) {
      const record = validateCrownRecord(raw);
      if (this.auctions.has(record.id) || this.auctionClaims.has(record.id)) throw new Error("Duplicate auction record");
      if (record.recordType === "AUCTION") this.auctions.set(record.id, record);
      else this.auctionClaims.set(record.id, record);
    }
    this.accounts.clear();
    for (const acc of data.accounts) {
      this.accounts.set(acc.accountId, acc);
    }
    this.stalls.clear();
    for (const stall of data.stalls) {
      this.stalls.set(stall.stallId, stall);
    }
    this.lots.clear();
    for (const lot of data.lots) {
      this.lots.set(lot.lotId, lot);
    }
    this.recoveries.clear();
    for (const rec of data.recoveries) {
      this.recoveries.set(rec.recoveryId, rec);
    }
    this.operations = [...data.operations];
    this.pruneOperations();
    this.corrupted = false;
    delete this.corruptionReason;
  }
  markCorrupted(reason) {
    this.corrupted = true;
    this.corruptionReason = reason;
  }
  calculateTotalCoins() {
    let total2 = 0;
    for (const acc of this.accounts.values()) {
      total2 += totalWealth(acc);
    }
    return total2;
  }
  checkInvariant() {
    const totalCoins = this.calculateTotalCoins();
    const expectedReserveCoins = this.reserveDiamonds * this.config.diamondToCoinRate;
    const monetary = validateMonetaryState(this.monetary);
    const obligations = checkedCoinSum(Object.values(monetary), "all monetary obligations");
    const actualPublicHeld = checkedCoinSum(Array.from(this.publicHolds.values(), (hold) => {
      const valid = validatePublicHold(hold);
      return valid.status === "HELD" ? valid.coins : 0;
    }), "public held coins");
    const totalLiabilities = checkedCoinSum([totalCoins, obligations], "currency invariant");
    for (const auction of this.auctions.values()) {
      const checked = validateCrownRecord(auction);
      if (checked.recordType !== "AUCTION") throw new Error("Wrong auction record type");
      const held = this.publicHolds.get(`bid:${auction.id}`);
      if (auction.status === "OPEN" && auction.currentBid > 0) {
        if (!held || held.kind !== "AUCTION_ESCROW" || held.ownerAccountId !== auction.highBidderAccountId || held.coins !== auction.currentBid || held.status !== "HELD") {
          throw new Error("Active auction bid does not match its funded hold");
        }
      } else if (held) throw new Error("Closed/unfunded auction still owns bid escrow");
    }
    for (const claim of this.auctionClaims.values()) {
      validateCrownRecord(claim);
      const auction = this.auctions.get(claim.auctionId);
      if (!auction || auction.status !== "SETTLED" || auction.highBidderAccountId !== claim.winnerAccountId || auction.currentBid !== claim.winningBidAmount || auction.day !== claim.day) throw new Error("Auction claim has no matching settlement");
    }
    const diff = totalLiabilities - expectedReserveCoins;
    return {
      holds: Number.isSafeInteger(totalCoins) && Number.isSafeInteger(expectedReserveCoins) && diff === 0 && actualPublicHeld === monetary.publicHeldCoins,
      totalCoins,
      expectedReserveCoins,
      diff
    };
  }
  getLeaderboard(limit = 100) {
    const sorted = Array.from(this.accounts.values()).sort(compareWealth).slice(0, limit);
    let rank = 1;
    return sorted.map((acc, index3) => {
      if (index3 > 0 && totalWealth(acc) !== totalWealth(sorted[index3 - 1])) rank = index3 + 1;
      return {
        rank,
        accountId: acc.accountId,
        displayName: acc.displayName,
        coins: totalWealth(acc),
        availableCoins: acc.coins,
        pendingCoins: acc.pendingCoins,
        diamondEquivalent: Math.floor(totalWealth(acc) / this.config.diamondToCoinRate)
      };
    });
  }
  getChatTopAccounts() {
    return this.getLeaderboard(5);
  }
  getHologramTopAccounts() {
    return this.getLeaderboard(3);
  }
  getStallByOwner(ownerAccountId) {
    for (const stall of this.stalls.values()) {
      if (stall.ownerAccountId === ownerAccountId && stall.status !== "DRAINING") {
        return stall;
      }
    }
    return void 0;
  }
  appendOperation(op) {
    this.operations.push(op);
    this.pruneOperations();
  }
  pruneOperations() {
    const pinnedOperations = /* @__PURE__ */ new Set();
    for (const recovery of this.recoveries.values()) {
      if (recovery.status === "PENDING" || recovery.status === "BLOCKED") pinnedOperations.add(recovery.opId);
    }
    for (const hold of this.publicHolds.values()) if (hold.status === "HELD" && hold.operationId) pinnedOperations.add(hold.operationId);
    for (const op of this.operations) {
      if (op.type === "BUY" && op.details.saleCompleted === true && op.details.saleAnnouncementClaimed !== true) pinnedOperations.add(op.opId);
    }
    const resolved = [];
    for (const op of this.operations) {
      if (op.status !== "PENDING" && op.status !== "QUARANTINED") {
        resolved.push(op);
      }
    }
    if (resolved.length > this.config.maxAuditLogEntries) {
      const keptResolvedIds = new Set(
        resolved.slice(-this.config.maxAuditLogEntries).map((o) => o.opId)
      );
      this.operations = this.operations.filter(
        (op) => op.status === "PENDING" || op.status === "QUARANTINED" || pinnedOperations.has(op.opId) || keptResolvedIds.has(op.opId)
      );
    }
  }
  getDiagnostics(shardBytesUsage = {}) {
    const invariant = this.checkInvariant();
    let activeLots = 0;
    for (const lot of this.lots.values()) {
      if (lot.status === "ACTIVE") {
        activeLots++;
      }
    }
    let pendingQuarantine = 0;
    let blockedQuarantine = 0;
    for (const rec of this.recoveries.values()) {
      if (rec.status === "PENDING") {
        pendingQuarantine++;
      } else if (rec.status === "BLOCKED") {
        blockedQuarantine++;
      }
    }
    const warnings = [];
    if (this.corrupted) {
      warnings.push(`DATA_CORRUPTION: ${this.corruptionReason ?? "unknown"}`);
    }
    if (!invariant.holds) {
      warnings.push(
        `INVARIANT_DISCREPANCY: total coins (${invariant.totalCoins}) !== reserve coins (${invariant.expectedReserveCoins}), diff = ${invariant.diff}`
      );
    }
    if (pendingQuarantine > 0) {
      warnings.push(`QUARANTINE_PENDING: ${pendingQuarantine} items waiting in recovery queue`);
    }
    if (blockedQuarantine > 0) {
      warnings.push(`QUARANTINE_BLOCKED: ${blockedQuarantine} ambiguous incident(s) require admin review`);
    }
    return {
      healthy: !this.corrupted && invariant.holds,
      totalAccounts: this.accounts.size,
      totalCoins: invariant.totalCoins,
      reserveDiamonds: this.reserveDiamonds,
      invariantHolds: invariant.holds,
      discrepancyCoins: invariant.diff,
      activeStalls: this.stalls.size,
      activeLots,
      quarantineCount: this.recoveries.size,
      pendingQuarantineCount: pendingQuarantine,
      currentGeneration: this.generation,
      shardCount: Object.keys(shardBytesUsage).length,
      shardBytesUsage,
      warnings
    };
  }
};

// source/server-addons/economy/src/core/locks.ts
var ResourceLocker = class {
  lockedKeys = /* @__PURE__ */ new Set();
  /**
   * Deterministically acquires locks for the given resource keys in lexicographical order.
   * Throws EconomyError with LOCK_CONTENTION if any resource is already held.
   * Returns an idempotent release function.
   */
  acquire(keys) {
    const uniqueSortedKeys = Array.from(new Set(keys)).sort();
    for (const key2 of uniqueSortedKeys) {
      if (this.lockedKeys.has(key2)) {
        throw new EconomyError(
          "LOCK_CONTENTION",
          `Concurrent lock contention on resource '${key2}'`,
          { resource: key2, requestedKeys: uniqueSortedKeys }
        );
      }
    }
    for (const key2 of uniqueSortedKeys) {
      this.lockedKeys.add(key2);
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      for (const key2 of uniqueSortedKeys) {
        this.lockedKeys.delete(key2);
      }
    };
  }
  /**
   * Executes synchronous action within deterministic locks, releasing in finally block.
   */
  withLocks(keys, action) {
    const release = this.acquire(keys);
    try {
      return action();
    } finally {
      release();
    }
  }
  isLocked(key2) {
    return this.lockedKeys.has(key2);
  }
  activeLockCount() {
    return this.lockedKeys.size;
  }
  clearAllForTesting() {
    this.lockedKeys.clear();
  }
};

// source/server-addons/economy/src/core/fee_policy.ts
var DIAMOND_TO_COIN_RATE = 10;
var WITHDRAWAL_BASE_COINS_PER_DIAMOND = 10;
var WITHDRAWAL_FEE_COINS_PER_DIAMOND = 1;
var WITHDRAWAL_TOTAL_COINS_PER_DIAMOND = 11;
var SALES_TAX_DIVISOR = 20;
var MAX_SALES_TAX_CARRY = 19;
var LOTTERY_MAX_UNALLOCATED_POT = 100;
var VALID_STALL_TIERS = Object.freeze([0, 5, 10, 20]);
var VALID_REQUEST_CAPACITIES = Object.freeze([1, 5]);
var FeePolicyError = class extends Error {
  code;
  details;
  constructor(code, message, details) {
    super(`[FeePolicy:${code}] ${message}`);
    this.name = "FeePolicyError";
    this.code = code;
    this.details = details ? Object.freeze({ ...details }) : void 0;
    Object.freeze(this);
  }
};
function assertSafeInteger(value, name) {
  if (typeof value !== "number") {
    throw new FeePolicyError(
      "INVALID_INTEGER",
      `Expected ${name} to be a number, got ${typeof value} (${String(value)})`,
      { name, value }
    );
  }
  if (!Number.isFinite(value) || Number.isNaN(value)) {
    throw new FeePolicyError(
      "INVALID_INTEGER",
      `Expected ${name} to be a finite number, got ${value}`,
      { name, value }
    );
  }
  if (!Number.isSafeInteger(value)) {
    throw new FeePolicyError(
      "UNSAFE_INTEGER",
      `Expected ${name} to be a safe integer, got ${value}`,
      { name, value }
    );
  }
  if (value < 0) {
    throw new FeePolicyError(
      "NEGATIVE_AMOUNT",
      `Expected ${name} to be non-negative, got ${value}`,
      { name, value }
    );
  }
}
function assertSafeDelta(value, name) {
  if (typeof value !== "number") {
    throw new FeePolicyError(
      "INVALID_DELTA",
      `Expected delta ${name} to be a number, got ${typeof value} (${String(value)})`,
      { name, value }
    );
  }
  if (!Number.isFinite(value) || Number.isNaN(value) || !Number.isSafeInteger(value)) {
    throw new FeePolicyError(
      "INVALID_DELTA",
      `Expected delta ${name} to be a safe integer, got ${value}`,
      { name, value }
    );
  }
}
function assertMonetaryConservation2(deltas) {
  assertSafeDelta(deltas.deltaC, "deltaC");
  assertSafeDelta(deltas.deltaJ, "deltaJ");
  assertSafeDelta(deltas.deltaL, "deltaL");
  assertSafeDelta(deltas.deltaB, "deltaB");
  assertSafeDelta(deltas.deltaR, "deltaR");
  const coinsChange = deltas.deltaC + deltas.deltaJ + deltas.deltaL + deltas.deltaB;
  const reserveEquivalentChange = DIAMOND_TO_COIN_RATE * deltas.deltaR;
  if (coinsChange !== reserveEquivalentChange) {
    throw new FeePolicyError(
      "CONSERVATION_VIOLATION",
      `Monetary conservation violated: delta(C+J+L+B)=${coinsChange} != 10*delta(R)=${reserveEquivalentChange}`,
      { deltas, coinsChange, reserveEquivalentChange }
    );
  }
}
function routeNonTicketFee(fee, currentUnallocatedPot, feeSource) {
  assertSafeInteger(fee, "fee");
  assertSafeInteger(currentUnallocatedPot, "currentUnallocatedPot");
  if (currentUnallocatedPot > LOTTERY_MAX_UNALLOCATED_POT) {
    throw new FeePolicyError(
      "INVALID_POT",
      `Current unallocated pot must be between 0 and ${LOTTERY_MAX_UNALLOCATED_POT}, got ${currentUnallocatedPot}`,
      { currentUnallocatedPot }
    );
  }
  const validSources = [
    "marketTax",
    "withdrawal",
    "stallOpening",
    "stallUpgrade",
    "requestUpgrade"
  ];
  if (!validSources.includes(feeSource)) {
    throw new FeePolicyError(
      "INVALID_FEE_SOURCE",
      `Invalid non-ticket fee source: ${String(feeSource)}`,
      { feeSource }
    );
  }
  const potHeadroom = Math.max(0, LOTTERY_MAX_UNALLOCATED_POT - currentUnallocatedPot);
  const fundedCoins = Math.min(fee, potHeadroom);
  const burnedCoins = fee - fundedCoins;
  const nextUnallocatedPot = currentUnallocatedPot + fundedCoins;
  const deltas = Object.freeze({
    deltaC: fee === 0 ? 0 : -fee,
    deltaJ: 0,
    deltaL: fundedCoins,
    deltaB: burnedCoins,
    deltaR: 0
  });
  assertMonetaryConservation2(deltas);
  return Object.freeze({
    grossFee: fee,
    fundedCoins,
    burnedCoins,
    nextUnallocatedPot,
    feeSource,
    deltas
  });
}
function calculateWithdrawal(diamondCount, currentUnallocatedPot, availableCoins) {
  assertSafeInteger(diamondCount, "diamondCount");
  assertSafeInteger(currentUnallocatedPot, "currentUnallocatedPot");
  const maxDiamonds = Math.floor(Number.MAX_SAFE_INTEGER / WITHDRAWAL_TOTAL_COINS_PER_DIAMOND);
  if (diamondCount > maxDiamonds) {
    throw new FeePolicyError(
      "UNSAFE_INTEGER",
      `Withdrawal diamond count ${diamondCount} would overflow safe integer debit`,
      { diamondCount, maxDiamonds }
    );
  }
  const baseCoinsDebited = diamondCount * WITHDRAWAL_BASE_COINS_PER_DIAMOND;
  const feeCoins = diamondCount * WITHDRAWAL_FEE_COINS_PER_DIAMOND;
  const totalCoinsDebited = diamondCount * WITHDRAWAL_TOTAL_COINS_PER_DIAMOND;
  if (availableCoins !== void 0) {
    assertSafeInteger(availableCoins, "availableCoins");
    if (availableCoins < totalCoinsDebited) {
      throw new FeePolicyError(
        "INSUFFICIENT_FUNDS",
        `Insufficient available coins: required ${totalCoinsDebited} (${baseCoinsDebited} base + ${feeCoins} fee), available ${availableCoins}`,
        { required: totalCoinsDebited, available: availableCoins, diamondCount }
      );
    }
  }
  const routing = routeNonTicketFee(feeCoins, currentUnallocatedPot, "withdrawal");
  const deltas = Object.freeze({
    deltaC: totalCoinsDebited === 0 ? 0 : -totalCoinsDebited,
    deltaJ: 0,
    deltaL: routing.fundedCoins,
    deltaB: routing.burnedCoins,
    deltaR: diamondCount === 0 ? 0 : -diamondCount
  });
  assertMonetaryConservation2(deltas);
  return Object.freeze({
    diamondCount,
    baseCoinsDebited,
    feeCoins,
    totalCoinsDebited,
    fundedCoins: routing.fundedCoins,
    burnedCoins: routing.burnedCoins,
    nextUnallocatedPot: routing.nextUnallocatedPot,
    deltas
  });
}
function calculateSalesTax(grossPrice, sellerCarry, currentUnallocatedPot) {
  assertSafeInteger(grossPrice, "grossPrice");
  assertSafeInteger(sellerCarry, "sellerCarry");
  if (sellerCarry > MAX_SALES_TAX_CARRY) {
    throw new FeePolicyError(
      "INVALID_CARRY",
      `Seller carry must be an integer between 0 and ${MAX_SALES_TAX_CARRY}, got ${sellerCarry}`,
      { sellerCarry }
    );
  }
  assertSafeInteger(currentUnallocatedPot, "currentUnallocatedPot");
  if (currentUnallocatedPot > LOTTERY_MAX_UNALLOCATED_POT) {
    throw new FeePolicyError(
      "INVALID_POT",
      `Current unallocated pot must be between 0 and ${LOTTERY_MAX_UNALLOCATED_POT}, got ${currentUnallocatedPot}`,
      { currentUnallocatedPot }
    );
  }
  const q = Math.floor(grossPrice / SALES_TAX_DIVISOR);
  const r = grossPrice % SALES_TAX_DIVISOR;
  const sumRem = r + sellerCarry;
  const qRem = Math.floor(sumRem / SALES_TAX_DIVISOR);
  const nextCarry = sumRem % SALES_TAX_DIVISOR;
  const taxCoins = q + qRem;
  const netSellerCoins = grossPrice - taxCoins;
  const routing = routeNonTicketFee(taxCoins, currentUnallocatedPot, "marketTax");
  const deltas = Object.freeze({
    deltaC: taxCoins === 0 ? 0 : -taxCoins,
    deltaJ: 0,
    deltaL: routing.fundedCoins,
    deltaB: routing.burnedCoins,
    deltaR: 0
  });
  assertMonetaryConservation2(deltas);
  return Object.freeze({
    grossPrice,
    initialCarry: sellerCarry,
    taxCoins,
    nextCarry,
    netSellerCoins,
    fundedCoins: routing.fundedCoins,
    burnedCoins: routing.burnedCoins,
    nextUnallocatedPot: routing.nextUnallocatedPot,
    deltas
  });
}

// source/server-addons/economy/src/core/fee_router.ts
var TREASURY_HOLD_ID = "royal:free";
function routeCollectedFee(state2, coins, commitTimestamp) {
  checkedCoins(coins, "collected fee");
  const date = utcEpochToChicagoCivil(commitTimestamp);
  const daily = dayOfWeek(date.year, date.month, date.day) === 6 ? 0 : Math.min(coins, 100 - state2.monetary.lotteryPotCoins);
  state2.monetary.lotteryPotCoins += daily;
  const treasury = coins - daily;
  if (!treasury) return;
  const previous = state2.publicHolds.get(TREASURY_HOLD_ID);
  if (previous && (previous.kind !== "ROYAL_TREASURY" || previous.status !== "HELD")) throw new Error("Invalid Treasury root hold");
  const hold = validatePublicHold({
    ...previous,
    holdId: TREASURY_HOLD_ID,
    kind: "ROYAL_TREASURY",
    status: "HELD",
    coins: checkedCoinSum([previous?.coins ?? 0, treasury], "Treasury replenishment"),
    revision: checkedCoinSum([previous?.revision ?? 0, 1], "Treasury revision"),
    createdAt: previous?.createdAt ?? commitTimestamp
  });
  state2.publicHolds.set(TREASURY_HOLD_ID, hold);
  state2.monetary.publicHeldCoins = checkedCoinSum([state2.monetary.publicHeldCoins, treasury], "public held coins");
}

// source/server-addons/economy/src/core/financial_gateway.ts
var clone4 = (value) => JSON.parse(JSON.stringify(value));
function identity(value) {
  if (typeof value !== "string" || !value || value.length > 240 || !/^[-a-zA-Z0-9_:./]+$/.test(value)) throw new Error("Invalid financial identity");
  return value;
}
var ROYAL_FREE_HOLD = "royal:free";
var FinancialDraft = class {
  constructor(engine2, now2, recoveryAccount) {
    this.engine = engine2;
    this.now = now2;
    this.recoveryAccount = recoveryAccount;
    const ledger = engine2.getLedger();
    this.lots = new Map([...ledger.lots].map(([key2, value]) => [key2, clone4(value)]));
    this.stalls = new Map([...ledger.stalls].map(([key2, value]) => [key2, clone4(value)]));
    this.accounts = new Map([...ledger.accounts].map(([key2, value]) => [key2, clone4(value)]));
    this.holds = new Map([...ledger.publicHolds].map(([key2, value]) => [key2, clone4(value)]));
    this.monetary = clone4(ledger.monetary);
  }
  stalls;
  lots;
  accounts;
  holds;
  monetary;
  account(accountId) {
    identity(accountId);
    if (this.engine.isAccountFenced(accountId) && accountId !== this.recoveryAccount) throw new Error("Account is fenced");
    const account2 = this.accounts.get(accountId);
    if (!account2) throw new Error("Account not registered");
    return account2;
  }
  debit(accountId, coins, expectedRevision) {
    checkedCoins(coins, "debit");
    const account2 = this.account(accountId);
    if (expectedRevision !== void 0 && account2.revision !== expectedRevision) throw new Error("Stale account revision");
    if (account2.coins < coins) throw new Error("Insufficient available coins");
    account2.coins -= coins;
  }
  hold(holdId) {
    return this.holds.get(identity(holdId));
  }
  data(holdId) {
    const hold = this.hold(holdId);
    return hold?.payload ? clone4(JSON.parse(hold.payload).data) : void 0;
  }
  put(holdId, kind, coins, data, ownerAccountId) {
    identity(holdId);
    checkedCoins(coins, "hold");
    const old = this.holds.get(holdId);
    if (!old && this.holds.size >= 8192) throw new Error("Financial service record capacity reached; operator review required");
    if (old && (old.kind !== kind || old.ownerAccountId !== ownerAccountId)) throw new Error("Hold identity/ownership changed");
    const hold = validatePublicHold({
      holdId,
      kind,
      coins,
      status: "HELD",
      ownerAccountId,
      operationId: old?.operationId,
      revision: (old?.revision ?? 0) + 1,
      createdAt: old?.createdAt ?? this.now,
      ...data !== void 0 ? { payload: JSON.stringify({ version: 1, data }) } : old?.payload ? { payload: old.payload } : {}
    });
    this.monetary.publicHeldCoins = checkedCoinSum([this.monetary.publicHeldCoins - (old?.coins ?? 0), coins], "public hold total");
    this.holds.set(holdId, hold);
    return hold;
  }
  state(holdId, data) {
    this.put(holdId, "SERVICE_STATE", 0, data);
  }
  removeEmpty(holdId) {
    const hold = this.hold(holdId);
    if (hold?.coins) throw new Error("Cannot delete funded liability");
    this.holds.delete(holdId);
  }
  reduce(holdId, coins) {
    checkedCoins(coins, "hold debit");
    const hold = this.hold(holdId);
    if (!hold || hold.status !== "HELD" || hold.coins < coins) throw new Error("Insufficient protected funding");
    hold.coins -= coins;
    hold.revision++;
    this.monetary.publicHeldCoins -= coins;
  }
  move(from, to, kind, coins, ownerAccountId) {
    if (from === to) throw new Error("Hold transfer must have distinct identities");
    this.reduce(from, coins);
    this.put(to, kind, (this.hold(to)?.coins ?? 0) + coins, void 0, ownerAccountId);
  }
  pay(from, accountId, coins, claimId) {
    checkedCoins(coins, "award");
    if (!coins) return { paidCoins: 0, pendingCoins: 0 };
    this.reduce(from, coins);
    const account2 = this.accounts.get(identity(accountId));
    if (account2 && !this.engine.isAccountFenced(accountId) && checkedCoinSum([account2.coins, account2.pendingCoins, coins], "recipient balance") <= this.engine.getConfig().maxBalanceCoins) {
      account2.coins += coins;
      return { paidCoins: coins, pendingCoins: 0 };
    }
    if (this.hold(claimId)) throw new Error("Duplicate protected claim identity");
    this.put(claimId, "PROTECTED_REFUND", coins, { kind: "ACCOUNT_PAYMENT", accountId }, accountId);
    return { paidCoins: 0, pendingCoins: coins, claimId };
  }
  routeFee(coins, when = this.now, _source = "other") {
    routeCollectedFee({ monetary: this.monetary, publicHolds: this.holds }, coins, when);
  }
  validate(reserveDiamonds) {
    validateMonetaryState(this.monetary);
    let circulating = 0;
    for (const account2 of this.accounts.values()) {
      const wealth = checkedCoinSum([account2.coins, account2.pendingCoins], "account wealth");
      if (wealth > this.engine.getConfig().maxBalanceCoins) throw new Error("Account cap exceeded");
      circulating = checkedCoinSum([circulating, wealth], "circulating");
    }
    const held = checkedCoinSum([...this.holds.values()].map((h) => {
      validatePublicHold(h);
      return h.status === "HELD" ? h.coins : 0;
    }), "holds");
    if (held !== this.monetary.publicHeldCoins) throw new Error("Protected hold mismatch");
    if (checkedCoinSum([circulating, ...Object.values(this.monetary)], "global conservation") !== 10 * reserveDiamonds) throw new Error("Unbacked financial transition");
  }
};
var FinancialGateway = class {
  constructor(engine2) {
    this.engine = engine2;
  }
  busy = false;
  get ready() {
    const d = this.engine.getDiagnostics();
    return this.engine.getConfig().storageBackend === "cow" && !this.engine.isFrozen() && this.engine.getFencedOpIds().length === 0 && d.healthy && d.invariantHolds && d.discrepancyCoins === 0;
  }
  read(holdId) {
    const hold = this.engine.getLedger().publicHolds.get(identity(holdId));
    if (!hold) return void 0;
    validatePublicHold(hold);
    return hold.payload ? clone4(JSON.parse(hold.payload).data) : void 0;
  }
  nextSequence(issuer) {
    return checkedCoinSum([this.cursor(issuer).lastSequence, 1], "request sequence");
  }
  cursor(issuer) {
    const cursor = this.read(`service:cursor:${identity(issuer)}`) ?? { lastSequence: 0, receipts: [] };
    checkedCoins(cursor.lastSequence, "last request");
    if (!Array.isArray(cursor.receipts) || cursor.receipts.length > 8 || cursor.receipts.some((r) => !Number.isSafeInteger(r.sequence) || r.sequence < 1 || r.sequence > cursor.lastSequence || typeof r.body !== "string") || new Set(cursor.receipts.map((r) => r.sequence)).size !== cursor.receipts.length) throw new Error("Corrupt financial replay cursor");
    return cursor;
  }
  transact(request, transition) {
    if (request.nativeDeathCapture) {
      const capture = request.nativeDeathCapture;
      if (request.issuer !== `death_capture:${capture.victim}` || request.body.life !== capture.lifeSequence || !Number.isSafeInteger(capture.lifeSequence) || capture.lifeSequence < 1) throw Error("Native capture admission requires its exact death/life issuer");
      return this.engine.withNativeDeathCaptureTime(request.now, () => this.performTransaction(request, transition));
    }
    return this.performTransaction(request, transition);
  }
  performTransaction(request, transition) {
    identity(request.issuer);
    checkedCoins(request.sequence, "request sequence");
    checkedCoins(request.now, "commit date");
    if (!request.sequence) throw new Error("Request sequence must be positive");
    if (this.busy) throw new Error("Financial gateway unavailable or busy");
    this.engine.enterFinancial();
    if (!this.ready) throw new Error("Financial gateway unavailable or busy");
    const body = JSON.stringify(request.body);
    if (jsonBytes(body) > 512) throw new Error("Request identity exceeds bound");
    const cursor = this.cursor(request.issuer);
    if (request.sequence <= cursor.lastSequence) {
      const receipt = cursor.receipts.find((r) => r.sequence === request.sequence);
      if (!receipt) throw new Error("Old request already retired; do not replay");
      if (receipt.body !== body) throw new Error("Request identity reused with different arguments");
      return Object.freeze(clone4(receipt.result));
    }
    if (request.sequence !== cursor.lastSequence + 1) throw new Error("Request sequence gap");
    let recoveryAccount;
    if (request.combatLogRecovery) {
      const authorization = request.combatLogRecovery, record = this.read(`combat:disconnect:${authorization.accountId}`);
      const death = this.read(`combat:pending_death:${authorization.accountId}`);
      if (request.issuer !== `death:${authorization.accountId}` || request.sequence !== authorization.lifeSequence || record?.version !== 1 || record.accountId !== authorization.accountId || record.consequenceId !== authorization.consequenceId || record.lifeSequence !== authorization.lifeSequence || !record.executionEntityId || !["EXECUTING", "DEATH_CONFIRMED", "HELD"].includes(record.phase) || death?.victim !== authorization.accountId || death.lifeSequence !== authorization.lifeSequence || death.serverVerified !== true || death.wilderness !== true) throw Error("Combat-log recovery transaction is not authorized by a verified pending death");
      recoveryAccount = authorization.accountId;
    }
    this.busy = true;
    try {
      const ledger = this.engine.getLedger(), generation = ledger.generation;
      const draft = new FinancialDraft(this.engine, request.now, recoveryAccount);
      const result = transition(draft);
      if (result && typeof result === "object" && "then" in result) throw new Error("Financial transitions must be synchronous");
      const encoded = JSON.stringify(result);
      if (encoded === void 0 || jsonBytes(encoded) > 1600) throw new Error("Receipt must be bounded JSON");
      const stored = clone4(result);
      if (request.nativeDeathCapture) {
        if ([...draft.accounts].some(([id2, account2]) => JSON.stringify(account2) !== JSON.stringify(ledger.accounts.get(id2))) || draft.accounts.size !== ledger.accounts.size || JSON.stringify([...draft.stalls]) !== JSON.stringify([...ledger.stalls]) || JSON.stringify([...draft.lots]) !== JSON.stringify([...ledger.lots]) || Object.keys(draft.monetary).some((key2) => key2 !== "publicHeldCoins" && draft.monetary[key2] !== ledger.monetary[key2])) throw Error("Native death capture cannot pay wallets, change goods or change request ownership before cutoff");
      }
      draft.state(`service:cursor:${request.issuer}`, {
        lastSequence: request.sequence,
        receipts: [...cursor.receipts, { sequence: request.sequence, body, result: stored }].slice(-8)
      });
      if (ledger.generation !== generation || !this.ready) throw new Error("Financial generation changed during transition");
      for (const [key2, account2] of draft.accounts) {
        const old = ledger.accounts.get(key2);
        if (JSON.stringify(account2) !== JSON.stringify(old)) {
          account2.revision = old.revision + 1;
          account2.updatedAt = request.now;
        }
      }
      draft.validate(ledger.reserveDiamonds);
      ledger.accounts = new Map([...draft.accounts].map(([key2, value]) => [key2, clone4(value)]));
      ledger.publicHolds = new Map([...draft.holds].map(([key2, value]) => [key2, clone4(value)]));
      ledger.monetary = clone4(draft.monetary);
      ledger.lots = new Map([...draft.lots].map(([key2, value]) => [key2, clone4(value)]));
      ledger.stalls = new Map([...draft.stalls].map(([key2, value]) => [key2, clone4(value)]));
      this.engine.commit();
      return Object.freeze(clone4(stored));
    } finally {
      this.busy = false;
    }
  }
  retryClaims(accountId, now2) {
    if (![...this.engine.getLedger().publicHolds.values()].some((h) => h.kind === "PROTECTED_REFUND" && h.ownerAccountId === accountId && h.coins))
      return { paidCoins: 0, pendingCoins: 0 };
    const issuer = `claim:${identity(accountId)}`;
    return this.transact({ issuer, sequence: this.nextSequence(issuer), body: { accountId }, now: now2 }, (draft) => {
      let paid = 0;
      const account2 = draft.account(accountId);
      for (const hold of draft.holds.values()) {
        if (hold.kind !== "PROTECTED_REFUND" || hold.ownerAccountId !== accountId || !hold.coins) continue;
        const room = this.engine.getConfig().maxBalanceCoins - account2.coins - account2.pendingCoins;
        const amount = Math.min(room, hold.coins);
        if (!amount) break;
        draft.reduce(hold.holdId, amount);
        account2.coins += amount;
        paid += amount;
      }
      return { paidCoins: paid, pendingCoins: [...draft.holds.values()].filter((h) => h.kind === "PROTECTED_REFUND" && h.ownerAccountId === accountId).reduce((sum, h) => sum + h.coins, 0) };
    });
  }
};

// source/server-addons/economy/src/core/bounty_engine.ts
var VALID_PLAYER_CONTRIBUTION_AMOUNTS = Object.freeze([10, 20, 30, 40, 50]);
var CANCELLATION_LOCK_DURATION_MS = 4 * 60 * 60 * 1e3;
var BountyEngineError = class extends Error {
  code;
  details;
  constructor(code, message, details) {
    super(`[BountyEngine:${code}] ${message}`);
    this.name = "BountyEngineError";
    this.code = code;
    this.details = details ? deepFreeze4({ ...details }) : void 0;
    Object.freeze(this);
  }
};
function deepFreeze4(obj) {
  if (obj === null || typeof obj !== "object" || Object.isFrozen(obj)) {
    return obj;
  }
  Object.freeze(obj);
  for (const key2 of Object.keys(obj)) {
    const val = obj[key2];
    if (val !== null && typeof val === "object" && !Object.isFrozen(val)) {
      deepFreeze4(val);
    }
  }
  return obj;
}
function isValidBountyAmount(amount) {
  return typeof amount === "number" && Number.isSafeInteger(amount) && VALID_PLAYER_CONTRIBUTION_AMOUNTS.includes(amount);
}
function calculatePostingFee(principal) {
  if (!isValidBountyAmount(principal)) {
    throw new BountyEngineError(
      "INVALID_BOUNTY_AMOUNT",
      `Bounty principal must be 10, 20, 30, 40, or 50 coins (received: ${principal})`
    );
  }
  return principal / 10;
}
function calculateBountySchedule(postedAtUtcMs) {
  if (!Number.isSafeInteger(postedAtUtcMs) || postedAtUtcMs <= 0) throw new BountyEngineError("INVALID_ARGUMENT", `postedAtUtcMs must be a positive safe integer timestamp: ${postedAtUtcMs}`);
  const civil = utcEpochToChicagoCivil(postedAtUtcMs);
  let firstDate = civil.dateKey;
  if (civil.hour > 21 || civil.hour === 21 && civil.minute >= 30) firstDate = shiftDateKey(firstDate, 1);
  const first = parseDateKey(firstDate), second = parseDateKey(shiftDateKey(firstDate, 1));
  return {
    firstCutoff: chicagoCivilToUtcEpoch(first.year, first.month, first.day, 21, 30).epochMs,
    resumeAt: chicagoCivilToUtcEpoch(second.year, second.month, second.day, 0, 0).epochMs,
    expires: chicagoCivilToUtcEpoch(second.year, second.month, second.day, 21, 30).epochMs
  };
}
function calculateBountyExpiry(postedAtUtcMs) {
  return calculateBountySchedule(postedAtUtcMs).expires;
}
function isBountyGracePeriod(now2) {
  const civil = utcEpochToChicagoCivil(now2);
  return civil.hour > 21 || civil.hour === 21 && civil.minute >= 30;
}

// source/server-addons/economy/src/core/competitive_policy.ts
var LEGACY = Object.freeze({ version: 1, reserveCoins: 250, civicHunterCoins: 50, civicSurvivalCoins: 50, ascensionCoins: 200 });
var COMPETITIVE = Object.freeze({ version: 2, reserveCoins: 150, civicHunterCoins: 25, civicSurvivalCoins: 50, ascensionCoins: 100 });
function personalCycleTerms(version) {
  if (version === 1) return LEGACY;
  if (version === 2) return COMPETITIVE;
  throw Error("Unknown combat promise version; operator review required");
}
var at = (key2, hour, minute) => {
  const d = parseDateKey(key2);
  return chicagoCivilToUtcEpoch(d.year, d.month, d.day, hour, minute).epochMs;
};
function eveningWindow(now2) {
  const civil = utcEpochToChicagoCivil(now2), warningAt = at(civil.dateKey, 21, 45), invitationAt = at(civil.dateKey, 21, 55), cutoffAt = at(civil.dateKey, 22, 0);
  const saturday = new Date(Date.UTC(civil.year, civil.month - 1, civil.day)).getUTCDay() === 6;
  return {
    dateKey: civil.dateKey,
    warningAt,
    invitationAt,
    cutoffAt,
    resumesAt: at(shiftDateKey(civil.dateKey, 1), 0, 0),
    huntPaused: now2 >= warningAt,
    wildernessPeace: now2 >= cutoffAt,
    rosterLocked: saturday && now2 >= warningAt,
    saturday
  };
}
function bountyScheduleForTerms(postedAt, version) {
  personalCycleTerms(version);
  if (version === 1) return calculateBountySchedule(postedAt);
  const window = eveningWindow(postedAt), firstDate = window.huntPaused ? shiftDateKey(window.dateKey, 1) : window.dateKey, secondDate = shiftDateKey(firstDate, 1);
  return { firstCutoff: at(firstDate, 22, 0), resumeAt: at(secondDate, 0, 0), expires: at(secondDate, 22, 0) };
}
function validateBountyDeadline(postedAt, expiresAt, version) {
  if (!Number.isSafeInteger(postedAt) || postedAt <= 0 || !Number.isSafeInteger(expiresAt) || expiresAt !== bountyScheduleForTerms(postedAt, version ?? 1).expires) throw Error("Bounty deadline does not match its recorded promise version");
}
function firstCompetitionSunday(launchAt) {
  const civil = utcEpochToChicagoCivil(launchAt), day = new Date(Date.UTC(civil.year, civil.month - 1, civil.day)).getUTCDay();
  return at(shiftDateKey(civil.dateKey, 7 - day), 0, 0);
}
function competitionWeek(now2) {
  const civil = utcEpochToChicagoCivil(now2), day = new Date(Date.UTC(civil.year, civil.month - 1, civil.day)).getUTCDay(), weekKey = shiftDateKey(civil.dateKey, -day);
  const startAt = at(weekKey, 0, 0), cutoffAt = at(shiftDateKey(weekKey, 6), 22, 0), nextStartAt = at(shiftDateKey(weekKey, 7), 0, 0);
  return { weekKey, startAt, cutoffAt, nextStartAt, open: now2 >= startAt && now2 < cutoffAt };
}

// source/server-addons/economy/src/core/teams.ts
var DAY = 864e5;
var recordKey = (id2) => `team:record:${id2}`;
var memberKey = (id2) => `team:member:${id2}`;
function id(value) {
  if (!/^[-a-zA-Z0-9_:./]{1,160}$/.test(value)) throw Error("Invalid team/account identity");
}
function timestamp(value) {
  if (!Number.isSafeInteger(value) || value < 0 || !Number.isSafeInteger(value + DAY)) throw Error("Invalid team time");
}
function display(value, max) {
  const clean = value.trim();
  if (!clean || clean.length > max || /[\u0000-\u001f\u007f§\r\n]/.test(clean)) throw Error("Invalid team name or tag");
  return clean;
}
function validateTeam(value) {
  if (!value || value.version !== 1) throw Error("Invalid team version");
  id(value.id);
  timestamp(value.createdAt);
  if (display(value.name, 32) !== value.name || display(value.tag, 6) !== value.tag || !Number.isSafeInteger(value.revision) || value.revision < 1 || !Array.isArray(value.members) || value.members.length > 4 || !Array.isArray(value.applications) || value.applications.length > 64 || new Set(value.applications).size !== value.applications.length || new Set(value.members.map((m) => m.accountId)).size !== value.members.length) throw Error("Invalid team roster");
  for (const member of value.members) {
    id(member.accountId);
    timestamp(member.joinedAt);
    if (!["OWNER", "OFFICER", "MEMBER"].includes(member.role) || member.joinedAt < value.createdAt) throw Error("Invalid team role");
  }
  value.applications.forEach(id);
  if (value.applicationBases !== void 0) {
    if (!value.applicationBases || typeof value.applicationBases !== "object" || Array.isArray(value.applicationBases)) throw Error("Invalid protected-base consent");
    for (const [applicant, serials] of Object.entries(value.applicationBases)) {
      if (!value.applications.includes(applicant) || !Array.isArray(serials) || serials.some((serial) => !Number.isSafeInteger(serial) || serial < 1) || new Set(serials).size !== serials.length) throw Error("Invalid protected-base consent");
    }
  }
  if (value.disbandedAt !== void 0) {
    timestamp(value.disbandedAt);
    if (value.disbandedAt < value.createdAt || value.members.length || value.applications.length) throw Error("Invalid disbanded team");
  } else if (!value.members.length || value.members.filter((m) => m.role === "OWNER").length !== 1) throw Error("Team needs one owner");
  return value;
}
function membership(value, accountId) {
  id(accountId);
  const state2 = value ?? { version: 1, accountId, invitations: [], formerAllies: [], notices: [] };
  if (state2.version !== 1 || state2.accountId !== accountId || !Array.isArray(state2.invitations) || state2.invitations.length > 32 || new Set(state2.invitations).size !== state2.invitations.length || !Array.isArray(state2.formerAllies) || !Array.isArray(state2.notices) || new Set(state2.formerAllies.map((a) => a.accountId)).size !== state2.formerAllies.length || new Set(state2.notices.map((n) => n.id)).size !== state2.notices.length) throw Error("Invalid membership record");
  state2.invitations.forEach(id);
  if (state2.teamId !== void 0) {
    id(state2.teamId);
    timestamp(state2.joinedAt);
  } else if (state2.joinedAt !== void 0) throw Error("Membership has no team");
  if (state2.lastLeftAt !== void 0) timestamp(state2.lastLeftAt);
  for (const former of state2.formerAllies) {
    id(former.accountId);
    timestamp(former.until);
    if (former.accountId === accountId) throw Error("Invalid former teammate");
  }
  for (const notice of state2.notices) {
    id(notice.id);
    timestamp(notice.createdAt);
    if (typeof notice.message !== "string" || notice.message.length > 180) throw Error("Invalid team notice");
  }
  return state2;
}
function draftTeam(draft, teamId) {
  id(teamId);
  const value = draft.data(recordKey(teamId));
  if (!value) throw Error("Team does not exist");
  return validateTeam(value);
}
function readTeamMembershipSnapshot(draft, account2) {
  if (!draft.accounts.has(account2)) throw Error("Account not registered");
  return membership(draft.data(memberKey(account2)), account2);
}

// source/server-addons/economy/src/core/weekly_cache.ts
var HUNTING_CACHE_ITEMS = Object.freeze([
  ...Array.from({ length: 4 }, () => ({ typeId: "minecraft:arrow", amount: 64 })),
  ...Array.from({ length: 2 }, () => ({ typeId: "minecraft:cooked_beef", amount: 64 })),
  ...Array.from({ length: 4 }, () => ({ typeId: "minecraft:shield", amount: 1 })),
  ...Array.from({ length: 4 }, () => ({ typeId: "minecraft:potion", amount: 1, potion: "Swiftness" })),
  ...Array.from({ length: 4 }, () => ({ typeId: "minecraft:potion", amount: 1, potion: "FireResistance" })),
  { typeId: "minecraft:web", amount: 16 }
].map((item2) => Object.freeze(item2)));
var HUNTING_CACHE_CATALOG = JSON.stringify({ version: 1, source: "SERVER_WEEKLY_PRIZE", items: HUNTING_CACHE_ITEMS, potionDurationTicks: 3600 });
var PAGE = 16;
var index = (owner) => `competition:cache_inbox:${owner}`;
var pageKey = (owner, page) => `${index(owner)}:${page}`;
var cacheId = (week, team) => `competition:cache:${week}:${team}`;
var account = (id2) => {
  if (typeof id2 !== "string" || !/^[-a-zA-Z0-9_:./]{1,160}$/.test(id2)) throw Error("Invalid cache account/team identity");
};
var time = (now2) => {
  if (!Number.isSafeInteger(now2) || now2 < 0) throw Error("Invalid cache timestamp");
};
function validate(record, id2) {
  if (!record) throw Error("Hunting cache entitlement is unavailable");
  parseDateKey(record.weekKey);
  account(record.teamId);
  account(record.leader);
  account(record.recipient);
  time(record.createdAt);
  if (record.version !== 1 || record.id !== id2 || id2 !== cacheId(record.weekKey, record.teamId) || record.catalog !== HUNTING_CACHE_CATALOG || typeof record.teamName !== "string" || !record.teamName || record.teamName.length > 32 || !Number.isSafeInteger(record.revision) || record.revision < 1 || !Array.isArray(record.members) || record.members.length < 1 || record.members.length > 4 || new Set(record.members).size !== record.members.length || !record.members.includes(record.leader) || !record.members.includes(record.recipient) || !Array.isArray(record.indexedRecipients) || record.indexedRecipients.length > 4 || new Set(record.indexedRecipients).size !== record.indexedRecipients.length || !record.indexedRecipients.includes(record.recipient) || record.indexedRecipients.some((id3) => !record.members.includes(id3)) || !["PENDING", "INTENT", "HELD", "DELIVERED"].includes(record.status)) throw Error("Invalid hunting cache entitlement");
  record.members.forEach(account);
  if (record.deliveryManifest !== void 0 && (typeof record.deliveryManifest !== "string" || !record.deliveryManifest || record.deliveryManifest.length > 14e3)) throw Error("Invalid cache delivery manifest");
  if (record.status !== "PENDING" && !record.deliveryManifest) throw Error("Cache delivery intent is missing");
  if (record.status === "DELIVERED") {
    time(record.deliveredAt);
    if (record.deliveredAt < record.createdAt) throw Error("Invalid cache completion time");
  } else if (record.deliveredAt !== void 0) throw Error("Unfinished cache has a completion time");
  if (record.assignment) {
    account(record.assignment.operator);
    time(record.assignment.at);
    if (typeof record.assignment.reason !== "string" || !record.assignment.reason || record.assignment.reason.length > 200) throw Error("Invalid operator cache reassignment evidence");
  }
  return record;
}
function count(value) {
  const total2 = value?.count ?? 0;
  if (!Number.isSafeInteger(total2) || total2 < 0) throw Error("Invalid cache inbox directory");
  return total2;
}
function appendRecipient(draft, owner, id2) {
  account(owner);
  const total2 = count(draft.data(index(owner))), page = Math.floor(total2 / PAGE), key2 = pageKey(owner, page);
  const ids = draft.data(key2)?.ids ?? [];
  if (!Array.isArray(ids) || ids.length !== total2 % PAGE || ids.some((id3) => typeof id3 !== "string") || new Set(ids).size !== ids.length || ids.includes(id2)) throw Error("Invalid cache inbox page");
  if (!Number.isSafeInteger(total2 + 1)) throw Error("Cache inbox overflow");
  draft.state(key2, { ids: [...ids, id2] });
  draft.state(index(owner), { count: total2 + 1 });
}
function queueHuntingCache(draft, input) {
  const id2 = cacheId(input.weekKey, input.teamId);
  if (draft.hold(id2)) throw Error("Weekly team cache already exists");
  const record = validate({ ...input, version: 1, id: id2, recipient: input.leader, indexedRecipients: [input.leader], revision: 1, catalog: HUNTING_CACHE_CATALOG, status: "PENDING" }, id2);
  draft.state(id2, record);
  appendRecipient(draft, record.recipient, id2);
}
var WeeklyHuntingCaches = class {
  constructor(gateway) {
    this.gateway = gateway;
  }
  record(id2) {
    return validate(this.gateway.read(id2), id2);
  }
  /** Explicit menu paging only. No per-tick load of historical cache records. */
  page(owner, page = 0) {
    account(owner);
    if (!Number.isSafeInteger(page) || page < 0) throw Error("Invalid cache page");
    const total2 = count(this.gateway.read(index(owner))), pages = Math.ceil(total2 / PAGE);
    if (page >= pages) return { page, pages, records: [] };
    const ids = this.gateway.read(pageKey(owner, page))?.ids;
    if (!Array.isArray(ids) || ids.length !== Math.min(PAGE, total2 - page * PAGE) || new Set(ids).size !== ids.length) throw Error("Cache inbox page missing or corrupt");
    return { page, pages, records: ids.map((id2) => this.record(id2)).filter((r) => (r.recipient === owner || r.leader === owner) && r.status !== "DELIVERED") };
  }
  assign(actor, id2, recipient, expectedRevision, now2, operator) {
    time(now2);
    account(actor);
    account(recipient);
    if (operator) operator.assertAuthorized();
    const current2 = this.record(id2);
    if (current2.status !== "PENDING" || current2.revision !== expectedRevision || !current2.members.includes(recipient) || !operator && actor !== current2.leader) throw Error("Only the snapshot leader may designate a snapshot member before delivery");
    if (operator && (typeof operator.reason !== "string" || !operator.reason.trim() || operator.reason.trim().length > 200)) throw Error("Record a short operator reassignment reason");
    const issuer = `cache_assignment:${actor}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { id: id2, recipient, expectedRevision }, now: now2 }, (draft) => {
      if (operator) operator.assertAuthorized();
      draft.account(actor);
      const record = validate(draft.data(id2), id2);
      if (record.status !== "PENDING" || record.revision !== expectedRevision || !operator && actor !== record.leader || !record.members.includes(recipient)) throw Error("Cache assignment changed; reopen the menu");
      if (record.recipient !== recipient) {
        record.recipient = recipient;
        if (!record.indexedRecipients.includes(recipient)) {
          appendRecipient(draft, recipient, id2);
          record.indexedRecipients.push(recipient);
        }
      }
      if (operator) record.assignment = { operator: actor, reason: operator.reason.trim(), at: now2 };
      record.revision++;
      draft.state(id2, record);
      return { assigned: true };
    });
  }
  claim(owner, id2, plan, now2) {
    time(now2);
    const current2 = this.record(id2);
    if (current2.recipient !== owner) throw Error("This team cache is assigned to another snapshot member");
    if (current2.status !== "PENDING") return current2.status;
    if (!plan.nativeQualified) throw Error("Native hunting-cache delivery is not qualified");
    if (plan.awardId !== id2 || plan.recipient !== owner || plan.revision !== current2.revision || plan.catalog !== current2.catalog || typeof plan.manifest !== "string" || !plan.manifest || plan.manifest.length > 14e3) throw Error("Cache preparation does not match the saved entitlement");
    if (!plan.hasCapacity) return "PENDING";
    const issuer = `cache_claim:${id2}`, sequence = this.gateway.nextSequence(issuer);
    this.gateway.transact({ issuer, sequence, body: { intent: true, revision: current2.revision }, now: now2 }, (draft) => {
      draft.account(owner);
      const record = validate(draft.data(id2), id2);
      if (record.status !== "PENDING" || record.recipient !== owner || record.revision !== current2.revision) throw Error("Cache changed before delivery");
      record.status = "INTENT";
      record.deliveryManifest = plan.manifest;
      record.revision++;
      draft.state(id2, record);
      return { intent: true };
    });
    let outcome = "AMBIGUOUS";
    try {
      outcome = plan.deliver();
    } catch {
    }
    return this.gateway.transact({ issuer, sequence: sequence + 1, body: { outcome }, now: now2 }, (draft) => {
      const record = validate(draft.data(id2), id2);
      if (record.status !== "INTENT" || record.deliveryManifest !== plan.manifest || record.recipient !== owner) throw Error("Cache delivery intent changed");
      record.status = outcome === "DELIVERED" ? "DELIVERED" : outcome === "NOT_DELIVERED" ? "PENDING" : "HELD";
      if (record.status === "DELIVERED") record.deliveredAt = now2;
      if (record.status === "PENDING") delete record.deliveryManifest;
      record.revision++;
      draft.state(id2, record);
      return { status: record.status };
    }).status;
  }
  /** Native read-only observation of every saved destination; no observation
   * may create, repair, replace or redeliver any missing part of the prize. */
  acknowledgeObserved(owner, id2, manifest, now2) {
    time(now2);
    const current2 = this.record(id2);
    if (current2.recipient !== owner || !["INTENT", "HELD", "DELIVERED"].includes(current2.status) || current2.deliveryManifest !== manifest) throw Error("Cache observation does not match its saved delivery");
    const issuer = `cache_observed:${id2}`;
    this.gateway.transact({ issuer, sequence: 1, body: { owner }, now: now2 }, (draft) => {
      draft.account(owner);
      const record = validate(draft.data(id2), id2);
      if (record.recipient !== owner || !["INTENT", "HELD", "DELIVERED"].includes(record.status) || record.deliveryManifest !== manifest) throw Error("Cache observation changed");
      record.status = "DELIVERED";
      record.deliveredAt = now2;
      record.revision++;
      draft.state(id2, record);
      return { acknowledged: true };
    });
  }
};

// source/server-addons/economy/src/core/weekly_competition.ts
var LAUNCH = "competition:launch";
var HOUR = 36e5;
var WEEKLY_TITLES = ["Merchant Champion", "Wilderness Champion", "Top Merchant", "Top Hunter"];
var resultKey = (week) => `competition:result:${week}`;
var snapshotKey = (week, teamId) => `competition:snapshot:${week}:${teamId}`;
var charterKey = (week, teamId) => `competition:charter:${week}:${teamId}`;
var beneficiaryKey = (account2) => `competition:charter_for:${account2}`;
function holdData(hold) {
  if (!hold) return;
  validatePublicHold(hold);
  return hold.payload ? JSON.parse(hold.payload).data : void 0;
}
function validateCharter(value, coins) {
  const week = weekFromKey(value?.weekKey);
  if (!value || value.version !== 1 || !value.teamId || !["ACTIVE", "EXPIRED"].includes(value.status) || !Number.isSafeInteger(value.activatedAt) || value.activatedAt < week.cutoffAt || value.expiresAt !== competitionWeek(week.nextStartAt).cutoffAt || value.activatedAt >= value.expiresAt || !Number.isSafeInteger(value.spentCoins) || value.spentCoins < 0 || value.spentCoins > 20 || coins !== (value.status === "ACTIVE" ? 20 - value.spentCoins : 0) || !Array.isArray(value.beneficiaries) || value.beneficiaries.length < 1 || value.beneficiaries.length > 4 || new Set(value.beneficiaries).size !== value.beneficiaries.length || value.beneficiaries.some((id2) => typeof id2 !== "string" || !id2) || !Array.isArray(value.halfCarry) || value.halfCarry.length > 4 || new Set(value.halfCarry.map((c) => c.accountId)).size !== value.halfCarry.length || value.halfCarry.some((c) => !value.beneficiaries.includes(c.accountId) || ![0, 1].includes(c.half))) throw Error("Invalid reserved Merchant Charter");
  return value;
}
function planCharterRebate(ledger, seller, taxCoins, now2) {
  checkedCoins(taxCoins, "actual sale tax");
  checkedCoins(now2, "Charter sale time");
  const pointer = holdData(ledger.publicHolds.get(beneficiaryKey(seller)));
  if (!pointer) return { coins: 0 };
  if (typeof pointer.charterId !== "string") throw Error("Invalid Charter beneficiary pointer");
  const hold = ledger.publicHolds.get(pointer.charterId), raw = holdData(hold);
  if (!hold || hold.kind !== "ROYAL_TREASURY" || !raw) throw Error("Charter backing is unavailable");
  const charter = validateCharter(raw, hold.coins);
  if (pointer.charterId !== charterKey(charter.weekKey, charter.teamId) || !charter.beneficiaries.includes(seller)) throw Error("Charter beneficiary identity changed");
  if (charter.status !== "ACTIVE" || now2 < charter.activatedAt || now2 >= charter.expiresAt || !hold.coins || !taxCoins) return { coins: 0 };
  const entry = charter.halfCarry.find((c) => c.accountId === seller), half = entry?.half ?? 0, total2 = checkedCoinSum([taxCoins, half], "Charter half-tax carry");
  const coins = Math.min(hold.coins, Math.floor(total2 / 2));
  if (entry) entry.half = total2 % 2;
  else charter.halfCarry.push({ accountId: seller, half: total2 % 2 });
  charter.spentCoins += coins;
  return { coins, holdId: hold.holdId, revision: hold.revision, next: charter };
}
function applyCharterRebate(ledger, plan) {
  if (!plan.holdId) return;
  const hold = ledger.publicHolds.get(plan.holdId);
  if (!hold || hold.kind !== "ROYAL_TREASURY" || hold.revision !== plan.revision || !plan.next || hold.coins < plan.coins) throw Error("Charter budget changed before completed sale");
  validateCharter(plan.next, hold.coins - plan.coins);
  hold.coins -= plan.coins;
  hold.revision++;
  hold.payload = JSON.stringify({ version: 1, data: plan.next });
  ledger.monetary.publicHeldCoins -= plan.coins;
  validatePublicHold(hold);
}
function weekFromKey(weekKey) {
  const date = parseDateKey(weekKey), week = competitionWeek(chicagoCivilToUtcEpoch(date.year, date.month, date.day, 0, 0).epochMs);
  if (week.weekKey !== weekKey) throw Error("Competition week must start on Sunday");
  return week;
}
function validateResult(value, weekKey) {
  const week = weekFromKey(weekKey);
  if (!value || value.version !== 1 || value.weekKey !== weekKey || value.cutoffAt !== week.cutoffAt || value.charterExpiresAt !== competitionWeek(week.nextStartAt).cutoffAt || !Number.isSafeInteger(value.recordedAt) || value.recordedAt < week.cutoffAt || !["FROZEN", "HELD"].includes(value.status) || !["NONE", "PENDING", "FUNDED", "EXPIRED"].includes(value.charterStatus)) throw Error("Invalid weekly cutoff result");
  for (const ids of [value.teamIds, value.wealthWinners, value.wildernessWinners, value.topMerchants, value.topHunters]) {
    if (!Array.isArray(ids) || new Set(ids).size !== ids.length || ids.some((id2) => typeof id2 !== "string" || !id2)) throw Error("Invalid weekly winner directory");
  }
  if ([...value.wealthWinners, ...value.wildernessWinners].some((id2) => !value.teamIds.includes(id2)) || value.status === "HELD" && (!value.reason || value.teamIds.length || value.wealthWinners.length || value.wildernessWinners.length || value.topMerchants.length || value.topHunters.length || value.charterStatus !== "NONE") || value.status === "FROZEN" && value.wealthWinners.length === 0 !== (value.charterStatus === "NONE")) throw Error("Invalid weekly result entitlement");
  return value;
}
function best(entries, value, id2) {
  const max = entries.reduce((highest, entry) => Math.max(highest, value(entry)), 0);
  return max > 0 ? entries.filter((entry) => value(entry) === max).map(id2).sort() : [];
}
var scoreKey = (kind, week, subject) => `competition:${kind}:${week}:${subject}`;
function validLaunch(value) {
  if (!value) return;
  if (value.version !== 1 || typeof value.configuredBy !== "string" || !value.configuredBy || !Number.isSafeInteger(value.activatedAt) || value.activatedAt < 0 || value.firstWeekStartAt !== firstCompetitionSunday(value.activatedAt)) throw Error("Invalid competition launch checkpoint");
  return value;
}
function score(value, weekKey, subjectId, team) {
  parseDateKey(weekKey);
  const record = value ?? { version: 1, weekKey, subjectId, kills: 0, scorers: [] };
  if (record.version !== 1 || record.weekKey !== weekKey || record.subjectId !== subjectId || !Number.isSafeInteger(record.kills) || record.kills < 0 || !Array.isArray(record.scorers) || record.scorers.length > (team ? 4 : 1) || new Set(record.scorers).size !== record.scorers.length || record.scorers.some((id2) => typeof id2 !== "string" || !id2 || !team && id2 !== subjectId) || record.scorers.length > record.kills || record.kills > 0 && record.scorers.length === 0) throw Error("Invalid weekly score");
  return record;
}
function bump(record, attacker, team) {
  if (!record.scorers.includes(attacker)) {
    if (team && record.scorers.length === 4) return false;
    record.scorers.push(attacker);
  }
  if (!Number.isSafeInteger(record.kills + 1)) throw Error("Weekly kill count overflow");
  record.kills++;
  return true;
}
function roster(draft, accountId) {
  const member = readTeamMembershipSnapshot(draft, accountId);
  if (!member.teamId) return;
  const team = draftTeam(draft, member.teamId);
  if (!team.members.some((m) => m.accountId === accountId)) throw Error("Roster/membership mismatch at death capture");
  return team;
}
var WeeklyCompetition = class {
  constructor(gateway) {
    this.gateway = gateway;
  }
  launch() {
    return validLaunch(this.gateway.read(LAUNCH));
  }
  activate(operator, now2, assertAuthorized) {
    assertAuthorized();
    const existing = this.launch();
    if (existing) return existing;
    const result = this.gateway.transact({ issuer: "competition_activation", sequence: 1, body: { operator }, now: now2 }, (draft) => {
      assertAuthorized();
      draft.account(operator);
      const launch = { version: 1, configuredBy: operator, activatedAt: now2, firstWeekStartAt: firstCompetitionSunday(now2) };
      draft.state(LAUNCH, launch);
      return launch;
    });
    return { ...result };
  }
  teamScore(weekKey, teamId) {
    return score(this.gateway.read(scoreKey("team", weekKey, teamId)), weekKey, teamId, true);
  }
  playerScore(weekKey, accountId) {
    return score(this.gateway.read(scoreKey("player", weekKey, accountId)), weekKey, accountId, false);
  }
  /** Sum recorded weekly credits when the standings are opened. Historical
   * scores retain their original team, including after a roster change. */
  killStandings(weekKey) {
    const players = /* @__PURE__ */ new Map(), teams = /* @__PURE__ */ new Map();
    for (const key2 of this.gateway.engine.getLedger().publicHolds.keys()) {
      const match = /^competition:(team|player):(\d{4}-\d{2}-\d{2}|outside):(.*)$/.exec(key2);
      if (!match) continue;
      const [, kind, week, subject] = match, table = kind === "team" ? teams : players;
      const kills = week === "outside" ? this.gateway.read(key2)?.kills : score(this.gateway.read(key2), week, subject, kind === "team").kills;
      if (kills === void 0) throw Error("Missing saved kill score");
      const row = table.get(subject) ?? { weekly: 0, allTime: 0 };
      row.allTime = checkedCoinSum([row.allTime, kills], "recorded kill total");
      if (week === weekKey) row.weekly = kills;
      table.set(subject, row);
    }
    return { players, teams };
  }
  result(weekKey) {
    const result = this.gateway.read(resultKey(weekKey));
    return result ? validateResult(result, weekKey) : void 0;
  }
  latestResult() {
    const latest = this.gateway.read("competition:latest");
    return latest ? this.result(latest.weekKey) : void 0;
  }
  titles(account2, now2) {
    checkedCoins(now2, "title observation time");
    const grant = this.gateway.read(`competition:titles:${account2}`);
    if (!grant) return [];
    const week = weekFromKey(grant.weekKey);
    if (grant.version !== 1 || grant.expiresAt !== competitionWeek(week.nextStartAt).cutoffAt || !Array.isArray(grant.titles) || new Set(grant.titles).size !== grant.titles.length || grant.titles.some((title) => !WEEKLY_TITLES.includes(title))) throw Error("Invalid weekly title grant");
    return now2 >= week.cutoffAt && now2 < grant.expiresAt ? [...grant.titles] : [];
  }
  selectedTitle(account2, now2) {
    const owned = this.titles(account2, now2), choice = this.gateway.read(`competition:title_choice:${account2}`);
    if (choice && (choice.title !== "" && !WEEKLY_TITLES.includes(choice.title))) throw Error("Invalid selected title");
    return choice ? owned.find((title) => title === choice.title) : owned[0];
  }
  chooseTitle(account2, title, sequence, now2) {
    if (title !== "" && !this.titles(account2, now2).includes(title)) throw Error("Choose a currently earned weekly title");
    this.gateway.transact({ issuer: `title_choice:${account2}`, sequence, body: { title }, now: now2 }, (draft) => {
      draft.account(account2);
      if (title !== "" && !this.titles(account2, now2).includes(title)) throw Error("Weekly title expired before confirmation");
      draft.state(`competition:title_choice:${account2}`, { title });
      return { selected: true };
    });
  }
  /** Called after due cash settlement/refill. All tied budgets move together;
   * no account receives an automatic20coin grant. */
  fundCharters(now2) {
    checkedCoins(now2, "Charter funding time");
    const result = this.latestResult();
    if (!result || result.status !== "FROZEN" || result.charterStatus !== "PENDING") return false;
    if (now2 >= result.charterExpiresAt) {
      this.expireCharters(now2);
      return false;
    }
    const needed = checkedCoinSum(result.wealthWinners.map(() => 20), "all tied Charter budgets");
    if ((this.gateway.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins ?? 0) < needed) return false;
    const issuer = `charter_funding:${result.weekKey}`;
    return this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { weekKey: result.weekKey }, now: now2 }, (draft) => {
      const saved = validateResult(draft.data(resultKey(result.weekKey)), result.weekKey);
      if (saved.charterStatus !== "PENDING" || now2 >= saved.charterExpiresAt) throw Error("Charter period changed before funding");
      if ((draft.hold(ROYAL_FREE_HOLD)?.coins ?? 0) < needed) throw Error("Full tied Charter backing is unavailable");
      for (const teamId of saved.wealthWinners) {
        const snapshot = draft.data(snapshotKey(saved.weekKey, teamId));
        if (!snapshot || snapshot.teamId !== teamId || snapshot.weekKey !== saved.weekKey) throw Error("Winning snapshot is unavailable");
        const key2 = charterKey(saved.weekKey, teamId), charter = {
          version: 1,
          weekKey: saved.weekKey,
          teamId,
          activatedAt: now2,
          expiresAt: saved.charterExpiresAt,
          status: "ACTIVE",
          beneficiaries: snapshot.members.map((m) => m.accountId),
          spentCoins: 0,
          halfCarry: []
        };
        if (draft.hold(key2)) throw Error("Charter was already reserved");
        draft.move(ROYAL_FREE_HOLD, key2, "ROYAL_TREASURY", 20);
        draft.put(key2, "ROYAL_TREASURY", 20, validateCharter(charter, 20));
        for (const account2 of charter.beneficiaries) draft.state(beneficiaryKey(account2), { charterId: key2 });
      }
      saved.charterStatus = "FUNDED";
      draft.state(resultKey(saved.weekKey), saved);
      return true;
    });
  }
  expireCharters(now2) {
    checkedCoins(now2, "Charter expiry time");
    const result = this.latestResult();
    if (!result || result.status !== "FROZEN" || !["PENDING", "FUNDED"].includes(result.charterStatus) || now2 < result.charterExpiresAt) return;
    const issuer = `charter_expiry:${result.weekKey}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { weekKey: result.weekKey }, now: now2 }, (draft) => {
      const saved = validateResult(draft.data(resultKey(result.weekKey)), result.weekKey);
      this.expireChartersInDraft(draft, saved, now2);
      return { expired: true };
    });
  }
  expireChartersInDraft(draft, saved, now2) {
    if (now2 < saved.charterExpiresAt || !["PENDING", "FUNDED"].includes(saved.charterStatus)) return;
    if (saved.charterStatus === "FUNDED") for (const teamId of saved.wealthWinners) {
      const key2 = charterKey(saved.weekKey, teamId), hold = draft.hold(key2), raw = draft.data(key2);
      if (!hold || !raw) throw Error("Expired Charter backing missing");
      const charter = validateCharter(raw, hold.coins);
      if (hold.coins) draft.move(key2, ROYAL_FREE_HOLD, "ROYAL_TREASURY", hold.coins);
      charter.status = "EXPIRED";
      draft.put(key2, "ROYAL_TREASURY", 0, charter);
    }
    saved.charterStatus = "EXPIRED";
    draft.state(resultKey(saved.weekKey), saved);
  }
  expirePreviousCharters(draft, now2) {
    const previous = draft.data("competition:latest");
    if (!previous) return;
    const result = validateResult(draft.data(resultKey(previous.weekKey)), previous.weekKey);
    this.expireChartersInDraft(draft, result, now2);
  }
  teamSnapshot(weekKey, teamId) {
    weekFromKey(weekKey);
    const team = this.gateway.read(snapshotKey(weekKey, teamId));
    if (team && (team.version !== 1 || team.weekKey !== weekKey || team.teamId !== teamId || !Array.isArray(team.members) || team.members.length < 1 || team.members.length > 4 || new Set(team.members.map((m) => m.accountId)).size !== team.members.length || !team.members.some((m) => m.accountId === team.leader) || !Number.isSafeInteger(team.wealth) || team.wealth < 0 || !Number.isSafeInteger(team.kills) || team.kills < 0)) throw Error("Invalid frozen winning roster");
    return team;
  }
  holdCutoff(draft, weekKey, now2, reason) {
    const existing = draft.data(resultKey(weekKey));
    if (existing) return validateResult(existing, weekKey);
    const week = weekFromKey(weekKey);
    if (typeof reason !== "string" || !reason || reason.length > 300) throw Error("Invalid weekly review reason");
    const held = {
      version: 1,
      weekKey,
      cutoffAt: week.cutoffAt,
      recordedAt: now2,
      status: "HELD",
      reason,
      teamIds: [],
      wealthWinners: [],
      wildernessWinners: [],
      topMerchants: [],
      topHunters: [],
      charterStatus: "NONE",
      charterExpiresAt: competitionWeek(week.nextStartAt).cutoffAt
    };
    this.expirePreviousCharters(draft, now2);
    draft.state(resultKey(weekKey), validateResult(held, weekKey));
    draft.state("competition:latest", { weekKey });
    return held;
  }
  /** Invoked only by the shared cutoff guard, before any due wallet payment.
   * Wealth must come from the existing verified all-account ranking adapter. */
  freezeCutoff(draft, weekKey, now2, wealth) {
    const existing = draft.data(resultKey(weekKey));
    if (existing) return validateResult(existing, weekKey);
    const week = weekFromKey(weekKey), launch = validLaunch(draft.data(LAUNCH));
    if (!launch || week.startAt < launch.firstWeekStartAt || now2 < week.cutoffAt) throw Error("Competition week is not due");
    if (!Array.isArray(wealth) || wealth.length !== draft.accounts.size || new Set(wealth.map((e) => e.accountId)).size !== wealth.length) throw Error("Verified wealth must include every registered account once");
    const balances = /* @__PURE__ */ new Map();
    for (const entry of wealth) {
      const account2 = draft.accounts.get(entry.accountId);
      if (!account2 || entry.availableCoins !== account2.coins || entry.pendingCoins !== account2.pendingCoins || typeof entry.displayName !== "string" || entry.totalWealth !== checkedCoinSum([entry.availableCoins, entry.pendingCoins, entry.holdCoins], "weekly verified wealth")) throw Error("Verified wealth snapshot changed or contains unsupported ownership");
      balances.set(entry.accountId, entry);
    }
    const frozen = [];
    for (const key2 of draft.holds.keys()) {
      if (!key2.startsWith("team:record:")) continue;
      const team = draftTeam(draft, key2.slice("team:record:".length));
      if (team.disbandedAt !== void 0) continue;
      for (const member of team.members) if (readTeamMembershipSnapshot(draft, member.accountId).teamId !== team.id) throw Error("Roster changed before weekly cutoff");
      const earned = score(draft.data(scoreKey("team", weekKey, team.id)), weekKey, team.id, true);
      const snapshot = {
        version: 1,
        weekKey,
        teamId: team.id,
        name: team.name,
        tag: team.tag,
        leader: team.members.find((m) => m.role === "OWNER").accountId,
        members: team.members.map((m) => ({ accountId: m.accountId, displayName: balances.get(m.accountId).displayName })),
        wealth: checkedCoinSum(team.members.map((m) => balances.get(m.accountId).totalWealth), "weekly team wealth"),
        kills: earned.kills,
        scorers: [...earned.scorers]
      };
      frozen.push(snapshot);
      draft.state(snapshotKey(weekKey, team.id), snapshot);
    }
    const players = [...balances.keys()].map((accountId) => ({ accountId, kills: score(draft.data(scoreKey("player", weekKey, accountId)), weekKey, accountId, false).kills }));
    const wealthWinners = best(frozen, (t) => t.wealth, (t) => t.teamId);
    const result = {
      version: 1,
      weekKey,
      cutoffAt: week.cutoffAt,
      recordedAt: now2,
      status: "FROZEN",
      teamIds: frozen.map((t) => t.teamId).sort(),
      wealthWinners,
      wildernessWinners: best(frozen, (t) => t.kills, (t) => t.teamId),
      topMerchants: best(wealth, (e) => e.totalWealth, (e) => e.accountId),
      topHunters: best(players, (e) => e.kills, (e) => e.accountId),
      charterStatus: wealthWinners.length ? "PENDING" : "NONE",
      charterExpiresAt: competitionWeek(week.nextStartAt).cutoffAt
    };
    const grants = /* @__PURE__ */ new Map(), give = (account2, title) => {
      const owned = grants.get(account2) ?? [];
      if (!owned.includes(title)) owned.push(title);
      grants.set(account2, owned);
    };
    for (const teamId of result.wealthWinners) for (const member of frozen.find((t) => t.teamId === teamId).members) give(member.accountId, "Merchant Champion");
    for (const teamId of result.wildernessWinners) for (const member of frozen.find((t) => t.teamId === teamId).members) give(member.accountId, "Wilderness Champion");
    for (const account2 of result.topMerchants) give(account2, "Top Merchant");
    for (const account2 of result.topHunters) give(account2, "Top Hunter");
    for (const [account2, titles] of grants) draft.state(`competition:titles:${account2}`, { version: 1, weekKey, expiresAt: result.charterExpiresAt, titles });
    for (const teamId of result.wildernessWinners) {
      const team = frozen.find((t) => t.teamId === teamId);
      queueHuntingCache(draft, { weekKey, teamId, teamName: team.name, leader: team.leader, members: team.members.map((m) => m.accountId), createdAt: now2 });
    }
    this.expirePreviousCharters(draft, now2);
    draft.state(resultKey(weekKey), validateResult(result, weekKey));
    draft.state("competition:latest", { weekKey });
    return result;
  }
  /** Caller must use the authoritative once-per-life death-capture transition;
   * the saved credit result is reused at later monetary settlement/restart. */
  captureCredit(draft, event) {
    const launch = validLaunch(draft.data(LAUNCH));
    const no = (reason, extra = {}) => ({ eligible: false, teamPoint: false, reason, ...extra });
    if (!launch || event.now < launch.activatedAt) return no("NOT_LAUNCHED");
    if (event.serverVerified !== true) return no("UNVERIFIED");
    if (event.testDeath !== void 0 && typeof event.testDeath !== "boolean") throw Error("Invalid test-death classification");
    if (event.wilderness !== true) return no("ARENA_OR_OTHER_ZONE");
    if (event.testDeath === true) return no("TEST_DEATH");
    if (!event.killer || event.killer === event.victim) return no("NO_OPPONENT");
    if (!Number.isSafeInteger(event.lifeSequence) || event.lifeSequence < 1 || !Number.isSafeInteger(event.now) || event.now < 0 || !Number.isSafeInteger(event.now + HOUR)) throw Error("Invalid death credit identity/time");
    const { killer, victim, now: now2 } = event, attackerTeam = roster(draft, killer), victimTeam = roster(draft, victim);
    if (attackerTeam && attackerTeam.id === victimTeam?.id) return no("SAME_TEAM");
    const attacker = readTeamMembershipSnapshot(draft, killer), target = readTeamMembershipSnapshot(draft, victim);
    const former = [...attacker.formerAllies.filter((m) => m.accountId === victim), ...target.formerAllies.filter((m) => m.accountId === killer)].filter((m) => now2 < m.until);
    if (former.length) return no("FORMER_TEAMMATE", { until: Math.max(...former.map((m) => m.until)) });
    if (eveningWindow(now2).wildernessPeace) return no("PEACE");
    const key2 = `competition:credit:${victim}`, window = draft.data(key2) ?? { version: 1, victim, lastAt: 0, entries: [] };
    if (window.version !== 1 || window.victim !== victim || !Number.isSafeInteger(window.lastAt) || window.lastAt < 0 || !Array.isArray(window.entries) || window.entries.some((e) => !e.attacker || !e.group || !Number.isSafeInteger(e.until) || e.until < 0)) throw Error("Invalid hourly credit window");
    if (now2 < window.lastAt) throw Error("Death credit clock regressed; hold for review");
    const group = attackerTeam ? `team:${attackerTeam.id}` : `solo:${killer}`, active2 = window.entries.filter((e) => now2 < e.until);
    const blocked = active2.filter((e) => e.group === group || e.attacker === killer);
    if (blocked.length) return no("RECENT_VICTIM", { until: Math.max(...blocked.map((e) => e.until)), teamId: attackerTeam?.id });
    draft.state(key2, { version: 1, victim, lastAt: now2, entries: [...active2, { attacker: killer, group, until: now2 + HOUR }] });
    const week = competitionWeek(now2), result = { eligible: true, teamPoint: false, ...attackerTeam ? { teamId: attackerTeam.id } : {} };
    const recordLifetimeOnly = (kind, subject) => {
      const key3 = scoreKey(kind, "outside", subject);
      const prior = draft.data(key3);
      draft.state(key3, { kills: checkedCoinSum([prior?.kills ?? 0, 1], "all-time wilderness kills") });
    };
    if (now2 >= launch.firstWeekStartAt && week.open) {
      const individualKey = scoreKey("player", week.weekKey, killer), individual = score(draft.data(individualKey), week.weekKey, killer, false);
      bump(individual, killer, false);
      draft.state(individualKey, individual);
      result.weekKey = week.weekKey;
      if (attackerTeam) {
        const teamKey = scoreKey("team", week.weekKey, attackerTeam.id), team = score(draft.data(teamKey), week.weekKey, attackerTeam.id, true);
        result.teamPoint = bump(team, killer, true);
        if (result.teamPoint) draft.state(teamKey, team);
        else recordLifetimeOnly("team", attackerTeam.id);
      }
    } else {
      recordLifetimeOnly("player", killer);
      if (attackerTeam) recordLifetimeOnly("team", attackerTeam.id);
    }
    return result;
  }
};

// source/server-addons/economy/src/core/engine.ts
var EconomyEngine = class {
  constructor(storagePort, escrowPort, inventoryPort, customConfig, columnAllocator) {
    this.storagePort = storagePort;
    this.escrowPort = escrowPort;
    this.inventoryPort = inventoryPort;
    this.columnAllocator = columnAllocator;
    this.config = { ...DEFAULT_ECONOMY_CONFIG, ...customConfig };
    this.storageManager = new StorageManager(this.storagePort, this.config);
    this.ledger = new Ledger(this.config);
  }
  stallCustodyGuard;
  installStallCustodyGuard(guard) {
    if (this.stallCustodyGuard && this.stallCustodyGuard !== guard) throw Error("Stall custody guard already installed");
    this.stallCustodyGuard = guard;
  }
  isStallCustodyReady(stallId) {
    try {
      return !this.stallCustodyGuard || this.stallCustodyGuard(stallId);
    } catch {
      return false;
    }
  }
  stallCustodyBlocked(stallId) {
    return this.isStallCustodyReady(stallId) ? null : fail("READ_ONLY_MODE", "Listing shelf originals must finish recall before this stall can change");
  }
  catalogQualified;
  installCatalogQualification(check) {
    if (this.catalogQualified && this.catalogQualified !== check) throw Error("Catalog qualification already has an owner");
    this.catalogQualified = check;
    return () => {
      if (this.catalogQualified === check) this.catalogQualified = void 0;
    };
  }
  financialCoordinator;
  financialClock = Date.now;
  enteringFinance = false;
  nativeDeathCaptureAt;
  /** Only the gateway's zero-wallet native death capture uses this synchronous
   * scope. Observation before22:00 stays ordered before that cutoff even if the
   * clock crosses while the callback commits; later payouts use the real clock. */
  withNativeDeathCaptureTime(observedAt, transition) {
    if (!this.financialCoordinator) return transition();
    if (this.nativeDeathCaptureAt !== void 0 || !Number.isSafeInteger(observedAt) || observedAt < 0 || observedAt > this.financialClock()) throw Error("Invalid native death capture time");
    this.nativeDeathCaptureAt = observedAt;
    try {
      return transition();
    } finally {
      this.nativeDeathCaptureAt = void 0;
    }
  }
  /** One shared evening owner. The guard runs before any draft or native
   * operation acquires mutable account/lot references. */
  installFinancialCoordinator(owner, clock = Date.now) {
    if (this.financialCoordinator && this.financialCoordinator !== owner) throw Error("A financial coordinator is already installed");
    this.financialCoordinator = owner;
    this.financialClock = clock;
    return () => {
      if (this.financialCoordinator === owner) {
        this.financialCoordinator = void 0;
        this.financialClock = Date.now;
      }
    };
  }
  enterFinancial() {
    if (!this.financialCoordinator || this.enteringFinance) return;
    this.enteringFinance = true;
    try {
      this.financialCoordinator.beforeEntry(this.nativeDeathCaptureAt ?? this.financialClock());
    } finally {
      this.enteringFinance = false;
    }
  }
  config;
  locker = new ResourceLocker();
  storageManager;
  ledger;
  shardBytesUsage = {};
  opSeq = 0;
  lotSeq = 0;
  recSeq = 0;
  frozen = false;
  freezeReason;
  fencedOpIds = /* @__PURE__ */ new Set();
  fencedAccounts = /* @__PURE__ */ new Set();
  globalFenced = false;
  saleNoticeSnapshots = /* @__PURE__ */ new WeakMap();
  getConfig() {
    return this.storageManager.isCowEnabled() ? { ...this.config, storageBackend: "cow" } : this.config;
  }
  getLedger() {
    return this.ledger;
  }
  /** Bounded maintenance outside business commits; unresolved custody stops sweeping. */
  collectStorageGarbage() {
    if (this.frozen || this.ledger.corrupted || this.ledger.operations.some((op) => op.status === "PENDING" || op.status === "QUARANTINED")) {
      return { phase: "HELD", swept: 0 };
    }
    try {
      return this.storageManager.collectGarbage();
    } catch (error) {
      this.freezeGateway(`Storage maintenance failed: ${String(error)}`);
      return { phase: "HELD", swept: 0 };
    }
  }
  isFrozen() {
    return this.frozen;
  }
  getFrozenReason() {
    return this.freezeReason;
  }
  isAccountFenced(accountId) {
    return this.globalFenced || this.fencedAccounts.has(accountId) || this.hasPendingCombatLog(accountId);
  }
  hasPendingCombatLog(accountId) {
    const hold = this.ledger.publicHolds.get(`combat:disconnect:${accountId}`);
    if (!hold) return false;
    try {
      const record = JSON.parse(hold.payload ?? "").data;
      if (record?.version === 1 && record.accountId === accountId && record.phase === "EXEMPT" && record.safety?.status === "SAFE" && typeof record.safety.requestId === "string" && record.safety.requestId.length > 0 && typeof record.safety.claimId === "string" && record.safety.claimId.length > 0 && Number.isSafeInteger(record.departedAt) && Number.isSafeInteger(record.safety.checkedAt) && record.safety.checkedAt >= record.departedAt && record.safety.checkedAt <= record.departedAt + 5e3 && record.bootId === void 0 && record.executingAt === void 0 && record.deathAcknowledged === false && record.financialAcknowledged === false && record.graveId === void 0 && record.emptyCustody === void 0) return false;
      return !(record?.version === 1 && record.accountId === accountId && record.phase === "COMPLETE" && record.deathAcknowledged === true && record.financialAcknowledged === true && (typeof record.graveId === "string" && record.graveId.length > 0 || record.emptyCustody === true));
    } catch {
      return true;
    }
  }
  getFencedOpIds() {
    return Array.from(this.fencedOpIds);
  }
  getFencedAccounts() {
    return Array.from(this.fencedAccounts);
  }
  freezeGateway(reason) {
    this.frozen = true;
    this.freezeReason = reason;
  }
  checkReady(accountIds) {
    if (this.ledger.corrupted) {
      return fail("READ_ONLY_MODE", `Ledger in read-only mode: ${this.ledger.corruptionReason ?? "data corruption"}`);
    }
    if (this.frozen) {
      return fail("READ_ONLY_MODE", `Mutation gateway is frozen: ${this.freezeReason ?? "storage write failure"}`);
    }
    if (this.globalFenced) {
      return fail("READ_ONLY_MODE", "Mutation gateway is fenced by in-flight interrupted global operation(s)");
    }
    if (accountIds === void 0) {
      if (this.fencedOpIds.size > 0) {
        return fail("READ_ONLY_MODE", "Mutation gateway is fenced by in-flight interrupted operation(s)");
      }
    } else {
      const ids = Array.isArray(accountIds) ? accountIds : [accountIds];
      for (const id2 of ids) {
        if (this.fencedAccounts.has(id2) || this.hasPendingCombatLog(id2)) {
          return fail("READ_ONLY_MODE", `Account '${id2}' is fenced by in-flight interrupted operation until explicit reconciliation`);
        }
      }
    }
    try {
      this.enterFinancial();
    } catch (error) {
      return fail("READ_ONLY_MODE", `Evening settlement must finish before this transaction: ${String(error)}`);
    }
    return null;
  }
  checkRecoveryCapacity(ownerAccountId, additionalCount = 1) {
    let totalPending = 0;
    let accountPending = 0;
    for (const rec of this.ledger.recoveries.values()) {
      if (rec.status === "PENDING" || rec.status === "BLOCKED") {
        totalPending++;
        if (rec.ownerAccountId === ownerAccountId) {
          accountPending++;
        }
      }
    }
    if (totalPending + additionalCount > this.config.maxTotalRecoveries) {
      return fail("QUARANTINE_ERROR", `Total recoveries would exceed system limit of ${this.config.maxTotalRecoveries}`);
    }
    if (accountPending + additionalCount > this.config.maxRecoveriesPerAccount) {
      return fail(
        "QUARANTINE_ERROR",
        `Account '${ownerAccountId}' would exceed recovery capacity of ${this.config.maxRecoveriesPerAccount}`
      );
    }
    return null;
  }
  validateDelivery(result, requestedCount) {
    const invalid = (reason) => ({ valid: false, deliveredCount: 0, remainderCount: requestedCount, reason });
    if (!result || result.ambiguous) return invalid("Delivery result missing or marked ambiguous");
    if (!Number.isSafeInteger(result.overflowCount) || result.overflowCount < 0) return invalid("Invalid overflow count");
    const remainder = result.remainderCount ?? result.overflowCount;
    if (!Number.isSafeInteger(remainder) || remainder < 0 || remainder !== result.overflowCount) {
      return invalid("Overflow and remainder counts disagree");
    }
    if (result.success === true) {
      if (remainder !== 0 || result.remainderItem !== void 0 || result.deliveredCount !== void 0 && result.deliveredCount !== requestedCount) {
        return invalid("Successful delivery has contradictory count or remainder evidence");
      }
      return { valid: true, deliveredCount: requestedCount, remainderCount: 0 };
    }
    const delivered = result.deliveredCount;
    if (result.success !== false || !Number.isSafeInteger(delivered) || delivered < 0 || remainder < 1 || delivered + remainder !== requestedCount) {
      return invalid("Partial delivery counts do not prove the requested amount");
    }
    const unprovenRemainder = (reason) => ({ valid: false, deliveredCount: delivered, remainderCount: remainder, reason });
    if (result.remainderItem === void 0 || result.remainderItem === null) return unprovenRemainder("Reported remainder item was absent");
    try {
      if (this.inventoryPort.createPreview(result.remainderItem).amount !== remainder) return unprovenRemainder("Remainder preview amount disagrees");
      const rawAmount = result.remainderItem.amount;
      if (typeof rawAmount === "number" && rawAmount !== remainder) return unprovenRemainder("Remainder item amount disagrees");
    } catch (error) {
      return unprovenRemainder(`Remainder inspection failed: ${String(error)}`);
    }
    return { valid: true, deliveredCount: delivered, remainderCount: remainder, remainderItem: result.remainderItem };
  }
  /**
   * Initializes the engine by synchronously loading and parsing state.
   * If corruption is detected, enters read-only mode and records actionable diagnostics.
   * Interrupted in-flight operations are detected, quarantined, and fenced against unsafe retry.
   */
  initialize() {
    try {
      const data = this.storageManager.loadAll();
      if (data === null) {
        this.ledger.generation = 1;
        this.ledger.reserveDiamonds = 0;
        this.commit();
      } else {
        this.ledger.loadFromParsed(data);
        const migratedPublicPolicy = this.reconcilePublicPolicy();
        this.shardBytesUsage = data.shardBytesUsage;
        if (!this.ledger.checkInvariant().holds) throw new Error("Reserve invariant failed; startup and migration refused");
        this.reconcileStartupOperations();
        if (data.schemaVersion === 1 || migratedPublicPolicy || data.schemaVersion < 3 && this.config.storageBackend === "cow") this.commit();
      }
      return ok(this.getDiagnostics());
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.ledger.markCorrupted(reason);
      return fail("CORRUPTED_DATA", `Failed to initialize economy ledger: ${reason}`, {
        error: reason
      });
    }
  }
  reconcilePublicPolicy() {
    let changed = false;
    const old = this.ledger.publicHolds.get("royal_treasury");
    if (old) {
      const canonical = this.ledger.publicHolds.get(TREASURY_HOLD_ID);
      if (old.kind !== "ROYAL_TREASURY" || old.status !== "HELD" || old.ownerAccountId || canonical && (canonical.kind !== "ROYAL_TREASURY" || canonical.status !== "HELD" || canonical.ownerAccountId))
        throw new Error("Conflicting Royal Treasury migration identity");
      this.ledger.publicHolds.set(TREASURY_HOLD_ID, {
        ...canonical,
        holdId: TREASURY_HOLD_ID,
        kind: "ROYAL_TREASURY",
        status: "HELD",
        coins: checkedCoinSum([canonical?.coins ?? 0, old.coins], "Treasury migration"),
        revision: Math.max(canonical?.revision ?? 0, old.revision) + 1,
        createdAt: Math.min(canonical?.createdAt ?? old.createdAt, old.createdAt)
      });
      this.ledger.publicHolds.delete("royal_treasury");
      changed = true;
    }
    for (const auction of this.ledger.auctions.values()) {
      if (auction.status !== "OPEN" || auction.timingPolicyVersion !== void 0) continue;
      const civil = utcEpochToChicagoCivil(auction.startEpochMs);
      const window = crownAuctionWindow(civil.dateKey, 1);
      this.ledger.auctions.set(auction.id, {
        ...auction,
        timingPolicyVersion: 2,
        scheduledEndEpochMs: window.endEpochMs,
        endEpochMs: window.endEpochMs,
        settlementEpochMs: window.settlementEpochMs,
        extensionsCount: 0,
        revision: auction.revision + 1
      });
      changed = true;
    }
    return changed;
  }
  reconcileStartupOperations() {
    this.fencedOpIds.clear();
    this.fencedAccounts.clear();
    this.globalFenced = false;
    let pendingCount = 0;
    for (const op of this.ledger.operations) {
      if (op.status === "PENDING") {
        op.status = "QUARANTINED";
        op.failureReason = `INTERRUPTED_AT_STARTUP: In-flight operation fenced at generation ${op.generation}`;
        this.fencedOpIds.add(op.opId);
        if (op.type === "AUCTION_CLAIM" && typeof op.details.claimId === "string") {
          const claim = this.ledger.auctionClaims.get(op.details.claimId);
          if (claim && claim.status !== "CLAIMED") {
            claim.status = "BLOCKED";
            claim.operationId = op.opId;
          }
        }
        pendingCount++;
      } else if (op.status === "QUARANTINED") {
        this.fencedOpIds.add(op.opId);
      }
    }
    this.recomputeFences();
    if (pendingCount > 0) {
      this.commit();
    }
  }
  recomputeFences() {
    this.fencedAccounts.clear();
    this.globalFenced = false;
    for (const opId of this.fencedOpIds) {
      const op = this.ledger.operations.find((o) => o.opId === opId);
      if (!op) continue;
      if (!op.affectedAccounts || op.affectedAccounts.length === 0 || op.type === "COMMISSION_BANK" || op.type === "DECOMMISSION_BANK") {
        this.globalFenced = true;
      }
      if (op.affectedAccounts && op.affectedAccounts.length > 0) {
        for (const accId of op.affectedAccounts) {
          this.fencedAccounts.add(accId);
        }
      }
      if (op.initiatorAccountId && op.initiatorAccountId !== "system") {
        this.fencedAccounts.add(op.initiatorAccountId);
      }
    }
  }
  reconcileFencedOperation(adminId, opId, action, reason) {
    if (this.ledger.corrupted) {
      return fail("READ_ONLY_MODE", `Ledger in read-only mode: ${this.ledger.corruptionReason}`);
    }
    if (this.frozen) {
      return fail("READ_ONLY_MODE", `Mutation gateway is frozen: ${this.freezeReason}`);
    }
    const op = this.ledger.operations.find((o) => o.opId === opId);
    if (!op || !this.fencedOpIds.has(opId)) {
      return fail("QUARANTINE_ERROR", `Operation '${opId}' is not currently fenced`);
    }
    op.status = action === "RESOLVE" ? "COMMITTED" : "FAILED";
    if (op.type === "TRANSFER") {
      const sender = this.ledger.accounts.get(op.initiatorAccountId);
      const sequence = Number(op.details.requestId);
      if (sender && Number.isSafeInteger(sequence) && sequence > 0) {
        sender.lastTransferSequence = Math.max(sender.lastTransferSequence ?? 0, sequence);
      }
    }
    const auditEvidence = reason && reason.trim().length > 0 ? `: ${reason.trim()}` : "";
    op.failureReason = `${op.failureReason ?? ""} [RECONCILED: ${action} by ${adminId}${auditEvidence}]`;
    this.fencedOpIds.delete(opId);
    this.recomputeFences();
    this.ledger.pruneOperations();
    try {
      this.commit();
    } catch (err) {
      return fail("STORAGE_ERROR", `Failed to commit operation reconciliation: ${String(err)}`);
    }
    return ok(op);
  }
  quarantineOperation(op, reason) {
    op.status = "QUARANTINED";
    op.failureReason = reason;
    this.fencedOpIds.add(op.opId);
    this.recomputeFences();
  }
  commit(allowIfFrozen = false, persistencePhase = "FINAL") {
    if (this.ledger.corrupted) {
      throw new EconomyError("READ_ONLY_MODE", "Cannot commit mutations to corrupted ledger");
    }
    if (this.frozen && !allowIfFrozen) {
      throw new EconomyError("READ_ONLY_MODE", `Cannot commit mutations to frozen gateway: ${this.freezeReason}`);
    }
    if (this.financialCoordinator) {
      try {
        this.financialCoordinator.beforeCommit(this.ledger, this.nativeDeathCaptureAt ?? this.financialClock());
      } catch (error) {
        this.freezeGateway(`Evening commit checkpoint failed: ${String(error)}`);
        throw error;
      }
    }
    for (const account2 of this.ledger.accounts.values()) if (!account2.centralBankerMilestoneEligible && account2.coins + account2.pendingCoins >= 500) {
      account2.centralBankerMilestoneEligible = true;
      account2.revision++;
      account2.updatedAt = Date.now();
    }
    for (const operation of this.ledger.operations) {
      if (operation.status === "QUARANTINED") this.fencedOpIds.add(operation.opId);
    }
    this.recomputeFences();
    this.ledger.pruneOperations();
    this.ledger.generation++;
    try {
      this.shardBytesUsage = this.storageManager.saveAll({
        generation: this.ledger.generation,
        reserveDiamonds: this.ledger.reserveDiamonds,
        bankCommission: this.ledger.bankCommission,
        accounts: Array.from(this.ledger.accounts.values()),
        stalls: Array.from(this.ledger.stalls.values()),
        lots: Array.from(this.ledger.lots.values()),
        recoveries: Array.from(this.ledger.recoveries.values()),
        operations: this.ledger.operations,
        monetary: this.ledger.monetary,
        publicHolds: Array.from(this.ledger.publicHolds.values()),
        auctionCalendar: this.ledger.auctionCalendar,
        auctions: Array.from(this.ledger.auctions.values()),
        auctionClaims: Array.from(this.ledger.auctionClaims.values())
      }, persistencePhase);
    } catch (err) {
      this.freezeGateway(`Storage write failed at generation ${this.ledger.generation}: ${String(err)}`);
      throw err;
    }
  }
  /**
   * Persists a unique operation intent BEFORE any external inventory or escrow side effects.
   * If persistence fails, the gateway is frozen immediately, preventing contradictory success.
   */
  createAndPersistIntent(type, initiatorAccountId, details, affectedAccounts = []) {
    let pendingCount = 0;
    let unresolvedCount = 0;
    for (const op2 of this.ledger.operations) {
      if (op2.status === "PENDING") {
        pendingCount++;
        unresolvedCount++;
      } else if (op2.status === "QUARANTINED") {
        unresolvedCount++;
      }
    }
    if (pendingCount > 0) {
      throw new EconomyError(
        "READ_ONLY_MODE",
        `Cannot persist new intent: ${pendingCount} pending operation(s) in flight`
      );
    }
    if (unresolvedCount >= this.config.maxTotalRecoveries) {
      throw new EconomyError(
        "QUARANTINE_ERROR",
        `Cannot persist new intent: unresolved operations limit of ${this.config.maxTotalRecoveries} exceeded`
      );
    }
    const beforeRevisions = {};
    const afterRevisions = {};
    for (const accId of affectedAccounts) {
      const acc = this.ledger.accounts.get(accId);
      if (acc) {
        beforeRevisions[accId] = acc.revision;
        afterRevisions[accId] = acc.revision + 1;
      }
    }
    const op = {
      opId: this.generateOpId(type),
      type,
      status: "PENDING",
      initiatorAccountId,
      timestamp: Date.now(),
      details,
      affectedAccounts,
      beforeRevisions,
      afterRevisions,
      generation: this.ledger.generation
    };
    this.ledger.appendOperation(op);
    this.commit(false, "INTENT");
    return op;
  }
  // ==========================================
  // BANK COMMISSIONING & STATUS
  // ==========================================
  commissionBank(adminId, origin, bounds, structureHash, dimension) {
    const blocked = this.checkReady();
    if (blocked) return blocked;
    return this.locker.withLocks(["global:bank"], () => {
      let intent;
      try {
        intent = this.createAndPersistIntent("COMMISSION_BANK", adminId, {
          origin,
          bounds,
          structureHash,
          dimension
        });
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist commission intent: ${String(err)}`);
      }
      const record = {
        commissioned: true,
        origin,
        bounds,
        structureHash,
        dimension,
        commissionedAt: Date.now(),
        commissionedBy: adminId
      };
      this.ledger.bankCommission = record;
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit bank commission: ${String(err)}`);
      }
      return ok(record);
    });
  }
  decommissionBank(adminId) {
    const blocked = this.checkReady();
    if (blocked) return blocked;
    return this.locker.withLocks(["global:bank"], () => {
      let intent;
      try {
        intent = this.createAndPersistIntent("DECOMMISSION_BANK", adminId, {});
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist decommission intent: ${String(err)}`);
      }
      this.ledger.bankCommission = null;
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit bank decommission: ${String(err)}`);
      }
      return ok(void 0);
    });
  }
  getBankCommission() {
    return this.ledger.bankCommission;
  }
  // ==========================================
  // ACCOUNT APIS
  // ==========================================
  getOrCreateAccount(accountId, displayName) {
    let acc = this.ledger.accounts.get(accountId);
    if (!acc) {
      this.enterFinancial();
      if (this.ledger.corrupted || this.frozen || this.globalFenced || this.fencedAccounts.has(accountId)) {
        throw new EconomyError("READ_ONLY_MODE", "Cannot create account in read-only / frozen / fenced mode");
      }
      const sanitizedName = this.sanitizeDisplayName(displayName || accountId);
      acc = {
        accountId,
        displayName: sanitizedName,
        coins: 0,
        pendingCoins: 0,
        lifetimeSalesCoins: 0,
        salesTrackedSince: Date.now(),
        revision: 1,
        firstListingMilestonePending: false,
        hasListedBefore: false,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      this.ledger.accounts.set(accountId, acc);
      this.commit();
    }
    return acc;
  }
  getAccount(accountId) {
    return this.ledger.accounts.get(accountId) ?? null;
  }
  updateDisplayName(accountId, newDisplayName) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`acc:${accountId}`], () => {
      const acc = this.ledger.accounts.get(accountId);
      if (!acc) return fail("ACCOUNT_NOT_FOUND", `Account '${accountId}' not found`);
      const sanitized = this.sanitizeDisplayName(newDisplayName);
      acc.displayName = sanitized;
      acc.revision++;
      acc.updatedAt = Date.now();
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit display name update: ${String(err)}`);
      }
      return ok(acc);
    });
  }
  getBalance(accountId) {
    const acc = this.ledger.accounts.get(accountId);
    if (!acc) return fail("ACCOUNT_NOT_FOUND", `Account '${accountId}' not found`);
    return ok({
      coins: acc.coins,
      pendingCoins: acc.pendingCoins,
      totalWealth: totalWealth(acc),
      lifetimeSalesCoins: acc.lifetimeSalesCoins,
      salesTrackedSince: acc.salesTrackedSince,
      diamondEquivalent: Math.floor(acc.coins / this.config.diamondToCoinRate),
      firstListingMilestonePending: acc.firstListingMilestonePending,
      revision: acc.revision
    });
  }
  /** Ledger-only transfer; runtime must enforce physical teller proximity. */
  collectEarnings(accountId, expectedRevision) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`acc:${accountId}`], () => {
      const account2 = this.ledger.accounts.get(accountId);
      if (!account2) return fail("ACCOUNT_NOT_FOUND", "Account not found");
      if (expectedRevision !== void 0 && expectedRevision !== account2.revision) return fail("STALE_REVISION", "Balance changed; review earnings again");
      if (account2.pendingCoins === 0) return ok({ collectedCoins: 0, availableCoins: account2.coins });
      const amount = account2.pendingCoins;
      try {
        const intent = this.createAndPersistIntent("COLLECT_EARNINGS", accountId, { amount }, [accountId]);
        account2.coins += amount;
        account2.pendingCoins = 0;
        account2.revision++;
        account2.updatedAt = Date.now();
        intent.status = "COMMITTED";
        this.commit();
        return ok({ collectedCoins: amount, availableCoins: account2.coins, opId: intent.opId });
      } catch (error) {
        return fail("STORAGE_ERROR", `Earnings collection held: ${String(error)}`);
      }
    });
  }
  clearMilestonePending(accountId) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`acc:${accountId}`], () => {
      const acc = this.ledger.accounts.get(accountId);
      if (!acc) return fail("ACCOUNT_NOT_FOUND", `Account '${accountId}' not found`);
      if (acc.firstListingMilestonePending) {
        acc.firstListingMilestonePending = false;
        acc.revision++;
        acc.updatedAt = Date.now();
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to commit milestone clear: ${String(err)}`);
        }
      }
      return ok(void 0);
    });
  }
  // ==========================================
  // TELLER APIS (1:10 RATIO)
  // ==========================================
  /** Operator authorization is enforced by the runtime before invoking this API. */
  configureCrownCalendar(adminId, calendarId, firstChicagoDate, now2 = Date.now()) {
    const blocked = this.checkReady();
    if (blocked) return blocked;
    if (!this.storageManager.isCowEnabled()) return fail("READ_ONLY_MODE", "Crown auctions require the development COW gateway");
    try {
      validateAuctionCalendar({ calendarId, firstChicagoDate, configuredBy: adminId, configuredAt: now2 });
    } catch (error) {
      return fail("INVALID_AMOUNT", String(error));
    }
    return this.locker.withLocks(["global:crown-auction"], () => {
      if (this.ledger.auctionCalendar?.calendarId === calendarId) return fail("INVALID_AMOUNT", "Calendar ID is already configured");
      if (Array.from(this.ledger.auctions.values()).some((a) => a.status === "OPEN")) return fail("READ_ONLY_MODE", "Settle existing auctions before changing the calendar");
      if (Array.from(this.ledger.auctions.values()).some((a) => a.calendarId === calendarId)) return fail("INVALID_AMOUNT", "Do not reuse an old calendar ID");
      let intent;
      try {
        intent = this.createAndPersistIntent("AUCTION_CONFIGURE", adminId, { calendarId, firstChicagoDate });
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      this.ledger.auctionCalendar = { calendarId, firstChicagoDate, configuredBy: adminId, configuredAt: now2 };
      intent.status = "COMMITTED";
      try {
        this.commit();
        return ok(void 0);
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
    });
  }
  openCrownAuction(now2 = Date.now()) {
    const blocked = this.checkReady();
    if (blocked) return blocked;
    const calendar = this.ledger.auctionCalendar;
    if (!calendar) return ok(null);
    let day;
    try {
      day = crownDayAt(calendar.firstChicagoDate, now2);
    } catch (error) {
      return fail("INVALID_AMOUNT", String(error));
    }
    if (day === null) return ok(null);
    const timingPolicyVersion = this.ledger.publicHolds.has("competition:launch") ? 3 : 2;
    const window = crownAuctionWindow(calendar.firstChicagoDate, day, timingPolicyVersion);
    if (now2 < window.startEpochMs || now2 >= window.endEpochMs) return ok(null);
    const id2 = `crown:${calendar.calendarId}:${day}`;
    return this.locker.withLocks(["global:crown-auction"], () => {
      const existing = this.ledger.auctions.get(id2);
      if (existing) return ok({ ...existing });
      if (Array.from(this.ledger.auctions.values()).some((a) => a.status === "OPEN")) return fail("READ_ONLY_MODE", "Prior auction settlement is pending");
      let intent;
      try {
        intent = this.createAndPersistIntent("AUCTION_OPEN", "system", { auctionId: id2, day });
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      const auction = {
        id: id2,
        recordType: "AUCTION",
        calendarId: calendar.calendarId,
        day,
        startEpochMs: window.startEpochMs,
        scheduledEndEpochMs: window.endEpochMs,
        endEpochMs: window.endEpochMs,
        timingPolicyVersion,
        settlementEpochMs: window.settlementEpochMs,
        extensionsCount: 0,
        revision: 1,
        currentBid: 0,
        highBidderAccountId: null,
        status: "OPEN"
      };
      this.ledger.auctions.set(id2, auction);
      intent.status = "COMMITTED";
      try {
        this.commit();
        return ok({ ...auction });
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
    });
  }
  bidCrownAuction(accountId, auctionId, amount, requestSequence, expectedRevision, now2 = Date.now()) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    if (!Number.isSafeInteger(amount) || amount < 10 || !Number.isSafeInteger(requestSequence) || requestSequence < 1 || !Number.isSafeInteger(now2)) return fail("INVALID_AMOUNT", "Invalid auction bid");
    const preliminary = this.ledger.auctions.get(auctionId);
    if (!preliminary) return fail("INVALID_AMOUNT", "Auction is not open");
    const affected = [accountId, ...preliminary.highBidderAccountId ? [preliminary.highBidderAccountId] : []];
    const fenced = this.checkReady(affected);
    if (fenced) return fenced;
    return this.locker.withLocks(["global:crown-auction", ...affected.map((id2) => `acc:${id2}`)], () => {
      const auction = this.ledger.auctions.get(auctionId), bidder = this.ledger.accounts.get(accountId);
      if (!bidder) return fail("ACCOUNT_NOT_FOUND", "Visit a teller before bidding");
      if (!bidder.bankCardActivated) return fail("READ_ONLY_MODE", "Activate your Bank Card before bidding");
      if (auction.status !== "OPEN" || now2 < auction.startEpochMs || now2 >= auction.endEpochMs) return fail("INVALID_AMOUNT", "Auction is closed");
      if (auction.revision !== expectedRevision) return fail("STALE_REVISION", "Auction changed; review the current high bid");
      if (requestSequence <= (bidder.lastAuctionBidSequence ?? 0)) return fail("STALE_REVISION", "Bid request was already consumed");
      if (amount < crownMinimumBid(auction.currentBid)) return fail("INVALID_AMOUNT", `Minimum bid is ${crownMinimumBid(auction.currentBid)} coins`);
      const previousId = auction.highBidderAccountId, previous = previousId ? this.ledger.accounts.get(previousId) : null;
      const increase = amount - (previousId === accountId ? auction.currentBid : 0);
      if (increase > bidder.coins) return fail("INSUFFICIENT_FUNDS", "Available coins do not cover this bid");
      if (amount > this.config.maxBalanceCoins) return fail("BALANCE_OVERFLOW", "Bid exceeds account cap");
      const oldHold = this.ledger.publicHolds.get(`bid:${auctionId}`);
      if (auction.currentBid > 0 && (!previous || !oldHold || oldHold.coins !== auction.currentBid || oldHold.ownerAccountId !== previousId)) return fail("CORRUPTED_DATA", "Prior bid escrow missing");
      let evidence;
      try {
        evidence = prepareAcceptedCrownBid(this.ledger.publicHolds, auctionId, accountId, amount, auction.revision + 1, now2);
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      let intent;
      try {
        intent = this.createAndPersistIntent("AUCTION_BID", accountId, { auctionId, amount, requestSequence, previousId, previousBid: auction.currentBid }, affected);
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      bidder.coins -= increase;
      bidder.lastAuctionBidSequence = requestSequence;
      bidder.revision++;
      bidder.updatedAt = now2;
      if (previous && previousId !== accountId) {
        if (totalWealth(previous) + auction.currentBid <= this.config.maxBalanceCoins) {
          previous.coins += auction.currentBid;
          previous.revision++;
          previous.updatedAt = now2;
        } else this.ledger.publicHolds.set(`refund:${intent.opId}`, {
          holdId: `refund:${intent.opId}`,
          kind: "PROTECTED_REFUND",
          ownerAccountId: previousId,
          operationId: intent.opId,
          coins: auction.currentBid,
          status: "HELD",
          revision: 1,
          createdAt: now2
        });
      }
      this.ledger.publicHolds.set(`bid:${auctionId}`, {
        holdId: `bid:${auctionId}`,
        kind: "AUCTION_ESCROW",
        ownerAccountId: accountId,
        operationId: intent.opId,
        coins: amount,
        status: "HELD",
        revision: (oldHold?.revision ?? 0) + 1,
        createdAt: oldHold?.createdAt ?? now2
      });
      this.ledger.monetary.publicHeldCoins = checkedCoinSum(Array.from(this.ledger.publicHolds.values(), (h) => h.status === "HELD" ? h.coins : 0), "public holds");
      auction.currentBid = amount;
      auction.highBidderAccountId = accountId;
      auction.revision++;
      this.ledger.publicHolds.set(evidence.holdId, evidence);
      if (auction.timingPolicyVersion === void 0 && auction.endEpochMs - now2 <= 12e4 && auction.extensionsCount < 5) {
        auction.endEpochMs += 18e4;
        auction.extensionsCount++;
      }
      intent.status = "COMMITTED";
      try {
        this.commit();
        return ok({ ...auction });
      } catch (error) {
        return fail("STORAGE_ERROR", `Bid held for recovery: ${String(error)}`);
      }
    });
  }
  settleCrownAuction(auctionId, now2 = Date.now()) {
    const blocked = this.checkReady();
    if (blocked) return blocked;
    return this.locker.withLocks(["global:crown-auction", "global:royal-treasury"], () => {
      const auction = this.ledger.auctions.get(auctionId);
      if (!auction) return fail("INVALID_AMOUNT", "Auction missing");
      if (auction.status !== "OPEN") return ok(void 0);
      if (!Number.isSafeInteger(now2) || now2 < (auction.settlementEpochMs ?? auction.endEpochMs)) return fail("INVALID_AMOUNT", "Auction rewards settle at the saved settlement time");
      const bid = this.ledger.publicHolds.get(`bid:${auctionId}`);
      if (auction.currentBid > 0 && (!bid || bid.coins !== auction.currentBid || bid.ownerAccountId !== auction.highBidderAccountId)) return fail("CORRUPTED_DATA", "Funded winning bid missing");
      const treasury = this.ledger.publicHolds.get(TREASURY_HOLD_ID);
      const nextTreasury = checkedCoinSum([treasury?.coins ?? 0, auction.currentBid], "Royal Treasury");
      let intent;
      try {
        intent = this.createAndPersistIntent("AUCTION_SETTLE", "system", { auctionId, winningBid: auction.currentBid, winner: auction.highBidderAccountId }, auction.highBidderAccountId ? [auction.highBidderAccountId] : []);
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      auction.status = auction.currentBid === 0 ? "NO_BIDS" : "SETTLED";
      auction.settledAt = now2;
      auction.revision++;
      if (auction.currentBid > 0) {
        this.ledger.publicHolds.delete(`bid:${auctionId}`);
        this.ledger.publicHolds.set(TREASURY_HOLD_ID, { holdId: TREASURY_HOLD_ID, kind: "ROYAL_TREASURY", coins: nextTreasury, status: "HELD", revision: (treasury?.revision ?? 0) + 1, createdAt: treasury?.createdAt ?? now2 });
        const id2 = `claim:${auctionId}`;
        if (this.ledger.auctionClaims.has(id2)) {
          this.freezeGateway("Duplicate auction winner claim");
          return fail("CORRUPTED_DATA", "Winner claim already exists");
        }
        this.ledger.auctionClaims.set(id2, {
          id: id2,
          recordType: "AUCTION_CLAIM",
          auctionId,
          winnerAccountId: auction.highBidderAccountId,
          day: auction.day,
          winningBidAmount: auction.currentBid,
          settledAt: now2,
          status: "PENDING",
          catalogVersion: 1,
          rewardSpec: JSON.stringify(CROWN_LOTS[auction.day - 1])
        });
      }
      intent.status = "COMMITTED";
      try {
        this.commit();
        return ok(void 0);
      } catch (error) {
        return fail("STORAGE_ERROR", `Auction settlement held: ${String(error)}`);
      }
    });
  }
  /** Exact observed items/capacity must be prepared before this durable claim boundary. */
  deliverCrownClaim(accountId, claimId, prepared, now2 = Date.now()) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`acc:${accountId}`, `crown-claim:${claimId}`], () => {
      const claim = this.ledger.auctionClaims.get(claimId);
      if (!claim || claim.winnerAccountId !== accountId) return fail("INVALID_AMOUNT", "Auction claim not owned by this account");
      if (claim.status === "CLAIMED") return ok({ claimId, operationId: claim.operationId, status: "CLAIMED", day: claim.day });
      if (claim.status !== "PENDING") return fail("QUARANTINE_ERROR", "Auction delivery needs investigation; do not retry");
      if (claim.catalogVersion !== 1 || claim.rewardSpec !== JSON.stringify(CROWN_LOTS[claim.day - 1])) return fail("QUARANTINE_ERROR", "Saved auction reward definition requires review before delivery");
      if (!prepared.nativeQualified || !prepared.hasCapacity || prepared.day !== claim.day || typeof prepared.manifest !== "string" || !prepared.manifest || prepared.manifest.length > 3e3 || !Number.isSafeInteger(now2) || now2 < claim.settledAt)
        return fail("INVALID_AMOUNT", "Qualified exact reward and full inventory capacity are required before claiming");
      let intent;
      try {
        intent = this.createAndPersistIntent("AUCTION_CLAIM", accountId, { claimId, day: claim.day, manifest: prepared.manifest }, [accountId]);
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      claim.status = "DELIVERY_INTENT";
      claim.operationId = intent.opId;
      let result = "AMBIGUOUS";
      try {
        result = prepared.deliver(intent.opId);
      } catch {
      }
      if (result === "DELIVERED") {
        claim.status = "CLAIMED";
        claim.claimedAt = now2;
        intent.status = "COMMITTED";
      } else if (result === "NOT_DELIVERED") {
        claim.status = "PENDING";
        delete claim.operationId;
        intent.status = "FAILED";
        intent.failureReason = "Native adapter proved zero delivery";
      } else {
        claim.status = "BLOCKED";
        this.quarantineOperation(intent, "Auction item delivery ambiguous; native custody proof required");
      }
      try {
        this.commit();
      } catch (error) {
        return fail("STORAGE_ERROR", `Auction delivery fenced after publication failure: ${String(error)}`);
      }
      if (result !== "DELIVERED") return fail("QUARANTINE_ERROR", result === "NOT_DELIVERED" ? "Nothing delivered; capacity changed" : "Delivery ambiguous; claim blocked for investigation");
      return ok({ claimId, operationId: intent.opId, status: "CLAIMED", day: claim.day });
    });
  }
  collectProtectedRefund(accountId, holdId) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`acc:${accountId}`, `hold:${holdId}`], () => {
      const hold = this.ledger.publicHolds.get(holdId), account2 = this.ledger.accounts.get(accountId);
      if (!hold || hold.kind !== "PROTECTED_REFUND" || hold.ownerAccountId !== accountId || hold.status !== "HELD" || !account2) return fail("INVALID_AMOUNT", "Protected refund not available");
      const amount = hold.coins;
      if (totalWealth(account2) + amount > this.config.maxBalanceCoins) return fail("BALANCE_OVERFLOW", "Free balance headroom before collecting this protected refund");
      let intent;
      try {
        intent = this.createAndPersistIntent("AUCTION_BID", accountId, { collectRefund: holdId, amount }, [accountId]);
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      account2.coins += amount;
      account2.revision++;
      this.ledger.publicHolds.delete(holdId);
      this.ledger.monetary.publicHeldCoins -= amount;
      intent.status = "COMMITTED";
      try {
        this.commit();
        return ok(amount);
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
    });
  }
  /** Free teller activation; it reserves no stall, column or job storage. */
  activateBankCard(accountId) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`acc:${accountId}`], () => {
      const account2 = this.ledger.accounts.get(accountId);
      if (!account2) return fail("ACCOUNT_NOT_FOUND", "Visit a teller to register your account");
      if (account2.bankCardActivated) return ok(void 0);
      let intent;
      try {
        intent = this.createAndPersistIntent("ACTIVATE_CARD", accountId, {}, [accountId]);
      } catch (error) {
        return fail("STORAGE_ERROR", `Card activation intent not saved: ${String(error)}`);
      }
      account2.bankCardActivated = true;
      account2.revision++;
      account2.updatedAt = Date.now();
      intent.status = "COMMITTED";
      intent.afterRevisions[accountId] = account2.revision;
      try {
        this.commit();
      } catch (error) {
        return fail("STORAGE_ERROR", `Card activation held for recovery: ${String(error)}`);
      }
      return ok(void 0);
    });
  }
  /** Account IDs must be resolved by the authenticated caller; names are never IDs. */
  transferCoins(senderId, recipientId, amountCoins, requestId, expectedRevisions) {
    const blocked = this.checkReady([senderId, recipientId]);
    if (blocked) return blocked;
    if (!senderId || !recipientId || senderId === recipientId || !Number.isSafeInteger(amountCoins) || amountCoins < 1 || typeof requestId !== "string" || !/^[1-9][0-9]{0,14}$/.test(requestId) || !Number.isSafeInteger(Number(requestId))) {
      return fail("INVALID_AMOUNT", "Choose distinct registered accounts, a positive integer amount and a valid request ID");
    }
    return this.locker.withLocks([`acc:${senderId}`, `acc:${recipientId}`], () => {
      const previous = this.ledger.operations.find((op) => op.type === "TRANSFER" && op.initiatorAccountId === senderId && op.details.requestId === requestId);
      if (previous) {
        if (previous.details.recipientId !== recipientId || previous.details.amountCoins !== amountCoins) {
          return fail("INVALID_AMOUNT", "Transfer request ID already belongs to different payment details");
        }
        if (previous.status === "COMMITTED" && previous.details.receipt) return ok(previous.details.receipt);
        return fail("READ_ONLY_MODE", "The original transfer is held for recovery; do not submit a replacement");
      }
      const sender = this.ledger.accounts.get(senderId), recipient = this.ledger.accounts.get(recipientId);
      if (!sender || !recipient) return fail("ACCOUNT_NOT_FOUND", "Both transfer accounts must already be registered");
      if (Number(requestId) <= (sender.lastTransferSequence ?? 0)) return fail("INVALID_AMOUNT", "Transfer request was already consumed");
      if (expectedRevisions && (sender.revision !== expectedRevisions.sender || recipient.revision !== expectedRevisions.recipient)) {
        return fail("INVALID_AMOUNT", "Balances changed; review a fresh transfer confirmation");
      }
      if (sender.coins < amountCoins) return fail("INSUFFICIENT_FUNDS", "Available coins do not cover this transfer");
      const recipientWealth = totalWealth(recipient) + amountCoins;
      if (!Number.isSafeInteger(recipientWealth) || recipientWealth > this.config.maxBalanceCoins) {
        return fail("BALANCE_OVERFLOW", "Recipient balance cap would be exceeded, including pending earnings");
      }
      let intent;
      try {
        intent = this.createAndPersistIntent("TRANSFER", senderId, {
          requestId,
          recipientId,
          amountCoins,
          senderBefore: sender.coins,
          recipientBefore: recipient.coins,
          senderRevision: sender.revision,
          recipientRevision: recipient.revision
        }, [senderId, recipientId]);
      } catch (error) {
        return fail("STORAGE_ERROR", `Transfer intent not committed: ${String(error)}`);
      }
      sender.coins -= amountCoins;
      recipient.coins += amountCoins;
      sender.lastTransferSequence = Number(requestId);
      sender.revision++;
      recipient.revision++;
      sender.updatedAt = recipient.updatedAt = Date.now();
      const receipt = {
        opId: intent.opId,
        requestId,
        senderAccountId: senderId,
        recipientAccountId: recipientId,
        amountCoins,
        senderAvailableCoins: sender.coins,
        recipientAvailableCoins: recipient.coins,
        timestamp: intent.timestamp
      };
      intent.details.receipt = receipt;
      intent.afterRevisions[senderId] = sender.revision;
      intent.afterRevisions[recipientId] = recipient.revision;
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (error) {
        return fail("STORAGE_ERROR", `Transfer held after persistence failure: ${String(error)}`);
      }
      return ok(receipt);
    });
  }
  deposit(accountId, diamondCount) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    if (!Number.isSafeInteger(diamondCount) || diamondCount < 1) {
      return fail("INVALID_AMOUNT", "Deposit diamond count must be an integer >= 1");
    }
    return this.locker.withLocks([`acc:${accountId}`, "global:reserve"], () => {
      const acc = this.getOrCreateAccount(accountId, accountId);
      const coinsToCredit = diamondCount * this.config.diamondToCoinRate;
      if (totalWealth(acc) + coinsToCredit > this.config.maxBalanceCoins) {
        return fail("BALANCE_OVERFLOW", `Deposit exceeds maximum balance cap of ${this.config.maxBalanceCoins}`);
      }
      const availableDiamonds = this.inventoryPort.countDiamonds(accountId);
      if (availableDiamonds < diamondCount) {
        return fail("INSUFFICIENT_ITEMS", `Holder only has ${availableDiamonds} diamonds; requires ${diamondCount}`);
      }
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "DEPOSIT",
          accountId,
          { diamondCount, coinsToCredit },
          [accountId]
        );
      } catch (err) {
        if (err instanceof EconomyError) {
          return fail(err.code, err.message, err.context);
        }
        return fail("STORAGE_ERROR", `Failed to persist deposit intent: ${String(err)}`);
      }
      let removal;
      try {
        removal = this.inventoryPort.removeDiamonds(accountId, diamondCount);
      } catch (err) {
        this.freezeGateway(`Diamond removal threw unexpectedly: ${String(err)}`);
        this.quarantineOperation(intent, `Diamond removal threw unexpectedly: ${String(err)}`);
        try {
          this.commit();
        } catch (_) {
        }
        return fail("READ_ONLY_MODE", `Diamond removal threw unexpectedly; gateway frozen: ${String(err)}`);
      }
      if (!removal.success || removal.removedCount !== diamondCount) {
        intent.status = "FAILED";
        intent.failureReason = "Failed to remove diamonds from player inventory";
        try {
          this.commit();
        } catch (_) {
        }
        return fail("INSUFFICIENT_ITEMS", "Failed to remove diamonds from player inventory");
      }
      acc.coins += coinsToCredit;
      acc.revision++;
      acc.updatedAt = Date.now();
      this.ledger.reserveDiamonds += diamondCount;
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Storage failure during deposit commit: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        accountId,
        diamondCount,
        coinsCredited: coinsToCredit,
        newBalanceCoins: acc.coins,
        reserveDiamonds: this.ledger.reserveDiamonds,
        timestamp: intent.timestamp
      });
    });
  }
  /** Operator authorization belongs to the native caller. Real diamonds are consumed
   * once behind a durable intent; no personal balance is credited for the same backing. */
  depositRoyalDiamonds(actorAccountId, diamondCount, requestSequence, source) {
    const blocked = this.checkReady(actorAccountId);
    if (blocked) return blocked;
    if (!this.storageManager.isCowEnabled() || !Number.isSafeInteger(diamondCount) || diamondCount < 1 || !Number.isSafeInteger(diamondCount * 10) || !Number.isSafeInteger(requestSequence) || requestSequence < 1)
      return fail("INVALID_AMOUNT", "A positive whole diamond quantity and fresh request sequence are required");
    if (source && (typeof source.sourceId !== "string" || !/^[-a-zA-Z0-9_:./]{1,200}$/.test(source.sourceId) || diamondCount > 500)) return fail("INVALID_AMOUNT", "Registered staff source requires a valid identity and at most500diamonds per operation");
    return this.locker.withLocks([`acc:${actorAccountId}`, "global:reserve", "global:royal-treasury", ...source ? [`royal-source:${source.sourceId}`] : []], () => {
      const actor = this.ledger.accounts.get(actorAccountId);
      if (!actor) return fail("ACCOUNT_NOT_FOUND", "Operator bank account missing");
      if (requestSequence <= (actor.lastRoyalDepositSequence ?? 0)) return fail("INVALID_AMOUNT", "Royal deposit request already consumed; inspect its audit receipt");
      const old = this.ledger.publicHolds.get(TREASURY_HOLD_ID), credit = diamondCount * 10;
      if (old && (old.kind !== "ROYAL_TREASURY" || old.status !== "HELD")) return fail("CORRUPTED_DATA", "Royal Treasury identity invalid");
      if (!Number.isSafeInteger((old?.coins ?? 0) + credit) || !Number.isSafeInteger((this.ledger.reserveDiamonds + diamondCount) * 10)) return fail("BALANCE_OVERFLOW", "Royal deposit exceeds numeric backing capacity");
      let sourceSnapshot;
      try {
        if (source) {
          sourceSnapshot = source.inspect();
          if (!sourceSnapshot || !Number.isSafeInteger(sourceSnapshot.diamonds) || sourceSnapshot.diamonds < 0 || typeof sourceSnapshot.manifest !== "string" || !sourceSnapshot.manifest || sourceSnapshot.manifest.length > 4096) throw Error("Registered source inspection is invalid");
        }
        if ((sourceSnapshot?.diamonds ?? this.inventoryPort.countDiamonds(actorAccountId)) < diamondCount) return fail("INSUFFICIENT_ITEMS", "Diamond source lacks the required ordinary diamonds");
      } catch (error) {
        return fail("STORAGE_ERROR", `Diamond source could not be inspected: ${String(error)}`);
      }
      let intent;
      actor.lastRoyalDepositSequence = requestSequence;
      try {
        intent = this.createAndPersistIntent("ROYAL_DEPOSIT", actorAccountId, { diamondCount, requestSequence, ...source ? { sourceId: source.sourceId, sourceManifest: sourceSnapshot.manifest } : {} }, [actorAccountId]);
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      let removed;
      try {
        const result = source ? source.removeDiamonds(diamondCount, sourceSnapshot.manifest) : this.inventoryPort.removeDiamonds(actorAccountId, diamondCount);
        removed = result.removedCount;
        if (!Number.isSafeInteger(removed) || removed < 0 || removed > diamondCount || result.success && removed !== diamondCount) throw new Error("Native removal count is contradictory");
      } catch (error) {
        this.quarantineOperation(intent, `Royal diamond custody ambiguous: ${String(error)}`);
        try {
          this.commit();
        } catch {
        }
        return fail("QUARANTINE_ERROR", "Diamond transfer uncertain; do not retry or mint Treasury funds");
      }
      if (removed === 0) {
        intent.status = "FAILED";
        intent.failureReason = "Native adapter proved zero diamonds removed";
      } else {
        this.ledger.reserveDiamonds += removed;
        this.ledger.publicHolds.set(TREASURY_HOLD_ID, {
          holdId: TREASURY_HOLD_ID,
          kind: "ROYAL_TREASURY",
          status: "HELD",
          coins: (old?.coins ?? 0) + removed * 10,
          revision: (old?.revision ?? 0) + 1,
          createdAt: old?.createdAt ?? intent.timestamp
        });
        this.ledger.monetary.publicHeldCoins += removed * 10;
        intent.status = "COMMITTED";
        intent.details.depositedDiamonds = removed;
        intent.details.treasuryCredit = removed * 10;
      }
      try {
        this.commit();
      } catch (error) {
        return fail("STORAGE_ERROR", `Royal deposit publication uncertain; inspect audit: ${String(error)}`);
      }
      if (!removed) return fail("INSUFFICIENT_ITEMS", "No diamonds transferred");
      return ok({ opId: intent.opId, requestedDiamonds: diamondCount, depositedDiamonds: removed, treasuryCoins: (old?.coins ?? 0) + removed * 10, timestamp: intent.timestamp });
    });
  }
  /** Explicit diamond unit API. The development COW policy charges 11 coins per diamond. */
  withdrawDiamonds(accountId, diamondCount) {
    const unitPrice = this.storageManager.isCowEnabled() ? 11 : this.config.diamondToCoinRate;
    if (!Number.isSafeInteger(diamondCount) || diamondCount < 1 || !Number.isSafeInteger(diamondCount * unitPrice)) {
      return fail("INVALID_AMOUNT", "Withdrawal quantity must be a positive safe integer number of diamonds");
    }
    return this.withdraw(accountId, diamondCount * unitPrice);
  }
  /** Compatibility API uses a coin budget; callers selecting diamonds use withdrawDiamonds. */
  withdraw(accountId, coinAmount) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    const unitPrice = this.storageManager.isCowEnabled() ? 11 : this.config.diamondToCoinRate;
    if (!Number.isSafeInteger(coinAmount) || coinAmount < unitPrice) {
      return fail(
        "INVALID_AMOUNT",
        `Withdrawal coin budget must be >= ${unitPrice} coins for one diamond`
      );
    }
    return this.locker.withLocks([`acc:${accountId}`, "global:reserve"], () => {
      const acc = this.ledger.accounts.get(accountId);
      if (!acc) return fail("ACCOUNT_NOT_FOUND", `Account '${accountId}' not found`);
      const diamondsToDispense = Math.floor(coinAmount / unitPrice);
      const coinsToDebit = diamondsToDispense * unitPrice;
      const remainderCoins = coinAmount % unitPrice;
      if (acc.coins < coinsToDebit) {
        return fail("INSUFFICIENT_FUNDS", `Account has ${acc.coins} coins; requires ${coinsToDebit}`);
      }
      const fee = this.storageManager.isCowEnabled() ? calculateWithdrawal(diamondsToDispense, this.ledger.monetary.lotteryPotCoins, acc.coins) : null;
      if (this.ledger.reserveDiamonds < diamondsToDispense) {
        return fail("INSUFFICIENT_RESERVE", "Bank reserve has insufficient diamonds for withdrawal");
      }
      const capacity = this.inventoryPort.getDiamondCapacity(accountId);
      if (capacity < diamondsToDispense) {
        return fail(
          "INSUFFICIENT_ITEM_SPACE",
          `Inventory capacity (${capacity}) is insufficient for ${diamondsToDispense} diamonds`
        );
      }
      const capErr = this.checkRecoveryCapacity(accountId, 1);
      if (capErr) return capErr;
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "WITHDRAW",
          accountId,
          { coinAmount, coinsToDebit, diamondsToDispense, remainderCoins },
          [accountId]
        );
      } catch (err) {
        if (err instanceof EconomyError) {
          return fail(err.code, err.message, err.context);
        }
        return fail("STORAGE_ERROR", `Failed to persist withdraw intent: ${String(err)}`);
      }
      acc.coins -= coinsToDebit;
      acc.revision++;
      acc.updatedAt = Date.now();
      this.ledger.reserveDiamonds -= diamondsToDispense;
      if (fee) {
        routeCollectedFee(this.ledger, fee.feeCoins, intent.timestamp);
      }
      let dispenseSuccess = false;
      let dispenseError = void 0;
      try {
        const addResult = this.inventoryPort.addDiamonds(accountId, diamondsToDispense);
        dispenseSuccess = Boolean(addResult.success && addResult.addedCount === diamondsToDispense);
      } catch (err) {
        dispenseError = err;
        dispenseSuccess = false;
      }
      if (!dispenseSuccess) {
        const recoveryId = this.generateRecoveryId();
        this.ledger.recoveries.set(recoveryId, {
          recoveryId,
          ownerAccountId: accountId,
          opId: intent.opId,
          escrowSlotKey: "",
          // no physical recovery item in escrow
          itemPreview: {
            typeId: "minecraft:diamond",
            amount: diamondsToDispense
          },
          count: diamondsToDispense,
          reason: `WITHDRAW_DISPENSE_AMBIGUITY: ${dispenseError ? String(dispenseError) : "External dispense failure"}`,
          status: "BLOCKED",
          createdAt: Date.now()
        });
        intent.status = "QUARANTINED";
        intent.failureReason = "Diamond dispense encountered external failure; placed into blocked quarantine";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during quarantine commit: ${String(err)}`);
        }
        return fail(
          "QUARANTINE_ERROR",
          `Diamond dispensing failed ambiguously. Dispense liability quarantined under recoveryId '${recoveryId}'.`,
          { recoveryId }
        );
      }
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Storage failure during withdraw commit: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        accountId,
        coinsDebited: coinsToDebit,
        feeCoins: fee?.feeCoins ?? 0,
        diamondCountDispensed: diamondsToDispense,
        remainderCoins,
        newBalanceCoins: acc.coins,
        reserveDiamonds: this.ledger.reserveDiamonds,
        timestamp: intent.timestamp
      });
    });
  }
  // ==========================================
  // STALL APIS (CLAIM, RENAME, ABANDON, FORECLOSE)
  // ==========================================
  claimStall(accountId, stallId, displayName, location, options) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`acc:${accountId}`, `stl:${stallId}`], () => {
      const account2 = this.getOrCreateAccount(accountId, accountId);
      if (this.ledger.stalls.has(stallId)) {
        return fail("STALL_ALREADY_EXISTS", `Stall '${stallId}' is already claimed`);
      }
      try {
        if (!this.escrowPort.isStallEmpty(stallId)) return fail("ESCROW_ERROR", "Stall storage is not clear; turnover refused");
      } catch (error) {
        return fail("ESCROW_ERROR", `Storage unavailable: ${String(error)}`);
      }
      const existingStall = this.ledger.getStallByOwner(accountId);
      if (existingStall) {
        return fail(
          "STALL_LIMIT_EXCEEDED",
          `Account '${accountId}' already owns stall '${existingStall.stallId}' (max 1 stall/account)`
        );
      }
      const isFeeRequired = !options?.skipFee && (options?.requireFee === true || account2.bankCardActivated === true);
      if (isFeeRequired) {
        if (account2.coins < 10) {
          return fail("INSUFFICIENT_FUNDS", `Insufficient available coins for stall opening: required 10, available ${account2.coins}`);
        }
      }
      let intent;
      try {
        intent = this.createAndPersistIntent("CLAIM_STALL", accountId, { stallId, location, feePaid: isFeeRequired ? 10 : 0 }, [accountId]);
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist claim stall intent: ${String(err)}`);
      }
      if (isFeeRequired) {
        account2.coins -= 10;
        account2.revision++;
        account2.updatedAt = Date.now();
        routeCollectedFee(this.ledger, 10, intent.timestamp);
      }
      const stallTier = options?.tier ?? 5;
      let columnId = options?.columnId;
      if (!columnId && this.columnAllocator) {
        const allocated = this.columnAllocator.allocateColumn(stallId, accountId);
        if (allocated) columnId = allocated;
      }
      if (!columnId) {
        columnId = `col_${stallId}`;
      }
      const stall = {
        status: "ACTIVE",
        stallId,
        ownerAccountId: accountId,
        displayName: this.sanitizeDisplayName(displayName || stallId),
        location,
        revision: 1,
        tier: stallTier,
        columnId,
        lotIds: [],
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      this.ledger.stalls.set(stallId, stall);
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit stall claim: ${String(err)}`);
      }
      return ok(stall);
    });
  }
  upgradeStall(accountId, stallId, options) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`acc:${accountId}`, `stl:${stallId}`], () => {
      const stall = this.ledger.stalls.get(stallId);
      if (!stall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' does not exist`);
      if (stall.ownerAccountId !== accountId) return fail("STALL_NOT_OWNED", "Only the stall owner can upgrade listing capacity");
      const rawNonce = options?.requestId ?? options?.requestNonce;
      const nonceStr = rawNonce !== void 0 ? String(rawNonce) : void 0;
      if (nonceStr !== void 0) {
        if (!/^[1-9][0-9]{0,14}$/.test(nonceStr) || !Number.isSafeInteger(Number(nonceStr))) {
          return fail("INVALID_AMOUNT", "Upgrade request ID must be a positive integer sequence");
        }
        const previous = this.ledger.operations.find(
          (op) => op.type === "UPGRADE_STALL" && op.initiatorAccountId === accountId && op.details.requestId === nonceStr
        );
        if (previous) {
          if (previous.details.stallId !== stallId) {
            return fail("INVALID_AMOUNT", "Upgrade request ID already belongs to different upgrade details");
          }
          if (previous.status === "COMMITTED" && previous.details.receipt) {
            return ok(previous.details.receipt);
          }
          return fail("READ_ONLY_MODE", "The original upgrade is held for recovery; do not submit a replacement");
        }
        const account3 = this.ledger.accounts.get(accountId);
        if (account3 && Number(nonceStr) <= (account3.lastUpgradeSequence ?? 0)) {
          return fail("STALE_REVISION", "Upgrade request was already consumed");
        }
      }
      if (options?.expectedRevision !== void 0 && stall.revision !== options.expectedRevision) {
        return fail("STALE_REVISION", `Stall revision changed; expected ${options.expectedRevision}, current ${stall.revision}`);
      }
      const currentTier = stall.tier ?? 5;
      if (currentTier >= 20) return fail("LOT_LIMIT_EXCEEDED", "Stall is already at the maximum capacity tier (20 lots)");
      const targetTier = currentTier === 5 ? 10 : 20;
      const cost = targetTier === 10 ? 10 : 20;
      if (options?.expectedTier !== void 0 && options.expectedTier !== targetTier) {
        return fail("STALE_REVISION", `Quoted upgrade tier changed; quoted ${options.expectedTier}, current target ${targetTier}`);
      }
      if (options?.expectedCost !== void 0 && options.expectedCost !== cost) {
        return fail("STALE_PRICE", `Quoted upgrade cost changed; quoted ${options.expectedCost}, current cost ${cost}`);
      }
      const account2 = this.ledger.accounts.get(accountId);
      if (!account2 || account2.coins < cost) {
        return fail("INSUFFICIENT_FUNDS", `Insufficient coins to upgrade stall listing capacity: required ${cost}, available ${account2?.coins ?? 0}`);
      }
      let intent;
      try {
        intent = this.createAndPersistIntent("UPGRADE_STALL", accountId, {
          stallId,
          fromTier: currentTier,
          toTier: targetTier,
          cost,
          requestId: nonceStr
        }, [accountId]);
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist upgrade stall intent: ${String(err)}`);
      }
      account2.coins -= cost;
      if (nonceStr !== void 0) {
        account2.lastUpgradeSequence = Math.max(account2.lastUpgradeSequence ?? 0, Number(nonceStr));
      }
      account2.revision++;
      account2.updatedAt = Date.now();
      stall.tier = targetTier;
      stall.revision++;
      stall.updatedAt = Date.now();
      routeCollectedFee(this.ledger, cost, intent.timestamp);
      const receipt = {
        opId: intent.opId,
        stallId,
        accountId,
        previousTier: currentTier,
        newTier: targetTier,
        cost,
        requestId: nonceStr,
        timestamp: intent.timestamp
      };
      intent.details.receipt = receipt;
      intent.afterRevisions[accountId] = account2.revision;
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit stall upgrade: ${String(err)}`);
      }
      return ok(receipt);
    });
  }
  renameStall(accountId, stallId, newDisplayName) {
    const custodyStall = stallId;
    if (custodyStall) {
      const custody = this.stallCustodyBlocked(custodyStall);
      if (custody) return custody;
    }
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`acc:${accountId}`, `stl:${stallId}`], () => {
      const stall = this.ledger.stalls.get(stallId);
      if (!stall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
      if (stall.ownerAccountId !== accountId) {
        return fail("STALL_NOT_OWNED", `Account '${accountId}' does not own stall '${stallId}'`);
      }
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "RENAME_STALL",
          accountId,
          { stallId, newDisplayName },
          [accountId]
        );
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist rename stall intent: ${String(err)}`);
      }
      stall.displayName = this.sanitizeDisplayName(newDisplayName);
      stall.revision++;
      stall.updatedAt = Date.now();
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit rename stall: ${String(err)}`);
      }
      return ok(stall);
    });
  }
  /**
   * Abandon safely assigns unsold active lots to owner recovery before releasing stall.
   * Serializes with buyLot by locking all active lot keys in deterministic order.
   */
  abandonStall(accountId, stallId) {
    const custodyStall = stallId;
    if (custodyStall) {
      const custody = this.stallCustodyBlocked(custodyStall);
      if (custody) return custody;
    }
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    const prelimStall = this.ledger.stalls.get(stallId);
    if (!prelimStall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
    if (prelimStall.ownerAccountId !== accountId) {
      return fail("STALL_NOT_OWNED", `Account '${accountId}' does not own stall '${stallId}'`);
    }
    const lotLockKeys = prelimStall.lotIds.map((id2) => `lot:${id2}`);
    const lockKeys = [`acc:${accountId}`, `stl:${stallId}`, ...lotLockKeys];
    return this.locker.withLocks(lockKeys, () => {
      const stall = this.ledger.stalls.get(stallId);
      if (!stall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
      if (stall.ownerAccountId !== accountId) {
        return fail("STALL_NOT_OWNED", `Account '${accountId}' does not own stall '${stallId}'`);
      }
      let activeLotsCount = 0;
      for (const lotId of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId);
        if (lot && lot.status === "ACTIVE") activeLotsCount++;
      }
      if (activeLotsCount > 0) {
        const capErr = this.checkRecoveryCapacity(accountId, activeLotsCount);
        if (capErr) return capErr;
      }
      const compositeRecoveries = /* @__PURE__ */ new Map();
      try {
        for (const id2 of stall.lotIds) {
          const lot = this.ledger.lots.get(id2);
          if (lot?.status === "ACTIVE" && lot.catalog) compositeRecoveries.set(id2, this.prepareCatalogRecovery(lot, accountId, "pending-operation", "STALL_ABANDONED"));
        }
      } catch (error) {
        return fail("QUARANTINE_ERROR", String(error));
      }
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "ABANDON_STALL",
          accountId,
          { stallId, activeLotsCount },
          [accountId]
        );
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist abandon stall intent: ${String(err)}`);
      }
      for (const lotId of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId);
        if (lot && lot.status === "ACTIVE") {
          lot.status = "DELISTED";
          lot.revision++;
          lot.updatedAt = Date.now();
          const composite = compositeRecoveries.get(lotId);
          if (composite) {
            this.ledger.recoveries.set(composite.recoveryId, { ...composite, opId: intent.opId });
            continue;
          }
          const recoveryId = this.generateRecoveryId();
          const recSlotKey = lot.escrowSlotKey;
          let present = false;
          try {
            present = this.escrowPort.has(recSlotKey);
          } catch (error) {
            this.quarantineOperation(intent, `Abandon stock unavailable: ${String(error)}`);
          }
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: accountId,
            opId: intent.opId,
            escrowSlotKey: recSlotKey,
            itemPreview: lot.itemPreview,
            count: lot.count,
            reason: "STALL_ABANDONED",
            status: present ? "PENDING" : "BLOCKED",
            createdAt: Date.now()
          });
        }
      }
      stall.status = "DRAINING";
      stall.lotIds = [];
      stall.revision++;
      this.releaseDrainedStalls();
      if (intent.status !== "QUARANTINED") intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit stall abandonment: ${String(err)}`);
      }
      return ok(void 0);
    });
  }
  reconcileDrainedStorage() {
    const blocked = this.checkReady();
    if (blocked) return blocked;
    const before = this.ledger.stalls.size;
    this.releaseDrainedStalls();
    if (this.ledger.stalls.size !== before) {
      try {
        this.commit();
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
    }
    return ok(void 0);
  }
  releaseDrainedStalls() {
    for (const [id2, stall] of this.ledger.stalls) {
      if (stall.status !== "DRAINING") continue;
      const held = Array.from(this.ledger.recoveries.values()).some((r) => r.originStallId === id2 && (r.status === "PENDING" || r.status === "BLOCKED"));
      if (held || this.isAccountFenced(stall.ownerAccountId)) continue;
      try {
        if (this.escrowPort.isStallEmpty(id2)) {
          if (this.columnAllocator && stall.columnId) {
            this.columnAllocator.releaseColumn(stall.columnId, id2);
          }
          const bindings = this.ledger.publicHolds.get("bank:column_bindings");
          if (bindings?.payload) {
            const payload = JSON.parse(bindings.payload);
            if (!Array.isArray(payload?.data?.rows)) throw new Error("Invalid storage bindings");
            const row = payload.data.rows.find((r) => r.accountId === stall.ownerAccountId && r.columnId === stall.columnId && r.stallId === id2);
            if (!row) throw new Error("Missing paid storage binding");
            row.marketTier = Math.max(row.marketTier, stall.tier ?? 5);
            row.revision++;
            bindings.payload = JSON.stringify(payload);
            bindings.revision++;
          }
          this.ledger.stalls.delete(id2);
        }
      } catch (_) {
      }
    }
  }
  forecloseStall(adminId, stallId, reason) {
    const custodyStall = stallId;
    if (custodyStall) {
      const custody = this.stallCustodyBlocked(custodyStall);
      if (custody) return custody;
    }
    const prelimStall = this.ledger.stalls.get(stallId);
    if (!prelimStall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
    const blocked = this.checkReady(prelimStall.ownerAccountId);
    if (blocked) return blocked;
    const lotLockKeys = prelimStall.lotIds.map((id2) => `lot:${id2}`);
    const lockKeys = [`stl:${stallId}`, ...lotLockKeys];
    return this.locker.withLocks(lockKeys, () => {
      const stall = this.ledger.stalls.get(stallId);
      if (!stall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
      let foreclosedCount = 0;
      let quarantinedCount = 0;
      for (const lotId of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId);
        if (lot && lot.status === "ACTIVE") {
          foreclosedCount++;
          quarantinedCount += lot.catalog ? cargoRemaining(cargoFromListing(lot.catalog)) : lot.count;
        }
      }
      const ownerAccountId = stall.ownerAccountId;
      if (foreclosedCount > 0) {
        const capErr = this.checkRecoveryCapacity(ownerAccountId, foreclosedCount);
        if (capErr) return capErr;
      }
      const compositeRecoveries = /* @__PURE__ */ new Map();
      try {
        for (const id2 of stall.lotIds) {
          const lot = this.ledger.lots.get(id2);
          if (lot?.status === "ACTIVE" && lot.catalog) compositeRecoveries.set(id2, this.prepareCatalogRecovery(lot, ownerAccountId, "pending-operation", `STALL_FORECLOSED: ${reason}`));
        }
      } catch (error) {
        return fail("QUARANTINE_ERROR", String(error));
      }
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "FORECLOSE_STALL",
          adminId,
          { stallId, ownerAccountId, reason, foreclosedCount, quarantinedCount },
          [ownerAccountId]
        );
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist foreclose stall intent: ${String(err)}`);
      }
      for (const lotId of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId);
        if (lot && lot.status === "ACTIVE") {
          lot.status = "FORECLOSED";
          lot.revision++;
          lot.updatedAt = Date.now();
          const composite = compositeRecoveries.get(lotId);
          if (composite) {
            this.ledger.recoveries.set(composite.recoveryId, { ...composite, opId: intent.opId });
            continue;
          }
          const recoveryId = this.generateRecoveryId();
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: lot.sellerAccountId,
            opId: intent.opId,
            escrowSlotKey: lot.escrowSlotKey,
            itemPreview: lot.itemPreview,
            count: lot.count,
            reason: `STALL_FORECLOSED: ${reason}`,
            status: "PENDING",
            createdAt: Date.now()
          });
        }
      }
      stall.status = "DRAINING";
      stall.lotIds = [];
      stall.revision++;
      this.releaseDrainedStalls();
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit foreclose stall: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        stallId,
        ownerAccountId,
        lotsForeclosed: foreclosedCount,
        quarantinedItemCount: quarantinedCount,
        timestamp: intent.timestamp
      });
    });
  }
  // ==========================================
  // SHOP LISTING APIS (LIST, REPRICE, DELIST, BUY)
  // ==========================================
  listLot(sellerAccountId, stallId, item2, priceCoins, count2, pack) {
    const custodyStall = stallId;
    if (custodyStall) {
      const custody = this.stallCustodyBlocked(custodyStall);
      if (custody) return custody;
    }
    const blocked = this.checkReady(sellerAccountId);
    if (blocked) return blocked;
    if (!Number.isSafeInteger(priceCoins) || priceCoins < this.config.minPriceCoins || priceCoins > this.config.maxPriceCoins) {
      return fail(
        "INVALID_PRICE",
        `Listing price must be between ${this.config.minPriceCoins} and ${this.config.maxPriceCoins} coins`
      );
    }
    if (!Number.isSafeInteger(count2) || count2 < 1) {
      return fail("INVALID_AMOUNT", "Listing count must be an integer >= 1");
    }
    const stock = pack?.kind === "LOT";
    if (stock && (!Number.isSafeInteger(pack.stockCopies) || pack.stockCopies < 1 || pack.stockCopies > 16 || pack.components.length !== 1)) return fail("INVALID_AMOUNT", "Stock must be one to sixteen complete purchases of one exact item");
    const selections = stock ? Array.from({ length: pack.stockCopies }, () => ({ item: item2, count: count2 })) : pack?.components ?? [{ item: item2, count: count2 }];
    if (pack && (this.catalogQualified?.() !== true || !Array.isArray(selections) || selections.length < 1 || selections.length > (stock ? 16 : 6))) return fail("READ_ONLY_MODE", "Pack custody is awaiting qualification");
    if (pack && (!stock && new Set(selections.map((c) => c.item)).size !== selections.length || selections.some((c) => !Number.isSafeInteger(c.count) || c.count < 1))) return fail("INVALID_AMOUNT", "Choose distinct actual component stacks and positive quantities");
    return this.locker.withLocks([`acc:${sellerAccountId}`, `stl:${stallId}`], () => {
      const seller = this.getOrCreateAccount(sellerAccountId, sellerAccountId);
      const stall = this.ledger.stalls.get(stallId);
      if (!stall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
      if (stall.ownerAccountId !== sellerAccountId) {
        return fail("STALL_NOT_OWNED", `Account '${sellerAccountId}' does not own stall '${stallId}'`);
      }
      if (stall.status === "DRAINING") return fail("STALL_NOT_OWNED", "Stall is closing; collect remaining goods at the teller");
      let activeLots = 0;
      for (const lotId2 of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId2);
        if (lot && lot.status === "ACTIVE") activeLots++;
      }
      const stallListingLimit = Math.min(stall.tier ?? 5, this.config.maxLotsPerStall);
      if (activeLots >= stallListingLimit) {
        return fail("LOT_LIMIT_EXCEEDED", `Stall reached maximum capacity of ${stallListingLimit} lots`);
      }
      if (pack && !stock && (stall.tier ?? 5) !== 20) return fail("LOT_LIMIT_EXCEEDED", "Pack listings require twenty listing slots");
      for (const selection of selections) {
        const support = this.inventoryPort.isSupportedItem(selection.item);
        if (!support.supported) return fail("ITEM_TYPE_UNSUPPORTED", support.reason ?? "Item type is unsupported for economy listing");
      }
      const preview = { ...this.inventoryPort.createPreview(item2), ...stock ? { amount: count2 } : {} }, lotId = this.generateLotId(), escrowSlotKey = `esc_${stallId}_${lotId}`;
      const keys = selections.map((_, index3) => index3 ? `${escrowSlotKey}_c${index3 + 1}` : escrowSlotKey);
      let catalog;
      if (pack) {
        if (!this.inventoryPort.describeExactItem) return fail("ITEM_TYPE_UNSUPPORTED", "Exact native component identity is unavailable");
        try {
          if (stock && !this.inventoryPort.hasItem(sellerAccountId, (it) => it === item2, count2 * selections.length)) throw Error("Total selected stock changed");
          catalog = { version: 1, kind: stock ? "LOT" : "PACK", name: pack.name, components: (stock ? selections.slice(0, 1) : selections).map((selection) => {
            const native = this.inventoryPort.describeExactItem(selection.item);
            if (selection.count > native.count || !this.inventoryPort.hasItem(sellerAccountId, (it) => it === selection.item, selection.count)) throw Error("Selected component stock changed");
            return { quantity: selection.count, nativeMaxStack: native.nativeMaxStack, identity: native.identity, preview: { ...this.inventoryPort.createPreview(selection.item), amount: selection.count } };
          }), stock: stock ? keys.map((key2, index3) => ({ copyId: `${lotId}_stock${index3 + 1}`, escrowSlotKeys: [key2] })) : [{ copyId: lotId, escrowSlotKeys: keys }], offers: [] };
          validateListingCatalog(catalog, priceCoins);
          catalog = JSON.parse(JSON.stringify(catalog));
          if (utf8ByteLength2(JSON.stringify(catalog)) > 22e3) throw Error("Exact pack metadata exceeds the bounded listing record");
          const capacity = this.checkRecoveryCapacity(sellerAccountId, selections.length);
          if (capacity) return capacity;
        } catch (error) {
          return fail("INVALID_AMOUNT", String(error));
        }
        if (!stock) count2 = selections.reduce((sum, selection) => sum + selection.count, 0);
      }
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "LIST",
          sellerAccountId,
          { stallId, lotId, escrowSlotKey, priceCoins, count: count2, ...catalog ? { ...stock ? { stockComponent: { quantity: catalog.components[0].quantity, identity: catalog.components[0].identity, keys }, initialStockCopies: selections.length, sourceSelection: this.inventoryPort.selectionEvidence?.(item2) } : { packComponents: catalog.components.map((component, index3) => ({ key: keys[index3], quantity: component.quantity, identity: component.identity })) }, componentIndex: 0 } : {} },
          [sellerAccountId]
        );
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist list intent: ${String(err)}`);
      }
      const reserved = [], stored = [];
      try {
        for (const key2 of keys) {
          this.escrowPort.reserve(key2, stallId);
          reserved.push(key2);
        }
      } catch (error) {
        if (error instanceof EscrowCapacityError) {
          try {
            for (const key2 of reserved) this.escrowPort.release(key2);
          } catch (releaseError) {
            this.freezeGateway(`Reservation cleanup failed: ${String(releaseError)}`);
            this.quarantineOperation(intent, String(releaseError));
            try {
              this.commit();
            } catch {
            }
            return fail("READ_ONLY_MODE", "Pack storage reservation is held");
          }
          intent.status = "FAILED";
          intent.failureReason = error.message;
          try {
            this.commit();
          } catch (failure) {
            return fail("STORAGE_ERROR", String(failure));
          }
          return fail("ESCROW_ERROR", error.message);
        }
        this.quarantineOperation(intent, `Storage reservation failed: ${String(error)}`);
        try {
          this.commit();
        } catch {
        }
        return fail("ESCROW_ERROR", `Storage reservation failed; listing held: ${String(error)}`);
      }
      const recoverStored = () => {
        for (const index3 of stored) {
          const recoveryId = this.generateRecoveryId();
          this.ledger.recoveries.set(recoveryId, { recoveryId, originStallId: stallId, ownerAccountId: sellerAccountId, opId: intent.opId, escrowSlotKey: keys[index3], itemPreview: catalog.components[stock ? 0 : index3].preview, count: selections[index3].count, reason: "PACK_LISTING_INCOMPLETE_REAL_STOCK", status: "PENDING", createdAt: Date.now() });
        }
      };
      for (const [index3, selection] of selections.entries()) {
        if (pack) {
          intent.details.componentIndex = index3;
          try {
            this.commit();
          } catch (error) {
            return fail("STORAGE_ERROR", `Component intent could not be persisted: ${String(error)}`);
          }
        }
        let removal;
        try {
          removal = this.inventoryPort.removeItem(sellerAccountId, (it) => it === selection.item, selection.count);
        } catch (error) {
          if (pack) recoverStored();
          this.freezeGateway(`removeItem threw unexpectedly during listLot: ${String(error)}`);
          this.quarantineOperation(intent, `Item removal threw unexpectedly: ${String(error)}`);
          try {
            this.commit();
          } catch {
          }
          return fail("READ_ONLY_MODE", "Item removal is held for investigation");
        }
        if (!removal.success || !removal.item) {
          if (pack) recoverStored();
          try {
            for (const key2 of reserved.slice(index3)) this.escrowPort.release(key2);
          } catch (error) {
            this.freezeGateway(`Reservation release failed: ${String(error)}`);
          }
          intent.status = "FAILED";
          intent.failureReason = removal.errorReason ?? "Failed to remove item from seller inventory";
          try {
            this.commit();
          } catch {
          }
          return fail("INSUFFICIENT_ITEMS", removal.errorReason ?? "Listing incomplete; original stored components are available in recovery");
        }
        try {
          this.escrowPort.deposit(keys[index3], removal.item);
          if (catalog) {
            const actual = this.inventoryPort.describeExactItem(removal.item);
            if (actual.identity !== catalog.components[stock ? 0 : index3].identity || actual.count !== selection.count) throw Error("Removed component identity or quantity differs from the confirmed pack");
          }
          stored.push(index3);
        } catch (error) {
          if (pack) recoverStored();
          this.freezeGateway(`escrow deposit threw unexpectedly during listLot: ${String(error)}`);
          this.quarantineOperation(intent, `Escrow deposit threw unexpectedly: ${String(error)}`);
          try {
            this.commit();
          } catch {
          }
          return fail("READ_ONLY_MODE", "Escrow deposit is held for investigation");
        }
      }
      const lotRecord = {
        ...catalog ? { catalog } : {},
        lotId,
        stallId,
        sellerAccountId,
        priceCoins,
        count: count2,
        escrowSlotKey,
        itemPreview: preview,
        revision: 1,
        status: "ACTIVE",
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      this.ledger.lots.set(lotId, lotRecord);
      stall.lotIds.push(lotId);
      stall.updatedAt = Date.now();
      let milestonePending = false;
      if (!seller.hasListedBefore) {
        seller.hasListedBefore = true;
        seller.firstListingMilestonePending = true;
        milestonePending = true;
        seller.revision++;
        seller.updatedAt = Date.now();
      }
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit list lot: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        stallId,
        lotId,
        sellerAccountId,
        priceCoins,
        count: count2,
        escrowSlotKey,
        itemPreview: preview,
        firstListingMilestonePending: milestonePending,
        timestamp: intent.timestamp
      });
    });
  }
  /** One logical capacity slot, at most16 independently owned complete purchases. */
  listStock(sellerAccountId, stallId, item2, unitsPerPurchase, priceCoins, totalUnits, name) {
    if (!Number.isSafeInteger(unitsPerPurchase) || unitsPerPurchase < 1 || !Number.isSafeInteger(totalUnits) || totalUnits < unitsPerPurchase || totalUnits % unitsPerPurchase !== 0) return fail("INVALID_AMOUNT", "Stock must be a whole multiple of the units per purchase; remainders stay in inventory");
    return this.listLot(sellerAccountId, stallId, item2, priceCoins, unitsPerPurchase, { name, components: [{ item: item2, count: unitsPerPurchase }], kind: "LOT", stockCopies: totalUnits / unitsPerPurchase });
  }
  listPack(sellerAccountId, stallId, name, components, priceCoins) {
    if (!components.length) return fail("INVALID_AMOUNT", "Choose one to six real pack components");
    return this.listLot(sellerAccountId, stallId, components[0].item, priceCoins, components[0].count, { name, components });
  }
  quoteLot(lotId, copies = 1) {
    const lot = this.ledger.lots.get(lotId);
    if (!lot) return fail("LOT_NOT_FOUND", "Listing not found");
    try {
      return ok(quoteListing(lot, copies, lot.catalog));
    } catch (error) {
      return fail("LOT_NOT_ACTIVE", String(error));
    }
  }
  setQuantityOffers(sellerAccountId, lotId, offers, expectedRevision) {
    const custodyStall = this.ledger.lots.get(lotId)?.stallId;
    if (custodyStall) {
      const custody = this.stallCustodyBlocked(custodyStall);
      if (custody) return custody;
    }
    const blocked = this.checkReady(sellerAccountId);
    if (blocked) return blocked;
    if (this.catalogQualified?.() !== true) return fail("READ_ONLY_MODE", "Quantity checkout is awaiting qualification");
    return this.locker.withLocks([`acc:${sellerAccountId}`, `lot:${lotId}`], () => {
      const lot = this.ledger.lots.get(lotId), stall = lot && this.ledger.stalls.get(lot.stallId);
      if (!lot || lot.sellerAccountId !== sellerAccountId) return fail("LOT_NOT_OWNED", "Choose one of your listings");
      if (!stall || stall.status !== "ACTIVE" || (stall.tier ?? 5) !== 20) return fail("LOT_LIMIT_EXCEEDED", "Quantity offers require twenty listing slots");
      if (lot.status !== "ACTIVE" || lot.revision !== expectedRevision) return fail("STALE_REVISION", "Listing changed");
      let catalog;
      try {
        catalog = lot.catalog ?? this.catalogForLegacy(lot);
      } catch (error) {
        return fail("ESCROW_ERROR", String(error));
      }
      try {
        validateQuantityOffers(lot.priceCoins, offers);
      } catch (error) {
        return fail("INVALID_PRICE", String(error));
      }
      let intent;
      try {
        intent = this.createAndPersistIntent("REPRICE", sellerAccountId, { lotId, offers }, [sellerAccountId]);
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      catalog.offers = JSON.parse(JSON.stringify(offers));
      lot.catalog = catalog;
      lot.revision++;
      lot.updatedAt = Date.now();
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      return ok(lot);
    });
  }
  repriceLot(sellerAccountId, lotId, newPriceCoins, expectedRevision) {
    const custodyStall = this.ledger.lots.get(lotId)?.stallId;
    if (custodyStall) {
      const custody = this.stallCustodyBlocked(custodyStall);
      if (custody) return custody;
    }
    const blocked = this.checkReady(sellerAccountId);
    if (blocked) return blocked;
    if (!Number.isSafeInteger(newPriceCoins) || newPriceCoins < this.config.minPriceCoins || newPriceCoins > this.config.maxPriceCoins) {
      return fail(
        "INVALID_PRICE",
        `New price must be between ${this.config.minPriceCoins} and ${this.config.maxPriceCoins} coins`
      );
    }
    return this.locker.withLocks([`acc:${sellerAccountId}`, `lot:${lotId}`], () => {
      const lot = this.ledger.lots.get(lotId);
      if (!lot) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
      if (lot.sellerAccountId !== sellerAccountId) {
        return fail("LOT_NOT_OWNED", `Account '${sellerAccountId}' does not own lot '${lotId}'`);
      }
      if (lot.status !== "ACTIVE") {
        return fail("LOT_NOT_ACTIVE", `Lot '${lotId}' is not active`);
      }
      if (expectedRevision !== void 0 && lot.revision !== expectedRevision) {
        return fail("STALE_REVISION", `Stale revision: expected ${expectedRevision}, actual is ${lot.revision}`);
      }
      if (lot.catalog) {
        try {
          validateQuantityOffers(newPriceCoins, lot.catalog.offers);
        } catch (error) {
          return fail("INVALID_PRICE", String(error));
        }
      }
      let intent;
      try {
        intent = this.createAndPersistIntent("REPRICE", sellerAccountId, { lotId, newPriceCoins }, [sellerAccountId]);
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist reprice intent: ${String(err)}`);
      }
      lot.priceCoins = newPriceCoins;
      lot.revision++;
      lot.updatedAt = Date.now();
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit reprice: ${String(err)}`);
      }
      return ok(lot);
    });
  }
  delistLot(sellerAccountId, lotId, expectedRevision) {
    const custodyStall = this.ledger.lots.get(lotId)?.stallId;
    if (custodyStall) {
      const custody = this.stallCustodyBlocked(custodyStall);
      if (custody) return custody;
    }
    const blocked = this.checkReady(sellerAccountId);
    if (blocked) return blocked;
    const preliminary = this.ledger.lots.get(lotId);
    if (!preliminary) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
    if (preliminary.catalog) return this.locker.withLocks([`acc:${sellerAccountId}`, `stl:${preliminary.stallId}`, `lot:${lotId}`, ...preliminary.catalog.stock.flatMap((copy) => copy.escrowSlotKeys.map((key2) => `esc:${key2}`))], () => {
      const lot = this.ledger.lots.get(lotId);
      if (!lot || lot.sellerAccountId !== sellerAccountId) return fail("LOT_NOT_OWNED", "Choose one of your listings");
      if (lot.status !== "ACTIVE" || expectedRevision !== void 0 && lot.revision !== expectedRevision) return fail("STALE_REVISION", "Listing changed");
      const capacity = this.checkRecoveryCapacity(sellerAccountId, 1);
      if (capacity) return capacity;
      let intent;
      try {
        intent = this.createAndPersistIntent("DELIST", sellerAccountId, { lotId, composite: true }, [sellerAccountId]);
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      let recovery;
      try {
        recovery = this.prepareCatalogRecovery(lot, sellerAccountId, intent.opId, "COMPOSITE_DELISTED");
        this.ledger.recoveries.set(recovery.recoveryId, recovery);
      } catch (error) {
        intent.status = "FAILED";
        intent.failureReason = String(error);
        try {
          this.commit();
        } catch {
        }
        return fail("QUARANTINE_ERROR", String(error));
      }
      lot.status = "DELISTED";
      lot.revision++;
      lot.updatedAt = Date.now();
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      return ok({ opId: intent.opId, stallId: lot.stallId, lotId, sellerAccountId, returnedCount: 0, recoveryId: recovery.recoveryId, queuedCount: recovery.count, timestamp: intent.timestamp });
    });
    return this.locker.withLocks([`acc:${sellerAccountId}`, `lot:${lotId}`, `stl:${preliminary.stallId}`, `esc:${preliminary.escrowSlotKey}`], () => {
      const lot = this.ledger.lots.get(lotId);
      if (!lot) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
      if (lot.sellerAccountId !== sellerAccountId) {
        return fail("LOT_NOT_OWNED", `Account '${sellerAccountId}' does not own lot '${lotId}'`);
      }
      if (lot.status !== "ACTIVE") {
        return fail("LOT_NOT_ACTIVE", `Lot '${lotId}' is not active`);
      }
      if (expectedRevision !== void 0 && lot.revision !== expectedRevision) {
        return fail("STALE_REVISION", `Stale revision: expected ${expectedRevision}, actual ${lot.revision}`);
      }
      const escrowItem = this.escrowPort.peek(lot.escrowSlotKey);
      if (!escrowItem) {
        return fail("ESCROW_ERROR", `Missing escrow item at slot '${lot.escrowSlotKey}'`);
      }
      const capacity = this.inventoryPort.getAvailableCapacity(sellerAccountId, escrowItem, lot.count);
      if (capacity < lot.count) {
        return fail("INSUFFICIENT_ITEM_SPACE", "Seller inventory has insufficient space to receive delisted item");
      }
      const capErr = this.checkRecoveryCapacity(sellerAccountId, 1);
      if (capErr) return capErr;
      let intent;
      try {
        intent = this.createAndPersistIntent("DELIST", sellerAccountId, { lotId, count: lot.count }, [sellerAccountId]);
      } catch (err) {
        if (err instanceof EconomyError) {
          return fail(err.code, err.message, err.context);
        }
        return fail("STORAGE_ERROR", `Failed to persist delist intent: ${String(err)}`);
      }
      let item2;
      try {
        item2 = this.escrowPort.withdraw(lot.escrowSlotKey);
      } catch (err) {
        this.quarantineOperation(intent, `Escrow withdraw threw: ${String(err)}`);
        try {
          this.commit(true);
        } catch (_) {
        }
        this.freezeGateway(`Escrow withdraw threw during delist: ${String(err)}`);
        return fail("READ_ONLY_MODE", `Escrow withdrawal threw unexpectedly; gateway frozen: ${String(err)}`);
      }
      let addRes;
      let addException = void 0;
      try {
        addRes = this.inventoryPort.addItem(sellerAccountId, item2);
      } catch (err) {
        addException = err;
      }
      if (addException !== void 0) {
        const recoveryId = this.generateRecoveryId();
        this.ledger.recoveries.set(recoveryId, {
          recoveryId,
          originStallId: lot.stallId,
          ownerAccountId: sellerAccountId,
          opId: intent.opId,
          escrowSlotKey: "",
          // no physical recovery item in escrow
          itemPreview: lot.itemPreview,
          count: lot.count,
          reason: `DELIST_DELIVERY_AMBIGUITY: ${String(addException)}`,
          status: "BLOCKED",
          createdAt: Date.now()
        });
        lot.status = "DELISTED";
        lot.revision++;
        lot.updatedAt = Date.now();
        intent.status = "QUARANTINED";
        intent.failureReason = "Delist delivery ambiguous; incident blocked pending investigation";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during delist quarantine commit: ${String(err)}`);
        }
        return fail(
          "QUARANTINE_ERROR",
          `Delist delivery failed ambiguously; incident quarantined under recoveryId '${recoveryId}'`,
          { recoveryId }
        );
      }
      const remainderVal = this.validateDelivery(addRes, lot.count);
      if (!remainderVal.valid || remainderVal.remainderCount > 0) {
        const recoveryId = this.generateRecoveryId();
        const recSlotKey = lot.escrowSlotKey;
        if (remainderVal.valid && remainderVal.remainderItem !== void 0 && remainderVal.remainderCount > 0) {
          try {
            this.escrowPort.deposit(recSlotKey, remainderVal.remainderItem);
          } catch (err) {
            this.freezeGateway(`Escrow deposit threw during delist remainder: ${String(err)}`);
            this.quarantineOperation(intent, `Escrow deposit threw: ${String(err)}`);
            try {
              this.commit();
            } catch (_) {
            }
            return fail("READ_ONLY_MODE", `Escrow deposit threw unexpectedly; gateway frozen: ${String(err)}`);
          }
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: sellerAccountId,
            opId: intent.opId,
            escrowSlotKey: recSlotKey,
            itemPreview: lot.itemPreview,
            count: remainderVal.remainderCount,
            reason: "DELIST_PARTIAL_DELIVERY_REMAINDER",
            status: "PENDING",
            createdAt: Date.now()
          });
        } else {
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: sellerAccountId,
            opId: intent.opId,
            escrowSlotKey: "",
            itemPreview: lot.itemPreview,
            count: remainderVal.remainderCount,
            reason: `DELIST_PARTIAL_AMBIGUITY: ${remainderVal.reason ?? "Contradictory or absent remainder"}`,
            status: "BLOCKED",
            createdAt: Date.now()
          });
        }
        lot.status = "DELISTED";
        lot.revision++;
        lot.updatedAt = Date.now();
        intent.status = remainderVal.valid ? "COMMITTED" : "QUARANTINED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during delist partial commit: ${String(err)}`);
        }
        return fail(
          "QUARANTINE_ERROR",
          `Delist partially delivered (${remainderVal.deliveredCount} delivered, ${remainderVal.remainderCount} in recovery)`,
          { recoveryId, deliveredCount: remainderVal.deliveredCount, remainderCount: remainderVal.remainderCount }
        );
      }
      try {
        this.escrowPort.release(lot.escrowSlotKey);
      } catch (error) {
        this.quarantineOperation(intent, `Release failed: ${String(error)}`);
        this.freezeGateway("Escrow release failed");
        try {
          this.commit(true);
        } catch (_) {
        }
        return fail("READ_ONLY_MODE", "Delivery recorded for investigation; storage release failed");
      }
      lot.status = "DELISTED";
      lot.revision++;
      lot.updatedAt = Date.now();
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Storage failure during delist commit: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        stallId: lot.stallId,
        lotId,
        sellerAccountId,
        returnedCount: lot.count,
        timestamp: intent.timestamp
      });
    });
  }
  claimNextSaleAnnouncement() {
    const blocked = this.checkReady();
    if (blocked) return blocked;
    return this.locker.withLocks(["global:sale-announcements"], () => {
      const op = this.ledger.operations.find((record) => record.type === "BUY" && record.details.saleCompleted === true && record.details.saleAnnouncementClaimed !== true);
      if (!op) return ok(null);
      const receipt = op.details.saleReceipt;
      if (!receipt || receipt.saleId !== op.opId) return fail("CORRUPTED_DATA", "Completed sale receipt missing; announcement held");
      const announcement = {
        opId: op.opId,
        buyerDisplayName: receipt.buyerDisplayName,
        sellerDisplayName: String(op.details.sellerDisplayName ?? "Seller"),
        itemDisplayName: receipt.itemDisplayName,
        count: receipt.bundleCount,
        priceCoins: receipt.grossCoins
      };
      op.details.saleAnnouncementClaimed = true;
      try {
        this.commit();
      } catch (error) {
        return fail("STORAGE_ERROR", `Announcement claim not proven saved: ${String(error)}`);
      }
      return ok(announcement);
    });
  }
  captureSaleNotice(accountId) {
    const account2 = this.ledger.accounts.get(accountId);
    if (!account2) return null;
    const fields = validatedSalesFields(account2);
    if (!fields.unreadSaleCount) return null;
    const snapshot = Object.freeze({
      throughSequence: fields.salesCompletionSequence,
      count: fields.unreadSaleCount,
      grossCoins: fields.unreadSaleGrossCoins,
      taxCoins: fields.unreadSaleTaxCoins,
      netCoins: fields.unreadSaleNetCoins,
      ...fields.unreadSaleRebateCoins ? { charterRebateCoins: fields.unreadSaleRebateCoins } : {}
    });
    this.saleNoticeSnapshots.set(snapshot, { accountId, acknowledgedSequence: fields.salesAcknowledgedSequence });
    return snapshot;
  }
  acknowledgeSaleNotice(accountId, snapshot) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    const evidence = this.saleNoticeSnapshots.get(snapshot);
    if (!evidence || evidence.accountId !== accountId) return fail("STALE_REVISION", "Sale notice snapshot is not an authenticated captured range");
    return this.locker.withLocks([`acc:${accountId}`], () => {
      const account2 = this.ledger.accounts.get(accountId);
      if (!account2) return fail("ACCOUNT_NOT_FOUND", "Sale notice account missing");
      const fields = validatedSalesFields(account2);
      if (fields.salesAcknowledgedSequence !== evidence.acknowledgedSequence || snapshot.throughSequence > fields.salesCompletionSequence) {
        return fail("STALE_REVISION", "This sale notice was already superseded");
      }
      account2.salesAcknowledgedSequence = snapshot.throughSequence;
      account2.unreadSaleCount = fields.unreadSaleCount - snapshot.count;
      account2.unreadSaleGrossCoins = fields.unreadSaleGrossCoins - snapshot.grossCoins;
      account2.unreadSaleTaxCoins = fields.unreadSaleTaxCoins - snapshot.taxCoins;
      account2.unreadSaleNetCoins = fields.unreadSaleNetCoins - snapshot.netCoins;
      account2.unreadSaleRebateCoins = fields.unreadSaleRebateCoins - (snapshot.charterRebateCoins ?? 0);
      account2.revision++;
      account2.updatedAt = Date.now();
      try {
        validatedSalesFields(account2);
        this.commit();
      } catch (error) {
        return fail("STORAGE_ERROR", `Sale notice acknowledgement held: ${String(error)}`);
      }
      this.saleNoticeSnapshots.delete(snapshot);
      return ok(void 0);
    });
  }
  completeDeliveredSale(operation) {
    if (operation.type !== "BUY") throw new Error("Not a market purchase");
    if (operation.details.saleCompleted === true) return;
    const details = operation.details;
    const hold = this.ledger.publicHolds.get(`sale:${operation.opId}`);
    const sellerId = details.sellerAccountId;
    const gross = details.priceCoins;
    if (typeof sellerId !== "string" || typeof gross !== "number" || !Number.isSafeInteger(gross) || gross < 1 || !hold || hold.kind !== "SALE_ESCROW" || hold.operationId !== operation.opId || hold.status !== "HELD" || hold.ownerAccountId !== operation.initiatorAccountId || hold.coins !== gross || this.ledger.monetary.publicHeldCoins < gross) {
      throw new Error("Sale escrow evidence does not match the delivered purchase");
    }
    const seller = this.ledger.accounts.get(sellerId);
    if (!seller) throw new Error("Sale seller missing");
    const tax = calculateSalesTax(gross, seller.marketTaxRemainder ?? 0, this.ledger.monetary.lotteryPotCoins);
    const completedAt = this.financialClock(), rebate = planCharterRebate(this.ledger, sellerId, tax.taxCoins, completedAt);
    if (checkedCoinSum([seller.coins, seller.pendingCoins, tax.netSellerCoins, rebate.coins], "seller headroom") > this.config.maxBalanceCoins) {
      throw new Error("Seller earnings exceed balance cap; sale entitlement remains held");
    }
    const next = {
      ...seller,
      pendingCoins: checkedCoinSum([seller.pendingCoins, tax.netSellerCoins, rebate.coins], "seller pending"),
      lifetimeSalesCoins: checkedCoinSum([seller.lifetimeSalesCoins, gross], "lifetime gross"),
      marketTaxRemainder: tax.nextCarry,
      revision: checkedCoinSum([seller.revision, 1], "seller revision"),
      updatedAt: Date.now()
    };
    const receipt = appendCompletedSale(next, {
      saleId: operation.opId,
      buyerDisplayName: String(details.buyerDisplayName ?? operation.initiatorAccountId),
      itemDisplayName: String(details.itemDisplayName ?? "Market item"),
      bundleCount: Number(details.displayCount ?? details.count),
      grossCoins: gross,
      taxCoins: tax.taxCoins,
      netCoins: tax.netSellerCoins,
      timestamp: completedAt,
      ...rebate.coins ? { charterRebateCoins: rebate.coins } : {}
    });
    Object.assign(seller, next);
    this.ledger.publicHolds.delete(hold.holdId);
    this.ledger.monetary.publicHeldCoins -= gross;
    routeCollectedFee(this.ledger, tax.taxCoins, operation.timestamp);
    applyCharterRebate(this.ledger, rebate);
    details.saleCompleted = true;
    details.saleReceipt = receipt;
    if (rebate.coins) details.charterRebateCoins = rebate.coins;
  }
  catalogForLegacy(lot) {
    const item2 = this.escrowPort.peek(lot.escrowSlotKey), actual = item2 && this.inventoryPort.describeExactItem?.(item2);
    if (!item2 || !actual || actual.count !== lot.count || this.escrowPort.owns?.(lot.escrowSlotKey, lot.stallId) !== true) throw Error("The original native listing slot is missing, changed or unowned");
    const name = Array.from((lot.itemPreview.nameTag || lot.itemPreview.typeId).replace(/§./g, "").replace(/[\x00-\x1f\x7f]/g, " ").trim()).slice(0, 48).join("") || "Market item";
    const catalog = { version: 1, kind: "LOT", name, components: [{ quantity: lot.count, nativeMaxStack: actual.nativeMaxStack, identity: actual.identity, preview: { ...lot.itemPreview, amount: lot.count } }], stock: [{ copyId: lot.lotId, escrowSlotKeys: [lot.escrowSlotKey] }], offers: [] };
    validateListingCatalog(catalog, lot.priceCoins);
    return JSON.parse(JSON.stringify(catalog));
  }
  /** Funding, stock ownership and one existing recovery record publish in the
   * same final financial root BEFORE any native delivery starts. */
  beginCatalogCheckout(buyerAccountId, lotId, options) {
    if (!this.storageManager.isCowEnabled()) return fail("READ_ONLY_MODE", "Qualified checkout requires the existing financial root");
    const prelim = this.ledger.lots.get(lotId);
    if (!prelim) return fail("LOT_NOT_FOUND", "Listing not found");
    const blocked = this.checkReady([buyerAccountId, prelim.sellerAccountId]);
    if (blocked) return blocked;
    const keys = prelim.catalog?.stock.flatMap((copy) => copy.escrowSlotKeys) ?? [prelim.escrowSlotKey];
    return this.locker.withLocks([`acc:${buyerAccountId}`, `acc:${prelim.sellerAccountId}`, `stl:${prelim.stallId}`, `lot:${lotId}`, ...keys.map((key2) => `esc:${key2}`)], () => {
      const lot = this.ledger.lots.get(lotId);
      if (!lot || lot.status !== "ACTIVE") return fail("LOT_NOT_ACTIVE", "Listing is no longer active");
      if (buyerAccountId === lot.sellerAccountId) return fail("CANNOT_BUY_OWN_LOT", "Sellers cannot buy their own listing");
      if (options?.expectedRevision !== void 0 && lot.revision !== options.expectedRevision) return fail("STALE_REVISION", "Listing changed; review its current contents");
      if (options?.expectedPrice !== void 0 && lot.priceCoins !== options.expectedPrice) return fail("STALE_PRICE", "Base price changed");
      const stall = this.ledger.stalls.get(lot.stallId);
      if (!stall || stall.status !== "ACTIVE" || stall.ownerAccountId !== lot.sellerAccountId) return fail("STALL_NOT_OWNED", "This shop is no longer trading");
      let catalog, quote, recovery;
      try {
        catalog = lot.catalog ? JSON.parse(JSON.stringify(lot.catalog)) : this.catalogForLegacy(lot);
        quote = quoteListing(lot, options?.copies ?? 1, catalog);
        if (options?.expectedTotal !== void 0 && quote.priceCoins !== options.expectedTotal) return fail("STALE_PRICE", "Quantity offer changed; confirm the new total");
        if ((catalog.kind === "PACK" || catalog.components.length > 1 || catalog.offers.length) && (stall.tier ?? 5) !== 20) return fail("LOT_LIMIT_EXCEEDED", "This listing no longer has its required entitlement");
        const selected = { ...catalog, stock: quote.stock };
        recovery = this.prepareCatalogRecovery({ ...lot, catalog: selected }, buyerAccountId, "pending-operation", "PURCHASE_COMPONENTS");
        if (recovery.cargo.pieces.some((piece) => piece.phase !== "PENDING")) return fail("ESCROW_ERROR", "A complete exact component set is unavailable");
        const items = recovery.cargo.pieces.map((piece) => {
          if (this.escrowPort.owns?.(piece.escrowSlotKey, lot.stallId) !== true) throw Error("Stock belongs to another storage domain");
          const item2 = this.escrowPort.peek(piece.escrowSlotKey);
          if (!item2) throw Error("Stock is unavailable");
          return item2;
        });
        if (this.inventoryPort.canReceiveItems?.(buyerAccountId, items) !== true) return fail("INSUFFICIENT_ITEM_SPACE", "Make room for the whole purchase before paying");
      } catch (error) {
        return fail("ESCROW_ERROR", String(error));
      }
      const capacity = this.checkRecoveryCapacity(buyerAccountId, 1);
      if (capacity) return capacity;
      const buyer = this.getOrCreateAccount(buyerAccountId, buyerAccountId), seller = this.getOrCreateAccount(lot.sellerAccountId, lot.sellerAccountId);
      if (buyer.coins < quote.priceCoins) return fail("INSUFFICIENT_FUNDS", `Purchase needs ${quote.priceCoins} coins; available balance is ${buyer.coins}`);
      if (totalWealth(seller) + quote.priceCoins > this.config.maxBalanceCoins || !Number.isSafeInteger(seller.lifetimeSalesCoins + quote.priceCoins)) return fail("BALANCE_OVERFLOW", "Seller earnings would exceed their balance limit");
      let intent;
      const count2 = quote.components.reduce((sum, component) => sum + component.quantity, 0);
      try {
        intent = this.createAndPersistIntent("BUY", buyerAccountId, { stallId: lot.stallId, lotId, sellerAccountId: lot.sellerAccountId, priceCoins: quote.priceCoins, count: count2, copies: quote.copies, restockedCopies: quote.stock.filter((copy) => copy.copyId.startsWith("restock_")).length, displayCount: catalog.kind === "PACK" || catalog.components.length > 1 ? quote.copies : count2, recoveryId: recovery.recoveryId, buyerDisplayName: buyer.displayName, sellerDisplayName: seller.displayName, itemDisplayName: catalog.name }, [buyerAccountId, lot.sellerAccountId]);
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      buyer.coins -= quote.priceCoins;
      buyer.revision++;
      buyer.updatedAt = Date.now();
      this.ledger.publicHolds.set(`sale:${intent.opId}`, { holdId: `sale:${intent.opId}`, kind: "SALE_ESCROW", operationId: intent.opId, ownerAccountId: buyerAccountId, coins: quote.priceCoins, status: "HELD", revision: 1, createdAt: intent.timestamp });
      this.ledger.monetary.publicHeldCoins += quote.priceCoins;
      this.ledger.recoveries.set(recovery.recoveryId, { ...recovery, opId: intent.opId });
      catalog.stock = catalog.stock.slice(quote.copies);
      this.ledger.lots.set(lotId, { ...lot, catalog, escrowSlotKey: catalog.stock[0]?.escrowSlotKeys[0] ?? lot.escrowSlotKey, status: catalog.stock.length ? "ACTIVE" : "SOLD", revision: lot.revision + 1, updatedAt: Date.now() });
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      return ok({ opId: intent.opId, stallId: lot.stallId, lotId, buyerAccountId, sellerAccountId: lot.sellerAccountId, priceCoins: quote.priceCoins, count: count2, copies: quote.copies, quarantined: false, deliveryPending: true, recoveryId: recovery.recoveryId, timestamp: intent.timestamp });
    });
  }
  isSaleCompleted(opId) {
    return this.ledger.operations.some((op) => op.opId === opId && op.type === "BUY" && op.details.saleCompleted === true);
  }
  buyLot(buyerAccountId, lotId, options) {
    const custodyStall = this.ledger.lots.get(lotId)?.stallId;
    if (custodyStall) {
      const custody = this.stallCustodyBlocked(custodyStall);
      if (custody) return custody;
    }
    const buyerBlocked = this.checkReady(buyerAccountId);
    if (buyerBlocked) return buyerBlocked;
    const prelimLot = this.ledger.lots.get(lotId);
    if (!prelimLot) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
    if (this.catalogQualified?.() === true) return this.beginCatalogCheckout(buyerAccountId, lotId, options);
    if (prelimLot.catalog || options?.copies !== void 0 && options.copies !== 1) return fail("READ_ONLY_MODE", "Composite checkout is awaiting qualification");
    const sellerBlocked = this.checkReady(prelimLot.sellerAccountId);
    if (sellerBlocked) return sellerBlocked;
    const lockKeys = [
      `acc:${buyerAccountId}`,
      `acc:${prelimLot.sellerAccountId}`,
      `lot:${lotId}`,
      `stl:${prelimLot.stallId}`,
      `esc:${prelimLot.escrowSlotKey}`
    ];
    return this.locker.withLocks(lockKeys, () => {
      const lot = this.ledger.lots.get(lotId);
      if (!lot) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
      if (lot.status !== "ACTIVE") {
        return fail("LOT_NOT_ACTIVE", `Lot '${lotId}' is no longer active (status: ${lot.status})`);
      }
      if (options?.expectedRevision !== void 0 && lot.revision !== options.expectedRevision) {
        return fail("STALE_REVISION", `Stale lot revision: expected ${options.expectedRevision}, actual ${lot.revision}`);
      }
      if (options?.expectedPrice !== void 0 && lot.priceCoins !== options.expectedPrice) {
        return fail("STALE_PRICE", `Stale lot price: expected ${options.expectedPrice}, actual ${lot.priceCoins}`);
      }
      if (buyerAccountId === lot.sellerAccountId) {
        return fail("CANNOT_BUY_OWN_LOT", "Sellers cannot purchase their own lots");
      }
      const buyer = this.getOrCreateAccount(buyerAccountId, buyerAccountId);
      if (buyer.coins < lot.priceCoins) {
        return fail("INSUFFICIENT_FUNDS", `Buyer has ${buyer.coins} coins; lot requires ${lot.priceCoins} coins`);
      }
      const seller = this.getOrCreateAccount(lot.sellerAccountId, lot.sellerAccountId);
      if (totalWealth(seller) + lot.priceCoins > this.config.maxBalanceCoins) {
        return fail("BALANCE_OVERFLOW", "Seller account would exceed maximum balance cap");
      }
      if (!Number.isSafeInteger(seller.lifetimeSalesCoins + lot.priceCoins)) {
        return fail("BALANCE_OVERFLOW", "Lifetime sales counter exceeds exact integer capacity");
      }
      const escrowItem = this.escrowPort.peek(lot.escrowSlotKey);
      if (!escrowItem) {
        return fail("ESCROW_ERROR", `Missing escrow item for lot '${lotId}'`);
      }
      const capacity = this.inventoryPort.getAvailableCapacity(buyerAccountId, escrowItem, lot.count);
      if (capacity < lot.count) {
        return fail(
          "INSUFFICIENT_ITEM_SPACE",
          `Buyer inventory only has capacity for ${capacity} items; requires ${lot.count}`
        );
      }
      const capErr = this.checkRecoveryCapacity(buyerAccountId, 1);
      if (capErr) return capErr;
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "BUY",
          buyerAccountId,
          {
            stallId: lot.stallId,
            lotId,
            sellerAccountId: lot.sellerAccountId,
            priceCoins: lot.priceCoins,
            count: lot.count,
            buyerDisplayName: buyer.displayName,
            sellerDisplayName: seller.displayName,
            itemDisplayName: (lot.itemPreview.nameTag || lot.itemPreview.typeId).slice(0, 160)
          },
          [buyerAccountId, lot.sellerAccountId]
        );
      } catch (err) {
        if (err instanceof EconomyError) {
          return fail(err.code, err.message, err.context);
        }
        return fail("STORAGE_ERROR", `Failed to persist buy intent: ${String(err)}`);
      }
      buyer.coins -= lot.priceCoins;
      buyer.revision++;
      buyer.updatedAt = Date.now();
      if (this.storageManager.isCowEnabled()) {
        this.ledger.publicHolds.set(`sale:${intent.opId}`, {
          holdId: `sale:${intent.opId}`,
          kind: "SALE_ESCROW",
          operationId: intent.opId,
          ownerAccountId: buyerAccountId,
          coins: lot.priceCoins,
          status: "HELD",
          revision: 1,
          createdAt: intent.timestamp
        });
        this.ledger.monetary.publicHeldCoins += lot.priceCoins;
      } else {
        seller.pendingCoins += lot.priceCoins;
        seller.lifetimeSalesCoins += lot.priceCoins;
        seller.revision++;
        seller.updatedAt = Date.now();
      }
      let item2;
      try {
        item2 = this.escrowPort.withdraw(lot.escrowSlotKey);
      } catch (err) {
        this.quarantineOperation(intent, `Escrow withdraw threw: ${String(err)}`);
        try {
          this.commit(true);
        } catch (_) {
        }
        this.freezeGateway(`Escrow withdraw threw during buy: ${String(err)}`);
        return fail("READ_ONLY_MODE", `Escrow withdrawal threw unexpectedly; gateway frozen: ${String(err)}`);
      }
      let addRes;
      let addException = void 0;
      try {
        addRes = this.inventoryPort.addItem(buyerAccountId, item2);
      } catch (err) {
        addException = err;
      }
      let recoveryId;
      if (addException !== void 0) {
        recoveryId = this.generateRecoveryId();
        this.ledger.recoveries.set(recoveryId, {
          recoveryId,
          originStallId: lot.stallId,
          ownerAccountId: buyerAccountId,
          opId: intent.opId,
          escrowSlotKey: "",
          // no physical recovery item in escrow
          itemPreview: lot.itemPreview,
          count: lot.count,
          reason: `BUY_DELIVERY_AMBIGUITY: ${String(addException)}`,
          status: "BLOCKED",
          createdAt: Date.now()
        });
        lot.status = "SOLD";
        lot.revision++;
        lot.updatedAt = Date.now();
        intent.status = "QUARANTINED";
        intent.failureReason = "Buyer item delivery ambiguous; incident blocked pending investigation";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during buy quarantine commit: ${String(err)}`);
        }
        return ok({
          opId: intent.opId,
          stallId: lot.stallId,
          lotId,
          buyerAccountId,
          sellerAccountId: lot.sellerAccountId,
          priceCoins: lot.priceCoins,
          count: lot.count,
          quarantined: true,
          recoveryId,
          timestamp: intent.timestamp
        });
      }
      const remainderVal = this.validateDelivery(addRes, lot.count);
      if (!remainderVal.valid || remainderVal.remainderCount > 0) {
        recoveryId = this.generateRecoveryId();
        const recSlotKey = lot.escrowSlotKey;
        if (remainderVal.valid && remainderVal.remainderItem !== void 0 && remainderVal.remainderCount > 0) {
          try {
            this.escrowPort.deposit(recSlotKey, remainderVal.remainderItem);
          } catch (err) {
            this.freezeGateway(`Escrow deposit threw during buy remainder: ${String(err)}`);
            this.quarantineOperation(intent, `Escrow deposit threw: ${String(err)}`);
            try {
              this.commit();
            } catch (_) {
            }
            return fail("READ_ONLY_MODE", `Escrow deposit threw unexpectedly; gateway frozen: ${String(err)}`);
          }
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: buyerAccountId,
            opId: intent.opId,
            escrowSlotKey: recSlotKey,
            itemPreview: lot.itemPreview,
            count: remainderVal.remainderCount,
            reason: "BUY_PARTIAL_DELIVERY_REMAINDER",
            status: "PENDING",
            createdAt: Date.now()
          });
        } else {
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: buyerAccountId,
            opId: intent.opId,
            escrowSlotKey: "",
            itemPreview: lot.itemPreview,
            count: remainderVal.remainderCount,
            reason: `BUY_PARTIAL_AMBIGUITY: ${remainderVal.reason ?? "Contradictory or absent remainder"}`,
            status: "BLOCKED",
            createdAt: Date.now()
          });
        }
        lot.status = "SOLD";
        lot.revision++;
        lot.updatedAt = Date.now();
        intent.status = remainderVal.valid ? "COMMITTED" : "QUARANTINED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during buy partial commit: ${String(err)}`);
        }
        return ok({
          opId: intent.opId,
          stallId: lot.stallId,
          lotId,
          buyerAccountId,
          sellerAccountId: lot.sellerAccountId,
          priceCoins: lot.priceCoins,
          count: lot.count,
          quarantined: true,
          recoveryId,
          timestamp: intent.timestamp
        });
      }
      try {
        this.escrowPort.release(lot.escrowSlotKey);
      } catch (error) {
        this.quarantineOperation(intent, `Release failed: ${String(error)}`);
        this.freezeGateway("Escrow release failed");
        try {
          this.commit(true);
        } catch (_) {
        }
        return fail("READ_ONLY_MODE", "Delivery recorded for investigation; storage release failed");
      }
      lot.status = "SOLD";
      lot.revision++;
      lot.updatedAt = Date.now();
      intent.status = "COMMITTED";
      if (this.storageManager.isCowEnabled()) {
        try {
          this.completeDeliveredSale(intent);
        } catch (error) {
          this.freezeGateway(`Sale settlement failed: ${String(error)}`);
          return fail("STORAGE_ERROR", "Delivered sale held for settlement review");
        }
      }
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Storage failure during buy commit: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        stallId: lot.stallId,
        lotId,
        buyerAccountId,
        sellerAccountId: lot.sellerAccountId,
        priceCoins: lot.priceCoins,
        count: lot.count,
        quarantined: false,
        timestamp: intent.timestamp
      });
    });
  }
  /** Existing recovery queue, one record per listing/purchase. Every physical
   * component keeps its own source address and state within that record. */
  prepareCatalogRecovery(lot, owner, opId, reason) {
    if (!lot.catalog) throw Error("Composite custody is missing");
    const cargo = cargoFromListing(lot.catalog);
    for (const piece of cargo.pieces) {
      try {
        const item2 = this.escrowPort.peek(piece.escrowSlotKey), actual = item2 && this.inventoryPort.describeExactItem?.(item2);
        if (!actual || actual.identity !== cargo.components[piece.component].identity || actual.count !== piece.count) piece.phase = "BLOCKED";
      } catch {
        piece.phase = "BLOCKED";
      }
    }
    const recoveryId = this.generateRecoveryId(), record = { recoveryId, originStallId: lot.stallId, ownerAccountId: owner, opId, escrowSlotKey: "", itemPreview: lot.itemPreview, count: cargoRemaining(cargo), reason, status: cargoClaimable(cargo) ? "PENDING" : "BLOCKED", createdAt: Date.now(), cargo };
    if (utf8ByteLength2(JSON.stringify(record)) > 27e3) throw Error("Composite recovery exceeds its bounded existing record");
    return record;
  }
  // ==========================================
  // RECOVERY & OWNER CLAIMS
  // ==========================================
  getRecoveryEntries(accountId) {
    const list = [];
    for (const rec of this.ledger.recoveries.values()) {
      if (rec.ownerAccountId === accountId) {
        list.push(rec);
      }
    }
    return list;
  }
  /** One native component per call permits the UI runner to yield between
   * durable steps. Confirmed components are never transferred a second time. */
  claimCargoRecovery(accountId, recoveryId) {
    const initial = this.ledger.recoveries.get(recoveryId);
    const sale = this.ledger.operations.find((op) => op.opId === initial.opId && op.type === "BUY");
    const keys = [`acc:${accountId}`, `rec:${recoveryId}`, ...initial.cargo.pieces.map((piece) => `esc:${piece.escrowSlotKey}`)];
    if (initial.originStallId) keys.push(`stl:${initial.originStallId}`);
    if (sale && typeof sale.details.sellerAccountId === "string") keys.push(`acc:${sale.details.sellerAccountId}`);
    return this.locker.withLocks(keys, () => {
      const rec = this.ledger.recoveries.get(recoveryId), cargo = rec?.cargo;
      if (!rec || !cargo || rec.ownerAccountId !== accountId) return fail("RECOVERY_NOT_FOUND", "Recovery belongs to another account");
      if (rec.status === "CLAIMED" || rec.status === "WRITTEN_OFF") return fail("RECOVERY_ALREADY_CLAIMED", "Recovery is already closed");
      const pending = cargo.pieces.filter((piece2) => piece2.phase === "PENDING"), piece = pending[0];
      if (!piece) return fail("QUARANTINE_ERROR", "Remaining components require native investigation");
      try {
        const items = pending.map((entry) => {
          const item2 = this.escrowPort.peek(entry.escrowSlotKey), actual = item2 && this.inventoryPort.describeExactItem?.(item2);
          if (!item2 || !actual || actual.identity !== cargo.components[entry.component].identity || actual.count !== entry.count - entry.delivered) throw Error("A recovery component changed or is unavailable");
          return item2;
        });
        if (this.inventoryPort.canReceiveItems?.(accountId, items) !== true) return fail("INSUFFICIENT_ITEM_SPACE", "Make room for all remaining complete components before collecting");
      } catch (error) {
        return fail("ESCROW_ERROR", String(error));
      }
      const requested = piece.count - piece.delivered;
      let intent, nativePlan;
      try {
        nativePlan = this.escrowPort.prepareNativeDelivery?.(piece.escrowSlotKey, accountId);
        if (nativePlan && (!nativePlan.manifest || utf8ByteLength2(nativePlan.manifest) > 12e3)) throw Error("Native delivery evidence is unavailable or too large");
      } catch (error) {
        return fail("ESCROW_ERROR", String(error));
      }
      try {
        intent = this.createAndPersistIntent("RECOVERY_CLAIM", accountId, { recoveryId, component: cargo.pieces.indexOf(piece), count: requested, ...nativePlan ? { nativeDeliveryManifest: nativePlan.manifest } : {} }, sale ? [accountId, String(sale.details.sellerAccountId)] : [accountId]);
        piece.phase = "INTENT";
        this.commit();
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      const refresh = () => {
        rec.count = cargoRemaining(cargo);
        rec.status = rec.count === 0 ? "CLAIMED" : cargoClaimable(cargo) ? "PENDING" : "BLOCKED";
        if (rec.status === "CLAIMED") rec.claimedAt = Date.now();
      };
      let observed;
      if (nativePlan) {
        try {
          const result = nativePlan.execute(), valid = result.status !== "AMBIGUOUS" && Number.isSafeInteger(result.deliveredCount) && result.deliveredCount >= 0 && Number.isSafeInteger(result.remainderCount) && result.remainderCount >= 0 && result.deliveredCount + result.remainderCount === requested && (result.status === "DELIVERED" ? result.remainderCount === 0 : result.status === "NO_EFFECT" ? result.deliveredCount === 0 : result.status === "PARTIAL" && result.deliveredCount > 0 && result.remainderCount > 0);
          observed = { valid, deliveredCount: result.deliveredCount, remainderCount: result.remainderCount };
          if (!valid) throw Error("Native source and recipient observations are uncertain");
        } catch (error) {
          piece.phase = "BLOCKED";
          refresh();
          this.quarantineOperation(intent, `Native container transfer uncertain: ${String(error)}`);
          try {
            this.commit();
          } catch {
          }
          return fail("QUARANTINE_ERROR", "Native component transfer is held for investigation; its original physical custody will not be replayed");
        }
      } else {
        let item2;
        try {
          item2 = this.escrowPort.withdraw(piece.escrowSlotKey);
        } catch (error) {
          piece.phase = "BLOCKED";
          refresh();
          this.quarantineOperation(intent, `Composite withdrawal uncertain: ${String(error)}`);
          this.freezeGateway("Composite native custody needs investigation");
          try {
            this.commit(true);
          } catch {
          }
          return fail("READ_ONLY_MODE", "Component withdrawal is held for review");
        }
        let delivery, exception;
        try {
          delivery = this.inventoryPort.addItem(accountId, item2);
        } catch (error) {
          exception = error;
        }
        observed = this.validateDelivery(delivery, requested);
        if (exception !== void 0 || !observed.valid) {
          piece.phase = "BLOCKED";
          refresh();
          this.quarantineOperation(intent, `Composite delivery ambiguous: ${String(exception ?? observed.reason)}`);
          try {
            this.commit();
          } catch {
          }
          return fail("QUARANTINE_ERROR", "This component is held; confirmed earlier components will not be issued again");
        }
        if (observed.remainderCount) {
          try {
            const actual = this.inventoryPort.describeExactItem?.(observed.remainderItem);
            if (!actual || actual.identity !== cargo.components[piece.component].identity || actual.count !== observed.remainderCount) throw Error("Remainder identity differs from original stock");
            this.escrowPort.deposit(piece.escrowSlotKey, observed.remainderItem);
          } catch (error) {
            piece.phase = "BLOCKED";
            refresh();
            this.quarantineOperation(intent, `Composite remainder uncertain: ${String(error)}`);
            this.freezeGateway("Composite remainder requires investigation");
            try {
              this.commit(true);
            } catch {
            }
            return fail("READ_ONLY_MODE", "Actual remainder is held for review");
          }
        }
      }
      piece.delivered += observed.deliveredCount;
      piece.phase = observed.remainderCount ? "PENDING" : "CLAIMED";
      refresh();
      if (!observed.remainderCount) {
        try {
          this.escrowPort.release(piece.escrowSlotKey);
        } catch (error) {
          this.quarantineOperation(intent, `Composite empty reservation release failed: ${String(error)}`);
          this.freezeGateway("Composite storage cleanup requires investigation");
          try {
            this.commit(true);
          } catch {
          }
          return fail("READ_ONLY_MODE", "Delivery is recorded; storage cleanup is held");
        }
      }
      if (cargoRemaining(cargo) === 0 && this.storageManager.isCowEnabled() && sale && !Array.from(this.ledger.recoveries.values()).some((other) => other.opId === sale.opId && other.status !== "CLAIMED")) {
        try {
          this.completeDeliveredSale(sale);
        } catch (error) {
          this.quarantineOperation(intent, String(error));
          try {
            this.commit();
          } catch {
          }
          return fail("STORAGE_ERROR", "Delivered purchase awaits sale settlement");
        }
      }
      intent.status = "COMMITTED";
      this.releaseDrainedStalls();
      try {
        this.commit();
      } catch (error) {
        return fail("STORAGE_ERROR", String(error));
      }
      return ok({ opId: intent.opId, recoveryId, accountId, count: observed.deliveredCount, timestamp: intent.timestamp, moreRemaining: cargoClaimable(cargo), blockedRemainder: cargo.pieces.some((entry) => entry.phase === "BLOCKED" || entry.phase === "INTENT") });
    });
  }
  claimRecoveryItem(accountId, recoveryId) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    const preliminary = this.ledger.recoveries.get(recoveryId);
    if (!preliminary) return fail("RECOVERY_NOT_FOUND", `Recovery entry '${recoveryId}' not found`);
    if (preliminary.cargo) return this.claimCargoRecovery(accountId, recoveryId);
    const lockKeys = [`acc:${accountId}`, `rec:${recoveryId}`, `esc:${preliminary.escrowSlotKey}`];
    if (preliminary.originStallId) lockKeys.push(`stl:${preliminary.originStallId}`);
    const saleOperation = this.ledger.operations.find((op) => op.opId === preliminary.opId && op.type === "BUY");
    if (saleOperation && typeof saleOperation.details.sellerAccountId === "string") lockKeys.push(`acc:${saleOperation.details.sellerAccountId}`);
    return this.locker.withLocks(lockKeys, () => {
      const rec = this.ledger.recoveries.get(recoveryId);
      if (!rec) return fail("RECOVERY_NOT_FOUND", `Recovery entry '${recoveryId}' not found`);
      if (rec.ownerAccountId !== accountId) {
        return fail("RECOVERY_NOT_FOUND", `Recovery entry '${recoveryId}' belongs to another account`);
      }
      if (rec.status === "BLOCKED") {
        return fail(
          "QUARANTINE_ERROR",
          `Recovery entry '${recoveryId}' is blocked for investigation and cannot be claimed automatically`
        );
      }
      if (rec.status !== "PENDING") {
        return fail("RECOVERY_ALREADY_CLAIMED", `Recovery entry '${recoveryId}' is already ${rec.status}`);
      }
      if (!rec.escrowSlotKey || !this.escrowPort.has(rec.escrowSlotKey)) {
        return fail("ESCROW_ERROR", `No untouched physical escrow item exists for recovery slot '${rec.escrowSlotKey}'`);
      }
      const escrowItem = this.escrowPort.peek(rec.escrowSlotKey);
      if (!escrowItem) {
        return fail("ESCROW_ERROR", `Missing item in escrow slot '${rec.escrowSlotKey}'`);
      }
      const capacity = this.inventoryPort.getAvailableCapacity(accountId, escrowItem, rec.count);
      if (capacity < rec.count) {
        return fail(
          "INSUFFICIENT_ITEM_SPACE",
          `Inventory capacity (${capacity}) is insufficient for ${rec.count} items`
        );
      }
      let intent;
      try {
        intent = this.createAndPersistIntent("RECOVERY_CLAIM", accountId, { recoveryId, count: rec.count }, [accountId]);
      } catch (err) {
        if (err instanceof EconomyError) {
          return fail(err.code, err.message, err.context);
        }
        return fail("STORAGE_ERROR", `Failed to persist recovery claim intent: ${String(err)}`);
      }
      let item2;
      try {
        item2 = this.escrowPort.withdraw(rec.escrowSlotKey);
      } catch (err) {
        this.freezeGateway(`Escrow withdraw threw during claim: ${String(err)}`);
        this.quarantineOperation(intent, `Escrow withdraw threw: ${String(err)}`);
        try {
          this.commit();
        } catch (_) {
        }
        return fail("READ_ONLY_MODE", `Escrow withdrawal threw unexpectedly; gateway frozen: ${String(err)}`);
      }
      let addRes;
      let addException = void 0;
      try {
        addRes = this.inventoryPort.addItem(accountId, item2);
      } catch (err) {
        addException = err;
      }
      if (addException !== void 0) {
        rec.status = "BLOCKED";
        rec.escrowSlotKey = "";
        rec.reason = `CLAIM_DELIVERY_AMBIGUITY: ${String(addException)}`;
        intent.status = "QUARANTINED";
        intent.failureReason = "Recovery claim delivery ambiguous; entry blocked";
        try {
          this.commit();
        } catch (_) {
        }
        return fail("QUARANTINE_ERROR", "Delivery failed ambiguously during recovery claim; incident blocked");
      }
      const remainderVal = this.validateDelivery(addRes, rec.count);
      if (!remainderVal.valid || remainderVal.remainderCount > 0) {
        if (remainderVal.valid && remainderVal.remainderItem !== void 0 && remainderVal.remainderCount > 0) {
          try {
            this.escrowPort.deposit(rec.escrowSlotKey, remainderVal.remainderItem);
          } catch (err) {
            this.freezeGateway(`Escrow deposit threw during claim remainder: ${String(err)}`);
            this.quarantineOperation(intent, `Escrow deposit threw: ${String(err)}`);
            try {
              this.commit();
            } catch (_) {
            }
            return fail("READ_ONLY_MODE", `Escrow deposit threw unexpectedly; gateway frozen: ${String(err)}`);
          }
          rec.count = remainderVal.remainderCount;
          rec.status = "PENDING";
        } else {
          rec.count = remainderVal.remainderCount;
          rec.status = "BLOCKED";
          rec.escrowSlotKey = "";
          rec.reason = `CLAIM_PARTIAL_AMBIGUITY: ${remainderVal.reason ?? "Contradictory or absent remainder"}`;
        }
        intent.status = remainderVal.valid ? "COMMITTED" : "QUARANTINED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during partial claim commit: ${String(err)}`);
        }
        if (!remainderVal.valid) return fail("QUARANTINE_ERROR", "Recovery delivery evidence is contradictory or incomplete; incident blocked", { recoveryId });
        return ok({
          opId: intent.opId,
          recoveryId,
          accountId,
          count: remainderVal.deliveredCount,
          timestamp: intent.timestamp
        });
      }
      try {
        this.escrowPort.release(rec.escrowSlotKey);
      } catch (error) {
        this.quarantineOperation(intent, `Recovery release failed: ${String(error)}`);
        this.freezeGateway("Recovery release failed");
        try {
          this.commit(true);
        } catch (_) {
        }
        return fail("READ_ONLY_MODE", "Recovery requires investigation");
      }
      rec.status = "CLAIMED";
      if (this.storageManager.isCowEnabled() && saleOperation && !Array.from(this.ledger.recoveries.values()).some((other) => other.opId === saleOperation.opId && other.status !== "CLAIMED")) {
        try {
          this.completeDeliveredSale(saleOperation);
        } catch (error) {
          this.freezeGateway(`Recovered sale settlement failed: ${String(error)}`);
          return fail("STORAGE_ERROR", "Delivered recovery held for sale settlement review");
        }
      }
      rec.claimedAt = Date.now();
      this.releaseDrainedStalls();
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Storage failure during claim commit: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        recoveryId,
        accountId,
        count: rec.count,
        timestamp: intent.timestamp
      });
    });
  }
  reviewRecoveryIncident(adminId, recoveryId, action, reason, expectedSnapshot) {
    const recCheck = this.ledger.recoveries.get(recoveryId);
    if (!recCheck) return fail("RECOVERY_NOT_FOUND", `Recovery entry '${recoveryId}' not found`);
    const blocked = this.checkReady(recCheck.ownerAccountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`rec:${recoveryId}`], () => {
      const rec = this.ledger.recoveries.get(recoveryId);
      if (!rec) return fail("RECOVERY_NOT_FOUND", `Recovery entry '${recoveryId}' not found`);
      if (rec.status !== "BLOCKED") {
        return fail("QUARANTINE_ERROR", `Recovery entry '${recoveryId}' is not blocked (status: ${rec.status})`);
      }
      if (expectedSnapshot !== void 0 && JSON.stringify(rec) !== expectedSnapshot) return fail("STALE_REVISION", "Recovery evidence changed during review");
      if (rec.cargo && (!reason || reason.trim().length < 16 || reason.trim().length > 512)) return fail("QUARANTINE_ERROR", "Document the original component investigation in16to512characters");
      if (action === "APPROVE" && rec.cargo) {
        try {
          for (const piece of rec.cargo.pieces) {
            if (piece.phase === "CLAIMED") continue;
            const item2 = this.escrowPort.peek(piece.escrowSlotKey), actual = item2 && this.inventoryPort.describeExactItem?.(item2);
            if (!actual || actual.identity !== rec.cargo.components[piece.component].identity || actual.count !== piece.count - piece.delivered || !rec.originStallId || this.escrowPort.owns?.(piece.escrowSlotKey, rec.originStallId) !== true) throw Error("Every remaining component must exist untouched in its original owned native slot");
          }
        } catch (error) {
          return fail("QUARANTINE_ERROR", `Cannot approve composite recovery: ${String(error)}`);
        }
      } else if (action === "APPROVE") {
        if (!rec.escrowSlotKey || !this.escrowPort.has(rec.escrowSlotKey)) {
          return fail(
            "QUARANTINE_ERROR",
            `Cannot approve recovery entry '${recoveryId}': absent proven untouched existing escrow item`
          );
        }
      }
      let intent;
      try {
        intent = this.createAndPersistIntent("ADMIN_TAKE", adminId, { recoveryId, action, ...reason ? { reason: reason.trim() } : {}, ...rec.cargo ? { componentKeys: rec.cargo.pieces.filter((piece) => piece.phase !== "CLAIMED").map((piece) => piece.escrowSlotKey) } : {} });
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist review intent: ${String(err)}`);
      }
      if (action === "APPROVE" && rec.cargo) {
        for (const piece of rec.cargo.pieces) if (piece.phase !== "CLAIMED") piece.phase = "PENDING";
      }
      rec.status = action === "APPROVE" ? "PENDING" : "WRITTEN_OFF";
      rec.reason = `${rec.reason} [REVIEWED: ${action} by ${adminId}${reason ? `: ${reason.trim()}` : ""}]`;
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit incident review: ${String(err)}`);
      }
      return ok(rec);
    });
  }
  // ==========================================
  // BACKED ADMIN GIVE / TAKE
  // ==========================================
  adminGiveCoins(adminId, targetAccountId, amount, reason) {
    const blocked = this.checkReady(targetAccountId);
    if (blocked) return blocked;
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount % this.config.diamondToCoinRate !== 0) {
      return fail(
        "INVALID_AMOUNT",
        `Admin give amount must be a positive integer multiple of ${this.config.diamondToCoinRate}`
      );
    }
    return this.locker.withLocks([`acc:${targetAccountId}`, "global:reserve"], () => {
      const target = this.getOrCreateAccount(targetAccountId, targetAccountId);
      if (totalWealth(target) + amount > this.config.maxBalanceCoins) {
        return fail("BALANCE_OVERFLOW", `Target account would exceed balance cap of ${this.config.maxBalanceCoins}`);
      }
      const reserveIncrease = amount / this.config.diamondToCoinRate;
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "ADMIN_GIVE",
          adminId,
          { targetAccountId, amount, reason, reserveIncrease },
          [targetAccountId]
        );
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist admin give intent: ${String(err)}`);
      }
      target.coins += amount;
      target.revision++;
      target.updatedAt = Date.now();
      this.ledger.reserveDiamonds += reserveIncrease;
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Storage failure during admin give commit: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        targetAccountId,
        amountCoins: amount,
        reserveChangeDiamonds: reserveIncrease,
        newBalanceCoins: target.coins,
        newReserveDiamonds: this.ledger.reserveDiamonds,
        timestamp: intent.timestamp
      });
    });
  }
  adminTakeCoins(adminId, targetAccountId, amount, reason) {
    const blocked = this.checkReady(targetAccountId);
    if (blocked) return blocked;
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount % this.config.diamondToCoinRate !== 0) {
      return fail(
        "INVALID_AMOUNT",
        `Admin take amount must be a positive integer multiple of ${this.config.diamondToCoinRate}`
      );
    }
    return this.locker.withLocks([`acc:${targetAccountId}`, "global:reserve"], () => {
      const target = this.ledger.accounts.get(targetAccountId);
      if (!target) return fail("ACCOUNT_NOT_FOUND", `Account '${targetAccountId}' not found`);
      if (totalWealth(target) < amount) {
        return fail("INSUFFICIENT_FUNDS", `Target account has ${target.coins} coins; requires ${amount}`);
      }
      const reserveDecrease = amount / this.config.diamondToCoinRate;
      if (this.ledger.reserveDiamonds < reserveDecrease) {
        return fail("INSUFFICIENT_RESERVE", "Bank reserve has insufficient diamonds for backed deduction");
      }
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "ADMIN_TAKE",
          adminId,
          { targetAccountId, amount, reason, reserveDecrease },
          [targetAccountId]
        );
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist admin take intent: ${String(err)}`);
      }
      const fromAvailable = Math.min(target.coins, amount);
      target.coins -= fromAvailable;
      target.pendingCoins -= amount - fromAvailable;
      target.revision++;
      target.updatedAt = Date.now();
      this.ledger.reserveDiamonds -= reserveDecrease;
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Storage failure during admin take commit: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        targetAccountId,
        amountCoins: amount,
        reserveChangeDiamonds: -reserveDecrease,
        newBalanceCoins: target.coins,
        newReserveDiamonds: this.ledger.reserveDiamonds,
        timestamp: intent.timestamp
      });
    });
  }
  // ==========================================
  // RANKINGS & BROADCAST DATA
  // ==========================================
  getLeaderboard(limit = 100) {
    return this.ledger.getLeaderboard(limit);
  }
  getChatTopAccounts() {
    return this.ledger.getChatTopAccounts();
  }
  getHologramTopAccounts() {
    return this.ledger.getHologramTopAccounts();
  }
  // ==========================================
  // DIAGNOSTICS & AUDITING
  // ==========================================
  getDiagnostics() {
    const diag = this.ledger.getDiagnostics(this.shardBytesUsage);
    const extraWarnings = [...diag.warnings];
    if (this.frozen) {
      extraWarnings.push(`GATEWAY_FROZEN: ${this.freezeReason ?? "storage write failure"}`);
    }
    if (this.fencedOpIds.size > 0) {
      extraWarnings.push(`INTERRUPTED_OPERATIONS_FENCED: ${this.fencedOpIds.size} interrupted operation(s) fenced on startup`);
    }
    if (this.fencedAccounts.size > 0) {
      extraWarnings.push(`FENCED_ACCOUNTS: ${this.fencedAccounts.size} account(s) fenced pending explicit reconciliation`);
    }
    return {
      ...diag,
      healthy: !this.ledger.corrupted && !this.frozen && this.fencedOpIds.size === 0 && diag.invariantHolds,
      warnings: extraWarnings
    };
  }
  getAuditLog(limit = 50) {
    return this.ledger.operations.slice(-limit);
  }
  // ==========================================
  // INTERNAL HELPERS
  // ==========================================
  sanitizeDisplayName(name) {
    const trimmed = name.trim().replace(/§[0-9a-fk-or]/gi, "");
    const clean = trimmed.length > 0 ? trimmed : "Unknown";
    return clean.slice(0, this.config.maxDisplayNameLength);
  }
  generateOpId(type) {
    return `op_${type.toLowerCase()}_${Date.now()}_${++this.opSeq}`;
  }
  generateLotId() {
    return `lot_${Date.now()}_${++this.lotSeq}`;
  }
  generateRecoveryId() {
    return `rec_${Date.now()}_${++this.recSeq}`;
  }
};

// source/server-addons/economy/src/core/player_services.ts
var REGISTRY = "bank:column_registry";
var BINDINGS = "bank:column_bindings";
var PlayerServices = class {
  constructor(gateway, witness) {
    this.gateway = gateway;
    this.witness = witness;
  }
  registryPort(draft) {
    return {
      get: (key2) => draft ? draft.data(key2) : this.gateway.read(key2),
      set: (key2, value) => {
        if (!draft || !value || typeof value !== "object") throw Error("Registry publication requires an object in the existing financial transaction");
        draft.state(key2, value);
      },
      remove: (key2) => {
        if (!draft) throw Error("Registry retirement requires the existing financial transaction");
        draft.removeEmpty(key2);
      }
    };
  }
  registry(draft) {
    const registry = readRegistryRecord(this.registryPort(draft), REGISTRY);
    if (registry) validateColumnRegistry(registry);
    return registry;
  }
  bindings(draft) {
    const rows = draft?.data(BINDINGS)?.rows ?? (!draft ? this.gateway.read(BINDINGS)?.rows : void 0) ?? [];
    if (!Array.isArray(rows) || rows.length > MAX_COLUMNS) throw Error("Invalid storage ownership registry");
    const registry = this.registry(draft);
    if (registry && rows.length > columnCapacity(registry)) throw Error("Storage ownership exceeds registered capacity");
    const owners = /* @__PURE__ */ new Set(), columns = /* @__PURE__ */ new Set();
    for (const row of rows) {
      if (!row || typeof row.accountId !== "string" || !row.accountId || typeof row.columnId !== "string" || !row.columnId || typeof row.stallId !== "string" || !row.stallId || ![0, 5, 10, 20].includes(row.marketTier) || ![0, 1, 5].includes(row.requestTier) || !Number.isSafeInteger(row.revision) || row.revision < 1 || owners.has(row.accountId) || columns.has(row.columnId)) throw Error("Invalid or duplicate storage ownership");
      if (row.marketTier) {
        const stall = (draft?.stalls ?? this.gateway.engine.getLedger().stalls).get(row.stallId);
        if (stall && (stall.ownerAccountId !== row.accountId || stall.columnId !== row.columnId || ![5, 10, 20].includes(stall.tier ?? 0))) throw Error("Market ownership does not match the storage binding");
        if (stall) row.marketTier = stall.tier;
      }
      owners.add(row.accountId);
      columns.add(row.columnId);
    }
    return rows;
  }
  binding(accountId) {
    return this.bindings().find((row) => row.accountId === accountId);
  }
  ownership() {
    return this.bindings().map((row) => ({ columnId: row.columnId, accountId: row.accountId }));
  }
  column(accountId) {
    const binding = this.binding(accountId), registry = this.registry();
    const column = registry?.columns.find((c) => c.columnId === binding?.columnId);
    if (!column) throw Error("Enable a service at a teller to receive registered storage");
    return column;
  }
  register(registry, operatorId, sequence, now2) {
    validateColumnRegistry(registry);
    if (registry.phase !== "READY") throw Error("All declared storage columns must be ready before registration");
    if (!this.witness) throw Error("Native storage verification unavailable");
    const old = this.registry(), oldSignature = JSON.stringify(old);
    const prefix = !!old && old.bankId === registry.bankId && old.dimension === registry.dimension && columnCapacity(registry) >= columnCapacity(old) && old.columns.every((column, index3) => JSON.stringify(column) === JSON.stringify(registry.columns[index3]));
    if (old && (!prefix || registry.columns.length < old.columns.length)) throw Error("Registered storage can only be extended without moving or replacing its original columns");
    const oldUnits = new Set(old?.columns.flatMap((column) => column.units.map((unit) => unit.unitId)) ?? []);
    for (const column of registry.columns) for (const unit of column.units) validateNativeWitness(unit, this.witness.queryUnitWitness(registry.dimension, unit), { requireEmpty: !oldUnits.has(unit.unitId) });
    this.gateway.transact({ issuer: `columns_register:${operatorId}`, sequence, body: { bankId: registry.bankId, revision: registry.revision, checksum: computeChecksum3(JSON.stringify(registry)) }, now: now2 }, (draft) => {
      if (JSON.stringify(this.registry(draft)) !== oldSignature) throw Error("Registered storage changed before publication");
      this.bindings(draft);
      writeRegistryRecord(this.registryPort(draft), REGISTRY, registry);
      return { registered: true };
    });
  }
  enable(accountId, service, sequence, now2, market) {
    const registry = this.registry();
    if (!registry) throw Error("An operator must register upstairs storage before services can be enabled");
    return this.gateway.transact({ issuer: `services:${accountId}`, sequence, body: { service, stallId: market?.stallId ?? null }, now: now2 }, (draft) => {
      const account2 = draft.account(accountId);
      if (!account2.bankCardActivated) throw Error("Activate your bank card at a teller first");
      const rows = this.bindings(draft);
      let binding = rows.find((row) => row.accountId === accountId);
      const column = registry.columns.find((c) => binding ? c.columnId === binding.columnId : !rows.some((r) => r.columnId === c.columnId) && (!market || c.stallId === market.stallId));
      if (!column) throw Error("No unassigned registered storage column is available");
      if (!this.witness) throw Error("Native storage verification unavailable");
      for (const unit of column.units) validateNativeWitness(unit, this.witness.queryUnitWitness(registry.dimension, unit), { requireEmpty: !binding });
      if (!binding) {
        binding = { accountId, columnId: column.columnId, stallId: column.stallId, marketTier: 0, requestTier: 0, revision: 1 };
        rows.push(binding);
      }
      if (service === "MARKET" && draft.stalls.get(column.stallId)?.status === "DRAINING") throw Error("Collect remaining market recovery and buffer stock before reopening your stall");
      if (service === "MARKET" && !draft.stalls.has(column.stallId)) {
        if (!market || market.stallId !== column.stallId) throw Error("Choose your assigned market stall");
        if (draft.stalls.has(market.stallId) || [...draft.stalls.values()].some((s) => s.ownerAccountId === accountId)) throw Error("Market stall already assigned");
        if (!binding.marketTier) {
          draft.debit(accountId, 10);
          draft.routeFee(10, now2);
          binding.marketTier = 5;
        }
        const stall = {
          stallId: column.stallId,
          ownerAccountId: accountId,
          displayName: market.displayName.slice(0, 48),
          location: market.location,
          status: "ACTIVE",
          tier: binding.marketTier,
          columnId: column.columnId,
          revision: 1,
          lotIds: [],
          createdAt: now2,
          updatedAt: now2
        };
        draft.stalls.set(stall.stallId, stall);
      }
      if (service === "REQUESTS") binding.requestTier = binding.requestTier || 1;
      binding.revision++;
      draft.state(BINDINGS, { rows });
      return binding;
    });
  }
  upgradeRequests(accountId, sequence, revision, now2) {
    return this.gateway.transact({ issuer: `request_upgrade:${accountId}`, sequence, body: { revision }, now: now2 }, (draft) => {
      const rows = this.bindings(draft), binding = rows.find((row) => row.accountId === accountId);
      if (!binding?.requestTier) throw Error("Enable Special Requests at a teller first");
      if (binding.revision !== revision || binding.requestTier !== 1) throw Error("Request capacity changed; refresh the teller menu");
      draft.debit(accountId, 10);
      draft.routeFee(10, now2);
      binding.requestTier = 5;
      binding.revision++;
      draft.state(BINDINGS, { rows });
      return binding;
    });
  }
};

// source/server-addons/economy/src/core/special_requests_engine.ts
var INDEX2 = "requests:index";
function validateRequestItem(item2) {
  if (!item2 || !/^minecraft:[a-z0-9_]+$/.test(item2.typeId) || !Number.isSafeInteger(item2.count) || item2.count < 1 || item2.count > 3456) throw Error("Select a valid Minecraft item and whole quantity fitting the request chest");
  if (item2.maxDamage !== void 0 && (!Number.isSafeInteger(item2.maxDamage) || item2.maxDamage < 0)) throw Error("Invalid durability requirement");
  if (item2.enchantments && (Object.keys(item2.enchantments).length > 20 || Object.entries(item2.enchantments).some(([id2, n]) => !/^\w+$/.test(id2) || !Number.isSafeInteger(n) || n < 1 || n > 255))) throw Error("Invalid enchantment requirements");
}
function validateSpecialRequest(job) {
  if (!job || typeof job.id !== "string" || !job.id || typeof job.poster !== "string" || !job.poster || !Number.isSafeInteger(job.revision) || job.revision < 1 || !Number.isSafeInteger(job.createdAt) || job.createdAt < 0 || !Number.isSafeInteger(job.expiresAt) || job.expiresAt !== job.createdAt + 2592e5 || !["OPEN", "DELIVERY_INTENT", "COMPLETE", "COLLECTION_INTENT", "COLLECTED", "CANCELLED", "EXPIRED", "HELD"].includes(job.status) || !["FUNDED", "PAID", "REFUNDED"].includes(job.rewardState)) throw Error("Corrupt Special Request");
  if (job.status === "HELD" && (job.heldPhase !== "DELIVERY" && job.heldPhase !== "COLLECTION" || job.rewardState !== (job.heldPhase === "DELIVERY" ? "FUNDED" : "PAID"))) throw Error("Invalid held request phase");
  if (["DELIVERY_INTENT", "COLLECTION_INTENT", "COMPLETE", "COLLECTED", "HELD"].includes(job.status) && (typeof job.fulfiller !== "string" || !job.fulfiller || job.fulfiller === job.poster || typeof job.manifest !== "string" || !job.manifest || job.manifest.length > 12e3)) throw Error("Missing request custody identity");
  checkedCoins(job.reward, "request reward");
  if (!job.reward) throw Error("Empty request reward");
  validateRequestItem(job.item);
  if (["OPEN", "DELIVERY_INTENT"].includes(job.status) && job.rewardState !== "FUNDED") throw Error("Unfunded request state");
  if (["COMPLETE", "COLLECTION_INTENT", "COLLECTED"].includes(job.status) && job.rewardState !== "PAID") throw Error("Unpaid completed request");
  if (["CANCELLED", "EXPIRED"].includes(job.status) && job.rewardState !== "REFUNDED") throw Error("Unrefunded terminal request");
  return job;
}
var SpecialRequests = class {
  constructor(gateway, services, custody, reportExpiryError) {
    this.gateway = gateway;
    this.services = services;
    this.custody = custody;
    this.reportExpiryError = reportExpiryError;
  }
  lastExpiryAttempt;
  all() {
    const ids = this.gateway.read(INDEX2)?.ids ?? [];
    if (!Array.isArray(ids) || ids.length > 1e3 || new Set(ids).size !== ids.length) throw Error("Invalid request index");
    const jobs = ids.map((id2) => {
      if (typeof id2 !== "string" || !id2.startsWith("request:")) throw Error("Invalid request record identity");
      const job = validateSpecialRequest(this.gateway.read(id2));
      if (job.id !== id2) throw Error("Request index and record identity disagree");
      return job;
    });
    if (checkedCoinSum(jobs.filter((j) => j.rewardState === "FUNDED").map((j) => j.reward), "request liabilities") !== this.gateway.engine.getLedger().monetary.jobHeldCoins) throw Error("Request liabilities do not reconcile with the ledger");
    return jobs;
  }
  get(id2) {
    const job = this.all().find((j) => j.id === id2);
    if (!job) throw Error("Request unavailable or mismatched identity");
    return job;
  }
  heldRewards(accountId) {
    return checkedCoinSum(this.all().filter((j) => j.poster === accountId && j.rewardState === "FUNDED").map((j) => j.reward), "held request rewards");
  }
  post(poster, item2, reward, sequence, now2) {
    validateRequestItem(item2);
    checkedCoins(reward, "reward");
    if (!reward) throw Error("Reward must be at least one coin");
    const id2 = `request:${poster}:${sequence}`;
    return this.gateway.transact({ issuer: `requests_post:${poster}`, sequence, body: { item: item2, reward }, now: now2 }, (draft) => {
      const binding = this.services.binding(poster);
      if (!binding?.requestTier) throw Error("Enable Special Requests at a teller first");
      let jobs = this.all();
      if (jobs.length >= 200) {
        const eligible = jobs.filter((j) => ["COLLECTED", "CANCELLED", "EXPIRED"].includes(j.status) && j.rewardState !== "FUNDED" && !draft.hold(`refund:${j.id}`)?.coins);
        const retired = eligible.slice(0, Math.max(0, jobs.length - 100));
        const ids = new Set(retired.map((j) => j.id));
        for (const job2 of retired) {
          draft.removeEmpty(job2.id);
          draft.removeEmpty(`service:cursor:request_transfer:${job2.id}`);
        }
        const archive = draft.data("requests:archive") ?? { count: 0, recent: [] };
        draft.state("requests:archive", { count: archive.count + retired.length, recent: [...archive.recent, ...retired.map((j) => j.id)].slice(-20) });
        jobs = jobs.filter((j) => !ids.has(j.id));
      }
      const open = jobs.filter((j) => ["OPEN", "DELIVERY_INTENT"].includes(j.status) || j.status === "HELD" && j.rewardState === "FUNDED");
      if (open.length >= 50 || open.filter((j) => j.poster === poster).length >= binding.requestTier) throw Error("Open request limit reached");
      if (jobs.length >= 1e3) throw Error("Request capacity is occupied by unresolved deliveries; collect or resolve them before posting");
      draft.debit(poster, reward);
      draft.monetary.jobHeldCoins = checkedCoinSum([draft.monetary.jobHeldCoins, reward], "request funding");
      const job = { id: id2, poster, item: item2, reward, createdAt: now2, expiresAt: now2 + 2592e5, revision: 1, status: "OPEN", rewardState: "FUNDED" };
      draft.state(id2, job);
      draft.state(INDEX2, { ids: [...jobs.map((j) => j.id), id2] });
      return job;
    });
  }
  cancel(poster, id2, sequence, revision, now2, expired = false) {
    this.gateway.transact({ issuer: `requests_cancel:${poster}`, sequence, body: { id: id2, revision, expired }, now: now2 }, (draft) => {
      const job = validateSpecialRequest(draft.data(id2));
      if (job.poster !== poster || job.revision !== revision || job.status !== "OPEN" || expired && now2 < job.expiresAt) throw Error("Request changed or cannot be refunded");
      const account2 = draft.account(poster);
      const fits = checkedCoinSum([account2.coins, account2.pendingCoins, job.reward], "refund balance") <= this.gateway.engine.getConfig().maxBalanceCoins;
      if (fits) account2.coins += job.reward;
      else draft.put(`refund:${job.id}`, "PROTECTED_REFUND", job.reward, { kind: "REQUEST_REFUND", requestId: job.id }, poster);
      draft.monetary.jobHeldCoins -= job.reward;
      job.status = expired ? "EXPIRED" : "CANCELLED";
      job.rewardState = "REFUNDED";
      job.revision++;
      draft.state(id2, job);
      return { refunded: job.reward };
    });
  }
  fulfill(fulfiller, id2, revision, now2) {
    const job = this.get(id2);
    if (job.poster === fulfiller || job.status !== "OPEN" || job.revision !== revision || now2 >= job.expiresAt) throw Error("Request changed, expired, or belongs to you");
    const recipient = this.gateway.engine.getAccount(fulfiller);
    if (!recipient || checkedCoinSum([recipient.coins, recipient.pendingCoins, job.reward], "pending earnings") > this.gateway.engine.getConfig().maxBalanceCoins) throw Error("Free bank balance capacity before fulfilling this request");
    const plan = this.custody.prepareFulfillment(job, fulfiller);
    this.transfer(job, fulfiller, plan, "DELIVERY", now2);
  }
  collect(poster, id2, revision, now2) {
    const job = this.get(id2);
    if (job.poster !== poster || job.revision !== revision || job.status !== "COMPLETE") throw Error("Delivery changed or cannot be collected");
    this.transfer(job, poster, this.custody.prepareCollection(job), "COLLECTION", now2);
  }
  transfer(job, actor, plan, phase, now2) {
    if (typeof plan.manifest !== "string" || !plan.manifest || plan.manifest.length > 12e3) throw Error("Native custody evidence unavailable or exceeds capacity");
    const issuer = `request_transfer:${job.id}`, seq = this.gateway.nextSequence(issuer), originalStatus = job.status;
    this.gateway.transact({ issuer, sequence: seq, body: { phase, revision: job.revision, actor }, now: now2 }, (draft) => {
      const current2 = validateSpecialRequest(draft.data(job.id));
      if (current2.revision !== job.revision || current2.status !== originalStatus) throw Error("Request changed before custody");
      draft.account(actor);
      current2.status = phase === "DELIVERY" ? "DELIVERY_INTENT" : "COLLECTION_INTENT";
      current2.manifest = plan.manifest;
      current2.heldPhase = phase;
      current2.fulfiller = phase === "DELIVERY" ? actor : current2.fulfiller;
      current2.revision++;
      draft.state(job.id, current2);
      return { intent: true };
    });
    let outcome = "AMBIGUOUS";
    try {
      outcome = plan.execute();
    } catch {
    }
    const settled = this.gateway.transact({ issuer, sequence: seq + 1, body: { phase, outcome, actor }, now: now2 }, (draft) => {
      const current2 = validateSpecialRequest(draft.data(job.id));
      if (current2.manifest !== plan.manifest || current2.status !== (phase === "DELIVERY" ? "DELIVERY_INTENT" : "COLLECTION_INTENT")) throw Error("Custody intent changed");
      if (outcome === "NO_EFFECT") current2.status = originalStatus;
      else if (outcome === "AMBIGUOUS") current2.status = "HELD";
      else if (phase === "DELIVERY") {
        const account2 = draft.account(actor);
        if (checkedCoinSum([account2.coins, account2.pendingCoins, current2.reward], "pending reward") > this.gateway.engine.getConfig().maxBalanceCoins) {
          current2.status = "HELD";
        } else {
          account2.pendingCoins += current2.reward;
          draft.monetary.jobHeldCoins -= current2.reward;
          current2.rewardState = "PAID";
          current2.status = "COMPLETE";
        }
      } else current2.status = "COLLECTED";
      current2.revision++;
      draft.state(job.id, current2);
      return { status: current2.status };
    });
    if (settled.status === "HELD") throw Error("Custody is held for operator review; do not retry");
    if (outcome !== "COMPLETE") throw Error(outcome === "NO_EFFECT" ? "Nothing transferred; capacity or item state changed" : "Custody is held for operator review; do not retry");
  }
  expire(now2) {
    const expired = this.all().filter((job) => job.status === "OPEN" && now2 >= job.expiresAt);
    const start = expired.findIndex((job) => job.id === this.lastExpiryAttempt) + 1;
    for (let offset = 0; offset < Math.min(4, expired.length); offset++) {
      const job = expired[(start + offset) % expired.length];
      this.lastExpiryAttempt = job.id;
      try {
        this.cancel(job.poster, job.id, this.gateway.nextSequence(`requests_cancel:${job.poster}`), job.revision, now2, true);
      } catch (error) {
        if (!this.gateway.ready) throw error;
        this.reportExpiryError?.(job.id, error);
      }
    }
  }
};

// source/server-addons/economy/src/runtime/request_custody.ts
import { world as world7, ItemStack as ItemStack5 } from "@minecraft/server";
var fingerprint = (item2) => item2 ? itemFingerprint(item2) : void 0;
function playerInventory(account2) {
  const players = world7.getAllPlayers().filter((p) => p.getDynamicProperty("bedrock_econ:account_id") === account2);
  if (players.length !== 1 || world7.getDynamicProperty(`bedrock_econ:account_binding:${account2}`) !== players[0].id || world7.getDynamicProperty(`bedrock_econ:player_binding:${players[0].id}`) !== account2) throw Error("Authenticated player inventory is unavailable");
  const inventory = players[0].getComponent("minecraft:inventory")?.container;
  if (!players[0].isValid || !inventory) throw Error("Player inventory is unavailable");
  return inventory;
}
function matches(item2, spec) {
  if (item2.typeId !== spec.typeId) return false;
  if (spec.maxDamage === void 0 && !spec.enchantments) {
    const ordinary = new ItemStack5(spec.typeId, 1);
    return item2.maxAmount > 1 && item2.isStackableWith(ordinary);
  }
  if (spec.maxDamage !== void 0) {
    const component = item2.getComponent("minecraft:durability");
    if (!component || component.damage > spec.maxDamage) return false;
  }
  if (spec.enchantments) {
    const component = item2.getComponent("minecraft:enchantable");
    if (!component) return false;
    const actual = Object.fromEntries(component.getEnchantments().map((e) => [e.type.id.replace(/^minecraft:/, ""), e.level]));
    if (JSON.stringify(Object.entries(actual).sort()) !== JSON.stringify(Object.entries(spec.enchantments).sort())) return false;
  }
  return true;
}
function manifestOf(job) {
  if (!job.manifest) throw Error("Delivery custody manifest is unavailable");
  const manifest = JSON.parse(job.manifest);
  if (manifest.version !== 1 || manifest.requestId !== job.id || !Array.isArray(manifest.storage) || !manifest.storage.length || manifest.storage.length > 54 || new Set(manifest.storage.map((s) => s.slot)).size !== manifest.storage.length || manifest.storage.some((s) => !Number.isSafeInteger(s.slot) || s.slot < 0 || s.slot >= 54 || typeof s.fingerprint !== "string" || !s.fingerprint)) throw Error("Invalid delivery custody manifest");
  return manifest;
}
var NativeRequestCustody = class {
  constructor(services, requests, inventory = playerInventory, storage = (account2) => {
    const registry = services.registry(), unit = services.column(account2).units.find((u) => u.role === "job");
    if (!registry || !unit) throw Error("Your assigned request chest is unavailable");
    return registeredColumnContainer(registry.dimension, unit);
  }) {
    this.services = services;
    this.requests = requests;
    this.inventory = inventory;
    this.storage = storage;
  }
  prepareFulfillment(job, fulfiller) {
    const source = this.inventory(fulfiller), destination = this.storage(job.poster);
    const reserved = /* @__PURE__ */ new Set();
    for (const other of this.requests()) if (other.poster === job.poster && other.id !== job.id && ["DELIVERY_INTENT", "COMPLETE", "COLLECTION_INTENT", "HELD"].includes(other.status)) for (const slot of manifestOf(other).storage) reserved.add(slot.slot);
    let remaining = job.item.count;
    const pieces = [];
    for (let slot = 0; slot < source.size && remaining; slot++) {
      const item2 = source.getItem(slot);
      if (!item2 || !matches(item2, job.item)) continue;
      const count2 = Math.min(remaining, item2.amount);
      pieces.push({ slot, item: item2, count: count2 });
      remaining -= count2;
    }
    if (remaining) throw Error(`Deliver all ${job.item.count} matching items at once; your inventory is short by ${remaining}`);
    const moves = this.allocate(pieces, destination, reserved, false);
    return this.plan(job, "DELIVERY", source, destination, moves);
  }
  prepareCollection(job) {
    const manifest = manifestOf(job), source = this.storage(job.poster), destination = this.inventory(job.poster);
    const pieces = manifest.storage.map((entry) => {
      const item2 = source.getItem(entry.slot);
      if (!item2 || fingerprint(item2) !== entry.fingerprint) throw Error("Stored delivery changed; operator inspection is required");
      return { slot: entry.slot, item: item2, count: item2.amount };
    });
    return this.plan(job, "COLLECTION", source, destination, this.allocate(pieces, destination, /* @__PURE__ */ new Set(), true), manifest.storage);
  }
  allocate(pieces, destination, reserved, mergeExisting) {
    const virtual = /* @__PURE__ */ new Map(), moves = [];
    for (let i = 0; i < destination.size; i++) {
      const item2 = destination.getItem(i);
      if (!reserved.has(i) && (mergeExisting || !item2)) virtual.set(i, item2);
    }
    for (const piece of pieces) {
      let remaining = piece.count;
      for (const [slot, item2] of virtual) {
        if (!remaining) break;
        if (item2 && !item2.isStackableWith(piece.item)) continue;
        const count2 = Math.min(remaining, piece.item.maxAmount - (item2?.amount ?? 0));
        if (count2 <= 0) continue;
        moves.push({ ...piece, to: slot, count: count2 });
        remaining -= count2;
        const after = (item2 ?? piece.item).clone();
        after.amount = (item2?.amount ?? 0) + count2;
        virtual.set(slot, after);
      }
      if (remaining) throw Error(mergeExisting ? "Make room for the entire delivery before collecting. Nothing was moved." : "The poster\u2019s request chest is full. Ask them to collect completed deliveries. Nothing was taken.");
    }
    return moves;
  }
  plan(job, phase, source, destination, pieces, stored) {
    const sources = /* @__PURE__ */ new Map(), targets = /* @__PURE__ */ new Map(), virtualSources = /* @__PURE__ */ new Map(), virtualTargets = /* @__PURE__ */ new Map();
    const prepared = pieces.map((p) => {
      if (!sources.has(p.slot)) {
        const item2 = source.getItem(p.slot);
        if (fingerprint(item2) !== fingerprint(p.item)) throw Error("Source item changed during preparation");
        sources.set(p.slot, fingerprint(item2));
        virtualSources.set(p.slot, item2);
      }
      if (!targets.has(p.to)) targets.set(p.to, fingerprint(destination.getItem(p.to)));
      const before = virtualSources.get(p.slot);
      if (!before || before.amount < p.count) throw Error("Source quantity changed during preparation");
      const existing = virtualTargets.get(p.to) ?? destination.getItem(p.to);
      const delivered = (existing ?? before).clone();
      delivered.amount = (existing?.amount ?? 0) + p.count;
      const remainder = before.amount === p.count ? void 0 : before.clone();
      if (remainder) remainder.amount = before.amount - p.count;
      virtualSources.set(p.slot, remainder);
      virtualTargets.set(p.to, delivered);
      return { ...p, delivered, remainder };
    });
    const manifest = { version: 1, requestId: job.id, phase, storage: stored ?? [...virtualTargets].map(([slot, item2]) => ({ slot, fingerprint: itemFingerprint(item2) })), moves: prepared.map((p) => ({ from: p.slot, to: p.to, count: p.count })) };
    return { manifest: JSON.stringify(manifest), execute: () => {
      for (const [slot, before] of sources) if (fingerprint(source.getItem(slot)) !== before) return "NO_EFFECT";
      for (const [slot, before] of targets) if (fingerprint(destination.getItem(slot)) !== before) return "NO_EFFECT";
      for (const p of prepared) {
        source.setItem(p.slot, p.remainder);
        destination.setItem(p.to, p.delivered);
        if (fingerprint(source.getItem(p.slot)) !== fingerprint(p.remainder) || fingerprint(destination.getItem(p.to)) !== fingerprint(p.delivered)) return "AMBIGUOUS";
      }
      return "COMPLETE";
    } };
  }
};

// source/server-addons/economy/src/runtime/layout.ts
var BANK_LAYOUT = {
  "verified": true,
  "name": "economy:bank_empty",
  "structureHash": "5485c52236f2f4f0a48471539e24ed97a400f2f7652ef1b739bffcab57eb5f84",
  "dimensions": {
    "width": 33,
    "height": 32,
    "length": 37
  },
  "centroidOffset": {
    "x": 16,
    "y": 0,
    "z": 18
  },
  "shulkers": [
    {
      "id": "retail_x3_y1_z15",
      "x": 3,
      "y": 1,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 3,
        "y": 2,
        "z": 15
      }
    },
    {
      "id": "retail_x3_y1_z17",
      "x": 3,
      "y": 1,
      "z": 17,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 3,
        "y": 2,
        "z": 17
      }
    },
    {
      "id": "retail_x3_y1_z18",
      "x": 3,
      "y": 1,
      "z": 18,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 3,
        "y": 2,
        "z": 18
      }
    },
    {
      "id": "retail_x3_y1_z20",
      "x": 3,
      "y": 1,
      "z": 20,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 3,
        "y": 2,
        "z": 20
      }
    },
    {
      "id": "retail_x5_y1_z15",
      "x": 5,
      "y": 1,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 5,
        "y": 2,
        "z": 15
      }
    },
    {
      "id": "retail_x6_y1_z15",
      "x": 6,
      "y": 1,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 6,
        "y": 2,
        "z": 15
      }
    },
    {
      "id": "retail_x8_y1_z15",
      "x": 8,
      "y": 1,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 8,
        "y": 2,
        "z": 15
      }
    },
    {
      "id": "retail_x9_y1_z16",
      "x": 9,
      "y": 1,
      "z": 16,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 9,
        "y": 2,
        "z": 16
      }
    },
    {
      "id": "retail_x13_y1_z16",
      "x": 13,
      "y": 1,
      "z": 16,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 13,
        "y": 2,
        "z": 16
      }
    },
    {
      "id": "retail_x17_y1_z26",
      "x": 17,
      "y": 1,
      "z": 26,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 17,
        "y": 2,
        "z": 26
      }
    },
    {
      "id": "retail_x21_y1_z16",
      "x": 21,
      "y": 1,
      "z": 16,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 21,
        "y": 2,
        "z": 16
      }
    },
    {
      "id": "retail_x29_y1_z16",
      "x": 29,
      "y": 1,
      "z": 16,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 29,
        "y": 2,
        "z": 16
      }
    },
    {
      "id": "retail_x31_y1_z16",
      "x": 31,
      "y": 1,
      "z": 16,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 31,
        "y": 2,
        "z": 16
      }
    },
    {
      "id": "retail_x31_y1_z17",
      "x": 31,
      "y": 1,
      "z": 17,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 31,
        "y": 2,
        "z": 17
      }
    },
    {
      "id": "retail_x31_y1_z18",
      "x": 31,
      "y": 1,
      "z": 18,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 31,
        "y": 2,
        "z": 18
      }
    },
    {
      "id": "retail_x31_y1_z20",
      "x": 31,
      "y": 1,
      "z": 20,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 31,
        "y": 2,
        "z": 20
      }
    },
    {
      "id": "retail_x22_y2_z15",
      "x": 22,
      "y": 2,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 22,
        "y": 3,
        "z": 15
      }
    },
    {
      "id": "retail_x24_y2_z15",
      "x": 24,
      "y": 2,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 24,
        "y": 3,
        "z": 15
      }
    },
    {
      "id": "retail_x3_y1_z21",
      "x": 3,
      "y": 1,
      "z": 21,
      "blockType": "economy:market_stall"
    },
    {
      "id": "retail_x3_y1_z24",
      "x": 3,
      "y": 1,
      "z": 24,
      "blockType": "economy:market_stall"
    }
  ],
  "tellers": [
    {
      "typeId": "economy:teller",
      "x": 11.5,
      "y": 1,
      "z": 12.5
    },
    {
      "typeId": "economy:teller",
      "x": 15.5,
      "y": 1,
      "z": 12.5
    },
    {
      "typeId": "economy:teller",
      "x": 19.5,
      "y": 1,
      "z": 12.5
    },
    {
      "typeId": "economy:teller",
      "x": 23.5,
      "y": 1,
      "z": 12.5
    },
    {
      "typeId": "economy:teller",
      "x": 27.5,
      "y": 1,
      "z": 12.5
    }
  ],
  "displays": [],
  "terminals": [
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 16
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 17
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 18
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 19
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 20
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 21
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 22
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 23
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 24
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 3,
      "z": 25
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 16
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 17
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 18
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 19
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 20
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 21
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 22
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 23
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 24
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 4,
      "z": 25
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 16
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 17
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 18
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 19
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 20
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 21
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 22
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 23
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 24
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 5,
      "z": 25
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 16
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 17
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 18
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 19
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 20
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 21
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 22
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 23
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 24
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 6,
      "z": 25
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 16
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 17
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 18
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 19
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 20
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 21
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 22
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 23
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 24
    },
    {
      "typeId": "economy:market_board",
      "x": 3,
      "y": 7,
      "z": 25
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 16
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 17
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 18
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 19
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 20
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 21
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 22
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 23
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 24
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 3,
      "z": 25
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 16
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 17
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 18
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 19
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 20
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 21
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 22
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 23
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 24
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 4,
      "z": 25
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 16
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 17
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 18
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 19
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 20
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 21
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 22
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 23
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 24
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 5,
      "z": 25
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 16
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 17
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 18
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 19
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 20
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 21
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 22
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 23
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 24
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 6,
      "z": 25
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 16
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 17
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 18
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 19
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 20
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 21
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 22
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 23
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 24
    },
    {
      "typeId": "economy:wealth_board",
      "x": 31,
      "y": 7,
      "z": 25
    },
    {
      "typeId": "economy:job_board",
      "x": 3,
      "y": 3,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 4,
      "y": 3,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 5,
      "y": 3,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 6,
      "y": 3,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 7,
      "y": 3,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 8,
      "y": 3,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 3,
      "y": 4,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 4,
      "y": 4,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 5,
      "y": 4,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 6,
      "y": 4,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 7,
      "y": 4,
      "z": 15
    },
    {
      "typeId": "economy:job_board",
      "x": 8,
      "y": 4,
      "z": 15
    }
  ],
  "overlay": [
    {
      "x": 3,
      "y": 1,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 3,
      "y": 2,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 3,
      "y": 1,
      "z": 17,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 3,
      "y": 2,
      "z": 17,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 5
      }
    },
    {
      "x": 3,
      "y": 1,
      "z": 18,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 3,
      "y": 2,
      "z": 18,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 5
      }
    },
    {
      "x": 3,
      "y": 1,
      "z": 20,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 3,
      "y": 2,
      "z": 20,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 5
      }
    },
    {
      "x": 5,
      "y": 1,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 5,
      "y": 2,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 6,
      "y": 1,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 6,
      "y": 2,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 8,
      "y": 1,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 8,
      "y": 2,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 9,
      "y": 1,
      "z": 16,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 9,
      "y": 2,
      "z": 16,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 13,
      "y": 1,
      "z": 16,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 13,
      "y": 2,
      "z": 16,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 17,
      "y": 1,
      "z": 26,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 17,
      "y": 2,
      "z": 26,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 2
      }
    },
    {
      "x": 21,
      "y": 1,
      "z": 16,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 21,
      "y": 2,
      "z": 16,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 29,
      "y": 1,
      "z": 16,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 29,
      "y": 2,
      "z": 16,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 31,
      "y": 1,
      "z": 16,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 31,
      "y": 2,
      "z": 16,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 4
      }
    },
    {
      "x": 31,
      "y": 1,
      "z": 17,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 31,
      "y": 2,
      "z": 17,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 4
      }
    },
    {
      "x": 31,
      "y": 1,
      "z": 18,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 31,
      "y": 2,
      "z": 18,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 4
      }
    },
    {
      "x": 31,
      "y": 1,
      "z": 20,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 31,
      "y": 2,
      "z": 20,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 4
      }
    },
    {
      "x": 22,
      "y": 2,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 22,
      "y": 3,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 5
      }
    },
    {
      "x": 24,
      "y": 2,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 24,
      "y": 3,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 4
      }
    },
    {
      "x": 3,
      "y": 1,
      "z": 21,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 3,
      "y": 1,
      "z": 24,
      "typeId": "economy:market_stall",
      "states": {}
    }
  ],
  "layoutVersion": 2,
  "storagePairs": [
    {
      "a": {
        "x": 22,
        "y": 13,
        "z": 9
      },
      "b": {
        "x": 22,
        "y": 13,
        "z": 10
      },
      "facing": 5,
      "approach": {
        "x": 23,
        "y": 13,
        "z": 9
      },
      "stallId": "retail_x3_y1_z15",
      "unitId": "s01A"
    },
    {
      "a": {
        "x": 22,
        "y": 13,
        "z": 18
      },
      "b": {
        "x": 22,
        "y": 13,
        "z": 19
      },
      "facing": 5,
      "approach": {
        "x": 23,
        "y": 13,
        "z": 18
      },
      "stallId": "retail_x3_y1_z15",
      "unitId": "s01B"
    },
    {
      "a": {
        "x": 23,
        "y": 13,
        "z": 25
      },
      "b": {
        "x": 23,
        "y": 13,
        "z": 26
      },
      "facing": 5,
      "approach": {
        "x": 24,
        "y": 13,
        "z": 25
      },
      "stallId": "retail_x3_y1_z15",
      "unitId": "s01C"
    },
    {
      "a": {
        "x": 19,
        "y": 13,
        "z": 14
      },
      "b": {
        "x": 20,
        "y": 13,
        "z": 14
      },
      "facing": 2,
      "approach": {
        "x": 19,
        "y": 13,
        "z": 13
      },
      "stallId": "retail_x3_y1_z17",
      "unitId": "s02A"
    },
    {
      "a": {
        "x": 4,
        "y": 13,
        "z": 19
      },
      "b": {
        "x": 4,
        "y": 13,
        "z": 20
      },
      "facing": 5,
      "approach": {
        "x": 5,
        "y": 13,
        "z": 19
      },
      "stallId": "retail_x3_y1_z17",
      "unitId": "s02B"
    },
    {
      "a": {
        "x": 17,
        "y": 13,
        "z": 15
      },
      "b": {
        "x": 18,
        "y": 13,
        "z": 15
      },
      "facing": 2,
      "approach": {
        "x": 17,
        "y": 13,
        "z": 14
      },
      "stallId": "retail_x3_y1_z17",
      "unitId": "s02C"
    },
    {
      "a": {
        "x": 18,
        "y": 13,
        "z": 7
      },
      "b": {
        "x": 19,
        "y": 13,
        "z": 7
      },
      "facing": 2,
      "approach": {
        "x": 18,
        "y": 13,
        "z": 6
      },
      "stallId": "retail_x3_y1_z18",
      "unitId": "s03A"
    },
    {
      "a": {
        "x": 15,
        "y": 13,
        "z": 14
      },
      "b": {
        "x": 15,
        "y": 13,
        "z": 15
      },
      "facing": 5,
      "approach": {
        "x": 16,
        "y": 13,
        "z": 14
      },
      "stallId": "retail_x3_y1_z18",
      "unitId": "s03B"
    },
    {
      "a": {
        "x": 14,
        "y": 13,
        "z": 7
      },
      "b": {
        "x": 15,
        "y": 13,
        "z": 7
      },
      "facing": 2,
      "approach": {
        "x": 14,
        "y": 13,
        "z": 6
      },
      "stallId": "retail_x3_y1_z18",
      "unitId": "s03C"
    },
    {
      "a": {
        "x": 9,
        "y": 13,
        "z": 11
      },
      "b": {
        "x": 10,
        "y": 13,
        "z": 11
      },
      "facing": 2,
      "approach": {
        "x": 9,
        "y": 13,
        "z": 10
      },
      "stallId": "retail_x3_y1_z20",
      "unitId": "s04A"
    },
    {
      "a": {
        "x": 6,
        "y": 13,
        "z": 11
      },
      "b": {
        "x": 7,
        "y": 13,
        "z": 11
      },
      "facing": 2,
      "approach": {
        "x": 6,
        "y": 13,
        "z": 10
      },
      "stallId": "retail_x3_y1_z20",
      "unitId": "s04B"
    },
    {
      "a": {
        "x": 10,
        "y": 13,
        "z": 3
      },
      "b": {
        "x": 10,
        "y": 13,
        "z": 4
      },
      "facing": 5,
      "approach": {
        "x": 11,
        "y": 13,
        "z": 3
      },
      "stallId": "retail_x3_y1_z20",
      "unitId": "s04C"
    },
    {
      "a": {
        "x": 4,
        "y": 13,
        "z": 10
      },
      "b": {
        "x": 4,
        "y": 13,
        "z": 11
      },
      "facing": 5,
      "approach": {
        "x": 5,
        "y": 13,
        "z": 10
      },
      "stallId": "retail_x5_y1_z15",
      "unitId": "s05A"
    },
    {
      "a": {
        "x": 4,
        "y": 13,
        "z": 7
      },
      "b": {
        "x": 5,
        "y": 13,
        "z": 7
      },
      "facing": 2,
      "approach": {
        "x": 4,
        "y": 13,
        "z": 6
      },
      "stallId": "retail_x5_y1_z15",
      "unitId": "s05B"
    },
    {
      "a": {
        "x": 11,
        "y": 13,
        "z": 20
      },
      "b": {
        "x": 12,
        "y": 13,
        "z": 20
      },
      "facing": 2,
      "approach": {
        "x": 11,
        "y": 13,
        "z": 19
      },
      "stallId": "retail_x5_y1_z15",
      "unitId": "s05C"
    },
    {
      "a": {
        "x": 15,
        "y": 13,
        "z": 9
      },
      "b": {
        "x": 15,
        "y": 13,
        "z": 10
      },
      "facing": 5,
      "approach": {
        "x": 16,
        "y": 13,
        "z": 9
      },
      "stallId": "retail_x6_y1_z15",
      "unitId": "s06A"
    },
    {
      "a": {
        "x": 11,
        "y": 13,
        "z": 12
      },
      "b": {
        "x": 12,
        "y": 13,
        "z": 12
      },
      "facing": 2,
      "approach": {
        "x": 11,
        "y": 13,
        "z": 11
      },
      "stallId": "retail_x6_y1_z15",
      "unitId": "s06B"
    },
    {
      "a": {
        "x": 4,
        "y": 13,
        "z": 13
      },
      "b": {
        "x": 4,
        "y": 13,
        "z": 14
      },
      "facing": 5,
      "approach": {
        "x": 5,
        "y": 13,
        "z": 13
      },
      "stallId": "retail_x6_y1_z15",
      "unitId": "s06C"
    },
    {
      "a": {
        "x": 9,
        "y": 13,
        "z": 7
      },
      "b": {
        "x": 10,
        "y": 13,
        "z": 7
      },
      "facing": 2,
      "approach": {
        "x": 9,
        "y": 13,
        "z": 6
      },
      "stallId": "retail_x8_y1_z15",
      "unitId": "s07A"
    },
    {
      "a": {
        "x": 25,
        "y": 13,
        "z": 26
      },
      "b": {
        "x": 26,
        "y": 13,
        "z": 26
      },
      "facing": 2,
      "approach": {
        "x": 25,
        "y": 13,
        "z": 25
      },
      "stallId": "retail_x8_y1_z15",
      "unitId": "s07B"
    },
    {
      "a": {
        "x": 26,
        "y": 13,
        "z": 17
      },
      "b": {
        "x": 26,
        "y": 13,
        "z": 18
      },
      "facing": 5,
      "approach": {
        "x": 27,
        "y": 13,
        "z": 17
      },
      "stallId": "retail_x8_y1_z15",
      "unitId": "s07C"
    },
    {
      "a": {
        "x": 23,
        "y": 13,
        "z": 3
      },
      "b": {
        "x": 23,
        "y": 13,
        "z": 4
      },
      "facing": 5,
      "approach": {
        "x": 24,
        "y": 13,
        "z": 3
      },
      "stallId": "retail_x9_y1_z16",
      "unitId": "s08A"
    },
    {
      "a": {
        "x": 23,
        "y": 13,
        "z": 20
      },
      "b": {
        "x": 23,
        "y": 13,
        "z": 21
      },
      "facing": 5,
      "approach": {
        "x": 24,
        "y": 13,
        "z": 20
      },
      "stallId": "retail_x9_y1_z16",
      "unitId": "s08B"
    },
    {
      "a": {
        "x": 28,
        "y": 13,
        "z": 20
      },
      "b": {
        "x": 29,
        "y": 13,
        "z": 20
      },
      "facing": 2,
      "approach": {
        "x": 28,
        "y": 13,
        "z": 19
      },
      "stallId": "retail_x9_y1_z16",
      "unitId": "s08C"
    },
    {
      "a": {
        "x": 26,
        "y": 13,
        "z": 14
      },
      "b": {
        "x": 26,
        "y": 13,
        "z": 15
      },
      "facing": 5,
      "approach": {
        "x": 27,
        "y": 13,
        "z": 14
      },
      "stallId": "retail_x13_y1_z16",
      "unitId": "s09A"
    },
    {
      "a": {
        "x": 26,
        "y": 13,
        "z": 10
      },
      "b": {
        "x": 26,
        "y": 13,
        "z": 11
      },
      "facing": 5,
      "approach": {
        "x": 27,
        "y": 13,
        "z": 10
      },
      "stallId": "retail_x13_y1_z16",
      "unitId": "s09B"
    },
    {
      "a": {
        "x": 7,
        "y": 13,
        "z": 20
      },
      "b": {
        "x": 8,
        "y": 13,
        "z": 20
      },
      "facing": 2,
      "approach": {
        "x": 7,
        "y": 13,
        "z": 19
      },
      "stallId": "retail_x13_y1_z16",
      "unitId": "s09C"
    },
    {
      "a": {
        "x": 24,
        "y": 13,
        "z": 9
      },
      "b": {
        "x": 25,
        "y": 13,
        "z": 9
      },
      "facing": 2,
      "approach": {
        "x": 24,
        "y": 13,
        "z": 8
      },
      "stallId": "retail_x17_y1_z26",
      "unitId": "s10A"
    },
    {
      "a": {
        "x": 4,
        "y": 13,
        "z": 16
      },
      "b": {
        "x": 4,
        "y": 13,
        "z": 17
      },
      "facing": 5,
      "approach": {
        "x": 5,
        "y": 13,
        "z": 16
      },
      "stallId": "retail_x17_y1_z26",
      "unitId": "s10B"
    },
    {
      "a": {
        "x": 23,
        "y": 13,
        "z": 6
      },
      "b": {
        "x": 23,
        "y": 13,
        "z": 7
      },
      "facing": 5,
      "approach": {
        "x": 24,
        "y": 13,
        "z": 6
      },
      "stallId": "retail_x17_y1_z26",
      "unitId": "s10C"
    },
    {
      "a": {
        "x": 28,
        "y": 13,
        "z": 9
      },
      "b": {
        "x": 29,
        "y": 13,
        "z": 9
      },
      "facing": 2,
      "approach": {
        "x": 28,
        "y": 13,
        "z": 8
      },
      "stallId": "retail_x21_y1_z16",
      "unitId": "s11A"
    },
    {
      "a": {
        "x": 15,
        "y": 13,
        "z": 4
      },
      "b": {
        "x": 15,
        "y": 13,
        "z": 5
      },
      "facing": 5,
      "approach": {
        "x": 16,
        "y": 13,
        "z": 4
      },
      "stallId": "retail_x21_y1_z16",
      "unitId": "s11B"
    },
    {
      "a": {
        "x": 13,
        "y": 13,
        "z": 4
      },
      "b": {
        "x": 13,
        "y": 13,
        "z": 5
      },
      "facing": 5,
      "approach": {
        "x": 14,
        "y": 13,
        "z": 4
      },
      "stallId": "retail_x21_y1_z16",
      "unitId": "s11C"
    },
    {
      "a": {
        "x": 26,
        "y": 13,
        "z": 24
      },
      "b": {
        "x": 27,
        "y": 13,
        "z": 24
      },
      "facing": 2,
      "approach": {
        "x": 26,
        "y": 13,
        "z": 23
      },
      "stallId": "retail_x29_y1_z16",
      "unitId": "s12A"
    },
    {
      "a": {
        "x": 26,
        "y": 13,
        "z": 3
      },
      "b": {
        "x": 26,
        "y": 13,
        "z": 4
      },
      "facing": 5,
      "approach": {
        "x": 27,
        "y": 13,
        "z": 3
      },
      "stallId": "retail_x29_y1_z16",
      "unitId": "s12B"
    },
    {
      "a": {
        "x": 17,
        "y": 13,
        "z": 4
      },
      "b": {
        "x": 17,
        "y": 13,
        "z": 5
      },
      "facing": 5,
      "approach": {
        "x": 18,
        "y": 13,
        "z": 4
      },
      "stallId": "retail_x29_y1_z16",
      "unitId": "s12C"
    },
    {
      "a": {
        "x": 26,
        "y": 13,
        "z": 7
      },
      "b": {
        "x": 27,
        "y": 13,
        "z": 7
      },
      "facing": 2,
      "approach": {
        "x": 26,
        "y": 13,
        "z": 6
      },
      "stallId": "retail_x31_y1_z16",
      "unitId": "s13A"
    },
    {
      "a": {
        "x": 23,
        "y": 13,
        "z": 23
      },
      "b": {
        "x": 24,
        "y": 13,
        "z": 23
      },
      "facing": 2,
      "approach": {
        "x": 23,
        "y": 13,
        "z": 22
      },
      "stallId": "retail_x31_y1_z16",
      "unitId": "s13B"
    },
    {
      "a": {
        "x": 15,
        "y": 13,
        "z": 12
      },
      "b": {
        "x": 16,
        "y": 13,
        "z": 12
      },
      "facing": 2,
      "approach": {
        "x": 15,
        "y": 13,
        "z": 11
      },
      "stallId": "retail_x31_y1_z16",
      "unitId": "s13C"
    },
    {
      "a": {
        "x": 20,
        "y": 13,
        "z": 5
      },
      "b": {
        "x": 21,
        "y": 13,
        "z": 5
      },
      "facing": 2,
      "approach": {
        "x": 20,
        "y": 13,
        "z": 4
      },
      "stallId": "retail_x31_y1_z17",
      "unitId": "s14A"
    },
    {
      "a": {
        "x": 25,
        "y": 13,
        "z": 19
      },
      "b": {
        "x": 25,
        "y": 13,
        "z": 20
      },
      "facing": 5,
      "approach": {
        "x": 26,
        "y": 13,
        "z": 19
      },
      "stallId": "retail_x31_y1_z17",
      "unitId": "s14B"
    },
    {
      "a": {
        "x": 26,
        "y": 13,
        "z": 22
      },
      "b": {
        "x": 27,
        "y": 13,
        "z": 22
      },
      "facing": 2,
      "approach": {
        "x": 26,
        "y": 13,
        "z": 21
      },
      "stallId": "retail_x31_y1_z17",
      "unitId": "s14C"
    },
    {
      "a": {
        "x": 15,
        "y": 13,
        "z": 18
      },
      "b": {
        "x": 15,
        "y": 13,
        "z": 19
      },
      "facing": 5,
      "approach": {
        "x": 16,
        "y": 13,
        "z": 18
      },
      "stallId": "retail_x31_y1_z18",
      "unitId": "s15A"
    },
    {
      "a": {
        "x": 4,
        "y": 13,
        "z": 26
      },
      "b": {
        "x": 5,
        "y": 13,
        "z": 26
      },
      "facing": 2,
      "approach": {
        "x": 4,
        "y": 13,
        "z": 25
      },
      "stallId": "retail_x31_y1_z18",
      "unitId": "s15B"
    },
    {
      "a": {
        "x": 4,
        "y": 13,
        "z": 23
      },
      "b": {
        "x": 4,
        "y": 13,
        "z": 24
      },
      "facing": 5,
      "approach": {
        "x": 5,
        "y": 13,
        "z": 23
      },
      "stallId": "retail_x31_y1_z18",
      "unitId": "s15C"
    },
    {
      "a": {
        "x": 9,
        "y": 13,
        "z": 26
      },
      "b": {
        "x": 10,
        "y": 13,
        "z": 26
      },
      "facing": 2,
      "approach": {
        "x": 9,
        "y": 13,
        "z": 25
      },
      "stallId": "retail_x31_y1_z20",
      "unitId": "s16A"
    },
    {
      "a": {
        "x": 7,
        "y": 13,
        "z": 23
      },
      "b": {
        "x": 7,
        "y": 13,
        "z": 24
      },
      "facing": 5,
      "approach": {
        "x": 8,
        "y": 13,
        "z": 23
      },
      "stallId": "retail_x31_y1_z20",
      "unitId": "s16B"
    },
    {
      "a": {
        "x": 9,
        "y": 13,
        "z": 23
      },
      "b": {
        "x": 9,
        "y": 13,
        "z": 24
      },
      "facing": 5,
      "approach": {
        "x": 10,
        "y": 13,
        "z": 23
      },
      "stallId": "retail_x31_y1_z20",
      "unitId": "s16C"
    },
    {
      "a": {
        "x": 18,
        "y": 20,
        "z": 17
      },
      "b": {
        "x": 19,
        "y": 20,
        "z": 17
      },
      "facing": 2,
      "approach": {
        "x": 18,
        "y": 20,
        "z": 16
      },
      "stallId": "retail_x22_y2_z15",
      "unitId": "s17A"
    },
    {
      "a": {
        "x": 17,
        "y": 20,
        "z": 8
      },
      "b": {
        "x": 17,
        "y": 20,
        "z": 9
      },
      "facing": 5,
      "approach": {
        "x": 18,
        "y": 20,
        "z": 8
      },
      "stallId": "retail_x22_y2_z15",
      "unitId": "s17B"
    },
    {
      "a": {
        "x": 24,
        "y": 20,
        "z": 7
      },
      "b": {
        "x": 25,
        "y": 20,
        "z": 7
      },
      "facing": 2,
      "approach": {
        "x": 24,
        "y": 20,
        "z": 6
      },
      "stallId": "retail_x22_y2_z15",
      "unitId": "s17C"
    },
    {
      "a": {
        "x": 18,
        "y": 20,
        "z": 4
      },
      "b": {
        "x": 18,
        "y": 20,
        "z": 5
      },
      "facing": 5,
      "approach": {
        "x": 19,
        "y": 20,
        "z": 4
      },
      "stallId": "retail_x24_y2_z15",
      "unitId": "s18A"
    },
    {
      "a": {
        "x": 20,
        "y": 20,
        "z": 18
      },
      "b": {
        "x": 20,
        "y": 20,
        "z": 19
      },
      "facing": 5,
      "approach": {
        "x": 21,
        "y": 20,
        "z": 18
      },
      "stallId": "retail_x24_y2_z15",
      "unitId": "s18B"
    },
    {
      "a": {
        "x": 21,
        "y": 20,
        "z": 26
      },
      "b": {
        "x": 22,
        "y": 20,
        "z": 26
      },
      "facing": 2,
      "approach": {
        "x": 21,
        "y": 20,
        "z": 25
      },
      "stallId": "retail_x24_y2_z15",
      "unitId": "s18C"
    },
    {
      "a": {
        "x": 20,
        "y": 20,
        "z": 10
      },
      "b": {
        "x": 20,
        "y": 20,
        "z": 11
      },
      "facing": 5,
      "approach": {
        "x": 21,
        "y": 20,
        "z": 10
      },
      "stallId": "retail_x3_y1_z21",
      "unitId": "s19A"
    },
    {
      "a": {
        "x": 20,
        "y": 20,
        "z": 3
      },
      "b": {
        "x": 20,
        "y": 20,
        "z": 4
      },
      "facing": 5,
      "approach": {
        "x": 21,
        "y": 20,
        "z": 3
      },
      "stallId": "retail_x3_y1_z21",
      "unitId": "s19B"
    },
    {
      "a": {
        "x": 20,
        "y": 20,
        "z": 21
      },
      "b": {
        "x": 20,
        "y": 20,
        "z": 22
      },
      "facing": 5,
      "approach": {
        "x": 21,
        "y": 20,
        "z": 21
      },
      "stallId": "retail_x3_y1_z21",
      "unitId": "s19C"
    },
    {
      "a": {
        "x": 20,
        "y": 20,
        "z": 13
      },
      "b": {
        "x": 20,
        "y": 20,
        "z": 14
      },
      "facing": 5,
      "approach": {
        "x": 21,
        "y": 20,
        "z": 13
      },
      "stallId": "retail_x3_y1_z24",
      "unitId": "s20A"
    },
    {
      "a": {
        "x": 20,
        "y": 20,
        "z": 6
      },
      "b": {
        "x": 20,
        "y": 20,
        "z": 7
      },
      "facing": 5,
      "approach": {
        "x": 21,
        "y": 20,
        "z": 6
      },
      "stallId": "retail_x3_y1_z24",
      "unitId": "s20B"
    },
    {
      "a": {
        "x": 21,
        "y": 20,
        "z": 16
      },
      "b": {
        "x": 22,
        "y": 20,
        "z": 16
      },
      "facing": 2,
      "approach": {
        "x": 21,
        "y": 20,
        "z": 15
      },
      "stallId": "retail_x3_y1_z24",
      "unitId": "s20C"
    }
  ],
  "staffMinY": 6,
  "enforceStateBinding": true,
  "sourceStructureHash": "e572d384b4d7a72a5527d0adaa2b883e446587729bdf7c2912fbfebbd0f3cfbe",
  "registrationAnchors": [
    {
      "x": 2,
      "y": 0,
      "z": 2,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 30,
      "y": 0,
      "z": 2,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 2,
      "y": 0,
      "z": 34,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 30,
      "y": 0,
      "z": 34,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 2,
      "y": 12,
      "z": 2,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 30,
      "y": 12,
      "z": 26,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 2,
      "y": 19,
      "z": 2,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 30,
      "y": 19,
      "z": 26,
      "typeId": "minecraft:quartz_block"
    }
  ]
};

// source/server-addons/economy/src/runtime/storage.ts
import { world as world8 } from "@minecraft/server";
var WorldStoragePort = class _WorldStoragePort {
  static PREFIX = "bedrock_econ:shard:";
  static INDEX_KEY = "bedrock_econ:shard_index";
  static INDEX_MODE_KEY = "bedrock_econ:storage_index_mode";
  static MAX_SHARD_BYTES = 3e4;
  static getUtf8Bytes(str) {
    let bytes = 0;
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code <= 127) {
        bytes += 1;
      } else if (code <= 2047) {
        bytes += 2;
      } else if (code >= 55296 && code <= 56319) {
        const next = str.charCodeAt(i + 1);
        if (next >= 56320 && next <= 57343) {
          bytes += 4;
          i++;
        } else bytes += 3;
      } else {
        bytes += 3;
      }
    }
    return bytes;
  }
  validateKey(key2) {
    if (typeof key2 !== "string" || key2.length === 0) {
      throw new Error("Storage key must be a non-empty string");
    }
    if (key2.includes("\0")) {
      throw new Error(`Storage key '${key2}' contains invalid characters`);
    }
  }
  getIndex() {
    const raw = world8.getDynamicProperty(_WorldStoragePort.INDEX_KEY);
    if (raw === void 0 || raw === null) return [];
    if (typeof raw !== "string") {
      throw new Error(`Corrupted index property for ${_WorldStoragePort.INDEX_KEY}`);
    }
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        throw new Error("Index JSON root is not an array");
      }
      if (parsed.some((k) => typeof k !== "string" || !k || k.includes("\0")) || new Set(parsed).size !== parsed.length) {
        throw new Error("Invalid or duplicate shard index keys");
      }
      return parsed;
    } catch (err) {
      throw new Error(`Corrupted shard index in world storage, failing closed: ${err}`);
    }
  }
  saveIndex(keys) {
    const serialized = JSON.stringify(keys);
    const bytes = _WorldStoragePort.getUtf8Bytes(serialized);
    if (bytes > _WorldStoragePort.MAX_SHARD_BYTES) {
      throw new Error(`Shard index exceeds ${_WorldStoragePort.MAX_SHARD_BYTES} byte limit (${bytes} bytes)`);
    }
    world8.setDynamicProperty(_WorldStoragePort.INDEX_KEY, serialized);
  }
  /** Bedrock already persists and enumerates property names. A single JSON
   * duplicate of all COW keys hits30KB long before the ledger itself is full.
   * Legacy indexes are validated before adopting native enumeration, not erased. */
  nativeIndexAvailable() {
    const mode = world8.getDynamicProperty(_WorldStoragePort.INDEX_MODE_KEY);
    if (mode !== void 0 && mode !== "native-v1") throw new Error("Unsupported storage index mode");
    const available = typeof world8.getDynamicPropertyIds === "function";
    if (mode === "native-v1") {
      if (!available) throw new Error("Native storage enumeration is required for this world");
      return true;
    }
    this.getIndex();
    return available;
  }
  publishNativeIndexMode() {
    if (world8.getDynamicProperty(_WorldStoragePort.INDEX_MODE_KEY) === "native-v1") return;
    world8.setDynamicProperty(_WorldStoragePort.INDEX_MODE_KEY, "native-v1");
    if (world8.getDynamicProperty(_WorldStoragePort.INDEX_MODE_KEY) !== "native-v1") throw new Error("Storage index mode publication unverified");
  }
  nativeKeys() {
    const ids = world8.getDynamicPropertyIds();
    if (!Array.isArray(ids) || ids.some((id2) => typeof id2 !== "string" || !id2 || id2.includes("\0")) || new Set(ids).size !== ids.length) throw new Error("Invalid native storage property enumeration");
    return ids.filter((id2) => id2.startsWith(_WorldStoragePort.PREFIX)).map((id2) => {
      const key2 = id2.slice(_WorldStoragePort.PREFIX.length);
      this.validateKey(key2);
      return key2;
    });
  }
  loadShard(key2) {
    this.validateKey(key2);
    this.nativeIndexAvailable();
    const val = world8.getDynamicProperty(_WorldStoragePort.PREFIX + key2);
    if (val === void 0) return null;
    if (typeof val !== "string") throw new Error(`Corrupted non-string shard '${key2}'`);
    return val;
  }
  saveShard(key2, data) {
    this.validateKey(key2);
    if (typeof data !== "string") {
      throw new Error(`Data for shard '${key2}' must be a string`);
    }
    const bytes = _WorldStoragePort.getUtf8Bytes(data);
    if (bytes > _WorldStoragePort.MAX_SHARD_BYTES) {
      throw new Error(`Shard '${key2}' exceeds ${_WorldStoragePort.MAX_SHARD_BYTES} UTF-8 byte limit (${bytes} bytes)`);
    }
    if (this.nativeIndexAvailable()) {
      this.publishNativeIndexMode();
      world8.setDynamicProperty(_WorldStoragePort.PREFIX + key2, data);
      return;
    }
    const index3 = this.getIndex();
    if (!index3.includes(key2)) {
      index3.push(key2);
      if (_WorldStoragePort.getUtf8Bytes(JSON.stringify(index3)) > _WorldStoragePort.MAX_SHARD_BYTES) {
        throw new Error("Shard index capacity exhausted before write");
      }
    }
    world8.setDynamicProperty(_WorldStoragePort.PREFIX + key2, data);
    if (!this.getIndex().includes(key2)) {
      this.saveIndex(index3);
    }
  }
  deleteShard(key2) {
    this.validateKey(key2);
    if (this.nativeIndexAvailable()) {
      this.publishNativeIndexMode();
      world8.setDynamicProperty(_WorldStoragePort.PREFIX + key2, void 0);
      return;
    }
    const index3 = this.getIndex();
    world8.setDynamicProperty(_WorldStoragePort.PREFIX + key2, void 0);
    if (index3.includes(key2)) {
      const updated = index3.filter((k) => k !== key2);
      this.saveIndex(updated);
    }
  }
  listShardKeys(prefix) {
    const index3 = this.nativeIndexAvailable() ? this.nativeKeys() : this.getIndex();
    if (prefix === void 0 || prefix === null || prefix === "") {
      return [...index3];
    }
    if (typeof prefix !== "string") {
      throw new Error("Storage key prefix must be a string");
    }
    return index3.filter((k) => k.startsWith(prefix));
  }
};

// source/server-addons/economy/src/runtime/civic_zones.ts
import { world as world9, system as system3, ScriptEventSource } from "@minecraft/server";
var CIVIC_KEY = "bedrock_econ:civic_zones_v1";
function contains(zone, dimension, p) {
  return zone.dimension === dimension && p.x >= zone.min.x && p.x <= zone.max.x && p.y >= zone.min.y && p.y <= zone.max.y && p.z >= zone.min.z && p.z <= zone.max.z;
}
function validateCivicZones(value) {
  if (!Array.isArray(value) || value.length > 24) throw Error("Civic registry must contain at most 24 zones");
  const ids = /* @__PURE__ */ new Set();
  let towns = 0;
  for (const z of value) {
    if (!z || typeof z.id !== "string" || !/^civic:[a-z0-9_]+$/.test(z.id) || ids.has(z.id) || !["town", "arena", "gazebo", "nether_hub", "bounty", "map"].includes(z.kind) || typeof z.name !== "string" || z.name.length > 48 || !["minecraft:overworld", "minecraft:nether", "minecraft:the_end"].includes(z.dimension) || ![z.min, z.max].every((p) => p && [p.x, p.y, p.z].every(Number.isSafeInteger)) || ["x", "y", "z"].some((k) => z.min[k] > z.max[k]) || z.max.x - z.min.x > 4095 || z.max.z - z.min.z > 4095 || z.min.y < -64 || z.max.y > 319 || Math.max(Math.abs(z.min.x), Math.abs(z.max.x), Math.abs(z.min.z), Math.abs(z.max.z)) > 29999e3 || !Array.isArray(z.fixtures) || z.fixtures.length > 16) throw Error("Invalid civic zone");
    ids.add(z.id);
    if (z.kind === "town" && ++towns > 1) throw Error("Only one manually bounded central town is supported");
    for (const f of z.fixtures) if (![f.x, f.y, f.z].every(Number.isSafeInteger) || !contains(z, z.dimension, f) || !["lottery", "bounty", "map"].includes(f.service) || !/^minecraft:[a-z_]+$/.test(f.typeId)) throw Error("Invalid exact civic fixture");
  }
  return value;
}
function civicZones() {
  const raw = world9.getDynamicProperty(CIVIC_KEY);
  return raw === void 0 ? [] : validateCivicZones(JSON.parse(String(raw)));
}
var PENDING_KEY = CIVIC_KEY + "_pending";
function civicFixture(block) {
  for (const zone of civicZones()) if (contains(zone, block.dimension.id, block.location)) {
    const f = zone.fixtures.find((f2) => f2.x === block.location.x && f2.y === block.location.y && f2.z === block.location.z && f2.typeId === block.typeId);
    if (f) return f.service;
  }
  return void 0;
}

// source/server-addons/economy/src/runtime/hud_notice.ts
import { system as system4 } from "@minecraft/server";
var HUD_PRIORITY_RANK = { direction: 1, event: 2, critical: 3 };
var ECONOMY_HUD_SOURCE = "economy";
var MAX_NOTICE_TICKS = 100;
var leases = /* @__PURE__ */ new Map();
function current(id2) {
  const lease = leases.get(id2);
  if (!lease) return void 0;
  if (lease.until <= system4.currentTick) {
    leases.delete(id2);
    return void 0;
  }
  return lease;
}
function canTakeHud(id2, priority) {
  const lease = current(id2);
  return !lease || HUD_PRIORITY_RANK[priority] >= HUD_PRIORITY_RANK[lease.priority];
}
function announce(message) {
  try {
    if (typeof system4.sendScriptEvent === "function") system4.sendScriptEvent("economy:hud_notice", JSON.stringify(message));
  } catch {
  }
}
function showScreenNotice(player, text, ticks = 80, opts = {}) {
  if (!player.isValid) return false;
  const priority = opts.priority ?? "event";
  if (!canTakeHud(player.id, priority)) return false;
  const token = {}, until = system4.currentTick + ticks;
  leases.set(player.id, { until, priority, source: ECONOMY_HUD_SOURCE, token });
  announce({ player: player.id, ticks: Math.min(ticks, MAX_NOTICE_TICKS), priority, source: ECONOMY_HUD_SOURCE });
  const refresh = () => {
    const lease = leases.get(player.id);
    if (lease?.token !== token) return;
    if (!player.isValid || system4.currentTick >= until) {
      leases.delete(player.id);
      return;
    }
    try {
      player.onScreenDisplay.setActionBar(text);
    } catch {
      leases.delete(player.id);
      return;
    }
    system4.runTimeout(refresh, 20);
  };
  refresh();
  return true;
}

// source/server-addons/economy/src/runtime/bank_presentation.ts
import { BlockPermutation as BlockPermutation3, world as world10 } from "@minecraft/server";

// source/server-addons/economy/src/runtime/bank_screens_layout.ts
var BANK_SCREENS = [
  {
    "id": "market",
    "typeId": "economy:market_board",
    "x": 3,
    "y": 3,
    "z": 16,
    "width": 10,
    "height": 5,
    "direction": "east"
  },
  {
    "id": "wealth",
    "typeId": "economy:wealth_board",
    "x": 31,
    "y": 3,
    "z": 16,
    "width": 10,
    "height": 5,
    "direction": "west"
  },
  {
    "id": "requests",
    "typeId": "economy:job_board",
    "x": 3,
    "y": 3,
    "z": 15,
    "width": 6,
    "height": 2,
    "direction": "south"
  }
];
var BANK_FACADE_CLEANUP = [
  {
    "x": 5,
    "y": 3,
    "z": 28,
    "expected": "minecraft:frame",
    "replacement": "minecraft:air"
  },
  {
    "x": 11,
    "y": 3,
    "z": 28,
    "expected": "minecraft:frame",
    "replacement": "minecraft:air"
  },
  {
    "x": 14,
    "y": 3,
    "z": 28,
    "expected": "minecraft:frame",
    "replacement": "minecraft:air"
  },
  {
    "x": 17,
    "y": 3,
    "z": 28,
    "expected": "minecraft:frame",
    "replacement": "minecraft:air"
  },
  {
    "x": 20,
    "y": 3,
    "z": 28,
    "expected": "minecraft:frame",
    "replacement": "minecraft:air"
  },
  {
    "x": 23,
    "y": 3,
    "z": 28,
    "expected": "minecraft:frame",
    "replacement": "minecraft:air"
  },
  {
    "x": 29,
    "y": 3,
    "z": 28,
    "expected": "minecraft:frame",
    "replacement": "minecraft:air"
  },
  {
    "x": 12,
    "y": 3,
    "z": 28,
    "expected": "minecraft:wall_sign",
    "replacement": "minecraft:air"
  },
  {
    "x": 12,
    "y": 1,
    "z": 28,
    "expected": "minecraft:wooden_button",
    "replacement": "minecraft:air"
  },
  {
    "x": 12,
    "y": 1,
    "z": 26,
    "expected": "minecraft:redstone_torch",
    "replacement": "minecraft:air"
  },
  {
    "x": 12,
    "y": 2,
    "z": 27,
    "expected": "minecraft:heavy_weighted_pressure_plate",
    "replacement": "minecraft:air"
  },
  {
    "x": 12,
    "y": 2,
    "z": 26,
    "expected": "minecraft:dropper",
    "replacement": "minecraft:quartz_block"
  },
  {
    "x": 12,
    "y": 1,
    "z": 27,
    "expected": "minecraft:dropper",
    "replacement": "minecraft:quartz_block"
  },
  {
    "x": 22,
    "y": 3,
    "z": 28,
    "expected": "minecraft:wall_sign",
    "replacement": "minecraft:air"
  },
  {
    "x": 22,
    "y": 1,
    "z": 28,
    "expected": "minecraft:wooden_button",
    "replacement": "minecraft:air"
  },
  {
    "x": 22,
    "y": 1,
    "z": 26,
    "expected": "minecraft:redstone_torch",
    "replacement": "minecraft:air"
  },
  {
    "x": 22,
    "y": 2,
    "z": 27,
    "expected": "minecraft:heavy_weighted_pressure_plate",
    "replacement": "minecraft:air"
  },
  {
    "x": 22,
    "y": 2,
    "z": 26,
    "expected": "minecraft:dropper",
    "replacement": "minecraft:quartz_block"
  },
  {
    "x": 22,
    "y": 1,
    "z": 27,
    "expected": "minecraft:dropper",
    "replacement": "minecraft:quartz_block"
  }
];

// source/server-addons/economy/src/runtime/bank_presentation.ts
var BEFORE_SCREENS = "66b94034a582b124c6fd75f362f86b37d46251872d95e892b387a78b9edb44e2";
var BEFORE_FACADE = "f422ba031a0e3ea617972f274add22061f24fbe19eb15af20da8fd71f5466253";
function cleanFacade(state2, newHash, dimension) {
  if (newHash !== BANK_LAYOUT.structureHash) throw Error("Exterior target does not match active template");
  if (world10.getDynamicProperty("bedrock_econ:commissioned") === true && world10.getDynamicProperty("bedrock_econ:maintenance_mode") !== true) throw Error("Enable maintenance before exterior cleanup");
  const changes = BANK_FACADE_CLEANUP.map((cell) => {
    const block = dimension.getBlock({ x: state2.origin.x + cell.x, y: state2.origin.y + cell.y, z: state2.origin.z + cell.z });
    if (!block || block.typeId !== cell.expected) throw Error(`Exterior fixture changed at ${cell.x},${cell.y},${cell.z}; no blocks changed`);
    const inventory = block.getComponent("minecraft:inventory")?.container;
    if (inventory && inventory.emptySlotsCount !== inventory.size) throw Error("Exterior ATM contains items; remove them before cleanup");
    return { block, before: block.permutation, after: BlockPermutation3.resolve(cell.replacement) };
  });
  const done = [];
  try {
    for (const change of changes) {
      done.push(change);
      change.block.setPermutation(change.after);
    }
    const next = { ...state2, structureHash: newHash };
    world10.setDynamicProperty("bedrock_econ:bank_state", JSON.stringify(next));
    if (world10.getDynamicProperty("bedrock_econ:bank_state") !== JSON.stringify(next)) throw Error("Exterior template binding failed");
    return next;
  } catch (error) {
    for (const change of done.reverse()) try {
      change.block.setPermutation(change.before);
    } catch {
    }
    world10.setDynamicProperty("bedrock_econ:bank_state", JSON.stringify(state2));
    throw error;
  }
}
function installScreens(state2, newHash, dimension) {
  if (world10.getDynamicProperty("bedrock_econ:maintenance_mode") !== true) throw Error("Enable maintenance before installing wall screens");
  if (newHash !== BANK_LAYOUT.structureHash) throw Error("Screen target does not match active layout");
  const writes = [];
  for (const screen of BANK_SCREENS) for (let row = 0; row < screen.height; row++) for (let col = 0; col < screen.width; col++) {
    const x = screen.x + (screen.id === "requests" ? col : 0), y = screen.y + row, z = screen.z + (screen.id === "requests" ? 0 : col);
    const block = dimension.getBlock({ x: state2.origin.x + x, y: state2.origin.y + y, z: state2.origin.z + z });
    const backing = dimension.getBlock({ x: state2.origin.x + x + (screen.direction === "east" ? -1 : screen.direction === "west" ? 1 : 0), y: state2.origin.y + y, z: state2.origin.z + z + (screen.direction === "south" ? -1 : 0) });
    const legacy = screen.id === "requests" && x === 4 && y === 3;
    if (!block || !block.isAir && !(legacy && block.typeId === screen.typeId) || backing?.typeId !== "minecraft:quartz_block") throw Error(`Wall screen cell or backing changed at ${x},${y},${z}; no blocks changed`);
    const edge = (col === 0 ? 1 : 0) | (col === screen.width - 1 ? 2 : 0) | (row === 0 ? 4 : 0) | (row === screen.height - 1 ? 8 : 0);
    writes.push({ block, before: block.permutation, after: BlockPermutation3.resolve(screen.typeId, { "minecraft:cardinal_direction": screen.direction, "economy:screen_edge": edge }) });
  }
  for (const [x, y, z, type] of [[3, 2, 22, "economy:market_board"], [31, 2, 22, "economy:wealth_board"]]) {
    const block = dimension.getBlock({ x: state2.origin.x + x, y: state2.origin.y + y, z: state2.origin.z + z });
    if (block?.typeId !== type) throw Error("Previous wall panel changed; no blocks changed");
    writes.push({ block, before: block.permutation, after: BlockPermutation3.resolve("minecraft:air") });
  }
  const done = [];
  try {
    for (const item2 of writes) {
      done.push(item2);
      item2.block.setPermutation(item2.after);
    }
    const next = { ...state2, structureHash: newHash };
    world10.setDynamicProperty("bedrock_econ:bank_state", JSON.stringify(next));
    if (world10.getDynamicProperty("bedrock_econ:bank_state") !== JSON.stringify(next)) throw Error("Screen presentation binding save failed");
    return next;
  } catch (error) {
    for (const item2 of done.reverse()) try {
      item2.block.setPermutation(item2.before);
    } catch {
    }
    world10.setDynamicProperty("bedrock_econ:bank_state", JSON.stringify(state2));
    throw error;
  }
}
var PREVIOUS_BANK_PRESENTATION = "88451233f56a096bce01d45979815906c7f0a95dc6c4d6fb87dc68a22054f982";
function updateBankPresentation(state2, newHash, dimension) {
  if (state2.structureHash === newHash) return state2;
  if (state2.structureHash === BEFORE_FACADE) return cleanFacade(state2, newHash, dimension);
  if (state2.structureHash === BEFORE_SCREENS) return installScreens(state2, newHash, dimension);
  if (state2.structureHash !== PREVIOUS_BANK_PRESENTATION) throw Error("Unsupported bank presentation; no blocks changed");
  if (world10.getDynamicProperty("bedrock_econ:maintenance_mode") !== true) throw Error("Enable maintenance before updating bank presentation");
  const block = (x, y, z) => {
    const b = dimension.getBlock({ x: state2.origin.x + x, y: state2.origin.y + y, z: state2.origin.z + z });
    if (!b) throw Error("Bank presentation chunk is unloaded");
    return b;
  };
  const pending = [];
  const matches2 = (b, center, dx) => b.typeId === (center ? "minecraft:birch_stairs" : "minecraft:wall_sign") && b.permutation.getState(center ? "weirdo_direction" : "facing_direction") === (center ? 2 : dx < 0 ? 4 : 5);
  for (const x of [11, 15, 19, 23, 27]) {
    for (const z of [11, 12]) {
      if (z === 11 && block(x, 1, z).typeId !== "minecraft:birch_stairs") throw Error("Staff chair changed");
      if (z === 12 && (!block(x, 1, z).isAir || !block(x, 2, z).isAir || block(x, 0, z).typeId !== "minecraft:quartz_block")) throw Error("Teller floor or clearance changed");
    }
    for (const dx of [-1, 0, 1]) {
      const to = block(x + dx, 1, 17);
      if (x === 15 || x === 23) {
        if (!matches2(to, dx === 0, dx)) throw Error("Aligned customer chair changed");
        continue;
      }
      const from = block(x + dx, 1, 16);
      if (matches2(from, dx === 0, dx) && to.isAir) pending.push({ from, to, permutation: from.permutation });
      else if (!(from.isAir && matches2(to, dx === 0, dx))) throw Error("Customer chair source or destination changed; no blocks changed");
    }
  }
  const applied = [];
  try {
    for (const move of pending) {
      applied.push(move);
      move.to.setPermutation(move.permutation);
      move.from.setPermutation(BlockPermutation3.resolve("minecraft:air"));
    }
    const next = { ...state2, structureHash: newHash };
    world10.setDynamicProperty("bedrock_econ:bank_state", JSON.stringify(next));
    return next;
  } catch (error) {
    for (const move of applied.reverse()) try {
      move.from.setPermutation(move.permutation);
      move.to.setPermutation(BlockPermutation3.resolve("minecraft:air"));
    } catch {
    }
    throw error;
  }
}

// source/server-addons/economy/src/runtime/structure_signs.ts
import { BlockVolume, SignSide, system as system5, world as world11 } from "@minecraft/server";
var BANK_SIGN_REMOVALS = [
  // Former ATM/Tickets wall, now the Item Requests screen (often already screen tiles).
  { x: 4, y: 3, z: 15, texts: [["ATM"], ["Item", "Requests"]] },
  { x: 7, y: 3, z: 15, texts: [["Tickets"], ["Item", "Requests"]] },
  { x: 9, y: 3, z: 11, texts: [["ATM&Tickets", "machine"], ["Item", "Requests"]] },
  // Front-entrance "ATM" signs; also on the facade-cleanup list for upgraded banks.
  { x: 12, y: 3, z: 28, texts: [["ATM"], ["Bank", "Tellers"]] },
  { x: 22, y: 3, z: 28, texts: [["ATM"], ["Bank", "Tellers"]] },
  // Upstairs office sign with a real-looking player name.
  { x: 16, y: 15, z: 15, texts: [["CEO", "Mr. steve2443"], ["CEO", "Office"]] }
];
function signLines(text) {
  return String(text ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
}
var same = (a, b) => a.length === b.length && a.every((line, i) => line === b[i]);
function removeSign(block, texts) {
  if (!block) return "skipped";
  if (block.typeId === "minecraft:air") return "already";
  if (!/sign$/.test(block.typeId)) return "skipped";
  const sign = block.getComponent("minecraft:sign");
  if (!sign) return "skipped";
  const front = signLines(sign.getText(SignSide.Front)), back = signLines(sign.getText(SignSide.Back));
  if (back.length || !texts.some((text) => same(front, text))) return "skipped";
  block.setType("minecraft:air");
  return "removed";
}
function removeBankSigns(dimension, origin) {
  const result = { removed: 0, already: 0, skipped: 0 };
  for (const spec of BANK_SIGN_REMOVALS) {
    let block;
    try {
      block = dimension.getBlock({ x: origin.x + spec.x, y: origin.y + spec.y, z: origin.z + spec.z });
    } catch {
      block = void 0;
    }
    result[removeSign(block, spec.texts)]++;
  }
  return result;
}

// source/server-addons/economy/src/runtime/bank_setup.ts
import { world as world12, system as system6, BlockPermutation as BlockPermutation4 } from "@minecraft/server";
var KEY3 = "economy:finish_bank_setup";
var absolute2 = (state2, p) => ({ x: state2.origin.x + p.x, y: state2.origin.y + p.y, z: state2.origin.z + p.z });
var units = (state2) => BANK_SETUP_BAYS.flatMap((b) => b.units.map((unit) => ({ bay: b, unit: { ...unit, a: absolute2(state2, unit.a), b: absolute2(state2, unit.b) } })));
var signature2 = (state2) => computeChecksum3(JSON.stringify({ state: state2, template: BANK_SETUP_TEMPLATE_SHA256, bays: BANK_SETUP_BAYS }));
var legacySignature = (state2) => computeChecksum3(JSON.stringify({ state: state2, template: BANK_SETUP_TEMPLATE_SHA256, bays: BANK_SETUP_BAYS.slice(0, 20) }));
function bound(state2) {
  if (state2.dimension !== "minecraft:overworld" || state2.structureHash !== BANK_SETUP_TEMPLATE_SHA256) throw Error("Register the current bank template before finishing setup");
  if (![state2.origin.x, state2.origin.y, state2.origin.z].every(Number.isSafeInteger)) throw Error("Invalid bank origin");
  for (const { unit } of units(state2)) for (const p of [unit.a, unit.b]) if (p.x <= state2.bounds.min.x || p.x >= state2.bounds.max.x || p.z <= state2.bounds.min.z || p.z >= state2.bounds.max.z || p.y < state2.origin.y + 6 || p.y + 1 > state2.bounds.max.y) throw Error("Bay coordinates exceed protected upstairs bounds");
}
function readJournal(state2) {
  const raw = world12.getDynamicProperty(KEY3);
  if (raw === void 0) return;
  if (typeof raw !== "string") throw Error("Invalid bank setup journal");
  const value = JSON.parse(raw), expected = units(state2);
  const legacy = Array.isArray(value.pairs) && value.pairs.length === 80 && expected.length === 160 && value.signature === legacySignature(state2);
  if (value.version !== 1 || value.signature !== signature2(state2) && !legacy || !["BUILDING", "STORAGE_READY"].includes(value.phase) || !Array.isArray(value.pairs) || value.pairs.length !== expected.length && !legacy || value.pairs.some((p, i) => p.id !== expected[i].unit.unitId || !["PLANNED", "INTENT", "PLACED", "VERIFIED", "LINKED"].includes(p.phase)) || value.phase === "STORAGE_READY" && value.pairs.some((p) => p.phase !== "LINKED") || value.retainedPairs !== void 0 && (value.retainedPairs !== 80 || legacy || value.pairs.slice(0, 80).some((p) => p.phase !== "LINKED"))) throw Error("Bank setup journal does not match this placement; inspect before continuing");
  if (legacy) return { ...value, ...value.phase === "STORAGE_READY" ? { retainedPairs: 80 } : {}, signature: signature2(state2), phase: "BUILDING", pairs: [...value.pairs, ...expected.slice(80).map(({ unit }) => ({ id: unit.unitId, phase: "PLANNED" }))] };
  return value;
}
function identical(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
function expectedRegistry(state2, current2) {
  const expectedUnits = new Map(units(state2).map((entry) => [entry.unit.unitId, entry.unit]));
  for (const column of current2.columns) {
    const bay = BANK_SETUP_BAYS.find((b) => `column_${b.bayNumber}` === column.columnId && b.stallId === column.stallId);
    if (!bay) throw Error("Existing manual columns need inspection; they will not be replaced");
    for (const unit of column.units) {
      const expected = expectedUnits.get(unit.unitId);
      if (!expected || !identical(expected, unit)) throw Error("Existing manual chest coordinates need inspection");
    }
  }
}
var organizedCache;
function organizedBankSetupReady(state2) {
  const placement = JSON.stringify(state2), raw = world12.getDynamicProperty(KEY3), columns = world12.getDynamicProperty("economy:column_setup");
  const paged = typeof columns === "string" && columns.includes('"pagedRegistry":1');
  if (!paged && organizedCache?.placement === placement && organizedCache.journal === raw && organizedCache.columns === columns) return organizedCache.ready;
  let ready = false;
  try {
    bound(state2);
    const journal = readJournal(state2), registry = readColumnSetup(state2);
    expectedRegistry(state2, registry);
    ready = journal?.phase === "STORAGE_READY" && registry.phase === "READY" && registry.columns.length === BANK_SETUP_BAYS.length;
  } catch {
  }
  organizedCache = { placement, journal: raw, columns, ready };
  return ready;
}

// source/server-addons/economy/src/runtime/bank_renovation.ts
import { system as system8, PlayerPermissionLevel, ScriptEventSource as ScriptEventSource3 } from "@minecraft/server";

// source/server-addons/economy/src/runtime/bank_protection_bridge.ts
import { system as system7, ScriptEventSource as ScriptEventSource2 } from "@minecraft/server";
var ALLOWED_BANK_BOARD_IDS = [
  "economy:market_board",
  "economy:wealth_board",
  "economy:job_board",
  "economy:lottery_terminal",
  "minecraft:cartography_table",
  "minecraft:lectern",
  "minecraft:frame",
  "minecraft:glow_frame",
  "minecraft:birch_shelf"
];
var acknowledgements = /* @__PURE__ */ new Map();
var installed = false;
function bankZoneId(state2) {
  return computeChecksum3(JSON.stringify([state2.dimension, state2.origin, state2.bounds]));
}
function normalizeBankFixtures(state2, layout) {
  if (!layout) return void 0;
  const stalls = [];
  const seenStalls = /* @__PURE__ */ new Set();
  let placedCounters;
  let linkedShelves = [];
  try {
    if (organizedBankSetupReady(state2)) {
      const bindings = storefrontBindings(state2), slots = storefrontSlots(state2);
      const relative = (p) => ({ x: p.x - state2.origin.x, y: p.y - state2.origin.y, z: p.z - state2.origin.z });
      placedCounters = bindings.map((b) => ({ ...relative(slots.find((s) => s.slotId === b.slotId).counter), blockType: "economy:market_stall" }));
      linkedShelves = bindings.map((b) => ({ ...relative(slots.find((s) => s.slotId === b.slotId).shelf), typeId: "minecraft:birch_shelf" }));
    }
  } catch {
    return void 0;
  }
  for (const s of placedCounters ?? layout.shulkers ?? []) {
    if (!Number.isSafeInteger(s.x) || !Number.isSafeInteger(s.y) || !Number.isSafeInteger(s.z)) return void 0;
    const ax = state2.origin.x + s.x;
    const ay = state2.origin.y + s.y;
    const az = state2.origin.z + s.z;
    if (ax < state2.bounds.min.x || ax > state2.bounds.max.x || ay < state2.bounds.min.y || ay > state2.bounds.max.y || az < state2.bounds.min.z || az > state2.bounds.max.z) {
      return void 0;
    }
    const typeId = s.blockType ?? (layout.layoutVersion === 2 ? "economy:market_stall" : "minecraft:yellow_shulker_box");
    if (layout.layoutVersion === 2) {
      if (typeId !== "economy:market_stall") return void 0;
    } else {
      if (typeof typeId !== "string" || !typeId.includes("shulker_box")) return void 0;
    }
    const key2 = `${s.x},${s.y},${s.z}`;
    if (seenStalls.has(key2)) return void 0;
    seenStalls.add(key2);
    stalls.push({ x: s.x, y: s.y, z: s.z, typeId });
  }
  if (stalls.length > 40) return void 0;
  const boards = [];
  const seenBoards = /* @__PURE__ */ new Set();
  for (const t of [...layout.terminals ?? [], ...linkedShelves]) {
    if (!ALLOWED_BANK_BOARD_IDS.includes(t.typeId)) continue;
    if (!Number.isSafeInteger(t.x) || !Number.isSafeInteger(t.y) || !Number.isSafeInteger(t.z)) return void 0;
    const ax = state2.origin.x + t.x;
    const ay = state2.origin.y + t.y;
    const az = state2.origin.z + t.z;
    if (ax < state2.bounds.min.x || ax > state2.bounds.max.x || ay < state2.bounds.min.y || ay > state2.bounds.max.y || az < state2.bounds.min.z || az > state2.bounds.max.z) {
      return void 0;
    }
    const key2 = `${t.x},${t.y},${t.z}`;
    if (seenBoards.has(key2)) return void 0;
    seenBoards.add(key2);
    boards.push({ x: t.x, y: t.y, z: t.z, typeId: t.typeId });
  }
  if (boards.length > 160) return void 0;
  stalls.sort((a, b) => a.x - b.x || a.y - b.y || a.z - b.z);
  boards.sort((a, b) => a.x - b.x || a.y - b.y || a.z - b.z);
  const fixtures = { stalls, boards };
  const fixtureHash = computeChecksum3(JSON.stringify(fixtures));
  return { fixtures, fixtureHash };
}
function installBankProtectionBridge() {
  if (installed) return;
  installed = true;
  system7.afterEvents.scriptEventReceive.subscribe((event) => {
    if (event.id !== "economy:bank_protection_ack" || event.sourceType !== ScriptEventSource2.Server || event.sourceEntity || event.sourceBlock) return;
    try {
      const data = JSON.parse(event.message);
      if (data.version !== 1 || !["landclaim", "grave"].includes(data.addon) || typeof data.zoneId !== "string" || typeof data.ready !== "boolean") return;
      const record = acknowledgements.get(data.zoneId);
      if (!record) return;
      if (!data.ready) {
        if (data.addon === "landclaim") {
          delete record.landclaim;
          delete record.landclaimFixtureHash;
        } else {
          delete record.grave;
        }
        return;
      }
      if (data.addon === "grave") {
        record.grave = Date.now();
        return;
      }
      if (data.addon === "landclaim") {
        if (record.invalidLayout) return;
        if (record.expectedFixtureHash) {
          if (typeof data.fixtureHash !== "string" || !data.fixtureHash || data.fixtureHash !== record.expectedFixtureHash) {
            return;
          }
          record.landclaimFixtureHash = data.fixtureHash;
          record.landclaim = Date.now();
          return;
        }
        if (typeof data.fixtureHash === "string" && data.fixtureHash) {
          record.landclaimFixtureHash = data.fixtureHash;
        }
        record.landclaim = Date.now();
      }
    } catch (_) {
    }
  });
}
function requestBankProtection(state2, createClaim = false, layout) {
  installBankProtectionBridge();
  const zoneId = bankZoneId(state2);
  let record = acknowledgements.get(zoneId);
  if (!record) {
    record = {};
    acknowledgements.set(zoneId, record);
  }
  const payload = {
    version: 1,
    zoneId,
    dimension: state2.dimension,
    bounds: state2.bounds,
    origin: state2.origin,
    createClaim
  };
  if (layout) {
    const normalized = normalizeBankFixtures(state2, layout);
    if (!normalized) {
      delete record.landclaim;
      delete record.landclaimFixtureHash;
      delete record.expectedFixtureHash;
      record.invalidLayout = true;
      return;
    }
    record.invalidLayout = false;
    if (record.expectedFixtureHash !== normalized.fixtureHash) {
      record.expectedFixtureHash = normalized.fixtureHash;
      delete record.landclaim;
      delete record.landclaimFixtureHash;
    }
    payload.fixtureHash = normalized.fixtureHash;
    payload.fixtures = normalized.fixtures;
  } else {
    delete record.invalidLayout;
  }
  system7.sendScriptEvent("economy:bank_protection", JSON.stringify(payload));
}
function bankProtectionReady(state2, layout) {
  const zoneId = bankZoneId(state2);
  const a = acknowledgements.get(zoneId);
  if (!a || a.invalidLayout) return false;
  const now2 = Date.now();
  const cutoff = now2 - 9e4;
  if (a.grave === void 0 || a.grave <= cutoff || a.grave > now2) return false;
  if (a.landclaim === void 0 || a.landclaim <= cutoff || a.landclaim > now2) return false;
  if (layout) {
    const normalized = normalizeBankFixtures(state2, layout);
    if (!normalized) return false;
    if (a.landclaimFixtureHash !== normalized.fixtureHash) {
      return false;
    }
  } else if (a.expectedFixtureHash) {
    if (a.landclaimFixtureHash !== a.expectedFixtureHash) return false;
  }
  return true;
}

// source/server-addons/economy/src/runtime/bank_renovation.ts
var leases2 = /* @__PURE__ */ new Map();
function allowsBankFixturePlacement(bank, player, target, typeId) {
  const lease = leases2.get(player.id);
  if (!lease) return false;
  if (Date.now() >= lease.expiresAt || Date.now() < lease.expiresAt - 12e4) {
    leases2.delete(player.id);
    return false;
  }
  try {
    lease.assertAuthorized();
    return lease.ready && player.isValid && player.playerPermissionLevel === PlayerPermissionLevel.Operator && player.dimension.id === bank.dimension && lease.zoneId === bankZoneId(bank) && Math.hypot(player.location.x - target.x, player.location.y - target.y, player.location.z - target.z) <= 8 && lease.cells.some((c) => c.x === target.x && c.y === target.y && c.z === target.z && c.typeId === typeId);
  } catch {
    return false;
  }
}

// source/server-addons/economy/src/runtime/bank_access_policy.ts
var BANNED_MOVEMENT_ITEMS = [
  "minecraft:ender_pearl",
  "minecraft:chorus_fruit",
  "minecraft:wind_charge"
];
var BANNED_DESTRUCTIVE_ITEMS = [
  "minecraft:flint_and_steel",
  "minecraft:fire_charge",
  "minecraft:lava_bucket",
  "minecraft:tnt",
  "minecraft:tnt_minecart",
  "minecraft:end_crystal"
];
var EXTRACTION_HAZARD_ITEMS = [
  "minecraft:hopper",
  "minecraft:piston",
  "minecraft:sticky_piston",
  "minecraft:rail",
  "minecraft:golden_rail",
  "minecraft:detector_rail",
  "minecraft:activator_rail",
  "minecraft:hopper_minecart"
];
function isMovementItem(typeId) {
  return BANNED_MOVEMENT_ITEMS.includes(typeId);
}
function isDestructiveItem(typeId) {
  return BANNED_DESTRUCTIVE_ITEMS.includes(typeId);
}
function isExtractionHazard(typeId) {
  return EXTRACTION_HAZARD_ITEMS.includes(typeId) || /hopper|piston|rail/.test(typeId);
}
function isInsideBank(pos, state2, isEntity = false) {
  const margin = isEntity ? 1 : 0;
  return pos.x >= state2.bounds.min.x && pos.x <= state2.bounds.max.x + margin && pos.y >= state2.bounds.min.y && pos.y <= state2.bounds.max.y + margin && pos.z >= state2.bounds.min.z && pos.z <= state2.bounds.max.z + margin;
}
function classifyBankZone(pos, state2, staffMinY = 6) {
  if (!isInsideBank(pos, state2, true)) {
    return "outside";
  }
  if (pos.y >= state2.origin.y + staffMinY) {
    return "staff_storage";
  }
  if (pos.y < state2.origin.y) {
    return "staff_storage";
  }
  const relZ = pos.z - state2.origin.z;
  if (relZ < 14) {
    return "staff_quarters";
  }
  return "public_concourse";
}
var ALLOWED_WALLBOARD_TYPES = [
  "economy:market_board",
  "economy:wealth_board",
  "economy:job_board",
  "economy:lottery_terminal",
  "minecraft:cartography_table",
  "minecraft:lectern",
  "minecraft:frame",
  "minecraft:glow_frame"
];
function isAuthorizedWallboard(block, state2, layout) {
  if (!block?.typeId || !block.dimension?.id || block.dimension.id !== state2.dimension) return false;
  if (!ALLOWED_WALLBOARD_TYPES.includes(block.typeId)) return false;
  if (!layout?.terminals || layout.terminals.length === 0) return false;
  const relX = block.location.x - state2.origin.x;
  const relY = block.location.y - state2.origin.y;
  const relZ = block.location.z - state2.origin.z;
  const match = layout.terminals.find((t) => t.x === relX && t.y === relY && t.z === relZ);
  return !!match && match.typeId === block.typeId;
}
function isAuthorizedLotteryTerminal(block, gazeboPolicy) {
  if (block.typeId !== "economy:lottery_terminal") return false;
  if (!gazeboPolicy) return false;
  if (block.dimension.id !== gazeboPolicy.dimension) return false;
  if (gazeboPolicy.terminalOffset) {
    const tx = gazeboPolicy.origin.x + gazeboPolicy.terminalOffset.x;
    const ty = gazeboPolicy.origin.y + gazeboPolicy.terminalOffset.y;
    const tz = gazeboPolicy.origin.z + gazeboPolicy.terminalOffset.z;
    return block.location.x === tx && block.location.y === ty && block.location.z === tz;
  }
  const b = gazeboPolicy.bounds;
  return block.location.x >= b.min.x && block.location.x <= b.max.x && block.location.y >= b.min.y && block.location.y <= b.max.y && block.location.z >= b.min.z && block.location.z <= b.max.z;
}

// source/server-addons/economy/src/runtime/bank.ts
import {
  world as world13,
  system as system9,
  BlockVolume as BlockVolume2,
  BlockPermutation as BlockPermutation5,
  PlayerPermissionLevel as PlayerPermissionLevel2,
  ScriptEventSource as ScriptEventSource4
} from "@minecraft/server";
var defaultLayoutConfig = {
  verified: false,
  name: "economy:bank",
  dimensions: { width: 33, height: 32, length: 37 },
  centroidOffset: { x: 16, y: 0, z: 18 },
  shulkers: [],
  tellers: [],
  displays: [],
  terminals: []
};
function configureBankLayout(layout) {
  defaultLayoutConfig = layout;
}
function isOperator(player) {
  return player.playerPermissionLevel === PlayerPermissionLevel2.Operator;
}
function surveyFootprint(dimension, origin, layout) {
  if (dimension.id !== "minecraft:overworld") {
    return { valid: false, reason: "Bank can only be placed in minecraft:overworld" };
  }
  const { width, height, length } = layout.dimensions;
  const buffer = 2;
  const minY = origin.y - 4 - buffer;
  const maxY = origin.y + height - 1 + buffer;
  if (minY < -64 || maxY > 319) {
    return { valid: false, reason: `Bank bounds [${minY}, ${maxY}] exceed Overworld height limits [-64, 319]` };
  }
  if (Math.abs(origin.x) > 3e7 || Math.abs(origin.z) > 3e7 || Math.abs(origin.x + width) > 3e7 || Math.abs(origin.z + length) > 3e7) {
    return { valid: false, reason: "Bank bounds exceed world border limits" };
  }
  for (let dx = 0; dx < width; dx++) {
    for (let dz = 0; dz < length; dz++) {
      const x = origin.x + dx, z = origin.z + dz;
      const b = dimension.getTopmostBlock({ x, z });
      if (!b) return { valid: false, reason: `Unloaded survey column (${x}, ${z})` };
      if (b.isLiquid) return { valid: false, reason: `Liquid surface at (${x}, ${z})` };
      if (b.location.y >= origin.y) return { valid: false, reason: `Occupied bank volume at (${x}, ${b.location.y}, ${z})` };
    }
  }
  for (let i = 0; layout.layoutVersion !== 2 && i < 80; i++) {
    const vx = origin.x + 1 + i % 16 * 2;
    const vy = origin.y - 3;
    const vz = origin.z + 1 + Math.floor(i / 16) * 2;
    const vb = dimension.getBlock({ x: vx, y: vy, z: vz });
    if (!vb) return { valid: false, reason: `Vault chunk unloaded at (${vx}, ${vy}, ${vz})` };
    if (vb.isLiquid) return { valid: false, reason: `Liquid in vault volume at (${vx}, ${vy}, ${vz})` };
    if (!vb.isAir && vb.typeId !== "minecraft:barrel") {
      return { valid: false, reason: `Vault volume obstructed by ${vb.typeId} at (${vx}, ${vy}, ${vz}). Manual vault preparation required.` };
    }
  }
  return { valid: true };
}
function createBankRuntime(customLayout) {
  function getActiveLayout() {
    return customLayout || defaultLayoutConfig;
  }
  let activeEngine;
  const pendingPreviews = /* @__PURE__ */ new Map();
  let lastLeaderboardUpdate = 0;
  let cachedLeaderboardText = "\xA76\xA7lCentral Bank Status\xA7r\n\xA77Awaiting core data\xA7r";
  let reconciliationIntervalId;
  function getState() {
    const raw = world13.getDynamicProperty("bedrock_econ:bank_state");
    if (raw === void 0 || raw === null || raw === "") return void 0;
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error("Bank state dynamic property corrupted: invalid JSON syntax");
    }
    if (typeof parsed !== "object" || parsed === null || typeof parsed.cx !== "number" || !Number.isInteger(parsed.cx) || typeof parsed.cz !== "number" || !Number.isInteger(parsed.cz) || typeof parsed.dimension !== "string" || parsed.dimension !== "minecraft:overworld" || !parsed.origin || typeof parsed.origin.x !== "number" || typeof parsed.origin.y !== "number" || typeof parsed.origin.z !== "number" || ![parsed.origin.x, parsed.origin.y, parsed.origin.z].every(Number.isSafeInteger) || !parsed.bounds || !parsed.bounds.min || !parsed.bounds.max || typeof parsed.bounds.min.x !== "number" || typeof parsed.bounds.min.y !== "number" || typeof parsed.bounds.min.z !== "number" || typeof parsed.bounds.max.x !== "number" || typeof parsed.bounds.max.y !== "number" || typeof parsed.bounds.max.z !== "number" || ![parsed.bounds.min.x, parsed.bounds.min.y, parsed.bounds.min.z, parsed.bounds.max.x, parsed.bounds.max.y, parsed.bounds.max.z].every(Number.isSafeInteger) || parsed.bounds.min.x > parsed.bounds.max.x || parsed.bounds.min.y > parsed.bounds.max.y || parsed.bounds.min.z > parsed.bounds.max.z) {
      throw new Error("Bank state dynamic property corrupted: schema validation failed");
    }
    return parsed;
  }
  function stateMatchesLayout(state2) {
    const layout = getActiveLayout();
    return !layout.enforceStateBinding || state2.structureHash === layout.structureHash;
  }
  function assertRegistrationAvailable() {
    const existing = getState();
    const commissioned = world13.getDynamicProperty("bedrock_econ:commissioned") === true;
    if (!existing && !commissioned) return;
    const diag = activeEngine?.getDiagnostics();
    if (existing && getActiveLayout().enforceStateBinding && !stateMatchesLayout(existing) && !commissioned && !activeEngine?.getBankCommission() && diag?.totalCoins === 0 && diag.activeStalls === 0 && diag.activeLots === 0 && world13.getDynamicProperty("bedrock_econ:bank_storage_registry") === void 0) return;
    throw Error("Registration blocked: existing commissioned bank or state already present; replacement is currently unsupported");
  }
  function isMaintenance() {
    const state2 = getState();
    if (state2 && !stateMatchesLayout(state2)) return true;
    const comm = world13.getDynamicProperty("bedrock_econ:commissioned") === true;
    if (!comm) return true;
    const raw = world13.getDynamicProperty("bedrock_econ:maintenance_mode");
    return raw === void 0 ? true : raw === true || raw === "true";
  }
  function setMaintenance(player, enabled) {
    if (!isOperator(player)) {
      throw new Error("Operator permission required to modify maintenance mode");
    }
    world13.setDynamicProperty("bedrock_econ:maintenance_mode", enabled);
  }
  function canMutate(player) {
    const layout = getActiveLayout();
    const state2 = getState();
    if (!state2 || !stateMatchesLayout(state2)) return false;
    if (getActiveLayout().layoutVersion === 2 && !bankProtectionReady(state2, getActiveLayout())) return false;
    const commProp = world13.getDynamicProperty("bedrock_econ:commissioned") === true;
    if (!commProp) return false;
    if (activeEngine) {
      const coreComm = activeEngine.getBankCommission();
      if (!coreComm || !coreComm.commissioned) return false;
      if (activeEngine.isFrozen()) return false;
      const diag = activeEngine.getDiagnostics();
      if (!diag.healthy || !diag.invariantHolds) return false;
    }
    if (isMaintenance()) return false;
    if (player.dimension.id !== state2.dimension) return false;
    const ploc = player.location;
    const cx = state2.cx;
    const cz = state2.cz;
    const dx = ploc.x - cx;
    const dz = ploc.z - cz;
    if (dx * dx + dz * dz > 48 * 48) return false;
    if (ploc.y < state2.bounds.min.y - 2 || ploc.y > state2.bounds.max.y + 4) {
      return false;
    }
    if (layout.layoutVersion === 2) {
      if (!isOperator(player) && ploc.z - state2.origin.z < 14) return false;
      return ploc.y < state2.origin.y + (layout.staffMinY ?? 6) && storageReady(state2, layout.storagePairs);
    }
    for (let i = 0; i < 80; i++) {
      const vx = state2.origin.x + 1 + i % 16 * 2;
      const vy = state2.origin.y - 3;
      const vz = state2.origin.z + 1 + Math.floor(i / 16) * 2;
      const vb = player.dimension.getBlock({ x: vx, y: vy, z: vz });
      if (!vb || vb.typeId !== "minecraft:barrel") return false;
    }
    return true;
  }
  function stallAt(block) {
    const layout = getActiveLayout();
    const state2 = getState();
    if (!state2 || !block?.typeId || block.dimension.id !== state2.dimension) return void 0;
    if (organizedBankSetupReady(state2)) {
      const storefront = boundStorefrontAt(state2, block);
      return storefront ? { id: storefront.binding.stallId, location: { dimension: state2.dimension, ...storefront.slot.counter } } : void 0;
    }
    const relX = block.location.x - state2.origin.x;
    const relY = block.location.y - state2.origin.y;
    const relZ = block.location.z - state2.origin.z;
    const match = layout.shulkers.find((s) => s.x === relX && s.y === relY && s.z === relZ);
    if (!match) return void 0;
    const expectedType = match.blockType ?? (layout.layoutVersion === 2 ? "economy:market_stall" : void 0);
    if (expectedType) {
      if (block.typeId !== expectedType) return void 0;
    } else if (!block.typeId.includes("shulker_box")) {
      return void 0;
    }
    return {
      id: match.id,
      location: { dimension: state2.dimension, x: block.location.x, y: block.location.y, z: block.location.z }
    };
  }
  function isTerminal(block) {
    if (block && civicFixture(block)) return true;
    const layout = getActiveLayout();
    const state2 = getState();
    if (!block?.typeId) return false;
    if (state2 && block.dimension.id === state2.dimension) {
      const relX = block.location.x - state2.origin.x;
      const relY = block.location.y - state2.origin.y;
      const relZ = block.location.z - state2.origin.z;
      if (layout.layoutVersion !== 2) {
        if (layout.terminals.some((t) => t.x === relX && t.y === relY && t.z === relZ && t.typeId === block.typeId)) return true;
      }
      if (isAuthorizedWallboard(block, state2, layout)) return true;
    }
    if (block.typeId === "economy:lottery_terminal") {
      return isAuthorizedLotteryTerminal(block);
    }
    return false;
  }
  function isTeller(entity) {
    try {
      if (!entity || !entity.isValid) return false;
      if (entity.typeId !== "economy:teller") return false;
      if (!entity.hasTag("economy:bank")) return false;
      const state2 = getState();
      if (!state2) return false;
      if (entity.dimension.id !== state2.dimension) return false;
      const layout = getActiveLayout();
      const loc = entity.location;
      return layout.tellers.some((t) => {
        const tx = state2.origin.x + t.x;
        const ty = state2.origin.y + t.y;
        const tz = state2.origin.z + t.z;
        return Math.abs(loc.x - tx) <= 1.5 && Math.abs(loc.y - ty) <= 2 && Math.abs(loc.z - tz) <= 1.5;
      });
    } catch {
      return false;
    }
  }
  function canUseTeller(player) {
    try {
      if (!player || !player.isValid || !canMutate(player)) return false;
      const state2 = getState();
      if (!state2 || player.location.y >= state2.origin.y + 6) return false;
      const dim = world13.getDimension(state2.dimension);
      return dim.getEntities({ type: "economy:teller", tags: ["economy:bank"] }).some((entity) => {
        if (!isTeller(entity)) return false;
        const a = player.location, b = entity.location;
        return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 <= 64;
      });
    } catch {
      return false;
    }
  }
  function cardAllowed(player) {
    if (player.dimension.id !== "minecraft:overworld") return false;
    const state2 = getState();
    if (!state2) return false;
    const cx = state2.cx;
    const cz = state2.cz;
    return Math.abs(player.location.x - cx) <= 1024 && Math.abs(player.location.z - cz) <= 1024;
  }
  function previewPlacement(player, cx, cz) {
    assertRegistrationAvailable();
    if (!isOperator(player)) throw new Error("Operator permission required");
    if (player.dimension.id !== "minecraft:overworld") {
      throw new Error("Bank placement only allowed in minecraft:overworld");
    }
    if (!Number.isInteger(cx) || !Number.isInteger(cz)) {
      throw new Error("Centroid coordinates CX and CZ must be finite integers");
    }
    let groundY = -64;
    const surveyLayout = getActiveLayout();
    for (let dx = 0; dx < surveyLayout.dimensions.width; dx++) {
      for (let dz = 0; dz < surveyLayout.dimensions.length; dz++) {
        const x = cx - surveyLayout.centroidOffset.x + dx;
        const z = cz - surveyLayout.centroidOffset.z + dz;
        const surface = player.dimension.getTopmostBlock({ x, z });
        if (!surface || surface.isLiquid) throw new Error(`Unloaded or liquid survey column (${x}, ${z})`);
        groundY = Math.max(groundY, surface.location.y + 1);
      }
    }
    if (!Number.isInteger(groundY)) {
      throw new Error("Player ground Y must be a finite integer");
    }
    const layout = getActiveLayout();
    const originX = cx - layout.centroidOffset.x;
    const originZ = cz - layout.centroidOffset.z;
    const origin = { x: originX, y: groundY, z: originZ };
    const survey = surveyFootprint(player.dimension, origin, layout);
    if (!survey.valid) {
      throw new Error(`Footprint survey rejected: ${survey.reason}`);
    }
    const token = "prev_" + Date.now() + "_" + Math.floor(Math.random() * 1e6);
    const preview = {
      cx,
      cz,
      groundY,
      origin,
      summary: `Placement preview origin (${originX}, ${groundY}, ${originZ}) size ${layout.dimensions.width}x${layout.dimensions.height}x${layout.dimensions.length}`,
      token,
      expiresAt: Date.now() + 6e4
    };
    pendingPreviews.set(token, { ...preview, issuedTo: player.id });
    return preview;
  }
  function place(player, preview) {
    if (!isOperator(player)) throw new Error("Operator permission required");
    const layout = getActiveLayout();
    const stored = pendingPreviews.get(preview.token);
    if (!stored || stored.issuedTo !== player.id || Date.now() > stored.expiresAt) {
      pendingPreviews.delete(preview.token);
      throw new Error("Placement token invalid or expired");
    }
    pendingPreviews.delete(preview.token);
    preview = stored;
    const freshSurvey = surveyFootprint(player.dimension, preview.origin, layout);
    if (!freshSurvey.valid) {
      throw new Error(`Fresh placement survey failed: ${freshSurvey.reason}`);
    }
    if (!layout.verified) {
      throw new Error("Placement blocked: clean verified bank asset not certified; manual template required");
    }
    const assetId = layout.name;
    const structure = world13.structureManager.get(assetId);
    if (!structure) {
      throw new Error(`Bank structure asset '${assetId}' not found in StructureManager`);
    }
    if (structure.size.x !== layout.dimensions.width || structure.size.y !== layout.dimensions.height || structure.size.z !== layout.dimensions.length) {
      throw new Error("Structure asset dimension mismatch with layout configuration");
    }
    assertRegistrationAvailable();
    world13.structureManager.place(structure, player.dimension, preview.origin);
    register(player, preview.cx, preview.groundY, preview.cz);
  }
  function register(player, cx, groundY, cz) {
    if (!isOperator(player)) throw new Error("Operator permission required");
    if (player.dimension.id !== "minecraft:overworld") {
      throw new Error("Bank registration only allowed in minecraft:overworld");
    }
    if (!Number.isInteger(cx) || !Number.isInteger(groundY) || !Number.isInteger(cz)) {
      throw new Error("Centroid coordinates and ground Y must be finite integers");
    }
    assertRegistrationAvailable();
    const layout = getActiveLayout();
    if (!layout.verified) {
      throw new Error("Registration blocked: unverified bank layout");
    }
    const originX = cx - layout.centroidOffset.x;
    const originZ = cz - layout.centroidOffset.z;
    const origin = { x: originX, y: groundY, z: originZ };
    const survey = layout.layoutVersion === 2 ? { valid: groundY >= -58 && groundY + layout.dimensions.height + 1 <= 319 && Math.abs(origin.x - 2) < 3e7 && Math.abs(origin.z - 2) < 3e7 && Math.abs(origin.x + layout.dimensions.width + 1) < 3e7 && Math.abs(origin.z + layout.dimensions.length + 1) < 3e7, reason: "Bank bounds exceed height or world limits" } : surveyFootprint(player.dimension, origin, layout);
    if (!survey.valid) {
      throw new Error(`Registration footprint validation failed: ${survey.reason}`);
    }
    if (layout.layoutVersion === 2) {
      if (!layout.registrationAnchors || layout.registrationAnchors.length < 8 || new Set(layout.registrationAnchors.map((p) => `${p.x},${p.y},${p.z}`)).size !== layout.registrationAnchors.length) throw new Error("Registration requires certified structure anchors");
      if (layout.shulkers.length !== 20 || new Set(layout.shulkers.map((s) => s.id)).size !== 20) throw new Error("Registration requires twenty unique stall identities");
      for (const anchor of layout.registrationAnchors) {
        if (![anchor.x, anchor.y, anchor.z].every(Number.isSafeInteger) || anchor.x < 0 || anchor.x >= layout.dimensions.width || anchor.y < 0 || anchor.y >= layout.dimensions.height || anchor.z < 0 || anchor.z >= layout.dimensions.length) throw new Error("Invalid certified structure anchor");
        const block = player.dimension.getBlock({ x: origin.x + anchor.x, y: origin.y + anchor.y, z: origin.z + anchor.z });
        if (!block || block.typeId !== anchor.typeId) throw new Error(`Bank structure anchor missing or changed at ${anchor.x},${anchor.y},${anchor.z}`);
      }
    }
    for (const stall of layout.shulkers) {
      const b = player.dimension.getBlock({
        x: origin.x + stall.x,
        y: origin.y + stall.y,
        z: origin.z + stall.z
      });
      if (!b || (layout.layoutVersion === 2 ? !b.isAir && b.typeId !== "economy:market_stall" : !b.typeId.includes("shulker_box"))) {
        throw new Error(`Registration failed: stall '${stall.id}' at (${origin.x + stall.x}, ${origin.y + stall.y}, ${origin.z + stall.z}) must be ${layout.layoutVersion === 2 ? "an empty market stall destination" : "a valid shulker box"} (found ${b?.typeId ?? "unloaded"})`);
      }
    }
    for (const term of layout.terminals) {
      const b = player.dimension.getBlock({
        x: origin.x + term.x,
        y: origin.y + term.y,
        z: origin.z + term.z
      });
      if (!b) {
        throw new Error(`Registration failed: terminal at (${origin.x + term.x}, ${origin.y + term.y}, ${origin.z + term.z}) chunk unloaded`);
      }
      if (term.typeId && b.typeId !== term.typeId) {
        throw new Error(`Registration failed: terminal at (${origin.x + term.x}, ${origin.y + term.y}, ${origin.z + term.z}) expected ${term.typeId}, found ${b.typeId}`);
      }
    }
    const buffer = 2;
    const state2 = {
      structureHash: layout.structureHash,
      cx,
      cz,
      origin,
      dimension: player.dimension.id,
      bounds: {
        min: {
          x: originX - buffer,
          y: groundY - 4 - buffer,
          z: originZ - buffer
        },
        max: {
          x: originX + layout.dimensions.width - 1 + buffer,
          y: groundY + layout.dimensions.height - 1 + buffer,
          z: originZ + layout.dimensions.length - 1 + buffer
        }
      }
    };
    if (layout.layoutVersion === 2) preflightStorageConstruction(state2, layout.storagePairs ?? []);
    world13.setDynamicProperty("bedrock_econ:bank_state", JSON.stringify(state2));
    if (layout.layoutVersion === 2) requestBankProtection(state2, false, layout);
    refreshDisplays();
    world13.setDynamicProperty("bedrock_econ:maintenance_mode", true);
  }
  function commission(player, claimConfirmed) {
    if (!isOperator(player)) throw new Error("Operator permission required");
    if (!claimConfirmed) {
      throw new Error("Commission requires explicit confirmation of manual external claim for uncancellable hazards (placement, fire, piston, fluids)");
    }
    const layout = getActiveLayout();
    if (!layout.verified) {
      throw new Error("Commission blocked: bank asset layout is unverified; awaiting certified asset");
    }
    if (!layout.structureHash || typeof layout.structureHash !== "string" || layout.structureHash.trim() === "") {
      throw new Error("Commission blocked: verified non-empty structureHash required in layout configuration");
    }
    const state2 = getState();
    if (!state2) throw new Error("Bank state must be registered before commissioning");
    if (!stateMatchesLayout(state2)) throw Error("This bank uses an older template. Place and register the remodeled bank before commissioning; the old building is not automatically changed.");
    const dim = world13.getDimension(state2.dimension);
    if (!activeEngine) throw new Error("Commission blocked: economy engine unavailable");
    if (layout.structureHash === BANK_SETUP_TEMPLATE_SHA256 && !organizedBankSetupReady(state2)) throw Error("Use Finish Bank Setup to verify all40numbered bays before commissioning this bank. Existing storage is not replaced by the legacy builder.");
    for (let i = 0; layout.layoutVersion !== 2 && i < 80; i++) {
      const pos = { x: state2.origin.x + 1 + i % 16 * 2, y: state2.origin.y - 3, z: state2.origin.z + 1 + Math.floor(i / 16) * 2 };
      const block = dim.getBlock(pos);
      if (!block || block.isLiquid) throw new Error(`Vault preflight unavailable at ${JSON.stringify(pos)}`);
      if (block.typeId === "minecraft:barrel") {
        const container2 = block.getComponent("minecraft:inventory")?.container;
        if (!container2 || container2.size !== 27 || container2.emptySlotsCount !== 27) throw new Error("Vault preflight requires empty intact barrels");
      } else if (!block.isAir) throw new Error("Vault preflight requires prepared air space; no automatic excavation");
    }
    let applyRetailOverlay = () => {
    };
    if (layout.overlay && layout.overlay.length > 0 && !organizedBankSetupReady(state2)) {
      const ownershipKey = `bedrock_econ:retail_owner_${state2.origin.x}_${state2.origin.y}_${state2.origin.z}`;
      const ownershipFingerprint = `${state2.dimension}:${layout.structureHash}:${JSON.stringify(layout.overlay)}`;
      const isOwned = world13.getDynamicProperty(ownershipKey) === ownershipFingerprint;
      const permutations = layout.overlay.map((entry) => BlockPermutation5.resolve(entry.typeId, entry.states));
      for (const entry of layout.overlay) {
        if (entry.typeId !== "minecraft:wall_sign") continue;
        const facing = entry.states?.facing_direction;
        const direction = facing === 2 ? { x: 0, z: 1 } : facing === 3 ? { x: 0, z: -1 } : facing === 4 ? { x: 1, z: 0 } : facing === 5 ? { x: -1, z: 0 } : void 0;
        if (!direction) throw new Error("Retail sign facing is invalid");
        const support = dim.getBlock({ x: state2.origin.x + entry.x + direction.x, y: state2.origin.y + entry.y, z: state2.origin.z + entry.z + direction.z });
        if (!support?.isSolid) throw new Error("Retail sign backing is missing or altered");
      }
      for (const entry of layout.overlay) {
        const wx = state2.origin.x + entry.x;
        const wy = state2.origin.y + entry.y;
        const wz = state2.origin.z + entry.z;
        const block = dim.getBlock({ x: wx, y: wy, z: wz });
        if (!block) throw new Error(`Retail overlay block at (${wx}, ${wy}, ${wz}) unloaded`);
        if (isOwned) {
          if (block.typeId !== entry.typeId) {
            throw new Error(`Owned retail stall altered: expected ${entry.typeId} at (${wx}, ${wy}, ${wz}) but found ${block.typeId}`);
          }
          if (entry.typeId.includes("shulker_box")) {
            const inv = block.getComponent("minecraft:inventory");
            if (!inv?.container || inv.container.size !== 27) {
              throw new Error(`Owned retail container at (${wx}, ${wy}, ${wz}) corrupted`);
            }
            if (inv.container.emptySlotsCount !== 27) {
              throw new Error(`Owned retail container at (${wx}, ${wy}, ${wz}) not empty; manual evacuation required`);
            }
          }
        } else {
          if (!block.isAir) {
            throw new Error(`Retail overlay position obstructed by non-air block ${block.typeId} at (${wx}, ${wy}, ${wz}). Refusing automatic adoption/excavation`);
          }
        }
      }
      applyRetailOverlay = () => {
        if (!isOwned) {
          for (const [index3, entry] of (layout.overlay ?? []).entries()) {
            const wx = state2.origin.x + entry.x;
            const wy = state2.origin.y + entry.y;
            const wz = state2.origin.z + entry.z;
            const block = dim.getBlock({ x: wx, y: wy, z: wz });
            block.setPermutation(permutations[index3]);
            if (entry.typeId.includes("shulker_box")) {
              const inv = block.getComponent("minecraft:inventory");
              if (!inv?.container || inv.container.size !== 27) {
                throw new Error(`Placed retail shulker at (${wx}, ${wy}, ${wz}) missing valid 27-slot container`);
              }
            }
          }
          world13.setDynamicProperty(ownershipKey, ownershipFingerprint);
        }
      };
    }
    if (layout.layoutVersion === 2) preflightStorageConstruction(state2, layout.storagePairs ?? []);
    if (layout.layoutVersion === 2) {
      const min = { x: state2.bounds.min.x - 12, y: Math.max(-64, state2.bounds.min.y - 12), z: state2.bounds.min.z - 12 };
      const max = { x: state2.bounds.max.x + 12, y: Math.min(319, state2.bounds.max.y + 12), z: state2.bounds.max.z + 12 };
      const types = ["minecraft:hopper", "minecraft:piston", "minecraft:sticky_piston", "minecraft:rail", "minecraft:golden_rail", "minecraft:detector_rail", "minecraft:activator_rail"];
      for (let x = min.x; x <= max.x; x += 16) for (let y = min.y; y <= max.y; y += 16) for (let z = min.z; z <= max.z; z += 16) {
        const hazards = dim.getBlocks(new BlockVolume2({ x, y, z }, { x: Math.min(x + 15, max.x), y: Math.min(y + 15, max.y), z: Math.min(z + 15, max.z) }), { includeTypes: types }, false);
        if (hazards.getCapacity() > 0) throw new Error("Remove extraction rails, hoppers and pistons within 12 blocks of the bank before commissioning.");
      }
      const carts = dim.getEntities({ type: "minecraft:hopper_minecart" }).some((entity) => entity.typeId === "minecraft:hopper_minecart" && entity.location.x >= min.x && entity.location.x <= max.x && entity.location.y >= min.y && entity.location.y <= max.y && entity.location.z >= min.z && entity.location.z <= max.z);
      if (carts) throw new Error("Remove extraction hopper minecarts within 12 blocks of the bank before commissioning.");
    }
    if (layout.layoutVersion === 2 && !bankProtectionReady(state2, layout)) {
      requestBankProtection(state2, true, layout);
      system9.runTimeout(() => {
        try {
          if (!bankProtectionReady(state2, layout)) throw new Error("Land Claim and Grave protection must both acknowledge this bank. Check overlapping claims and addon logs.");
          const status = commission(player, claimConfirmed);
          if (status === "ready" && player.isValid) player.sendMessage("\xA7a[Central Bank] Protection verified; the bank is open.");
        } catch (error) {
          if (player.isValid) player.sendMessage(`\xA7cBank remains closed: ${String(error)}`);
        }
      }, 20);
      return "preparing";
    }
    if (layout.layoutVersion === 2) applyRetailOverlay();
    if (layout.layoutVersion === 2 && !storageReady(state2, layout.storagePairs)) {
      throw new Error("Place and link all twenty upstairs storage columns with the storage setup tool before commissioning. Each needs three market double chests and one Special Requests double chest.");
    }
    if (layout.layoutVersion !== 2) applyRetailOverlay();
    for (let i = 0; layout.layoutVersion !== 2 && i < 80; i++) {
      const bx = state2.origin.x + 1 + i % 16 * 2;
      const by = state2.origin.y - 3;
      const bz = state2.origin.z + 1 + Math.floor(i / 16) * 2;
      const block = dim.getBlock({ x: bx, y: by, z: bz });
      if (!block) throw new Error(`Vault block at (${bx}, ${by}, ${bz}) unloaded`);
      if (block.typeId === "minecraft:barrel") {
        const inv = block.getComponent("minecraft:inventory");
        if (!inv?.container || inv.container.size !== 27) {
          throw new Error(`Vault barrel ${i} does not have a 27-slot container`);
        }
        if (inv.container.emptySlotsCount !== 27) {
          throw new Error(`Vault barrel ${i} at (${bx}, ${by}, ${bz}) is not empty; existing stock overwrites prohibited`);
        }
      } else if (block.isAir) {
        block.setPermutation(BlockPermutation5.resolve("minecraft:barrel"));
        const inv = block.getComponent("minecraft:inventory");
        if (!inv?.container || inv.container.size !== 27) {
          throw new Error(`Constructed vault barrel ${i} missing valid 27-slot container`);
        }
      } else {
        throw new Error(
          `Vault position ${i} obstructed by non-air block ${block.typeId} at (${bx}, ${by}, ${bz}). Manual vault preparation required: clear terrain before commissioning (automatic excavation disabled).`
        );
      }
    }
    if (activeEngine) {
      const res = activeEngine.commissionBank(
        player.name,
        state2.origin,
        state2.bounds,
        layout.structureHash,
        state2.dimension
      );
      if (!res.ok) {
        throw new Error(`Core commissionBank failed: ${res.error.message}`);
      }
    }
    world13.setDynamicProperty("bedrock_econ:commissioned", true);
    world13.setDynamicProperty("bedrock_econ:maintenance_mode", false);
    refreshDisplays();
    return "ready";
  }
  function protectedManualEditCell(state2, point) {
    if (getActiveLayout().layoutVersion !== 2) return false;
    const same2 = (p) => p.x === point.x && p.y === point.y && p.z === point.z;
    if (readColumnSetup(state2).columns.some((column) => column.units.some((unit) => [unit.a, unit.b].some(same2)))) return true;
    if (state2.structureHash === BANK_SETUP_TEMPLATE_SHA256) {
      const slots = storefrontSlots(state2);
      if (storefrontBindings(state2).some((binding) => {
        const slot = slots.find((slot2) => slot2.slotId === binding.slotId);
        return [slot.counter, slot.shelf].some(same2);
      })) return true;
      const registry = readStorageRegistry(state2, getActiveLayout().storagePairs);
      if (registry && new WorldStoragePort().loadShard(`shelf_workspace_${registry.bankId}`) !== null) {
        const absolute3 = (p) => ({ x: p.x + state2.origin.x, y: p.y + state2.origin.y, z: p.z + state2.origin.z });
        if ([SHELF_WORKSPACE.shelf, SHELF_WORKSPACE.input, { ...SHELF_WORKSPACE.shelf, y: SHELF_WORKSPACE.shelf.y - 1 }].map(absolute3).some(same2)) return true;
      }
    }
    return false;
  }
  function getEscrowContainer(barrelIndex) {
    if (getActiveLayout().layoutVersion === 2) {
      const state3 = getState();
      if (!state3) return void 0;
      const reg = readStorageRegistry(state3, getActiveLayout().storagePairs);
      const unit = reg?.units[barrelIndex];
      return reg && unit ? pairContainer(reg, unit) : void 0;
    }
    if (barrelIndex < 0 || barrelIndex >= 80) return void 0;
    const state2 = getState();
    if (!state2) return void 0;
    const dim = world13.getDimension(state2.dimension);
    const bx = state2.origin.x + 1 + barrelIndex % 16 * 2;
    const by = state2.origin.y - 3;
    const bz = state2.origin.z + 1 + Math.floor(barrelIndex / 16) * 2;
    const block = dim.getBlock({ x: bx, y: by, z: bz });
    if (!block || block.typeId !== "minecraft:barrel") return void 0;
    const inv = block.getComponent("minecraft:inventory");
    return inv?.container;
  }
  function updateLeaderboardCache(force = false) {
    const now2 = Date.now();
    if (!force && now2 - lastLeaderboardUpdate < 5e3) return;
    if (!activeEngine) return;
    lastLeaderboardUpdate = now2;
    try {
      const top = activeEngine.getHologramTopAccounts();
      const diag = activeEngine.getDiagnostics();
      const lines = [
        "\xA76\xA7lCentral Bank Status\xA7r",
        `\xA77Circulation: \xA7e${diag.totalCoins ?? 0} \xA77| Reserve: \xA7b${diag.reserveDiamonds ?? 0} \xA7r`
      ];
      if (!top || top.length === 0) {
        lines.push("\xA77No accounts registered\xA7r");
      } else {
        lines.push("\xA7e-- Top Accounts --\xA7r");
        for (const a of top.slice(0, 3)) {
          lines.push(`\xA7e#${a.rank} \xA7f${a.displayName}\xA7r: \xA7a${a.coins} coins\xA7r`);
        }
      }
      cachedLeaderboardText = lines.join("\n");
    } catch {
    }
  }
  function reconcileEntitiesAndDisplays() {
    let state2;
    try {
      state2 = getState();
    } catch {
      return;
    }
    if (!state2 || !stateMatchesLayout(state2)) return;
    let dim;
    try {
      dim = world13.getDimension(state2.dimension);
    } catch {
      return;
    }
    if (!dim) return;
    updateLeaderboardCache();
    const layout = getActiveLayout();
    for (const spec of layout.shulkers) {
      if (!spec.sign) continue;
      const block = dim.getBlock({ x: state2.origin.x + spec.sign.x, y: state2.origin.y + spec.sign.y, z: state2.origin.z + spec.sign.z });
      if (!block) continue;
      const sign = block.getComponent("minecraft:sign");
      if (!sign) continue;
      sign.setText("");
      sign.setWaxed(true);
    }
    if (state2.structureHash === layout.structureHash) {
      try {
        removeBankSigns(dim, state2.origin);
      } catch {
      }
    }
    const centroid = {
      x: state2.origin.x + layout.centroidOffset.x,
      y: state2.origin.y,
      z: state2.origin.z + layout.centroidOffset.z
    };
    let nearbyEntities = [];
    try {
      nearbyEntities = dim.getEntities({ location: centroid, maxDistance: 48 });
    } catch {
      return;
    }
    for (let i = 0; i < layout.tellers.length; i++) {
      const tellerSpec = layout.tellers[i];
      const targetLoc = {
        x: state2.origin.x + tellerSpec.x,
        y: state2.origin.y + tellerSpec.y,
        z: state2.origin.z + tellerSpec.z
      };
      const blockCheck = dim.getBlock({
        x: Math.floor(targetLoc.x),
        y: Math.floor(targetLoc.y),
        z: Math.floor(targetLoc.z)
      });
      if (!blockCheck) continue;
      const matching = nearbyEntities.filter(
        (e) => e.isValid && e.typeId === tellerSpec.typeId && e.hasTag("economy:bank") && (layout.enforceStateBinding ? e.hasTag(`economy:teller_slot_${i}`) : Math.abs(e.location.x - targetLoc.x) <= 2.5 && Math.abs(e.location.z - targetLoc.z) <= 2.5)
      );
      if (matching.length === 0) {
        try {
          const spawned = dim.spawnEntity(tellerSpec.typeId, targetLoc);
          spawned.addTag("economy:bank");
          spawned.addTag("economy:teller");
          spawned.addTag(`economy:teller_slot_${i}`);
          spawned.nameTag = "";
        } catch {
        }
      } else {
        const primary = matching[0];
        const distSq = (primary.location.x - targetLoc.x) ** 2 + (primary.location.y - targetLoc.y) ** 2 + (primary.location.z - targetLoc.z) ** 2;
        if (distSq > 0.05) {
          try {
            primary.teleport(targetLoc);
          } catch {
          }
        }
        if (primary.nameTag !== "") {
          primary.nameTag = "";
        }
        for (let j = 1; j < matching.length; j++) {
          try {
            matching[j].remove();
          } catch {
          }
        }
      }
    }
    for (let i = 0; i < layout.displays.length; i++) {
      const dispSpec = layout.displays[i];
      const targetLoc = {
        x: state2.origin.x + dispSpec.x,
        y: state2.origin.y + dispSpec.y,
        z: state2.origin.z + dispSpec.z
      };
      const blockCheck = dim.getBlock({
        x: Math.floor(targetLoc.x),
        y: Math.floor(targetLoc.y),
        z: Math.floor(targetLoc.z)
      });
      if (!blockCheck) continue;
      const matching = nearbyEntities.filter(
        (e) => e.isValid && e.typeId === dispSpec.typeId && e.hasTag("economy:bank") && Math.abs(e.location.x - targetLoc.x) <= 2.5 && Math.abs(e.location.z - targetLoc.z) <= 2.5
      );
      if (matching.length === 0) {
        try {
          const spawned = dim.spawnEntity(dispSpec.typeId, targetLoc);
          spawned.addTag("economy:bank");
          spawned.addTag("economy:display");
          spawned.nameTag = cachedLeaderboardText;
        } catch {
        }
      } else {
        const primary = matching[0];
        primary.nameTag = cachedLeaderboardText;
        const distSq = (primary.location.x - targetLoc.x) ** 2 + (primary.location.y - targetLoc.y) ** 2 + (primary.location.z - targetLoc.z) ** 2;
        if (distSq > 0.05) {
          try {
            primary.teleport(targetLoc);
          } catch {
          }
        }
        for (let j = 1; j < matching.length; j++) {
          try {
            matching[j].remove();
          } catch {
          }
        }
      }
    }
  }
  function refreshDisplays() {
    updateLeaderboardCache(true);
    reconcileEntitiesAndDisplays();
  }
  function setEngine(engine2) {
    activeEngine = engine2;
  }
  function installProtection() {
    installBankProtectionBridge();
    system9.afterEvents.scriptEventReceive.subscribe((event) => {
      if (!["economy:bank_runtime_audit", "economy:bank_service_repair"].includes(event.id) || event.sourceType !== ScriptEventSource4.Server || event.sourceEntity || event.sourceBlock) return;
      system9.run(() => {
        try {
          const state2 = getState(), layout = getActiveLayout();
          if (event.id === "economy:bank_service_repair") {
            if (!state2 || !stateMatchesLayout(state2) || !activeEngine?.getBankCommission()?.commissioned) throw Error("Repair requires the matching already-commissioned bank");
            requestBankProtection(state2, true, layout);
          }
          const dim = state2 ? world13.getDimension(state2.dimension) : void 0;
          console.warn(`[BANK_RUNTIME_AUDIT] ${JSON.stringify({ stateHash: state2?.structureHash, layoutHash: layout.structureHash, stateMatches: state2 ? stateMatchesLayout(state2) : false, rawCommissioned: world13.getDynamicProperty("bedrock_econ:commissioned"), rawMaintenance: world13.getDynamicProperty("bedrock_econ:maintenance_mode"), effectiveMaintenance: isMaintenance(), coreCommission: activeEngine?.getBankCommission(), protectionReady: state2 ? bankProtectionReady(state2, layout) : false, storageReady: state2 ? storageReady(state2, layout.storagePairs) : false, storageRegistry: world13.getDynamicProperty("bedrock_econ:bank_storage_registry") !== void 0, tellers: dim?.getEntities({ type: "economy:teller", tags: ["economy:bank"] }).map((e) => ({ location: e.location, authorized: isTeller(e) })), players: world13.getAllPlayers().map((p) => ({ operator: isOperator(p), location: p.location, canMutate: canMutate(p), canUseTeller: canUseTeller(p) })), screens: world13.primitiveShapesManager.getShapes().map((s) => ({ location: s.location, visibleTo: s.visibleTo.length, defaultVisibleToAll: s.defaultVisibleToAll, color: s.color })) })}`);
        } catch (error) {
          console.warn(`[BANK_RUNTIME_AUDIT] ${String(error)}`);
        }
      });
    });
    system9.afterEvents.scriptEventReceive.subscribe((event) => {
      if (event.id !== "economy:bank_presentation_upgrade" || event.sourceType !== ScriptEventSource4.Server || event.sourceEntity || event.sourceBlock) return;
      system9.run(() => {
        try {
          const state2 = getState(), layout = getActiveLayout();
          if (!state2 || !layout.structureHash) throw Error("Bank registration missing");
          const next = updateBankPresentation(state2, layout.structureHash, world13.getDimension(state2.dimension));
          refreshDisplays();
          requestBankProtection(next, false, layout);
          console.warn(`[BANK_PRESENTATION] ${JSON.stringify({ status: "PASS", origin: next.origin, customerChairWorldZ: next.origin.z + 17, structureHash: next.structureHash })}`);
        } catch (error) {
          console.warn(`[BANK_PRESENTATION] ${JSON.stringify({ status: "REFUSED", error: String(error) })}`);
        }
      });
    });
    system9.runInterval(() => {
      try {
        const state2 = getState();
        if (!state2 || getActiveLayout().layoutVersion !== 2) return;
        const landing = { x: state2.origin.x + 16.5, y: state2.origin.y + 2, z: state2.origin.z + 15.5 };
        const dim = world13.getDimension(state2.dimension);
        for (const player of world13.getAllPlayers()) {
          if (isOperator(player) || player.dimension.id !== state2.dimension) continue;
          const p = player.location;
          if (p.x < state2.bounds.min.x || p.x > state2.bounds.max.x + 1 || p.z < state2.bounds.min.z || p.z > state2.bounds.max.z + 1) continue;
          const zone = classifyBankZone(p, state2, getActiveLayout().staffMinY);
          if (zone === "public_concourse" || zone === "outside") continue;
          const feet = dim.getBlock(landing), head = dim.getBlock({ ...landing, y: landing.y + 1 }), floor = dim.getBlock({ ...landing, y: landing.y - 1 });
          if (feet?.isAir && head?.isAir && floor?.isSolid) {
            player.teleport(landing, { dimension: dim });
            if (zone === "staff_storage") {
              player.sendMessage("\xA7eBank storage is staff-only. Manage stock at your stall downstairs.");
            } else {
              player.sendMessage("\xA7eBank counter and staff areas are restricted. Please remain in the lobby.");
            }
          } else {
            world13.setDynamicProperty("bedrock_econ:maintenance_mode", true);
          }
        }
      } catch (error) {
        console.warn(`[Central Bank] Access guard: ${String(error)}`);
      }
    }, 1);
    if (reconciliationIntervalId === void 0) {
      reconciliationIntervalId = system9.runInterval(() => {
        try {
          reconcileEntitiesAndDisplays();
          const state2 = getState();
          if (state2 && getActiveLayout().layoutVersion === 2) requestBankProtection(state2, false, getActiveLayout());
        } catch {
        }
      }, 600);
    }
    world13.beforeEvents.playerBreakBlock.subscribe((event) => {
      if (isOperator(event.player)) return;
      let state2;
      try {
        state2 = getState();
      } catch {
        event.cancel = true;
        return;
      }
      if (!state2 || event.block.dimension.id !== state2.dimension) return;
      const { x, y, z } = event.block.location;
      try {
        if (protectedManualEditCell(state2, { x, y, z })) {
          event.cancel = true;
          return;
        }
      } catch {
        event.cancel = true;
        return;
      }
      let reg;
      try {
        reg = getActiveLayout().layoutVersion === 2 ? readStorageRegistry(state2, getActiveLayout().storagePairs) : void 0;
      } catch (_) {
        event.cancel = true;
        return;
      }
      if (reg?.units.some((u) => [u.a, u.b].some((p) => p.x + state2.origin.x === x && p.y + state2.origin.y === y && p.z + state2.origin.z === z))) {
        event.cancel = true;
        system9.run(() => showScreenNotice(event.player, "\xA7cYou cannot destroy blocks in Central Bank.\xA7r"));
        return;
      }
      if (x >= state2.bounds.min.x && x <= state2.bounds.max.x && y >= state2.bounds.min.y && y <= state2.bounds.max.y && z >= state2.bounds.min.z && z <= state2.bounds.max.z) {
        if (isOperator(event.player) && event.player.hasTag?.("economy:bank_demolition") === true && isMaintenance()) {
          try {
            const inventory = event.block.getComponent("minecraft:inventory");
            if (!inventory || inventory.container && inventory.container.emptySlotsCount === inventory.container.size) return;
          } catch {
          }
        }
        event.cancel = true;
        system9.run(() => showScreenNotice(event.player, "\xA7cYou cannot destroy blocks in Central Bank.\xA7r"));
      }
    });
    world13.beforeEvents.playerPlaceBlock.subscribe((event) => {
      if (isOperator(event.player)) return;
      let state2;
      try {
        state2 = getState();
      } catch {
        event.cancel = true;
        return;
      }
      if (!state2 || event.block.dimension.id !== state2.dimension) return;
      const offsets = {
        Up: { x: 0, y: 1, z: 0 },
        Down: { x: 0, y: -1, z: 0 },
        East: { x: 1, y: 0, z: 0 },
        West: { x: -1, y: 0, z: 0 },
        South: { x: 0, y: 0, z: 1 },
        North: { x: 0, y: 0, z: -1 }
      };
      const delta = offsets[event.face];
      const origin = event.block.location;
      const target = delta ? { x: origin.x + delta.x, y: origin.y + delta.y, z: origin.z + delta.z } : origin;
      try {
        if (protectedManualEditCell(state2, target)) {
          event.cancel = true;
          return;
        }
      } catch {
        event.cancel = true;
        return;
      }
      if (delta && isMaintenance() && allowsBankFixturePlacement(state2, event.player, target, event.permutationToPlace.type.id)) return;
      const inside = (point) => point.x >= state2.bounds.min.x && point.x <= state2.bounds.max.x && point.y >= state2.bounds.min.y && point.y <= state2.bounds.max.y && point.z >= state2.bounds.min.z && point.z <= state2.bounds.max.z;
      if (inside(target) && isOperator(event.player) && event.player.hasTag?.("economy:bank_demolition") === true && isMaintenance() && !isExtractionHazard(event.permutationToPlace.type.id) && !isDestructiveItem(event.permutationToPlace.type.id)) return;
      if (inside(origin) || inside(target)) event.cancel = true;
      if ((inside(origin) || inside(target)) && /hopper|piston|chest|barrel/.test(event.permutationToPlace.type.id)) event.cancel = true;
      if (getActiveLayout().layoutVersion === 2 && /hopper|piston|rail/.test(event.permutationToPlace.type.id) && target.x >= state2.bounds.min.x - 12 && target.x <= state2.bounds.max.x + 12 && target.z >= state2.bounds.min.z - 12 && target.z <= state2.bounds.max.z + 12 && target.y >= state2.bounds.min.y - 12 && target.y <= state2.bounds.max.y + 12) event.cancel = true;
    });
    world13.beforeEvents.explosion.subscribe((event) => {
      let state2;
      try {
        state2 = getState();
      } catch {
        event.cancel = true;
        return;
      }
      if (!state2 || event.dimension.id !== state2.dimension) return;
      const min = state2.bounds.min;
      const max = state2.bounds.max;
      const insideBank = (b) => b.x >= min.x && b.x <= max.x && b.y >= min.y && b.y <= max.y && b.z >= min.z && b.z <= max.z;
      const impacted = event.getImpactedBlocks ? event.getImpactedBlocks() : [];
      const hasInside = impacted.some(insideBank);
      if (!hasInside) return;
      if (typeof event.setImpactedBlocks === "function") {
        const allowed = impacted.filter((b) => !insideBank(b));
        event.setImpactedBlocks(allowed);
      } else {
        event.cancel = true;
      }
    });
    const cancelRestrictedItem = (player, itemStack, targetBlock) => {
      if (!itemStack?.typeId) return false;
      let state2;
      try {
        state2 = getState();
      } catch {
        return true;
      }
      if (!state2 || player.dimension.id !== state2.dimension) return false;
      const pLoc = player.location;
      const inBank = isInsideBank(pLoc, state2, true) || targetBlock !== void 0 && isInsideBank(targetBlock.location, state2);
      if (!inBank) return false;
      const typeId = itemStack.typeId;
      if (isMovementItem(typeId)) {
        if (!isOperator(player)) return true;
      }
      if (isDestructiveItem(typeId) || isExtractionHazard(typeId)) return true;
      return false;
    };
    world13.beforeEvents.playerInteractWithBlock.subscribe((event) => {
      let state2;
      try {
        state2 = getState();
      } catch {
        event.cancel = true;
        return;
      }
      try {
        if (!state2 || event.block.dimension.id !== state2.dimension) return;
        const { x, y, z } = event.block.location;
        const inBank = x >= state2.bounds.min.x && x <= state2.bounds.max.x && y >= state2.bounds.min.y && y <= state2.bounds.max.y && z >= state2.bounds.min.z && z <= state2.bounds.max.z;
        if (inBank && event.block.typeId === "minecraft:hopper") {
          event.cancel = true;
          return;
        }
        if (getActiveLayout().layoutVersion === 2 && event.itemStack?.typeId === "minecraft:hopper_minecart" && x >= state2.bounds.min.x - 12 && x <= state2.bounds.max.x + 12 && y >= state2.bounds.min.y - 12 && y <= state2.bounds.max.y + 12 && z >= state2.bounds.min.z - 12 && z <= state2.bounds.max.z + 12) {
          event.cancel = true;
          return;
        }
        if (event.itemStack && cancelRestrictedItem(event.player, event.itemStack, event.block)) {
          event.cancel = true;
          event.player?.sendMessage?.("\xA7cUse of this item is prohibited inside the bank.");
          return;
        }
        if (!inBank) {
          return;
        }
        if (event.block.typeId === "minecraft:birch_shelf") {
          event.cancel = true;
          return;
        }
        if (isOperator(event.player)) return;
        const layout = getActiveLayout();
        const isOp = isOperator(event.player);
        const maint = isMaintenance();
        if (layout.layoutVersion === 2 && y >= state2.origin.y + (layout.staffMinY ?? 6)) {
          if (!maint || !isOp) {
            event.cancel = true;
            return;
          }
        }
        if (y >= state2.bounds.min.y && y <= state2.origin.y - 1) {
          if (!maint || !isOp) {
            event.cancel = true;
            return;
          }
        }
        if (!isOp) {
          if (layout.layoutVersion === 2 && z - state2.origin.z < 14) {
            event.cancel = true;
            return;
          }
          const stall2 = stallAt(event.block);
          const term2 = isTerminal(event.block);
          if (stall2 || term2) {
            event.cancel = true;
            return;
          }
          if (layout.layoutVersion === 2 && z - state2.origin.z >= 14 && ["minecraft:cartography_table", "minecraft:frame", "minecraft:glow_frame", "minecraft:lectern"].includes(event.block.typeId)) {
            return;
          }
          event.cancel = true;
          return;
        }
        const stall = stallAt(event.block);
        const term = isTerminal(event.block);
        const inv = event.block.getComponent("minecraft:inventory");
        if (stall || term || inv) {
          if (!maint) {
            event.cancel = true;
            return;
          }
        }
      } catch {
        event.cancel = true;
      }
    });
    world13.beforeEvents.playerInteractWithEntity.subscribe((event) => {
      try {
        const state3 = getState();
        if (state3 && ["minecraft:hopper_minecart", "economy:display_extractor"].includes(event.target.typeId) && event.target.dimension.id === state3.dimension && isInsideBank(event.target.location, state3, true)) {
          event.cancel = true;
          return;
        }
      } catch {
        event.cancel = true;
        return;
      }
      if (isOperator(event.player)) return;
      let state2;
      try {
        state2 = getState();
      } catch {
        event.cancel = true;
        return;
      }
      try {
        if (!state2 || event.target.dimension.id !== state2.dimension) return;
        const targetLoc = event.target.location;
        if (!isInsideBank(targetLoc, state2, true)) return;
        if (event.target.typeId === "economy:display" || event.target.hasTag("economy:display") || isTeller(event.target)) {
          event.cancel = true;
          return;
        }
        if (["minecraft:frame", "minecraft:glow_frame", "minecraft:item_frame"].includes(event.target.typeId) && targetLoc.z - state2.origin.z >= 14) {
          return;
        }
        if (!isOperator(event.player)) {
          event.cancel = true;
        }
      } catch {
        event.cancel = true;
      }
    });
    world13.beforeEvents.entityHurt.subscribe((event) => {
      let state2;
      try {
        state2 = getState();
      } catch {
        return;
      }
      try {
        if (!state2 || event.hurtEntity.dimension.id !== state2.dimension) return;
        if (event.hurtEntity.hasTag("economy:bank") || event.hurtEntity.typeId === "economy:display" || isTeller(event.hurtEntity)) {
          event.cancel = true;
        }
      } catch {
        try {
          if (state2 && event.hurtEntity && isInsideBank(event.hurtEntity.location, state2, true)) {
            event.cancel = true;
          }
        } catch {
        }
      }
    });
    const beforeEventsObj = world13.beforeEvents;
    if (beforeEventsObj.itemUse) {
      beforeEventsObj.itemUse.subscribe((event) => {
        try {
          if (cancelRestrictedItem(event.source, event.itemStack)) {
            event.cancel = true;
            event.source?.sendMessage?.("\xA7cUse of this item is prohibited inside the bank.");
          }
        } catch {
        }
      });
    }
    if (beforeEventsObj.itemUseOn) {
      beforeEventsObj.itemUseOn.subscribe((event) => {
        try {
          if (cancelRestrictedItem(event.source, event.itemStack, event.block)) {
            event.cancel = true;
            event.source?.sendMessage?.("\xA7cUse of this item is prohibited inside the bank.");
          }
        } catch {
        }
      });
    }
  }
  return {
    getState,
    isMaintenance,
    setMaintenance,
    canMutate,
    canUseTeller,
    stallAt,
    isTerminal,
    isTeller,
    cardAllowed,
    previewPlacement,
    place,
    register,
    commission,
    refreshDisplays,
    setEngine,
    installProtection,
    getEscrowContainer
  };
}

// source/server-addons/economy/src/runtime/platform.ts
function createPlatform() {
  const storage = new WorldStoragePort();
  const bank = createBankRuntime();
  const inventory = new ListingGuardedInventory();
  const escrow = new BankChestEscrow(storage, () => bank.getState(), BANK_LAYOUT.storagePairs, (account3) => inventory.deliveryTarget(account3));
  const engine2 = new EconomyEngine(storage, escrow, inventory, { ...DEFAULT_ECONOMY_CONFIG, storageBackend: "cow" });
  const initResult = engine2.initialize();
  if (!initResult.ok) {
    throw new Error(`EconomyEngine failed to initialize: ${initResult.error.message}`);
  }
  const services = new PlayerServices(new FinancialGateway(engine2), new NativeColumnWitness());
  const restock = new AutomaticRestock(services.gateway, new NativeRestockCustody(escrow, inventory), () => platform?.isNativeCatalogQualified?.() === true);
  const requests = new SpecialRequests(
    services.gateway,
    services,
    new NativeRequestCustody(services, () => requests.all()),
    (id2, error) => console.warn(`[Special Requests expiry] ${id2}: ${String(error)}`)
  );
  const wealthContributionAdapter = { getOwnFundedRequestHolds: (accountId) => requests.heldRewards(accountId) };
  let platform;
  engine2.installCatalogQualification(() => platform?.isNativeCatalogQualified?.() === true && !bank.isMaintenance() && services.gateway.ready);
  const shelfDisplays = new NativeShelfDisplays(storage, escrow, (stallId) => {
    const state2 = bank.getState();
    if (!state2) throw Error("Bank registration is unavailable");
    const registry = readStorageRegistry(state2, BANK_LAYOUT.storagePairs), binding = storefrontBindings(state2).find((binding2) => binding2.stallId === stallId), slot = binding && storefrontSlots(state2).find((slot2) => slot2.slotId === binding.slotId);
    if (!registry || registry.phase !== "READY" || !binding || !slot) throw Error("Link this storefront to its numbered storage bay first");
    const stall = engine2.getLedger().stalls.get(stallId);
    if (stall && engine2.isAccountFenced(stall.ownerAccountId)) throw Error("Resolve the owner account recovery before moving display custody");
    if (state2.structureHash !== SHELF_WORKSPACE.templateSha256) throw Error("The private shelf workspace needs the reviewed bank template");
    const absolute3 = (point) => ({ x: state2.origin.x + point.x, y: state2.origin.y + point.y, z: state2.origin.z + point.z });
    return { bankId: registry.bankId, bank: state2, owner: stall?.ownerAccountId ?? "", active: stall?.status === "ACTIVE", tier: stall?.tier ?? 5, stallId, binding, slot, workspace: { shelf: absolute3(SHELF_WORKSPACE.shelf), input: absolute3(SHELF_WORKSPACE.input) } };
  }, () => platform?.isNativeShelfDisplayQualified?.() === true && !bank.isMaintenance() && engine2.getBankCommission()?.commissioned === true && services.gateway.ready, (player) => account2(player));
  const listingShelves = new ListingShelves(storage, engine2, shelfDisplays, escrow, () => platform?.isNativeShelfDisplayQualified?.() === true && platform?.isNativeCatalogQualified?.() === true && !bank.isMaintenance() && services.gateway.ready);
  engine2.installStallCustodyGuard((stall) => {
    try {
      const state2 = bank.getState();
      if (!state2) return false;
      if (!storefrontBindings(state2).some((binding) => binding.stallId === stall)) return escrow.stockReady(stall);
      return listingShelves.ready(stall);
    } catch {
      return false;
    }
  });
  let shelfTickBusy = false;
  system10.runInterval(() => {
    if (shelfTickBusy || platform?.isNativeShelfDisplayQualified?.() !== true || platform?.isNativeCatalogQualified?.() !== true || bank.isMaintenance() || !services.gateway.ready) return;
    shelfTickBusy = true;
    void (async () => {
      try {
        const state2 = bank.getState();
        if (!state2) return;
        const linked = new Set(storefrontBindings(state2).map((binding) => binding.stallId));
        for (const stall of engine2.getLedger().stalls.values()) {
          if (stall.status !== "ACTIVE" || !linked.has(stall.stallId) || !world14.getAllPlayers().some((player) => player.isValid && player.dimension.id === stall.location.dimension && Math.hypot(player.location.x - stall.location.x, player.location.z - stall.location.z) < 32)) continue;
          try {
            await listingShelves.refresh(stall.stallId);
          } catch (error) {
            console.warn(`[Listing shelf ${stall.stallId}] ${String(error)}`);
          }
        }
      } finally {
        shelfTickBusy = false;
      }
    })();
  }, 20);
  bank.setEngine(engine2);
  bank.installProtection();
  system10.runInterval(() => engine2.collectStorageGarbage(), 20);
  system10.runInterval(() => {
    if (bank.isMaintenance() || !services.gateway.ready) return;
    try {
      requests.expire(Date.now());
    } catch (error) {
      console.warn(`[Special Requests expiry] ${String(error)}`);
    }
  }, 100);
  let restockCursor = 0;
  system10.runInterval(() => {
    if (bank.isMaintenance() || !services.gateway.ready) return;
    try {
      restock.recordCompletedSales(Date.now());
      const templates = restock.templates();
      for (let n = 0; n < Math.min(4, templates.length); n++) {
        const template = templates[restockCursor++ % templates.length], stockLot = engine2.getLedger().lots.get(template.currentLotId);
        if (shelfDisplays.isMoving(template.stallId) || !template.enabled || template.status !== "READY" || !stockLot || stockLot.catalog && stockLot.catalog.stock.length >= 16 || !restock.buffers().some((buffer) => buffer.stallId === template.stallId && buffer.owner === template.owner && buffer.status === "STORED" && buffer.count > 0)) continue;
        try {
          if (platform.listingShelves) void platform.listingShelves.withStockReady(template.stallId, () => {
            if (bank.isMaintenance() || !services.gateway.ready) throw Error("Restock paused");
          }, () => restock.refill(template.id, Date.now())).catch((error) => console.warn(`[Restock shelf] ${String(error)}`));
          else restock.refill(template.id, Date.now());
        } catch (error) {
          console.warn(`[Restock ${template.id}] ${String(error)}`);
        }
      }
    } catch (error) {
      console.warn(`[Restock] ${String(error)}`);
    }
  }, 20);
  function generateUUID() {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = Math.random() * 16 | 0;
      const v = c === "x" ? r : r & 3 | 8;
      return v.toString(16);
    });
  }
  function account2(player) {
    const playerProp = player.getDynamicProperty("bedrock_econ:account_id");
    const worldProp = world14.getDynamicProperty(`bedrock_econ:player_binding:${player.id}`);
    if (playerProp && worldProp && playerProp !== worldProp) {
      throw new Error(`Identity conflict: player DP (${playerProp}) != world binding (${worldProp}) for player ${player.id}`);
    }
    let accountId = playerProp || worldProp;
    if (accountId) {
      const boundPlayerId = world14.getDynamicProperty(`bedrock_econ:account_binding:${accountId}`);
      if (boundPlayerId && boundPlayerId !== player.id) {
        throw new Error(`Conflicting cloned account binding: account ${accountId} is bound to player ${boundPlayerId}, not ${player.id}`);
      }
    } else {
      accountId = generateUUID();
    }
    if (playerProp !== accountId) {
      player.setDynamicProperty("bedrock_econ:account_id", accountId);
    }
    if (worldProp !== accountId) {
      world14.setDynamicProperty(`bedrock_econ:player_binding:${player.id}`, accountId);
    }
    const reverseBinding = world14.getDynamicProperty(`bedrock_econ:account_binding:${accountId}`);
    if (reverseBinding !== player.id) {
      world14.setDynamicProperty(`bedrock_econ:account_binding:${accountId}`, player.id);
    }
    const acc = engine2.getAccount(accountId);
    if (!acc) {
      engine2.getOrCreateAccount(accountId, player.name);
      engine2.commit();
    } else if (acc.displayName !== player.name) {
      const updateResult = engine2.updateDisplayName(accountId, player.name);
      if (updateResult.ok) {
        engine2.commit();
      }
    }
    return accountId;
  }
  function status() {
    const diag = engine2.getDiagnostics();
    const bankState = bank.getState();
    const comm = engine2.getBankCommission();
    return JSON.stringify({
      healthy: diag.healthy,
      invariantHolds: diag.invariantHolds,
      discrepancyCoins: diag.discrepancyCoins,
      commissioned: comm?.commissioned === true,
      registered: bankState !== void 0,
      maintenance: bank.isMaintenance(),
      totalAccounts: diag.totalAccounts,
      totalCoins: diag.totalCoins,
      reserveDiamonds: diag.reserveDiamonds,
      activeStalls: diag.activeStalls,
      activeLots: diag.activeLots,
      quarantineCount: diag.quarantineCount,
      pendingQuarantineCount: diag.pendingQuarantineCount,
      competitiveNativeProof: COMPETITIVE_NATIVE_PROOF_SHA256,
      bankSetupNativeProof: BANK_SETUP_NATIVE_PROOF_SHA256,
      currentGeneration: diag.currentGeneration,
      shardCount: diag.shardCount,
      warnings: diag.warnings,
      tick: system10.currentTick
    });
  }
  function marketStorageStatus(accountId) {
    try {
      const binding = services.binding(accountId);
      return binding ? escrow.hasFreeSlot(binding.stallId) ? "READY" : "FULL" : "UNAVAILABLE";
    } catch {
      return "UNAVAILABLE";
    }
  }
  platform = { isNativeArenaHeightMoveQualified, engine: engine2, inventory, account: account2, bank, status, isNativeHuntingCacheQualified, isNativeStaffReserveQualified, isNativePracticeQualified, isNativeShelfDisplayQualified, isNativeCatalogQualified, isNativeCompetitivePolicyQualified, services, requests, restock, shelfDisplays, listingShelves, canRelinkStorefront: (stall) => shelfDisplays.canRelink(stall), wealthContributionAdapter, marketStorageStatus, isNativeAuctionDeliveryQualified };
  return platform;
}

// source/reviews/competitive-survival-2026-10-28/policy_finance_service.ts
import { world as world16, ItemStack as ItemStack7 } from "@minecraft/server";

// source/server-addons/economy/src/core/combat_encounters.ts
function validateEncounter(value) {
  if (!value || !value.initiator || !value.defender || value.initiator === value.defender || !Number.isSafeInteger(value.initiatorLife) || value.initiatorLife < 1 || !Number.isSafeInteger(value.defenderLife) || value.defenderLife < 1 || !Number.isSafeInteger(value.startedAt) || value.startedAt < 0 || !Number.isSafeInteger(value.lastHitAt) || value.lastHitAt < value.startedAt) throw Error("Invalid combat encounter evidence");
  return value;
}

// source/server-addons/economy/src/core/combat_trophies.ts
var index2 = (owner) => `combat:trophies:${owner}`;
function validate2(record, key2, owner) {
  if (!record || record.key !== key2 || record.poster !== owner || !record.target || !record.hunter || !Number.isSafeInteger(record.streak) || record.streak < 0 || !Number.isSafeInteger(record.timestamp) || !["PENDING", "INTENT", "DELIVERED", "HELD"].includes(record.status)) throw Error("Invalid trophy entitlement");
  if (record.receiptId !== void 0 && (!/^T-[1-9]\d{0,15}$/.test(record.receiptId) || !Number.isSafeInteger(Number(record.receiptId.slice(2))))) throw Error("Invalid trophy receipt");
  return record;
}
function queueTrophy(draft, record) {
  if (draft.hold(record.key)) throw Error("Trophy identity already used");
  const ids = draft.data(index2(record.poster))?.ids ?? [];
  if (!Array.isArray(ids) || ids.length > 256 || new Set(ids).size !== ids.length) throw Error("Trophy entitlement capacity reached");
  const retained = [];
  for (const key2 of ids) {
    const previous = validate2(draft.data(key2), key2, record.poster);
    if (ids.length >= 64 && previous.status === "DELIVERED") draft.removeEmpty(key2);
    else retained.push(key2);
  }
  if (retained.length >= 256) throw Error("Uncollected trophy capacity reached; operator review required");
  const counter = draft.data("combat:trophy_receipts"), serial = counter === void 0 ? 1 : counter.next;
  if (!Number.isSafeInteger(serial) || serial < 1 || !Number.isSafeInteger(serial + 1)) throw Error("Trophy receipt counter needs review");
  const entitlement = validate2({ ...record, status: "PENDING", receiptId: `T-${serial}` }, record.key, record.poster);
  draft.state("combat:trophy_receipts", { next: serial + 1 });
  draft.state(record.key, entitlement);
  draft.state(index2(record.poster), { ids: [...retained, record.key] });
}

// source/server-addons/economy/src/core/combat_effects.ts
var indexKey = (owner) => `combat:effects:${owner}`;
function validate3(record) {
  if (!record || !record.key || !record.owner || !record.id || !Number.isSafeInteger(record.lifeSequence) || record.lifeSequence < 0 || !Number.isSafeInteger(record.createdAt) || record.createdAt < 0 || !["PENDING", "INTENT", "APPLIED", "HELD", "EXPIRED"].includes(record.status)) throw Error("Invalid combat effect record");
  if (record.kind === "COUNTER_HEAL") {
    if (record.healHp !== 6) throw Error("Invalid counterkill heal");
  } else if (record.kind === "KILL_REWARDS") {
    const rewards = record.rewards;
    if (!rewards) throw Error("Missing kill rewards");
    for (const key2 of ["speedLevel", "speedDurationSeconds", "absorptionHearts", "absorptionHp", "absorptionDurationSeconds"]) if (!Number.isFinite(rewards[key2]) || rewards[key2] < 0 || rewards[key2] > 1200) throw Error("Invalid effect parameter");
    for (const key2 of ["speedGranted", "hungerRefilled", "saturationRefilled", "absorptionGranted", "absorptionRefreshOnly"]) if (typeof rewards[key2] !== "boolean") throw Error("Invalid reward flag");
  } else if (record.kind !== "ADRENALINE") throw Error("Unknown combat effect");
  return record;
}
function queueCombatEffect(draft, owner, payload) {
  const key2 = `combat:queued_effect:${owner}:${payload.id}`, existing = draft.data(key2);
  if (existing) {
    validate3(existing);
    if (existing.owner !== owner || existing.id !== payload.id) throw Error("Combat effect identity conflict");
    return;
  }
  const index3 = indexKey(owner), ids = draft.data(index3)?.ids ?? [];
  if (!Array.isArray(ids) || ids.length > 128 || new Set(ids).size !== ids.length) throw Error("Invalid effect queue");
  const retained = [];
  for (const id2 of ids) {
    const previous = validate3(draft.data(id2));
    if (ids.length >= 64 && ["APPLIED", "EXPIRED"].includes(previous.status)) draft.removeEmpty(id2);
    else retained.push(id2);
  }
  if (retained.length >= 128) throw Error("Unresolved combat effect capacity reached; preserve pending death for recovery");
  const life = draft.data(`combat:life:${owner}`);
  const record = validate3({ ...payload, key: key2, owner, lifeSequence: life?.sequence ?? 0, status: "PENDING" });
  draft.state(key2, record);
  draft.state(index3, { ids: [...retained, key2] });
}

// source/server-addons/economy/src/core/colosseum_engine.ts
var STARTING_GLORY_ELO = 1e3;
var GLORY_ELO_FLOOR = 500;
var GLORY_ELO_K_FACTOR = 32;
var MAX_MATCH_DURATION_MS = 3e5;
var GG_DURATION_MS = 6e3;
var VALID_MODES = Object.freeze(["1v1", "2v2"]);
var VALID_STAKE_TIERS = Object.freeze([5, 10, 25]);
var HOUSE_FEE_PERCENT = 10;
function isRankedMatch(match) {
  return match.kind === void 0 || match.kind === "RANKED";
}
var ColosseumEngineError = class extends Error {
  code;
  constructor(code, message) {
    super(`[ColosseumEngine:${code}] ${message}`);
    this.name = "ColosseumEngineError";
    this.code = code;
  }
};
function deepFreeze5(obj) {
  if (obj === null || typeof obj !== "object" || Object.isFrozen(obj)) {
    return obj;
  }
  Object.freeze(obj);
  for (const key2 of Object.keys(obj)) {
    const val = obj[key2];
    if (val !== null && typeof val === "object" && !Object.isFrozen(val)) {
      deepFreeze5(val);
    }
  }
  return obj;
}
function isValidMode(mode) {
  return typeof mode === "string" && VALID_MODES.includes(mode);
}
function isValidStakeTier(tier) {
  return typeof tier === "number" && VALID_STAKE_TIERS.includes(tier);
}
function assertValidRating(rating) {
  if (typeof rating !== "number" || !Number.isSafeInteger(rating) || rating < GLORY_ELO_FLOOR) {
    throw new ColosseumEngineError(
      "INVALID_RATING",
      `Rating must be an integer >= ${GLORY_ELO_FLOOR}, received: ${String(rating)}`
    );
  }
  return rating;
}
function getWagerEconomics(mode, stakeTier) {
  if (!isValidMode(mode)) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Unsupported mode: ${String(mode)}`);
  }
  if (!isValidStakeTier(stakeTier)) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Unsupported stake tier: ${String(stakeTier)}`);
  }
  const totalPlayers = mode === "1v1" ? 2 : 4;
  const totalPot = stakeTier * totalPlayers;
  const houseFee = Math.floor(totalPot * HOUSE_FEE_PERCENT / 100);
  const netPurse = totalPot - houseFee;
  let normalPerWinnerPayout;
  let soloClutchPayout;
  if (mode === "1v1") {
    normalPerWinnerPayout = netPurse;
    soloClutchPayout = netPurse;
  } else {
    normalPerWinnerPayout = Math.floor(netPurse / 2);
    soloClutchPayout = netPurse;
  }
  return deepFreeze5({
    mode,
    stakeTier,
    totalPlayers,
    totalPot,
    houseFee,
    netPurse,
    normalPerWinnerPayout,
    soloClutchPayout
  });
}
function calculateExpectedWinProbability(playerOrTeamRating, opponentOrTeamRating) {
  const diff = (opponentOrTeamRating - playerOrTeamRating) / 400;
  return 1 / (1 + Math.pow(10, diff));
}
function calculateDecisiveEloDelta(winnerRating, loserRating) {
  const ew = calculateExpectedWinProbability(winnerRating, loserRating);
  return Math.round(GLORY_ELO_K_FACTOR * (1 - ew));
}
function calculateTeamAverageRating(ratings) {
  if (ratings.length === 0) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", "Cannot calculate team average of empty ratings array");
  }
  const sum = ratings.reduce((acc, r) => acc + r, 0);
  return sum / ratings.length;
}
function createMatch(params) {
  if (!params.matchId || typeof params.matchId !== "string" || params.matchId.trim() === "") {
    throw new ColosseumEngineError("INVALID_ARGUMENT", "matchId must be a non-empty string");
  }
  const kind = params.kind ?? "RANKED", ffa = kind === "FFA";
  if (!["RANKED", "CASUAL", "FFA"].includes(kind) || !ffa && !isValidMode(params.mode) || ffa && params.mode !== "ffa") {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Unsupported match mode: ${String(params.mode)}`);
  }
  if (kind === "RANKED" ? !isValidStakeTier(params.stakeTier) : params.stakeTier !== null) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Unsupported stake tier: ${String(params.stakeTier)}`);
  }
  if (!Array.isArray(params.participants)) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", "participants must be an array");
  }
  const expectedCount = params.mode === "1v1" ? 2 : 4;
  if (ffa ? params.participants.length < 2 || params.participants.length > 8 : params.participants.length !== expectedCount) {
    throw new ColosseumEngineError(
      "INVALID_PARTICIPANT_COUNT",
      `Mode ${params.mode} requires exactly ${expectedCount} participants, received: ${params.participants.length}`
    );
  }
  const seenPlayerIds = /* @__PURE__ */ new Set();
  let teamACount = 0;
  let teamBCount = 0;
  const normalizedParticipants = [];
  for (const p of params.participants) {
    if (!p.playerId || typeof p.playerId !== "string" || p.playerId.trim() === "") {
      throw new ColosseumEngineError("INVALID_ARGUMENT", "Participant playerId must be a non-empty string");
    }
    const cleanId = p.playerId.trim();
    if (seenPlayerIds.has(cleanId)) {
      throw new ColosseumEngineError("DUPLICATE_PLAYER_ID", `Duplicate participant: ${cleanId}`);
    }
    seenPlayerIds.add(cleanId);
    if (ffa ? p.team !== `ffa_${normalizedParticipants.length}` : p.team !== "team_a" && p.team !== "team_b") {
      throw new ColosseumEngineError("INVALID_ARGUMENT", `Invalid team: ${String(p.team)} for player ${cleanId}`);
    }
    if (p.team === "team_a") teamACount++;
    if (p.team === "team_b") teamBCount++;
    const initialRating = p.initialRating !== void 0 ? assertValidRating(p.initialRating) : STARTING_GLORY_ELO;
    normalizedParticipants.push({
      playerId: cleanId,
      team: p.team,
      initialRating,
      isEliminated: false,
      isDisconnected: false
    });
  }
  const expectedPerTeam = params.mode === "1v1" ? 1 : 2;
  if (ffa ? new Set(normalizedParticipants.map((p) => p.team)).size !== normalizedParticipants.length : teamACount !== expectedPerTeam || teamBCount !== expectedPerTeam) {
    throw new ColosseumEngineError(
      "INVALID_PARTICIPANT_COUNT",
      `Mode ${params.mode} requires exactly ${expectedPerTeam} participant(s) per team. Team A: ${teamACount}, Team B: ${teamBCount}`
    );
  }
  const createdAt = params.createdAt ?? Date.now();
  if (typeof createdAt !== "number" || !Number.isFinite(createdAt) || createdAt < 0) {
    throw new ColosseumEngineError("INVALID_ARGUMENT", `Invalid createdAt timestamp: ${String(createdAt)}`);
  }
  if (ffa && !Number.isSafeInteger(createdAt + 3e4)) throw new ColosseumEngineError("INVALID_ARGUMENT", "Invalid FFA countdown time");
  return deepFreeze5({
    matchId: params.matchId.trim(),
    mode: params.mode,
    stakeTier: params.stakeTier,
    ...params.kind ? { kind: params.kind } : {},
    ...ffa ? { admissionClosesAt: createdAt + 3e4 } : {},
    state: "QUEUED",
    participants: normalizedParticipants,
    createdAt
  });
}
function addFfaParticipant(match, input, now2) {
  if (match.kind !== "FFA" || !["QUEUED", "STAGING"].includes(match.state) || !Number.isSafeInteger(now2) || now2 < match.createdAt || match.admissionClosesAt !== match.createdAt + 3e4 || now2 >= match.admissionClosesAt) throw new ColosseumEngineError("ADMISSION_CLOSED", "FFA admission is closed");
  if (match.participants.length >= 8 || !input.playerId || match.participants.some((p) => p.playerId === input.playerId)) throw new ColosseumEngineError("ADMISSION_CLOSED", "FFA is full or this player already belongs to the round");
  const rating = assertValidRating(input.initialRating ?? STARTING_GLORY_ELO), team = `ffa_${match.participants.length}`;
  return deepFreeze5({ ...match, participants: [...match.participants, { playerId: input.playerId, team, initialRating: rating, isEliminated: false, isDisconnected: false }] });
}
function recordWithdrawal(match, playerId, timestamp2) {
  if (isRankedMatch(match) || !["QUEUED", "STAGING", "ACTIVE"].includes(match.state) || !Number.isSafeInteger(timestamp2) || timestamp2 < (match.combatStartedAt ?? match.stagingStartedAt ?? match.createdAt)) throw new ColosseumEngineError("INVALID_STATE_TRANSITION", "Casual withdrawal is unavailable");
  const target = match.participants.find((p) => p.playerId === playerId);
  if (!target || target.isEliminated || target.isDisconnected || target.isWithdrawn) throw new ColosseumEngineError("PLAYER_NOT_FOUND", "Participant is already inactive or not admitted");
  const participants = match.participants.map((p) => p.playerId === playerId ? { ...p, isEliminated: true, isWithdrawn: true, eliminatedAt: timestamp2, withdrawnAt: timestamp2 } : p);
  if (match.kind === "FFA" && match.state !== "ACTIVE") return deepFreeze5({ ...match, participants });
  return evaluateCombatOutcome(match, participants, timestamp2);
}
function evaluateCombatOutcome(match, updatedParticipants, timestamp2) {
  if (match.kind === "FFA") {
    const alive = updatedParticipants.filter((p) => !p.isEliminated && !p.isDisconnected);
    return deepFreeze5({ ...match, participants: updatedParticipants, ...alive.length <= 1 ? { state: "GG", outcome: alive.length === 1 ? alive[0].team : "DRAW", ggStartedAt: timestamp2 } : {} });
  }
  const teamAActive = updatedParticipants.filter((p) => p.team === "team_a" && !p.isEliminated && !p.isDisconnected);
  const teamBActive = updatedParticipants.filter((p) => p.team === "team_b" && !p.isEliminated && !p.isDisconnected);
  if (teamAActive.length === 0 && teamBActive.length === 0) {
    return deepFreeze5({
      ...match,
      participants: updatedParticipants,
      state: "GG",
      outcome: "DRAW",
      ggStartedAt: timestamp2
    });
  }
  if (teamAActive.length === 0 && teamBActive.length > 0) {
    return deepFreeze5({
      ...match,
      participants: updatedParticipants,
      state: "GG",
      outcome: "team_b",
      ggStartedAt: timestamp2
    });
  }
  if (teamBActive.length === 0 && teamAActive.length > 0) {
    return deepFreeze5({
      ...match,
      participants: updatedParticipants,
      state: "GG",
      outcome: "team_a",
      ggStartedAt: timestamp2
    });
  }
  return deepFreeze5({
    ...match,
    participants: updatedParticipants
  });
}
function settleMatch(match, timestamp2, options) {
  if (match.state !== "GG") {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot settle match in state '${match.state}'. Expected 'GG'.`
    );
  }
  if (!match.outcome) {
    throw new ColosseumEngineError("INVALID_STATE_TRANSITION", "Cannot settle match with undefined outcome");
  }
  const ggStart = match.ggStartedAt ?? match.combatStartedAt ?? match.createdAt;
  const ggElapsed = timestamp2 - ggStart;
  if (!options?.allowEarlySettlement && ggElapsed < GG_DURATION_MS) {
    throw new ColosseumEngineError(
      "GG_WINDOW_NOT_EXPIRED",
      `GG handshake window requires ${GG_DURATION_MS}ms, elapsed: ${ggElapsed}ms`
    );
  }
  const settlement = computeSettlement(match, timestamp2);
  return deepFreeze5({
    ...match,
    state: "SETTLED",
    settledAt: timestamp2,
    settlement
  });
}
function cancelMatch(match, reason, timestamp2) {
  if (match.state !== "QUEUED" && match.state !== "STAGING" && !(match.state === "ACTIVE" && !isRankedMatch(match))) {
    throw new ColosseumEngineError(
      "INVALID_STATE_TRANSITION",
      `Cannot cancel match in state '${match.state}'. Active ranked results require their normal outcome.`
    );
  }
  if (!reason || typeof reason !== "string" || reason.trim() === "") {
    throw new ColosseumEngineError("INVALID_ARGUMENT", "Cancellation reason must be a non-empty string");
  }
  const settlement = computeCancellationSettlement(match, timestamp2);
  return deepFreeze5({
    ...match,
    state: "CANCELLED",
    cancelledAt: timestamp2,
    cancelReason: reason.trim(),
    outcome: "DRAW",
    settlement
  });
}
function computeSettlement(match, settledAt) {
  if (!isRankedMatch(match)) return practiceSettlement(match, settledAt, match.outcome);
  const economics = getWagerEconomics(match.mode, match.stakeTier);
  const outcome = match.outcome;
  if (outcome === "DRAW") {
    const playerSettlements2 = match.participants.map((p) => ({
      playerId: p.playerId,
      team: p.team,
      initialStake: match.stakeTier,
      payout: 0,
      refund: match.stakeTier,
      netCoinChange: 0,
      initialRating: p.initialRating,
      newRating: p.initialRating,
      ratingDelta: 0,
      isDisconnected: p.isDisconnected,
      isEliminated: p.isEliminated
    }));
    const totalRefunds2 = economics.totalPot;
    return deepFreeze5({
      matchId: match.matchId,
      mode: match.mode,
      stakeTier: match.stakeTier,
      outcome: "DRAW",
      totalPot: economics.totalPot,
      houseFee: 0,
      totalPayouts: 0,
      totalRefunds: totalRefunds2,
      playerSettlements: playerSettlements2,
      settledAt
    });
  }
  const winningTeam = outcome;
  const losingTeam = winningTeam === "team_a" ? "team_b" : "team_a";
  const winningParticipants = match.participants.filter((p) => p.team === winningTeam);
  const losingParticipants = match.participants.filter((p) => p.team === losingTeam);
  let eloDelta = 0;
  if (match.mode === "1v1") {
    const winner = winningParticipants[0];
    const loser = losingParticipants[0];
    eloDelta = calculateDecisiveEloDelta(winner.initialRating, loser.initialRating);
  } else {
    const winningTeamRating = calculateTeamAverageRating(winningParticipants.map((p) => p.initialRating));
    const losingTeamRating = calculateTeamAverageRating(losingParticipants.map((p) => p.initialRating));
    eloDelta = calculateDecisiveEloDelta(winningTeamRating, losingTeamRating);
  }
  const forfeitsPurse = (p) => p.isDisconnected && (match.mode !== "2v2" || (p.disconnectedWhileAlive ?? !(p.eliminatedAt !== void 0 && p.disconnectedAt !== void 0 && p.eliminatedAt < p.disconnectedAt)));
  const soloClutch = match.mode === "2v2" && winningParticipants.filter((p) => !forfeitsPurse(p)).length === 1;
  const playerSettlements = match.participants.map((p) => {
    const isWinner = p.team === winningTeam;
    let payout = 0;
    let ratingDelta = 0;
    let newRating = p.initialRating;
    if (isWinner) {
      if (!forfeitsPurse(p)) {
        payout = soloClutch ? economics.soloClutchPayout : economics.normalPerWinnerPayout;
      }
      if (!p.isDisconnected) {
        ratingDelta = eloDelta;
        newRating = p.initialRating + eloDelta;
      }
    } else {
      payout = 0;
      newRating = Math.max(GLORY_ELO_FLOOR, p.initialRating - eloDelta);
      ratingDelta = newRating - p.initialRating;
    }
    const netCoinChange = payout - match.stakeTier;
    return {
      playerId: p.playerId,
      team: p.team,
      initialStake: match.stakeTier,
      payout,
      refund: 0,
      netCoinChange,
      initialRating: p.initialRating,
      newRating,
      ratingDelta,
      isDisconnected: p.isDisconnected,
      isEliminated: p.isEliminated
    };
  });
  const totalPayouts = playerSettlements.reduce((sum, ps) => sum + ps.payout, 0);
  const totalRefunds = 0;
  const houseFee = economics.houseFee;
  if (economics.totalPot !== houseFee + totalPayouts + totalRefunds) {
    throw new ColosseumEngineError(
      "CONSERVATION_VIOLATION",
      `Pot invariant broken: totalPot(${economics.totalPot}) !== houseFee(${houseFee}) + payouts(${totalPayouts}) + refunds(${totalRefunds})`
    );
  }
  return deepFreeze5({
    matchId: match.matchId,
    mode: match.mode,
    stakeTier: match.stakeTier,
    outcome,
    totalPot: economics.totalPot,
    houseFee,
    totalPayouts,
    totalRefunds,
    playerSettlements,
    settledAt
  });
}
function computeCancellationSettlement(match, settledAt) {
  if (!isRankedMatch(match)) return practiceSettlement(match, settledAt, "DRAW");
  const economics = getWagerEconomics(match.mode, match.stakeTier);
  const playerSettlements = match.participants.map((p) => ({
    playerId: p.playerId,
    team: p.team,
    initialStake: match.stakeTier,
    payout: 0,
    refund: match.stakeTier,
    netCoinChange: 0,
    initialRating: p.initialRating,
    newRating: p.initialRating,
    ratingDelta: 0,
    isDisconnected: p.isDisconnected,
    isEliminated: p.isEliminated
  }));
  return deepFreeze5({
    matchId: match.matchId,
    mode: match.mode,
    stakeTier: match.stakeTier,
    outcome: "DRAW",
    totalPot: economics.totalPot,
    houseFee: 0,
    totalPayouts: 0,
    totalRefunds: economics.totalPot,
    playerSettlements,
    settledAt
  });
}
function practiceSettlement(match, settledAt, outcome) {
  if (isRankedMatch(match) || !["CASUAL", "FFA"].includes(match.kind) || match.stakeTier !== null) throw new ColosseumEngineError("INVALID_ARGUMENT", "Practice cannot carry a paid stake");
  return deepFreeze5({
    matchId: match.matchId,
    mode: match.mode,
    kind: match.kind,
    stakeTier: null,
    outcome,
    totalPot: 0,
    houseFee: 0,
    totalPayouts: 0,
    totalRefunds: 0,
    settledAt,
    playerSettlements: match.participants.map((p) => ({
      playerId: p.playerId,
      team: p.team,
      initialStake: 0,
      payout: 0,
      refund: 0,
      netCoinChange: 0,
      initialRating: p.initialRating,
      newRating: p.initialRating,
      ratingDelta: 0,
      isDisconnected: p.isDisconnected,
      isEliminated: p.isEliminated
    }))
  });
}

// source/server-addons/economy/src/core/streak_powers.ts
var STREAK_TIER_WIND_TRAIL_MIN = 3;
var STREAK_TIER_RAMPAGE_MIN = 5;
var STREAK_TIER_THUNDERCLAP_MIN = 7;
var ASCENSION_STREAK_THRESHOLD = 10;
var MAX_PLAYER_BOUNTY_ON_HEAD_COINS = 50;
var TIER_3_KILL_SPEED_LEVEL = 1;
var TIER_3_KILL_SPEED_DURATION_SECONDS = 5;
var TIER_5_PASSIVE_SPEED_LEVEL = 1;
var TIER_5_FLAME_STRIKES_DURATION_SECONDS = 2.5;
var TIER_5_KILL_ABSORPTION_HEARTS = 2;
var TIER_5_KILL_ABSORPTION_HP = 4;
var TIER_5_KILL_ABSORPTION_DURATION_SECONDS = 30;
var TIER_7_THUNDERCLAP_SLOWNESS_LEVEL = 1;
var TIER_7_THUNDERCLAP_SLOWNESS_DURATION_SECONDS = 1.5;
var HUNTER_RADAR_INTERVAL_NORMAL_SECONDS = 30;
var HUNTER_RADAR_INTERVAL_OVERDRIVE_SECONDS = 5;
var ASCENSION_ANNOUNCEMENT_TEMPLATE = "\xA76[ASCENSION] {player} has achieved a 10-Kill Gladiator Ascension!";
var RAMPAGE_ANNOUNCEMENT_TEMPLATE = "\xA7c[RAMPAGE] {player} is on a 5-Kill Rampage! A 50-Coin Civic Bounty has been issued!";
var KILLING_SPREE_ANNOUNCEMENT_TEMPLATE = "\xA7e[STREAK] {player} is on a 3-Kill Streak!";
var StreakPowersError = class extends Error {
  code;
  constructor(code, message) {
    super(`[StreakPowers:${code}] ${message}`);
    this.name = "StreakPowersError";
    this.code = code;
  }
};
function formatAscensionAnnouncement(playerName) {
  const safeName = playerName.trim() || "Unknown Fighter";
  return ASCENSION_ANNOUNCEMENT_TEMPLATE.replace("{player}", safeName);
}
function formatRampageAnnouncement(playerName) {
  const safeName = playerName.trim() || "Unknown Fighter";
  return RAMPAGE_ANNOUNCEMENT_TEMPLATE.replace("{player}", safeName);
}
function formatKillingSpreeAnnouncement(playerName) {
  const safeName = playerName.trim() || "Unknown Fighter";
  return KILLING_SPREE_ANNOUNCEMENT_TEMPLATE.replace("{player}", safeName);
}
function createInitialStreakState(accountId, displayName = "") {
  if (!accountId || typeof accountId !== "string" || accountId.trim().length === 0) {
    throw new StreakPowersError("INVALID_ACCOUNT_ID", "accountId must be a non-empty string");
  }
  return Object.freeze({
    accountId: accountId.trim(),
    displayName: typeof displayName === "string" ? displayName.trim() : "",
    currentStreak: 0,
    killStreakBest: 0,
    slayerKillsTotal: 0,
    phoenixAvailable: false,
    phoenixConsumedThisStreak: false,
    totalAscensions: 0
  });
}
function evaluateEffectivePowers(streak, inArena, phoenixConsumed = false) {
  const safeStreak = typeof streak === "number" && Number.isSafeInteger(streak) ? Math.max(0, streak) : 0;
  if (inArena) {
    return Object.freeze({
      streak: safeStreak,
      inArena: true,
      speedBuffLevel: 0,
      hasNightVision: false,
      flameStrikesEnabled: false,
      flameStrikesDurationSeconds: 0,
      thunderclapCritsEnabled: false,
      thunderclapSlownessLevel: 0,
      thunderclapSlownessDurationSeconds: 0,
      onKillSpeedLevel: 0,
      onKillSpeedDurationSeconds: 0,
      onKillHungerRefill: false,
      onKillSaturationRefill: false,
      onKillAbsorptionHearts: 0,
      onKillAbsorptionHp: 0,
      onKillAbsorptionDurationSeconds: 0,
      phoenixDefianceEligible: false,
      hunterRadarIntervalSeconds: HUNTER_RADAR_INTERVAL_NORMAL_SECONDS,
      whiteWindTrail: false,
      fieryAura: false,
      civicBountyQualified: false
    });
  }
  const tier3Plus = safeStreak >= STREAK_TIER_WIND_TRAIL_MIN;
  const tier5Plus = safeStreak >= STREAK_TIER_RAMPAGE_MIN;
  const tier7Plus = safeStreak >= STREAK_TIER_THUNDERCLAP_MIN;
  return Object.freeze({
    streak: safeStreak,
    inArena: false,
    // Active buffs while streak maintained
    speedBuffLevel: tier5Plus ? TIER_5_PASSIVE_SPEED_LEVEL : 0,
    hasNightVision: tier5Plus,
    // Passive combat powers
    flameStrikesEnabled: tier5Plus,
    flameStrikesDurationSeconds: tier5Plus ? TIER_5_FLAME_STRIKES_DURATION_SECONDS : 0,
    thunderclapCritsEnabled: tier7Plus,
    thunderclapSlownessLevel: tier7Plus ? TIER_7_THUNDERCLAP_SLOWNESS_LEVEL : 0,
    thunderclapSlownessDurationSeconds: tier7Plus ? TIER_7_THUNDERCLAP_SLOWNESS_DURATION_SECONDS : 0,
    // On-kill powers
    // At streak 3-4, kill grants 5s Speed I. At streak 5+, permanent Speed I is already active.
    onKillSpeedLevel: tier3Plus && !tier5Plus ? TIER_3_KILL_SPEED_LEVEL : 0,
    onKillSpeedDurationSeconds: tier3Plus && !tier5Plus ? TIER_3_KILL_SPEED_DURATION_SECONDS : 0,
    onKillHungerRefill: tier3Plus,
    onKillSaturationRefill: tier3Plus,
    onKillAbsorptionHearts: tier5Plus ? TIER_5_KILL_ABSORPTION_HEARTS : 0,
    onKillAbsorptionHp: tier5Plus ? TIER_5_KILL_ABSORPTION_HP : 0,
    onKillAbsorptionDurationSeconds: tier5Plus ? TIER_5_KILL_ABSORPTION_DURATION_SECONDS : 0,
    // Lifeline: eligible if streak >= 7 and not yet consumed
    phoenixDefianceEligible: tier7Plus && !phoenixConsumed,
    // Hunter Radar Overdrive: accelerates from 30s to 5s at streak 7+
    hunterRadarIntervalSeconds: tier7Plus ? HUNTER_RADAR_INTERVAL_OVERDRIVE_SECONDS : HUNTER_RADAR_INTERVAL_NORMAL_SECONDS,
    // Cosmetics & Civics
    whiteWindTrail: tier3Plus,
    fieryAura: tier5Plus,
    civicBountyQualified: tier5Plus
  });
}
function processStreakReset(state2, cause) {
  const previousStreak = state2.currentStreak;
  const newBest = Math.max(state2.killStreakBest, previousStreak);
  const newState = Object.freeze({
    accountId: state2.accountId,
    displayName: state2.displayName,
    currentStreak: 0,
    killStreakBest: newBest,
    slayerKillsTotal: state2.slayerKillsTotal,
    phoenixAvailable: false,
    phoenixConsumedThisStreak: false,
    totalAscensions: state2.totalAscensions,
    ...state2.lastAscensionTimestamp !== void 0 ? { lastAscensionTimestamp: state2.lastAscensionTimestamp } : {}
  });
  const effectivePowers = evaluateEffectivePowers(0, false, false);
  return Object.freeze({
    resetOccurred: previousStreak > 0,
    cause,
    previousStreak,
    newState,
    effectivePowers
  });
}
function processWildernessBountyKill(state2, context) {
  if (context.inArena) {
    return Object.freeze({
      success: false,
      ineligibleReason: "ARENA_MATCH_ISOLATED",
      previousState: state2,
      newState: state2,
      killRewards: null,
      isKillingSpree: false,
      killingSpreeAnnouncement: null,
      isRampage: false,
      rampageAnnouncement: null,
      civicBountyStaked: false,
      civicBountyAmount: 0,
      isAscension: false,
      ascensionResult: null,
      effectivePowers: evaluateEffectivePowers(state2.currentStreak, true, state2.phoenixConsumedThisStreak)
    });
  }
  if (!context.isEligibleWildernessBounty) {
    return Object.freeze({
      success: false,
      ineligibleReason: "NOT_ELIGIBLE_WILDERNESS_BOUNTY",
      previousState: state2,
      newState: state2,
      killRewards: null,
      isKillingSpree: false,
      killingSpreeAnnouncement: null,
      isRampage: false,
      rampageAnnouncement: null,
      civicBountyStaked: false,
      civicBountyAmount: 0,
      isAscension: false,
      ascensionResult: null,
      effectivePowers: evaluateEffectivePowers(state2.currentStreak, false, state2.phoenixConsumedThisStreak)
    });
  }
  if (context.killerAccountId === context.victimAccountId) {
    return Object.freeze({
      success: false,
      ineligibleReason: "SELF_KILL_DISALLOWED",
      previousState: state2,
      newState: state2,
      killRewards: null,
      isKillingSpree: false,
      killingSpreeAnnouncement: null,
      isRampage: false,
      rampageAnnouncement: null,
      civicBountyStaked: false,
      civicBountyAmount: 0,
      isAscension: false,
      ascensionResult: null,
      effectivePowers: evaluateEffectivePowers(state2.currentStreak, false, state2.phoenixConsumedThisStreak)
    });
  }
  const previousStreak = state2.currentStreak;
  const newStreak = previousStreak + 1;
  const newSlayerKills = state2.slayerKillsTotal + 1;
  const newBestStreak = Math.max(state2.killStreakBest, newStreak);
  const isKillingSpree = newStreak === STREAK_TIER_WIND_TRAIL_MIN;
  const isRampage = newStreak === STREAK_TIER_RAMPAGE_MIN;
  const isAscension = newStreak >= ASCENSION_STREAK_THRESHOLD;
  const killerName = context.killerDisplayName.trim() || state2.displayName.trim() || state2.accountId;
  const killingSpreeAnnouncement = isKillingSpree ? formatKillingSpreeAnnouncement(killerName) : null;
  const cash = context.cashTerms ?? { civicHunterCoins: 50, ascensionCoins: 200, funded: true };
  if (!(cash.civicHunterCoins === 25 && cash.ascensionCoins === 100 || cash.civicHunterCoins === 50 && cash.ascensionCoins === 200) || typeof cash.funded !== "boolean") throw new StreakPowersError("INVALID_INPUT", "Invalid recorded cash terms");
  const rampageAnnouncement = isRampage ? context.cashTerms ? `\xA7c[RAMPAGE] ${killerName} is on a 5-Kill Rampage!${cash.funded ? ` A ${cash.civicHunterCoins}-Coin Civic Bounty has been issued!` : " This cycle has no Treasury cash rewards."}` : formatRampageAnnouncement(killerName) : null;
  const civicBountyStaked = isRampage && cash.funded;
  const civicBountyAmount = civicBountyStaked ? cash.civicHunterCoins : 0;
  let phoenixAvailable = state2.phoenixAvailable;
  let phoenixConsumedThisStreak = state2.phoenixConsumedThisStreak;
  if (newStreak >= STREAK_TIER_THUNDERCLAP_MIN && !phoenixConsumedThisStreak) {
    phoenixAvailable = true;
  }
  let killRewards = null;
  if (!isAscension) {
    if (newStreak >= STREAK_TIER_RAMPAGE_MIN) {
      killRewards = Object.freeze({
        speedGranted: false,
        // passive speed is already persistent at streak 5+
        speedLevel: 0,
        speedDurationSeconds: 0,
        hungerRefilled: true,
        saturationRefilled: true,
        absorptionGranted: true,
        absorptionHearts: TIER_5_KILL_ABSORPTION_HEARTS,
        absorptionHp: TIER_5_KILL_ABSORPTION_HP,
        absorptionDurationSeconds: TIER_5_KILL_ABSORPTION_DURATION_SECONDS,
        absorptionRefreshOnly: true
        // refreshes duration, does not stack infinitely
      });
    } else if (newStreak >= STREAK_TIER_WIND_TRAIL_MIN) {
      killRewards = Object.freeze({
        speedGranted: true,
        speedLevel: TIER_3_KILL_SPEED_LEVEL,
        speedDurationSeconds: TIER_3_KILL_SPEED_DURATION_SECONDS,
        hungerRefilled: true,
        saturationRefilled: true,
        absorptionGranted: false,
        absorptionHearts: 0,
        absorptionHp: 0,
        absorptionDurationSeconds: 0,
        absorptionRefreshOnly: false
      });
    }
  }
  if (isAscension) {
    const rawCivicBounty = context.activeCivicBountyOnKiller;
    const civicBountySwept = typeof rawCivicBounty === "number" && Number.isSafeInteger(rawCivicBounty) ? Math.max(0, Math.min(rawCivicBounty, cash.civicHunterCoins)) : 0;
    const rawPlayerBounty = context.activePlayerBountyOnKiller;
    const playerBountySwept = typeof rawPlayerBounty === "number" && Number.isSafeInteger(rawPlayerBounty) ? Math.max(0, Math.min(rawPlayerBounty, MAX_PLAYER_BOUNTY_ON_HEAD_COINS)) : 0;
    const treasuryJackpotCoins = cash.funded ? cash.ascensionCoins : 0;
    const totalCoinsAwarded = treasuryJackpotCoins + civicBountySwept + playerBountySwept;
    const globalAnnouncement = formatAscensionAnnouncement(killerName);
    const hallOfFameEntry = Object.freeze({
      inductionId: `hof_${state2.accountId}_${context.timestamp}`,
      accountId: state2.accountId,
      displayName: killerName,
      timestamp: context.timestamp,
      streakRetired: ASCENSION_STREAK_THRESHOLD,
      treasuryRewardCoins: treasuryJackpotCoins,
      civicBountySweptCoins: civicBountySwept,
      playerBountySweptCoins: playerBountySwept,
      totalCoinsAwarded,
      slayerKillsTotal: newSlayerKills,
      ascensionNumber: state2.totalAscensions + 1
    });
    const hasBountiesToClear = civicBountySwept > 0 || playerBountySwept > 0;
    const ascensionResult = Object.freeze({
      achieved: true,
      treasuryJackpotCoins,
      civicBountySweptCoins: civicBountySwept,
      playerBountySweptCoins: playerBountySwept,
      totalCoinsAwarded,
      globalAnnouncement,
      hallOfFameEntry,
      activeBountiesCleared: hasBountiesToClear
    });
    const retiredState = Object.freeze({
      accountId: state2.accountId,
      displayName: killerName,
      currentStreak: 0,
      killStreakBest: Math.max(newBestStreak, ASCENSION_STREAK_THRESHOLD),
      slayerKillsTotal: newSlayerKills,
      phoenixAvailable: false,
      phoenixConsumedThisStreak: false,
      totalAscensions: state2.totalAscensions + 1,
      lastAscensionTimestamp: context.timestamp
    });
    const effectivePowers2 = evaluateEffectivePowers(0, false, false);
    return Object.freeze({
      success: true,
      previousState: state2,
      newState: retiredState,
      killRewards: null,
      // retired upon Ascension
      isKillingSpree: false,
      killingSpreeAnnouncement: null,
      isRampage: false,
      rampageAnnouncement: null,
      civicBountyStaked: false,
      civicBountyAmount: 0,
      isAscension: true,
      ascensionResult,
      effectivePowers: effectivePowers2
    });
  }
  const advancedState = Object.freeze({
    accountId: state2.accountId,
    displayName: killerName,
    currentStreak: newStreak,
    killStreakBest: newBestStreak,
    slayerKillsTotal: newSlayerKills,
    phoenixAvailable,
    phoenixConsumedThisStreak,
    totalAscensions: state2.totalAscensions,
    ...state2.lastAscensionTimestamp !== void 0 ? { lastAscensionTimestamp: state2.lastAscensionTimestamp } : {}
  });
  const effectivePowers = evaluateEffectivePowers(newStreak, false, phoenixConsumedThisStreak);
  return Object.freeze({
    success: true,
    previousState: state2,
    newState: advancedState,
    killRewards,
    isKillingSpree,
    killingSpreeAnnouncement,
    isRampage,
    rampageAnnouncement,
    civicBountyStaked,
    civicBountyAmount,
    isAscension: false,
    ascensionResult: null,
    effectivePowers
  });
}

// source/server-addons/economy/src/core/treasury_policy.ts
var STARTING_TREASURY_DIAMONDS = 1280;
var STARTING_TREASURY_COINS = STARTING_TREASURY_DIAMONDS * 10;
var TREASURY_ALERT_INTERVAL_MS = 30 * 60 * 1e3;

// source/server-addons/economy/src/core/royal_treasury.ts
var VALID_COMMERCIAL_FEE_SOURCES = Object.freeze([
  "marketTax",
  "withdrawal",
  "stallOpening",
  "stallUpgrade",
  "requestUpgrade",
  "arenaFee",
  "bountyFee",
  "trackerLicense"
]);

// source/server-addons/economy/src/core/lottery_services.ts
function queueRewardNotice(draft, notice) {
  const key2 = `notice:${notice.id}`;
  if (draft.hold(key2)) throw new Error("Duplicate reward notice");
  const count2 = [...draft.holds.values()].filter((h) => h.holdId.startsWith("notice:")).length;
  if (count2 >= 1024) throw new Error("Reward notice queue full");
  draft.state(key2, notice);
  if (notice.accountId && notice.kind !== "RAMPAGE") {
    const inboxKey = `reward:inbox:${notice.accountId}`;
    const inbox = draft.data(inboxKey) ?? { notices: [], olderCount: 0, olderCoins: 0 };
    if (!Array.isArray(inbox.notices) || inbox.notices.length > 20) throw new Error("Invalid reward inbox");
    inbox.notices.push(notice);
    while (inbox.notices.length > 20) {
      const old = inbox.notices.shift();
      inbox.olderCount++;
      inbox.olderCoins += old.amount;
    }
    draft.state(inboxKey, inbox);
  }
}

// source/server-addons/economy/src/core/hunt_issuance.ts
var huntIssuanceKey = (hunter, target, episode) => `combat:issuance:${hunter}:${target}:${episode}`;
var hunterIssuancesIndexKey = (hunter) => `combat:hunter_issuances:${hunter}`;
var targetIssuancesIndexKey = (target, episode) => `combat:target_issuances:${target}:${episode}`;
function validateHuntIssuance(record) {
  if (!record || typeof record.issuanceId !== "string" || !record.issuanceId || typeof record.hunter !== "string" || !record.hunter || typeof record.target !== "string" || !record.target || !Number.isSafeInteger(record.episode) || record.episode < 1 || typeof record.licenseId !== "string" || !record.licenseId || !["PAID", "FREE_RAMPAGE"].includes(record.kind) || !Number.isSafeInteger(record.cost) || record.cost < 0 || !["READY", "INTENT", "DELIVERED", "PENDING_INVENTORY_SPACE", "AMBIGUOUS_BLOCKED", "REVOKED"].includes(record.status) || !Number.isSafeInteger(record.createdAt) || record.createdAt < 0 || !Number.isSafeInteger(record.updatedAt) || record.updatedAt < 0 || !Number.isSafeInteger(record.attempts) || record.attempts < 0) {
    throw new Error("Corrupt hunt issuance record");
  }
  return record;
}
function createHuntIssuanceIntent(draft, params) {
  const { hunter, target, episode, licenseId, kind, cost, now: now2, status = "READY", failureReason } = params;
  if (!hunter || !target || episode < 1 || !licenseId) {
    throw new Error("Invalid hunt issuance parameters");
  }
  const key2 = huntIssuanceKey(hunter, target, episode);
  const existing = draft.data(key2);
  if (existing) {
    validateHuntIssuance(existing);
    if (existing.status === "AMBIGUOUS_BLOCKED") {
      throw new Error(`Issuance ${key2} is blocked in ambiguous state: ${existing.failureReason ?? "unresolved incident"}`);
    }
    if (existing.status === "DELIVERED") {
      return existing;
    }
    if (existing.status === "READY" || existing.status === "PENDING_INVENTORY_SPACE" || existing.status === "INTENT") {
      return existing;
    }
  }
  const issuanceId = `issue_${hunter}_${target}_ep${episode}_${now2}`;
  const record = validateHuntIssuance({
    issuanceId,
    hunter,
    target,
    episode,
    licenseId,
    kind,
    cost,
    status,
    createdAt: now2,
    updatedAt: now2,
    attempts: 0,
    ...failureReason ? { failureReason } : {}
  });
  draft.state(key2, record);
  const hunterRefs = draft.data(hunterIssuancesIndexKey(hunter)) ?? [];
  if (!hunterRefs.some((r) => r.target === target && r.episode === episode)) {
    draft.state(hunterIssuancesIndexKey(hunter), [...hunterRefs, { target, episode }]);
  }
  const targetHunters = draft.data(targetIssuancesIndexKey(target, episode)) ?? [];
  if (!targetHunters.includes(hunter)) {
    draft.state(targetIssuancesIndexKey(target, episode), [...targetHunters, hunter]);
  }
  return record;
}
function witnessHuntDelivery(draft, hunter, target, episode, witness, now2) {
  const key2 = huntIssuanceKey(hunter, target, episode);
  const existing = draft.data(key2);
  if (!existing) {
    throw new Error(`Cannot witness delivery for missing issuance ${key2}`);
  }
  validateHuntIssuance(existing);
  if (existing.status === "AMBIGUOUS_BLOCKED") {
    throw new Error(`Cannot witness delivery on ambiguous blocked issuance ${key2}`);
  }
  if (existing.status !== "INTENT" || witness.licenseId !== existing.licenseId || witness.hunter !== hunter || witness.target !== target || witness.episode !== episode || witness.typeId !== "economy:bounty_compass" || !Number.isSafeInteger(witness.deliveredAt) || witness.deliveredAt < existing.createdAt) throw new Error("Unproven or mismatched compass delivery");
  const updated = validateHuntIssuance({
    ...existing,
    status: "DELIVERED",
    witness,
    attempts: existing.attempts + 1,
    updatedAt: now2,
    failureReason: void 0
  });
  draft.state(key2, updated);
  return updated;
}
function recordHuntSpaceBlocked(draft, hunter, target, episode, now2, reason = "INVENTORY_FULL") {
  const key2 = huntIssuanceKey(hunter, target, episode);
  const existing = draft.data(key2);
  if (!existing) {
    throw new Error(`Cannot record space block on missing issuance ${key2}`);
  }
  validateHuntIssuance(existing);
  if (existing.status === "AMBIGUOUS_BLOCKED") {
    throw new Error(`Cannot downgrade ambiguous blocked issuance ${key2} to space blocked`);
  }
  if (existing.status === "DELIVERED") {
    return existing;
  }
  const updated = validateHuntIssuance({
    ...existing,
    status: "PENDING_INVENTORY_SPACE",
    failureReason: reason,
    attempts: existing.attempts + 1,
    updatedAt: now2
  });
  draft.state(key2, updated);
  return updated;
}
function recordHuntAmbiguousBlocked(draft, hunter, target, episode, reason, now2) {
  const key2 = huntIssuanceKey(hunter, target, episode);
  const existing = draft.data(key2);
  if (!existing) {
    const issuanceId = `issue_${hunter}_${target}_ep${episode}_ambig_${now2}`;
    const record = validateHuntIssuance({
      issuanceId,
      hunter,
      target,
      episode,
      licenseId: `hunt_${hunter}_${target}_ep${episode}_ambig`,
      kind: "PAID",
      cost: 2,
      status: "AMBIGUOUS_BLOCKED",
      createdAt: now2,
      updatedAt: now2,
      attempts: 1,
      failureReason: reason
    });
    draft.state(key2, record);
    return record;
  }
  validateHuntIssuance(existing);
  const updated = validateHuntIssuance({
    ...existing,
    status: "AMBIGUOUS_BLOCKED",
    failureReason: reason,
    attempts: existing.attempts + 1,
    updatedAt: now2
  });
  draft.state(key2, updated);
  return updated;
}
function revokeHuntIssuance(draft, hunter, target, episode, now2, reason = "REVOKED") {
  const key2 = huntIssuanceKey(hunter, target, episode);
  const existing = draft.data(key2);
  if (!existing) return void 0;
  validateHuntIssuance(existing);
  const updated = validateHuntIssuance({
    ...existing,
    status: "REVOKED",
    failureReason: reason,
    updatedAt: now2
  });
  draft.state(key2, updated);
  return updated;
}
function revokeHunterAllIssuances(draft, hunter, now2, reason = "HUNTER_DEATH") {
  const refs = draft.data(hunterIssuancesIndexKey(hunter)) ?? [];
  const results = [];
  for (const ref of refs) {
    const revoked = revokeHuntIssuance(draft, hunter, ref.target, ref.episode, now2, reason);
    if (revoked) results.push(revoked);
  }
  draft.removeEmpty(hunterIssuancesIndexKey(hunter));
  return results;
}
function revokeTargetAllIssuances(draft, target, episode, now2, reason = "TARGET_EPISODE_ENDED") {
  const hunters = draft.data(targetIssuancesIndexKey(target, episode)) ?? [];
  const results = [];
  for (const hunter of hunters) {
    const revoked = revokeHuntIssuance(draft, hunter, target, episode, now2, reason);
    if (revoked) results.push(revoked);
    const hunterRefs = (draft.data(hunterIssuancesIndexKey(hunter)) ?? []).filter(
      (r) => !(r.target === target && r.episode === episode)
    );
    if (hunterRefs.length > 0) {
      draft.state(hunterIssuancesIndexKey(hunter), hunterRefs);
    } else {
      draft.removeEmpty(hunterIssuancesIndexKey(hunter));
    }
  }
  draft.removeEmpty(targetIssuancesIndexKey(target, episode));
  return results;
}
function getHuntIssuance(reader, hunter, target, episode) {
  const key2 = huntIssuanceKey(hunter, target, episode);
  const data = "read" in reader && typeof reader.read === "function" ? reader.read(key2) : reader.data(key2);
  return data ? validateHuntIssuance(data) : void 0;
}
function getHunterIssuances(reader, hunter) {
  const indexKey2 = hunterIssuancesIndexKey(hunter);
  const refs = "read" in reader && typeof reader.read === "function" ? reader.read(indexKey2) : reader.data(indexKey2);
  if (!refs || !Array.isArray(refs)) return [];
  const results = [];
  for (const ref of refs) {
    const issuance = getHuntIssuance(reader, hunter, ref.target, ref.episode);
    if (issuance) results.push(issuance);
  }
  return results;
}
function canRetryDelivery(issuance) {
  if (!issuance) return false;
  if (issuance.status === "AMBIGUOUS_BLOCKED" || issuance.status === "DELIVERED" || issuance.status === "REVOKED") {
    return false;
  }
  return (issuance.status === "PENDING_INVENTORY_SPACE" || issuance.status === "READY") && issuance.attempts < 10;
}
function beginHuntNativeWrite(draft, hunter, target, episode, now2) {
  const key2 = huntIssuanceKey(hunter, target, episode), record = draft.data(key2);
  if (!record || !canRetryDelivery(validateHuntIssuance(record))) throw new Error("Compass write already attempted or blocked");
  const updated = { ...record, status: "INTENT", updatedAt: now2, attempts: record.attempts + 1 };
  draft.state(key2, updated);
  return updated;
}

// source/server-addons/economy/src/core/combat_services.ts
var profileId = (account2) => `combat:profile:${account2}`;
function sameArenaRoster(a, b) {
  return a.matchId === b.matchId && a.stakeTier === b.stakeTier && a.mode === b.mode && (a.kind ?? "RANKED") === (b.kind ?? "RANKED") && JSON.stringify(a.participants.map((p) => [p.playerId, p.team, p.initialRating])) === JSON.stringify(b.participants.map((p) => [p.playerId, p.team, p.initialRating]));
}
var bountyId = (account2) => `combat:bounty:${account2}`;
var streakReserveId = (account2) => `royal:streak:${account2}`;
var huntKey = (hunter, target) => `combat:hunt:${hunter}:${target}`;
var hunterLicensesKey = (hunter) => `combat:hunter_licenses:${hunter}`;
var targetHuntersKey = (target, episode) => `combat:target_hunters:${target}:${episode}`;
var ARENA_RESERVATION = "arena:reservation";
function validateEntryVitals(value) {
  if (!value || ![value.health, value.maxHealth, value.hunger, value.saturation].every(Number.isFinite) || value.health <= 0 || value.health > value.maxHealth || value.maxHealth > 2048 || value.hunger < 0 || value.hunger > 20 || value.saturation < 0 || value.saturation > 20) throw Error("Casual admission needs a valid native health/food snapshot");
}
function releaseArenaReservation(draft) {
  const reservation = draft.data(ARENA_RESERVATION);
  if (!reservation) return;
  const match = draft.data(`arena:match:${reservation.matchId}`);
  if (!match || !["SETTLED", "CANCELLED"].includes(match.state)) return;
  for (const participant of match.participants) {
    if (draft.hold(`arena:spawn_cleanup:${match.matchId}:${participant.playerId}`) || draft.data(`arena:respawn:${participant.playerId}`)?.matchId === match.matchId || draft.data(`arena:practice_return:${participant.playerId}`)?.matchId === match.matchId) return;
  }
  draft.removeEmpty(ARENA_RESERVATION);
}
function revokeHunterLicenses(draft, hunter) {
  const targets = draft.data(hunterLicensesKey(hunter)) ?? [];
  for (const t of targets) draft.removeEmpty(huntKey(hunter, t));
  draft.removeEmpty(hunterLicensesKey(hunter));
  draft.removeEmpty(`combat:hunt:${hunter}`);
  revokeHunterAllIssuances(draft, hunter, draft.now);
}
function revokeTargetHunts(draft, target, episode) {
  const hunters = draft.data(targetHuntersKey(target, episode)) ?? [];
  for (const h of hunters) {
    draft.removeEmpty(huntKey(h, target));
    const licenses = (draft.data(hunterLicensesKey(h)) ?? []).filter((t) => t !== target);
    if (licenses.length > 0) draft.state(hunterLicensesKey(h), licenses);
    else draft.removeEmpty(hunterLicensesKey(h));
    const legacy = draft.data(`combat:hunt:${h}`);
    if (legacy?.target === target) draft.removeEmpty(`combat:hunt:${h}`);
  }
  draft.removeEmpty(targetHuntersKey(target, episode));
  revokeTargetAllIssuances(draft, target, episode, draft.now);
}
function releaseStreakReserve(draft, account2) {
  const reserve = draft.hold(streakReserveId(account2))?.coins ?? 0;
  if (reserve) draft.move(streakReserveId(account2), ROYAL_FREE_HOLD, "ROYAL_TREASURY", reserve);
  revokeHunterLicenses(draft, account2);
}
function blankBounty(target) {
  return { target, episode: 0, civic: 0, civicExpiry: 0, nextContribution: 1, contributions: [] };
}
function validateBounty(state2, coins) {
  const terms = personalCycleTerms(state2?.civicTermsVersion ?? 1);
  if (!state2 || typeof state2.target !== "string" || !Number.isSafeInteger(state2.episode) || state2.episode < 0 || ![0, terms.civicHunterCoins].includes(state2.civic) || !Number.isSafeInteger(state2.civicExpiry) || state2.civicExpiry < 0 || !Number.isSafeInteger(state2.nextContribution) || state2.nextContribution < 1 || !Array.isArray(state2.contributions) || state2.contributions.length > 5 || new Set(state2.contributions.map((c) => c.id)).size !== state2.contributions.length || state2.contributions.some((c) => !c.id || !c.poster || ![10, 20, 30, 40, 50].includes(c.amount) || c.fee !== c.amount / 10 || !Number.isSafeInteger(c.posted) || c.unlock !== c.posted + 144e5 || c.survivalForfeited !== void 0 && typeof c.survivalForfeited !== "boolean") || state2.contributions.reduce((sum, c) => sum + c.amount, 0) > 50 || coins !== state2.civic + state2.contributions.reduce((sum, c) => sum + c.amount, 0)) throw new Error("Corrupt bounty collateral");
  for (const contribution of state2.contributions) validateBountyDeadline(contribution.posted, contribution.expires, contribution.termsVersion);
  return state2;
}
function profile(draft, account2, readFenced = false) {
  const value = draft.data(profileId(account2)) ?? { streak: createInitialStreakState(
    account2,
    readFenced ? draft.accounts.get(account2)?.displayName ?? (() => {
      throw Error("Account not registered");
    })() : draft.account(account2).displayName
  ), elo: 1e3, arenaWins: 0, arenaLosses: 0, arenaDraws: 0 };
  if (!value.streak || value.streak.accountId !== account2 || !Number.isSafeInteger(value.elo) || value.elo < 500 || [value.arenaWins, value.arenaLosses, value.arenaDraws, value.streak.currentStreak, value.streak.killStreakBest, value.streak.slayerKillsTotal].some((n) => !Number.isSafeInteger(n) || n < 0)) throw new Error("Corrupt combat profile");
  if (value.cycle) {
    personalCycleTerms(value.cycle.termsVersion);
    if (typeof value.cycle.funded !== "boolean" || !Number.isSafeInteger(value.cycle.startedAt) || value.cycle.startedAt < 0 || ![0, 25].includes(value.cycle.civicTopupCoins) || value.cycle.civicTopupCoins > 0 && (!value.cycle.funded || value.cycle.termsVersion !== 2)) throw Error("Corrupt personal cycle");
  }
  return value;
}
function readBounty(draft, account2) {
  return validateBounty(draft.data(bountyId(account2)) ?? blankBounty(account2), draft.hold(bountyId(account2))?.coins ?? 0);
}
function saveBounty(draft, state2) {
  const coins = state2.civic + state2.contributions.reduce((sum, c) => sum + c.amount, 0);
  draft.put(bountyId(state2.target), "BOUNTY_ESCROW", coins, state2, state2.target);
}
function payNotice(draft, from, to, amount, event, kind, target) {
  const payment = draft.pay(from, to, amount, `claim:${event}:${to}`);
  if (amount) queueRewardNotice(draft, { id: event, kind, accountId: to, targetId: target, amount, ...payment, timestamp: draft.now });
  return payment;
}
var CombatServices = class {
  constructor(gateway, newTermsVersion = 1) {
    this.gateway = gateway;
    this.newTermsVersion = newTermsVersion;
    personalCycleTerms(newTermsVersion);
  }
  huntsPaused(now2) {
    return this.newTermsVersion === 2 ? eveningWindow(now2).huntPaused : isBountyGracePeriod(now2);
  }
  profile(account2) {
    const data = this.gateway.read(profileId(account2));
    return data ?? { streak: createInitialStreakState(account2, this.gateway.engine.getAccount(account2)?.displayName ?? account2), elo: 1e3, arenaWins: 0, arenaLosses: 0, arenaDraws: 0 };
  }
  bounties() {
    return [...this.gateway.engine.getLedger().publicHolds.values()].filter((h) => h.kind === "BOUNTY_ESCROW" && h.holdId.startsWith("combat:bounty:") && h.coins > 0).map((h) => validateBounty(this.gateway.read(h.holdId), h.coins));
  }
  isWanted(accountId, now2) {
    if (this.gateway.read(`combat:pending_death:${accountId}`)) return false;
    const hold = this.gateway.engine.getLedger().publicHolds.get(bountyId(accountId));
    if (!hold || !hold.coins) return false;
    const bounty = validateBounty(this.gateway.read(hold.holdId), hold.coins);
    return bounty.civic > 0 && now2 < bounty.civicExpiry || bounty.contributions.some((c) => now2 < c.expires);
  }
  isAcceptedHunter(hunter, target, now2) {
    if (!this.isWanted(target, now2)) return false;
    const bounty = this.gateway.read(bountyId(target));
    if (!bounty) return false;
    const accepted = this.gateway.read(huntKey(hunter, target)) ?? this.gateway.read(`combat:hunt:${hunter}`);
    if (!accepted || accepted.target !== target) return false;
    return bounty.episode === accepted.episode;
  }
  acceptedHunts(hunter, now2) {
    const targets = this.gateway.read(hunterLicensesKey(hunter)) ?? [];
    const result = [];
    for (const target of targets) {
      const hunt = this.gateway.read(huntKey(hunter, target));
      if (hunt && this.isAcceptedHunter(hunter, target, now2)) result.push(hunt);
    }
    if (result.length === 0) {
      const legacy = this.gateway.read(`combat:hunt:${hunter}`);
      if (legacy && this.isAcceptedHunter(hunter, legacy.target, now2)) result.push(legacy);
    }
    return result;
  }
  acceptedHunt(hunter, now2) {
    const all = this.acceptedHunts(hunter, now2);
    return all.length > 0 ? all[all.length - 1] : void 0;
  }
  /** Called only for a confirmed, authorized native wilderness hit. Cooldown and
   * queued benefit publish together; relogging cannot obtain another activation. */
  recordHunterHit(target, hunter, damage, now2, wilderness) {
    if (!Number.isSafeInteger(now2) || now2 < 0 || !Number.isSafeInteger(now2 + 12e4)) throw Error("Invalid adrenaline time");
    if (!wilderness || !Number.isFinite(damage) || damage <= 0 || target === hunter || this.huntsPaused(now2) || this.isArenaAdmitted(target) || this.isArenaAdmitted(hunter) || !this.isAcceptedHunter(hunter, target, now2)) return false;
    const key2 = `combat:adrenaline:${target}`, cooldown = this.gateway.read(key2);
    if (cooldown && (!Number.isSafeInteger(cooldown.until) || cooldown.until < 0)) throw Error("Invalid adrenaline cooldown");
    if (cooldown && now2 < cooldown.until) return false;
    const life = this.gateway.read(`combat:life:${target}`);
    if (!life || life.dead) return false;
    const issuer = `adrenaline:${target}`, sequence = this.gateway.nextSequence(issuer);
    return this.gateway.transact({ issuer, sequence, body: { hunter, damage, lifeSequence: life.sequence }, now: now2 }, (draft) => {
      const currentLife = draft.data(`combat:life:${target}`), currentCooldown = draft.data(key2);
      if (currentLife?.sequence !== life.sequence || currentLife.dead || currentCooldown && now2 < currentCooldown.until || this.isArenaAdmitted(target) || this.isArenaAdmitted(hunter) || !this.isAcceptedHunter(hunter, target, now2)) throw Error("Adrenaline eligibility changed");
      draft.state(key2, { until: now2 + 12e4 });
      queueCombatEffect(draft, target, { id: `adrenaline_${sequence}`, kind: "ADRENALINE", createdAt: now2 });
      return { queued: true };
    }).queued;
  }
  acceptHunt(hunter, target, sequence, now2, isFreeRampage = false) {
    if (hunter === target || this.huntsPaused(now2)) throw new Error("Hunt acceptance pauses during grace");
    return this.gateway.transact({ issuer: `hunt:${hunter}`, sequence, body: { target, action: isFreeRampage ? "open_deputize" : "accept" }, now: now2 }, (draft) => {
      if (this.isArenaAdmitted(hunter)) throw new Error("Leave the arena before accepting a hunt");
      const state2 = readBounty(draft, target);
      if (!this.isWanted(target, now2)) throw new Error("Target has no active funded bounty");
      if (isFreeRampage) {
        const isRampageTarget = state2.civic > 0 || profile(draft, target).streak.currentStreak >= 5;
        if (!isRampageTarget) throw new Error("Target is not in Rampage state");
      }
      const existing = draft.data(huntKey(hunter, target));
      const existingIssuance = getHuntIssuance(draft, hunter, target, state2.episode);
      if (existing && existing.episode === state2.episode) {
        return { accepted: true, target, licenseId: existing.licenseId ?? `hunt_${hunter}_${target}`, cost: 0, issuanceId: existingIssuance?.issuanceId };
      }
      const cost = isFreeRampage ? 0 : 2;
      if (!isFreeRampage) {
        draft.debit(hunter, 2);
        draft.routeFee(2, now2);
      }
      const currentProfile = profile(draft, hunter), required = currentProfile.streak.currentStreak < 5 ? 250 : 200;
      const already = draft.hold(streakReserveId(hunter))?.coins ?? 0;
      if (this.newTermsVersion === 1 && already < required) {
        const needed = required - already;
        const freeHold = draft.hold(ROYAL_FREE_HOLD)?.coins ?? 0;
        if (freeHold < needed) {
          throw new Error(`Insufficient royal treasury reserve to back hunt: required ${needed}, available ${freeHold}`);
        }
        draft.move(ROYAL_FREE_HOLD, streakReserveId(hunter), "ROYAL_TREASURY", needed, hunter);
      }
      const licenseId = isFreeRampage ? `hunt_${hunter}_${target}_ep${state2.episode}_free` : `hunt_${hunter}_${target}_ep${state2.episode}_${now2}`;
      const record = { licenseId, hunter, target, episode: state2.episode, acceptedAt: now2, cost, trackerPaid: true };
      draft.state(huntKey(hunter, target), record);
      draft.state(`combat:hunt:${hunter}`, record);
      const currentLicenses = draft.data(hunterLicensesKey(hunter)) ?? [];
      if (!currentLicenses.includes(target)) draft.state(hunterLicensesKey(hunter), [...currentLicenses, target]);
      const targetHunters = draft.data(targetHuntersKey(target, state2.episode)) ?? [];
      if (!targetHunters.includes(hunter)) draft.state(targetHuntersKey(target, state2.episode), [...targetHunters, hunter]);
      const issuance = createHuntIssuanceIntent(draft, {
        hunter,
        target,
        episode: state2.episode,
        licenseId,
        kind: isFreeRampage ? "FREE_RAMPAGE" : "PAID",
        cost,
        now: now2,
        status: "READY"
      });
      return { accepted: true, target, licenseId, cost, issuanceId: issuance.issuanceId };
    });
  }
  purchaseTracker(hunter, _sequence, now2) {
    const accepted = this.acceptedHunt(hunter, now2);
    if (!accepted || this.huntsPaused(now2)) throw new Error("Accept an active hunt outside grace first");
    return { target: accepted.target, cost: 0 };
  }
  postBounty(poster, target, amount, sequence, now2) {
    if (poster === target || ![10, 20, 30, 40, 50].includes(amount)) throw new Error("Choose another target and a bounty of 10/20/30/40/50");
    return this.gateway.transact({ issuer: `bounty:${poster}`, sequence, body: { target, amount }, now: now2 }, (draft) => {
      draft.account(target);
      const state2 = readBounty(draft, target);
      if (!state2.civic && state2.contributions.length === 0) state2.episode++;
      if (state2.contributions.some((c) => c.expires <= now2) || state2.civic && state2.civicExpiry <= now2) throw new Error("Bounty expiry is being settled; reopen board");
      if (state2.contributions.reduce((sum, c) => sum + c.amount, 0) + amount > 50) throw new Error("Player bounty pool capped at 50 coins");
      const fee = calculatePostingFee(amount), cost = amount + fee;
      draft.debit(poster, cost);
      draft.routeFee(fee);
      const contribution = {
        id: `${target}_${state2.nextContribution++}`,
        poster,
        amount,
        fee,
        posted: now2,
        unlock: now2 + 144e5,
        expires: bountyScheduleForTerms(now2, this.newTermsVersion).expires,
        ...this.newTermsVersion === 2 ? { termsVersion: 2 } : {}
      };
      state2.contributions.push(contribution);
      saveBounty(draft, state2);
      return { contributionId: contribution.id, cost, expires: contribution.expires };
    });
  }
  cancelBounty(poster, target, contributionId, sequence, now2) {
    return this.gateway.transact({ issuer: `bounty:${poster}`, sequence, body: { target, contributionId, action: "cancel" }, now: now2 }, (draft) => {
      const state2 = readBounty(draft, target), contribution = state2.contributions.find((c) => c.id === contributionId);
      if (!contribution || contribution.poster !== poster) throw new Error("Contribution not owned by this poster");
      if (now2 < contribution.unlock) throw new Error("Bounty cancellation locked for four hours");
      if (now2 >= contribution.expires) throw new Error("Contribution already expired");
      const payment = draft.pay(bountyId(target), poster, contribution.amount, `claim:cancel:${contributionId}`);
      state2.contributions = state2.contributions.filter((c) => c.id !== contributionId);
      saveBounty(draft, state2);
      return payment;
    });
  }
  settleExpired(now2) {
    for (const pending of this.bounties()) {
      if (this.gateway.read(`combat:pending_death:${pending.target}`)) continue;
      if ((!pending.civic || pending.civicExpiry > now2) && pending.contributions.every((c) => c.expires > now2)) continue;
      const issuer = `expiry:${pending.target}`;
      this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { target: pending.target, due: Math.min(...pending.contributions.map((c) => c.expires), pending.civic ? pending.civicExpiry : Infinity) }, now: now2 }, (draft) => {
        if (this.newTermsVersion === 2) {
          const awards = [], state3 = readBounty(draft, pending.target);
          this.expireCapturedBounty(draft, state3, awards, `expiry_${state3.target}_${draft.hold(bountyId(state3.target)).revision}`);
          let payout2 = 0;
          for (const award of awards) {
            payNotice(draft, award.holdId, award.to, award.coins, award.event, award.kind, award.target);
            draft.removeEmpty(award.holdId);
            payout2 += award.coins;
          }
          return { payout: payout2 };
        }
        const state2 = readBounty(draft, pending.target);
        let payout = 0;
        if (state2.civic && state2.civicExpiry <= now2) {
          payout += state2.civic;
          state2.civic = 0;
          state2.civicExpiry = 0;
        }
        for (const contribution of state2.contributions.filter((c) => c.expires <= now2)) {
          const refund = contribution.survivalForfeited ? contribution.amount : contribution.amount / 2;
          payout += contribution.amount - refund;
          draft.pay(bountyId(state2.target), contribution.poster, refund, `claim:survival:${contribution.id}:poster`);
        }
        if (payout) payNotice(draft, bountyId(state2.target), state2.target, payout, `survival_${state2.target}_${issuer.split(":")[0]}_${draft.hold(bountyId(state2.target)).revision}`, "BOUNTY");
        state2.contributions = state2.contributions.filter((c) => c.expires > now2);
        if (!state2.civic && state2.contributions.length === 0) revokeTargetHunts(draft, state2.target, state2.episode);
        saveBounty(draft, state2);
        return { payout };
      });
    }
  }
  /** An award is a liability until the saved death settles. It is deliberately
   * not a retryable account claim, which could pay before the cutoff snapshot. */
  captureAward(draft, awards, from, to, coins, event, kind = "BOUNTY", target) {
    if (!coins) return;
    const holdId = `combat:award:${event}:${to}`;
    if (draft.hold(holdId)) throw Error("Death award identity already reserved");
    draft.move(from, holdId, "BOUNTY_ESCROW", coins, to);
    awards.push({ holdId, to, coins, event, kind, ...target ? { target } : {} });
  }
  expireCapturedBounty(draft, state2, awards, event) {
    let survival = 0;
    if (state2.civic && state2.civicExpiry <= draft.now) {
      survival = state2.civic;
      if (state2.civicTermsVersion === 2) {
        const owner = profile(draft, state2.target, true);
        if (!owner.cycle?.funded || owner.cycle.termsVersion !== 2 || owner.cycle.civicTopupCoins !== 25) throw Error("Civic survival top-up is not backed by its recorded cycle");
        draft.move(streakReserveId(state2.target), bountyId(state2.target), "BOUNTY_ESCROW", 25, state2.target);
        owner.cycle.civicTopupCoins = 0;
        draft.state(profileId(state2.target), owner);
        survival += 25;
      }
      state2.civic = 0;
      state2.civicExpiry = 0;
    }
    for (const contribution of state2.contributions.filter((c) => c.expires <= draft.now)) {
      const refund = contribution.survivalForfeited ? contribution.amount : contribution.amount / 2;
      this.captureAward(draft, awards, bountyId(state2.target), contribution.poster, refund, `${event}_${contribution.id}_refund`);
      survival += contribution.amount - refund;
    }
    this.captureAward(draft, awards, bountyId(state2.target), state2.target, survival, `${event}_survival`);
    state2.contributions = state2.contributions.filter((c) => c.expires > draft.now);
    if (!state2.civic && !state2.contributions.length) revokeTargetHunts(draft, state2.target, state2.episode);
    saveBounty(draft, state2);
  }
  captureCompetitiveDeath(draft, evidence) {
    const { victim, killer, lifeSequence, now: now2 } = evidence;
    if (this.isArenaAdmitted(victim) || killer && this.isArenaAdmitted(killer)) throw Error("Arena results cannot enter wilderness death capture");
    const credit = new WeeklyCompetition(this.gateway).captureCredit(draft, evidence), awards = [], event = `kill_${victim}_${lifeSequence}`;
    const target = readBounty(draft, victim);
    this.expireCapturedBounty(draft, target, awards, event);
    const outlaw = profile(draft, victim, true), victimStreak = outlaw.streak.currentStreak;
    const acceptance = killer ? draft.data(huntKey(killer, victim)) ?? draft.data(`combat:hunt:${killer}`) : void 0;
    const accepted = !!killer && acceptance?.target === victim && acceptance.episode === target.episode && evidence.wilderness && evidence.serverVerified && !evidence.testDeath && credit.reason !== "SAME_TEAM" && !eveningWindow(now2).huntPaused;
    let payout = 0;
    if (accepted) {
      payout = target.civic + target.contributions.reduce((sum, c) => sum + c.amount, 0);
      this.captureAward(draft, awards, bountyId(victim), killer, payout, event, "BOUNTY", victim);
      for (const poster of new Set(target.contributions.map((c) => c.poster))) queueTrophy(draft, { key: `trophy:${poster}:${victim}:${lifeSequence}`, poster, target: victim, hunter: killer, streak: victimStreak, timestamp: now2 });
      target.contributions = [];
    } else {
      if (target.civic) draft.move(bountyId(victim), ROYAL_FREE_HOLD, "ROYAL_TREASURY", target.civic);
      target.contributions = target.contributions.map((c) => (c.termsVersion ?? 1) === 2 ? { ...c, survivalForfeited: true } : c);
    }
    target.civic = 0;
    target.civicExpiry = 0;
    saveBounty(draft, target);
    if (!target.contributions.length) revokeTargetHunts(draft, victim, target.episode);
    const unused = draft.hold(streakReserveId(victim))?.coins ?? 0;
    if (unused) draft.move(streakReserveId(victim), ROYAL_FREE_HOLD, "ROYAL_TREASURY", unused);
    outlaw.streak = processStreakReset(outlaw.streak, killer ? "WILDERNESS_PVP_DEATH" : "WILDERNESS_PVE_DEATH").newState;
    delete outlaw.cycle;
    draft.state(profileId(victim), outlaw);
    let result, streak = 0;
    if (killer && credit.eligible) {
      const hunter = profile(draft, killer, true), life = draft.data(`combat:life:${killer}`);
      const alive = !!life && !life.dead && (evidence.killerLifeSequence === void 0 || evidence.killerLifeSequence === life.sequence);
      if (alive) {
        const own = readBounty(draft, killer);
        this.expireCapturedBounty(draft, own, awards, `${event}_own`);
        const refreshed = profile(draft, killer, true);
        hunter.cycle = refreshed.cycle;
        if (!hunter.cycle) {
          if (own.civic && own.civicTermsVersion === 2) throw Error("Competitive civic funding has no recorded personal cycle");
          const reserve = draft.hold(streakReserveId(killer))?.coins ?? 0;
          const legacy = reserve > 0 || hunter.streak.currentStreak > 0 || own.civic > 0;
          const funded = legacy ? reserve > 0 : (draft.hold(ROYAL_FREE_HOLD)?.coins ?? 0) >= 150;
          hunter.cycle = { termsVersion: legacy ? 1 : 2, funded, startedAt: now2, civicTopupCoins: 0 };
          if (!legacy && funded) draft.move(ROYAL_FREE_HOLD, streakReserveId(killer), "ROYAL_TREASURY", 150, killer);
        }
        const cycle = hunter.cycle, terms = personalCycleTerms(cycle.termsVersion);
        result = processWildernessBountyKill(hunter.streak, {
          killerAccountId: killer,
          killerDisplayName: draft.accounts.get(killer).displayName,
          victimAccountId: victim,
          victimDisplayName: draft.accounts.get(victim).displayName,
          isEligibleWildernessBounty: true,
          inArena: false,
          activeCivicBountyOnKiller: own.civic,
          activePlayerBountyOnKiller: own.contributions.reduce((sum, c) => sum + c.amount, 0),
          timestamp: now2,
          cashTerms: { civicHunterCoins: terms.civicHunterCoins, ascensionCoins: terms.ascensionCoins, funded: cycle.funded }
        });
        if (result.isRampage && cycle.funded) {
          if (own.civic) throw Error("Civic episode already funded");
          if (!own.contributions.length) own.episode++;
          draft.move(streakReserveId(killer), bountyId(killer), "BOUNTY_ESCROW", terms.civicHunterCoins, killer);
          own.civic = terms.civicHunterCoins;
          own.civicTermsVersion = cycle.termsVersion;
          own.civicExpiry = bountyScheduleForTerms(now2, cycle.termsVersion).expires;
          cycle.civicTopupCoins = cycle.termsVersion === 2 ? 25 : 0;
          saveBounty(draft, own);
          queueRewardNotice(draft, { id: `rampage_${killer}_${lifeSequence}_${victim}`, kind: "RAMPAGE", accountId: killer, amount: terms.civicHunterCoins, paidCoins: 0, pendingCoins: 0, timestamp: now2 });
        }
        if (result.isAscension) {
          const ownFunds = own.civic + own.contributions.reduce((sum, c) => sum + c.amount, 0), awardHold = `ascension:${killer}`;
          const base = cycle.funded ? terms.ascensionCoins : 0;
          if (base) draft.move(streakReserveId(killer), awardHold, "ROYAL_TREASURY", base);
          if (ownFunds) draft.move(bountyId(killer), awardHold, "ROYAL_TREASURY", ownFunds);
          this.captureAward(draft, awards, awardHold, killer, base + ownFunds, `${event}_ascension`, "ASCENSION");
          own.civic = 0;
          own.civicExpiry = 0;
          own.contributions = [];
          saveBounty(draft, own);
          revokeTargetHunts(draft, killer, own.episode);
          const remaining = draft.hold(streakReserveId(killer))?.coins ?? 0;
          if (remaining) draft.move(streakReserveId(killer), ROYAL_FREE_HOLD, "ROYAL_TREASURY", remaining);
          delete hunter.cycle;
          draft.state(`combat:hall:${killer}`, result.ascensionResult.hallOfFameEntry);
        }
        hunter.streak = result.newState;
        if (result.killRewards) queueCombatEffect(draft, killer, { id: event, kind: "KILL_REWARDS", rewards: result.killRewards, createdAt: now2 });
      } else {
        checkedCoins(hunter.streak.slayerKillsTotal + 1, "career kills");
        hunter.streak = { ...hunter.streak, slayerKillsTotal: hunter.streak.slayerKillsTotal + 1 };
      }
      draft.state(profileId(killer), hunter);
      streak = hunter.streak.currentStreak;
    } else if (killer) streak = profile(draft, killer, true).streak.currentStreak;
    return { ...evidence, policyVersion: 2, credit, awards, outcome: { eligible: credit.eligible, payout, streak, ascension: result?.isAscension ?? false } };
  }
  wildernessDeath(evidence) {
    let captured = this.gateway.read(`combat:pending_death:${evidence.victim}`);
    if (!captured && this.newTermsVersion === 2 && this.gateway.nextSequence(`death:${evidence.victim}`) > evidence.lifeSequence) {
      return this.gateway.transact({ issuer: `death:${evidence.victim}`, sequence: evidence.lifeSequence, body: { victim: evidence.victim, killer: evidence.killer }, now: evidence.now }, () => {
        throw Error("Settled death receipt unexpectedly missing");
      });
    }
    if (this.newTermsVersion === 2 && !captured) {
      this.pendingDeath(evidence);
      captured = this.gateway.read(`combat:pending_death:${evidence.victim}`);
    }
    if (captured?.policyVersion === 2) {
      if (captured.lifeSequence !== evidence.lifeSequence || captured.killer !== evidence.killer || captured.now !== evidence.now) throw Error("Death settlement does not match its captured identity");
      return this.gateway.transact({ issuer: `death:${captured.victim}`, sequence: captured.lifeSequence, body: { victim: captured.victim, killer: captured.killer }, now: captured.now }, (draft) => {
        const saved = draft.data(`combat:pending_death:${captured.victim}`);
        if (!saved || JSON.stringify(saved) !== JSON.stringify(captured)) throw Error("Captured death changed before settlement");
        for (const award of saved.awards) {
          const hold = draft.hold(award.holdId);
          if (!hold || hold.kind !== "BOUNTY_ESCROW" || hold.ownerAccountId !== award.to || hold.coins !== award.coins) throw Error("Death award backing changed");
          payNotice(draft, award.holdId, award.to, award.coins, award.event, award.kind, award.target);
          draft.removeEmpty(award.holdId);
        }
        return saved.outcome;
      });
    }
    if (!evidence.serverVerified || !evidence.wilderness || evidence.killer === evidence.victim) throw new Error("A verified wilderness death is required");
    const { victim, killer, now: now2, lifeSequence } = evidence;
    checkedCoins(lifeSequence, "victim life");
    if (evidence.encounter) validateEncounter(evidence.encounter);
    const recovery = this.gateway.read(`combat:disconnect:${victim}`);
    const recoveryAuthorization = recovery && recovery.lifeSequence === lifeSequence && ["EXECUTING", "DEATH_CONFIRMED", "HELD"].includes(recovery.phase) ? { accountId: victim, consequenceId: recovery.consequenceId, lifeSequence } : void 0;
    return this.gateway.transact({ issuer: `death:${victim}`, sequence: lifeSequence, body: { victim, killer }, now: now2, combatLogRecovery: recoveryAuthorization }, (draft) => {
      const target = readBounty(draft, victim), outlaw = profile(draft, victim);
      if (this.isArenaAdmitted(victim)) throw new Error("Arena results cannot claim wilderness bounties");
      if (!killer) {
        releaseStreakReserve(draft, victim);
        if (target.civic) draft.move(bountyId(victim), ROYAL_FREE_HOLD, "ROYAL_TREASURY", target.civic);
        target.civic = 0;
        target.civicExpiry = 0;
        target.contributions = target.contributions.map((c) => ({ ...c, survivalForfeited: true }));
        saveBounty(draft, target);
        outlaw.streak = processStreakReset(outlaw.streak, "WILDERNESS_PVE_DEATH").newState;
        draft.state(profileId(victim), outlaw);
        return { eligible: false, payout: 0, streak: 0, ascension: false };
      }
      if (isBountyGracePeriod(now2)) {
        releaseStreakReserve(draft, victim);
        outlaw.streak = processStreakReset(outlaw.streak, "WILDERNESS_PVP_DEATH").newState;
        draft.state(profileId(victim), outlaw);
        return { eligible: false, payout: 0, streak: 0, ascension: false };
      }
      const hunter = profile(draft, killer);
      if (this.isArenaAdmitted(killer)) throw new Error("Arena results cannot claim wilderness bounties");
      const defendingHunt = draft.data(huntKey(victim, killer)) ?? draft.data(`combat:hunt:${victim}`), defenderBounty = readBounty(draft, killer);
      const encounter = evidence.encounter, killerLife = draft.data(`combat:life:${killer}`);
      const defensiveEncounter = !!encounter && encounter.initiator === victim && encounter.defender === killer && encounter.initiatorLife === lifeSequence && encounter.defenderLife === killerLife?.sequence && now2 >= encounter.lastHitAt && now2 < encounter.lastHitAt + 1e4;
      const counterKill = defensiveEncounter && defendingHunt?.target === killer && defendingHunt.episode === defenderBounty.episode && (defenderBounty.civic > 0 && now2 < defenderBounty.civicExpiry || defenderBounty.contributions.some((c) => now2 < c.expires));
      if (counterKill) {
        releaseStreakReserve(draft, victim);
        const transferred = Math.min(5, draft.account(victim).coins);
        if (transferred) {
          draft.debit(victim, transferred);
          const hold = `counter:${victim}:${lifeSequence}`;
          draft.put(hold, "BOUNTY_ESCROW", transferred);
          payNotice(draft, hold, killer, transferred, `counter_${victim}_${lifeSequence}`, "BOUNTY", victim);
          draft.removeEmpty(hold);
        }
        draft.removeEmpty(huntKey(victim, killer));
        draft.removeEmpty(`combat:hunt:${victim}`);
        const vLicenses = (draft.data(hunterLicensesKey(victim)) ?? []).filter((t) => t !== killer);
        if (vLicenses.length) draft.state(hunterLicensesKey(victim), vLicenses);
        else draft.removeEmpty(hunterLicensesKey(victim));
        queueCombatEffect(draft, killer, { id: `counter_${victim}_${lifeSequence}`, kind: "COUNTER_HEAL", healHp: 6, createdAt: now2 });
        outlaw.streak = processStreakReset(outlaw.streak, "WILDERNESS_PVP_DEATH").newState;
        draft.state(profileId(victim), outlaw);
        return { eligible: false, payout: transferred, streak: hunter.streak.currentStreak, ascension: false };
      }
      const funds = target.civic + target.contributions.reduce((sum, c) => sum + c.amount, 0);
      if (target.civic && now2 >= target.civicExpiry || target.contributions.some((c) => now2 >= c.expires)) throw new Error("Expired bounty must settle before kill receipt");
      const event = `kill_${victim}_${lifeSequence}`;
      let result;
      if (funds) {
        const acceptance = draft.data(huntKey(killer, victim)) ?? draft.data(`combat:hunt:${killer}`);
        if (acceptance?.target !== victim || acceptance.episode !== target.episode) throw new Error("Hunter has not accepted this bounty episode");
        const own = readBounty(draft, killer);
        result = processWildernessBountyKill(hunter.streak, {
          killerAccountId: killer,
          killerDisplayName: draft.account(killer).displayName,
          victimAccountId: victim,
          victimDisplayName: draft.account(victim).displayName,
          isEligibleWildernessBounty: true,
          inArena: false,
          activeCivicBountyOnKiller: own.civic,
          activePlayerBountyOnKiller: own.contributions.reduce((sum, c) => sum + c.amount, 0),
          timestamp: now2
        });
        if (result.isRampage) {
          if (own.civic) throw new Error("Civic episode already funded");
          if (!own.civic && own.contributions.length === 0) own.episode++;
          draft.move(streakReserveId(killer), bountyId(killer), "BOUNTY_ESCROW", 50, killer);
          own.civic = 50;
          own.civicExpiry = calculateBountyExpiry(now2);
          saveBounty(draft, own);
          queueRewardNotice(draft, { id: `rampage_${killer}_${lifeSequence}_${victim}`, kind: "RAMPAGE", accountId: killer, amount: 50, paidCoins: 0, pendingCoins: 0, timestamp: now2 });
        }
        if (result.isAscension) {
          const ownFunds = own.civic + own.contributions.reduce((sum, c) => sum + c.amount, 0);
          const awardHold = `ascension:${killer}`;
          draft.move(streakReserveId(killer), awardHold, "ROYAL_TREASURY", 200);
          if (ownFunds) draft.move(bountyId(killer), awardHold, "ROYAL_TREASURY", ownFunds);
          payNotice(draft, awardHold, killer, 200 + ownFunds, `ascension_${killer}_${hunter.streak.totalAscensions + 1}`, "ASCENSION");
          own.civic = 0;
          own.civicExpiry = 0;
          own.contributions = [];
          saveBounty(draft, own);
          draft.state(`combat:hall:${killer}`, result.ascensionResult.hallOfFameEntry);
        }
        hunter.streak = result.newState;
        draft.state(profileId(killer), hunter);
        if (result.killRewards) queueCombatEffect(draft, killer, { id: event, kind: "KILL_REWARDS", rewards: result.killRewards, createdAt: now2 });
        payNotice(draft, bountyId(victim), killer, funds, event, "BOUNTY", victim);
        for (const poster of new Set(target.contributions.map((contribution) => contribution.poster))) queueTrophy(
          draft,
          { key: `trophy:${poster}:${victim}:${lifeSequence}`, poster, target: victim, hunter: killer, streak: outlaw.streak.currentStreak, timestamp: now2 }
        );
        target.civic = 0;
        target.civicExpiry = 0;
        target.contributions = [];
        saveBounty(draft, target);
        revokeTargetHunts(draft, victim, target.episode);
      }
      outlaw.streak = processStreakReset(outlaw.streak, "WILDERNESS_PVP_DEATH").newState;
      draft.state(profileId(victim), outlaw);
      releaseStreakReserve(draft, victim);
      return { eligible: funds > 0, payout: funds, streak: hunter.streak.currentStreak, ascension: result?.isAscension ?? false };
    });
  }
  joinArena(accountId, mode, stake, sequence, now2, eligible) {
    if (!["1v1", "2v2"].includes(mode) || ![5, 10, 25].includes(stake) || !eligible(accountId)) throw new Error("Arena admission unavailable");
    return this.enqueueArena({ accountId, mode, stake, queuedAt: now2 }, sequence, now2, eligible);
  }
  joinCasualArena(accountId, mode, entryVitals, sequence, now2, eligible) {
    if (!["1v1", "2v2"].includes(mode) || !eligible(accountId)) throw Error("Casual admission unavailable");
    validateEntryVitals(entryVitals);
    return this.enqueueArena({ accountId, mode, stake: null, kind: "CASUAL", queuedAt: now2, entryVitals: { ...entryVitals } }, sequence, now2, eligible);
  }
  joinFfaPractice(accountId, entryVitals, sequence, now2, eligible) {
    if (!eligible(accountId)) throw Error("Join Practice requires current entrance consent and safe admission");
    validateEntryVitals(entryVitals);
    return this.enqueueArena({ accountId, mode: "ffa", stake: null, kind: "FFA", queuedAt: now2, entryVitals: { ...entryVitals } }, sequence, now2, eligible);
  }
  reserveArenaParticipant(draft, entry, matchId) {
    const p = profile(draft, entry.accountId), life = draft.data(`combat:life:${entry.accountId}`) ?? { sequence: 1, dead: false };
    if (p.arenaMatch || life.dead || entry.lifeSequence !== void 0 && life.sequence !== entry.lifeSequence || draft.data(`arena:respawn:${entry.accountId}`) || draft.data(`arena:practice_return:${entry.accountId}`) || draft.data(`combat:pending_death:${entry.accountId}`)) throw Error("Previous arena/life recovery must finish before admission");
    if (entry.kind === "CASUAL" || entry.kind === "FFA") validateEntryVitals(entry.entryVitals);
    p.arenaMatch = matchId;
    draft.state(profileId(entry.accountId), p);
    draft.state(`combat:life:${entry.accountId}`, life);
    draft.state(`arena:respawn:${entry.accountId}`, { matchId, phase: "RESERVED", lifeSequence: life.sequence });
    if (entry.entryVitals) draft.state(`arena:entry:${entry.accountId}`, { matchId, lifeSequence: life.sequence, ...entry.entryVitals });
  }
  enqueueArena(entry, sequence, now2, eligible) {
    const { accountId, mode, stake } = entry;
    return this.gateway.transact({ issuer: `arena:${accountId}`, sequence, body: { mode, stake, ...entry.kind ? { kind: entry.kind } : {} }, now: now2 }, (draft) => {
      draft.account(accountId);
      const queue = draft.data("arena:queue") ?? { entries: [], nextMatch: 1 };
      if (queue.entries.length >= 64 || queue.entries.some((e) => e.accountId === accountId) || profile(draft, accountId).arenaMatch || draft.data(`arena:respawn:${accountId}`) || draft.data(`arena:practice_return:${accountId}`) || this.pendingArenaSpawnCleanup().some((r) => r.accountId === accountId)) throw Error("Account already admitted, recovering or queue full");
      if (!eligible(accountId)) throw Error("Arena eligibility changed before confirmation");
      const life = draft.data(`combat:life:${accountId}`) ?? { sequence: 1, dead: false };
      if (life.dead || draft.data(`combat:pending_death:${accountId}`)) throw Error("Finish the current death/respawn before joining an arena");
      entry = { ...entry, lifeSequence: life.sequence };
      const reservation = draft.data(ARENA_RESERVATION), current2 = reservation ? draft.data(`arena:match:${reservation.matchId}`) : void 0;
      if (entry.kind === "FFA" && current2?.kind === "FFA" && ["QUEUED", "STAGING"].includes(current2.state) && now2 < current2.admissionClosesAt && current2.participants.length < 8) {
        const updated = addFfaParticipant(current2, { playerId: accountId, initialRating: profile(draft, accountId).elo }, now2);
        this.reserveArenaParticipant(draft, entry, current2.matchId);
        draft.put(`arena:match:${current2.matchId}`, "ARENA_ESCROW", 0, updated);
        return { queued: false, matchId: current2.matchId };
      }
      if (stake !== null) draft.debit(accountId, stake);
      draft.put(`arena:queue:${accountId}`, "ARENA_ESCROW", stake ?? 0, void 0, accountId);
      queue.entries.push(entry);
      const matchId = this.reserveReadyArena(draft, queue, now2, eligible);
      draft.state("arena:queue", queue);
      const admitted = matchId ? draft.data(`arena:match:${matchId}`)?.participants.some((p) => p.playerId === accountId) : false;
      return { queued: !admitted, ...matchId ? { matchId } : {} };
    });
  }
  reserveReadyArena(draft, queue, now2, eligible) {
    releaseArenaReservation(draft);
    if (draft.data(ARENA_RESERVATION) || this.matches().length || [...draft.holds.keys()].some((key3) => key3.startsWith("arena:spawn_cleanup:") || key3.startsWith("arena:practice_return:"))) return;
    if (!Array.isArray(queue.entries) || queue.entries.length > 64 || !Number.isSafeInteger(queue.nextMatch) || queue.nextMatch < 1 || !Number.isSafeInteger(queue.nextMatch + 1)) throw Error("Invalid arena queue");
    const groups = /* @__PURE__ */ new Map();
    for (const entry of queue.entries) {
      const life = draft.data(`combat:life:${entry.accountId}`);
      if (!eligible(entry.accountId) || life?.dead || entry.lifeSequence !== void 0 && life && life.sequence !== entry.lifeSequence) continue;
      const key3 = `${entry.kind ?? "RANKED"}:${entry.mode}:${entry.stake ?? "free"}`, group = groups.get(key3) ?? [];
      group.push(entry);
      groups.set(key3, group);
    }
    const ready = [...groups.values()].filter((g) => g.length >= (g[0].mode === "2v2" ? 4 : 2)).map((g) => g.slice(0, g[0].mode === "2v2" ? 4 : 2)).sort((a, b) => a[a.length - 1].queuedAt - b[b.length - 1].queuedAt || queue.entries.indexOf(a[0]) - queue.entries.indexOf(b[0]));
    const candidates = ready[0];
    if (!candidates) return;
    const first = candidates[0], kind = first.kind ?? "RANKED", matchId = `arena_${queue.nextMatch++}`, participants = candidates.map((entry, index3) => ({
      playerId: entry.accountId,
      team: kind === "FFA" ? `ffa_${index3}` : index3 < candidates.length / 2 ? "team_a" : "team_b",
      initialRating: profile(draft, entry.accountId).elo
    }));
    const match = createMatch(kind === "FFA" ? { matchId, kind, mode: "ffa", stakeTier: null, participants, createdAt: now2 } : kind === "CASUAL" ? { matchId, kind, mode: first.mode, stakeTier: null, participants, createdAt: now2 } : { matchId, mode: first.mode, stakeTier: first.stake, participants, createdAt: now2 });
    const key2 = `arena:match:${matchId}`;
    draft.put(key2, "ARENA_ESCROW", 0, match);
    for (const entry of candidates) {
      if (entry.stake !== null) draft.move(`arena:queue:${entry.accountId}`, key2, "ARENA_ESCROW", entry.stake);
      draft.removeEmpty(`arena:queue:${entry.accountId}`);
      this.reserveArenaParticipant(draft, entry, matchId);
    }
    draft.put(key2, "ARENA_ESCROW", isRankedMatch(match) ? match.stakeTier * candidates.length : 0, match);
    queue.entries = queue.entries.filter((e) => !candidates.includes(e));
    draft.state(ARENA_RESERVATION, { matchId });
    return matchId;
  }
  advanceArenaQueue(now2, eligible) {
    const queue = this.gateway.read("arena:queue");
    if (!queue?.entries.length) return;
    if (this.gateway.read(ARENA_RESERVATION) || this.matches().length || this.pendingArenaSpawnCleanup().length) return;
    const readyCounts = /* @__PURE__ */ new Map();
    let ready = false;
    for (const entry of queue.entries) {
      if (!eligible(entry.accountId)) continue;
      const key2 = `${entry.kind ?? "RANKED"}:${entry.mode}:${entry.stake ?? "free"}`, count2 = (readyCounts.get(key2) ?? 0) + 1;
      readyCounts.set(key2, count2);
      if (count2 >= (entry.mode === "2v2" ? 4 : 2)) ready = true;
    }
    if (!ready) return;
    const issuer = "arena_queue_advance";
    return this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { at: now2 }, now: now2 }, (draft) => {
      const current2 = draft.data("arena:queue");
      const matchId = this.reserveReadyArena(draft, current2, now2, eligible);
      draft.state("arena:queue", current2);
      return { matchId: matchId ?? null };
    }).matchId ?? void 0;
  }
  matches() {
    return [...this.gateway.engine.getLedger().publicHolds.values()].filter((h) => h.holdId.startsWith("arena:match:") && h.kind === "ARENA_ESCROW" && h.status === "HELD").map((h) => this.gateway.read(h.holdId)).filter((match) => !["SETTLED", "CANCELLED"].includes(match.state));
  }
  savePracticeState(updated, now2) {
    if (isRankedMatch(updated) || !["QUEUED", "STAGING", "ACTIVE"].includes(updated.state)) throw Error("Only a current casual admission phase can be saved here");
    const key2 = `arena:match:${updated.matchId}`, issuer = `arena_phase:${updated.matchId}`, order = ["QUEUED", "STAGING", "ACTIVE"];
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { phase: updated.state, at: now2 }, now: now2 }, (draft) => {
      const current2 = draft.data(key2);
      if (!current2 || !sameArenaRoster(current2, updated) || isRankedMatch(current2) || !order.includes(current2.state) || order.indexOf(updated.state) < order.indexOf(current2.state) || current2.participants.some((p, i) => p.isEliminated && !updated.participants[i].isEliminated || p.isWithdrawn && !updated.participants[i].isWithdrawn)) throw Error("Casual phase or participation regressed");
      draft.put(key2, "ARENA_ESCROW", 0, updated);
      return { saved: true };
    });
  }
  /** Publish inactive participation and protected return before a native
   * teleport/health write. This transition never damages or kills a player. */
  withdrawPractice(accountId, sequence, now2) {
    const matchId = this.profile(accountId).arenaMatch;
    if (!matchId) throw Error("No casual round is assigned to this player");
    const issuer = `arena_withdraw:${accountId}`;
    this.gateway.transact({ issuer, sequence, body: { matchId }, now: now2 }, (draft) => {
      const match = draft.data(`arena:match:${matchId}`), entry = draft.data(`arena:entry:${accountId}`), life = draft.data(`combat:life:${accountId}`), marker = draft.data(`arena:respawn:${accountId}`);
      if (!match || isRankedMatch(match) || !entry || entry.matchId !== matchId || !marker || marker.matchId !== matchId || !["RESERVED", "STAGING", "ADMITTED"].includes(marker.phase) || !life || life.dead || life.sequence !== entry.lifeSequence || marker.lifeSequence !== life.sequence) throw Error("Casual life or admission changed before withdrawal");
      validateEntryVitals(entry);
      const updated = recordWithdrawal(match, accountId, now2);
      draft.put(`arena:match:${matchId}`, "ARENA_ESCROW", 0, updated);
      if (marker.phase === "RESERVED") draft.state(`arena:respawn:${accountId}`, { ...marker, phase: "WITHDRAWN" });
      else {
        const pending = { version: 1, matchId, accountId, lifeSequence: life.sequence, requestedAt: now2, health: entry.health, maxHealth: entry.maxHealth, hunger: entry.hunger, saturation: entry.saturation };
        draft.state(`arena:practice_return:${accountId}`, pending);
        draft.state(`arena:respawn:${accountId}`, { ...marker, phase: "RETURN_PENDING" });
      }
      return { matchId, withdrawn: true };
    });
    return this.gateway.read(`arena:match:${matchId}`);
  }
  pendingPracticeReturns() {
    return [...this.gateway.engine.getLedger().publicHolds.keys()].filter((key2) => key2.startsWith("arena:practice_return:")).map((key2) => {
      const record = this.gateway.read(key2);
      if (!record || record.version !== 1 || key2 !== `arena:practice_return:${record.accountId}` || !record.matchId || !Number.isSafeInteger(record.lifeSequence) || record.lifeSequence < 1 || !Number.isSafeInteger(record.requestedAt) || record.requestedAt < 0) throw Error("Invalid saved casual return");
      validateEntryVitals(record);
      return record;
    });
  }
  practiceTransportProtected(accountId) {
    const marker = this.gateway.read(`arena:respawn:${accountId}`);
    return marker?.phase === "STAGING" || marker?.phase === "RETURN_PENDING";
  }
  isPracticeReturnPending(accountId) {
    return this.gateway.read(`arena:practice_return:${accountId}`) !== void 0;
  }
  acknowledgePracticeReturn(accountId, matchId, lifeSequence, now2, assertNativeReturned) {
    assertNativeReturned();
    const issuer = `arena_return:${accountId}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { matchId, lifeSequence }, now: now2 }, (draft) => {
      assertNativeReturned();
      const key2 = `arena:practice_return:${accountId}`, record = draft.data(key2), marker = draft.data(`arena:respawn:${accountId}`), life = draft.data(`combat:life:${accountId}`);
      if (!record || record.matchId !== matchId || record.lifeSequence !== lifeSequence || marker?.matchId !== matchId || marker.phase !== "RETURN_PENDING" || marker.lifeSequence !== lifeSequence || life?.sequence !== lifeSequence || life.dead) throw Error("Native casual return does not match the protected incarnation");
      draft.removeEmpty(key2);
      const match = draft.data(`arena:match:${matchId}`);
      if (match && ["SETTLED", "CANCELLED"].includes(match.state)) draft.removeEmpty(`arena:respawn:${accountId}`);
      else draft.state(`arena:respawn:${accountId}`, { ...marker, phase: "WITHDRAWN" });
      releaseArenaReservation(draft);
      return { returned: true };
    });
  }
  cancelQueue(accountId, now2) {
    const queue = this.gateway.read("arena:queue");
    if (!queue?.entries.some((e) => e.accountId === accountId)) return;
    const issuer = `arena_queue_cancel:${accountId}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { accountId }, now: now2 }, (draft) => {
      const state2 = draft.data("arena:queue"), entry = state2.entries.find((e) => e.accountId === accountId);
      if (!entry) return { refunded: 0 };
      draft.pay(`arena:queue:${accountId}`, accountId, entry.stake ?? 0, `claim:queue:${accountId}:${draft.hold(`arena:queue:${accountId}`).createdAt}`);
      draft.removeEmpty(`arena:queue:${accountId}`);
      state2.entries = state2.entries.filter((e) => e.accountId !== accountId);
      draft.state("arena:queue", state2);
      return { refunded: entry.stake ?? 0 };
    });
  }
  isArenaAdmitted(accountId) {
    const marker = this.gateway.read(`arena:respawn:${accountId}`);
    if (!marker) return !!this.profile(accountId).arenaMatch;
    if (!["RESERVED", "STAGING", "ADMITTED", "DEAD", "RETURN_PENDING", "WITHDRAWN"].includes(marker.phase) || typeof marker.matchId !== "string" || !marker.matchId || !Number.isSafeInteger(marker.lifeSequence) || marker.lifeSequence < 1) throw Error("Invalid arena admission record");
    return marker.phase !== "RESERVED" && marker.phase !== "WITHDRAWN";
  }
  isCurrentArenaReservation(accountId, matchId) {
    const marker = this.gateway.read(`arena:respawn:${accountId}`);
    const life = this.gateway.read(`combat:life:${accountId}`);
    return !!marker && marker.matchId === matchId && ["RESERVED", "STAGING", "ADMITTED"].includes(marker.phase) && !!life && life.dead === false && Number.isSafeInteger(marker.lifeSequence) && marker.lifeSequence > 0 && life.sequence === marker.lifeSequence;
  }
  refreshPracticeEntry(accountId, entryVitals, now2) {
    validateEntryVitals(entryVitals);
    const issuer = `arena_entry:${accountId}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { at: now2 }, now: now2 }, (draft) => {
      const marker = draft.data(`arena:respawn:${accountId}`), life = draft.data(`combat:life:${accountId}`);
      const match = marker && draft.data(`arena:match:${marker.matchId}`), participant = match?.participants.find((p) => p.playerId === accountId);
      if (!marker || marker.phase !== "RESERVED" || !life || life.dead || life.sequence !== marker.lifeSequence || !match || isRankedMatch(match) || !["QUEUED", "STAGING"].includes(match.state) || !participant || participant.isEliminated || participant.isWithdrawn || participant.isDisconnected) throw Error("Casual entry snapshot can only be refreshed before native admission");
      draft.state(`arena:entry:${accountId}`, { matchId: marker.matchId, lifeSequence: life.sequence, ...entryVitals });
      return { saved: true };
    });
  }
  /** Commit transport intent before native teleport. A reservation alone must
   * never restore stale queued health or move an outside waiting player. */
  preparePracticeTransport(matchId, accountIds, now2) {
    if (!accountIds.length || new Set(accountIds).size !== accountIds.length) throw Error("Invalid practice transport group");
    const issuer = `arena_transport:${matchId}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { at: now2 }, now: now2 }, (draft) => {
      const match = draft.data(`arena:match:${matchId}`);
      if (!match || isRankedMatch(match) || !["QUEUED", "STAGING"].includes(match.state)) throw Error("Practice transport phase changed");
      for (const id2 of accountIds) {
        const participant = match.participants.find((p) => p.playerId === id2), marker = draft.data(`arena:respawn:${id2}`), life = draft.data(`combat:life:${id2}`), entry = draft.data(`arena:entry:${id2}`);
        if (!participant || participant.isEliminated || participant.isWithdrawn || participant.isDisconnected || !marker || marker.matchId !== matchId || marker.phase !== "RESERVED" || !life || life.dead || life.sequence !== marker.lifeSequence || !entry || entry.matchId !== matchId || entry.lifeSequence !== life.sequence) throw Error("Practice transport identity or life changed");
        validateEntryVitals(entry);
        draft.state(`arena:respawn:${id2}`, { ...marker, phase: "STAGING" });
      }
      return { prepared: true };
    });
  }
  activateArenaAdmission(matchId, now2, accountIds) {
    const issuer = `arena_admission:${matchId}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { matchId }, now: now2 }, (draft) => {
      const match = draft.data(`arena:match:${matchId}`);
      if (!match || draft.hold(`arena:match:${matchId}`)?.coins !== (isRankedMatch(match) ? match.stakeTier * match.participants.length : 0)) throw Error("Arena collateral is unavailable");
      if (accountIds && (match.kind !== "FFA" || !accountIds.length || new Set(accountIds).size !== accountIds.length || accountIds.some((id2) => !match.participants.some((p) => p.playerId === id2)))) throw Error("Individual admission is reserved for current FFA participants");
      for (const participant of match.participants) {
        if (accountIds && !accountIds.includes(participant.playerId)) continue;
        if (participant.isEliminated || participant.isDisconnected || participant.isWithdrawn) continue;
        if (!this.isCurrentArenaReservation(participant.playerId, matchId)) throw Error("Arena reservation or player life changed before staging");
        const key2 = `arena:respawn:${participant.playerId}`, marker = draft.data(key2);
        draft.state(key2, { ...marker, phase: "ADMITTED" });
      }
      return { staged: true };
    });
  }
  recordArenaDeath(accountId, now2) {
    const marker = this.gateway.read(`arena:respawn:${accountId}`);
    if (!marker) return;
    const issuer = `death:${accountId}`;
    this.gateway.transact({ issuer, sequence: marker.lifeSequence, body: { victim: accountId, arenaMatch: marker.matchId }, now: now2 }, (draft) => {
      const saved = draft.data(`arena:respawn:${accountId}`);
      const life = draft.data(`combat:life:${accountId}`);
      if (!saved || saved.matchId !== marker.matchId || !life || life.sequence !== marker.lifeSequence) throw Error("Arena death identity changed");
      if (saved.phase === "DEAD") return { recorded: true };
      if (saved.phase !== "ADMITTED") throw Error("Invalid arena respawn phase");
      draft.state(`arena:respawn:${accountId}`, { ...saved, phase: "DEAD" });
      draft.state(`combat:life:${accountId}`, { ...life, dead: true });
      return { recorded: true };
    });
  }
  beginLife(accountId, respawn, now2) {
    checkedCoins(now2, "life timestamp");
    if (!Number.isSafeInteger(now2 + 3e4)) throw Error("Invalid respawn shield deadline");
    const key2 = `combat:life:${accountId}`, existing = this.gateway.read(key2);
    if (existing && !respawn) return existing.sequence;
    const issuer = `life:${accountId}`;
    return this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { respawn }, now: now2 }, (draft) => {
      const previous = draft.data(key2);
      if (previous && !previous.dead) return { sequence: previous.sequence };
      const sequence = (previous?.sequence ?? 0) + 1;
      checkedCoins(sequence, "player incarnation");
      const arena = draft.data(`arena:respawn:${accountId}`);
      if (respawn && arena?.phase === "DEAD") draft.removeEmpty(`arena:respawn:${accountId}`);
      draft.state(key2, { sequence, dead: false, ...this.newTermsVersion === 2 && respawn ? { spawnedAt: now2, shieldUntil: now2 + 3e4 } : {} });
      releaseArenaReservation(draft);
      return { sequence };
    }).sequence;
  }
  respawnShieldUntil(accountId, now2) {
    checkedCoins(now2, "shield observation time");
    const life = this.gateway.read(`combat:life:${accountId}`);
    if (life?.shieldUntil === void 0) return;
    if (!Number.isSafeInteger(life.spawnedAt) || life.spawnedAt < 0 || !Number.isSafeInteger(life.shieldUntil) || life.shieldUntil !== life.spawnedAt + 3e4) throw Error("Invalid respawn shield checkpoint");
    return !life.dead && now2 < life.shieldUntil ? life.shieldUntil : void 0;
  }
  /** The native producer calls this only after an authorized outgoing hit, never
   * on menu opens, joining, relogging, rejected attacks or incoming damage. */
  breakRespawnShield(accountId, lifeSequence, now2) {
    if (this.respawnShieldUntil(accountId, now2) === void 0) return;
    const issuer = `respawn_shield:${accountId}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { lifeSequence }, now: now2 }, (draft) => {
      const life = draft.data(`combat:life:${accountId}`);
      if (!life || life.dead || life.sequence !== lifeSequence) throw Error("Outgoing attack belongs to a different incarnation");
      delete life.shieldUntil;
      delete life.spawnedAt;
      draft.state(`combat:life:${accountId}`, life);
      return { removed: true };
    });
  }
  pendingDeath(evidence) {
    if (!Number.isSafeInteger(evidence.lifeSequence) || evidence.lifeSequence < 1 || !Number.isSafeInteger(evidence.now) || evidence.now < 0 || evidence.killerLifeSequence !== void 0 && (!Number.isSafeInteger(evidence.killerLifeSequence) || evidence.killerLifeSequence < 1)) throw Error("Invalid captured death identity/time");
    if (evidence.encounter) validateEncounter(evidence.encounter);
    const issuer = `death_capture:${evidence.victim}`, key2 = `combat:pending_death:${evidence.victim}`;
    const existing = this.gateway.read(key2);
    if (existing) {
      if (existing.lifeSequence === evidence.lifeSequence) return;
      throw new Error("Previous death consequence unresolved");
    }
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { life: evidence.lifeSequence }, now: evidence.now, nativeDeathCapture: { victim: evidence.victim, lifeSequence: evidence.lifeSequence } }, (draft) => {
      const life = draft.data(`combat:life:${evidence.victim}`);
      if (!life || life.dead || life.sequence !== evidence.lifeSequence) throw new Error("Death does not belong to an active incarnation");
      const saved = this.newTermsVersion === 2 ? this.captureCompetitiveDeath(draft, evidence) : evidence;
      draft.state(key2, saved);
      draft.state(`combat:life:${evidence.victim}`, { ...life, dead: true });
      return { recorded: true };
    });
  }
  resolvePendingDeaths() {
    const events = [...this.gateway.engine.getLedger().publicHolds.values()].filter((h) => h.holdId.startsWith("combat:pending_death:")).map((h) => this.gateway.read(h.holdId));
    for (const event of events) {
      this.wildernessDeath(event);
      this.cancelQueue(event.victim, Date.now());
      const issuer = `death_ack:${event.victim}`;
      this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { life: event.lifeSequence }, now: Date.now() }, (draft) => {
        draft.removeEmpty(`combat:pending_death:${event.victim}`);
        return { acknowledged: true };
      });
    }
  }
  saveArenaOutcome(outcome, now2) {
    if (outcome.state !== "GG" || !(outcome.outcome === "DRAW" || outcome.participants.some((p) => p.team === outcome.outcome)) || !Number.isSafeInteger(outcome.ggStartedAt) || outcome.ggStartedAt < outcome.createdAt) throw Error("Arena result is not final");
    const key2 = `arena:match:${outcome.matchId}`, existing = this.gateway.read(key2);
    if (!existing || !sameArenaRoster(existing, outcome)) throw Error("Arena result does not match its reserved roster");
    if (existing.state === "GG") {
      if (existing.outcome !== outcome.outcome || JSON.stringify(existing.participants) !== JSON.stringify(outcome.participants)) throw Error("A different arena result is already saved");
      return;
    }
    if (existing.state === "SETTLED") return;
    if (existing.state !== "QUEUED" && existing.state !== "STAGING" && existing.state !== "ACTIVE") throw Error("Arena result was already cancelled");
    this.gateway.transact({
      issuer: `arena_outcome:${outcome.matchId}`,
      sequence: 1,
      // The complete immutable result belongs in the authoritative match record,
      // not the bounded replay cursor (a four-player result exceeds 512 bytes).
      body: { matchId: outcome.matchId, outcome: outcome.outcome, ggStartedAt: outcome.ggStartedAt },
      now: now2
    }, (draft) => {
      const current2 = draft.data(key2);
      if (!current2 || !sameArenaRoster(current2, outcome) || draft.hold(key2)?.coins !== (isRankedMatch(outcome) ? outcome.stakeTier * outcome.participants.length : 0)) throw Error("Arena result collateral changed");
      draft.put(key2, "ARENA_ESCROW", draft.hold(key2).coins, outcome);
      return { saved: true };
    });
  }
  settleSavedArenaOutcomes(now2) {
    for (const match of this.matches()) if (match.state === "GG" && Number.isSafeInteger(match.ggStartedAt) && now2 >= match.ggStartedAt + 6e3) this.settleArena(match, now2);
  }
  settleArena(outcome, now2) {
    const issuer = `arena_result:${outcome.matchId}`;
    this.gateway.transact({ issuer, sequence: 1, body: { matchId: outcome.matchId, outcome: outcome.outcome ?? "CANCELLED" }, now: now2 }, (draft) => {
      const key2 = `arena:match:${outcome.matchId}`, original = draft.data(key2);
      if (!original || !sameArenaRoster(original, outcome)) throw new Error("Arena outcome does not match reserved entrants");
      if (original.state === "GG" && (outcome.state === "CANCELLED" || original.outcome !== outcome.outcome)) throw Error("A saved arena result cannot be replaced or refunded");
      const settled = outcome.state === "CANCELLED" ? cancelMatch(original, outcome.cancelReason ?? "Interrupted", now2) : outcome.state === "SETTLED" ? outcome : settleMatch(outcome, now2);
      const result = settled.settlement;
      if (!result) throw new Error("Arena outcome not final");
      if (draft.hold(key2)?.coins !== result.totalPot) throw new Error("Arena collateral mismatch");
      for (const player of result.playerSettlements) {
        draft.pay(key2, player.playerId, player.payout + player.refund, `claim:${outcome.matchId}:${player.playerId}`);
        draft.state(`arena:spawn_cleanup:${outcome.matchId}:${player.playerId}`, { matchId: outcome.matchId, accountId: player.playerId });
        const p = profile(draft, player.playerId);
        delete p.arenaMatch;
        const arena = draft.data(`arena:respawn:${player.playerId}`);
        if (!isRankedMatch(settled) && arena && ["ADMITTED", "STAGING"].includes(arena.phase)) {
          const entry = draft.data(`arena:entry:${player.playerId}`), life = draft.data(`combat:life:${player.playerId}`);
          if (!entry || entry.matchId !== outcome.matchId || entry.lifeSequence !== arena.lifeSequence || life?.sequence !== arena.lifeSequence || life.dead) throw Error("Casual terminal return snapshot or live incarnation changed");
          validateEntryVitals(entry);
          draft.state(`arena:practice_return:${player.playerId}`, { version: 1, accountId: player.playerId, matchId: outcome.matchId, lifeSequence: life.sequence, requestedAt: now2, health: entry.health, maxHealth: entry.maxHealth, hunger: entry.hunger, saturation: entry.saturation });
          draft.state(`arena:respawn:${player.playerId}`, { ...arena, phase: "RETURN_PENDING" });
        } else if (arena?.phase === "ADMITTED" || arena?.phase === "RESERVED" || arena?.phase === "WITHDRAWN") draft.removeEmpty(`arena:respawn:${player.playerId}`);
        if (settled.state !== "CANCELLED" && isRankedMatch(settled)) {
          p.elo = player.newRating;
          if (result.outcome === "DRAW") p.arenaDraws++;
          else if (player.payout > 0) p.arenaWins++;
          else p.arenaLosses++;
        }
        draft.state(profileId(player.playerId), p);
      }
      draft.reduce(key2, result.houseFee);
      draft.routeFee(result.houseFee);
      draft.put(key2, "ARENA_ESCROW", 0, settled);
      return { matchId: outcome.matchId, settled: true };
    });
  }
  pendingArenaSpawnCleanup() {
    return [...this.gateway.engine.getLedger().publicHolds.keys()].filter((key2) => key2.startsWith("arena:spawn_cleanup:")).map((key2) => {
      const entry = this.gateway.read(key2);
      if (!entry || typeof entry.matchId !== "string" || !entry.matchId || typeof entry.accountId !== "string" || !entry.accountId || key2 !== `arena:spawn_cleanup:${entry.matchId}:${entry.accountId}`) throw Error("Invalid arena spawn cleanup record");
      return entry;
    });
  }
  acknowledgeArenaSpawnCleanup(matchId, accountId, now2) {
    const key2 = `arena:spawn_cleanup:${matchId}:${accountId}`;
    if (!this.gateway.read(key2)) return;
    const issuer = `arena_spawn_ack:${accountId}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { matchId }, now: now2 }, (draft) => {
      const entry = draft.data(key2);
      if (!entry || entry.matchId !== matchId || entry.accountId !== accountId) throw Error("Arena spawn cleanup identity changed");
      draft.removeEmpty(key2);
      if (draft.data(`arena:entry:${accountId}`)?.matchId === matchId) draft.removeEmpty(`arena:entry:${accountId}`);
      releaseArenaReservation(draft);
      return { acknowledged: true };
    });
  }
  beginIssuanceWrite(hunter, target, episode, now2) {
    const issuer = `hunt_native:${hunter}`;
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { target, episode }, now: now2 }, (draft) => {
      beginHuntNativeWrite(draft, hunter, target, episode, now2);
      return { started: true };
    });
  }
  recordIssuanceDelivery(hunter, target, episode, witness, now2) {
    const issuer = `hunt_deliv:${hunter}`;
    return this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { target, episode, action: "witness_delivery" }, now: now2 }, (draft) => {
      return witnessHuntDelivery(draft, hunter, target, episode, witness, now2);
    });
  }
  recordIssuanceSpaceBlocked(hunter, target, episode, now2, reason = "INVENTORY_FULL") {
    const issuer = `hunt_space:${hunter}`;
    return this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { target, episode, action: "space_blocked" }, now: now2 }, (draft) => {
      return recordHuntSpaceBlocked(draft, hunter, target, episode, now2, reason);
    });
  }
  recordIssuanceAmbiguousBlocked(hunter, target, episode, reason, now2) {
    const issuer = `hunt_ambig:${hunter}`;
    return this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { target, episode, reason, action: "ambig_blocked" }, now: now2 }, (draft) => {
      return recordHuntAmbiguousBlocked(draft, hunter, target, episode, reason, now2);
    });
  }
  getIssuance(hunter, target, episode) {
    return getHuntIssuance(this.gateway, hunter, target, episode);
  }
  hunterIssuances(hunter) {
    return getHunterIssuances(this.gateway, hunter);
  }
};

// source/server-addons/economy/src/core/evening_coordinator.ts
var STATE = "evening:state";
var ACTIVITY = "evening:activity";
function time2(now2) {
  if (!Number.isSafeInteger(now2) || now2 < 0) throw Error("Invalid evening clock");
}
function activity(value) {
  if (value && (value.version !== 1 || !Number.isSafeInteger(value.generation) || value.generation < 1 || !Number.isSafeInteger(value.observedAt) || value.observedAt < 0)) throw Error("Invalid evening commit witness");
  return value;
}
function state(value, now2) {
  const current2 = value ?? { version: 1, dateKey: utcEpochToChicagoCivil(now2).dateKey, stage: 0, notices: [] };
  parseDateKey(current2.dateKey);
  if (current2.activeWeek) weekFromKey(current2.activeWeek);
  if (current2.lastClosedWeek) weekFromKey(current2.lastClosedWeek);
  if (current2.version !== 1 || ![0, 1, 2, 3].includes(current2.stage) || !Array.isArray(current2.notices) || current2.notices.length > 32 || new Set(current2.notices.map((n) => n.id)).size !== current2.notices.length) throw Error("Invalid evening checkpoint");
  for (const notice of current2.notices) {
    parseDateKey(notice.dateKey);
    time2(notice.at);
    if (!["HUNT_PAUSED", "CENTER_INVITATION", "WILDERNESS_PEACE", "HUNT_RESUMED"].includes(notice.kind) || notice.id !== `${notice.dateKey}:${notice.kind}`) throw Error("Invalid evening notice");
  }
  return current2;
}
var EveningCoordinator = class {
  constructor(gateway, port2) {
    this.gateway = gateway;
    this.port = port2;
    this.weekly = new WeeklyCompetition(gateway);
    this.uninstall = gateway.engine.installFinancialCoordinator(this, () => port2.now());
  }
  busy = false;
  weekly;
  uninstall;
  dispose() {
    this.uninstall();
  }
  /** Every committed root carries its own generation/time witness. An older
   * source writing without the guard cannot silently certify a missed cutoff. */
  beforeCommit(ledger, now2) {
    if (!ledger.publicHolds.has("competition:launch")) return;
    time2(now2);
    const previous = ledger.publicHolds.get(ACTIVITY), old = previous?.payload ? activity(JSON.parse(previous.payload).data) : void 0;
    if (previous && (previous.kind !== "SERVICE_STATE" || previous.coins !== 0 || previous.status !== "HELD" || previous.ownerAccountId)) throw Error("Evening commit witness identity changed");
    if (old && now2 < old.observedAt) throw Error("Evening clock regressed before commit");
    if (!previous && ledger.publicHolds.size >= 8192) throw Error("No capacity for the evening commit witness");
    const witness = { version: 1, generation: ledger.generation + 1, observedAt: now2 };
    ledger.publicHolds.set(ACTIVITY, validatePublicHold({
      holdId: ACTIVITY,
      kind: "SERVICE_STATE",
      coins: 0,
      status: "HELD",
      revision: (previous?.revision ?? 0) + 1,
      createdAt: previous?.createdAt ?? now2,
      payload: JSON.stringify({ version: 1, data: witness })
    }));
  }
  tick() {
    this.beforeEntry(this.port.now());
  }
  beforeEntry(now2) {
    if (this.busy) return;
    time2(now2);
    const witness = activity(this.gateway.read(ACTIVITY));
    if (witness && now2 < witness.observedAt) throw Error("Evening clock regressed; admissions remain closed");
    if (!this.gateway.ready) {
      const current2 = this.gateway.read(STATE);
      if (current2?.activeWeek && now2 >= weekFromKey(current2.activeWeek).cutoffAt) throw Error("A due weekly cutoff must be reviewed after financial recovery; later transactions cannot change its standings");
      return;
    }
    const launch = this.weekly.launch();
    if (!launch) return;
    this.busy = true;
    try {
      let current2 = state(this.gateway.read(STATE), now2);
      if (current2.activeWeek && now2 >= weekFromKey(current2.activeWeek).cutoffAt) {
        const week2 = weekFromKey(current2.activeWeek), ledger = this.gateway.engine.getLedger();
        const verified3 = !!witness && witness.generation === ledger.generation && witness.observedAt >= week2.startAt && witness.observedAt < week2.cutoffAt;
        this.closeWeek(current2.activeWeek, now2, verified3 ? void 0 : "Persisted pre-cutoff history cannot be verified. Review the paired historical snapshot; current balances cannot replace it.");
        current2 = state(this.gateway.read(STATE), now2);
      }
      this.weekly.expireCharters(now2);
      const window = eveningWindow(now2), week = competitionWeek(now2), next = { ...current2, notices: [...current2.notices] };
      if (week.open && now2 >= launch.firstWeekStartAt && current2.lastClosedWeek !== week.weekKey) next.activeWeek = week.weekKey;
      const stage = now2 >= window.cutoffAt ? 3 : now2 >= window.invitationAt ? 2 : now2 >= window.warningAt ? 1 : 0;
      if (window.dateKey < current2.dateKey || window.dateKey === current2.dateKey && stage < current2.stage) throw Error("Evening stage clock regressed");
      if (window.dateKey !== current2.dateKey || stage !== current2.stage) {
        const kind = stage === 3 ? "WILDERNESS_PEACE" : stage === 2 ? "CENTER_INVITATION" : stage === 1 ? "HUNT_PAUSED" : current2.stage === 3 ? "HUNT_RESUMED" : void 0;
        next.dateKey = window.dateKey;
        next.stage = stage;
        if (kind) next.notices.push({ id: `${window.dateKey}:${kind}`, kind, dateKey: window.dateKey, at: now2 });
        next.notices = next.notices.slice(-32);
      }
      if (JSON.stringify(next) !== JSON.stringify(current2) || !this.gateway.read(STATE)) {
        const issuer = "evening_checkpoint";
        this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { date: next.dateKey, stage: next.stage, week: next.activeWeek ?? null }, now: now2 }, (draft) => {
          draft.state(STATE, next);
          return { recorded: true };
        });
      }
    } finally {
      this.busy = false;
    }
  }
  closeWeek(weekKey, now2, unverifiedReason) {
    const issuer = `weekly_cutoff:${weekKey}`, request = { issuer, sequence: this.gateway.nextSequence(issuer), body: { weekKey }, now: now2 };
    const close = (draft, reason) => {
      const result = reason ? this.weekly.holdCutoff(draft, weekKey, now2, reason) : this.weekly.freezeCutoff(draft, weekKey, now2, this.port.verifiedWealth());
      const checkpoint = state(draft.data(STATE), now2);
      if (checkpoint.activeWeek !== weekKey) throw Error("Observed competition week changed before cutoff");
      delete checkpoint.activeWeek;
      checkpoint.lastClosedWeek = weekKey;
      draft.state(STATE, checkpoint);
      return { weekKey, status: result.status };
    };
    try {
      this.gateway.transact(request, (draft) => close(draft, unverifiedReason));
    } catch (error) {
      if (!this.gateway.ready) throw error;
      this.gateway.transact(request, (draft) => close(draft, `Cutoff snapshot unavailable: ${String(error).slice(0, 250)}`));
    }
  }
  notices() {
    return state(this.gateway.read(STATE), this.port.now()).notices;
  }
  acknowledgeNotices(ids, now2) {
    time2(now2);
    if (!Array.isArray(ids) || ids.length > 8 || ids.some((id2) => typeof id2 !== "string")) throw Error("Acknowledge at most eight evening notices");
    const issuer = "evening_notices";
    this.gateway.transact({ issuer, sequence: this.gateway.nextSequence(issuer), body: { ids }, now: now2 }, (draft) => {
      const current2 = state(draft.data(STATE), now2);
      current2.notices = current2.notices.filter((n) => !ids.includes(n.id));
      draft.state(STATE, current2);
      return { acknowledged: true };
    });
  }
};

// source/server-addons/economy/src/gameplay/daily_wealth_announcements.ts
import { world as world15, system as system11 } from "@minecraft/server";
function truncateSurrogateSafe(str, maxLength = 32) {
  if (str.length <= maxLength) return str;
  const code = str.charCodeAt(maxLength - 1);
  if (code >= 55296 && code <= 56319) {
    return str.slice(0, maxLength - 1);
  }
  return str.slice(0, maxLength);
}

// source/server-addons/economy/src/gameplay/verified_wealth_snapshot.ts
var registeredContributionAdapter;
function getAccountRequestHolds(accountId, platform) {
  const adapter = registeredContributionAdapter ?? platform.wealthContributionAdapter;
  if (adapter) {
    const value = adapter.getOwnFundedRequestHolds(accountId, platform);
    if (!Number.isSafeInteger(value) || value < 0) throw new Error("Unverified request reward balance");
    return value;
  }
  const monetary = platform.engine.getLedger().monetary;
  if (monetary && monetary.jobHeldCoins !== 0) throw new Error("Request ownership snapshot is unavailable");
  return 0;
}
function sanitizeSafeDisplayName(rawName) {
  if (typeof rawName !== "string") return "Unknown";
  let cleaned = rawName.replace(/§./g, "");
  cleaned = cleaned.replace(/[\r\n\x00-\x1f\x7f-\x9f]/g, " ");
  cleaned = cleaned.replace(/\s+/g, " ").trim();
  cleaned = truncateSurrogateSafe(cleaned, 32);
  return cleaned.length > 0 ? cleaned : "Unknown";
}
function computeRankedWealthEntries(platform) {
  const entries = [];
  try {
    const ledger = platform.engine?.getLedger();
    if (!ledger?.accounts) throw new Error("Account snapshot unavailable");
    const accounts = Array.from(ledger.accounts.values());
    for (const acc of accounts) {
      if (!acc || typeof acc.accountId !== "string" || !acc.accountId) throw new Error("Invalid account identity");
      if (!Number.isSafeInteger(acc.coins) || acc.coins < 0 || !Number.isSafeInteger(acc.pendingCoins) || acc.pendingCoins < 0) throw new Error("Invalid account balance");
      const available = acc.coins;
      const pending = acc.pendingCoins;
      const holds = getAccountRequestHolds(acc.accountId, platform);
      const totalWealth2 = available + pending + holds;
      if (!Number.isSafeInteger(totalWealth2) || totalWealth2 < 0) throw new Error("Wealth overflow");
      entries.push({
        accountId: acc.accountId,
        displayName: sanitizeSafeDisplayName(acc.displayName),
        totalWealth: totalWealth2,
        availableCoins: available,
        pendingCoins: pending,
        holdCoins: holds
      });
    }
  } catch (error) {
    throw error;
  }
  entries.sort(
    (a, b) => b.totalWealth - a.totalWealth || (a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0)
  );
  return entries;
}
function getVerifiedWealthRanking(platform) {
  if (!platform || !platform.engine) {
    return { status: "unhealthy", reason: "Platform or engine unavailable" };
  }
  let diag;
  try {
    diag = platform.engine.getDiagnostics();
  } catch (err) {
    return { status: "unhealthy", reason: `Failed to retrieve engine diagnostics: ${String(err)}` };
  }
  if (!diag) {
    return { status: "unhealthy", reason: "Engine diagnostics missing" };
  }
  if (!diag.healthy || !diag.invariantHolds || diag.discrepancyCoins !== 0) {
    return {
      status: "unhealthy",
      reason: `Engine unhealthy or monetary invariant failed (healthy=${diag.healthy}, invariantHolds=${diag.invariantHolds}, discrepancy=${diag.discrepancyCoins})`
    };
  }
  if (diag.warnings && diag.warnings.some(
    (w) => w.includes("DATA_CORRUPTION") || w.includes("INVARIANT_DISCREPANCY") || w.includes("GATEWAY_FROZEN")
  )) {
    return {
      status: "unhealthy",
      reason: `Diagnostics warnings indicate corruption or frozen state: ${diag.warnings.join("; ")}`
    };
  }
  let ledger;
  try {
    ledger = platform.engine.getLedger();
  } catch (err) {
    return { status: "unhealthy", reason: `Failed to access ledger: ${String(err)}` };
  }
  if (!ledger || ledger.corrupted) {
    return { status: "unhealthy", reason: `Ledger corrupted or missing: ${ledger?.corruptionReason ?? "unknown"}` };
  }
  const engineAny = platform.engine;
  if (engineAny.frozen === true) {
    return { status: "unhealthy", reason: `Gateway frozen: ${engineAny.freezeReason ?? "unknown"}` };
  }
  if (engineAny.fencedOpIds && engineAny.fencedOpIds.size > 0) {
    return { status: "unhealthy", reason: `Fenced operations pending: ${engineAny.fencedOpIds.size}` };
  }
  try {
    return { status: "healthy", entries: computeRankedWealthEntries(platform) };
  } catch (error) {
    return { status: "unhealthy", reason: String(error) };
  }
}

// source/reviews/competitive-survival-2026-10-28/native_support.ts
import { system as system12 } from "@minecraft/server";
var wait2 = (ticks) => new Promise((resolve) => system12.runTimeout(resolve, ticks));
function assert(value, message) {
  if (!value) throw Error(message);
}
var QualificationStorage = class {
  native = new WorldStoragePort();
  prefix;
  constructor(scope) {
    assert(/^[-a-z0-9_]{1,48}$/.test(scope), "Invalid qualification storage scope");
    this.prefix = `qualification_${scope}:`;
  }
  loadShard(key2) {
    return this.native.loadShard(this.prefix + key2);
  }
  saveShard(key2, data) {
    this.native.saveShard(this.prefix + key2, data);
  }
  deleteShard(key2) {
    this.native.deleteShard(this.prefix + key2);
  }
  listShardKeys(prefix = "") {
    return this.native.listShardKeys(this.prefix + prefix).map((key2) => key2.slice(this.prefix.length));
  }
};

// source/reviews/competitive-survival-2026-10-28/policy_finance_service.ts
var KEY4 = "qualification:competitive_policy_finance";
var LAUNCH2 = chicagoCivilToUtcEpoch(2026, 10, 28, 12, 0).epochMs;
function engine(scope) {
  const value = new EconomyEngine(new QualificationStorage(scope), {}, new MinecraftInventory(), { storageBackend: "cow" });
  assert(value.initialize().ok, "Native policy fixture financial root could not initialize");
  return value;
}
function verified2(platform, value) {
  assert(value.getLedger().monetary.jobHeldCoins === 0, "Native policy fixture unexpectedly contains request holds");
  const snapshot = getVerifiedWealthRanking({ ...platform, engine: value, wealthContributionAdapter: void 0 });
  assert(snapshot.status === "healthy", "Native policy wealth adapter is not verified");
  return snapshot.entries;
}
function verifyStoppedNativePolicyFinance(platform, receipt) {
  const raw = world16.getDynamicProperty(KEY4);
  assert(typeof raw === "string", "Stopped policy financial checkpoint missing");
  const saved = JSON.parse(raw);
  assert(saved.version === 1 && saved.actors.length === 3, "Stopped policy checkpoint malformed");
  const [a, b, admin] = saved.actors;
  const promises = engine("policy_promises"), current2 = new CombatServices(new FinancialGateway(promises), 2), contributions = current2.bounties().find((row) => row.target === admin).contributions;
  assert(JSON.stringify(contributions[0]) === saved.oldContribution && JSON.stringify(contributions[1]) === saved.newContribution && promises.getLedger().publicHolds.get(`combat:bounty:${admin}`)?.coins === 40, "Stopped native promises changed terms or backing");
  current2.settleExpired(saved.oldExpiry);
  assert(promises.getAccount(admin).coins === 110 && promises.getAccount(a).coins === 88 && promises.getAccount(b).coins === 78 && promises.getLedger().publicHolds.get(`combat:bounty:${admin}`)?.coins === 20, "Stopped old2130promise settled using new terms");
  current2.settleExpired(saved.newExpiry);
  current2.settleExpired(saved.newExpiry + 1);
  assert(promises.getAccount(admin).coins === 120 && promises.getAccount(a).coins === 88 && promises.getAccount(b).coins === 88, "Stopped new2200promise was lost or paid twice");
  const cycles = engine("policy_cycles"), cycleGateway = new FinancialGateway(cycles), cycleService = new CombatServices(cycleGateway, 2);
  cycleService.resolvePendingDeaths();
  cycleService.resolvePendingDeaths();
  assert(cycles.getAccount(saved.cycles.owner).coins === saved.cycles.coins && cycles.getLedger().reserveDiamonds === saved.cycles.reserveDiamonds && JSON.stringify(cycleGateway.read(`combat:hall:${saved.cycles.owner}`)) === saved.cycles.hall && cycles.getDiagnostics().invariantHolds, "Stopped old/new cycles replayed rewards or lost backing");
  const value = engine("policy_weekly"), gateway = new FinancialGateway(value), weekly = new WeeklyCompetition(gateway), coordinator = new EveningCoordinator(gateway, { now: () => saved.weekly.now, verifiedWealth: () => verified2(platform, value) });
  try {
    coordinator.tick();
    coordinator.tick();
    assert(JSON.stringify(weekly.result(saved.weekly.week)) === saved.weekly.result && saved.weekly.teams.every((id2, index3) => JSON.stringify(weekly.teamSnapshot(saved.weekly.week, id2)) === saved.weekly.snapshots[index3]), "Stopped native weekly cutoff recalculated its frozen winners or roster");
    const caches = new WeeklyHuntingCaches(gateway);
    for (const [index3, team] of saved.weekly.teams.entries()) {
      const id2 = `competition:charter:${saved.weekly.week}:${team}`;
      assert(JSON.stringify(gateway.read(id2)) === saved.weekly.charters[index3] && value.getLedger().publicHolds.get(id2)?.coins === 20 && caches.record(saved.weekly.cacheIds[index3]).recipient === [a, b][index3] && caches.record(saved.weekly.cacheIds[index3]).status === "PENDING", "Stopped native tied prizes lost their original backing or recipients");
    }
    assert(!weekly.fundCharters(saved.weekly.now) && saved.actors.every((id2, index3) => value.getAccount(id2).coins === saved.weekly.balances[index3]) && value.getDiagnostics().invariantHolds && promises.getDiagnostics().invariantHolds, "Stopped native policy replayed awards or changed coin conservation");
    receipt.checks.nativeCompetitionStoppedRecovery = true;
  } finally {
    coordinator.dispose();
  }
}

// source/reviews/competitive-survival-2026-10-28/policy_world_service.ts
import { world as world26, system as system19, GameMode, EntityDamageCause, PlayerPermissionLevel as PlayerPermissionLevel7 } from "@minecraft/server";

// source/server-addons/economy/src/gameplay/crown_auction_ui.ts
import { ActionFormData, MessageFormData, ModalFormData } from "@minecraft/server-ui";

// source/server-addons/economy/src/gameplay/item_icons.generated.ts
var ITEM_DIRECT = new Set("acacia_chest_boat acacia_hanging_sign amethyst_shard angler_pottery_sherd apple archer_pottery_sherd armadillo_scute armor_stand arms_up_pottery_sherd arrow bamboo bamboo_chest_raft bamboo_door bamboo_hanging_sign bamboo_raft bamboo_sign beetroot beetroot_soup birch_chest_boat birch_hanging_sign black_cushion blade_pottery_sherd blaze_powder blaze_rod blue_cushion blue_egg bolt_armor_trim_smithing_template bone bordure_indented_banner_pattern bowl bread breeze_rod brewer_pottery_sherd brewing_stand brick brown_cushion brown_egg brush bundle burn_pottery_sherd bush cake campfire carrot carrot_on_a_stick cauldron chainmail_boots chainmail_chestplate chainmail_helmet chainmail_leggings charcoal cherry_boat cherry_chest_boat cherry_door cherry_hanging_sign cherry_sign chorus_fruit clay_ball coal coast_armor_trim_smithing_template comparator cookie copper_axe copper_boots copper_chain copper_chestplate copper_door copper_helmet copper_hoe copper_horse_armor copper_ingot copper_lantern copper_leggings copper_nugget copper_pickaxe copper_shovel copper_sword creeper_banner_pattern crimson_door crimson_hanging_sign cyan_cushion danger_pottery_sherd dark_oak_chest_boat dark_oak_hanging_sign diamond diamond_axe diamond_boots diamond_chestplate diamond_helmet diamond_hoe diamond_horse_armor diamond_leggings diamond_pickaxe diamond_shovel diamond_sword disc_fragment_5 dried_kelp dune_armor_trim_smithing_template echo_shard egg elytra emerald end_crystal ender_eye ender_pearl experience_bottle explorer_pottery_sherd exposed_copper_chain exposed_copper_door exposed_copper_lantern eye_armor_trim_smithing_template feather field_masoned_banner_pattern firefly_bush flint flint_and_steel flow_armor_trim_smithing_template flow_banner_pattern flow_pottery_sherd flower_banner_pattern flower_pot friend_pottery_sherd ghast_tear globe_banner_pattern glow_berries glowstone_dust goat_horn gold_ingot gold_nugget gray_cushion green_cushion gunpowder guster_banner_pattern guster_pottery_sherd hanging_roots heart_pottery_sherd heartbreak_pottery_sherd honey_bottle honeycomb hopper host_armor_trim_smithing_template howl_pottery_sherd iron_axe iron_boots iron_chestplate iron_helmet iron_hoe iron_horse_armor iron_ingot iron_leggings iron_nugget iron_pickaxe iron_shovel iron_sword jungle_chest_boat jungle_hanging_sign kelp lantern lead leaf_litter leather leather_boots leather_chestplate leather_helmet leather_horse_armor leather_leggings lever light_block_0 light_block_1 light_block_10 light_block_11 light_block_12 light_block_13 light_block_14 light_block_15 light_block_2 light_block_3 light_block_4 light_block_5 light_block_6 light_block_7 light_block_8 light_block_9 light_blue_cushion light_gray_cushion lime_cushion mace magenta_cushion magma_cream mangrove_boat mangrove_chest_boat mangrove_door mangrove_hanging_sign mangrove_propagule mangrove_sign miner_pottery_sherd mojang_banner_pattern mourner_pottery_sherd mushroom_stew music_disc_bounce music_disc_creator music_disc_creator_music_box music_disc_lava_chicken music_disc_precipice music_disc_relic music_disc_tears name_tag nether_sprouts nether_star nether_wart netherbrick netherite_axe netherite_boots netherite_chestplate netherite_helmet netherite_hoe netherite_horse_armor netherite_ingot netherite_leggings netherite_pickaxe netherite_scrap netherite_shovel netherite_sword netherite_upgrade_smithing_template oak_chest_boat oak_hanging_sign ominous_bottle ominous_trial_key orange_cushion oxidized_copper_chain oxidized_copper_door oxidized_copper_lantern painting pale_oak_boat pale_oak_chest_boat pale_oak_door pale_oak_hanging_sign pale_oak_sign paper phantom_membrane piglin_banner_pattern pink_cushion pink_petals pitcher_pod plenty_pottery_sherd poplar_boat poplar_chest_boat poplar_door poplar_hanging_sign poplar_sign potato prismarine_crystals prismarine_shard prize_pottery_sherd pumpkin_pie purple_cushion quartz rabbit_foot rabbit_hide rabbit_stew raiser_armor_trim_smithing_template raw_copper raw_gold raw_iron red_cushion repeater resin_brick resin_clump rib_armor_trim_smithing_template rotten_flesh saddle scrape_pottery_sherd sea_pickle sentry_armor_trim_smithing_template shaper_armor_trim_smithing_template sheaf_pottery_sherd shears shelter_pottery_sherd shulker_shell silence_armor_trim_smithing_template skull_banner_pattern skull_pottery_sherd sniffer_egg snort_pottery_sherd snout_armor_trim_smithing_template snowball soul_campfire soul_lantern spider_eye spire_armor_trim_smithing_template spruce_chest_boat spruce_hanging_sign spyglass stick stone_axe stone_hoe stone_pickaxe stone_shovel stone_sword straw_bed string sugar suspicious_stew sweet_berries tide_armor_trim_smithing_template torchflower_seeds trial_key trident turtle_egg turtle_helmet vex_armor_trim_smithing_template ward_armor_trim_smithing_template warped_door warped_fungus_on_a_stick warped_hanging_sign wayfinder_armor_trim_smithing_template weathered_copper_chain weathered_copper_door weathered_copper_lantern wheat white_cushion wild_armor_trim_smithing_template wildflowers wind_charge wolf_armor yellow_cushion".split(" "));
var BLOCK_DIRECT = new Set("acacia_shelf acacia_trapdoor amethyst_block amethyst_cluster azalea_leaves bamboo_block bamboo_fence bamboo_fence_gate bamboo_mosaic bamboo_planks bamboo_shelf bamboo_trapdoor barrier bedrock birch_shelf birch_trapdoor blackstone blue_ice bookshelf budding_amethyst cactus_flower calcite cherry_leaves cherry_planks cherry_sapling cherry_shelf cherry_trapdoor chiseled_cinnabar chiseled_copper chiseled_nether_bricks chiseled_polished_blackstone chiseled_resin_bricks chiseled_sulfur chiseled_tuff chiseled_tuff_bricks chorus_flower chorus_plant cinnabar cinnabar_bricks clay coal_block coal_ore coarse_dirt cobblestone copper_bars copper_block copper_bulb copper_grate copper_ore copper_torch copper_trapdoor cracked_nether_bricks cracked_polished_blackstone_bricks crimson_fungus crimson_roots crimson_shelf crying_obsidian cut_copper dark_oak_shelf dark_oak_trapdoor deadbush diamond_block diamond_ore dirt dirt_with_roots dragon_egg dripstone_block emerald_block emerald_ore end_bricks end_rod end_stone exposed_chiseled_copper exposed_copper exposed_copper_bars exposed_copper_bulb exposed_copper_grate exposed_copper_trapdoor exposed_cut_copper exposed_lightning_rod gilded_blackstone glass glow_lichen glowstone gold_block gold_ore golden_dandelion gravel hardened_clay heavy_core ice iron_bars iron_block iron_ore iron_trapdoor jungle_shelf jungle_trapdoor ladder lapis_block lapis_ore large_amethyst_bud lightning_rod magma mangrove_planks mangrove_shelf mangrove_trapdoor medium_amethyst_bud mob_spawner moss_block mud mud_bricks nether_brick nether_gold_ore nether_wart_block netherite_block netherrack noteblock oak_shelf obsidian orange_poplar_leaves oxidized_chiseled_copper oxidized_copper oxidized_copper_bars oxidized_copper_bulb oxidized_copper_grate oxidized_copper_trapdoor oxidized_cut_copper oxidized_lightning_rod packed_mud pale_moss_block pale_oak_leaves pale_oak_planks pale_oak_sapling pale_oak_shelf pale_oak_trapdoor polished_blackstone polished_blackstone_bricks polished_cinnabar polished_sulfur polished_tuff poplar_planks poplar_sapling poplar_shelf poplar_trapdoor potent_sulfur prismarine_bricks purpur_block purpur_pillar quartz_bricks quartz_ore raw_copper_block raw_gold_block raw_iron_block red_nether_brick red_poplar_leaves red_sand red_shrub redstone_block redstone_ore resin_block resin_bricks sand sculk sculk_vein sea_lantern short_dry_grass shroomlight slime small_amethyst_bud smooth_basalt snow soul_sand soul_soil soul_torch sponge spruce_shelf spruce_trapdoor stone stripped_acacia_log stripped_bamboo_block stripped_birch_log stripped_dark_oak_log stripped_jungle_log stripped_oak_log stripped_spruce_log structure_block structure_void sulfur sulfur_bricks tall_dry_grass tinted_glass torchflower trapdoor tuff tuff_bricks warped_fungus warped_roots warped_shelf warped_wart_block weathered_chiseled_copper weathered_copper weathered_copper_bars weathered_copper_bulb weathered_copper_grate weathered_copper_trapdoor weathered_cut_copper weathered_lightning_rod web yellow_poplar_leaves".split(" "));

// source/server-addons/economy/src/runtime/owned_combat_effects.ts
import { system as system13 } from "@minecraft/server";
var BOOT = `combat_${Date.now()}_${Math.random().toString(36).slice(2)}`;

// source/server-addons/economy/src/runtime/combat_trophies.ts
import { ItemStack as ItemStack8, EquipmentSlot } from "@minecraft/server";

// source/server-addons/economy/src/gameplay/financial_gameplay.ts
import { world as world23, system as system17, PlayerPermissionLevel as PlayerPermissionLevel6, ItemStack as ItemStack11, ItemLockMode } from "@minecraft/server";
import { ActionFormData as ActionFormData7, ModalFormData as ModalFormData4, MessageFormData as MessageFormData6 } from "@minecraft/server-ui";

// source/server-addons/economy/src/runtime/team_base_bridge.ts
import { system as system14, world as world17 } from "@minecraft/server";

// source/server-addons/economy/src/gameplay/ui/menu.ts
import { ActionFormData as ActionFormData2, FormCancelationReason, MessageFormData as MessageFormData2 } from "@minecraft/server-ui";

// source/server-addons/economy/src/gameplay/teams_ui.ts
import { PlayerPermissionLevel as PlayerPermissionLevel3 } from "@minecraft/server";
import { ActionFormData as ActionFormData3, ModalFormData as ModalFormData2, MessageFormData as MessageFormData3 } from "@minecraft/server-ui";

// source/server-addons/economy/src/runtime/weekly_cache.ts
import { ItemStack as ItemStack9, Potions } from "@minecraft/server";

// source/server-addons/economy/src/runtime/staff_reserve_bank.ts
import { world as world18, system as system15, BlockPermutation as BlockPermutation6 } from "@minecraft/server";

// source/server-addons/economy/src/gameplay/combat_log_native.ts
import { world as world19, system as system16, PlayerPermissionLevel as PlayerPermissionLevel4 } from "@minecraft/server";

// source/server-addons/economy/src/gameplay/treasury_alerts.ts
import { PlayerPermissionLevel as PlayerPermissionLevel5 } from "@minecraft/server";

// source/server-addons/economy/src/runtime/tracker_compass.ts
var ADRENALINE_COOLDOWN_MS = 120 * 1e3;
var CARDINAL_DIRECTIONS = Object.freeze([
  "North",
  "North-East",
  "East",
  "South-East",
  "South",
  "South-West",
  "West",
  "North-West"
]);

// source/server-addons/economy/src/runtime/crown_items.ts
import {
  ItemStack as ItemStack10,
  EnchantmentTypes,
  Potions as Potions2
} from "@minecraft/server";

// source/server-addons/economy/src/gameplay/crown_finance_adapter.ts
import { world as world20 } from "@minecraft/server";

// source/server-addons/economy/src/gameplay/bank_access.ts
import { EquipmentSlot as EquipmentSlot2 } from "@minecraft/server";

// source/server-addons/economy/src/gameplay/combat_ui.ts
import {
  ActionFormData as ActionFormData5,
  ModalFormData as ModalFormData3,
  MessageFormData as MessageFormData4
} from "@minecraft/server-ui";

// source/server-addons/economy/src/gameplay/slayer_standings.ts
import { world as world21 } from "@minecraft/server";
import { ActionFormData as ActionFormData4 } from "@minecraft/server-ui";

// source/server-addons/economy/src/gameplay/arena_modes_ui.ts
import { ActionFormData as ActionFormData6, MessageFormData as MessageFormData5 } from "@minecraft/server-ui";

// source/server-addons/economy/src/gameplay/practice_return.ts
import { world as world22 } from "@minecraft/server";

// source/server-addons/economy/src/runtime/arena_relocation_state.ts
import { world as world24 } from "@minecraft/server";
var ARENA_PROCESS_NONCE = `arena_boot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;

// source/server-addons/economy/src/gameplay/combat_integration.ts
import {
  world as world25,
  system as system18,
  EquipmentSlot as EquipmentSlot3
} from "@minecraft/server";

// source/server-addons/economy/src/runtime/combat_recovery_store.ts
var DISALLOWED_FINANCIAL_KEYWORDS = Object.freeze([
  "bank",
  "treasury",
  "balance",
  "ledger",
  "coins",
  "money",
  "currency",
  "escrow",
  "payout",
  "wallet",
  "account",
  "deposit",
  "withdraw",
  "transfer",
  "financial",
  "monetary",
  "stake",
  "fee"
]);

// source/server-addons/economy/src/runtime/combat_runtime.ts
var DEFAULT_COMBAT_ZONE_CONFIG = Object.freeze({
  dimension: "minecraft:overworld",
  plazaSafeBounds: Object.freeze({
    min: Object.freeze({ x: 50, y: 50, z: 150 }),
    max: Object.freeze({ x: 150, y: 120, z: 250 })
  }),
  arenaBounds: Object.freeze({
    min: Object.freeze({ x: 160, y: 50, z: 150 }),
    max: Object.freeze({ x: 220, y: 120, z: 250 })
  }),
  safePlazaSpawn: Object.freeze({ x: 100, y: 71, z: 200 }),
  arenaSpectatorSpawn: Object.freeze({ x: 100, y: 71, z: 200 }),
  combatTagDurationMs: 1e4,
  ggDurationMs: GG_DURATION_MS,
  // 6000 ms
  maxMatchDurationMs: MAX_MATCH_DURATION_MS
  // 300000 ms (5 min)
});

// source/server-addons/economy/src/gameplay/combat_integration.ts
var EQUIPMENT_SLOT_MAPPING = Object.freeze([
  { index: 0, slot: EquipmentSlot3.Head ?? "Head" },
  { index: 1, slot: EquipmentSlot3.Chest ?? "Chest" },
  { index: 2, slot: EquipmentSlot3.Legs ?? "Legs" },
  { index: 3, slot: EquipmentSlot3.Feet ?? "Feet" },
  { index: 4, slot: EquipmentSlot3.Offhand ?? "Offhand" },
  { index: 5, slot: EquipmentSlot3.Mainhand ?? "Mainhand" }
]);
var UNCOMMISSIONED_ZONE_CONFIG = Object.freeze({
  dimension: "uncommissioned:none",
  plazaSafeBounds: Object.freeze({
    min: Object.freeze({ x: 0, y: -999, z: 0 }),
    max: Object.freeze({ x: -1, y: -999, z: -1 })
  }),
  arenaBounds: Object.freeze({
    min: Object.freeze({ x: 0, y: -999, z: 0 }),
    max: Object.freeze({ x: -1, y: -999, z: -1 })
  }),
  safePlazaSpawn: Object.freeze({ x: 0, y: -999, z: 0 }),
  arenaSpectatorSpawn: Object.freeze({ x: 0, y: -999, z: 0 }),
  combatTagDurationMs: 1e4,
  ggDurationMs: 6e3,
  maxMatchDurationMs: 3e5
});

// source/reviews/competitive-survival-2026-10-28/policy_world_service.ts
var KEY5 = "qualification:competitive_policy_world";
function verifyStoppedNativePolicyWorld(platform, receipt) {
  const raw = world26.getDynamicProperty(KEY5);
  assert(typeof raw === "string", "Stopped native producer checkpoint missing");
  const saved = JSON.parse(raw);
  assert(saved.version === 1, "Stopped producer checkpoint malformed");
  const hold = platform.engine.getLedger().publicHolds.get(`combat:disconnect:${saved.owner}`), record = hold?.payload ? JSON.parse(hold.payload).data : void 0;
  assert(JSON.stringify(record) === JSON.stringify(saved.record) && record?.phase === "EXEMPT" && !platform.engine.isAccountFenced(saved.owner) && platform.engine.getAccount(saved.attacker)?.coins === saved.balance, "Stopped native protected departure lost its exemption or replayed a payout");
  receipt.checks.nativeProtectedBaseStoppedRecovery = true;
}

// source/reviews/competitive-survival-2026-10-28/competitive_policy_restore.ts
system20.run(async () => {
  const receipt = { probe: "competitive-integrated-v1", phase: "competitive_policy_restore", status: "FAIL", checks: {}, errors: [], clientTested: false, fixtureOnly: true };
  try {
    const dimension = world27.getDimension("minecraft:overworld");
    await world27.tickingAreaManager.createTickingArea("competitive_policy_restore", { dimension, from: { x: -32, y: 60, z: -32 }, to: { x: 79, y: 127, z: 79 } });
    await wait2(3);
    configureBankLayout(BANK_LAYOUT);
    const platform = createPlatform(), bank = platform.bank.getState();
    assert(bank && platform.engine.getBankCommission()?.commissioned, "Stopped policy commission missing");
    requestBankProtection(bank, false, BANK_LAYOUT);
    await wait2(22);
    assert(bankProtectionReady(bank, BANK_LAYOUT), "Stopped policy bank protection was not freshly acknowledged");
    verifyStoppedNativePolicyWorld(platform, receipt);
    verifyStoppedNativePolicyFinance(platform, receipt);
    receipt.status = "PASS";
  } catch (error) {
    receipt.errors.push(String(error));
    receipt.errorStack = error?.stack;
  } finally {
    console.warn("[ECONOMY_RECEIPT]" + JSON.stringify(receipt));
  }
});
