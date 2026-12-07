/**
 * Java-equivalent triggers used by the husbandry tab (and available to plugins):
 *
 *  - bred_animals                     { entity? }   the player bred animals (entity = species bred)
 *  - thrown_item_picked_up_by_entity  { entity?, item?, test? }  a mob picked up an item the player threw
 *  - harvested_honey                  {}            bottled honey from a smoked hive
 *  - hydrated_dried_ghast             {}            put a dried ghast block in water
 *  - riding                           { vehicle?, passenger? }  riding a vehicle (with a passenger)
 *  - fishing_catch                    { item? }     reeled in a catch
 *  - waxed_block / unwaxed_block      { block? }    waxed or scraped wax off copper
 *  - leashed_entity                   { entity?, variant? }  leashed a mob
 *  - assisted_kill                    { helper }    a mob the player and `helper` both attacked died
 *  - sheared_wolf_armor               {}            sheared armour off a wolf
 *  - allay_delivered                  { item?, toNoteBlock? }  an allay the player gave an item delivered it
 */
import { system, world, EntityInitializationCause, BlockVolume, EquipmentSlot } from "@minecraft/server";
import { registerTrigger, refs, pending, hit } from "../../../core/triggers/index.js";
import { onAfter, onBefore } from "../../../core/events.js";
import { everyPlayer } from "../../../core/players.js";
import { matcher } from "../../../core/match.js";
import { log } from "../../../core/log.js";
import { playerItems, vehicleOf, variantOf } from "../../../core/triggers/builtin.js";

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
  let any = false;
  for (const ref of pending(player, refs(type))) if (accept(ref)) any = hit(player, ref) || any;
  return any;
}

// ---------------------------------------------------------------------------
// bred_animals
// ---------------------------------------------------------------------------
/** Babies that hatch or are born as a different type than their parents. */
const SPECIES_OF_CHILD = { "minecraft:tadpole": "minecraft:frog" };
/** Hybrids, whose parents were fed as other species. */
const PARENTS_OF_CHILD = { "minecraft:mule": ["minecraft:horse", "minecraft:donkey"] };
/** Data-driven events that mean "this mob was bred" for egg layers. */
const PREGNANT_EVENTS = new Set(["become_pregnant", "laid_egg", "on_pregnant", "on_egg_spawned"]);
/** entity id -> { playerId, typeId, location, dimension, tick } when a player fed a mob */
const fed = new Map();
const FEED_WINDOW = 20 * 60;

function creditBreeding(player, species) {
  award(player, "bred_animals", (ref) => !ref.def.entity || matcher(ref.def.entity)(species));
}

/** The player who most recently fed an animal of this species near `location`. */
function breeder(species, location, dimension) {
  const now = system.currentTick;
  let best;
  for (const f of fed.values()) {
    if (f.typeId !== species || f.dimension !== dimension || now - f.tick > FEED_WINDOW) continue;
    const d = dist2(f.location, location);
    if (d < 32 * 32 && (!best || d < best.d)) best = { f, d };
  }
  return best ? playerById(best.f.playerId) : undefined;
}

