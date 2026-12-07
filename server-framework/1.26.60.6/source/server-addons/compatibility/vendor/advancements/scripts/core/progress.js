import { isMapSurveyor } from "./map-surveyor.js";
/**
 * Progress engine: criteria, completion, revocation and completion listeners.
 *
 * An advancement is complete when every requirement group (Java's CNF
 * "requirements") has at least one completed criterion.
 */
import { GameMode, world } from "@minecraft/server";
import { getAdvancement, isTabOpen, isTabEnabled } from "./registry.js";
import { getRecord, recordOf } from "./store.js";
import { getSetting } from "./settings.js";
import { log, guard } from "./log.js";

/**
 * @typedef {object} CompletionEvent
 * @property {import("@minecraft/server").Player | undefined} player  online player (undefined for offline grants)
 * @property {import("./store.js").PlayerRecord} record
 * @property {import("./registry.js").Advancement} advancement
 * @property {"criteria" | "command" | "api"} source
 */

/** @type {((e: CompletionEvent) => void)[]} */
const completionListeners = [];
/** @type {((e: { player: import("@minecraft/server").Player, record: any, advancement: any, criterion: string }) => void)[]} */
const criterionListeners = [];
/** @type {((e: { playerId: string, advancementId: string }) => void)[]} */
const revokeListeners = [];

export function onComplete(fn) {
  completionListeners.push(fn);
}
export function onCriterion(fn) {
  criterionListeners.push(fn);
}
export function onRevoke(fn) {
  revokeListeners.push(fn);
}

/** Why the player can't make progress on `adv` right now, or undefined if they can. */
export function blockedReason(player, adv) {
  if (isMapSurveyor(player)) return "map surveyor";
  const record = recordOf(player);
  if (!record.available) return "saved advancement progress is unavailable";
  if (!isTabOpen(adv.tab, record)) return isTabEnabled(adv.tab) ? `tab ${adv.tab} is locked for them (unlockedBy)` : `tab ${adv.tab} is switched off`;
  if (!getSetting("creativeProgress")) {
    try {
      if (player.getGameMode() === GameMode.Creative) return "they're in Creative and Creative progress is off";
    } catch {
      // Unknown game mode: allow.
    }
  }
  return undefined;
}

/** Whether the player can currently make progress (world settings, tab unlocked for them). */
export function canProgress(player, adv) {
  return blockedReason(player, adv) === undefined;
}

/** @returns {{ done: number, total: number }} requirement groups satisfied, out of those needed */
export function progressOf(record, adv) {
  const total = adv.required;
  if (record.isDone(adv.id)) return { done: total, total };
  const have = record.criteriaOf(adv.id);
  let done = 0;
  for (const group of adv.requirements) if (group.some((c) => have.has(c))) done++;
  return { done: Math.min(done, total), total };
}

function requirementsMet(record, adv) {
  const p = progressOf(record, adv);
  return p.done >= p.total;
}

function finish(player, record, adv, source) {
  if (!record.setDone(adv.id)) return false;
  log.debug(`${record.name} completed ${adv.id} (${source})`);
  for (const fn of completionListeners) guard(`completion listener for ${adv.id}`, () => fn({ player, record, advancement: adv, source }));
  return true;
}

/**
 * Marks one criterion of an advancement complete for an online player, and
 * completes the advancement when its requirements are met.
 * @param {import("@minecraft/server").Player} player
 * @param {string} advId
 * @param {string} criterion
 * @returns {boolean} true if this changed anything
 */
export function awardCriterion(player, advId, criterion) {
  const adv = getAdvancement(advId);
  if (!adv) {
    log.debug(`awardCriterion: unknown advancement ${advId}`);
    return false;
  }
  if (!adv.criteria[criterion]) {
    log.warn(`awardCriterion: ${advId} has no criterion "${criterion}"`);
    return false;
  }
  if (!player?.isValid || isMapSurveyor(player)) return false;
  const record = recordOf(player);
  if (record.isDone(advId) || record.hasCriterion(advId, criterion)) return false;
  if (!canProgress(player, adv)) return false;
  if (!record.addCriterion(advId, criterion)) return false;
  for (const fn of criterionListeners) guard(`criterion listener for ${advId}`, () => fn({ player, record, advancement: adv, criterion }));
  if (requirementsMet(record, adv)) finish(player, record, adv, "criteria");
  return true;
}

/** Quick check used by triggers to skip work for finished advancements. */
export function isDone(player, advId) {
  if (isMapSurveyor(player)) return false;
  return recordOf(player).isDone(advId);
}

export function hasCriterion(player, advId, criterion) {
  if (isMapSurveyor(player)) return false;
  return recordOf(player).hasCriterion(advId, criterion);
}

/**
 * Grants an advancement outright (all criteria), ignoring world settings.
 * @param {import("@minecraft/server").Player | string} target player or player id
 * @param {string} advId
 * @param {"command" | "api"} [source]
 */
export function grant(target, advId, source = "api") {
  const adv = getAdvancement(advId);
  if (!adv) return false;
  const player = typeof target === "string" ? undefined : target;
  if (isMapSurveyor(player) || (!player && world.getAllPlayers().some(p => p.id === target && isMapSurveyor(p)))) return false;
  const record = player ? recordOf(player) : getRecord(target);
  if (!record.available || record.isDone(advId)) return false;
  for (const c of adv.criterionOrder) record.addCriterion(advId, c);
  return finish(player, record, adv, source);
}

/**
 * Removes an advancement and its criterion progress.
 * @param {import("@minecraft/server").Player | string} target
 */
export function revoke(target, advId) {
  const id = typeof target === "string" ? target : target.id;
  const record = getRecord(id);
  const changed = record.reset(advId);
  if (changed) for (const fn of revokeListeners) guard("revoke listener", () => fn({ playerId: id, advancementId: advId }));
  return changed;
}

/** Removes one criterion (e.g. when an admin revokes a single biome). */
export function revokeCriterion(target, advId, criterion) {
  const id = typeof target === "string" ? target : target.id;
  const record = getRecord(id);
  if (!record.available) return false;
  if (record.isDone(advId)) record.done.delete(advId);
  return record.removeCriterion(advId, criterion);
}
