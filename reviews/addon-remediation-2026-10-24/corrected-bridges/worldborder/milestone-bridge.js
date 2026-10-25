/**
 * World Border — Economy Milestone Bridge Producer (#6 Bounced Back)
 * Emits economy:border_repulsed server scriptevent after verified safe repulsion.
 */

import { system } from "@minecraft/server";

/**
 * Emits a validated safe border repulsion event for Economy Milestone #6.
 * Called strictly AFTER successful validated safe teleportation in coordinator helper.
 *
 * @param {import("@minecraft/server").Player} player
 * @param {{ x: number, y: number, z: number }} from
 * @param {{ x: number, y: number, z: number }} to
 * @param {{ centerX?: number, centerZ?: number, size?: number, center?: { x: number, z: number }, cx?: number, cz?: number, halfSize?: number, dimension?: string }} geometry
 */
export function emitBorderRepelled(player, from, to, geometry) {
  if (!player || !player.isValid) return;
  if (!from || !to || !geometry) return;

  const dimension = player.dimension;
  if (!dimension) return;

  const dimId = dimension.id;
  const isOverworld = dimId === "minecraft:overworld" || dimId === "overworld";
  const isNether = dimId === "minecraft:nether" || dimId === "nether";
  if (!isOverworld && !isNether) return;
  const canonicalDim = isOverworld ? "minecraft:overworld" : "minecraft:nether";

  const cx = geometry.centerX ?? geometry.center?.x ?? geometry.cx;
  const cz = geometry.centerZ ?? geometry.center?.z ?? geometry.cz;
  const halfSize = geometry.size ?? geometry.halfSize ?? (isOverworld ? 1024 : 512);

  if (typeof cx !== "number" || typeof cz !== "number" || typeof halfSize !== "number") return;
  if (!Number.isFinite(cx) || !Number.isFinite(cz) || !Number.isFinite(halfSize)) return;

  if (
    typeof from.x !== "number" || typeof from.y !== "number" || typeof from.z !== "number" ||
    !Number.isFinite(from.x) || !Number.isFinite(from.y) || !Number.isFinite(from.z)
  ) {
    return;
  }

  if (
    typeof to.x !== "number" || typeof to.y !== "number" || typeof to.z !== "number" ||
    !Number.isFinite(to.x) || !Number.isFinite(to.y) || !Number.isFinite(to.z)
  ) {
    return;
  }

  const loc = player.location;
  if (
    !loc || typeof loc.x !== "number" || typeof loc.y !== "number" || typeof loc.z !== "number" ||
    !Number.isFinite(loc.x) || !Number.isFinite(loc.y) || !Number.isFinite(loc.z)
  ) {
    return;
  }

  // Verify player arrived at destination (player.current ~ to within 2 blocks)
  const distSq = (loc.x - to.x) ** 2 + (loc.y - to.y) ** 2 + (loc.z - to.z) ** 2;
  if (distSq > 4) return;

  // Safe in-bounds checks: 'to' and player current location must be strictly inside border (< halfSize)
  const toDx = Math.abs(to.x - cx);
  const toDz = Math.abs(to.z - cz);
  if (toDx >= halfSize || toDz >= halfSize) return;

  const playerDx = Math.abs(loc.x - cx);
  const playerDz = Math.abs(loc.z - cz);
  if (playerDx >= halfSize || playerDz >= halfSize) return;

  // 'from' position must have been outside border (> halfSize)
  const fromDx = Math.abs(from.x - cx);
  const fromDz = Math.abs(from.z - cz);
  if (fromDx <= halfSize && fromDz <= halfSize) return;

  const payload = {
    version: 1,
    player: player.id,
    playerName: player.name,
    from: {
      x: from.x,
      y: from.y,
      z: from.z,
    },
    to: {
      x: to.x,
      y: to.y,
      z: to.z,
    },
    center: {
      x: cx,
      z: cz,
    },
    halfSize: halfSize,
    dimension: canonicalDim,
    success: true,
    timestamp: Date.now(),
  };

  try {
    system.sendScriptEvent(
      "economy:border_repulsed",
      JSON.stringify(payload)
    );
  } catch {
    // Non-blocking
  }
}
