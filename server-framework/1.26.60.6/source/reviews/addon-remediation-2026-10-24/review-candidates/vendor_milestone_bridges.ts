/**
 * Central Bank & Player Economy — External Vendor Milestone Bridges
 * Connects LandClaim (Milestone #4 Homestead) and WorldBorder (Milestone #6 Bounced Back)
 * via strict server-origin scriptevent hooks.
 */

import type { EconomyPlatform } from "./types.js";
import type { ServerMilestonesCompanion } from "./advancements.js";

interface BorderRepelledPayload {
  version: number;
  player: string;
  playerName?: string;
  from: { x: number; y: number; z: number };
  to: { x: number; y: number; z: number };
  center: { x: number; z: number };
  halfSize?: number;
  dimension: string;
  success: boolean;
  timestamp?: number;
}

interface HomesteadSleepPayload {
  version: number;
  player: string;
  ownerName?: string;
  bedLocation: { x: number; y: number; z: number };
  dimension?: string;
  timestamp?: number;
}

export function installVendorMilestoneBridges(
  platform: EconomyPlatform,
  companion: ServerMilestonesCompanion
): void {
  // Milestone #4: Homestead — Sleep in own claim bed >200m from bank centroid inside OW border
  companion.registerExternalHook(4, "economy:homestead_sleep", (player, rawData) => {
    try {
      const data = rawData as HomesteadSleepPayload;
      if (!data || data.version !== 1) return false;
      if (data.player !== player.id) return false;
      if (data.ownerName && data.ownerName !== player.name) return false;

      const dimId = player.dimension.id;
      if (dimId !== "minecraft:overworld" && dimId !== "overworld") return false;
      if (data.dimension && !data.dimension.includes("overworld")) return false;

      const bankState = platform.bank.getState();
      const cx = (bankState as any).cx ?? (bankState as any).centroidX ?? 0;
      const cz = (bankState as any).cz ?? (bankState as any).centroidZ ?? 0;

      const bed = data.bedLocation;
      if (!bed || typeof bed.x !== "number" || typeof bed.z !== "number") return false;

      // Inside Overworld border (half 1024 from centroid)
      const bedDx = Math.abs(bed.x - cx);
      const bedDz = Math.abs(bed.z - cz);
      if (bedDx >= 1024 || bedDz >= 1024) return false;

      const playerDx = Math.abs(player.location.x - cx);
      const playerDz = Math.abs(player.location.z - cz);
      if (playerDx >= 1024 || playerDz >= 1024) return false;

      // Distance from bank centroid must be > 200m
      const distSq = (bed.x - cx) ** 2 + (bed.z - cz) ** 2;
      if (distSq <= 200 * 200) return false;

      return true;
    } catch {
      return false;
    }
  });

  // Milestone #6: Bounced Back — Verified safe world border repulsion from outside to inside
  companion.registerExternalHook(6, "economy:border_repulsed", (player, rawData) => {
    try {
      const data = rawData as BorderRepelledPayload;
      if (!data || data.version !== 1) return false;
      if (data.player !== player.id) return false;
      if (!data.success) return false;

      const dimId = player.dimension.id;
      const isOverworld = dimId === "minecraft:overworld" || dimId === "overworld";
      const isNether = dimId === "minecraft:nether" || dimId === "nether";
      if (!isOverworld && !isNether) return false;

      const payloadDim = data.dimension ?? "";
      if (isOverworld && !payloadDim.includes("overworld")) return false;
      if (isNether && !payloadDim.includes("nether")) return false;

      const bankState = platform.bank.getState();
      const cx = (bankState as any).cx ?? (bankState as any).centroidX ?? 0;
      const cz = (bankState as any).cz ?? (bankState as any).centroidZ ?? 0;

      if (!data.center || typeof data.center.x !== "number" || typeof data.center.z !== "number") return false;
      if (Math.round(data.center.x) !== Math.round(cx) || Math.round(data.center.z) !== Math.round(cz)) {
        return false;
      }

      const expectedHalf = isOverworld ? 1024 : 512;

      const from = data.from;
      const to = data.to;
      if (!from || !to) return false;
      if (typeof from.x !== "number" || typeof from.z !== "number") return false;
      if (typeof to.x !== "number" || typeof to.z !== "number") return false;

      // Must be from outside to inside
      const fromDx = Math.abs(from.x - cx);
      const fromDz = Math.abs(from.z - cz);
      const wasOutside = fromDx >= expectedHalf || fromDz >= expectedHalf;
      if (!wasOutside) return false;

      const toDx = Math.abs(to.x - cx);
      const toDz = Math.abs(to.z - cz);
      const isToInside = toDx < expectedHalf && toDz < expectedHalf;
      if (!isToInside) return false;

      // Current player position must also be safely inside
      const playerDx = Math.abs(player.location.x - cx);
      const playerDz = Math.abs(player.location.z - cz);
      const isPlayerInside = playerDx < expectedHalf && playerDz < expectedHalf;
      if (!isPlayerInside) return false;

      return true;
    } catch {
      return false;
    }
  });
}
