// server-addons/economy/tools/bedrock/native_arena_potions_probe.js
import { world, system, GameMode, Potions } from "@minecraft/server";
import * as gameTest from "@minecraft/server-gametest";
var wait = (ticks) => new Promise((resolve) => system.runTimeout(resolve, ticks));
var assert = (value, message) => {
  if (!value) throw Error(message);
};
system.run(async () => {
  const receipt = { probe: "native-arena-potion-observations-v1", status: "FAIL", observationsOnly: true, cases: [], errors: [], liveWorldModified: false };
  const players = [];
  let active;
  const inspect = (event) => {
    if (event.hurtEntity?.id !== players[0]?.id || !active) return;
    const source = event.damageSource;
    let owner;
    try {
      owner = source.damagingProjectile?.getComponent("minecraft:projectile")?.owner?.id;
    } catch {
    }
    active.damage.push({
      cause: source.cause,
      damage: event.damage,
      damagingEntityId: source.damagingEntity?.id ?? null,
      projectileType: source.damagingProjectile?.typeId ?? null,
      projectileOwner: owner ?? null
    });
  };
  const spawn = (event) => {
    if (!active) return;
    try {
      const component = event.entity.getComponent("minecraft:projectile");
      if (component) active.spawns.push({ typeId: event.entity.typeId, owner: component.owner?.id ?? null });
    } catch {
    }
  };
  world.beforeEvents.entityHurt.subscribe(inspect);
  world.afterEvents.entitySpawn.subscribe(spawn);
  try {
    const dimension = world.getDimension("minecraft:overworld");
    await world.tickingAreaManager.createTickingArea("arena_potions", { dimension, from: { x: 96, y: 64, z: 96 }, to: { x: 143, y: 110, z: 143 } });
    await wait(3);
    for (let x = 117; x <= 128; x++) for (let z = 117; z <= 123; z++) dimension.getBlock({ x, y: 79, z }).setType("minecraft:stone");
    for (let i = 0; i < 2; i++) players.push(gameTest.spawnSimulatedPlayer({ dimension, x: 120 + i * 4, y: 80, z: 120 }, `Potion${i}`, GameMode.Survival));
    await wait(4);
    const [target, caster] = players;
    for (const [effectName, effectId] of [["weakness", "weakness"], ["harming", "harming"], ["poison", "poison"]]) {
      for (const effect of target.getEffects()) target.removeEffect(effect.typeId);
      target.getComponent("minecraft:health").setCurrentValue(20);
      caster.teleport({ x: 124.5, y: 80, z: 120.5 }, { dimension });
      target.teleport({ x: 120.5, y: 80, z: 120.5 }, { dimension });
      const type = Potions.getEffectType(`minecraft:${effectId}`) ?? Potions.getEffectType(effectId);
      assert(type, `No native ${effectId} potion type`);
      const potion = Potions.resolve(type, "ThrownSplash");
      caster.getComponent("minecraft:inventory").container.setItem(0, potion);
      active = { effectName, damage: [], spawns: [], accepted: false };
      caster.lookAtLocation({ x: 120.5, y: 80, z: 120.5 });
      await wait(2);
      active.accepted = caster.useItemInSlot(0);
      await wait(35);
      active.health = target.getComponent("minecraft:health").currentValue;
      active.effects = target.getEffects().map((effect) => effect.typeId);
      assert(active.accepted && active.spawns.length > 0, `No actual thrown ${effectName} potion`);
      if (effectName === "weakness") assert(active.effects.some((id) => id.endsWith("weakness")), "Actual weakness did not reach target");
      if (effectName === "harming") assert(active.health < 20 && active.damage.length > 0, "Actual harming damage was not observed");
      if (effectName === "poison") assert(active.effects.some((id) => id.endsWith("poison")), "Actual poison did not reach target");
      receipt.cases.push(active);
      active = void 0;
      caster.stopUsingItem();
      await wait(8);
    }
    receipt.status = "PASS_OBSERVATIONS";
  } catch (error) {
    receipt.errors.push(String(error));
    if (active) receipt.incompleteCase = active;
  } finally {
    world.beforeEvents.entityHurt.unsubscribe(inspect);
    world.afterEvents.entitySpawn.unsubscribe(spawn);
    for (const player of players) try {
      player.disconnect();
    } catch {
    }
    console.warn("[ECONOMY_RECEIPT]" + JSON.stringify(receipt));
  }
});
