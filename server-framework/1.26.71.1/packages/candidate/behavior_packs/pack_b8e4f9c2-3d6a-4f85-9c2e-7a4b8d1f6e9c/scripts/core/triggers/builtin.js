/**
 * Built-in, declarative trigger types. These cover most custom advancements a
 * plugin needs without writing event code. See docs/PLUGINS.md for the fields.
 */
import { EquipmentSlot, system, world } from "@minecraft/server";
import { registerTrigger, refs, pending, hit } from "./index.js";
import { onAfter } from "../events.js";
import { everyPlayer } from "../players.js";
import { matcher, fullId } from "../match.js";
import { recordOf } from "../store.js";
import { onScriptEvent } from "../events.js";
import { companionHas } from "../companion.js";
import { log } from "../log.js";
import { checkedInPass } from "../pass.js";
import { sessionIdentity } from "../identity.js";

const EQUIPMENT_SLOTS = [EquipmentSlot.Head, EquipmentSlot.Chest, EquipmentSlot.Legs, EquipmentSlot.Feet, EquipmentSlot.Offhand];

/** Compiles matcher fields of a criterion once and caches them on the ref. */
function compiled(ref, field) {
  ref.m ??= {};
  if (!(field in ref.m)) ref.m[field] = ref.def[field] === undefined ? undefined : matcher(ref.def[field]);
  return ref.m[field];
}

function isPlayer(entity) {
  try {
    return entity?.typeId === "minecraft:player";
  } catch {
    return false;
  }
}

function stripNs(id) {
  return typeof id === "string" ? id.replace(/^minecraft:/, "") : id;
}

// ---------------------------------------------------------------------------
// Items in the inventory (including worn armour and the offhand)
// ---------------------------------------------------------------------------

/**
 * Every item stack a player holds: inventory, armour and offhand.
 * @param {import("@minecraft/server").Player} player
 * @returns {import("@minecraft/server").ItemStack[]}
 */
export function playerItems(player) {
  const out = [];
  const container = player.getComponent("minecraft:inventory")?.container;
  if (container) {
    // Capacity cannot change during this synchronous scan: read it once instead of once per slot.
    for (let i = 0, size = container.size; i < size; i++) {
      const item = container.getItem(i);
      if (item) out.push(item);
    }
  }
  const equip = player.getComponent("minecraft:equippable");
  if (equip) {
    for (const slot of EQUIPMENT_SLOTS) {
      try {
        const item = equip.getEquipment(slot);
        if (item) out.push(item);
      } catch {
        // Slot not supported.
      }
    }
  }
  return out;
}

function itemSatisfies(items, ref) {
  const amount = Number(ref.def.amount) || 1;
  const extra = typeof ref.def.itemTest === "function" ? ref.def.itemTest : () => true;
  const has = (m) => {
    let total = 0;
    for (const it of items) {
      if (m(it.typeId, it) && extra(it)) {
        total += it.amount;
        if (total >= amount) return true;
      }
    }
    return false;
  };
  if (ref.def.item !== undefined && !has(compiled(ref, "item"))) return false;
  if (Array.isArray(ref.def.items)) {
    const m = (ref.m ??= {});
    m.items ??= ref.def.items.map((s) => matcher(s));
    if (!m.items.every(has)) return false;
  }
  if (ref.def.anyOf !== undefined && !has(compiled(ref, "anyOf"))) return false;
  return true;
}

const inventoryQueue = new Set();

/** Re-checks inventory criteria for a player on the next tick (debounced). */
export function queueInventoryCheck(player) {
  if (inventoryQueue.has(player.id)) return;
  inventoryQueue.add(player.id);
  system.run(() => {
    inventoryQueue.delete(player.id);
    if (player.isValid) checkInventory(player);
  });
}

function checkInventory(player) {
  const todo = pending(player, refs("inventory_changed"));
  if (!todo.length) return;
  const items = playerItems(player);
  for (const ref of todo) if (itemSatisfies(items, ref)) hit(player, ref);
}

registerTrigger("inventory_changed", {
  start() {
    onAfter("playerInventoryItemChange", (ev) => {
      if (ev.itemStack) queueInventoryCheck(ev.player);
    });
    onAfter("playerSpawn", (ev) => queueInventoryCheck(ev.player));
    // Armour put on from a dispenser and similar edge cases.
    everyPlayer("inventory_changed", 200, checkInventory);
  },
});

