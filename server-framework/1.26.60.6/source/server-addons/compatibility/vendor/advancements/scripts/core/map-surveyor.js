import { sessionName } from "./identity.js";
// The surveyor actor gets its own native-ID-bound tag immediately after spawn.
// A player already gone (spawned and disconnected in one tick) throws on every read.
export function isMapSurveyor(player) {
  // Same result as checking isValid first: an ordinary player or non-player entity is rejected by
  // name, and a departed player either throws on that read or fails isValid below. The name is read
  // once per session (a connected player's gamertag cannot change); the tag is always checked live,
  // because it is added just after the surveyor spawns. A departed player with a kept ordinary name
  // is still rejected, and one with the surveyor's name fails the live isValid check.
  let name;
  try { name = sessionName(player); } catch { return false; }
  if (name !== 'TownMapSurveyor') return false;
  return player.isValid !== false && player.hasTag('economy:map_surveyor:' + player.id);
}
export function isGameplayPlayer(player) { return !isMapSurveyor(player); }
