/**
 * Java-equivalent triggers used by the adventure tab (and available to plugins):
 *
 *  - slept_in_bed            {}                       the player is actually asleep
 *  - spyglass_at             { entity }               looking at an entity through a spyglass
 *  - villager_trade          { minY? }                completed a trade with a villager/wandering trader
 *  - shot_crossbow           {}                       fired a crossbow
 *  - killed_by_arrow         { weapon?, entity?, kills?, uniqueTypes? }  one arrow's kills
 *  - target_hit              { signal?, distance? }   hit a target block with a projectile
 *  - smithing_trim           { pattern? }             applied an armour trim at a smithing table
 *  - brushed_sherd           {}                       brushed a pottery sherd out of suspicious sand/gravel
 *  - crafted_sherd_pot       {}                       crafted a decorated pot from four sherds
 *  - crafter_crafted         { item? }                a crafter near the player crafted an item
 *  - fall_from_height        { fromY, toY }           fell from the build limit to the bottom
 *  - slide_down_block        { block? }               slid down the side of a honey block
 *  - lightning_strike        {}                       lightning hit near a villager without starting fires
 *  - channeled_lightning     { entity? }              a channeling trident struck an entity
 *  - spear_mobs              { count }                hit this many mobs in one spear charge
 *  - used_totem              {}                       a totem of undying saved the player
 *  - avoid_vibration         {}                       sneaked past a sculk sensor or warden
 *  - wind_charge_launch      { height }               launched upwards by the player's own wind charge
 */
import { system, world, BlockVolume, EquipmentSlot, EntityInitializationCause } from "@minecraft/server";
import { registerTrigger, refs, pending, hit } from "../../../core/triggers/index.js";
import { onAfter } from "../../../core/events.js";
import { everyPlayer } from "../../../core/players.js";
import { matcher } from "../../../core/match.js";
import { playerItems } from "../../../core/triggers/builtin.js";

const isPlayer = (e) => {
  try {
    return e?.typeId === "minecraft:player";
  } catch {
    return false;
  }
};
const playerById = (id) => world.getAllPlayers().find((p) => p.id === id);
const horizontal = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function award(player, type, accept = () => true) {
  let any = false;
  for (const ref of pending(player, refs(type))) if (accept(ref)) any = hit(player, ref) || any;
  return any;
}

function held(player, slot = EquipmentSlot.Mainhand) {
  try {
    return player.getComponent("minecraft:equippable")?.getEquipment(slot);
  } catch {
    return undefined;
  }
}

function anyBlockNear(dimension, location, types, r, h = r) {
  try {
    const v = new BlockVolume({ x: location.x - r, y: location.y - h, z: location.z - r }, { x: location.x + r, y: location.y + h, z: location.z + r });
    return dimension.containsBlock(v, { includeTypes: types }, false);
  } catch {
    return false;
  }
}

/** Counts items of the given types across the player's inventory. */
function countItems(player, test) {
  let n = 0;
  for (const it of playerItems(player)) if (test(it.typeId)) n += it.amount;
  return n;
}

/** Remembers that a player opened a workstation, for inventory-change heuristics. */
function workstationTracker(blocks, windowTicks) {
  const open = new Map();
  onAfter("playerInteractWithBlock", (ev) => {
    if (blocks.includes(ev.block.typeId)) open.set(ev.player.id, system.currentTick);
  });
  return (player) => {
    const t = open.get(player.id);
    if (t === undefined) return false;
    if (system.currentTick - t > windowTicks) {
      open.delete(player.id);
      return false;
    }
    return true;
  };
}

// ---------------------------------------------------------------------------
registerTrigger("slept_in_bed", {
  start() {
    everyPlayer("slept_in_bed", 20, (player) => {
      if (player.isSleeping) award(player, "slept_in_bed");
    });
  },
});

// ---------------------------------------------------------------------------
/** player id -> true while a spyglass is raised */
const spyglassers = new Set();

registerTrigger("spyglass_at", {
  start() {
    onAfter("itemStartUse", (ev) => {
      if (isPlayer(ev.source) && ev.itemStack?.typeId === "minecraft:spyglass") spyglassers.add(ev.source.id);
    });
    onAfter("itemStopUse", (ev) => {
      if (isPlayer(ev.source)) spyglassers.delete(ev.source.id);
    });
    everyPlayer("spyglass_at", 4, (player) => {
      if (!spyglassers.has(player.id)) return;
      const todo = pending(player, refs("spyglass_at"));
      if (!todo.length) return;
      let hits;
      try {
        hits = player.getEntitiesFromViewDirection({ maxDistance: 256 });
      } catch {
        return;
      }
      for (const h of hits) {
        for (const ref of todo) if (matcher(ref.def.entity)(h.entity.typeId, h.entity)) hit(player, ref);
      }
    });
  },
});

