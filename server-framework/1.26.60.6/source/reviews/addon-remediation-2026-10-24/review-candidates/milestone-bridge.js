/**
 * World Border — Economy Milestone Bridge Producer (#6 Bounced Back)
 * Emits economy:border_repulsed server scriptevent after verified safe repulsion.
 */

/**
 * Emits a validated safe border repulsion event for Economy Milestone #6.
 * Called strictly AFTER successful validated safe teleportation in coordinator helper.
 *
 * @param {import("@minecraft/server").Player} player
 * @param {{ x: number, y: number, z: number }} from
 * @param {{ x: number, y: number, z: number }} to
 * @param {{ center?: { x: number, z: number }, cx?: number, cz?: number, halfSize?: number, dimension?: string }} geometry
 */
export function emitBorderRepelled(player, from, to, geometry) {
  if (!player || !player.isValid()) return;
  if (!from || !to || !geometry) return;

  const dimension = player.dimension;
  if (!dimension) return;

  const dimId = dimension.id;
  const isOverworld = dimId === "minecraft:overworld" || dimId === "overworld";
  const isNether = dimId === "minecraft:nether" || dimId === "nether";
  if (!isOverworld && !isNether) return;

  const cx = geometry.center?.x ?? geometry.cx ?? 0;
  const cz = geometry.center?.z ?? geometry.cz ?? 0;
  const expectedHalf = geometry.halfSize ?? (isOverworld ? 1024 : 512);

  const payload = {
    version: 1,
    player: player.id,
    playerName: player.name,
    from: {
      x: Math.round(from.x),
      y: Math.round(from.y),
      z: Math.round(from.z),
    },
    to: {
      x: Math.round(to.x),
      y: Math.round(to.y),
      z: Math.round(to.z),
    },
    center: {
      x: Math.round(cx),
      z: Math.round(cz),
    },
    halfSize: expectedHalf,
    dimension: dimId,
    success: true,
    timestamp: Date.now(),
  };

  try {
    dimension.runCommand(
      "scriptevent economy:border_repulsed " + JSON.stringify(payload)
    );
  } catch {
    // Non-blocking
  }
}
