// server-addons/economy/tools/bedrock/native_grave_recovery_probe.js
import { world, system, GameMode, ItemStack } from "@minecraft/server";
import * as gameTest from "@minecraft/server-gametest";

// server-addons/compatibility/vendor/grave/scripts/grave-recovery.js
var STATE = "economy:grave_recovery";
function state(grave) {
  const raw = grave.getDynamicProperty(STATE);
  if (raw === void 0) return { version: 1, revision: 0, phase: "READY" };
  const saved = JSON.parse(String(raw));
  if (saved.version !== 1 || !Number.isSafeInteger(saved.revision) || saved.revision < 0 || !["READY", "TRANSFER", "DISCARD", "HELD"].includes(saved.phase)) throw Error("Invalid grave recovery state");
  return saved;
}
function save(grave, next) {
  const raw = JSON.stringify(next);
  grave.setDynamicProperty(STATE, raw);
  if (grave.getDynamicProperty(STATE) !== raw) throw Error("Grave recovery save could not be verified");
}
function authorized(grave, player) {
  if (!player || player.typeId !== "minecraft:player" || !grave.hasTag(player.id)) throw Error("Only the grave owner may retrieve or discard its items");
  if (grave.getDynamicProperty("economy:retrieving") === true) throw Error("This grave is already being removed");
}
function container(grave) {
  const value = grave.getComponent("inventory")?.container;
  if (!value || !Number.isSafeInteger(value.size) || value.size < 1) throw Error("Grave inventory is unavailable");
  return value;
}
function items(value) {
  const result = [];
  for (let slot = 0; slot < value.size; slot++) {
    const item = value.getItem(slot);
    if (item) {
      if (!Number.isSafeInteger(item.amount) || item.amount < 1) throw Error("Invalid grave item quantity");
      result.push({ slot, item });
    }
  }
  return result;
}
function preview(item) {
  const durability = item.getComponent?.("minecraft:durability");
  const enchantments = item.getComponent?.("minecraft:enchantable")?.getEnchantments?.() ?? [];
  const properties = (item.getDynamicPropertyIds?.() ?? []).sort().map((key) => [key, item.getDynamicProperty(key)]);
  return JSON.stringify([
    item.typeId,
    item.amount,
    item.nameTag ?? "",
    item.getLore?.() ?? [],
    durability?.damage,
    enchantments.map((value) => [value.type.id, value.level]).sort(),
    properties
  ]);
}
function unchanged(value, snapshot) {
  const current = items(value);
  return current.length === snapshot.length && current.every((entry, i) => {
    const previous = snapshot[i];
    return entry.slot === previous.slot && preview(entry.item) === preview(previous.item) && (!entry.item.isStackable || entry.item.isStackableWith(previous.item));
  });
}
function observeGrave(grave, player) {
  authorized(grave, player);
  const saved = state(grave);
  if (saved.phase !== "READY") throw Error("Grave recovery is held for operator review; no items will be retried");
  return { graveId: grave.id, owner: player.id, revision: saved.revision, contents: items(container(grave)) };
}
function validateObservation(grave, player, observation) {
  authorized(grave, player);
  const saved = state(grave);
  if (saved.phase !== "READY" || observation.graveId !== grave.id || observation.owner !== player.id || observation.revision !== saved.revision || !unchanged(container(grave), observation.contents)) {
    throw Error("Grave contents changed. Open the grave again before continuing");
  }
  return saved;
}
function hold(grave, saved) {
  try {
    save(grave, { version: 1, revision: saved.revision + 1, phase: "HELD" });
  } catch {
  }
}
function recoverGrave(grave, player, observation) {
  let saved = validateObservation(grave, player, observation);
  const source = container(grave), destination = player.getComponent("inventory")?.container;
  if (!destination || typeof source.transferItem !== "function") throw Error("Native inventory transfer is unavailable");
  let transferred = 0;
  for (const { slot } of observation.contents) {
    const before = source.getItem(slot);
    if (!before) continue;
    save(grave, { version: 1, revision: saved.revision, phase: "TRANSFER", slot });
    try {
      source.transferItem(slot, destination);
      const after = source.getItem(slot);
      if (after && (after.typeId !== before.typeId || after.amount > before.amount || after.isStackable && !after.isStackableWith(before))) throw Error("Unexpected grave transfer result");
      transferred += before.amount - (after?.amount ?? 0);
      saved = { version: 1, revision: saved.revision + 1, phase: "READY" };
      save(grave, saved);
    } catch (error) {
      hold(grave, saved);
      throw error;
    }
  }
  return { transferred, empty: items(source).length === 0 };
}
function discardGraveContents(grave, player, observation) {
  const saved = validateObservation(grave, player, observation), source = container(grave);
  save(grave, { version: 1, revision: saved.revision, phase: "DISCARD" });
  try {
    for (const { slot } of observation.contents) source.setItem(slot, void 0);
    if (items(source).length) throw Error("Grave contents could not be fully discarded");
    save(grave, { version: 1, revision: saved.revision + 1, phase: "READY" });
    return { empty: true };
  } catch (error) {
    hold(grave, saved);
    throw error;
  }
}