// ---------------------------------------------------------------------------
// Crafting
// ---------------------------------------------------------------------------

/**
 * crafted_item { item?, block? }: the player crafts the item (`block`: where,
 * e.g. "crafting_table"). Exact with the Beta Features pack, which reports each
 * craft on "ba:crafted" ({"player", "item", "amount", "block"}). Without it the
 * stable API can't see crafting, so the item turning up in the inventory counts
 * (`block` is then ignored).
 */
const craftQueue = new Set();

function checkCraftFallback(player) {
  if (companionHas("crafting")) return;
  const todo = pending(player, refs("crafted_item"));
  if (!todo.length) return;
  const items = playerItems(player);
  for (const ref of todo) if (ref.def.item === undefined || itemSatisfies(items, ref)) hit(player, ref);
}

function queueCraftFallback(player) {
  if (companionHas("crafting") || craftQueue.has(player.id)) return;
  craftQueue.add(player.id);
  system.run(() => {
    craftQueue.delete(player.id);
    if (player.isValid) checkCraftFallback(player);
  });
}

registerTrigger("crafted_item", {
  start() {
    onScriptEvent("ba:crafted", (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.message);
      } catch {
        return;
      }
      const player = world.getAllPlayers().find((p) => p.id === String(msg.player));
      if (!player) return;
      const item = fullId(String(msg.item ?? ""));
      const block = msg.block ? fullId(String(msg.block)) : undefined;
      log.debug(`${player.name}: crafted ${msg.amount ?? 1} ${item}${block ? ` at ${block}` : " (inventory grid)"} (Beta Features)`);
      for (const ref of pending(player, refs("crafted_item"))) {
        const im = compiled(ref, "item");
        if (im && !im(item)) continue;
        const bm = compiled(ref, "block");
        if (bm && !(block && bm(block))) continue;
        hit(player, ref);
      }
    });
    onAfter("playerInventoryItemChange", (ev) => {
      if (ev.itemStack) queueCraftFallback(ev.player);
    });
    onAfter("playerSpawn", (ev) => queueCraftFallback(ev.player));
    everyPlayer("crafted_item", 200, checkCraftFallback);
  },
});