// ---------------------------------------------------------------------------
const TRADERS = new Set(["minecraft:villager", "minecraft:villager_v2", "minecraft:wandering_trader"]);
/** player id -> { tick, before: Map<item, count> } */
const tradeSessions = new Map();

function snapshot(player) {
  const m = new Map();
  for (const it of playerItems(player)) m.set(it.typeId, (m.get(it.typeId) ?? 0) + it.amount);
  return m;
}

registerTrigger("villager_trade", {
  start() {
    onAfter("playerInteractWithEntity", (ev) => {
      if (TRADERS.has(ev.target.typeId)) tradeSessions.set(ev.player.id, { tick: system.currentTick, before: snapshot(ev.player) });
    });
    onAfter("playerInventoryItemChange", (ev) => {
      const s = tradeSessions.get(ev.player.id);
      if (!s) return;
      if (system.currentTick - s.tick > 20 * 60) {
        tradeSessions.delete(ev.player.id);
        return;
      }
      const now = snapshot(ev.player);
      let gained = false;
      let lost = false;
      let emeralds = false;
      for (const [id, n] of now) {
        if (n > (s.before.get(id) ?? 0)) {
          gained = true;
          if (id === "minecraft:emerald") emeralds = true;
        }
      }
      for (const [id, n] of s.before) {
        if (n > (now.get(id) ?? 0)) {
          lost = true;
          if (id === "minecraft:emerald") emeralds = true;
        }
      }
      // Every vanilla trade pays or receives emeralds.
      if (!gained || !lost || !emeralds) return;
      s.before = now;
      const y = ev.player.location.y;
      award(ev.player, "villager_trade", (ref) => (ref.def.minY === undefined || y >= ref.def.minY) && (typeof ref.def.test !== "function" || ref.def.test(ev.player)));
    });
  },
});

// ---------------------------------------------------------------------------
registerTrigger("shot_crossbow", {
  start() {
    onAfter("entitySpawn", (ev) => {
      const e = ev.entity;
      let id;
      try {
        id = e.typeId;
      } catch {
        return;
      }
      if (id !== "minecraft:arrow" && id !== "minecraft:fireworks_rocket") return;
      // Owner is set as the projectile is launched; read it next tick.
      system.run(() => {
        if (!e.isValid) return;
        const owner = e.getComponent("minecraft:projectile")?.owner;
        if (!isPlayer(owner) || held(owner)?.typeId !== "minecraft:crossbow") return;
        award(owner, "shot_crossbow");
      });
    });
  },
});

// ---------------------------------------------------------------------------
/** arrow entity id -> { playerId, kills: string[], tick } */
const arrowKills = new Map();

registerTrigger("killed_by_arrow", {
  start() {
    onAfter("entityDie", (ev) => {
      const src = ev.damageSource;
      const killer = src?.damagingEntity;
      const arrow = src?.damagingProjectile;
      if (!isPlayer(killer) || !arrow) return;
      let arrowId;
      let deadId;
      try {
        if (arrow.typeId !== "minecraft:arrow") return;
        arrowId = arrow.id;
        deadId = ev.deadEntity.typeId;
      } catch {
        return;
      }
      let t = arrowKills.get(arrowId);
      if (!t || t.playerId !== killer.id) arrowKills.set(arrowId, (t = { playerId: killer.id, kills: [], tick: system.currentTick }));
      t.kills.push(deadId);
      t.tick = system.currentTick;
      const weapon = held(killer)?.typeId;
      award(killer, "killed_by_arrow", (ref) => {
        if (ref.def.weapon && matcher(ref.def.weapon)(weapon) === false) return false;
        const m = ref.def.entity ? matcher(ref.def.entity) : () => true;
        const relevant = t.kills.filter((k) => m(k));
        if (ref.def.uniqueTypes && new Set(relevant).size < ref.def.uniqueTypes) return false;
        if (relevant.length < (ref.def.kills ?? 1)) return false;
        return true;
      });
      if (arrowKills.size > 128) {
        for (const [k, v] of arrowKills) if (system.currentTick - v.tick > 200) arrowKills.delete(k);
      }
    });
  },
});