// server-addons/economy/tools/bedrock/native_grave_recovery_probe.js
var wait = (ticks) => new Promise((resolve) => system.runTimeout(resolve, ticks));
var assert = (value, message) => {
  if (!value) throw Error(message);
};
system.run(async () => {
  const receipt = { probe: "native-grave-recovery-v1", status: "FAIL", checks: {}, errors: [], containerOnly: true, liveWorldModified: false };
  let player;
  try {
    const dimension = world.getDimension("minecraft:overworld");
    await world.tickingAreaManager.createTickingArea("grave_recovery", { dimension, from: { x: 96, y: 64, z: 96 }, to: { x: 143, y: 110, z: 143 } });
    await wait(3);
    dimension.getBlock({ x: 120, y: 79, z: 120 }).setType("minecraft:stone");
    const block = dimension.getBlock({ x: 124, y: 80, z: 120 });
    block.setType("minecraft:chest");
    player = gameTest.spawnSimulatedPlayer({ dimension, x: 120, y: 80, z: 120 }, "GraveRecovery", GameMode.Survival);
    await wait(3);
    const destination = player.getComponent("minecraft:inventory").container;
    const source = block.getComponent("minecraft:inventory").container;
    const clear = () => {
      for (let i = 0; i < source.size; i++) source.setItem(i, void 0);
      for (let i = 0; i < destination.size; i++) destination.setItem(i, void 0);
    };
    let serial = 0;
    const grave = (container2 = source) => {
      const prefix = `grave_probe_${++serial}:`;
      return {
        id: prefix,
        hasTag: (id) => id === player.id,
        getComponent: () => ({ container: container2 }),
        getDynamicProperty: (key) => world.getDynamicProperty(prefix + key),
        setDynamicProperty: (key, value) => world.setDynamicProperty(prefix + key, value)
      };
    };
    const fill = () => {
      for (let i = 0; i < destination.size; i++) destination.setItem(i, new ItemStack("minecraft:stone", 64));
    };
    clear();
    fill();
    source.setItem(0, new ItemStack("minecraft:carrot", 16));
    const full = grave();
    let outcome = recoverGrave(full, player, observeGrave(full, player));
    assert(outcome.transferred === 0 && !outcome.empty && source.getItem(0)?.amount === 16, "Full inventory lost grave contents");
    receipt.checks.nativeFullInventoryKeepsContents = true;
    destination.setItem(0, new ItemStack("minecraft:carrot", 60));
    outcome = recoverGrave(full, player, observeGrave(full, player));
    receipt.partial = { transferred: outcome.transferred, source: source.getItem(0)?.amount ?? 0, destination: destination.getItem(0)?.amount ?? 0 };
    assert(outcome.transferred === 4 && !outcome.empty && source.getItem(0)?.amount === 12 && destination.getItem(0)?.amount === 64, "Native partial transfer did not preserve source remainder: " + JSON.stringify(receipt.partial));
    destination.setItem(1, void 0);
    outcome = recoverGrave(full, player, observeGrave(full, player));
    assert(outcome.transferred === 12 && outcome.empty, "Remainder could not be recovered");
    receipt.checks.nativePartialAndRetryPreserveQuantity = true;
    clear();
    const sword = new ItemStack("minecraft:diamond_sword", 1);
    sword.nameTag = "Native preserved sword";
    sword.setLore(["Saved original"]);
    sword.setDynamicProperty("qualification:receipt", "unique");
    sword.getComponent("minecraft:durability").damage = 27;
    source.setItem(3, sword);
    const special = grave();
    outcome = recoverGrave(special, player, observeGrave(special, player));
    const delivered = destination.getItem(0);
    assert(outcome.transferred === 1 && outcome.empty && delivered?.typeId === "minecraft:diamond_sword" && delivered.nameTag === sword.nameTag && delivered.getLore()[0] === "Saved original" && delivered.getDynamicProperty("qualification:receipt") === "unique" && delivered.getComponent("minecraft:durability").damage === 27, "Native nonstackable metadata lost");
    receipt.checks.nativeNonstackableOriginalMetadata = true;
    for (const afterWrite of [false, true]) {
      clear();
      source.setItem(0, new ItemStack("minecraft:diamond", 3));
      const wrapper = { size: source.size, getItem: (slot) => source.getItem(slot), transferItem: (slot, to) => {
        if (afterWrite) source.transferItem(slot, to);
        throw Error("injected native write fault");
      } };
      const held = grave(wrapper);
      let rejected2 = false;
      try {
        recoverGrave(held, player, observeGrave(held, player));
      } catch {
        rejected2 = true;
      }
      assert(rejected2, "Write failure was not rejected");
      rejected2 = false;
      try {
        observeGrave(held, player);
      } catch {
        rejected2 = true;
      }
      assert(rejected2 && (source.getItem(0)?.amount ?? 0) === (afterWrite ? 0 : 3) && (destination.getItem(0)?.amount ?? 0) === (afterWrite ? 3 : 0), "Held native write duplicated or lost custody");
    }
    receipt.checks.nativeFailedWritesFenceReplay = true;
    clear();
    source.setItem(0, new ItemStack("minecraft:diamond", 3));
    const discard = grave(), old = observeGrave(discard, player);
    source.setItem(0, new ItemStack("minecraft:diamond", 4));
    let rejected = false;
    try {
      discardGraveContents(discard, player, old);
    } catch {
      rejected = true;
    }
    assert(rejected && source.getItem(0)?.amount === 4, "Stale discard confirmation deleted new items");
    discardGraveContents(discard, player, observeGrave(discard, player));
    assert(!source.getItem(0) && !destination.getItem(0), "Native confirmed discard granted items or left contents");
    receipt.checks.nativeStaleAndConfirmedDiscard = true;
    receipt.status = "PASS";
  } catch (error) {
    receipt.errors.push(String(error));
  } finally {
    try {
      player?.disconnect();
    } catch {
    }
    console.warn("[ECONOMY_RECEIPT]" + JSON.stringify(receipt));
  }
});