registerTrigger("bred_animals", {
  start() {
    onAfter("playerInteractWithEntity", (ev) => {
      if (!ev.beforeItemStack) return;
      const t = ev.target;
      fed.set(t.id, { playerId: ev.player.id, typeId: t.typeId, location: t.location, dimension: t.dimension.id, tick: system.currentTick });
      if (fed.size > 256) {
        for (const [k, v] of fed) if (system.currentTick - v.tick > FEED_WINDOW) fed.delete(k);
      }
    });
    onAfter("entitySpawn", (ev) => {
      if (ev.cause !== EntityInitializationCause.Born) return;
      const baby = ev.entity;
      let typeId;
      try {
        typeId = baby.typeId;
      } catch {
        return;
      }
      if (typeId === "minecraft:slime" || typeId === "minecraft:magma_cube") return;
      const species = SPECIES_OF_CHILD[typeId] ?? typeId;
      const loc = baby.location;
      const dim = baby.dimension;
      const parents = PARENTS_OF_CHILD[typeId] ?? [species];
      const player = parents.reduce((p, s) => p ?? breeder(s, loc, dim.id), undefined) ?? (species === typeId ? dim.getPlayers({ location: loc, maxDistance: 16, closest: 1 })[0] : undefined);
      if (player) creditBreeding(player, species);
    });
    onAfter("dataDrivenEntityTrigger", (ev) => {
      const id = ev.eventId.replace(/^minecraft:/, "");
      if (!PREGNANT_EVENTS.has(id)) return;
      const e = ev.entity;
      let typeId;
      try {
        typeId = e.typeId;
      } catch {
        return;
      }
      if (typeId !== "minecraft:frog" && typeId !== "minecraft:turtle" && typeId !== "minecraft:sniffer") return;
      const record = fed.get(e.id);
      const player = record ? playerById(record.playerId) : breeder(typeId, e.location, e.dimension.id) ?? e.dimension.getPlayers({ location: e.location, maxDistance: 16, closest: 1 })[0];
      if (player) creditBreeding(player, typeId);
    });
  },
});

// ---------------------------------------------------------------------------
// thrown_item_picked_up_by_entity
// ---------------------------------------------------------------------------
/**
 * Items a player threw: item entity id -> { entity, playerId, typeId, location, dimension, tick }.
 * entityItemDrop gives the item entities. Pickups by players come through
 * entityItemPickup, which gives only item stacks (the entity is already gone), so
 * they're matched to a thrown item of the same type that just disappeared nearby.
 * Pickups by mobs (a piglin taking gold) don't fire that event at all. Two ways
 * cover them: the mob's own data-driven event when it has one (a piglin's
 * "admire_item_started_event", which v1 used), and otherwise, when a thrown item
 * entity is removed and no player pickup claimed it, a matching mob right where
 * it was counts as having picked it up.
 */
const thrown = new Map();
const PICKUP_RANGE = 8; // a thrown item lands a few blocks away; mobs pick up from about 1-2
const MOB_PICKUP_RANGE = 3; // how close a mob must be to where the item vanished
/** Data-driven events that mean a mob just took an item. */
const TAKE_EVENTS = { "minecraft:piglin": "admire_item_started_event" };
/** Event ids any TAKE_EVENTS mob can raise: checked before reading the entity, which every entity event pays for. */
const TAKE_EVENT_IDS = new Set(Object.values(TAKE_EVENTS));
const TAKE_EVENT_RANGE = 4; // thrown items that vanished this close to the mob
const ADMIRE_FALLBACK_RANGE = 16; // v1's rule when no thrown item matches: nearest player
/** Thrown items that just vanished, for a moment: { playerId, typeId, location, dimensionId, tick, credited } */
const recentlyGone = [];
const THROWN_TTL = 20 * 300; // dropped items despawn after 5 minutes

/**
 * The event's `items` as a plain array. The game's arrays for these events
 * report as arrays but aren't iterable in game, so this copies by index and
 * never uses iteration.
 */
function listOf(items) {
  if (items === undefined || items === null) return [];
  let n;
  try {
    n = items.length;
  } catch {
    n = undefined;
  }
  if (typeof n !== "number") return [items];
  const out = [];
  for (let i = 0; i < n; i++) out.push(items[i]);
  return out;
}

function stillThere(entity) {
  try {
    return entity.isValid;
  } catch {
    return false;
  }
}

/** The thrown item this pickup took: same type, just gone, closest to the picker. */
function takeThrown(picker, typeId) {
  let best;
  for (const [id, t] of thrown) {
    if (system.currentTick - t.tick > THROWN_TTL) {
      thrown.delete(id);
      continue;
    }
    if (t.typeId !== typeId || t.dimension !== picker.dimension.id || stillThere(t.entity)) continue;
    const d = dist2(t.location, picker.location);
    if (d <= PICKUP_RANGE * PICKUP_RANGE && (!best || d < best.d)) best = { id, t, d };
  }
  if (!best) return undefined;
  thrown.delete(best.id);
  return best.t;
}

