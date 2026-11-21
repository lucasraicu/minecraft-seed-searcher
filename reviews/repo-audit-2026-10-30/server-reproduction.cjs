var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// server-framework/1.26.60.6/source/server-addons/economy/tests/gameplay/audit_gazebo.ts
var import_strict = __toESM(require("node:assert/strict"));

// server-framework/1.26.60.6/source/server-addons/economy/tests/gameplay/.generated/core/lottery_schedule.ts
var CST_OFFSET_MINUTES = -360;
var CDT_OFFSET_MINUTES = -300;
var CST_OFFSET_MS = CST_OFFSET_MINUTES * 6e4;
var CDT_OFFSET_MS = CDT_OFFSET_MINUTES * 6e4;

// server-framework/1.26.60.6/source/server-addons/economy/tests/gameplay/.generated/core/auction_calendar.ts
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

// server-framework/1.26.60.6/source/server-addons/economy/tests/gameplay/.generated/core/cow_runtime.mjs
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

// server-framework/1.26.60.6/source/server-addons/economy/tests/gameplay/.generated/core/fee_policy.ts
var VALID_STALL_TIERS = Object.freeze([0, 5, 10, 20]);
var VALID_REQUEST_CAPACITIES = Object.freeze([1, 5]);

// server-framework/1.26.60.6/source/server-addons/economy/tests/gameplay/.generated/core/bounty_engine.ts
var VALID_PLAYER_CONTRIBUTION_AMOUNTS = Object.freeze([10, 20, 30, 40, 50]);
var CANCELLATION_LOCK_DURATION_MS = 4 * 60 * 60 * 1e3;

// server-framework/1.26.60.6/source/server-addons/economy/tests/gameplay/.generated/core/competitive_policy.ts
var LEGACY = Object.freeze({ version: 1, reserveCoins: 250, civicHunterCoins: 50, civicSurvivalCoins: 50, ascensionCoins: 200 });
var COMPETITIVE = Object.freeze({ version: 2, reserveCoins: 150, civicHunterCoins: 25, civicSurvivalCoins: 50, ascensionCoins: 100 });

// server-framework/1.26.60.6/source/server-addons/economy/tests/gameplay/.generated/core/weekly_cache.ts
var HUNTING_CACHE_ITEMS = Object.freeze([
  ...Array.from({ length: 4 }, () => ({ typeId: "minecraft:arrow", amount: 64 })),
  ...Array.from({ length: 2 }, () => ({ typeId: "minecraft:cooked_beef", amount: 64 })),
  ...Array.from({ length: 4 }, () => ({ typeId: "minecraft:shield", amount: 1 })),
  ...Array.from({ length: 4 }, () => ({ typeId: "minecraft:potion", amount: 1, potion: "Swiftness" })),
  ...Array.from({ length: 4 }, () => ({ typeId: "minecraft:potion", amount: 1, potion: "FireResistance" })),
  { typeId: "minecraft:web", amount: 16 }
].map((item2) => Object.freeze(item2)));
var HUNTING_CACHE_CATALOG = JSON.stringify({ version: 1, source: "SERVER_WEEKLY_PRIZE", items: HUNTING_CACHE_ITEMS, potionDurationTicks: 3600 });

// server-framework/1.26.60.6/source/server-addons/economy/tests/gameplay/mock_minecraft.ts
var EventSignal = class {
  listeners = [];
  subscribe(fn) {
    this.listeners.push(fn);
    return fn;
  }
  unsubscribe(fn) {
    this.listeners = this.listeners.filter((l) => l !== fn);
  }
};
var worldProperties = /* @__PURE__ */ new Map();
var world = {
  getDynamicProperty: (key) => worldProperties.get(key),
  setDynamicProperty: (key, value) => {
    if (value === void 0) worldProperties.delete(key);
    else worldProperties.set(key, value);
  },
  getDynamicPropertyIds: () => [...worldProperties.keys()],
  beforeEvents: {
    playerPlaceBlock: new EventSignal(),
    playerBreakBlock: new EventSignal(),
    playerInteractWithBlock: new EventSignal(),
    playerInteractWithEntity: new EventSignal(),
    itemUse: new EventSignal(),
    chatSend: new EventSignal()
  },
  afterEvents: {
    playerSpawn: new EventSignal(),
    playerInventoryItemChange: new EventSignal(),
    playerInventoryItemChange: new EventSignal()
  },
  sendMessage: (msg) => {
  },
  getAllPlayers: () => []
};
var system = {
  currentTick: 0,
  beforeEvents: {
    startup: new EventSignal()
  },
  afterEvents: {
    scriptEventReceive: new EventSignal()
  },
  run: (fn) => {
    fn();
  },
  runInterval: (fn, ticks) => 0,
  runTimeout: (fn, ticks) => 0,
  clearRun: (_id) => {
  },
  sendScriptEvent: (id, message) => {
  }
};
var MockPlayer = class {
  getEffects() {
    return [];
  }
  id;
  name;
  isValid = true;
  dimension;
  location;
  playerPermissionLevel;
  typeId = "minecraft:player";
  inventoryItems = new Array(36).fill(void 0);
  messagesSent = [];
  constructor(id, name, isOp = false) {
    this.id = id;
    this.name = name;
    this.dimension = { id: "minecraft:overworld" };
    this.location = { x: 0, y: 64, z: 0 };
    this.playerPermissionLevel = isOp ? 2 /* Operator */ : 1 /* Member */;
  }
  sendMessage(msg) {
    this.messagesSent.push(msg);
  }
  getComponent(comp) {
    if (comp === "minecraft:inventory") {
      return { container: new MockContainer(this) };
    }
    return void 0;
  }
};
var MockContainer = class {
  constructor(player) {
    this.player = player;
  }
  get size() {
    return this.player.inventoryItems.length;
  }
  getItem(slot) {
    return this.player.inventoryItems[slot];
  }
  setItem(slot, item2) {
    this.player.inventoryItems[slot] = item2;
  }
  addItem(item2) {
    for (let i = 0; i < this.size; i++) {
      if (!this.player.inventoryItems[i]) {
        this.player.inventoryItems[i] = { ...item2 };
        return void 0;
      }
    }
    return item2;
  }
};

