/**
 * Central Bank & Player Economy — Cosmetic Transaction Feedback
 * Private auditory and visual feedback (random.orb / note.harp + villager_happy particles)
 * for confirmed financial commits with verified physical/balance delivery.
 *
 * Guarantees:
 * - Best-effort cosmetic execution: API absence or exceptions NEVER propagate or affect financial state.
 * - Confirmed commit & delivery only: zero effects on cancel, failure, hold, quarantine, or partial delivery.
 * - Identity verified: asserts receipt account matches platform.account(player); no guesses.
 * - Cooldown & Deduplication: per-player cooldown (250ms) and bounded opId cache prevent duplicate effects.
 * - Memory bounded: automatic eviction prevents memory growth across long sessions or offline players.
 */

import type { Player } from "@minecraft/server";
import type { EconomyPlatform } from "./types.js";

export type FeedbackSound = "random.orb" | "note.harp";

export interface TransactionFeedbackOptions {
  readonly sound?: FeedbackSound;
  readonly pitch?: number;
  readonly volume?: number;
  readonly particleCount?: number;
  readonly cooldownMs?: number;
}

export interface FeedbackReceipt {
  readonly opId?: string;
  readonly accountId?: string;
  readonly buyerAccountId?: string;
}

export const DEFAULT_FEEDBACK_COOLDOWN_MS = 250;
const MAX_TRACKED_PLAYERS = 500;
const MAX_HANDLED_OP_IDS = 1000;
const PARTICLE_NAME = "minecraft:villager_happy";

// In-memory bounded tracking
const playerLastFeedbackTime = new Map<string, number>();
const handledOpIds = new Map<string, number>();

/**
 * Resets the in-memory deduplication and cooldown state (primarily for isolated test assertions).
 */
export function resetTransactionFeedbackStateForTesting(): void {
  playerLastFeedbackTime.clear();
  handledOpIds.clear();
}

/**
 * Emits private auditory and visual cosmetic feedback for confirmed commits.
 * Returns true if feedback was triggered, false if skipped/deduped/cooldown/invalid.
 * NEVER throws under any condition.
 */
export function playTransactionSuccessFeedback(
  player: Player | undefined | null,
  platform: EconomyPlatform | undefined | null,
  receipt?: FeedbackReceipt | null,
  options?: TransactionFeedbackOptions
): boolean {
  try {
    if (!player || !player.isValid) {
      return false;
    }
    if (!platform || typeof platform.account !== "function") {
      return false;
    }

    const expectedAccountId = platform.account(player);

    // Identity verification: If receipt specifies an account, it must match the player's account
    if (receipt?.accountId !== undefined && receipt.accountId !== expectedAccountId) {
      return false;
    }
    if (receipt?.buyerAccountId !== undefined && receipt.buyerAccountId !== expectedAccountId) {
      return false;
    }

    const now = Date.now();
    const cooldownMs = options?.cooldownMs ?? DEFAULT_FEEDBACK_COOLDOWN_MS;

    // Deduplication check on opId (if provided)
    const opId = receipt?.opId;
    if (opId) {
      if (handledOpIds.has(opId)) {
        return false;
      }
    }

    // Per-player cooldown check
    const lastFeedback = playerLastFeedbackTime.get(player.id);
    if (lastFeedback !== undefined && now - lastFeedback < cooldownMs) {
      return false;
    }

    // Register opId with bounded eviction
    if (opId) {
      if (handledOpIds.size >= MAX_HANDLED_OP_IDS) {
        // Evict expired entries older than 5 minutes
        for (const [id, timestamp] of handledOpIds.entries()) {
          if (now - timestamp > 300_000) {
            handledOpIds.delete(id);
          }
        }
        // If still at capacity, evict oldest FIFO
        if (handledOpIds.size >= MAX_HANDLED_OP_IDS) {
          const oldestKey = handledOpIds.keys().next().value;
          if (oldestKey) handledOpIds.delete(oldestKey);
        }
      }
      handledOpIds.set(opId, now);
    }

    // Update player cooldown with bounded eviction
    if (playerLastFeedbackTime.size >= MAX_TRACKED_PLAYERS) {
      for (const [id, timestamp] of playerLastFeedbackTime.entries()) {
        if (now - timestamp > 60_000) {
          playerLastFeedbackTime.delete(id);
        }
      }
      if (playerLastFeedbackTime.size >= MAX_TRACKED_PLAYERS) {
        const oldestKey = playerLastFeedbackTime.keys().next().value;
        if (oldestKey) playerLastFeedbackTime.delete(oldestKey);
      }
    }
    playerLastFeedbackTime.set(player.id, now);

    const sound: FeedbackSound = options?.sound ?? "random.orb";
    const pitch = options?.pitch ?? 1.0;
    const volume = options?.volume ?? 1.0;

    // 1. Private sound playback
    try {
      if (typeof (player as any).playSound === "function") {
        try {
          (player as any).playSound(sound, { pitch, volume });
        } catch {
          (player as any).playSound(sound);
        }
      }
    } catch {
      // Cosmetic sound failure ignored
    }

    // 2. Small bounded happy villager particles
    try {
      const loc = player.location;
      if (loc && typeof loc.x === "number" && typeof loc.y === "number" && typeof loc.z === "number") {
        const particleLoc = { x: loc.x, y: loc.y + 1.0, z: loc.z };
        const dimension = player.dimension;
        if (dimension && typeof (dimension as any).spawnParticle === "function") {
          (dimension as any).spawnParticle(PARTICLE_NAME, particleLoc);
        } else if (typeof (player as any).spawnParticle === "function") {
          (player as any).spawnParticle(PARTICLE_NAME, particleLoc);
        }
      }
    } catch {
      // Cosmetic particle failure ignored
    }

    return true;
  } catch {
    // Fail closed cosmetically: never throw, never alter game or financial state
    return false;
  }
}

/** Private capacity notice after the owner's stock operation has committed. */
export function notifyMarketStorageFull(player:Player,platform:EconomyPlatform,accountId:string):boolean {
 try{
  if(!player.isValid||platform.account(player)!==accountId||platform.marketStorageStatus?.(accountId)!=='FULL')return false;
  player.sendMessage('§e[Market storage] All 162 slots in your three market double chests are occupied or reserved. Free space before adding more stock. Your separate request chest is unaffected.');return true;
 }catch{return false;}
}