/** Block states after an interaction, e.g. { respawn_anchor_charge: 4 }. */
function statesMatch(block, wanted) {
  try {
    for (const [k, v] of Object.entries(wanted)) if (block.permutation.getState(k) !== v) return false;
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Using items
// ---------------------------------------------------------------------------

registerTrigger("consume_item", {
  start() {
    onAfter("itemCompleteUse", (ev) => {
      if (!isPlayer(ev.source) || !ev.itemStack) return;
      for (const ref of pending(ev.source, refs("consume_item"))) {
        const m = compiled(ref, "item");
        if (!m || m(ev.itemStack.typeId, ev.itemStack)) hit(ev.source, ref);
      }
    });
  },
});

/** Entity the player is riding, if any. */
export function vehicleOf(player) {
  try {
    return player.getComponent("minecraft:riding")?.entityRidingOn;
  } catch {
    return undefined;
  }
}

registerTrigger("item_used", {
  start() {
    onAfter("itemUse", (ev) => {
      if (!isPlayer(ev.source) || !ev.itemStack) return;
      for (const ref of pending(ev.source, refs("item_used"))) {
        const m = compiled(ref, "item");
        if (m && !m(ev.itemStack.typeId, ev.itemStack)) continue;
        const rm = compiled(ref, "riding");
        if (rm) {
          const vehicle = vehicleOf(ev.source);
          if (!vehicle || !rm(vehicle.typeId, vehicle)) continue;
        }
        hit(ev.source, ref);
      }
    });
  },
});

registerTrigger("item_used_on_block", {
  start() {
    onAfter("playerInteractWithBlock", (ev) => {
      if (!ev.isFirstEvent) return;
      const item = ev.beforeItemStack;
      for (const ref of pending(ev.player, refs("item_used_on_block"))) {
        const im = compiled(ref, "item");
        const bm = compiled(ref, "block");
        if (im && !(item && im(item.typeId, item))) continue;
        if (bm && !bm(ev.block.typeId, ev.block)) continue;
        if (ref.def.state && !statesMatch(ev.block, ref.def.state)) continue;
        if (typeof ref.def.test === "function" && !ref.def.test(ev.player, ev.block, item)) continue;
        hit(ev.player, ref);
      }
    });
  },
});

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

const SIDES = [
  { x: 1, y: 0, z: 0 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 0, y: 0, z: -1 },
];

/** True if a horizontally adjacent block matches `m`. */
function hasNeighbour(block, m) {
  for (const o of SIDES) {
    try {
      const n = block.offset(o);
      if (n && m(n.typeId, n)) return true;
    } catch {
      // Unloaded neighbour.
    }
  }
  return false;
}

registerTrigger("placed_block", {
  start() {
    onAfter("playerPlaceBlock", (ev) => {
      for (const ref of pending(ev.player, refs("placed_block"))) {
        const m = compiled(ref, "block");
        if (m && !m(ev.block.typeId, ev.block)) continue;
        const am = compiled(ref, "adjacent");
        if (am && !hasNeighbour(ev.block, am)) continue;
        if (typeof ref.def.test === "function" && !ref.def.test(ev.block, ev.player)) continue;
        hit(ev.player, ref);
      }
    });
  },
});

registerTrigger("broke_block", {
  start() {
    onAfter("playerBreakBlock", (ev) => {
      const id = ev.brokenBlockPermutation.type.id;
      for (const ref of pending(ev.player, refs("broke_block"))) {
        const bm = compiled(ref, "block");
        const tm = compiled(ref, "tool");
        if (bm && !bm(id, ev.brokenBlockPermutation)) continue;
        if (tm && !(ev.itemStackBeforeBreak && tm(ev.itemStackBeforeBreak.typeId, ev.itemStackBeforeBreak))) continue;
        if (typeof ref.def.test === "function" && !ref.def.test(ev.brokenBlockPermutation, ev.player, ev.itemStackBeforeBreak)) continue;
        hit(ev.player, ref);
      }
    });
  },
});

// ---------------------------------------------------------------------------
// Entities
// ---------------------------------------------------------------------------

function heldItem(player) {
  try {
    return player.getComponent("minecraft:equippable")?.getEquipment(EquipmentSlot.Mainhand);
  } catch {
    return undefined;
  }
}

registerTrigger("player_killed_entity", {
  start() {
    onAfter("entityDie", (ev) => {
      const src = ev.damageSource;
      const killer = src?.damagingEntity;
      if (!isPlayer(killer)) return;
      const dead = ev.deadEntity;
      let deadId;
      let deadDimension;
      try {
        deadId = dead.typeId;
        deadDimension = dead.dimension.id;
      } catch {
        return;
      }
      for (const ref of pending(killer, refs("player_killed_entity"))) {
        const em = compiled(ref, "entity");
        if (em && !em(deadId, dead)) continue;
        if (ref.def.cause && ref.def.cause !== src.cause) continue;
        if (ref.def.dimension && fullId(ref.def.dimension) !== deadDimension) continue;
        const pm = compiled(ref, "projectile");
        if (pm && !(src.damagingProjectile && pm(src.damagingProjectile.typeId, src.damagingProjectile))) continue;
        const wm = compiled(ref, "weapon");
        if (wm) {
          const held = heldItem(killer);
          if (!held || !wm(held.typeId, held)) continue;
        }
        if (typeof ref.def.test === "function" && !ref.def.test(dead, killer, src)) continue;
        hit(killer, ref);
      }
      // { shared: radius }: everyone near the kill also gets it (e.g. the dragon fight).
      const shared = refs("player_killed_entity").filter((r) => Number(r.def.shared) > 0);
      if (!shared.length) return;
      let nearby;
      try {
        nearby = dead.dimension.getPlayers({ location: dead.location, maxDistance: Math.max(...shared.map((r) => Number(r.def.shared))) });
      } catch {
        return;
      }
      for (const p of nearby) {
        if (p.id === killer.id) continue;
        for (const ref of pending(p, shared)) {
          const em = compiled(ref, "entity");
          if (em && !em(deadId, dead)) continue;
          const dx = p.location.x - dead.location.x;
          const dz = p.location.z - dead.location.z;
          if (Math.hypot(dx, dz) <= Number(ref.def.shared)) hit(p, ref);
        }
      }
    });
  },
});

registerTrigger("entity_killed_player", {
  start() {
    onAfter("entityDie", (ev) => {
      if (!isPlayer(ev.deadEntity)) return;
      const player = ev.deadEntity;
      const src = ev.damageSource;
      for (const ref of pending(player, refs("entity_killed_player"))) {
        const em = compiled(ref, "entity");
        if (em && !(src.damagingEntity && em(src.damagingEntity.typeId, src.damagingEntity))) continue;
        if (ref.def.cause && ref.def.cause !== src.cause) continue;
        hit(player, ref);
      }
    });
  },
});

registerTrigger("player_hurt_entity", {
  start() {
    onAfter("entityHurt", (ev) => {
      const attacker = ev.damageSource?.damagingEntity;
      if (!isPlayer(attacker)) return;
      for (const ref of pending(attacker, refs("player_hurt_entity"))) {
        const em = compiled(ref, "entity");
        if (em && !em(ev.hurtEntity.typeId, ev.hurtEntity)) continue;
        if (ref.def.cause && ref.def.cause !== ev.damageSource.cause) continue;
        if (ref.def.minDamage && ev.damage < ref.def.minDamage) continue;
        const wm = compiled(ref, "weapon");
        if (wm) {
          const held = heldItem(attacker);
          if (!held || !wm(held.typeId, held)) continue;
        }
        const pm = compiled(ref, "projectile");
        if (pm && !(ev.damageSource.damagingProjectile && pm(ev.damageSource.damagingProjectile.typeId))) continue;
        hit(attacker, ref);
      }
    });
  },
});

registerTrigger("entity_hurt_player", {
  start() {
    onAfter("entityHurt", (ev) => {
      if (!isPlayer(ev.hurtEntity)) return;
      const player = ev.hurtEntity;
      for (const ref of pending(player, refs("entity_hurt_player"))) {
        const em = compiled(ref, "entity");
        const attacker = ev.damageSource?.damagingEntity;
        if (em && !(attacker && em(attacker.typeId, attacker))) continue;
        if (ref.def.cause && ref.def.cause !== ev.damageSource.cause) continue;
        if (ref.def.minDamage && ev.damage < ref.def.minDamage) continue;
        hit(player, ref);
      }
    });
  },
});

registerTrigger("interacted_with_entity", {
  start() {
    onAfter("playerInteractWithEntity", (ev) => {
      for (const ref of pending(ev.player, refs("interacted_with_entity"))) {
        const em = compiled(ref, "entity");
        const im = compiled(ref, "item");
        if (em && !em(ev.target.typeId, ev.target)) continue;
        if (im && !(ev.beforeItemStack && im(ev.beforeItemStack.typeId, ev.beforeItemStack))) continue;
        // { consumed: true }: the interaction used up the held item (fed, repaired...).
        if (ref.def.consumed && (ev.itemStack?.typeId === ev.beforeItemStack?.typeId && (ev.itemStack?.amount ?? 0) >= (ev.beforeItemStack?.amount ?? 0))) continue;
        if (ref.def.variant !== undefined && variantOf(ev.target) !== ref.def.variant) continue;
        if (typeof ref.def.test === "function" && !ref.def.test(ev.target, ev.player, ev.beforeItemStack)) continue;
        hit(ev.player, ref);
      }
    });
  },
});

registerTrigger("projectile_hit_entity", {
  start() {
    onAfter("projectileHitEntity", (ev) => {
      const shooter = ev.source;
      if (!isPlayer(shooter)) return;
      const target = ev.getEntityHit()?.entity;
      for (const ref of pending(shooter, refs("projectile_hit_entity"))) {
        const pm = compiled(ref, "projectile");
        if (pm && !pm(ev.projectile?.typeId, ev.projectile)) continue;
        const em = compiled(ref, "entity");
        if (em && !(target && em(target.typeId, target))) continue;
        hit(shooter, ref);
      }
    });
  },
});

/** Variant component value of an entity (cat/wolf/frog colours), or undefined. */
export function variantOf(entity) {
  try {
    return entity.getComponent("minecraft:variant")?.value;
  } catch {
    return undefined;
  }
}

/** Entities already credited as tamed, so the two detection paths don't double count. */
const tamedRecently = new Map();

function creditTame(player, entity) {
  let id;
  try {
    id = entity.id;
  } catch {
    return;
  }
  if (tamedRecently.has(id)) return;
  tamedRecently.set(id, system.currentTick);
  if (tamedRecently.size > 64) {
    for (const [k, t] of tamedRecently) if (system.currentTick - t > 100) tamedRecently.delete(k);
  }
  const variant = variantOf(entity);
  for (const ref of pending(player, refs("tame_animal"))) {
    const m = compiled(ref, "entity");
    if (m && !m(entity.typeId, entity)) continue;
    if (ref.def.variant !== undefined && ref.def.variant !== variant) continue;
    hit(player, ref);
  }
}

registerTrigger("tame_animal", {
  start() {
    onAfter("entityTamed", (ev) => {
      if (isPlayer(ev.tamingEntity)) creditTame(ev.tamingEntity, ev.entity);
    });
    // Fallback for mobs whose taming only shows up as the data-driven on_tame event.
    // The tameable component is already gone by then, so credit the nearest player.
    onAfter("dataDrivenEntityTrigger", (ev) => {
      if (ev.eventId !== "minecraft:on_tame") return;
      const entity = ev.entity;
      system.run(() => {
        if (!entity.isValid) return;
        const nearest = entity.dimension.getPlayers({ location: entity.location, maxDistance: 10, closest: 1 })[0];
        if (nearest) creditTame(nearest, entity);
      });
    });
  },
});

// ---------------------------------------------------------------------------
// Where the player is
// ---------------------------------------------------------------------------

registerTrigger("changed_dimension", {
  start() {
    onAfter("playerDimensionChange", (ev) => {
      for (const ref of pending(ev.player, refs("changed_dimension"))) {
        if (ref.def.from && fullId(ref.def.from) !== ev.fromDimension.id) continue;
        if (ref.def.to && fullId(ref.def.to) !== ev.toDimension.id) continue;
        hit(ev.player, ref);
      }
    });
  },
});

/**
 * Last biome read per player, reused while the player stays on the same block of the same dimension.
 * A biome is fixed per block, so the result is the same; the entry is still re-read after
 * BIOME_REUSE_TICKS so an operator biome edit under a stationary player is seen within 10 s.
 */
const BIOME_REUSE_TICKS = 200;
const lastBiome = new Map();
function biomeAt(player, ctx) {
  const l = ctx.loc ?? (ctx.loc = player.location), tick = system.currentTick;
  const key = `${ctx.dimension}|${Math.floor(l.x)}|${Math.floor(l.y)}|${Math.floor(l.z)}`;
  const id = checkedInPass(player) ? sessionIdentity(player).id : player.id, saved = lastBiome.get(id);
  if (saved && saved.key === key && tick - saved.tick < BIOME_REUSE_TICKS && tick >= saved.tick) return saved.biome;
  let biome;
  try {
    biome = (ctx.dim ?? (ctx.dim = player.dimension)).getBiome(l)?.id ?? null;
  } catch {
    biome = null;
  }
  // A failed read is not reused: the next pass tries again, as before.
  if (biome === null) lastBiome.delete(id);
  else lastBiome.set(id, { key, tick, biome });
  return biome;
}

function locationMatches(player, ref, ctx) {
  const d = ref.def;
  if (d.dimension && fullId(d.dimension) !== ctx.dimension) return false;
  if (d.minY !== undefined && ctx.y < d.minY) return false;
  if (d.maxY !== undefined && ctx.y > d.maxY) return false;
  if (d.biome !== undefined) {
    if (ctx.biome === undefined) ctx.biome = biomeAt(player, ctx);
    if (!ctx.biome) return false;
    const m = compiled(ref, "biome");
    if (!m(ctx.biome) && !m(fullId(stripNs(ctx.biome)))) return false;
  }
  if (d.standingOn !== undefined) {
    if (ctx.below === undefined) {
      try {
        const l = ctx.loc ?? (ctx.loc = player.location);
        ctx.below = (ctx.dim ?? (ctx.dim = player.dimension)).getBlock({ x: l.x, y: l.y - 0.5, z: l.z }) ?? null;
      } catch {
        ctx.below = null;
      }
    }
    if (!ctx.below) return false;
    // One native type read per evaluation; the live block is still passed for tag/state predicates.
    if (ctx.belowType === undefined) ctx.belowType = ctx.below.typeId;
    if (!compiled(ref, "standingOn")(ctx.belowType, ctx.below)) return false;
  }
  if (typeof d.test === "function" && !d.test(player)) return false;
  return true;
}

registerTrigger("location", {
  start() {
    onAfter("playerLeave", (ev) => lastBiome.delete(ev.playerId));
    everyPlayer("location", 20, (player) => {
      const todo = pending(player, refs("location"));
      if (!todo.length) return;
      // One position and one dimension read per evaluation, shared by the height, biome and block
      // checks: nothing can move the player inside this synchronous check, except a completion listener
      // inside hit(), so both are cleared after an award and read again if a later criterion needs them.
      const dim = player.dimension, loc = player.location;
      const ctx = { dimension: dim.id, y: loc.y, dim, loc, biome: undefined, below: undefined, belowType: undefined };
      for (const ref of todo) {
        if (!locationMatches(player, ref, ctx)) continue;
        hit(player, ref);
        ctx.belowType = undefined; // completion listeners run inside hit(): re-read the block type after one
        ctx.loc = ctx.dim = undefined; // and the position and dimension
      }
    });
  },
});

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

function activeEffectIds(player) {
  const ids = new Set();
  for (const e of player.getEffects()) ids.add(stripNs(e.typeId));
  return ids;
}

function checkEffects(player) {
  const todo = pending(player, refs("effects_changed"));
  if (!todo.length) return;
  const active = activeEffectIds(player);
  for (const ref of todo) {
    const wanted = [ref.def.effect, ...(ref.def.effects ?? [])].filter(Boolean).map(stripNs);
    if (wanted.every((e) => active.has(e))) hit(player, ref);
  }
}

registerTrigger("effects_changed", {
  start() {
    onAfter("effectAdd", (ev) => {
      if (isPlayer(ev.entity)) system.run(() => ev.entity.isValid && checkEffects(ev.entity));
    });
  },
});

// ---------------------------------------------------------------------------
// Generic hooks for plugins: tags, scores, predicates and custom events
// ---------------------------------------------------------------------------

registerTrigger("tag", {
  start() {
    everyPlayer("tag", 20, (player) => {
      for (const ref of pending(player, refs("tag"))) if (player.hasTag(String(ref.def.tag))) hit(player, ref);
    });
  },
});

registerTrigger("scoreboard", {
  start() {
    everyPlayer("scoreboard", 40, (player) => {
      const todo = pending(player, refs("scoreboard"));
      if (!todo.length || !player.scoreboardIdentity) return;
      for (const ref of todo) {
        const objective = world.scoreboard.getObjective(String(ref.def.objective));
        const score = objective?.getScore(player.scoreboardIdentity);
        if (score === undefined) continue;
        if (ref.def.min !== undefined && score < ref.def.min) continue;
        if (ref.def.max !== undefined && score > ref.def.max) continue;
        hit(player, ref);
      }
    });
  },
});

registerTrigger("tick", {
  start() {
    everyPlayer("tick", 5, (player) => {
      const now = system.currentTick;
      for (const ref of pending(player, refs("tick"))) {
        const interval = Math.max(5, Number(ref.def.interval) || 20);
        if (now % interval >= 5) continue;
        if (typeof ref.def.test === "function" && ref.def.test(player)) hit(player, ref);
      }
    });
  },
});

registerTrigger("event", {});

/**
 * Fires a named custom event for a player; criteria with
 * { trigger: "event", event: name } progress (optionally filtered by `match`).
 * @param {import("@minecraft/server").Player} player
 * @param {string} name
 * @param {any} [data]
 * @param {number} [amount]
 */
export function emitEvent(player, name, data, amount = 1) {
  let any = false;
  for (const ref of pending(player, refs("event"))) {
    if (ref.def.event !== name) continue;
    if (typeof ref.def.match === "function" && !ref.def.match(data, player)) continue;
    if (ref.def.data !== undefined && ref.def.data !== data) continue;
    any = hit(player, ref, amount) || any;
  }
  return any;
}

/** Number of stored counter progress for UI (counted criteria). */
export function counterOf(player, advId, criterion) {
  return Number(recordOf(player).getState(`n:${advId}#${criterion}`, 0)) || 0;
}