// server-framework/1.26.60.6/source/server-addons/economy/src/runtime/civic_zones.ts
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
    for (const f2 of z.fixtures) if (![f2.x, f2.y, f2.z].every(Number.isSafeInteger) || !contains(z, z.dimension, f2) || !["lottery", "bounty", "map"].includes(f2.service) || !/^minecraft:[a-z_]+$/.test(f2.typeId)) throw Error("Invalid exact civic fixture");
  }
  return value;
}
function civicZones() {
  const raw = world.getDynamicProperty(CIVIC_KEY);
  return raw === void 0 ? [] : validateCivicZones(JSON.parse(String(raw)));
}
var PENDING_KEY = CIVIC_KEY + "_pending";

// server-framework/1.26.60.6/source/server-addons/economy/src/runtime/civic_catalog.ts
var CIVIC_CATALOG = {
  "gazebo": {
    "asset": "economy:lottery_final",
    "dimensions": [
      31,
      10,
      31
    ],
    "sha256": "c8d2a60a14787dea608226d30a903a8cb392855e37a73be59d3c1972d19c5243",
    "anchors": [
      {
        "x": 1,
        "y": 0,
        "z": 11,
        "typeId": "minecraft:smooth_quartz_stairs"
      },
      {
        "x": 7,
        "y": 8,
        "z": 4,
        "typeId": "minecraft:smooth_quartz_slab"
      },
      {
        "x": 12,
        "y": 4,
        "z": 2,
        "typeId": "minecraft:quartz_pillar"
      },
      {
        "x": 14,
        "y": 0,
        "z": 17,
        "typeId": "minecraft:quartz_stairs"
      },
      {
        "x": 16,
        "y": 9,
        "z": 17,
        "typeId": "minecraft:birch_planks"
      },
      {
        "x": 18,
        "y": 7,
        "z": 17,
        "typeId": "minecraft:birch_planks"
      },
      {
        "x": 23,
        "y": 8,
        "z": 26,
        "typeId": "minecraft:smooth_quartz_slab"
      },
      {
        "x": 29,
        "y": 8,
        "z": 21,
        "typeId": "minecraft:smooth_quartz_slab"
      }
    ],
    "fixtures": [
      {
        "x": 15,
        "y": 0,
        "z": 15,
        "typeId": "minecraft:chiseled_quartz_block",
        "service": "lottery"
      }
    ],
    "host": {
      "x": 13,
      "y": 1,
      "z": 12,
      "support": "minecraft:smooth_quartz",
      "approach": {
        "x": 13,
        "y": 1,
        "z": 13
      }
    }
  },
  "nether_hub": {
    "asset": "economy:nether_portal_hub",
    "dimensions": [
      27,
      37,
      25
    ],
    "sha256": "fb6243212d7d4ee7a54e4dc266a064fc1fa54be3040050f9ecaad40a5b1dbd23",
    "anchors": [
      {
        "x": 0,
        "y": 0,
        "z": 0,
        "typeId": "minecraft:grass_block"
      },
      {
        "x": 7,
        "y": 0,
        "z": 8,
        "typeId": "minecraft:grass_block"
      },
      {
        "x": 12,
        "y": 0,
        "z": 19,
        "typeId": "minecraft:grass_block"
      },
      {
        "x": 12,
        "y": 29,
        "z": 11,
        "typeId": "minecraft:pale_oak_shelf"
      },
      {
        "x": 13,
        "y": 23,
        "z": 13,
        "typeId": "minecraft:purple_stained_glass"
      },
      {
        "x": 14,
        "y": 19,
        "z": 7,
        "typeId": "minecraft:polished_diorite_slab"
      },
      {
        "x": 18,
        "y": 0,
        "z": 4,
        "typeId": "minecraft:deepslate_tiles"
      },
      {
        "x": 26,
        "y": 0,
        "z": 19,
        "typeId": "minecraft:grass_block"
      }
    ],
    "fixtures": []
  },
  "bounty": {
    "asset": "economy:bounty_board_monument",
    "dimensions": [
      11,
      9,
      5
    ],
    "sha256": "1d7727c9f8b585b35d169478338ba4c0c90e430d60c010513b1bc7240435ca81",
    "anchors": [
      {
        "x": 0,
        "y": 0,
        "z": 0,
        "typeId": "minecraft:quartz_block"
      },
      {
        "x": 1,
        "y": 6,
        "z": 1,
        "typeId": "minecraft:quartz_pillar"
      },
      {
        "x": 3,
        "y": 0,
        "z": 2,
        "typeId": "minecraft:quartz_block"
      },
      {
        "x": 4,
        "y": 5,
        "z": 1,
        "typeId": "minecraft:dark_oak_planks"
      },
      {
        "x": 6,
        "y": 0,
        "z": 4,
        "typeId": "minecraft:quartz_stairs"
      },
      {
        "x": 7,
        "y": 6,
        "z": 1,
        "typeId": "minecraft:dark_oak_planks"
      },
      {
        "x": 9,
        "y": 1,
        "z": 1,
        "typeId": "minecraft:quartz_block"
      },
      {
        "x": 10,
        "y": 8,
        "z": 1,
        "typeId": "minecraft:quartz_stairs"
      }
    ],
    "fixtures": [
      {
        "x": 5,
        "y": 2,
        "z": 2,
        "typeId": "minecraft:lectern",
        "service": "bounty"
      }
    ]
  },
  "map": {
    "asset": "economy:world_map_monument",
    "dimensions": [
      12,
      13,
      5
    ],
    "sha256": "4fd8c424e69c3f9def58637184c33493c63215cbc46c8eae8d8ff8eb214f45fa",
    "anchors": [
      {
        "x": 0,
        "y": 0,
        "z": 0,
        "typeId": "minecraft:quartz_block"
      },
      {
        "x": 1,
        "y": 8,
        "z": 1,
        "typeId": "minecraft:gold_block"
      },
      {
        "x": 3,
        "y": 4,
        "z": 2,
        "typeId": "minecraft:frame"
      },
      {
        "x": 5,
        "y": 1,
        "z": 0,
        "typeId": "minecraft:quartz_block"
      },
      {
        "x": 6,
        "y": 9,
        "z": 1,
        "typeId": "minecraft:polished_deepslate"
      },
      {
        "x": 8,
        "y": 4,
        "z": 2,
        "typeId": "minecraft:frame"
      },
      {
        "x": 10,
        "y": 1,
        "z": 1,
        "typeId": "minecraft:quartz_block"
      },
      {
        "x": 11,
        "y": 11,
        "z": 2,
        "typeId": "minecraft:quartz_stairs"
      }
    ],
    "fixtures": [
      {
        "x": 5,
        "y": 2,
        "z": 3,
        "typeId": "minecraft:cartography_table",
        "service": "map"
      }
    ],
    "frames": [
      {
        "row": 1,
        "column": 1,
        "x": 2,
        "y": 9,
        "z": 2
      },
      {
        "row": 1,
        "column": 2,
        "x": 3,
        "y": 9,
        "z": 2
      },
      {
        "row": 1,
        "column": 3,
        "x": 4,
        "y": 9,
        "z": 2
      },
      {
        "row": 1,
        "column": 4,
        "x": 5,
        "y": 9,
        "z": 2
      },
      {
        "row": 1,
        "column": 5,
        "x": 6,
        "y": 9,
        "z": 2
      },
      {
        "row": 1,
        "column": 6,
        "x": 7,
        "y": 9,
        "z": 2
      },
      {
        "row": 1,
        "column": 7,
        "x": 8,
        "y": 9,
        "z": 2
      },
      {
        "row": 1,
        "column": 8,
        "x": 9,
        "y": 9,
        "z": 2
      },
      {
        "row": 2,
        "column": 1,
        "x": 2,
        "y": 8,
        "z": 2
      },
      {
        "row": 2,
        "column": 2,
        "x": 3,
        "y": 8,
        "z": 2
      },
      {
        "row": 2,
        "column": 3,
        "x": 4,
        "y": 8,
        "z": 2
      },
      {
        "row": 2,
        "column": 4,
        "x": 5,
        "y": 8,
        "z": 2
      },
      {
        "row": 2,
        "column": 5,
        "x": 6,
        "y": 8,
        "z": 2
      },
      {
        "row": 2,
        "column": 6,
        "x": 7,
        "y": 8,
        "z": 2
      },
      {
        "row": 2,
        "column": 7,
        "x": 8,
        "y": 8,
        "z": 2
      },
      {
        "row": 2,
        "column": 8,
        "x": 9,
        "y": 8,
        "z": 2
      },
      {
        "row": 3,
        "column": 1,
        "x": 2,
        "y": 7,
        "z": 2
      },
      {
        "row": 3,
        "column": 2,
        "x": 3,
        "y": 7,
        "z": 2
      },
      {
        "row": 3,
        "column": 3,
        "x": 4,
        "y": 7,
        "z": 2
      },
      {
        "row": 3,
        "column": 4,
        "x": 5,
        "y": 7,
        "z": 2
      },
      {
        "row": 3,
        "column": 5,
        "x": 6,
        "y": 7,
        "z": 2
      },
      {
        "row": 3,
        "column": 6,
        "x": 7,
        "y": 7,
        "z": 2
      },
      {
        "row": 3,
        "column": 7,
        "x": 8,
        "y": 7,
        "z": 2
      },
      {
        "row": 3,
        "column": 8,
        "x": 9,
        "y": 7,
        "z": 2
      },
      {
        "row": 4,
        "column": 1,
        "x": 2,
        "y": 6,
        "z": 2
      },
      {
        "row": 4,
        "column": 2,
        "x": 3,
        "y": 6,
        "z": 2
      },
      {
        "row": 4,
        "column": 3,
        "x": 4,
        "y": 6,
        "z": 2
      },
      {
        "row": 4,
        "column": 4,
        "x": 5,
        "y": 6,
        "z": 2
      },
      {
        "row": 4,
        "column": 5,
        "x": 6,
        "y": 6,
        "z": 2
      },
      {
        "row": 4,
        "column": 6,
        "x": 7,
        "y": 6,
        "z": 2
      },
      {
        "row": 4,
        "column": 7,
        "x": 8,
        "y": 6,
        "z": 2
      },
      {
        "row": 4,
        "column": 8,
        "x": 9,
        "y": 6,
        "z": 2
      },
      {
        "row": 5,
        "column": 1,
        "x": 2,
        "y": 5,
        "z": 2
      },
      {
        "row": 5,
        "column": 2,
        "x": 3,
        "y": 5,
        "z": 2
      },
      {
        "row": 5,
        "column": 3,
        "x": 4,
        "y": 5,
        "z": 2
      },
      {
        "row": 5,
        "column": 4,
        "x": 5,
        "y": 5,
        "z": 2
      },
      {
        "row": 5,
        "column": 5,
        "x": 6,
        "y": 5,
        "z": 2
      },
      {
        "row": 5,
        "column": 6,
        "x": 7,
        "y": 5,
        "z": 2
      },
      {
        "row": 5,
        "column": 7,
        "x": 8,
        "y": 5,
        "z": 2
      },
      {
        "row": 5,
        "column": 8,
        "x": 9,
        "y": 5,
        "z": 2
      },
      {
        "row": 6,
        "column": 1,
        "x": 2,
        "y": 4,
        "z": 2
      },
      {
        "row": 6,
        "column": 2,
        "x": 3,
        "y": 4,
        "z": 2
      },
      {
        "row": 6,
        "column": 3,
        "x": 4,
        "y": 4,
        "z": 2
      },
      {
        "row": 6,
        "column": 4,
        "x": 5,
        "y": 4,
        "z": 2
      },
      {
        "row": 6,
        "column": 5,
        "x": 6,
        "y": 4,
        "z": 2
      },
      {
        "row": 6,
        "column": 6,
        "x": 7,
        "y": 4,
        "z": 2
      },
      {
        "row": 6,
        "column": 7,
        "x": 8,
        "y": 4,
        "z": 2
      },
      {
        "row": 6,
        "column": 8,
        "x": 9,
        "y": 4,
        "z": 2
      },
      {
        "row": 7,
        "column": 1,
        "x": 2,
        "y": 3,
        "z": 2
      },
      {
        "row": 7,
        "column": 2,
        "x": 3,
        "y": 3,
        "z": 2
      },
      {
        "row": 7,
        "column": 3,
        "x": 4,
        "y": 3,
        "z": 2
      },
      {
        "row": 7,
        "column": 4,
        "x": 5,
        "y": 3,
        "z": 2
      },
      {
        "row": 7,
        "column": 5,
        "x": 6,
        "y": 3,
        "z": 2
      },
      {
        "row": 7,
        "column": 6,
        "x": 7,
        "y": 3,
        "z": 2
      },
      {
        "row": 7,
        "column": 7,
        "x": 8,
        "y": 3,
        "z": 2
      },
      {
        "row": 7,
        "column": 8,
        "x": 9,
        "y": 3,
        "z": 2
      },
      {
        "row": 8,
        "column": 1,
        "x": 2,
        "y": 2,
        "z": 2
      },
      {
        "row": 8,
        "column": 2,
        "x": 3,
        "y": 2,
        "z": 2
      },
      {
        "row": 8,
        "column": 3,
        "x": 4,
        "y": 2,
        "z": 2
      },
      {
        "row": 8,
        "column": 4,
        "x": 5,
        "y": 2,
        "z": 2
      },
      {
        "row": 8,
        "column": 5,
        "x": 6,
        "y": 2,
        "z": 2
      },
      {
        "row": 8,
        "column": 6,
        "x": 7,
        "y": 2,
        "z": 2
      },
      {
        "row": 8,
        "column": 7,
        "x": 8,
        "y": 2,
        "z": 2
      },
      {
        "row": 8,
        "column": 8,
        "x": 9,
        "y": 2,
        "z": 2
      }
    ]
  }
};

