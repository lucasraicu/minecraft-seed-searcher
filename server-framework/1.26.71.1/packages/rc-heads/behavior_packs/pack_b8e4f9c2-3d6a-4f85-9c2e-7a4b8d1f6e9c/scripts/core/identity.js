/**
 * A connected player's name and id, read from the game once per session and then reused.
 *
 * Bedrock fixes both for the whole connection: `name` is the gamertag and `id` is the player's
 * persistent unique id, the key every progress record is saved and loaded under (store.js). Neither
 * can change while the player is connected, so the first successful read is the value every later
 * read would return.
 *
 * - Only a successful read of the same player object is kept, so a kept id always belongs to that
 *   player and progress is always filed under that player's own id.
 * - Entries are weakly keyed by the player object, so an object the game no longer uses is never
 *   kept alive. When a player leaves, the entry for their id and name is removed, so a rejoin reads
 *   id and name fresh and a gamertag changed between sessions is picked up on the first check.
 * - Only string names are kept, so non-player entities (no `name`) are never cached.
 */
import { world } from "@minecraft/server";

/** @type {WeakMap<object, { name: string, id: string | undefined }>} */
const known = new WeakMap();
/** Latest object seen for each kept id and name, so a departure can remove its entry. */
const byId = new Map();
const byName = new Map();

/** The player's name, read once per session. A read that throws is not kept and throws as before. */
export function sessionName(player) {
  const entry = known.get(player);
  if (entry) return entry.name;
  const name = player?.name;
  if (player && typeof name === "string") {
    known.set(player, { name, id: undefined });
    byName.set(name, player);
  }
  return name;
}

/**
 * The player's id and name, read once per session. Call it only for a player known to be online
 * (the scheduler's checked players): a read that throws is not kept and throws as before.
 * @returns {{ id: string, name: string }}
 */
export function sessionIdentity(player) {
  const entry = known.get(player);
  if (entry && entry.id !== undefined) return entry;
  const id = player.id;
  const name = entry ? entry.name : player.name;
  if (typeof id !== "string" || typeof name !== "string") return { id, name }; // unexpected shape: not kept
  const complete = { name, id };
  known.set(player, complete);
  byId.set(id, player);
  byName.set(name, player);
  return complete;
}

/** Removes the departed player's kept id and name. */
export function forgetDeparted(playerId, playerName) {
  for (const [index, key] of [[byId, playerId], [byName, playerName]]) {
    const player = index.get(key);
    if (player === undefined) continue;
    index.delete(key);
    const entry = known.get(player);
    if (!entry) continue;
    known.delete(player);
    if (entry.id !== undefined && byId.get(entry.id) === player) byId.delete(entry.id);
    if (byName.get(entry.name) === player) byName.delete(entry.name);
  }
}

/** True if this object has a kept identity (tests and diagnostics). */
export function hasSession(player) {
  return known.has(player);
}

world.afterEvents.playerLeave.subscribe(({ playerId, playerName }) => forgetDeparted(playerId, playerName));