/** Awards the thrower's criteria that this picker and item satisfy. */
function creditPickup(player, picker, typeId) {
  return award(player, "thrown_item_picked_up_by_entity", (ref) => {
    if (ref.def.entity && !matcher(ref.def.entity)(picker.typeId, picker)) return false;
    if (ref.def.item && !matcher(ref.def.item)(typeId)) return false;
    return typeof ref.def.test !== "function" || ref.def.test(picker, player);
  });
}

/** A thrown item vanished without a player picking it up: did a mob next to it take it? */
function mobPickup(id, location, dimension) {
  const t = thrown.get(id);
  if (!t) return; // a player picked it up (entityItemPickup ran first)
  thrown.delete(id);
  const player = playerById(t.playerId);
  if (!player || !pending(player, refs("thrown_item_picked_up_by_entity")).length) return;
  let mobs = [];
  try {
    mobs = dimension.getEntities({ location, maxDistance: MOB_PICKUP_RANGE, excludeTypes: ["minecraft:player", "minecraft:item"] });
  } catch {
    return;
  }
  const credited = mobs.find((mob) => creditPickup(player, mob, t.typeId));
  log.debug(`${t.typeId} thrown by ${player.name} vanished; nearby: ${mobs.map((m) => m.typeId).join(", ") || "nothing"}${credited ? ` (picked up by ${credited.typeId})` : ""}`);
  // Kept for a moment either way: a mob's "took it" event then matches it (and,
  // when it was already credited here, doesn't fall back to someone else).
  recentlyGone.push({ playerId: t.playerId, typeId: t.typeId, location, dimensionId: t.dimension, tick: system.currentTick, credited: !!credited });
  while (recentlyGone.length > 32) recentlyGone.shift();
}

/** A mob's data-driven event says it took an item: credit whoever threw it (or, as v1 did, the nearest player). */
function mobTook(mob) {
  if (!stillThere(mob)) return;
  const at = mob.location;
  const dimensionId = mob.dimension.id;
  const now = system.currentTick;
  // The item that vanished most recently near the mob is the one it just took.
  let best;
  for (const g of recentlyGone) {
    if (now - g.tick > 60 || g.dimensionId !== dimensionId) continue;
    const d = dist2(g.location, at);
    if (d > TAKE_EVENT_RANGE * TAKE_EVENT_RANGE) continue;
    if (!best || g.tick > best.g.tick || (g.tick === best.g.tick && d < best.d)) best = { g, d };
  }
  if (best) {
    recentlyGone.splice(recentlyGone.indexOf(best.g), 1);
    if (best.g.credited) return;
    const player = playerById(best.g.playerId);
    if (player) {
      const done = creditPickup(player, mob, best.g.typeId);
      log.debug(`${mob.typeId} took ${best.g.typeId} thrown by ${player.name}${done ? "" : " (nothing left to award)"}`);
      return;
    }
  }
  // The item wasn't one we saw thrown (or we missed it): v1's rule, the nearest player.
  let nearest;
  try {
    nearest = mob.dimension.getPlayers({ location: at, maxDistance: ADMIRE_FALLBACK_RANGE, closest: 1 })[0];
  } catch {
    return;
  }
  if (!nearest) return;
  const done = creditPickup(nearest, mob, "minecraft:gold_ingot");
  log.debug(`${mob.typeId} took an item; no thrown item matched, so ${nearest.name} (nearest) ${done ? "gets it" : "has nothing left to award"}`);
}

