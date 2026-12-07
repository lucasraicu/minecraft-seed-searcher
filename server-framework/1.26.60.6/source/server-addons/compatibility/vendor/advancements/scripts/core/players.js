import { isGameplayPlayer } from "./map-surveyor.js";
/**
 * Online players and a staggered per-player scheduler for checks that have no
 * event (biome, height, effects...). Tasks with the same interval are spread
 * over different ticks so no single tick does all the work.
 */
import { system, world } from "@minecraft/server";
import { guard } from "./log.js";
import { inPass, setCheckedPlayers } from "./pass.js";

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
export function everyPlayer(name, interval, fn, options = {}) {
  const sameInterval = tasks.filter((t) => t.interval === interval).length;
  tasks.push({
    interval: Math.max(1, Math.floor(interval)), offset: (sameInterval * 7) % Math.max(1, interval), name, fn,
    // when(): false means fn would return without doing anything for every player (for example an
    // empty session map), so the task is skipped for this due tick.
    when: options.when,
    // shared: fn does not use its player argument, so one call per due tick does what one call per
    // player did. It still runs only when at least one valid player is online.
    shared: options.shared === true,
  });
  if (!started) start();
}

function start() {
  started = true;
  system.runInterval(() => {
    const tick = system.currentTick;
    let players;
    inPass(() => {
      for (const task of tasks) {
        if ((tick + task.offset) % task.interval !== 0) continue;
        if (task.when) {
          let due = true;
          try {
            due = task.when() !== false;
          } catch {
            due = true; // a failed gate keeps the original per-player calls
          }
          if (!due) continue;
        }
        // Validity is read once per pass: a player cannot leave while this callback runs. The checked
        // players may use their session id and name for the rest of the pass (store.js recordOf).
        if (!players) setCheckedPlayers((players = onlinePlayers().filter((p) => p.isValid)));
        if (task.shared) {
          if (players.length) guard(task.name, () => task.fn(players[0]));
          continue;
        }
        for (const p of players) guard(task.name, () => task.fn(p));
      }
    });
  }, 1);
}

/** Runs fn on the next tick, for code triggered from read-only before-events. */
export function later(fn, ticks = 0) {
  if (ticks > 0) return system.runTimeout(() => guard("deferred", fn), ticks);
  return system.run(() => guard("deferred", fn));
}
