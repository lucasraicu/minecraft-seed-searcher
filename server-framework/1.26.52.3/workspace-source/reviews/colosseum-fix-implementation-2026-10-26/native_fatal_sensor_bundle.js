// server-addons/economy/tools/bedrock/native_fatal_sensor_probe.js
import { world, system, EntityDamageCause } from "@minecraft/server";
var wait = (ticks) => new Promise((resolve) => system.runTimeout(resolve, ticks));
system.run(async () => {
  const receipt = { probe: "native-fatal-sensor-v1", status: "FAIL", cases: [], errors: [], observationsOnly: true, liveWorldModified: false, playerQualified: false };
  const entities = [], byId = /* @__PURE__ */ new Map();
  const die = (event) => {
    const record = byId.get(event.deadEntity.id);
    if (record) record.deaths++;
  };
  try {
    const dimension = world.getDimension("minecraft:overworld");
    await world.tickingAreaManager.createTickingArea("fatal_sensor", { dimension, from: { x: 96, y: 64, z: 96 }, to: { x: 143, y: 100, z: 143 } });
    await wait(3);
    world.afterEvents.entityDie.subscribe(die);
    for (const variant of ["on_damage", "trigger"]) for (const config of [{ id: "nonlethal", damage: 5 }, { id: "lethal", damage: 25 }, { id: "shield-survives", damage: 25, shield: true }, { id: "shield-lethal", damage: 100, shield: true }]) {
      const entity = dimension.spawnEntity(`qualification:fatal_${variant}`, { x: 112 + entities.length * 2, y: 80, z: 120 });
      entities.push(entity);
      const record = { variant, ...config, deaths: 0, expectedKO: config.id === "lethal" || config.id === "shield-lethal" };
      receipt.cases.push(record);
      byId.set(entity.id, record);
      if (config.shield) entity.addEffect("absorption", 200, { amplifier: 1, showParticles: false });
    }
    const control = dimension.spawnEntity("qualification:fatal_control", { x: 132, y: 80, z: 120 });
    entities.push(control);
    const controlRecord = { variant: "control", id: "shield-survives", damage: 25, shield: true, deaths: 0, expectedKO: false };
    receipt.cases.push(controlRecord);
    byId.set(control.id, controlRecord);
    control.addEffect("absorption", 200, { amplifier: 1, showParticles: false });
    await wait(2);
    for (const entity of entities) {
      const record = byId.get(entity.id);
      record.accepted = entity.applyDamage(record.damage, { cause: EntityDamageCause.entityAttack });
    }
    await wait(3);
    for (const entity of entities) {
      const record = byId.get(entity.id);
      record.valid = entity.isValid;
      try {
        record.health = entity.getComponent("minecraft:health").currentValue;
        record.ko = entity.getProperty("qualification:ko");
      } catch (error) {
        record.readError = String(error);
      }
    }
    for (const variant of ["on_damage", "trigger"]) {
      const rows = receipt.cases.filter((row) => row.variant === variant);
      receipt[variant + "Candidate"] = rows.every((row) => row.deaths === 0 && row.ko === row.expectedKO && (row.id === "nonlethal" ? row.health === 15 : row.id === "shield-survives" ? row.health === 3 : row.health > 0));
    }
    if (controlRecord.deaths !== 0 || controlRecord.health !== 3) throw Error("Custom entity absorption control did not match native baseline");
    receipt.status = "PASS";
  } catch (error) {
    receipt.errors.push(String(error));
  } finally {
    world.afterEvents.entityDie.unsubscribe(die);
    for (const entity of entities) try {
      if (entity.isValid) entity.remove();
    } catch {
    }
    console.warn("[ECONOMY_RECEIPT]" + JSON.stringify(receipt));
  }
});