registerTrigger("thrown_item_picked_up_by_entity", {
  start() {
    onAfter("dataDrivenEntityTrigger", (ev) => {
      const eventId = String(ev.eventId).replace(/^minecraft:/, "");
      if (!TAKE_EVENT_IDS.has(eventId)) return;
      let typeId;
      try {
        typeId = ev.entity.typeId;
      } catch {
        return;
      }
      const want = TAKE_EVENTS[typeId];
      if (!want || eventId !== want) return;
      const mob = ev.entity;
      // A tick later, so a removal seen this tick has been looked at first.
      system.runTimeout(() => mobTook(mob), 2);
    });
    onBefore("entityRemove", (ev) => {
      if (!thrown.size) return;
      let id;
      let location;
      let dimension;
      try {
        id = ev.removedEntity.id;
        if (!thrown.has(id)) return;
        location = { ...ev.removedEntity.location };
        dimension = ev.removedEntity.dimension;
      } catch {
        return;
      }
      // After this tick's events, so a player pickup claims it first.
      system.run(() => mobPickup(id, location, dimension));
    });
    onAfter("entityItemDrop", (ev) => {
      if (!isPlayer(ev.entity)) return;
      for (const itemEntity of listOf(ev.items)) {
        try {
          const stack = itemEntity.getComponent("minecraft:item")?.itemStack;
          if (!stack) continue;
          thrown.set(itemEntity.id, { entity: itemEntity, playerId: ev.entity.id, typeId: stack.typeId, location: { ...itemEntity.location }, dimension: itemEntity.dimension.id, tick: system.currentTick });
          log.debug(`${ev.entity.name} dropped ${stack.typeId} (watching for a pickup)`);
        } catch {
          // Item entity already gone.
        }
      }
      if (thrown.size > 512) {
        for (const [k, v] of thrown) if (system.currentTick - v.tick > THROWN_TTL) thrown.delete(k);
      }
    });
    onAfter("entityItemPickup", (ev) => {
      const picker = ev.entity;
      const stacks = listOf(ev.items);
      log.debug(`entityItemPickup: ${picker?.typeId ?? "no entity"} picked up ${stacks.length} stack(s): ${stacks.map((x) => x?.typeId).join(", ")}`);
      if (!picker || !thrown.size) return;
      for (const stack of stacks) {
        const typeId = stack?.typeId;
        if (!typeId) continue;
        const t = takeThrown(picker, typeId);
        log.debug(`${picker.typeId} picked up ${typeId}: ${t ? `thrown by ${playerById(t.playerId)?.name ?? t.playerId}` : "not a thrown item we know"}`);
        // Picking your own item back up uses it up without counting.
        if (!t || t.playerId === picker.id) continue;
        const player = playerById(t.playerId);
        if (!player) continue;
        creditPickup(player, picker, t.typeId);
      }
    });
  },
});

// ---------------------------------------------------------------------------
// harvested_honey
// ---------------------------------------------------------------------------
const HIVES = new Set(["minecraft:beehive", "minecraft:bee_nest"]);

function campfireBelow(block) {
  for (let dy = 1; dy <= 5; dy++) {
    try {
      const b = block.dimension.getBlock({ x: block.location.x, y: block.location.y - dy, z: block.location.z });
      if (b?.typeId === "minecraft:campfire" || b?.typeId === "minecraft:soul_campfire") return true;
    } catch {
      return false;
    }
  }
  return false;
}

const countOf = (player, id) => playerItems(player).reduce((n, it) => n + (it.typeId === id ? it.amount : 0), 0);

registerTrigger("harvested_honey", {
  start() {
    onBefore("playerInteractWithBlock", (ev) => {
      if (!HIVES.has(ev.block.typeId) || ev.itemStack?.typeId !== "minecraft:glass_bottle") return;
      const player = ev.player;
      const block = ev.block;
      const before = countOf(player, "minecraft:honey_bottle");
      system.run(() => {
        if (!player.isValid) return;
        if (countOf(player, "minecraft:honey_bottle") > before && campfireBelow(block)) award(player, "harvested_honey");
      });
    });
  },
});

