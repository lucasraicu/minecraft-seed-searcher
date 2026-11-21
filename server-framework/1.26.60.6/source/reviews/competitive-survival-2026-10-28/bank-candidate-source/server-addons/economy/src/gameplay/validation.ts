/**
 * Central Bank & Player Economy — UI Validation & Session Management
 * Strict numeric parsing, string sanitization, and session lifecycle guards.
 */

import type { Player } from "@minecraft/server";
import type { IntegerValidationResult, PlayerFormSession } from "./types.js";

/**
 * Validates integer text strictly.
 * Disallows parseInt truncation ("12abc" -> 12), decimals, negative values, and scientific notation.
 */
export function validateIntegerText(
  input: string | undefined | null,
  min: number,
  max: number,
  fieldName = "Value"
): IntegerValidationResult {
  return validateWholeNumberText(input, min, max, fieldName, false);
}

/** Signed absolute block coordinates; money and quantity parsing stays unsigned. */
export function validateCoordinateText(
  input: string | undefined | null,
  min: number,
  max: number,
  fieldName = "Coordinate"
): IntegerValidationResult {
  return validateWholeNumberText(input, min, max, fieldName, true);
}

function validateWholeNumberText(
  input: string | undefined | null, min: number, max: number,
  fieldName: string, signed: boolean
): IntegerValidationResult {
  if (input === undefined || input === null) {
    return { valid: false, error: `${fieldName} is required.` };
  }

  const trimmed = input.trim();
  if (trimmed === "") {
    return { valid: false, error: `${fieldName} cannot be empty.` };
  }

  // Coordinates allow a minus sign; amounts retain their strict unsigned syntax.
  if (!(signed ? /^(?:0|-?[1-9]\d*)$/ : /^(?:0|[1-9]\d*)$/).test(trimmed)) {
    return {
      valid: false,
      error: `${fieldName} must be a valid whole number (no decimals or non-numeric characters).`,
    };
  }

  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed)) {
    return { valid: false, error: `${fieldName} exceeds maximum supported integer range.` };
  }

  if (parsed < min) {
    return { valid: false, error: `${fieldName} must be at least ${min}.` };
  }

  if (parsed > max) {
    return { valid: false, error: `${fieldName} cannot exceed ${max}.` };
  }

  return { valid: true, value: parsed };
}

/**
 * Sanitizes user-provided display names (e.g., stall names).
 * Strips formatting codes (§), control characters, and enforces length bounds.
 */
export function sanitizeDisplayName(name: string | undefined | null, maxLength = 24): string {
  if (!name) return "";
  // Strip color/format codes (§0-§f, §k-§r) and control codes
  const stripped = name.replace(/§[0-9a-fk-or]/gi, "").replace(/[\x00-\x1F\x7F]/g, "").trim();
  return stripped.slice(0, maxLength);
}

/**
 * Manages active player form interactions to prevent overlapping dialogs,
 * stale session state, or memory leaks across disconnect/death.
 */
export class SessionManager {
  private static readonly activeSessions = new Map<string, PlayerFormSession>();
  private static readonly tokens = new Map<string, number>();
  private static nextToken = 0;
  private static readonly SESSION_TIMEOUT_MS = 60_000;

  /**
   * Attempts to acquire a form session for a player or player ID.
   * If a prior session timed out (>60s), it is automatically superseded.
   */
  public static acquire(playerOrId: Player | string, formType: string): boolean {
    const id = typeof playerOrId === "string" ? playerOrId : playerOrId?.id;
    if (!id) return false;
    const existing = this.activeSessions.get(id);
    const now = Date.now();

    if (existing) {
      if (now - existing.startedAt > this.SESSION_TIMEOUT_MS) {
        // Stale session expired, release and proceed
        this.activeSessions.delete(id);
      } else {
        return false; // Busy with active form
      }
    }

    this.activeSessions.set(id, {
      playerId: id,
      formType,
      startedAt: now,
    });
    this.tokens.set(id, ++this.nextToken);
    return true;
  }

  /**
   * Releases an active session. Must be called in finally block after form completion/cancellation.
   */
  public static release(playerOrId: Player | string): void {
    const id = typeof playerOrId === "string" ? playerOrId : playerOrId.id;
    this.activeSessions.delete(id);
    this.tokens.delete(id);
  }

  /**
   * Checks whether a player currently has an active session.
   */
  public static isBusy(player: Player): boolean {
    const existing = this.activeSessions.get(player.id);
    if (!existing) return false;
    if (Date.now() - existing.startedAt > this.SESSION_TIMEOUT_MS) {
      this.activeSessions.delete(player.id);
      this.tokens.delete(player.id);
      return false;
    }
    return true;
  }
  /** Binds delayed confirmations to the exact acquired session, including when
   * a second session starts in the same millisecond as the first one. */
  public static token(player: Player): number | undefined {
    return this.isBusy(player) ? this.tokens.get(player.id) : undefined;
  }
  public static isCurrent(player: Player, token: number | undefined): boolean {
    return token !== undefined && this.token(player) === token;
  }
}

/**
 * Checks whether the player is still valid, in the specified dimension, and within maxDistance blocks.
 */
export function isPlayerInProximity(
  player: Player,
  location: { readonly dimension?: string; readonly x: number; readonly y: number; readonly z: number },
  maxDistance = 8
): boolean {
  try {
    if (!player.isValid) return false;
    if (location.dimension && player.dimension.id !== location.dimension) return false;

    const loc = player.location;
    const dx = loc.x - location.x;
    const dy = loc.y - location.y;
    const dz = loc.z - location.z;
    const distSq = dx * dx + dy * dy + dz * dz;

    return distSq <= maxDistance * maxDistance;
  } catch {
    return false;
  }
}
