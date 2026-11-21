/**
 * Java-equivalent triggers used by the nether tab (and available to plugins):
 *
 *  - nether_travel          { distance }            Overworld distance between entering and leaving the Nether
 *  - opened_loot_container  { structure? }          the player opens a chest/barrel (inside a structure)
 *  - brewed_potion          { potion? }             the player takes a brewed potion out of a brewing stand
 *  - ride_entity_in_lava    { entity, dimension?, distance }  ride something through lava
 *  - summoned_entity        { entity }              the player builds a wither/golem or respawns the dragon
 *  - construct_beacon       { level }               a beacon reaches at least this pyramid level near the player
 */
import { system, world, BlockVolume } from "@minecraft/server";
import { registerTrigger, refs, pending, hit } from "../../../core/triggers/index.js";
import { onAfter } from "../../../core/events.js";
import { everyPlayer } from "../../../core/players.js";
import { recordOf } from "../../../core/store.js";
import { fullId, matcher } from "../../../core/match.js";
import { vehicleOf } from "../../../core/triggers/builtin.js";
import { inStructure } from "./structure.js";
import { log } from "../../../core/log.js";
import { onContainerOpen, onContainerClose } from "../../../core/containers.js";

const isPlayer = (e) => {
  try {
    return e?.typeId === "minecraft:player";
  } catch {
    return false;
  }
};
const playerById = (id) => world.getAllPlayers().find((p) => p.id === id);
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;

function award(player, type, accept = () => true) {
  for (const ref of pending(player, refs(type))) if (accept(ref)) hit(player, ref);
}

// ---------------------------------------------------------------------------
// nether_travel
// ---------------------------------------------------------------------------
registerTrigger("nether_travel", {
  start() {
    onAfter("playerDimensionChange", (ev) => {
      const rec = recordOf(ev.player);
      if (ev.fromDimension.id === "minecraft:overworld" && ev.toDimension.id === "minecraft:nether") {
        rec.setState("nt:pos", [Math.round(ev.fromLocation.x), Math.round(ev.fromLocation.z)]);
      } else if (ev.fromDimension.id === "minecraft:nether" && ev.toDimension.id === "minecraft:overworld") {
        const start = rec.getState("nt:pos");
        if (!Array.isArray(start)) return;
        const d = Math.hypot(ev.toLocation.x - start[0], ev.toLocation.z - start[1]);
        award(ev.player, "nether_travel", (ref) => d >= (Number(ref.def.distance) || 7000));
      }
    });
  },
});

// ---------------------------------------------------------------------------
// opened_loot_container
// ---------------------------------------------------------------------------
const LOOT_CONTAINERS = new Set(["minecraft:chest", "minecraft:trapped_chest", "minecraft:barrel"]);

function openedContainer(player, block, typeId) {
  if (!LOOT_CONTAINERS.has(typeId)) return;
  const todo = pending(player, refs("opened_loot_container"));
  if (!todo.length) return;
  award(player, "opened_loot_container", (ref) => {
    if (!ref.def.structure) return true;
    const inside = inStructure(player, ref.def.structure);
    log.debug(`${player.name} opened ${typeId}: ${inside ? "inside" : "not inside"} ${ref.def.structure}`);
    return inside;
  });
}

registerTrigger("opened_loot_container", {
  start() {
    onContainerOpen(openedContainer);
  },
});

// ---------------------------------------------------------------------------
// brewed_potion
// ---------------------------------------------------------------------------
const POTIONS = new Set(["minecraft:potion", "minecraft:splash_potion", "minecraft:lingering_potion"]);
/** player id -> tick the player opened a brewing stand (cleared on close) */
const brewing = new Map();

function potionId(item) {
  try {
    return item.getComponent("minecraft:potion")?.potionEffectType?.id;
  } catch {
    return undefined;
  }
}

registerTrigger("brewed_potion", {
  start() {
    onContainerOpen((player, block, typeId) => {
      if (typeId === "minecraft:brewing_stand") brewing.set(player.id, system.currentTick);
    });
    onContainerClose((player, block, typeId) => {
      // Keep a short grace period: the last taken potion can arrive as the screen closes.
      if (typeId === "minecraft:brewing_stand") system.runTimeout(() => brewing.delete(player.id), 2);
    });
    onAfter("playerInventoryItemChange", (ev) => {
      if (!brewing.has(ev.player.id)) return;
      const item = ev.itemStack;
      if (!item || !POTIONS.has(item.typeId)) return;
      const id = potionId(item);
      // Water bottles go in and out of a stand without brewing anything.
      if (!id || id === "minecraft:water" || id === "water") return;
      award(ev.player, "brewed_potion", (ref) => !ref.def.potion || fullId(ref.def.potion) === fullId(id));
    });
  },
});