// ---------------------------------------------------------------------------
registerTrigger("target_hit", {
  start() {
    onAfter("targetBlockHit", (ev) => {
      let player = isPlayer(ev.source) ? ev.source : undefined;
      if (!player) {
        try {
          const owner = ev.source?.getComponent("minecraft:projectile")?.owner;
          if (isPlayer(owner)) player = owner;
        } catch {
          return;
        }
      }
      if (!player) return;
      const d = horizontal(player.location, ev.block.location);
      award(player, "target_hit", (ref) => (ref.def.signal === undefined || ev.redstonePower >= ref.def.signal) && (ref.def.distance === undefined || d >= ref.def.distance));
    });
  },
});

// ---------------------------------------------------------------------------
const TRIM_TEMPLATE = /^minecraft:([a-z_]+)_armor_trim_smithing_template$/;
const ARMOR = /^minecraft:(leather|chainmail|iron|golden|diamond|netherite|copper)_(helmet|chestplate|leggings|boots)$/;
/** player id -> trim pattern whose template was just used */
const templateUsed = new Map();

registerTrigger("smithing_trim", {
  start() {
    const atTable = workstationTracker(["minecraft:smithing_table"], 20 * 300);
    onAfter("playerInventoryItemChange", (ev) => {
      const player = ev.player;
      if (!atTable(player)) return;
      const before = ev.beforeItemStack;
      const after = ev.itemStack;
      const tm = before && TRIM_TEMPLATE.exec(before.typeId);
      if (tm) {
        const left = after?.typeId === before.typeId ? after.amount : 0;
        if (left < before.amount) templateUsed.set(player.id, tm[1]);
      }
      if (after && ARMOR.test(after.typeId) && templateUsed.has(player.id)) {
        const pattern = templateUsed.get(player.id);
        templateUsed.delete(player.id);
        award(player, "smithing_trim", (ref) => !ref.def.pattern || ref.def.pattern === pattern);
      }
    });
  },
});

// ---------------------------------------------------------------------------
const isSherd = (id) => /^minecraft:[a-z_]+_pottery_sherd$/.test(id);
/** player id -> tick of the last brush stroke on a suspicious block */
const brushing = new Map();

registerTrigger("brushed_sherd", {
  start() {
    onAfter("playerInteractWithBlock", (ev) => {
      if (ev.beforeItemStack?.typeId === "minecraft:brush" && (ev.block.typeId === "minecraft:suspicious_sand" || ev.block.typeId === "minecraft:suspicious_gravel")) {
        brushing.set(ev.player.id, system.currentTick);
      }
    });
    onAfter("playerInventoryItemChange", (ev) => {
      const t = brushing.get(ev.player.id);
      if (t === undefined || system.currentTick - t > 200) return;
      if (ev.itemStack && isSherd(ev.itemStack.typeId)) award(ev.player, "brushed_sherd");
    });
  },
});

// ---------------------------------------------------------------------------
/** player id -> { sherds, pots } counted when a crafting table was opened */
const potCounts = new Map();

registerTrigger("crafted_sherd_pot", {
  start() {
    onAfter("playerInteractWithBlock", (ev) => {
      if (ev.block.typeId !== "minecraft:crafting_table" && ev.block.typeId !== "minecraft:crafter") return;
      potCounts.set(ev.player.id, { tick: system.currentTick, sherds: countItems(ev.player, isSherd), pots: countItems(ev.player, (id) => id === "minecraft:decorated_pot") });
    });
    onAfter("playerInventoryItemChange", (ev) => {
      const c = potCounts.get(ev.player.id);
      if (!c || ev.itemStack?.typeId !== "minecraft:decorated_pot") return;
      if (system.currentTick - c.tick > 20 * 60) {
        potCounts.delete(ev.player.id);
        return;
      }
      const pots = countItems(ev.player, (id) => id === "minecraft:decorated_pot");
      const sherds = countItems(ev.player, isSherd);
      if (pots > c.pots && c.sherds - sherds >= 4) award(ev.player, "crafted_sherd_pot");
      potCounts.set(ev.player.id, { tick: c.tick, sherds, pots });
    });
  },
});

