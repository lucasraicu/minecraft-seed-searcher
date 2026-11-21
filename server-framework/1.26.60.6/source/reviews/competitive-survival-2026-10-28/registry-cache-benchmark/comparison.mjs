// server-addons/economy/tests/runtime/.generated/mock_minecraft.mjs
var EquipmentSlot = Object.freeze({ Head: "Head", Chest: "Chest", Legs: "Legs", Feet: "Feet", Mainhand: "Mainhand", Offhand: "Offhand" });
var worldProps = /* @__PURE__ */ new Map();
var players = [];
var dims = /* @__PURE__ */ new Map();
var Dimension = class {
  constructor(id) {
    this.id = id;
    this.blocks = /* @__PURE__ */ new Map();
  }
  getBlock(c) {
    return this.blocks.get(c.x + "," + c.y + "," + c.z);
  }
};
var world = {
  getDynamicPropertyIds() {
    return [...worldProps.keys()];
  },
  getDynamicProperty(k) {
    return worldProps.get(k);
  },
  setDynamicProperty(k, v) {
    if (v === void 0) worldProps.delete(k);
    else worldProps.set(k, v);
  },
  getAllPlayers() {
    return [...players];
  },
  getDimension(id) {
    if (!dims.has(id)) dims.set(id, new Dimension(id));
    return dims.get(id);
  }
};

// server-addons/economy/src/core/cow_runtime.mjs
var FOCUSED_OPTIMIZATIONS = { enabled: globalThis.__COW_FOCUSED_OPT__ === true };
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
var GATEWAY_IMMUTABLE_TAG = Symbol.for("COW_GATEWAY_IMMUTABLE");

// server-addons/economy/src/core/lottery_schedule.ts
var CST_OFFSET_MINUTES = -360;
var CDT_OFFSET_MINUTES = -300;
var CST_OFFSET_MS = CST_OFFSET_MINUTES * 6e4;
var CDT_OFFSET_MS = CDT_OFFSET_MINUTES * 6e4;

// server-addons/economy/src/core/auction_calendar.ts
var item = (id, amount = 1, enchantments) => ({ typeId: `minecraft:${id}`, amount, ...enchantments ? { enchantments } : {} });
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

// server-addons/economy/src/core/storage.ts
function computeChecksum(str) {
  let h1 = 2166136261;
  let h2 = 2654435769;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ code & 255, 16777619);
    h2 = Math.imul(h2 ^ code >> 8 & 255, 1540483477);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}
function utf8ByteLength(str) {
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

// server-addons/economy/src/core/column_registry_codec.ts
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
    if (!packet || packet.id !== value.id || packet.index !== i || typeof packet.text !== "string" || packet.text.length > CHARS || computeChecksum(JSON.stringify(packet)) !== part.checksum) throw Error("Registry page is missing or changed");
    text += packet.text;
  }
  if (utf8ByteLength(text) !== value.bytes || value.id !== `${computeChecksum(text)}_${value.bytes}`) throw Error("Paged registry content checksum changed");
  return JSON.parse(text);
}
function writeRegistryRecord(port2, key2, value) {
  const prior = port2.get(key2);
  if (envelope(prior)) readRegistryRecord(port2, key2);
  const text = JSON.stringify(value);
  if (typeof text !== "string") throw Error("Registry value must be serializable");
  const bytes = utf8ByteLength(text);
  if (bytes > MAX_BYTES) throw Error("Registry exceeds its bounded capacity");
  const oldParts = envelope(prior) ? prior.parts : [], newKeys = /* @__PURE__ */ new Set();
  let root = value;
  if (bytes > 18e3) {
    const id = `${computeChecksum(text)}_${bytes}`, parts = [];
    for (let start = 0, index = 0; start < text.length; start += CHARS, index++) {
      const packet = { id, index, text: text.slice(start, start + CHARS) }, partKey = `${key2}:page:${id}:${index}`, raw = JSON.stringify(packet);
      if (utf8ByteLength(raw) > 26e3) throw Error("Registry fragment exceeds native property bounds");
      const existing = port2.get(partKey);
      if (existing !== void 0 && JSON.stringify(existing) !== raw) throw Error("Registry fragment identity collision; inspect before replacing");
      if (existing === void 0) port2.set(partKey, packet);
      if (JSON.stringify(port2.get(partKey)) !== raw) throw Error("Registry page write could not be verified");
      parts.push({ key: partKey, checksum: computeChecksum(raw) });
      newKeys.add(partKey);
    }
    root = { pagedRegistry: 1, id, bytes, parts };
  }
  const encoded = JSON.stringify(root);
  if (utf8ByteLength(encoded) > 26e3) throw Error("Registry manifest exceeds native bounds");
  port2.set(key2, root);
  if (JSON.stringify(port2.get(key2)) !== encoded) throw Error("Registry manifest write could not be verified");
  for (const part of oldParts) if (!newKeys.has(part.key)) {
    port2.remove(part.key);
    if (port2.get(part.key) !== void 0) throw Error("Obsolete registry page could not be retired");
  }
}

// server-addons/economy/src/runtime/native_registry_store.ts
var port = {
  get: (key2) => {
    const raw = world.getDynamicProperty(key2);
    if (raw === void 0) return;
    if (typeof raw !== "string") throw Error("Invalid native registry property");
    return JSON.parse(raw);
  },
  set: (key2, value) => {
    const raw = JSON.stringify(value);
    if (utf8ByteLength(raw) > 3e4) throw Error("Native registry property exceeds byte limit");
    world.setDynamicProperty(key2, raw);
    if (world.getDynamicProperty(key2) !== raw) throw Error("Native registry write could not be verified");
  },
  remove: (key2) => world.setDynamicProperty(key2, void 0)
};
var verified = /* @__PURE__ */ new Map();
function readNativeRegistry(key2, validate) {
  let cached2 = verified.get(key2);
  if (cached2 && ![...cached2.reads].every(([property, raw]) => world.getDynamicProperty(property) === raw)) {
    verified.delete(key2);
    cached2 = void 0;
  }
  if (!cached2) {
    const reads = /* @__PURE__ */ new Map(), value2 = readRegistryRecord({ ...port, get: (property) => {
      const raw = world.getDynamicProperty(property);
      reads.set(property, raw);
      if (raw === void 0) return;
      if (typeof raw !== "string") throw Error("Invalid native registry property");
      return JSON.parse(raw);
    } }, key2);
    cached2 = { reads, json: JSON.stringify(value2), validators: /* @__PURE__ */ new Set() };
    if (verified.size >= 32) verified.delete(verified.keys().next().value);
    verified.set(key2, cached2);
  }
  const value = cached2.json === void 0 ? void 0 : JSON.parse(cached2.json);
  if (value !== void 0 && validate && !cached2.validators.has(validate)) {
    validate(value);
    cached2.validators.add(validate);
  }
  return value;
}
function writeNativeRegistry(key2, value) {
  verified.delete(key2);
  try {
    writeRegistryRecord(port, key2, value);
  } finally {
    verified.delete(key2);
  }
}

// server-addons/economy/registry_cache_comparison.ts
var key = "economy:benchmark_registry";
var seed = (value) => writeNativeRegistry(key, value);
var cached = () => readNativeRegistry(key);
var uncached = () => readRegistryRecord({ get: (name) => {
  const value = world.getDynamicProperty(name);
  return value === void 0 ? void 0 : JSON.parse(value);
}, set: () => {
}, remove: () => {
} }, key);
export {
  cached,
  seed,
  uncached,
  world
};