// ---------------------------------------------------------------------------
// ride_entity_in_lava
// ---------------------------------------------------------------------------
/** player id -> { x, z } where the current lava ride started */
const lavaRides = new Map();

function inLava(entity) {
  try {
    const id = entity.dimension.getBlock(entity.location)?.typeId;
    return id === "minecraft:lava" || id === "minecraft:flowing_lava";
  } catch {
    return false;
  }
}

registerTrigger("ride_entity_in_lava", {
  start() {
    everyPlayer("ride_entity_in_lava", 10, (player) => {
      const todo = pending(player, refs("ride_entity_in_lava"));
      if (!todo.length) return;
      const vehicle = vehicleOf(player);
      if (!vehicle || !inLava(vehicle)) {
        lavaRides.delete(player.id);
        return;
      }
      let start = lavaRides.get(player.id);
      if (!start) lavaRides.set(player.id, (start = { x: player.location.x, z: player.location.z }));
      const d = Math.hypot(player.location.x - start.x, player.location.z - start.z);
      for (const ref of todo) {
        if (ref.def.entity && !matcher(ref.def.entity)(vehicle.typeId, vehicle)) continue;
        if (ref.def.dimension && fullId(ref.def.dimension) !== player.dimension.id) continue;
        if (d >= (Number(ref.def.distance) || 0)) hit(player, ref);
      }
    });
  },
});

// ---------------------------------------------------------------------------
// summoned_entity
// ---------------------------------------------------------------------------
const DRAGON_KILLED = "ba2:dragon_killed";

/** True once any ender dragon has died in this world (v1's flag counts too). */
export function dragonKilledBefore() {
  return world.getDynamicProperty(DRAGON_KILLED) === true || world.getDynamicProperty("ba:dragon_killed_once") === true;
}

onAfter("entityDie", (ev) => {
  try {
    if (ev.deadEntity.typeId === "minecraft:ender_dragon") world.setDynamicProperty(DRAGON_KILLED, true);
  } catch {
    // Entity already invalid.
  }
});

// ---------------------------------------------------------------------------
/** Blocks whose placement completes a summon, per summoned entity. */
const SUMMON_BLOCKS = {
  "minecraft:wither": ["minecraft:wither_skeleton_skull", "minecraft:soul_sand", "minecraft:soul_soil"],
  "minecraft:iron_golem": ["minecraft:carved_pumpkin", "minecraft:lit_pumpkin", "minecraft:iron_block"],
  "minecraft:snow_golem": ["minecraft:carved_pumpkin", "minecraft:lit_pumpkin", "minecraft:snow"],
  "minecraft:copper_golem": ["minecraft:carved_pumpkin", "minecraft:lit_pumpkin", "minecraft:copper_block"],
};
/** @type {{ playerId: string, block: string, location: any, dimension: string, tick: number }[]} */
const placements = [];
const SUMMON_WINDOW = 40; // ticks between the last block going down and the mob appearing
const SUMMON_RANGE = 8; // blocks between them
const WITHER_RANGE = 50;
/** @type {{ playerId: string, tick: number }[]} end crystals placed in the End */
const crystals = [];

