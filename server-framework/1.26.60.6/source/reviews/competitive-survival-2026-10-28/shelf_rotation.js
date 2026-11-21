// source/reviews/competitive-survival-2026-10-28/shelf_rotation.ts
import { world, system, BlockPermutation, ItemStack } from "@minecraft/server";

// source/server-addons/economy/src/core/cow_runtime.mjs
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

// source/server-addons/economy/src/core/lottery_schedule.ts
var CST_OFFSET_MINUTES = -360;
var CDT_OFFSET_MINUTES = -300;
var CST_OFFSET_MS = CST_OFFSET_MINUTES * 6e4;
var CDT_OFFSET_MS = CDT_OFFSET_MINUTES * 6e4;

// source/server-addons/economy/src/core/auction_calendar.ts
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

// source/server-addons/economy/src/runtime/display_sample_identity.ts
function displaySampleIdentity(item2) {
  const potion = item2.getComponent("minecraft:potion");
  return JSON.stringify({ item: itemIdentity(item2), amount: item2.amount, ...potion ? { potion: { effect: potion.potionEffectType.id, delivery: potion.potionDeliveryType.id, duration: potion.potionEffectType.durationTicks } } : {} });
}
function prepareDisplaySampleIdentity(item2, sampleId) {
  if (item2.amount !== 1 || !/^[-a-zA-Z0-9_:]{1,120}$/.test(sampleId)) throw Error("Split one actual item into its own inventory slot for a display sample");
  const originalLore = item2.getLore();
  if (originalLore.length >= 20) throw Error("This sample has no free lore line for its reversible custody marker");
  return { version: 1, sampleId, original: displaySampleIdentity(item2), originalLore, marker: `\xA70[economy-display:${sampleId}]` };
}
function markDisplaySample(item2, identity) {
  if (identity.version !== 1 || displaySampleIdentity(item2) !== identity.original || JSON.stringify(item2.getLore()) !== JSON.stringify(identity.originalLore)) throw Error("Original display sample changed before marking");
  const marked = item2.clone();
  marked.setLore([...identity.originalLore, identity.marker]);
  if (marked.amount !== 1 || !marked.getLore().includes(identity.marker)) throw Error("Display custody marker could not be applied");
  return marked;
}
function restoreDisplaySample(item2, identity) {
  if (identity.version !== 1 || item2.amount !== 1 || JSON.stringify(item2.getLore()) !== JSON.stringify([...identity.originalLore, identity.marker])) throw Error("Display sample marker changed; native item remains held");
  const restored = item2.clone();
  restored.setLore(identity.originalLore);
  if (displaySampleIdentity(restored) !== identity.original) throw Error("Display sample metadata changed; native item remains held");
  return restored;
}