// server-framework/1.26.60.6/source/server-addons/economy/src/runtime/arena_profile.ts
var ARENA_PROFILE = {
  "version": 1,
  "sourceSha256": "0cd8aaa2ed1c3eeb43ff151332b16117c664d31ae05dad130ac625bb793a6159",
  "dimensions": [
    43,
    24,
    43
  ],
  "floorRows": [
    [
      7,
      18,
      24
    ],
    [
      8,
      15,
      27
    ],
    [
      9,
      13,
      29
    ],
    [
      10,
      12,
      31
    ],
    [
      11,
      11,
      32
    ],
    [
      12,
      10,
      32
    ],
    [
      13,
      10,
      32
    ],
    [
      14,
      9,
      33
    ],
    [
      15,
      9,
      33
    ],
    [
      16,
      9,
      33
    ],
    [
      17,
      8,
      34
    ],
    [
      18,
      8,
      34
    ],
    [
      19,
      8,
      34
    ],
    [
      20,
      8,
      34
    ],
    [
      21,
      8,
      34
    ],
    [
      22,
      8,
      34
    ],
    [
      23,
      8,
      34
    ],
    [
      24,
      9,
      34
    ],
    [
      25,
      9,
      33
    ],
    [
      26,
      9,
      33
    ],
    [
      27,
      10,
      32
    ],
    [
      28,
      10,
      32
    ],
    [
      29,
      11,
      31
    ],
    [
      30,
      12,
      30
    ],
    [
      31,
      12,
      29
    ],
    [
      32,
      15,
      27
    ],
    [
      33,
      18,
      24
    ]
  ],
  "floorY": 3,
  "ceilingY": 7,
  "standing": [
    {
      "role": "entry",
      "x": 35.5,
      "y": 3,
      "z": 20.5,
      "support": "minecraft:stone"
    },
    {
      "role": "team_a_0",
      "x": 19.5,
      "y": 3,
      "z": 14.5,
      "support": "minecraft:gravel"
    },
    {
      "role": "team_a_1",
      "x": 23.5,
      "y": 3,
      "z": 14.5,
      "support": "minecraft:gravel"
    },
    {
      "role": "team_b_0",
      "x": 19.5,
      "y": 3,
      "z": 28.5,
      "support": "minecraft:sand"
    },
    {
      "role": "team_b_1",
      "x": 23.5,
      "y": 3,
      "z": 28.5,
      "support": "minecraft:gravel"
    }
  ],
  "anchors": [
    {
      "x": 7,
      "y": 3,
      "z": 19,
      "typeId": "minecraft:cyan_terracotta"
    },
    {
      "x": 35,
      "y": 7,
      "z": 20,
      "typeId": "minecraft:lodestone"
    },
    {
      "x": 35,
      "y": 8,
      "z": 20,
      "typeId": "minecraft:cobblestone_wall"
    },
    {
      "x": 21,
      "y": 3,
      "z": 33,
      "typeId": "minecraft:deepslate_brick_stairs"
    },
    {
      "x": 10,
      "y": 7,
      "z": 6,
      "typeId": "minecraft:oak_stairs"
    },
    {
      "x": 30,
      "y": 7,
      "z": 34,
      "typeId": "minecraft:spruce_trapdoor"
    },
    {
      "x": 34,
      "y": 3,
      "z": 15,
      "typeId": "minecraft:cyan_terracotta"
    }
  ]
};