// ---------------------------------------------------------------------------
// hydrated_dried_ghast
// ---------------------------------------------------------------------------
registerTrigger("hydrated_dried_ghast", {
  start() {
    onAfter("playerPlaceBlock", (ev) => {
      if (ev.block.typeId === "minecraft:dried_ghast" && ev.block.isWaterlogged) award(ev.player, "hydrated_dried_ghast");
    });
    onAfter("playerInteractWithBlock", (ev) => {
      if (ev.block.typeId !== "minecraft:dried_ghast" || ev.beforeItemStack?.typeId !== "minecraft:water_bucket") return;
      const { player, block } = ev;
      system.run(() => {
        try {
          const b = block.dimension.getBlock(block.location);
          if (player.isValid && b?.typeId === "minecraft:dried_ghast" && b.isWaterlogged) award(player, "hydrated_dried_ghast");
        } catch {
          // Unloaded.
        }
      });
    });
  },
});

// ---------------------------------------------------------------------------
// riding
// ---------------------------------------------------------------------------
function riders(vehicle) {
  try {
    return vehicle.getComponent("minecraft:rideable")?.getRiders() ?? [];
  } catch {
    return [];
  }
}

/** What the player holds in either hand. */
function heldItems(player) {
  const out = [];
  try {
    const eq = player.getComponent("minecraft:equippable");
    for (const slot of [EquipmentSlot.Mainhand, EquipmentSlot.Offhand]) {
      const it = eq?.getEquipment(slot);
      if (it) out.push(it);
    }
  } catch {
    // No equipment component.
  }
  return out;
}

// riding { vehicle?, passenger?, holding? }: riding something (with a passenger, holding an item).
registerTrigger("riding", {
  start() {
    everyPlayer("riding", 20, (player) => {
      const todo = pending(player, refs("riding"));
      if (!todo.length) return;
      const vehicle = vehicleOf(player);
      if (!vehicle) return;
      for (const ref of todo) {
        if (ref.def.vehicle && !matcher(ref.def.vehicle)(vehicle.typeId, vehicle)) continue;
        if (ref.def.passenger) {
          const m = matcher(ref.def.passenger);
          if (!riders(vehicle).some((r) => r.id !== player.id && m(r.typeId, r))) continue;
        }
        if (ref.def.holding) {
          const m = matcher(ref.def.holding);
          if (!heldItems(player).some((it) => m(it.typeId, it))) continue;
        }
        hit(player, ref);
      }
    });
  },
});

// ---------------------------------------------------------------------------
// fishing_catch
// ---------------------------------------------------------------------------
/** hook entity id -> { playerId, location } */
const hooks = new Map();

registerTrigger("fishing_catch", {
  start() {
    onAfter("entitySpawn", (ev) => {
      const e = ev.entity;
      let typeId;
      try {
        typeId = e.typeId;
      } catch {
        return;
      }
      if (typeId === "minecraft:fishing_hook") {
        system.run(() => {
          if (!e.isValid) return;
          const owner = e.getComponent("minecraft:projectile")?.owner;
          const fisher = isPlayer(owner) ? owner : e.dimension.getPlayers({ location: e.location, maxDistance: 8, closest: 1 })[0];
          if (fisher) hooks.set(e.id, { playerId: fisher.id, location: e.location, dimension: e.dimension.id });
        });
      } else if (typeId === "minecraft:item" && hooks.size) {
        const stack = e.getComponent("minecraft:item")?.itemStack;
        if (!stack) return;
        for (const [hookId, h] of hooks) {
          if (h.dimension !== e.dimension.id || dist2(h.location, e.location) > 9) continue;
          hooks.delete(hookId);
          const player = playerById(h.playerId);
          if (player) award(player, "fishing_catch", (ref) => !ref.def.item || matcher(ref.def.item)(stack.typeId, stack));
          return;
        }
      }
    });
    // Track hook positions while they bob; forget hooks that are gone.
    system.runInterval(() => {
      for (const [id, h] of hooks) {
        const hook = world.getEntity(id);
        if (!hook) {
          // Keep it a moment so the catch spawning after the hook vanishes still matches.
          if ((h.gone = (h.gone ?? 0) + 1) > 3) hooks.delete(id);
        } else h.location = hook.location;
      }
    }, 4);
  },
});

