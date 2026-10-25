/**
 * Central Bank & Player Economy — External Vendor Milestone Bridges
 * Connects LandClaim (Milestone #4 Homestead / staking_your_claim)
 * and WorldBorder (Milestone #6 Bounced Back / bounced_back)
 * via strict server-origin scriptevent hooks.
 */

import type { Player } from "@minecraft/server";
import type { EconomyPlatform } from "./types.js";
import type { ServerMilestonesCompanion } from "./advancements.js";

interface BorderRepelledPayload {
  version: number;
  player: string;
  playerName?: string;
  from: { x: number; y: number; z: number };
  to: { x: number; y: number; z: number };
  center: { x: number; z: number };
  halfSize: number;
  dimension: string;
  success: boolean;
  timestamp: number;
}

interface HomesteadSleepPayload {
  version: number;
  player: string;
  ownerName?: string;
  owner?: string;
  bedLocation: { x: number; y: number; z: number };
  dimension: string;
  timestamp: number;
}

export function installVendorMilestoneBridges(
  platform: EconomyPlatform,
  companion: ServerMilestonesCompanion
): void {
  companion.registerExternalHook("loud_and_clear", "economy:voice_linked", (player, raw) => {
    const data = raw as { version?: number; player?: string; status?: string } | null;
    return Boolean(player.isValid && data?.version === 1 && data.player === player.id && data.status === "verified" && player.getDynamicProperty("vcmc:account_linked") === true);
  });

  // Milestone #4: Homestead (staking_your_claim) — Sleep in own claim bed >200m from bank centroid inside OW border
  companion.registerExternalHook(
    "staking_your_claim",
    "economy:homestead_sleep",
    (player: Player, eventData: unknown): boolean => {
      try {
        if (!player || !player.isValid) return false;
        if (player.isSleeping !== true) return false;

        const data = eventData as HomesteadSleepPayload;
        if (!data || typeof data !== "object") return false;
        if (data.version !== 1) return false;
        if (data.player !== player.id) return false;

        const owner = data.ownerName ?? data.owner;
        if (owner !== player.name) return false;

        // Canonical dimension check (no fuzzy includes)
        if (player.dimension?.id !== "minecraft:overworld") return false;
        if (data.dimension !== "minecraft:overworld") return false;

        // Timestamp freshness check: <= 10000ms old and not in the future
        if (typeof data.timestamp !== "number" || !Number.isFinite(data.timestamp)) return false;
        const now = Date.now();
        if (data.timestamp > now || now - data.timestamp > 10000) return false;

        // Centroid coordinates MUST be finite and explicitly configured; no default 0 or centroid fallback
        const bankState = platform?.bank?.getState?.() as any;
        if (!bankState) return false;
        const cx = bankState.cx;
        const cz = bankState.cz;
        if (typeof cx !== "number" || typeof cz !== "number" || !Number.isFinite(cx) || !Number.isFinite(cz)) {
          return false;
        }

        const bed = data.bedLocation;
        if (!bed || typeof bed.x !== "number" || typeof bed.y !== "number" || typeof bed.z !== "number" ||
            !Number.isFinite(bed.x) || !Number.isFinite(bed.y) || !Number.isFinite(bed.z)) {
          return false;
        }

        const pLoc = player.location;
        if (!pLoc || typeof pLoc.x !== "number" || typeof pLoc.y !== "number" || typeof pLoc.z !== "number" ||
            !Number.isFinite(pLoc.x) || !Number.isFinite(pLoc.y) || !Number.isFinite(pLoc.z)) {
          return false;
        }

        // Player must be within 3 blocks of the bed
        const distToBedSq = (pLoc.x - bed.x) ** 2 + (pLoc.y - bed.y) ** 2 + (pLoc.z - bed.z) ** 2;
        if (distToBedSq > 9) return false;

        // Bed inside Overworld border (halfSize 1024 from centroid cx, cz)
        const bedDx = Math.abs(bed.x - cx);
        const bedDz = Math.abs(bed.z - cz);
        if (bedDx >= 1024 || bedDz >= 1024) return false;

        // Player inside Overworld border
        const playerDx = Math.abs(pLoc.x - cx);
        const playerDz = Math.abs(pLoc.z - cz);
        if (playerDx >= 1024 || playerDz >= 1024) return false;

        // Distance from bank centroid must be > 200m
        const distSq = (bed.x - cx) ** 2 + (bed.z - cz) ** 2;
        if (distSq <= 200 * 200) return false;

        return true;
      } catch {
        return false;
      }
    }
  );

  // Milestone #6: Bounced Back (bounced_back) — Verified safe world border repulsion from outside to inside
  companion.registerExternalHook(
    "bounced_back",
    "economy:border_repulsed",
    (player: Player, eventData: unknown): boolean => {
      try {
        if (!player || !player.isValid) return false;

        const data = eventData as BorderRepelledPayload;
        if (!data || typeof data !== "object") return false;
        if (data.version !== 1) return false;
        if (data.player !== player.id) return false;
        if (data.success !== true) return false;

        const dimId = player.dimension?.id;
        const isOverworld = dimId === "minecraft:overworld";
        const isNether = dimId === "minecraft:nether";
        if (!isOverworld && !isNether) return false;

        // Canonical exact match dimension check
        if (data.dimension !== dimId) return false;

        // Timestamp freshness check: <= 10000ms old and not in the future
        if (typeof data.timestamp !== "number" || !Number.isFinite(data.timestamp)) return false;
        const now = Date.now();
        if (data.timestamp > now || now - data.timestamp > 10000) return false;

        // Centroid coordinates MUST be finite and explicitly configured; no default 0 or centroid fallback
        const bankState = platform?.bank?.getState?.() as any;
        if (!bankState) return false;
        const cx = bankState.cx;
        const cz = bankState.cz;
        if (typeof cx !== "number" || typeof cz !== "number" || !Number.isFinite(cx) || !Number.isFinite(cz)) {
          return false;
        }

        // Nether uses Math.floor(cx / 8) and Math.floor(cz / 8) with half 512; Overworld uses (cx, cz) with half 1024
        const expectedCenterX = isOverworld ? cx : Math.floor(cx / 8);
        const expectedCenterZ = isOverworld ? cz : Math.floor(cz / 8);
        const expectedHalf = isOverworld ? 1024 : 512;

        if (!data.center || typeof data.center.x !== "number" || typeof data.center.z !== "number" ||
            !Number.isFinite(data.center.x) || !Number.isFinite(data.center.z)) {
          return false;
        }
        // Exact center coordinates; no rounding
        if (data.center.x !== expectedCenterX || data.center.z !== expectedCenterZ) {
          return false;
        }

        // Exact halfSize match
        if (typeof data.halfSize !== "number" || !Number.isFinite(data.halfSize)) return false;
        if (data.halfSize !== expectedHalf) return false;

        const from = data.from;
        const to = data.to;
        if (!from || !to) return false;
        if (typeof from.x !== "number" || typeof from.y !== "number" || typeof from.z !== "number" ||
            !Number.isFinite(from.x) || !Number.isFinite(from.y) || !Number.isFinite(from.z)) {
          return false;
        }
        if (typeof to.x !== "number" || typeof to.y !== "number" || typeof to.z !== "number" ||
            !Number.isFinite(to.x) || !Number.isFinite(to.y) || !Number.isFinite(to.z)) {
          return false;
        }

        const pLoc = player.location;
        if (!pLoc || typeof pLoc.x !== "number" || typeof pLoc.y !== "number" || typeof pLoc.z !== "number" ||
            !Number.isFinite(pLoc.x) || !Number.isFinite(pLoc.y) || !Number.isFinite(pLoc.z)) {
          return false;
        }

        // Must be repelled from outside (> extent) to inside safe boundary (< extent)
        const fromDx = Math.abs(from.x - expectedCenterX);
        const fromDz = Math.abs(from.z - expectedCenterZ);
        const wasOutside = fromDx > expectedHalf || fromDz > expectedHalf;
        if (!wasOutside) return false;

        const toDx = Math.abs(to.x - expectedCenterX);
        const toDz = Math.abs(to.z - expectedCenterZ);
        const isToInside = toDx < expectedHalf && toDz < expectedHalf;
        if (!isToInside) return false;

        // Current player position must also be safely inside (< extent)
        const playerDx = Math.abs(pLoc.x - expectedCenterX);
        const playerDz = Math.abs(pLoc.z - expectedCenterZ);
        const isPlayerInside = playerDx < expectedHalf && playerDz < expectedHalf;
        if (!isPlayerInside) return false;

        return true;
      } catch {
        return false;
      }
    }
  );
}
