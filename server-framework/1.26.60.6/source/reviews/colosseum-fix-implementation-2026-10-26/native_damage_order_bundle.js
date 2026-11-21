// server-addons/economy/tools/bedrock/native_damage_order_probe.js
import { world, system, GameMode, EntityDamageCause, ItemStack } from "@minecraft/server";
import * as gameTest from "@minecraft/server-gametest";
var wait = (ticks) => new Promise((resolve) => system.runTimeout(resolve, ticks));
system.run(async () => {
  const receipt = { probe: "native-damage-order-v1", status: "FAIL", cases: [], errors: [], observationsOnly: true, liveWorldModified: false };
  const players = [];
  let active;
  const observe = (kind, data) => {
    if (active && active.events.length < 40) active.events.push({ kind, ...data });
  };
  const before = (event) => {
    if (event.hurtEntity.id !== active?.player.id) return;
    observe("before", { damage: event.damage, health: active.player.getComponent("minecraft:health").currentValue });
    if (active.mode === "zero-before") event.damage = 0;
  };
  const hurt = (event) => {
    if (event.hurtEntity.id !== active?.player.id) return;
    observe("after-hurt", { damage: event.damage, health: active.player.getComponent("minecraft:health").currentValue });
    if (active.mode === "heal-after-hurt") try {
      active.player.getComponent("minecraft:health").setCurrentValue(8);
      active.healAttempted = true;
    } catch (error) {
      active.healError = String(error);
    }
  };
  const changed = (event) => {
    if (event.entity.id !== active?.player.id) return;
    observe("health", { old: event.oldValue, new: event.newValue });
    if (active.mode === "heal-health-change" && event.newValue <= 0 && !active.healAttempted) {
      active.healAttempted = true;
      try {
        active.player.getComponent("minecraft:health").setCurrentValue(8);
      } catch (error) {
        active.healError = String(error);
      }
    }
  };
  const died = (event) => {
    if (event.deadEntity.id === active?.player.id) {
      active.deaths++;
      observe("death", {});
    }
  };
  try {
    const dimension = world.getDimension("minecraft:overworld");
    await world.tickingAreaManager.createTickingArea("damage_order", { dimension, from: { x: 96, y: 64, z: 96 }, to: { x: 143, y: 100, z: 143 } });
    await wait(3);
    for (let x = 118; x <= 130; x++) for (let z = 118; z <= 124; z++) dimension.getBlock({ x, y: 79, z }).setType("minecraft:stone");
    world.beforeEvents.entityHurt.subscribe(before);
    world.afterEvents.entityHurt.subscribe(hurt);
    world.afterEvents.entityHealthChanged.subscribe(changed);
    world.afterEvents.entityDie.subscribe(died);
    for (const [index, config] of [{ mode: "heal-after-hurt", damage: 100 }, { mode: "heal-health-change", damage: 100 }, { mode: "zero-before", damage: 25, absorption: true }, { mode: "observe", damage: 25, absorption: true }].entries()) {
      const player = gameTest.spawnSimulatedPlayer({ dimension, x: 120 + index * 2, y: 80, z: 120 }, "DamageOrder" + index, GameMode.Survival);
      players.push(player);
      await wait(3);
      player.getComponent("minecraft:inventory").container.setItem(0, new ItemStack("minecraft:diamond_sword", 1));
      player.getComponent("minecraft:health").setCurrentValue(20);
      if (config.absorption) player.addEffect("absorption", 200, { amplifier: 1, showParticles: false });
      await wait(2);
      active = { ...config, player, events: [], deaths: 0 };
      player.applyDamage(config.damage, { cause: EntityDamageCause.entityAttack });
      await wait(4);
      let health, item;
      try {
        health = player.getComponent("minecraft:health").currentValue;
        item = player.getComponent("minecraft:inventory").container.getItem(0)?.typeId ?? null;
      } catch (error) {
        active.readError = String(error);
      }
      const { player: _, ...record } = active;
      receipt.cases.push({ ...record, health, item });
      active = void 0;
    }
    for (const absorption of [false, true]) {
      const entity = dimension.spawnEntity("qualification:minimum_health", { x: 128, y: 80, z: 120 });
      players.push(entity);
      if (absorption) entity.addEffect("absorption", 200, { amplifier: 1, showParticles: false });
      await wait(2);
      active = { mode: "minimum-health-prototype", absorption, player: entity, events: [], deaths: 0 };
      const component = entity.getComponent("minecraft:health");
      active.minimum = component.effectiveMin;
      entity.applyDamage(25, { cause: EntityDamageCause.entityAttack });
      await wait(3);
      const { player: _, ...record } = active;
      receipt.cases.push({ ...record, health: component.currentValue });
      active = void 0;
    }
    receipt.status = "PASS";
  } catch (error) {
    receipt.errors.push(String(error));
  } finally {
    world.beforeEvents.entityHurt.unsubscribe(before);
    world.afterEvents.entityHurt.unsubscribe(hurt);
    world.afterEvents.entityHealthChanged.unsubscribe(changed);
    world.afterEvents.entityDie.unsubscribe(died);
    for (const p of players) try {
      if (p.typeId === "minecraft:player") p.disconnect();
      else p.remove();
    } catch {
    }
    console.warn("[ECONOMY_RECEIPT]" + JSON.stringify(receipt));
  }
});
