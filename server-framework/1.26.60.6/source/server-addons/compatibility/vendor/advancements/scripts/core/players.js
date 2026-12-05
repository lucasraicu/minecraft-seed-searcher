import { isGameplayPlayer } from "./map-surveyor.js";
/**
 * Online players and a staggered per-player scheduler for checks that have no
 * event (biome, height, effects...). Tasks with the same interval are spread
 * over different ticks so no single tick does all the work.
 */
import { system, world } from "@minecraft/server";
import { guard } from "./log.js";

let cachedTick = -1;
let cachedPlayers = [];

/** All online players (cached for the current tick). */
export function onlinePlayers() {
  if (cachedTick !== system.currentTick) {
    cachedTick = system.currentTick;
    cachedPlayers = world.getAllPlayers().filter(isGameplayPlayer);
  }
  return cachedPlayers;
}

/** @type {{ interval: number, offset: number, name: string, fn: (p: import("@minecraft/server").Player) => void }[]} */
const tasks = [];
let started = false;

/**
 * Runs fn for every online player every `interval` ticks.
 * @param {string} name for error messages
 * @param {number} interval ticks
 * @param {(player: import("@minecraft/server").Player) => void} fn
 */
export function everyPlayer(name, interval, fn) {
  const sameInterval = tasks.filter((t) => t.interval === interval).length;
  tasks.push({ interval: Math.max(1, Math.floor(interval)), offset: (sameInterval * 7) % Math.max(1, interval), name, fn });
  if (!started) start();
}

function start() {
  started = true;
  system.runInterval(() => {
    const tick = system.currentTick;
    let players;
    for (const task of tasks) {
      if ((tick + task.offset) % task.interval !== 0) continue;
      players ??= onlinePlayers();
      for (const p of players) {
        if (!p.isValid) continue;
        guard(task.name, () => task.fn(p));
      }
    }
  }, 1);
}

/** Runs fn on the next tick, for code triggered from read-only before-events. */
export function later(fn, ticks = 0) {
  if (ticks > 0) return system.runTimeout(() => guard("deferred", fn), ticks);
  return system.run(() => guard("deferred", fn));
}
