// The surveyor actor gets its own native-ID-bound tag immediately after spawn.
// A player already gone (spawned and disconnected in one tick) throws on every read.
export function isMapSurveyor(player) {
  return player?.isValid !== false && player?.name === 'TownMapSurveyor' && player.hasTag('economy:map_surveyor:' + player.id);
}
export function isGameplayPlayer(player) { return !isMapSurveyor(player); }