// server-framework/1.26.60.6/source/server-addons/economy/src/runtime/arena_geometry.ts
function arenaPoint(origin, rotation, p) {
  if (![0, 90, 180, 270].includes(rotation) || ![origin.x, origin.y, origin.z].every(Number.isSafeInteger)) throw Error("Choose an integer arena minimum corner and a quarter-turn rotation");
  let x = p.x, z = p.z;
  if (rotation === 90) {
    x = 43 - p.z;
    z = p.x;
  } else if (rotation === 180) {
    x = 43 - p.x;
    z = 43 - p.z;
  } else if (rotation === 270) {
    x = p.z;
    z = 43 - p.x;
  }
  return { x: origin.x + x, y: origin.y + p.y, z: origin.z + z };
}
function box(origin, rotation, min, max) {
  const a = arenaPoint(origin, rotation, min), b = arenaPoint(origin, rotation, max);
  return { min: { x: Math.min(a.x, b.x), y: a.y, z: Math.min(a.z, b.z) }, max: { x: Math.max(a.x, b.x), y: b.y, z: Math.max(a.z, b.z) } };
}
function arenaPlacementGeometry(placement) {
  if (placement.version !== 1 || placement.sourceSha256 !== ARENA_PROFILE.sourceSha256 || placement.dimension !== "minecraft:overworld") throw Error("Arena placement must use the reviewed Overworld structure");
  const { origin, rotation } = placement;
  if (origin.y < -64 || origin.y + ARENA_PROFILE.dimensions[1] - 1 > 319 || Math.abs(origin.x) > 29999900 || Math.abs(origin.z) > 29999900) throw Error("Arena exceeds world limits");
  const sections = ARENA_PROFILE.floorRows.map(([z, left, right]) => box(origin, rotation, { x: left, y: ARENA_PROFILE.floorY, z }, { x: right + 1, y: ARENA_PROFILE.dimensions[1] - 1, z: z + 1 }));
  const arenaBounds = { min: { x: Math.min(...sections.map((b) => b.min.x)), y: origin.y + ARENA_PROFILE.floorY, z: Math.min(...sections.map((b) => b.min.z)) }, max: { x: Math.max(...sections.map((b) => b.max.x)), y: origin.y + ARENA_PROFILE.dimensions[1] - 1, z: Math.max(...sections.map((b) => b.max.z)) } };
  const standing = (role) => {
    const p = ARENA_PROFILE.standing.find((p2) => p2.role === role);
    if (!p) throw Error("Reviewed standing position missing");
    return arenaPoint(origin, rotation, p);
  };
  const entry = standing("entry");
  const ffaLocal = [{ x: 21.5, z: 11.5 }, { x: 28.5, z: 14.5 }, { x: 31.5, z: 21.5 }, { x: 28.5, z: 28.5 }, { x: 21.5, z: 31.5 }, { x: 14.5, z: 28.5 }, { x: 11.5, z: 21.5 }, { x: 14.5, z: 14.5 }];
  if (ffaLocal.some((p) => !ARENA_PROFILE.floorRows.some(([z, left, right]) => Math.floor(p.z) === z && p.x >= left && p.x < right + 1))) throw Error("An FFA start lies outside the reviewed pit floor");
  return {
    dimension: placement.dimension,
    arenaBounds,
    arenaPublicBounds: box(origin, rotation, { x: 0, y: 0, z: 0 }, { x: 43, y: ARENA_PROFILE.dimensions[1], z: 43 }),
    arenaFloorSections: sections,
    arenaTeamSpawns: { team_a: [standing("team_a_0"), standing("team_a_1")], team_b: [standing("team_b_0"), standing("team_b_1")] },
    arenaFfaSpawns: ffaLocal.map((p) => arenaPoint(origin, rotation, { ...p, y: ARENA_PROFILE.floorY })),
    plazaSafeBounds: box(origin, rotation, { x: 35.01, y: 2, z: 18 }, { x: 36, y: 7, z: 23 }),
    safePlazaSpawn: entry,
    arenaSpectatorSpawn: entry,
    combatTagDurationMs: 1e4,
    ggDurationMs: 6e3,
    maxMatchDurationMs: 3e5
  };
}