// source/reviews/competitive-survival-2026-10-28/shelf_rotation.ts
var wait = (ticks) => new Promise((resolve) => system.runTimeout(resolve, ticks));
system.run(async () => {
  const receipt = { probe: "competitive-nine-native-samples-v1", status: "FAIL", observationsOnly: true, checks: {}, errors: [] }, entities = [];
  try {
    const dimension = world.getDimension("minecraft:overworld");
    await world.tickingAreaManager.createTickingArea("competitive_shelf_rotation", { dimension, from: { x: 112, y: 64, z: 112 }, to: { x: 143, y: 100, z: 143 } });
    await wait(3);
    for (let x = 123; x <= 132; x++) for (let z = 119; z <= 121; z++) dimension.getBlock({ x, y: 78, z }).setType("minecraft:stone");
    const shelf = dimension.getBlock({ x: 130, y: 80, z: 120 }), counter = dimension.getBlock({ x: 130, y: 79, z: 120 }), hopper = dimension.getBlock({ x: 130, y: 81, z: 120 });
    counter.setType("minecraft:stone");
    shelf.setType("minecraft:birch_shelf");
    const toggle = (disabled) => hopper.setPermutation(BlockPermutation.resolve("minecraft:hopper", { facing_direction: 0, toggle_bit: disabled }));
    toggle(true);
    const storageBlock = dimension.getBlock({ x: 125, y: 79, z: 120 }), returnBlock = dimension.getBlock({ x: 123, y: 79, z: 120 });
    storageBlock.setType("minecraft:chest");
    returnBlock.setType("minecraft:chest");
    await wait(3);
    const stored = storageBlock.getComponent("minecraft:inventory").container, returned = returnBlock.getComponent("minecraft:inventory").container, input = hopper.getComponent("minecraft:inventory").container;
    const samples = Array.from({ length: 9 }, (_, i) => {
      const item2 = new ItemStack(i < 6 ? "minecraft:diamond" : "minecraft:shield", 1);
      if (i === 6) {
        item2.nameTag = "Original named shield";
        item2.getComponent("minecraft:durability").damage = 7;
        item2.setDynamicProperty("economy:original", "retained");
      }
      if (i === 7) item2.setLore(["Original lore"]);
      const evidence = prepareDisplaySampleIdentity(item2, `native_${i}`);
      return { evidence, original: displaySampleIdentity(item2), marked: markDisplaySample(item2, evidence) };
    });
    const id = (item2) => {
      if (!item2) throw Error("Missing actual native sample");
      const matches = samples.filter((s) => item2.getLore().includes(s.evidence.marker));
      if (matches.length !== 1) throw Error("Ambiguous native sample identity");
      return samples.indexOf(matches[0]);
    };
    for (let i = 0; i < 9; i++) stored.setItem(i, samples[i].marked);
    const push = async (indices) => {
      toggle(true);
      for (let i = 0; i < indices.length; i++) {
        if (input.getItem(i)) throw Error("Input transit slot is occupied");
        stored.moveItem(indices[i], i, input);
      }
      toggle(false);
      for (let tick = 0; tick < 40 && input.emptySlotsCount !== input.size; tick++) await wait(1);
      toggle(true);
      if (input.emptySlotsCount !== input.size) throw Error("Shelf did not receive all three real samples");
    };
    const extract = async (expected) => {
      const cart = dimension.spawnEntity("minecraft:hopper_minecart", { x: 130.5, y: 79.5, z: 120.5 });
      entities.push(cart);
      const output = cart.getComponent("minecraft:inventory").container;
      for (let tick = 0; tick < 50; tick++) {
        cart.teleport({ x: 130.5, y: 79.5, z: 120.5 });
        cart.clearVelocity();
        await wait(1);
        if (output.size - output.emptySlotsCount === 3) break;
      }
      const observed = Array.from({ length: output.size }, (_, slot) => ({ slot, item: output.getItem(slot) })).filter((entry) => entry.item);
      const ids = observed.map((entry) => id(entry.item)).sort((a, b) => a - b);
      if (JSON.stringify(ids) !== JSON.stringify([...expected].sort((a, b) => a - b)) || observed.some((entry) => entry.item.amount !== 1)) throw Error("Three shelf samples were missing, merged or changed");
      return { cart, output, observed };
    };
    await push([0, 1, 2]);
    let displayed = [0, 1, 2];
    const rounds = [];
    for (const desired of [[3, 4, 5], [6, 7, 8], [0, 1, 2]]) {
      const slots = desired.map((sample) => {
        for (let slot = 0; slot < stored.size; slot++) if (stored.getItem(slot) && id(stored.getItem(slot)) === sample) return slot;
        throw Error("Hidden native sample missing");
      });
      toggle(true);
      for (let i = 0; i < 3; i++) stored.moveItem(slots[i], i, input);
      const pulled = await extract(displayed);
      for (let i = 0; i < 3; i++) pulled.output.moveItem(pulled.observed[i].slot, slots[i], stored);
      if (pulled.output.emptySlotsCount !== pulled.output.size) throw Error("Extraction transit still contains owned items");
      pulled.cart.remove();
      toggle(false);
      for (let tick = 0; tick < 40 && input.emptySlotsCount !== input.size; tick++) await wait(1);
      toggle(true);
      if (input.emptySlotsCount !== input.size) throw Error("Rotation insertion incomplete");
      const hidden = Array.from({ length: stored.size }, (_, slot) => stored.getItem(slot)).filter(Boolean);
      if (hidden.length !== 6) throw Error("Rotation used more or fewer than six hidden sample addresses");
      displayed = desired;
      rounds.push({ displayed, hidden: hidden.map((item2) => id(item2)).sort((a, b) => a - b) });
    }
    const final = await extract(displayed), sources = [
      { container: stored, entries: Array.from({ length: stored.size }, (_, slot) => ({ slot, item: stored.getItem(slot) })).filter((entry) => entry.item) },
      { container: final.output, entries: final.observed }
    ];
    const recovered = [];
    for (const source of sources) for (const entry of source.entries) {
      const index = id(entry.item), restored = restoreDisplaySample(entry.item, samples[index].evidence);
      source.container.setItem(entry.slot, restored);
      if (displaySampleIdentity(source.container.getItem(entry.slot)) !== samples[index].original) throw Error("Restored native metadata differs");
      source.container.moveItem(entry.slot, index, returned);
      recovered.push(index);
    }
    if (final.output.emptySlotsCount !== final.output.size) throw Error("Final native extraction not empty");
    final.cart.remove();
    receipt.rounds = rounds;
    receipt.recovered = recovered.sort((a, b) => a - b);
    receipt.checks.nineDistinctNativeSamples = recovered.length === 9 && new Set(recovered).size === 9;
    receipt.checks.sixHiddenThreeDisplayed = rounds.length === 3 && rounds.every((r) => r.hidden.length === 6 && (/* @__PURE__ */ new Set([...r.hidden, ...r.displayed])).size === 9);
    receipt.checks.stackableLoreMarkerPreventsMerging = returned.getItem(0)?.typeId === "minecraft:diamond" && returned.getItem(1)?.amount === 1;
    receipt.checks.originalMetadataRestored = samples.every((sample, i) => displaySampleIdentity(returned.getItem(i)) === sample.original);
    receipt.checks.emptyTransitWithoutShelfDestruction = input.emptySlotsCount === input.size && stored.emptySlotsCount === stored.size && shelf.typeId === "minecraft:birch_shelf";
    receipt.status = Object.values(receipt.checks).every((v) => v === true) ? "PASS" : "FAIL";
  } catch (error) {
    receipt.errors.push(String(error));
  } finally {
    for (const entity of entities) try {
      if (entity.isValid) entity.remove();
    } catch {
    }
    console.warn("[ECONOMY_RECEIPT]" + JSON.stringify(receipt));
  }
});
