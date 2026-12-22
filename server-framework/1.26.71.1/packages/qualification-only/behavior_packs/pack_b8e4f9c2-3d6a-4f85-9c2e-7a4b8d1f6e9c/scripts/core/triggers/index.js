/**
 * Trigger types turn game events into criterion progress.
 *
 * A criterion names its trigger: { trigger: "player_killed_entity", entity: "zombie" }.
 * Each trigger type is started lazily (only when some criterion uses it) and
 * looks up the criteria that care about an event through refs(type).
 */
import { system } from "@minecraft/server";
import { allAdvancements, onRegistryChange } from "../registry.js";
import { recordOf } from "../store.js";
import { awardCriterion, blockedReason } from "../progress.js";
import { log, guard, isDebug, debugThrottled } from "../log.js";

/**
 * @typedef {object} CriterionRef
 * @property {import("../registry.js").Advancement} adv
 * @property {string} name
 * @property {any} def
 */

/**
 * @typedef {object} TriggerType
 * @property {() => void} [start]               called once, the first time a criterion uses the type
 * @property {(refs: CriterionRef[]) => void} [index]   called whenever the set of criteria changes
 */

/** @type {Map<string, { impl: TriggerType, started: boolean, refs: CriterionRef[] }>} */
const types = new Map();
const PASSIVE = new Set(["impossible", "custom"]);
const warned = new Set();
let dirty = true;
let rebuildScheduled = false;

/**
 * Registers a trigger type. Plugins can add their own.
 * @param {string} name
 * @param {TriggerType} impl
 */
export function registerTrigger(name, impl) {
  types.set(name, { impl, started: false, refs: [] });
  markDirty();
}

export function hasTrigger(name) {
  return types.has(name) || PASSIVE.has(name);
}

function markDirty() {
  dirty = true;
  if (rebuildScheduled) return;
  rebuildScheduled = true;
  // Start newly needed trigger types soon after definitions change.
  system.run(() => {
    rebuildScheduled = false;
    if (dirty) rebuild();
  });
}

onRegistryChange(markDirty);

function rebuild() {
  dirty = false;
  for (const t of types.values()) t.refs = [];
  for (const adv of allAdvancements()) {
    for (const [name, def] of Object.entries(adv.criteria)) {
      const t = types.get(def.trigger);
      if (t) t.refs.push({ adv, name, def });
      else if (!PASSIVE.has(def.trigger) && !warned.has(def.trigger)) {
        warned.add(def.trigger);
        log.warn(`Unknown trigger "${def.trigger}" (used by ${adv.id}); it will only progress through the API`);
      }
    }
  }
  for (const [name, t] of types) {
    if (!t.refs.length) continue;
    if (!t.started) {
      t.started = true;
      log.debug(`trigger ${name} started (${t.refs.length} criteria)`);
      guard(`starting trigger ${name}`, () => t.impl.start?.());
    }
    guard(`indexing trigger ${name}`, () => t.impl.index?.(t.refs));
  }
}

/** @returns {CriterionRef[]} criteria using the trigger type */
export function refs(type) {
  if (dirty) rebuild();
  return types.get(type)?.refs ?? [];
}

/** Criteria the player still needs, out of `list`. */
export function pending(player, list) {
  const rec = recordOf(player);
  return list.filter((r) => !rec.isDone(r.adv.id) && !rec.hasCriterion(r.adv.id, r.name));
}

/** True if the player still needs this criterion. */
export function needs(player, ref) {
  const rec = recordOf(player);
  return !rec.isDone(ref.adv.id) && !rec.hasCriterion(ref.adv.id, ref.name);
}

/**
 * Records one occurrence of a criterion's condition. Criteria with `count`
 * need that many occurrences (kept in the player's record) before they complete.
 * @param {import("@minecraft/server").Player} player
 * @param {CriterionRef} ref
 * @param {number} [amount]
 */
export function hit(player, ref, amount = 1) {
  if (!needs(player, ref)) return false;
  const blocked = blockedReason(player, ref.adv);
  if (blocked) {
    debugThrottled(`blocked:${player.id}:${ref.adv.id}:${ref.name}`, blocked, () => `${player.name}: ${ref.adv.id} [${ref.name}] (${ref.def.trigger}) matched but no progress: ${blocked}`, 60000);
    return false;
  }
  const need = Number(ref.def.count) || 1;
  if (need > 1) {
    const rec = recordOf(player);
    const key = `n:${ref.adv.id}#${ref.name}`;
    const value = rec.addState(key, amount);
    if (isDebug()) log.debug(`${player.name}: ${ref.adv.id} [${ref.name}] (${ref.def.trigger}) ${Math.min(value, need)}/${need}`);
    if (value < need) return false;
    rec.setState(key, undefined);
  }
  const done = awardCriterion(player, ref.adv.id, ref.name);
  if (done && isDebug()) log.debug(`${player.name}: ${ref.adv.id} [${ref.name}] done (${ref.def.trigger})`);
  return done;
}

/** Current count towards a counted criterion. */
export function countOf(player, ref) {
  return Number(recordOf(player).getState(`n:${ref.adv.id}#${ref.name}`, 0)) || 0;
}