// server-framework/1.26.60.6/source/server-addons/economy/src/runtime/civic_structures.ts
var CIVIC_NAMES = { arena: "Arena", gazebo: "Lottery Gazebo", nether_hub: "Nether Portal Hub", bounty: "Bounty Board", map: "World Map Monument" };
function civicTransform(p, origin, rotation, width, length) {
  if (![0, 90, 180, 270].includes(rotation)) throw Error("Choose a quarter-turn rotation");
  const [x, z] = rotation === 90 ? [length - 1 - p.z, p.x] : rotation === 180 ? [width - 1 - p.x, length - 1 - p.z] : rotation === 270 ? [p.z, width - 1 - p.x] : [p.x, p.z];
  return { x: origin.x + x, y: origin.y + p.y, z: origin.z + z };
}
function civicProfile(kind) {
  if (kind === "arena") return { asset: "economy:arena_colosseum", dimensions: ARENA_PROFILE.dimensions, sha256: ARENA_PROFILE.sourceSha256, anchors: ARENA_PROFILE.anchors, fixtures: [] };
  if (kind === "gazebo" || kind === "nether_hub" || kind === "map" || kind === "bounty") return CIVIC_CATALOG[kind];
  throw Error("Choose a reviewed civic structure");
}
function civicPlacementZone(p) {
  if (!p || ![p.origin?.x, p.origin?.y, p.origin?.z].every(Number.isSafeInteger) || ![0, 90, 180, 270].includes(p.rotation)) throw Error("Use whole-number minimum corner coordinates and a quarter-turn rotation");
  const profile = civicProfile(p.kind), [w, h, l] = profile.dimensions;
  const zone = { id: `civic:${p.kind}`, kind: p.kind, name: p.kind === "arena" ? "Colosseum" : CIVIC_NAMES[p.kind], dimension: "minecraft:overworld", min: { ...p.origin }, max: { x: p.origin.x + (p.rotation % 180 ? l : w) - 1, y: p.origin.y + h - 1, z: p.origin.z + (p.rotation % 180 ? w : l) - 1 }, fixtures: profile.fixtures.map((f2) => ({ ...civicTransform(f2, p.origin, p.rotation, w, l), typeId: f2.typeId, service: f2.service })) };
  validateCivicZones([zone]);
  return zone;
}
function verifyCivicPlacement(p) {
  const profile = civicProfile(p.kind), [w, , l] = profile.dimensions, dimension = world.getDimension("minecraft:overworld");
  for (const a of [...profile.anchors, ...profile.fixtures]) {
    const point = civicTransform(a, p.origin, p.rotation, w, l);
    if (dimension.getBlock(point)?.typeId !== a.typeId) throw Error(`Structure landmark missing at ${point.x},${point.y},${point.z}`);
  }
  if (p.kind === "arena") for (const s of ARENA_PROFILE.standing) {
    const point = civicTransform({ x: Math.floor(s.x), y: s.y, z: Math.floor(s.z) }, p.origin, p.rotation, w, l);
    if (!dimension.getBlock(point)?.isAir || !dimension.getBlock({ ...point, y: point.y + 1 })?.isAir || dimension.getBlock({ ...point, y: point.y - 1 })?.typeId !== s.support) throw Error(`Arena standing position unsupported or obstructed at ${point.x},${point.y},${point.z}`);
  }
  if (p.kind === "arena") {
    const geometry = arenaPlacementGeometry({ version: 1, dimension: "minecraft:overworld", origin: p.origin, rotation: p.rotation, sourceSha256: ARENA_PROFILE.sourceSha256 });
    for (const point of geometry.arenaFfaSpawns ?? []) {
      if (!dimension.getBlock(point)?.isAir || !dimension.getBlock({ ...point, y: point.y + 1 })?.isAir || !dimension.getBlock({ ...point, y: point.y - 1 })?.isSolid) throw Error(`FFA standing position unsupported or obstructed at ${point.x},${point.y},${point.z}`);
    }
  }
}