function summoners(entity) {
  const id = entity.typeId;
  const now = system.currentTick;
  if (id === "minecraft:ender_dragon") {
    // Only a respawn counts (not the dragon that appears when the End is first visited):
    // the dragon must have died before, and someone must have just placed end crystals.
    const recent = crystals.filter((c) => now - c.tick < 20 * 120);
    if (!recent.length || !dragonKilledBefore()) return [];
    const ids = new Set(recent.map((c) => c.playerId));
    for (const p of entity.dimension.getPlayers({ location: entity.location, maxDistance: 192 })) ids.add(p.id);
    return [...ids].map(playerById).filter(Boolean);
  }
  const blocks = SUMMON_BLOCKS[id];
  if (!blocks) return [];
  let best;
  for (const p of placements) {
    if (!blocks.includes(p.block) || p.dimension !== entity.dimension.id || now - p.tick > SUMMON_WINDOW) continue;
    const d = dist2(p.location, entity.location);
    if (d < SUMMON_RANGE * SUMMON_RANGE && (!best || d < best.d)) best = { p, d };
  }
  const ids = new Set(best ? [best.p.playerId] : []);
  // Java credits every player within 50 blocks of a new Wither (v1 did too); withers never
  // spawn naturally, so no placement match is needed.
  if (id === "minecraft:wither") {
    for (const p of entity.dimension.getPlayers({ location: entity.location, maxDistance: WITHER_RANGE })) ids.add(p.id);
  }
  // Golems with no placement match spawned naturally (villages): nobody summoned them.
  return [...ids].map(playerById).filter(Boolean);
}

registerTrigger("summoned_entity", {
  start() {
    onAfter("playerPlaceBlock", (ev) => {
      placements.push({ playerId: ev.player.id, block: ev.block.typeId, location: ev.block.location, dimension: ev.dimension.id, tick: system.currentTick });
      while (placements.length > 64) placements.shift();
    });
    onAfter("playerInteractWithBlock", (ev) => {
      if (ev.beforeItemStack?.typeId === "minecraft:end_crystal" && ev.player.dimension.id === "minecraft:the_end") {
        crystals.push({ playerId: ev.player.id, tick: system.currentTick });
        while (crystals.length > 32) crystals.shift();
      }
    });
    onAfter("entitySpawn", (ev) => {
      const entity = ev.entity;
      let typeId;
      try {
        typeId = entity.typeId;
      } catch {
        return;
      }
      if (!SUMMON_BLOCKS[typeId] && typeId !== "minecraft:ender_dragon") return;
      // Let the spawn settle so placement events from the same tick are recorded.
      system.run(() => {
        if (!entity.isValid) return;
        const players = summoners(entity);
        log.debug(`${typeId} appeared (${ev.cause}): ${players.length ? `credited to ${players.map((p) => p.name).join(", ")}` : "nobody summoned it (no matching block placement)"}`);
        for (const player of players) award(player, "summoned_entity", (ref) => matcher(ref.def.entity)(typeId, entity));
      });
    });
  },
});

// ---------------------------------------------------------------------------
// construct_beacon
// ---------------------------------------------------------------------------
const BEACON_BASE = ["minecraft:iron_block", "minecraft:gold_block", "minecraft:emerald_block", "minecraft:diamond_block", "minecraft:netherite_block"];
const BEACON_BASE_SET = new Set(BEACON_BASE);

/** Java's beacon level: complete pyramid layers below the beacon (0-4). */
export function beaconLevel(dimension, loc) {
  let level = 0;
  for (let layer = 1; layer <= 4; layer++) {
    const y = loc.y - layer;
    const volume = new BlockVolume({ x: loc.x - layer, y, z: loc.z - layer }, { x: loc.x + layer, y, z: loc.z + layer });
    let count;
    try {
      count = dimension.getBlocks(volume, { includeTypes: BEACON_BASE }, false).getCapacity();
    } catch {
      break;
    }
    if (count !== (layer * 2 + 1) ** 2) break;
    level = layer;
  }
  return level;
}

function checkBeacons(dimension, near) {
  const volume = new BlockVolume({ x: near.x - 4, y: near.y, z: near.z - 4 }, { x: near.x + 4, y: near.y + 4, z: near.z + 4 });
  let beacons;
  try {
    beacons = dimension.getBlocks(volume, { includeTypes: ["minecraft:beacon"] }, false);
  } catch {
    return;
  }
  for (const loc of beacons.getBlockLocationIterator()) {
    const level = beaconLevel(dimension, loc);
    if (level < 1) continue;
    for (const player of dimension.getPlayers({ location: loc, maxDistance: 20 })) {
      award(player, "construct_beacon", (ref) => level >= (Number(ref.def.level) || 1));
    }
  }
}

registerTrigger("construct_beacon", {
  start() {
    onAfter("playerPlaceBlock", (ev) => {
      const id = ev.block.typeId;
      if (id === "minecraft:beacon") checkBeacons(ev.dimension, ev.block.location);
      else if (BEACON_BASE_SET.has(id)) checkBeacons(ev.dimension, ev.block.location);
    });
  },
});
