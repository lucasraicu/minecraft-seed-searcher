// server-addons/economy/tools/bedrock/native_absorption_tracking_probe.js
import { world, system, GameMode, EntityDamageCause } from "@minecraft/server";
import * as gameTest from "@minecraft/server-gametest";
var wait = (ticks) => new Promise((resolve) => system.runTimeout(resolve, ticks));
system.run(async () => {
  const receipt = { probe: "native-absorption-tracking-v1", status: "FAIL", cases: [], errors: [], liveWorldModified: false, observationsOnly: true };
  const players = [];
  let active;
  const added = (event) => {
    if (event.entity.id !== active?.player.id) return;
    const actual = event.entity.getEffect("absorption");
    active.events.push({ kind: "grant", type: event.effect.typeId, eventAmplifier: event.effect.amplifier, eventDuration: event.effect.duration, actualAmplifier: actual?.amplifier, actualDuration: actual?.duration });
  };
  const before = (event) => {
    if (event.hurtEntity.id !== active?.player.id) return;
    const pending = { kind: "hit", eventDamage: event.damage, rawHealth: event.hurtEntity.getComponent("minecraft:health").currentValue };
    active.pending.push(pending);
    active.events.push(pending);
  };
  const after = (event) => {
    if (event.hurtEntity.id !== active?.player.id) return;
    const pending = active.pending.shift();
    if (!pending) {
      active.events.push({ kind: "unpaired-after-hurt", damage: event.damage });
      return;
    }
    pending.callbackHealth = event.hurtEntity.getComponent("minecraft:health").currentValue;
  };
  const effectBefore = (event) => {
    if (event.entity.id === active?.player.id) {
      const current = event.entity.getEffect("absorption");
      active.events.push({ kind: "before-grant", type: event.effectType, duration: event.duration, currentAmplifier: current?.amplifier, currentDuration: current?.duration });
    }
  };
  const health = (event) => {
    if (event.entity.id === active?.player.id) active.events.push({ kind: "health-change", old: event.oldValue, new: event.newValue });
  };
  const died = (event) => {
    if (event.deadEntity.id === active?.player.id) active.deaths++;
  };
  try {
    const dimension = world.getDimension("minecraft:overworld");
    await world.tickingAreaManager.createTickingArea("absorption_tracking", { dimension, from: { x: 96, y: 64, z: 96 }, to: { x: 143, y: 100, z: 143 } });
    await wait(3);
    for (let x = 118; x <= 136; x++) for (let z = 118; z <= 124; z++) dimension.getBlock({ x, y: 79, z }).setType("minecraft:stone");
    world.beforeEvents.effectAdd.subscribe(effectBefore);
    world.afterEvents.entityHealthChanged.subscribe(health);
    world.afterEvents.effectAdd.subscribe(added);
    world.beforeEvents.entityHurt.subscribe(before);
    world.afterEvents.entityHurt.subscribe(after);
    world.afterEvents.entityDie.subscribe(died);
    const cases = [{ id: "deplete-and-lethal", ops: [["grant", 0, 600], ["hit", 3], ["hit", 20], ["hit", 2]] }, { id: "shorter-same-level-refresh", ops: [["grant", 0, 600], ["hit", 3], ["grant", 0, 100], ["hit", 5]] }, { id: "ignored-lower-level", ops: [["grant", 1, 600], ["hit", 5], ["grant", 0, 100], ["hit", 4]] }, { id: "stronger-upgrade", ops: [["grant", 0, 600], ["hit", 3], ["grant", 1, 100], ["hit", 7], ["hit", 2]] }, { id: "same-tick-hits", ops: [["grant", 1, 600], ["double", 5, 9]] }];
    for (const [index, config] of cases.entries()) {
      const player = gameTest.spawnSimulatedPlayer({ dimension, x: 120 + index * 3, y: 80, z: 120 }, "Absorption" + index, GameMode.Survival);
      players.push(player);
      await wait(3);
      if (player.getEffects().length) throw Error("Expected native effect-free entry");
      player.getComponent("minecraft:health").setCurrentValue(20);
      active = { id: config.id, player, events: [], pending: [], deaths: 0 };
      for (const [op, value, extra] of config.ops) {
        if (op === "grant") {
          active.events.push({ kind: "script-grant-attempt", amplifier: value, duration: extra });
          player.addEffect("absorption", extra, { amplifier: value, showParticles: false });
          await wait(2);
        } else if (op === "double") {
          player.applyDamage(value, { cause: EntityDamageCause.entityAttack });
          player.applyDamage(extra, { cause: EntityDamageCause.entityAttack });
          await wait(2);
        } else {
          await wait(12);
          active.events.push({ kind: "script-health-before-damage", health: player.getComponent("minecraft:health").currentValue });
          player.applyDamage(value, { cause: EntityDamageCause.entityAttack });
          await wait(2);
        }
      }
      const { player: _, pending, ...result } = active;
      receipt.cases.push(result);
      active = void 0;
    }
    receipt.status = "PASS";
  } catch (error) {
    receipt.errors.push(String(error));
  } finally {
    world.beforeEvents.effectAdd.unsubscribe(effectBefore);
    world.afterEvents.entityHealthChanged.unsubscribe(health);
    world.afterEvents.effectAdd.unsubscribe(added);
    world.beforeEvents.entityHurt.unsubscribe(before);
    world.afterEvents.entityHurt.unsubscribe(after);
    world.afterEvents.entityDie.unsubscribe(died);
    for (const player of players) try {
      player.disconnect();
    } catch {
    }
    console.warn("[ECONOMY_RECEIPT]" + JSON.stringify(receipt));
  }
});