// ---------------------------------------------------------------------------
registerTrigger("crafter_crafted", {
  start() {
    onAfter("entitySpawn", (ev) => {
      // Every item that spawns anywhere lands here: skip the block search unless
      // someone online still needs this.
      if (!world.getAllPlayers().some((p) => pending(p, refs("crafter_crafted")).length)) return;
      const e = ev.entity;
      let stack;
      try {
        if (e.typeId !== "minecraft:item") return;
        stack = e.getComponent("minecraft:item")?.itemStack;
      } catch {
        return; // The item merged or was picked up already.
      }
      if (!stack) return;
      // A crafter that is mid-craft ("crafting" state) right next to the item.
      let crafting = false;
      try {
        const v = new BlockVolume({ x: e.location.x - 2, y: e.location.y - 2, z: e.location.z - 2 }, { x: e.location.x + 2, y: e.location.y + 2, z: e.location.z + 2 });
        for (const loc of e.dimension.getBlocks(v, { includeTypes: ["minecraft:crafter"] }, false).getBlockLocationIterator()) {
          if (e.dimension.getBlock(loc)?.permutation.getState("crafting") === true) crafting = true;
        }
      } catch {
        return;
      }
      if (!crafting) return;
      for (const player of e.dimension.getPlayers({ location: e.location, maxDistance: 16 })) {
        award(player, "crafter_crafted", (ref) => !ref.def.item || matcher(ref.def.item)(stack.typeId, stack));
      }
    });
  },
});

// ---------------------------------------------------------------------------
/** player id -> { highestY, falling, startTick } */
const falls = new Map();

registerTrigger("fall_from_height", {
  start() {
    everyPlayer("fall_from_height", 10, (player) => {
      const todo = pending(player, refs("fall_from_height"));
      if (!todo.length) return;
      const fromY = Math.min(...todo.map((r) => r.def.fromY ?? 319));
      const toY = Math.max(...todo.map((r) => r.def.toY ?? -59));
      const y = player.location.y;
      const now = system.currentTick;
      let t = falls.get(player.id);
      if (t && t.startTick !== null && now - t.startTick > 300) {
        falls.delete(player.id);
        return;
      }
      if (y >= fromY) {
        if (!t || y > t.highestY) falls.set(player.id, { highestY: y, falling: player.isFalling, startTick: player.isFalling ? (t?.startTick ?? now) : null });
      } else if (y <= toY && t) {
        if (t.falling) award(player, "fall_from_height", (ref) => t.highestY >= (ref.def.fromY ?? 319) && y <= (ref.def.toY ?? -59));
        falls.delete(player.id);
      } else if (t) {
        if (player.isFalling && !t.falling) {
          t.falling = true;
          t.startTick ??= now;
        }
        if (y > t.highestY + 10) falls.delete(player.id);
      }
    });
  },
});

