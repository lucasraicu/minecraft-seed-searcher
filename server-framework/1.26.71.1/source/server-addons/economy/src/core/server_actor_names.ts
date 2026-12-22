/** Names assigned to server-owned actors. Keep this list in step with their spawn code. */
export const MAP_SURVEYOR_NAME = 'TownMapSurveyor';

const serverActorNames = new Set([MAP_SURVEYOR_NAME.toLowerCase(), 'townsetup']);

export function hasServerActorName(name?: string): boolean {
  return typeof name === 'string' && serverActorNames.has(name.trim().toLowerCase());
}
