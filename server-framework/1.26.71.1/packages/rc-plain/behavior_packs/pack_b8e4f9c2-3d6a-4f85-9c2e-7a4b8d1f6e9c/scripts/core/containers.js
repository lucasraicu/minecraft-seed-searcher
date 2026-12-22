/**
 * Container screens a player opens (chests, furnaces, brewing stands...), for
 * triggers that need them, from blockContainerOpened/Closed. Their
 * openSource/closeSource is a ContainerAccessSource whose `entity` is the
 * player (hoppers and the like open containers too, with no entity).
 *
 * A session also ends if the player walks away (over 6 blocks), the block is
 * gone or they open another container, in case a close is missed.
 */
import { system, world } from "@minecraft/server";
import { onAfter } from "./events.js";
import { everyPlayer } from "./players.js";
import { log } from "./log.js";

const CLOSE_DISTANCE = 6;
/** A furnace changes type as it lights (furnace <-> lit_furnace): still the same block. */
const kind = (typeId) => String(typeId).replace(/^minecraft:lit_/, "minecraft:");
const openListeners = [];
const closeListeners = [];
/** player id -> { block, typeId, tick } */
const sessions = new Map();
let started = false;

/** The player behind a ContainerAccessSource, if a player opened it. */
function playerOf(source) {
  try {
    const e = source?.entity ?? source;
    return e?.typeId === "minecraft:player" ? e : undefined;
  } catch {
    return undefined;
  }
}

function close(player, session) {
  sessions.delete(player.id);
  for (const fn of closeListeners) {
    try {
      fn(player, session.block, session.typeId);
    } catch (e) {
      log.error(`container close listener: ${e}`);
    }
  }
}

function open(player, block) {
  let typeId;
  try {
    typeId = block.typeId;
  } catch {
    return;
  }
  const current = sessions.get(player.id);
  if (current) {
    const same = kind(current.typeId) === kind(typeId) && sameLocation(current.block, block);
    if (!same) close(player, current);
  }
  sessions.set(player.id, { block, typeId, tick: system.currentTick });
  for (const fn of openListeners) {
    try {
      fn(player, block, typeId);
    } catch (e) {
      log.error(`container open listener: ${e}`);
    }
  }
}

function sameLocation(a, b) {
  try {
    return a.location.x === b.location.x && a.location.y === b.location.y && a.location.z === b.location.z && a.dimension.id === b.dimension.id;
  } catch {
    return false;
  }
}

function start() {
  if (started) return;
  started = true;
  onAfter("blockContainerOpened", (ev) => {
    const player = playerOf(ev.openSource);
    if (player) open(player, ev.block);
  });
  onAfter("blockContainerClosed", (ev) => {
    const player = playerOf(ev.closeSource);
    const session = player && sessions.get(player.id);
    if (session) close(player, session);
  });
  world.afterEvents.playerLeave.subscribe(({ playerId }) => sessions.delete(playerId));
  // No close event: walking away (or the block going) ends the session.
  everyPlayer("containers", 10, (player) => {
    const session = sessions.get(player.id);
    if (!session) return;
    let gone;
    try {
      const b = session.block.dimension.getBlock(session.block.location);
      const l = session.block.location;
      const p = player.location;
      gone = !b || kind(b.typeId) !== kind(session.typeId) || player.dimension.id !== session.block.dimension.id || Math.hypot(p.x - l.x - 0.5, p.y - l.y, p.z - l.z - 0.5) > CLOSE_DISTANCE;
    } catch {
      gone = true;
    }
    if (gone) close(player, session);
  }, { when: () => sessions.size > 0 }); // no open container: every call would return at once
}

/** fn(player, block, typeId) when a player opens a container block. */
export function onContainerOpen(fn) {
  start();
  openListeners.push(fn);
}

/** fn(player, block, typeId) when that container's screen closes (or they leave it). */
export function onContainerClose(fn) {
  start();
  closeListeners.push(fn);
}

/** The container block a player has open, if any. */
export function openContainerOf(player) {
  return sessions.get(player.id);
}
