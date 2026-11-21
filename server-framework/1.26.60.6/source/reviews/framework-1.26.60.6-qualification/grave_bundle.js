// server-addons/economy/tools/bedrock/native_grave_round_trip_probe.js
import { world, system, GameMode, ItemStack, EquipmentSlot } from "@minecraft/server";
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

// server-addons/economy/tools/bedrock/native_grave_round_trip_probe.js
var wait = (ticks) => new Promise((resolve) => system.runTimeout(resolve, ticks));
var assert = (value, message) => {
  if (!value) throw Error(message);
};
var acknowledgements = /* @__PURE__ */ new Map();
system.afterEvents.scriptEventReceive.subscribe((event) => {
  if (event.id !== "economy:arena_respawn_ack" || event.sourceType !== "Server" || event.sourceEntity || event.sourceBlock) return;
  try {
    const packet = JSON.parse(event.message);
    acknowledgements.set(packet.requestId, packet);
  } catch {
  }
});
system.run(async () => {
  const receipt = { probe: "native-grave-round-trip-v1", status: "FAIL", checks: {}, errors: [], liveWorldModified: false, clientFormsQualified: false };
  let player;
  try {
    const dimension = world.getDimension("minecraft:overworld");
    await world.tickingAreaManager.createTickingArea("grave_round_trip", { dimension, from: { x: 96, y: 64, z: 96 }, to: { x: 143, y: 110, z: 143 } });
    await wait(3);
    for (let x = 118; x <= 135; x++) for (let z = 118; z <= 123; z++) dimension.getBlock({ x, y: 79, z }).setType("minecraft:stone");
    assert(world.gameRules.keepInventory === true, "Actual Grave initialization did not enable its existing inventory retention rule");
    player = gameTest.spawnSimulatedPlayer({ dimension, x: 125, y: 80, z: 120 }, "ArenaGraveRoundTrip", GameMode.Survival);
    await wait(4);
    const inventory = () => player.getComponent("minecraft:inventory").container;
    const entrance = { dimension: dimension.id, x: 120.5, y: 80, z: 120.5 };
    const send = async (action, matchId, requestId) => {
      dimension.runCommand("scriptevent economy:arena_respawn " + JSON.stringify({ version: 1, action, playerId: player.id, matchId, requestId, entrance }));
      await wait(5);
      const ack = acknowledgements.get(requestId);
      assert(ack?.ready === true, "Missing or negative actual Grave acknowledgement: " + JSON.stringify(ack));
    };
    player.setSpawnPoint({ dimension, x: 132, y: 80, z: 120 });
    inventory().setItem(0, new ItemStack("minecraft:diamond", 7));
    const sword = new ItemStack("minecraft:diamond_sword", 1);
    sword.nameTag = "Arena survivor";
    sword.getComponent("minecraft:durability").damage = 31;
    inventory().setItem(1, sword);
    player.getComponent("minecraft:equippable").setEquipment(EquipmentSlot.Chest, new ItemStack("minecraft:diamond_chestplate", 1));
    player.addExperience(137);
    const xpBefore = player.getTotalXp();
    await send("ARM", "round_trip", "arm1");
    assert(player.getSpawnPoint()?.x === 120, "Actual temporary spawn did not change");
    receipt.checks.nativeGravePackAcknowledgesAdmission = true;
    await send("ACTIVATE", "round_trip", "activate1");
    const playerId = player.id;
    assert(player.kill() !== false, "Native player kill was rejected");
    await wait(8);
    const graves = dimension.getEntities({ type: "entity:grave_inventory" }).filter((entity) => entity.hasTag(playerId));
    assert(graves.length === 1, "Actual death did not create exactly one owned grave");
    const grave = graves[0], stored = grave.getComponent("minecraft:inventory").container;
    const stacks = [];
    for (let slot = 0; slot < stored.size; slot++) {
      const value = stored.getItem(slot);
      if (value) stacks.push(value);
    }
    assert(stacks.find((value) => value.typeId === "minecraft:diamond")?.amount === 7, "Diamonds were not placed in the actual grave");
    assert(stacks.find((value) => value.typeId === "minecraft:diamond_sword")?.getComponent("minecraft:durability").damage === 31, "Actual grave lost sword durability");
    assert(stacks.some((value) => value.typeId === "minecraft:diamond_chestplate"), "Actual grave lost equipped armor");
    assert(dimension.getEntities({ type: "minecraft:xp_orb" }).length === 0, "Arena death produced XP orbs");
    receipt.checks.nativeActualDeathPreservesXpAndGraveItems = true;
    assert(player.respawn() !== false, "Simulated player could not respawn");
    await wait(8);
    receipt.respawn = { location: player.location, spawn: player.getSpawnPoint(), xpBefore, xpAfter: player.getTotalXp() };
    assert(player.getTotalXp() === xpBefore, "Arena respawn lost or duplicated fractional XP");
    assert(Math.abs(player.location.x - entrance.x) < 0.1 && Math.abs(player.location.z - entrance.z) < 0.1 && player.getSpawnPoint()?.x === 132, "Arena return or prior home restoration failed");
    receipt.checks.nativeActualRespawnRestoresHome = true;
    const result = recoverGrave(grave, player, observeGrave(grave, player));
    assert(result.empty && result.transferred === 9, "Actual grave collection lost or duplicated items");
    let diamonds = 0;
    for (let slot = 0; slot < inventory().size; slot++) {
      const value = inventory().getItem(slot);
      if (value?.typeId === "minecraft:diamond") diamonds += value.amount;
    }
    assert(diamonds === 7, "Actual native grave recovered incorrect diamond quantity");
    receipt.checks.nativeOriginalGraveContentsRecovered = true;
    grave.setDynamicProperty("economy:retrieving", true);
    dimension.setBlockType(grave.location, "minecraft:air");
    grave.remove();
    await send("ARM", "survivor", "arm2");
    await send("FINISH", "survivor", "finish2");
    await wait(3);
    assert(player.getSpawnPoint()?.x === 132, "Survivor home spawn was not restored");
    player.setSpawnPoint(void 0);
    await send("ARM", "unset", "arm3");
    await send("FINISH", "unset", "finish3");
    await wait(3);
    assert(player.getSpawnPoint() === void 0, "Unset prior spawn was not restored");
    receipt.checks.nativeSurvivorAndUnsetSpawnRestore = true;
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