// server-framework/1.26.60.6/source/server-addons/economy/src/runtime/gazebo_host.ts
var KEY = "bedrock_econ:gazebo_host_v1";
var PROOF = "economy:gazebo_host";
var TYPE = "economy:lottery_host";
var signature = (zone) => JSON.stringify([zone.dimension, zone.min, zone.max, zone.fixtures]);
function gazeboHostState() {
  const raw = world.getDynamicProperty(KEY);
  if (raw === void 0) return;
  const state = JSON.parse(String(raw));
  if (state.version !== 1 || state.placement?.kind !== "gazebo" || typeof state.zoneSignature !== "string" || typeof state.nonce !== "string" || !/^gazebo_host_[a-z0-9_]+$/.test(state.nonce) || !["INTENT", "READY", "HELD"].includes(state.phase) || !Array.isArray(state.retired) || state.retired.length > 8 || new Set(state.retired.map((row) => row.id)).size !== state.retired.length || state.retired.some((row) => !row || typeof row.id !== "string" || !row.id || typeof row.nonce !== "string" || !/^gazebo_host_[a-z0-9_]+$/.test(row.nonce)) || state.entityId !== void 0 && (typeof state.entityId !== "string" || !state.entityId) || state.phase === "READY" && !state.entityId) throw Error("Gazebo host recovery record is invalid");
  civicPlacementZone(state.placement);
  return state;
}
function save(state) {
  const raw = JSON.stringify(state);
  world.setDynamicProperty(KEY, raw);
  if (world.getDynamicProperty(KEY) !== raw) throw Error("Gazebo host save could not be verified; inspect before retrying");
}
function registeredZone(p) {
  const expected = civicPlacementZone(p), zone = civicZones().find((z) => z.kind === "gazebo");
  if (!zone || signature(zone) !== signature(expected)) throw Error("Register this exact gazebo and rotation before adding its host");
  return zone;
}
function gazeboHostPoints(p) {
  const profile = CIVIC_CATALOG.gazebo, [w, , l] = profile.dimensions, block = civicTransform(profile.host, p.origin, p.rotation, w, l), approach = civicTransform(profile.host.approach, p.origin, p.rotation, w, l);
  return { point: { x: block.x + 0.5, y: block.y, z: block.z + 0.5 }, approach: { x: approach.x + 0.5, y: approach.y, z: approach.z + 0.5 } };
}
function verifyFloor(p) {
  const zone = registeredZone(p), dimension = world.getDimension(zone.dimension);
  for (const position of Object.values(gazeboHostPoints(p))) {
    if (!contains(zone, zone.dimension, position) || dimension.getBlock({ ...position, y: position.y - 1 })?.typeId !== CIVIC_CATALOG.gazebo.host.support) throw Error("Load and restore the reviewed host floor and approach");
    for (let y = 0; y < 3; y++) if (!dimension.getBlock({ ...position, y: position.y + y })?.isAir) throw Error("Keep the host position and its approach clear above the floor");
  }
}
var actors = (zone) => world.getDimension(zone.dimension).getEntities({ type: TYPE });
function entity(id) {
  if (!id) return;
  try {
    const value = world.getEntity(id);
    return value?.isValid ? value : void 0;
  } catch {
    return;
  }
}
function proof(actor, nonce) {
  return actor.isValid && actor.typeId === TYPE && actor.getDynamicProperty(PROOF) === nonce && !actor.getComponent("minecraft:inventory");
}
function previewGazeboHost(placement) {
  if (placement.kind !== "gazebo") throw Error("Choose the registered gazebo");
  const p = JSON.parse(JSON.stringify(placement));
  verifyCivicPlacement(p);
  verifyFloor(p);
  const state = gazeboHostState();
  return { placement: p, zoneSignature: signature(registeredZone(p)), ...gazeboHostPoints(p), existingSignature: JSON.stringify(state ?? null) };
}
function reconcileGazeboHost() {
  const state = gazeboHostState();
  if (!state) return;
  try {
    const zone = registeredZone(state.placement);
    if (signature(zone) !== state.zoneSignature) throw Error("Registered gazebo changed");
    verifyFloor(state.placement);
    for (const retired of state.retired) {
      const old = entity(retired.id);
      if (old) {
        if (!proof(old, retired.nonce)) throw Error("Retired host identity changed");
        old.remove();
      }
    }
    const matches = actors(zone).filter((actor) => actor.getDynamicProperty(PROOF) === state.nonce);
    if (matches.length > 1) throw Error("Duplicate host identity requires operator review");
    let host = entity(state.entityId) ?? matches[0];
    if (host && !proof(host, state.nonce)) throw Error("Saved host identity changed");
    const unknown = actors(zone).filter((actor) => contains(zone, actor.dimension.id, actor.location) && !matches.some((match) => match.id === actor.id));
    if (unknown.length) throw Error("Another lottery host is in the gazebo; inspect it before creating or replacing one");
    if (!host) {
      if (state.phase !== "INTENT") throw Error("Saved host is missing or unloaded. Load the gazebo and explicitly review replacement");
      host = world.getDimension(zone.dimension).spawnEntity(TYPE, gazeboHostPoints(state.placement).point);
      host.setDynamicProperty(PROOF, state.nonce);
      host.addTag("economy:gazebo_host");
      if (!proof(host, state.nonce)) throw Error("Spawn identity could not be verified");
    }
    const { point, approach } = gazeboHostPoints(state.placement);
    host.teleport(point, { dimension: world.getDimension(zone.dimension), checkForBlocks: true, rotation: { x: 0, y: Math.atan2(-(approach.x - point.x), approach.z - point.z) * 180 / Math.PI } });
    host.clearVelocity();
    host.nameTag = "Lottery & Auctions";
    state.entityId = host.id;
    state.phase = "READY";
    delete state.reason;
    save(state);
    return host;
  } catch (error) {
    state.phase = "HELD";
    state.reason = String(error).slice(0, 300);
    try {
      save(state);
    } catch {
    }
    throw error;
  }
}
function configureGazeboHost(preview, player, allowed, replace = false) {
  if (!player.isValid || player.playerPermissionLevel !== 2 /* Operator */ || !allowed()) throw Error("Operator setup access changed");
  const current = previewGazeboHost(preview.placement);
  if (JSON.stringify(current) !== JSON.stringify(preview)) throw Error("Gazebo, host or floor changed; reopen the preview");
  const old = gazeboHostState();
  if (old && !replace) {
    reconcileGazeboHost();
    return;
  }
  const retired = old ? [...old.retired, ...old.entityId ? [{ id: old.entityId, nonce: old.nonce }] : []] : [];
  if (old && !old.entityId) {
    for (const actor of actors(registeredZone(old.placement))) if (proof(actor, old.nonce) && !retired.some((row) => row.id === actor.id)) retired.push({ id: actor.id, nonce: old.nonce });
  }
  if (retired.length > 8) throw Error("Host replacement history needs operator review; no actors changed");
  save({ version: 1, placement: current.placement, zoneSignature: current.zoneSignature, nonce: `gazebo_host_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e9).toString(36)}`, phase: "INTENT", retired });
  reconcileGazeboHost();
}
function gazeboHostAnchor(target) {
  try {
    const state = gazeboHostState();
    if (!state || state.phase !== "READY" || target.id !== state.entityId || !proof(target, state.nonce)) return;
    const zone = registeredZone(state.placement), { point } = gazeboHostPoints(state.placement);
    if (target.dimension.id !== zone.dimension || Math.hypot(target.location.x - point.x, target.location.y - point.y, target.location.z - point.z) > 0.25) return;
    const fixture2 = zone.fixtures.find((f2) => f2.service === "lottery");
    if (!fixture2) return;
    return { dimension: zone.dimension, x: fixture2.x, y: fixture2.y, z: fixture2.z };
  } catch {
    return;
  }
}
var installed = false;
function installGazeboHost() {
  if (installed) return;
  installed = true;
  system.runInterval(() => {
    try {
      const state = gazeboHostState();
      if (state?.phase === "READY" || state?.phase === "INTENT") reconcileGazeboHost();
    } catch (error) {
      console.warn(`[GAZEBO_HOST] ${String(error)}`);
    }
  }, 100);
}