// ---------------------------------------------------------------------------
// waxed_block / unwaxed_block
// ---------------------------------------------------------------------------
const isCopper = (id) => id.includes("copper") && !id.includes("ore") && !id.startsWith("minecraft:raw_");
const isAxe = (id) => /_axe$/.test(id ?? "");

registerTrigger("waxed_block", {
  start() {
    onBefore("playerInteractWithBlock", (ev) => {
      const id = ev.block.typeId;
      if (ev.itemStack?.typeId !== "minecraft:honeycomb" || !isCopper(id) || id.includes("waxed")) return;
      const player = ev.player;
      system.run(() => player.isValid && award(player, "waxed_block", (ref) => !ref.def.block || matcher(ref.def.block)(id)));
    });
  },
});

registerTrigger("unwaxed_block", {
  start() {
    onBefore("playerInteractWithBlock", (ev) => {
      const id = ev.block.typeId;
      if (!isAxe(ev.itemStack?.typeId) || !isCopper(id) || !id.includes("waxed")) return;
      const player = ev.player;
      system.run(() => player.isValid && award(player, "unwaxed_block", (ref) => !ref.def.block || matcher(ref.def.block)(id)));
    });
  },
});

// ---------------------------------------------------------------------------
// leashed_entity
// ---------------------------------------------------------------------------
registerTrigger("leashed_entity", {
  start() {
    onAfter("playerInteractWithEntity", (ev) => {
      if (ev.beforeItemStack?.typeId !== "minecraft:lead") return;
      const { player, target } = ev;
      system.run(() => {
        try {
          if (!player.isValid || !target.isValid) return;
          if (target.getComponent("minecraft:leashable")?.leashHolder?.id !== player.id) return;
          const variant = variantOf(target);
          award(player, "leashed_entity", (ref) => (!ref.def.entity || matcher(ref.def.entity)(target.typeId, target)) && (ref.def.variant === undefined || ref.def.variant === variant));
        } catch {
          // Entity gone.
        }
      });
    });
  },
});

// ---------------------------------------------------------------------------
// assisted_kill: a mob attacked by both the player and a helper (axolotl) dies
// ---------------------------------------------------------------------------
/** victim id -> { helpers: Set<type>, players: Set<id>, tick } */
const assists = new Map();

registerTrigger("assisted_kill", {
  start() {
    const helperTypes = () => new Set(refs("assisted_kill").map((r) => `minecraft:${String(r.def.helper ?? "axolotl").replace(/^minecraft:/, "")}`));
    onAfter("entityHurt", (ev) => {
      const victim = ev.hurtEntity;
      const attacker = ev.damageSource?.damagingEntity;
      if (!victim || !attacker || isPlayer(victim)) return;
      let attackerType;
      try {
        attackerType = attacker.typeId;
        if (helperTypes().has(victim.typeId)) return;
      } catch {
        return;
      }
      const isHelper = helperTypes().has(attackerType);
      if (!isHelper && attackerType !== "minecraft:player") return;
      let e = assists.get(victim.id);
      if (!e) assists.set(victim.id, (e = { helpers: new Set(), players: new Set(), tick: 0 }));
      if (isHelper) e.helpers.add(attackerType);
      else e.players.add(attacker.id);
      e.tick = system.currentTick;
      if (assists.size > 256) for (const [k, v] of assists) if (system.currentTick - v.tick > 600) assists.delete(k);
    });
    onAfter("entityDie", (ev) => {
      let victimId;
      try {
        victimId = ev.deadEntity.id;
      } catch {
        return;
      }
      const e = assists.get(victimId);
      if (!e) return;
      assists.delete(victimId);
      if (!e.helpers.size || !e.players.size) return;
      // Java: the mob must die to the player or the helper, not fall damage etc.
      const killer = ev.damageSource?.damagingEntity;
      let killerType;
      try {
        killerType = killer?.typeId;
      } catch {
        killerType = undefined;
      }
      if (!killer || !(e.helpers.has(killerType) || e.players.has(killer.id))) return;
      for (const id of e.players) {
        const player = playerById(id);
        if (player) award(player, "assisted_kill", (ref) => e.helpers.has(`minecraft:${String(ref.def.helper ?? "axolotl").replace(/^minecraft:/, "")}`));
      }
    });
  },
});

