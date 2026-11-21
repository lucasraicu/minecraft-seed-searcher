/**
 * Console logging with a consistent prefix. Debug output is gated by the
 * admin "debug" setting so normal worlds stay quiet, and goes to the content log,
 * admins' chat (Realms have no content log to read) or both ("debugOutput").
 */
import { CommandPermissionLevel, system, world } from "@minecraft/server";

let debugEnabled = false;
let debugToConsole = true;
let debugToChat = false;

/** @param {boolean} enabled @param {"console" | "chat" | "both"} [output] */
export function setDebug(enabled, output = "console") {
  debugEnabled = !!enabled;
  debugToConsole = output !== "chat";
  debugToChat = output !== "console";
}

export function isDebug() {
  return debugEnabled;
}

export const log = {
  info: (...args) => console.log("[BA]", ...args),
  warn: (...args) => console.warn("[BA]", ...args),
  error: (...args) => console.error("[BA]", ...args),
  debug: (...args) => {
    if (debugEnabled) sayDebug(args);
  },
};

const lastSaid = new Map();
/**
 * Debug output at most once per `ms` for the same `key` (or sooner when `state`
 * changes), for checks that run every second or two.
 */
export function debugThrottled(key, state, message, ms = 10000) {
  if (!debugEnabled) return;
  const now = Date.now();
  const last = lastSaid.get(key);
  if (last && last.state === state && now - last.at < ms) return;
  lastSaid.set(key, { state, at: now });
  sayDebug([typeof message === "function" ? message() : message]);
}

function sayDebug(args) {
  if (debugToConsole) console.log("[BA:debug]", ...args);
  if (!debugToChat) return;
  const line = `§7[BA:debug] ${args.map((a) => (typeof a === "string" ? a : a instanceof Error ? a.message : JSON.stringify(a))).join(" ")}`;
  // Deferred: debug output can come from read-only before-events.
  system.run(() => {
    for (const player of world.getAllPlayers()) {
      try {
        if (player.commandPermissionLevel >= CommandPermissionLevel.GameDirectors) player.sendMessage(line);
      } catch {}
    }
  });
}

/** Runs fn and logs (instead of throwing) any error, tagged with `where`. */
export function guard(where, fn) {
  try {
    return fn();
  } catch (e) {
    log.error(`${where}: ${e}${e?.stack ? "\n" + e.stack : ""}`);
    return undefined;
  }
}
