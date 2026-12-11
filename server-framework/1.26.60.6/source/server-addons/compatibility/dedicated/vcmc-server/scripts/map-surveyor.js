// The surveyor actor gets its own native-ID-bound tag immediately after spawn.
// A player already gone (spawned and disconnected in one tick) throws on every read.
export function isMapSurveyor(player) {
  return player?.isValid !== false && player?.name === 'TownMapSurveyor' && player.hasTag('economy:map_surveyor:' + player.id);
}
export function isGameplayPlayer(player) { return !isMapSurveyor(player); }

const connectedSurveyors = new Set();
export function ignoreSurveySpawn(player) {
  if (!isMapSurveyor(player)) return false;
  connectedSurveyors.add(player.id);
  return true;
}
export function ignoreSurveyLeave(playerId) {
  return connectedSurveyors.delete(playerId);
}
export function voicePlayers(world) {
  return world.getPlayers().filter(isGameplayPlayer);
}
