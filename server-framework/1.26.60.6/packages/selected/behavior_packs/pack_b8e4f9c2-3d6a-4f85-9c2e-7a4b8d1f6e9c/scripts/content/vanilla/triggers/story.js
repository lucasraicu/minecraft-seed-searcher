/**
 * Java-equivalent triggers used by the story tab (and available to plugins):
 *
 *  - cured_zombie_villager: the player who fed the golden apple sees the cure finish
 *  - blocked_by_shield:     a shield in use absorbs an attack ({ projectile: true } for projectiles only)
 *  - enchanted_item:        an item is enchanted at an enchanting table ({ levels: n } minimum levels spent)
 */
import { system, world, EntityInitializationCause, EquipmentSlot } from "@minecraft/server";
import { registerTrigger, refs, pending, hit } from "../../../core/triggers/index.js";
import { onAfter } from "../../../core/events.js";

const isPlayer = (e) => {
  try {
    return e?.typeId === "minecraft:player";
  } catch {
    return false;
  }
};

const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;

// ---------------------------------------------------------------------------
// cured_zombie_villager
// ---------------------------------------------------------------------------
/** @type {{ playerId: string, location: import("@minecraft/server").Vector3, dimension: string, tick: number }[]} */
const cures = [];
const CURE_WINDOW_TICKS = 20 * 60 * 6; // conversions take 3-5 minutes

registerTrigger("cured_zombie_villager", {
  start() {
    onAfter("playerInteractWithEntity", (ev) => {
      if (ev.target.typeId !== "minecraft:zombie_villager_v2" && ev.target.typeId !== "minecraft:zombie_villager") return;
      if (ev.beforeItemStack?.typeId !== "minecraft:golden_apple") return;
      cures.push({ playerId: ev.player.id, entityId: ev.target.id, location: ev.target.location, dimension: ev.target.dimension.id, tick: system.currentTick });
      while (cures.length > 64) cures.shift();
    });
    onAfter("entitySpawn", (ev) => {
      if (ev.cause !== EntityInitializationCause.Transformed) return;
      const villager = ev.entity;
      if (!villager.isValid || (villager.typeId !== "minecraft:villager_v2" && villager.typeId !== "minecraft:villager")) return;
      const now = system.currentTick;
      // The zombie may have wandered while converting: take the closest recent cure.
      let best;
      for (const c of cures) {
        if (c.dimension !== villager.dimension.id || now - c.tick > CURE_WINDOW_TICKS) continue;
        const d = dist2(c.location, villager.location);
        if (d < 48 * 48 && (!best || d < best.d)) best = { c, d };
      }
      if (!best) return;
      cures.splice(cures.indexOf(best.c), 1);
      const player = world.getAllPlayers().find((p) => p.id === best.c.playerId);
      if (!player) return;
      for (const ref of pending(player, refs("cured_zombie_villager"))) hit(player, ref);
    });
  },
});

// ---------------------------------------------------------------------------
// blocked_by_shield
// ---------------------------------------------------------------------------
function holdsShield(player) {
  try {
    const eq = player.getComponent("minecraft:equippable");
    return eq?.getEquipment(EquipmentSlot.Offhand)?.typeId === "minecraft:shield" || eq?.getEquipment(EquipmentSlot.Mainhand)?.typeId === "minecraft:shield";
  } catch {
    return false;
  }
}

/** A shield only blocks attacks coming from in front of the player. */
function facing(player, from) {
  const view = player.getViewDirection();
  const dx = from.x - player.location.x;
  const dz = from.z - player.location.z;
  const len = Math.hypot(dx, dz) || 1;
  return (view.x * dx + view.z * dz) / len > 0.1;
}

/** @type {Map<string, { tick: number, projectile: boolean }>} */
const blockCandidates = new Map();
const hurtTick = new Map();

registerTrigger("blocked_by_shield", {
  start() {
    onAfter("projectileHitEntity", (ev) => {
      const player = ev.getEntityHit()?.entity;
      if (!isPlayer(player) || !player.isSneaking || !holdsShield(player)) return;
      const origin = ev.source?.location ?? ev.projectile?.location ?? ev.location;
      if (origin && !facing(player, origin)) return;
      blockCandidates.set(player.id, { tick: system.currentTick, projectile: true });
      // If the player took no damage this tick or the next, the shield caught it.
      system.runTimeout(() => {
        const c = blockCandidates.get(player.id);
        if (!c || !player.isValid) return;
        blockCandidates.delete(player.id);
        if ((hurtTick.get(player.id) ?? -10) >= c.tick) return;
        for (const ref of pending(player, refs("blocked_by_shield"))) hit(player, ref);
      }, 2);
    });
    onAfter("entityHurt", (ev) => {
      if (isPlayer(ev.hurtEntity) && ev.damage > 0) hurtTick.set(ev.hurtEntity.id, system.currentTick);
    });
  },
});

// ---------------------------------------------------------------------------
// enchanted_item
// ---------------------------------------------------------------------------
/** @type {Map<string, { tick: number, level: number }>} */
const atTable = new Map();
const TABLE_WINDOW_TICKS = 20 * 60;

function enchantmentCount(item) {
  try {
    return item?.getComponent("minecraft:enchantable")?.getEnchantments().length ?? 0;
  } catch {
    return 0;
  }
}

registerTrigger("enchanted_item", {
  start() {
    onAfter("playerInteractWithBlock", (ev) => {
      if (ev.block.typeId === "minecraft:enchanting_table") atTable.set(ev.player.id, { tick: system.currentTick, level: ev.player.level });
    });
    onAfter("playerInventoryItemChange", (ev) => {
      const session = atTable.get(ev.player.id);
      if (!session) return;
      if (system.currentTick - session.tick > TABLE_WINDOW_TICKS) {
        atTable.delete(ev.player.id);
        return;
      }
      const item = ev.itemStack;
      if (!item || enchantmentCount(item) === 0) return;
      // Enchanting costs 1-3 levels; picking up an already enchanted item doesn't.
      const spent = session.level - ev.player.level;
      if (spent < 1) return;
      atTable.set(ev.player.id, { tick: system.currentTick, level: ev.player.level });
      for (const ref of pending(ev.player, refs("enchanted_item"))) {
        if (ref.def.levels && spent < ref.def.levels) continue;
        hit(ev.player, ref);
      }
    });
  },
});