// ---------------------------------------------------------------------------
function touchingSide(player, typeId) {
  const { x, y, z } = player.location;
  const dim = player.dimension;
  for (const dy of [0, 1]) {
    for (const [dx, dz] of [[0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) {
      try {
        if (dim.getBlock({ x: Math.floor(x + dx), y: Math.floor(y + dy), z: Math.floor(z + dz) })?.typeId === typeId) return true;
      } catch {
        // Unloaded.
      }
    }
  }
  return false;
}

registerTrigger("slide_down_block", {
  start() {
    everyPlayer("slide_down_block", 2, (player) => {
      const todo = pending(player, refs("slide_down_block"));
      if (!todo.length || player.isOnGround) return;
      const v = player.getVelocity();
      if (Math.abs(v.y) <= 0.1) return;
      for (const ref of todo) if (touchingSide(player, ref.def.block ? `minecraft:${String(ref.def.block).replace(/^minecraft:/, "")}` : "minecraft:honey_block")) hit(player, ref);
    });
  },
});

// ---------------------------------------------------------------------------
registerTrigger("lightning_strike", {
  start() {
    onAfter("entitySpawn", (ev) => {
      const bolt = ev.entity;
      try {
        if (bolt.typeId !== "minecraft:lightning_bolt") return;
      } catch {
        return;
      }
      const loc = bolt.location;
      const dim = bolt.dimension;
      system.runTimeout(() => {
        if (anyBlockNear(dim, loc, ["minecraft:fire", "minecraft:soul_fire"], 5)) return;
        let villagers;
        try {
          villagers = dim.getEntities({ location: loc, maxDistance: 30, families: ["villager"] });
        } catch {
          return;
        }
        if (!villagers.length) return;
        for (const player of dim.getPlayers({ location: loc, maxDistance: 30 })) award(player, "lightning_strike");
      }, 2);
    });
  },
});

// ---------------------------------------------------------------------------
/** trident hits: { playerId, entityType, location, dimension, tick } */
const tridentHits = [];

registerTrigger("channeled_lightning", {
  start() {
    onAfter("projectileHitEntity", (ev) => {
      if (ev.projectile?.typeId !== "minecraft:thrown_trident" || !isPlayer(ev.source)) return;
      const target = ev.getEntityHit()?.entity;
      if (!target) return;
      tridentHits.push({ playerId: ev.source.id, entityType: target.typeId, location: target.location, dimension: target.dimension.id, tick: system.currentTick });
      while (tridentHits.length > 32) tridentHits.shift();
    });
    onAfter("entitySpawn", (ev) => {
      // A villager struck by channeled lightning turns into a witch.
      if (ev.cause !== EntityInitializationCause.Transformed) return;
      const e = ev.entity;
      let id;
      try {
        id = e.typeId;
      } catch {
        return;
      }
      let dimension;
      let location;
      try {
        dimension = e.dimension.id;
        location = e.location;
      } catch {
        return;
      }
      const now = system.currentTick;
      for (const h of tridentHits) {
        if (now - h.tick > 40 || h.dimension !== dimension || horizontal(h.location, location) > 4) continue;
        const player = playerById(h.playerId);
        if (player) award(player, "channeled_lightning", (ref) => !ref.def.entity || matcher(ref.def.entity)(h.entityType) || matcher(ref.def.entity)(id));
      }
    });
  },
});

// ---------------------------------------------------------------------------
const isSpear = (id) => /^minecraft:[a-z]+_spear$/.test(id ?? "");
/** player id -> [{ entityId, tick }] */
const spearHits = new Map();

registerTrigger("spear_mobs", {
  start() {
    onAfter("entityHurt", (ev) => {
      const player = ev.damageSource?.damagingEntity;
      if (!isPlayer(player) || !isSpear(held(player)?.typeId)) return;
      const now = system.currentTick;
      const hits = (spearHits.get(player.id) ?? []).filter((h) => now - h.tick <= 100);
      if (!hits.some((h) => h.entityId === ev.hurtEntity.id)) hits.push({ entityId: ev.hurtEntity.id, tick: now });
      spearHits.set(player.id, hits);
      if (award(player, "spear_mobs", (ref) => hits.length >= (ref.def.count ?? 5))) spearHits.delete(player.id);
    });
  },
});

// ---------------------------------------------------------------------------
registerTrigger("used_totem", {
  start() {
    onAfter("effectAdd", (ev) => {
      const player = ev.entity;
      if (!isPlayer(player)) return;
      const id = ev.effect.typeId;
      if ((id !== "absorption" && id !== "minecraft:absorption") || ev.effect.duration > 200) return;
      // A totem gives absorption, regeneration and fire resistance at once.
      system.run(() => {
        if (!player.isValid) return;
        const has = (e) => {
          try {
            return !!player.getEffect(e);
          } catch {
            return false;
          }
        };
        if (has("regeneration") && has("fire_resistance")) award(player, "used_totem");
      });
    });
  },
});

// ---------------------------------------------------------------------------
const SENSORS = ["minecraft:sculk_sensor", "minecraft:calibrated_sculk_sensor", "minecraft:sculk_shrieker"];

registerTrigger("avoid_vibration", {
  start() {
    everyPlayer("avoid_vibration", 10, (player) => {
      if (!player.isSneaking) return;
      const todo = pending(player, refs("avoid_vibration"));
      if (!todo.length) return;
      // Only movement would have made a vibration.
      const v = player.getVelocity();
      if (Math.hypot(v.x, v.z) < 0.02) return;
      let near = anyBlockNear(player.dimension, player.location, SENSORS, 8);
      if (!near) {
        try {
          near = player.dimension.getEntities({ location: player.location, maxDistance: 16, type: "minecraft:warden" }).length > 0;
        } catch {
          near = false;
        }
      }
      if (near) for (const ref of todo) hit(player, ref);
    });
  },
});

// ---------------------------------------------------------------------------
/** player id -> { startY, tick } after their own wind charge burst */
const launches = new Map();

registerTrigger("wind_charge_launch", {
  start() {
    onAfter("projectileHitBlock", (ev) => {
      if (!isPlayer(ev.source) || ev.projectile?.typeId !== "minecraft:wind_charge_projectile") return;
      const player = ev.source;
      const t = launches.get(player.id);
      if (!t || player.location.y < t.startY) launches.set(player.id, { startY: player.location.y, tick: system.currentTick });
      else t.tick = system.currentTick;
    });
    everyPlayer("wind_charge_launch", 2, (player) => {
      const t = launches.get(player.id);
      if (!t) return;
      if (system.currentTick - t.tick > 60) {
        launches.delete(player.id);
        return;
      }
      const risen = player.location.y - t.startY;
      if (award(player, "wind_charge_launch", (ref) => risen >= (ref.def.height ?? 8))) launches.delete(player.id);
    });
  },
});

// Players leaving: forget per-player state.
onAfter("playerLeave", ({ playerId }) => {
  for (const m of [spyglassers, tradeSessions, templateUsed, brushing, potCounts, falls, spearHits, launches]) m.delete(playerId);
});

