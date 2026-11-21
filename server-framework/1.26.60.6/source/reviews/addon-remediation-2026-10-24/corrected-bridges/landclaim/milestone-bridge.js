/**
 * LandClaim — Economy Milestone Bridge Producer (#4 Homestead)
 * Tracks bed interactions, polls for confirmed player sleep state in own claim,
 * and emits economy:homestead_sleep server scriptevent.
 */

import { world, system } from "@minecraft/server";
import { ALL_DATA, getClaimAt, isStorageReady } from "./storage.js";

const MAX_CANDIDATES = 20;
const MAX_TICKS = 40;

const candidates = new Map();
let pollIntervalId = null;

function isBedBlock(typeId) {
  return typeof typeId === "string" && (typeId.endsWith("_bed") || typeId === "minecraft:bed" || typeId.includes("bed"));
}

function stopPollingIfEmpty() {
  if (candidates.size === 0 && pollIntervalId !== null) {
    system.clearRun(pollIntervalId);
    pollIntervalId = null;
  }
}

function startPollingIfNeeded() {
  if (pollIntervalId !== null) return;

  pollIntervalId = system.runInterval(() => {
    if (candidates.size === 0) {
      stopPollingIfEmpty();
      return;
    }

    if (!isStorageReady || !isStorageReady()) {
      return;
    }

    const toRemove = [];

    for (const [playerId, candidate] of candidates.entries()) {
      candidate.ticks++;

      const player = candidate.player;
      if (!player || !player.isValid) {
        toRemove.push(playerId);
        continue;
      }

      if (candidate.ticks > MAX_TICKS) {
        toRemove.push(playerId);
        continue;
      }

      if (player.dimension?.id !== "minecraft:overworld") {
        toRemove.push(playerId);
        continue;
      }

      const pLoc = player.location;
      if (!pLoc) {
        toRemove.push(playerId);
        continue;
      }

      // Clear candidate if moved away from bed (> 3 blocks)
      const distSq =
        (pLoc.x - candidate.bedLocation.x) ** 2 +
        (pLoc.y - candidate.bedLocation.y) ** 2 +
        (pLoc.z - candidate.bedLocation.z) ** 2;
      if (distSq > 9) {
        toRemove.push(playerId);
        continue;
      }

      // Check for observed sleep state
      if (player.isSleeping === true) {
        toRemove.push(playerId);

        try {
          const currentBlock = player.dimension.getBlock(candidate.bedLocation);
          if (!currentBlock || !isBedBlock(currentBlock.typeId)) {
            continue;
          }
        } catch {
          continue;
        }

        const claim = getClaimAt(
          candidate.bedLocation.x,
          candidate.bedLocation.z,
          player.dimension.id
        );
        if (!claim) {
          continue;
        }

        // Own claim check: owners only, not members
        const isOwner = claim.owner === player.name || claim.ownerId === player.id;
        if (!isOwner) {
          continue;
        }

        const payload = {
          version: 1,
          player: player.id,
          ownerName: player.name,
          bedLocation: {
            x: candidate.bedLocation.x,
            y: candidate.bedLocation.y,
            z: candidate.bedLocation.z,
          },
          dimension: player.dimension.id,
          timestamp: Date.now(),
        };

        try {
          system.sendScriptEvent(
            "economy:homestead_sleep",
            JSON.stringify(payload)
          );
        } catch {
          // Ignore dispatch failure
        }
      }
    }

    for (const id of toRemove) {
      candidates.delete(id);
    }

    stopPollingIfEmpty();
  }, 4);
}

export function installMilestoneBridge() {
  world.afterEvents.playerInteractWithBlock.subscribe((event) => {
    try {
      const block = event.block;
      const player = event.player;

      if (!player || !player.isValid) return;
      if (player.dimension?.id !== "minecraft:overworld") return;
      if (!block || !isBedBlock(block.typeId)) return;
      if (!isStorageReady || !isStorageReady()) return;

      const claim = getClaimAt(block.location.x, block.location.z, player.dimension.id);
      if (!claim) return;

      const isOwner = claim.owner === player.name || claim.ownerId === player.id;
      if (!isOwner) return;

      if (candidates.size >= MAX_CANDIDATES && !candidates.has(player.id)) {
        const oldestKey = candidates.keys().next().value;
        if (oldestKey) candidates.delete(oldestKey);
      }

      candidates.set(player.id, {
        player,
        bedLocation: { x: block.location.x, y: block.location.y, z: block.location.z },
        dimensionId: player.dimension.id,
        ticks: 0,
      });

      startPollingIfNeeded();
    } catch {
      // Ignore callback errors
    }
  });

  if (world.afterEvents?.playerLeave) {
    world.afterEvents.playerLeave.subscribe((event) => {
      if (candidates.has(event.playerId)) {
        candidates.delete(event.playerId);
        stopPollingIfEmpty();
      }
    });
  }

  if (world.afterEvents?.playerDimensionChange) {
    world.afterEvents.playerDimensionChange.subscribe((event) => {
      if (event.player?.id && candidates.has(event.player.id)) {
        candidates.delete(event.player.id);
        stopPollingIfEmpty();
      }
    });
  }
}