// server-framework/1.26.60.6/source/server-addons/economy/tests/gameplay/audit_gazebo.ts
var KEY2 = "bedrock_econ:gazebo_host_v1";
function fixture(rotation = 0) {
  const saved = { get: world.getDynamicProperty, set: world.setDynamicProperty, dimension: world.getDimension, entity: world.getEntity };
  const properties = /* @__PURE__ */ new Map(), blocks = /* @__PURE__ */ new Map(), actors2 = [], p = { kind: "gazebo", origin: { x: 100, y: 4, z: -200 }, rotation }, zone = civicPlacementZone(p), profile = civicProfile("gazebo");
  properties.set(CIVIC_KEY, JSON.stringify([zone]));
  const key = (point) => `${Math.floor(point.x)},${Math.floor(point.y)},${Math.floor(point.z)}`;
  for (const anchor of [...profile.anchors, ...profile.fixtures]) blocks.set(key(civicTransform(anchor, p.origin, rotation, 31, 31)), { typeId: anchor.typeId, isSolid: true, isAir: false });
  const points = gazeboHostPoints(p);
  for (const point of Object.values(points)) blocks.set(key({ ...point, y: point.y - 1 }), { typeId: "minecraft:smooth_quartz", isSolid: true, isAir: false });
  let next = 0, failSpawn = false, failFinal = false;
  const dimension = { id: "minecraft:overworld", getBlock: (point) => blocks.get(key(point)) ?? { isAir: true, typeId: "minecraft:air" }, getEntities: () => actors2.filter((actor) => actor.isValid), spawnEntity: (typeId, location) => {
    const props = /* @__PURE__ */ new Map();
    const actor = { id: `host-${++next}`, isValid: true, typeId, dimension, location: { ...location }, nameTag: "", getDynamicProperty: (key2) => props.get(key2), setDynamicProperty: (key2, value) => props.set(key2, value), addTag() {
    }, getComponent: () => void 0, teleport(point) {
      this.location = { ...point };
    }, clearVelocity() {
    }, remove() {
      this.isValid = false;
    } };
    actors2.push(actor);
    if (failSpawn) throw Error("Spawn interrupted before identity write");
    return actor;
  } };
  world.getDynamicProperty = (key2) => properties.get(key2);
  world.setDynamicProperty = (key2, value) => {
    if (failFinal && key2 === KEY2 && JSON.parse(String(value)).phase === "READY") throw Error("Final save interrupted");
    properties.set(key2, value);
  };
  world.getDimension = () => dimension;
  world.getEntity = (id) => actors2.find((actor) => actor.id === id && actor.isValid);
  const player = new MockPlayer("gazebo-admin", "Operator", true);
  return { p, zone, points, properties, actors: actors2, blocks, dimension, player, preview: () => previewGazeboHost(p), get count() {
    return next;
  }, set failSpawn(v) {
    failSpawn = v;
  }, set failFinal(v) {
    failFinal = v;
  }, restore() {
    world.getDynamicProperty = saved.get;
    world.setDynamicProperty = saved.set;
    world.getDimension = saved.dimension;
    world.getEntity = saved.entity;
  } };
}
var f = fixture();
try {
  configureGazeboHost(f.preview(), f.player, () => true);
  let tick = () => {
    throw Error("Timer not installed");
  };
  system.runInterval = (fn) => {
    tick = fn;
    return 1;
  };
  installGazeboHost();
  const savedBlocks = new Map(f.blocks);
  f.blocks.clear();
  tick();
  const during = gazeboHostState()?.phase;
  for (const [k, v] of savedBlocks) f.blocks.set(k, v);
  tick();
  const after = gazeboHostState()?.phase;
  const available = !!gazeboHostAnchor(f.actors[0]);
  reconcileGazeboHost();
  console.log(JSON.stringify({ temporaryUnavailable: during, afterRecoveryTick: after, serviceAvailable: available, afterManualReconcile: gazeboHostState()?.phase, actorsCreated: f.count }, null, 2));
  import_strict.default.equal(during, "HELD");
  import_strict.default.equal(after, "HELD");
  import_strict.default.equal(available, false);
  import_strict.default.equal(f.count, 1);
} finally {
  f.restore();
}
