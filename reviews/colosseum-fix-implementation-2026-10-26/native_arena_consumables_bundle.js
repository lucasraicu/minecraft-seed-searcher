// server-addons/economy/tools/bedrock/native_arena_consumables_probe.js
import { world, system, GameMode, ItemStack, EntityDamageCause } from "@minecraft/server";
import * as gameTest from "@minecraft/server-gametest";
var wait = (ticks) => new Promise((resolve) => system.runTimeout(resolve, ticks));
system.run(async () => {
  const receipt = { probe: "native-arena-consumables-v1", status: "FAIL", cases: [], errors: [], liveWorldModified: false, observationsOnly: true };
  const players = [];
  let active;
  const snapshot = (player) => player.getEffects().map((e) => ({ id: e.typeId, amplifier: e.amplifier, duration: e.duration }));
  const complete = (event) => {
    if (event.source.id === active?.player.id) active.events.push({ kind: "complete-use", item: event.itemStack.typeId, effects: snapshot(event.source) });
  };
  const effect = (event) => {
    if (event.entity.id === active?.player.id) active.events.push({ kind: "effect-added", id: event.effect.typeId, amplifier: event.effect.amplifier, duration: event.effect.duration });
  };
  const health = (event) => {
    if (event.entity.id === active?.player.id) active.events.push({ kind: "health", old: event.oldValue, new: event.newValue });
  };
  try {
    const dimension = world.getDimension("minecraft:overworld");
    await world.tickingAreaManager.createTickingArea("arena_consumables", { dimension, from: { x: 96, y: 64, z: 96 }, to: { x: 143, y: 100, z: 143 } });
    await wait(3);
    for (let x = 118; x <= 132; x++) for (let z = 118; z <= 124; z++) dimension.getBlock({ x, y: 79, z }).setType("minecraft:stone");
    world.afterEvents.itemCompleteUse.subscribe(complete);
    world.afterEvents.effectAdd.subscribe(effect);
    world.afterEvents.entityHealthChanged.subscribe(health);
    const cases = [["golden_apple", "golden_apple"], ["enchanted_golden_apple", "golden_apple"], ["golden_apple", "enchanted_golden_apple"]];
    for (const [index, items] of cases.entries()) {
      const player = gameTest.spawnSimulatedPlayer({ dimension, x: 120 + index * 3, y: 80, z: 120 }, "ArenaFood" + index, GameMode.Survival);
      players.push(player);
      await wait(3);
      if (player.getEffects().length) throw Error("Effect-free entry required");
      active = { player, items, events: [] };
      for (const [step, id] of items.entries()) {
        const inv = player.getComponent("minecraft:inventory").container;
        inv.setItem(0, new ItemStack("minecraft:" + id, 1));
        if (player.useItemInSlot(0) !== true) throw Error("Native item use rejected:" + id);
        await wait(40);
        player.stopUsingItem();
        if (inv.getItem(0)?.typeId === "minecraft:" + id) throw Error("Native item was not consumed:" + id);
        active.events.push({ kind: "consumed", item: id, effects: snapshot(player) });
        player.removeEffect("regeneration");
        const damage = step === 0 ? 3 : 5;
        player.applyDamage(damage, { cause: EntityDamageCause.entityAttack });
        await wait(2);
        active.events.push({ kind: "observed-hit", damage, health: player.getComponent("minecraft:health").currentValue });
      }
      const { player: _, ...record } = active;
      receipt.cases.push(record);
      active = void 0;
    }
    receipt.status = "PASS";
  } catch (error) {
    receipt.errors.push(String(error));
  } finally {
    world.afterEvents.itemCompleteUse.unsubscribe(complete);
    world.afterEvents.effectAdd.unsubscribe(effect);
    world.afterEvents.entityHealthChanged.unsubscribe(health);
    for (const player of players) try {
      player.disconnect();
    } catch {
    }
    console.warn("[ECONOMY_RECEIPT]" + JSON.stringify(receipt));
  }
});