// ---------------------------------------------------------------------------
// sheared_wolf_armor
// ---------------------------------------------------------------------------
registerTrigger("sheared_wolf_armor", {
  start() {
    onAfter("playerInteractWithEntity", (ev) => {
      if (ev.target.typeId !== "minecraft:wolf" || ev.beforeItemStack?.typeId !== "minecraft:shears") return;
      const { player, target } = ev;
      const loc = target.location;
      const dim = target.dimension;
      system.run(() => {
        try {
          const dropped = dim.getEntities({ location: loc, maxDistance: 3, type: "minecraft:item" }).some((e) => e.getComponent("minecraft:item")?.itemStack.typeId === "minecraft:wolf_armor");
          if (dropped && player.isValid) award(player, "sheared_wolf_armor");
        } catch {
          // Unloaded.
        }
      });
    });
  },
});

// ---------------------------------------------------------------------------
// allay_delivered
// ---------------------------------------------------------------------------
/** allay entity id -> player id who handed it an item */
const allayOwners = new Map();
/** allay entity id -> tick it last threw its item */
const allayThrows = new Map();

function noteBlockUnder(entity) {
  try {
    const l = entity.location;
    const v = new BlockVolume({ x: l.x - 1, y: l.y - 3, z: l.z - 1 }, { x: l.x + 1, y: l.y, z: l.z + 1 });
    return entity.dimension.containsBlock(v, { includeTypes: ["minecraft:noteblock"] }, false);
  } catch {
    return false;
  }
}

registerTrigger("allay_delivered", {
  start() {
    onAfter("playerInteractWithEntity", (ev) => {
      if (ev.target.typeId === "minecraft:allay" && ev.beforeItemStack) allayOwners.set(ev.target.id, ev.player.id);
    });
    onAfter("dataDrivenEntityTrigger", (ev) => {
      if (ev.eventId !== "pickup_item_delay" && ev.eventId !== "minecraft:pickup_item_delay") return;
      try {
        if (ev.entity.typeId === "minecraft:allay") allayThrows.set(ev.entity.id, system.currentTick);
      } catch {
        // Gone.
      }
    });
    // An allay dropping an item: it either hands it to its player or drops it on a note block.
    onAfter("entitySpawn", (ev) => {
      // Only right after an allay let go of something (every spawned item lands here).
      if (!allayThrows.size) return;
      for (const [id, tick] of allayThrows) if (system.currentTick - tick > 20) allayThrows.delete(id);
      if (!allayThrows.size) return;
      const item = ev.entity;
      let stack;
      try {
        if (item.typeId !== "minecraft:item") return;
        stack = item.getComponent("minecraft:item")?.itemStack;
      } catch {
        return; // The item merged or was picked up already.
      }
      if (!stack) return;
      let allays;
      try {
        allays = item.dimension.getEntities({ location: item.location, maxDistance: 3, type: "minecraft:allay" });
      } catch {
        return;
      }
      for (const allay of allays) {
        const ownerId = allayOwners.get(allay.id);
        const threw = allayThrows.get(allay.id);
        if (!ownerId || threw === undefined || system.currentTick - threw > 10) continue;
        const player = playerById(ownerId);
        if (!player) continue;
        const nearOwner = player.dimension.id === item.dimension.id && dist2(player.location, item.location) < 16;
        system.runTimeout(() => {
          if (!player.isValid) return;
          const onNoteBlock = item.isValid && noteBlockUnder(item);
          award(player, "allay_delivered", (ref) => {
            if (ref.def.item && !matcher(ref.def.item)(stack.typeId)) return false;
            return ref.def.toNoteBlock ? onNoteBlock : nearOwner;
          });
        }, 5);
        return;
      }
    });
  },
});

onAfter("playerLeave", () => {
  if (fed.size > 512) fed.clear();
});
