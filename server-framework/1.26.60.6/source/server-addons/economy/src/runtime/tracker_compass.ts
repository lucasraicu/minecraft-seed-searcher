/**
 * Central Bank & Player Economy - Tracker Compass Runtime & Target Defensive Abilities
 *
 * Implements authoritative tracking and target defensive mechanics:
 * 1. Lodestone Tracker Compass License:
 *    - Costs 2 coins (via date-aware fee router).
 *    - Server-side hunter-target binding. Binds hunter account to target account.
 *    - Breaking/revocation: revoked upon target death, hunter death, survival maturity, or Turn the Tables.
 * 2. Sampling & Radar Overdrive:
 *    - Normal target location update interval: 30 seconds.
 *    - For targets on a 7+ killstreak (Streak 7–9): updates accelerate to 5 seconds (Radar Overdrive).
 *    - Reverts to 30s when target streak drops below 7.
 * 3. Action-Bar HUD Display Fallback:
 *    - Approved fallback for Bedrock platforms: action bar display formatted when holding the tracking compass:
 *      e.g. `🧭 Target: ~350m North-East (Dark Forest)`
 *    - Computes approximate distance (rounded to nearest 10m or 50m for spatial approximation: e.g. `~350m`),
 *      8-way cardinal direction (North, North-East, East, South-East, South, South-West, West, North-West),
 *      and target biome name (e.g. `Plains`, `Dark Forest`, `Nether Wastes`).
 *    - Signal lost fallbacks:
 *      `🧭 Target: Signal Lost (Different Dimension)`
 *      `🧭 Target: Signal Lost (Offline)`
 *      `🧭 Target: Signal Lost (Unavailable)`
 * 4. Wanted Target (Huntee) Defensive Abilities:
 *    - Heartbeat Warning: Evaluated when an active tracking hunter enters within 150 blocks radius of target.
 *      - Action bar warning: `§c"You feel eyes watching you... a hunter is near."`
 *      - Sound cue: rhythmic heartbeat note (`note.bass`). Rate-limited (e.g. every 5 seconds).
 *      - Coalesces multiple hunters into a single rate-limited warning.
 *      - Warning alone does NOT combat-tag.
 *    - Adrenaline Dash:
 *      - The first time target takes damage from an active tracking hunter in wilderness: receives Speed II for 5 seconds.
 *      - Cooldown: 120 seconds (persisted against relog abuse).
 *      - Blocked/teammate/zero-damage events do not qualify.
 *    - Executioner Sense:
 *      - When contracted target's health is below 4 hearts (8 HP): emits faint red particle trail (`minecraft:redstone_ore_dust_particle`).
 *      - Visible ONLY to licensed hunters hunting that target.
 * 5. Turn the Tables Defense:
 *    - Triggered when target slays hunter in wilderness: heals +3 hearts (6 HP), transfers `min(5, hunter.balance)`
 *      to target, revokes hunter's tracking license server-side.
 *    - Wanted bounty on the target remains 100% intact on the board.
 *    - Target does NOT gain Slayer streak for defending against a hunter.
 */

import { writeHudOnce } from './hud_notice.js';
import {
  routeDateAwareFee,
  type DateAwareFeeRoutingResult,
} from '../core/royal_treasury.js';
import {
  resolveTurnTheTables,
  type TurnTheTablesResult,
} from '../core/bounty_engine.js';

// ============================================================================
// Authoritative Constants
// ============================================================================

export const TRACKER_LICENSE_COST = 2; // 2 coins

export const NORMAL_SAMPLING_INTERVAL_SECONDS = 30;
export const RADAR_OVERDRIVE_INTERVAL_SECONDS = 5;
export const RADAR_OVERDRIVE_STREAK_THRESHOLD = 7; // Streak 7–9

export const DEFAULT_SPATIAL_RESOLUTION_METERS = 50;

export const HEARTBEAT_TRIGGER_RADIUS_BLOCKS = 150;
export const HEARTBEAT_RATE_LIMIT_MS = 5000; // 5 seconds
export const HEARTBEAT_WARNING_MESSAGE = '§c"You feel eyes watching you... a hunter is near."';
export const HEARTBEAT_SOUND_CUE = 'note.bass';

export const ADRENALINE_SPEED_LEVEL = 2; // Speed II
export const ADRENALINE_SPEED_AMPLIFIER = 1; // Bedrock amplifier for Speed II
export const ADRENALINE_SPEED_DURATION_SECONDS = 5.0;
export const ADRENALINE_SPEED_DURATION_TICKS = 100; // 5s * 20 ticks
export const ADRENALINE_COOLDOWN_MS = 120 * 1000; // 120 seconds

export const EXECUTIONER_SENSE_HP_THRESHOLD = 8; // Below 4 hearts (8 HP)
export const EXECUTIONER_SENSE_PARTICLE_ID = 'minecraft:redstone_ore_dust_particle';

export const TURN_THE_TABLES_HEAL_HP = 6; // +3 hearts
export const TURN_THE_TABLES_HEAL_HEARTS = 3;
export const TURN_THE_TABLES_MAX_COIN_TRANSFER = 5;
export const DEFAULT_MAX_HP = 20;

// Dynamic property keys for Bedrock persistence
export const DP_ADRENALINE_COOLDOWN = 'bedrock_econ:adrenaline_cooldown';
export const DP_ACCOUNT_ID = 'bedrock_econ:account_id';
export const DP_ACTIVE_TRACKER_LICENSE = 'bedrock_econ:tracker_license';

// ============================================================================
// Direction & Spatial Geometry
// ============================================================================

export type CardinalDirection =
  | 'North'
  | 'North-East'
  | 'East'
  | 'South-East'
  | 'South'
  | 'South-West'
  | 'West'
  | 'North-West';

export const CARDINAL_DIRECTIONS: readonly CardinalDirection[] = Object.freeze([
  'North',
  'North-East',
  'East',
  'South-East',
  'South',
  'South-West',
  'West',
  'North-West',
]);

/**
 * Deep-freezes an object recursively.
 */
export function deepFreeze<T>(obj: T): Readonly<T> {
  if (obj === null || typeof obj !== 'object' || Object.isFrozen(obj)) {
    return obj;
  }
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    const val = (obj as Record<string, unknown>)[key];
    if (val !== null && typeof val === 'object' && !Object.isFrozen(val)) {
      deepFreeze(val);
    }
  }
  return obj;
}

/**
 * Calculates 8-way cardinal direction from hunter to target in Minecraft coordinates.
 * Minecraft coordinate system:
 * - Positive X is East, Negative X is West
 * - Positive Z is South, Negative Z is North
 */
export function calculateCardinalDirection(
  from: { x: number; z: number },
  to: { x: number; z: number }
): CardinalDirection {
  const dx = to.x - from.x;
  const dz = to.z - from.z;

  if (dx === 0 && dz === 0) {
    return 'North';
  }

  // Math.atan2(dz, dx) gives angle in radians from positive X axis (+East) towards positive Z axis (+South)
  const degrees = (Math.atan2(dz, dx) * 180) / Math.PI;

  // Normalize bearing so that 0° is North (-Z), 90° is East (+X), 180° is South (+Z), 270° is West (-X)
  const bearing = (degrees + 90 + 360) % 360;

  // 8 sectors centered at 0°, 45°, 90°, 135°, 180°, 225°, 270°, 315° (each sector spans 45°)
  if (bearing >= 337.5 || bearing < 22.5) return 'North';
  if (bearing < 67.5) return 'North-East';
  if (bearing < 112.5) return 'East';
  if (bearing < 157.5) return 'South-East';
  if (bearing < 202.5) return 'South';
  if (bearing < 247.5) return 'South-West';
  if (bearing < 292.5) return 'West';
  return 'North-West';
}

/**
 * Formats Euclidean distance rounded to nearest 10m or 50m for spatial approximation.
 * e.g. 342m with resolution 50 -> `~350m`.
 */
export function formatApproximateDistance(distance: number, resolution: 10 | 50 = 50): string {
  if (!Number.isFinite(distance) || distance < 0) {
    return `~0m`;
  }
  const step = resolution === 10 ? 10 : 50;
  const rounded = Math.max(step, Math.round(distance / step) * step);
  return `~${rounded}m`;
}

/**
 * Formats biome identifier into a human-readable display string.
 * Strips `minecraft:` namespace and title-cases words.
 * e.g. `dark_forest` -> `Dark Forest`, `plains` -> `Plains`, `nether_wastes` -> `Nether Wastes`.
 */
export function formatBiomeName(rawBiome: string): string {
  if (!rawBiome || typeof rawBiome !== 'string') {
    return 'Unknown';
  }
  const stripped = rawBiome.startsWith('minecraft:') ? rawBiome.slice(10) : rawBiome;
  return stripped
    .split('_')
    .filter(segment => segment.length > 0)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

// ============================================================================
// Types & Domain Models
// ============================================================================

export class TrackerCompassError extends Error {
  public readonly code: string;
  public readonly details?: Readonly<Record<string, unknown>>;

  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(`[TrackerCompass:${code}] ${message}`);
    this.name = 'TrackerCompassError';
    this.code = code;
    this.details = details ? deepFreeze({ ...details }) : undefined;
  }
}

export type TrackerLicenseRevokeReason =
  | 'TARGET_DEATH'
  | 'HUNTER_DEATH'
  | 'SURVIVAL_MATURITY'
  | 'TURN_THE_TABLES'
  | 'MANUAL_REVOCATION';

export interface TrackerLicense {
  readonly licenseId: string;
  readonly hunterAccountId: string;
  readonly targetAccountId: string;
  readonly issuedAtUtcMs: number;
  readonly costCoins: number;
  readonly active: boolean;
  readonly revokedReason?: TrackerLicenseRevokeReason;
  readonly revokedAtUtcMs?: number;
}

export interface TargetLocationSample {
  readonly targetAccountId: string;
  readonly timestampUtcMs: number;
  readonly dimensionId: string;
  readonly location: { readonly x: number; readonly y: number; readonly z: number };
  readonly biome: string;
  readonly isOnline: boolean;
  readonly targetStreak: number;
}

export interface IssueTrackerLicenseParams {
  readonly hunterAccountId: string;
  readonly targetAccountId: string;
  readonly currentDailyPot: number;
  readonly currentFreeTreasury: number;
  readonly epochMs?: number;
}

export interface IssueTrackerLicenseResult {
  readonly license: TrackerLicense;
  readonly feeRouting: DateAwareFeeRoutingResult;
  readonly isExisting: boolean;
}

export interface TrackerCompassHudParams {
  readonly isOnline: boolean;
  readonly targetDimensionId?: string;
  readonly hunterDimensionId?: string;
  readonly targetLocation?: { readonly x: number; readonly y: number; readonly z: number };
  readonly hunterLocation?: { readonly x: number; readonly y: number; readonly z: number };
  readonly targetBiome?: string;
  readonly resolution?: 10 | 50;
}

export interface HeartbeatEvaluationParams {
  readonly targetAccountId: string;
  readonly targetLocation: { readonly x: number; readonly y: number; readonly z: number };
  readonly targetDimensionId: string;
  readonly hunters: ReadonlyArray<{
    readonly hunterAccountId: string;
    readonly hunterLocation: { readonly x: number; readonly y: number; readonly z: number };
    readonly hunterDimensionId: string;
    readonly hasActiveLicense: boolean;
  }>;
  readonly lastHeartbeatUtcMs?: number;
  readonly currentUtcMs?: number;
}

export interface HeartbeatEvaluationResult {
  readonly shouldTrigger: boolean;
  readonly nearbyHunterAccountIds: readonly string[];
  readonly minDistance: number;
  readonly warningMessage: string;
  readonly soundCue: string;
  readonly rateLimited: boolean;
  readonly timestampUtcMs: number;
}

export interface AdrenalineDashParams {
  readonly targetAccountId: string;
  readonly hunterAccountId: string;
  readonly damageAmount: number;
  readonly isWilderness: boolean;
  readonly hasActiveTrackingLicense: boolean;
  readonly currentCooldownUntilUtcMs?: number;
  readonly currentUtcMs?: number;
}

export interface AdrenalineDashResult {
  readonly granted: boolean;
  readonly reason?: 'ON_COOLDOWN' | 'NOT_WILDERNESS' | 'ZERO_DAMAGE' | 'NO_ACTIVE_LICENSE';
  readonly speedLevel: number;
  readonly durationSeconds: number;
  readonly remainingCooldownMs?: number;
  readonly newCooldownUntilUtcMs: number;
}

export interface ExecutionerSenseEvaluationParams {
  readonly targetAccountId: string;
  readonly targetCurrentHp: number;
  readonly targetMaxHp?: number;
  readonly viewerAccountId: string;
  readonly hasActiveLicenseOnTarget: boolean;
}

export interface ExecutionerSenseEvaluationResult {
  readonly shouldEmitParticles: boolean;
  readonly targetCurrentHp: number;
  readonly hpThreshold: number;
  readonly particleId: string;
  readonly reason?: 'HEALTH_ABOVE_THRESHOLD' | 'VIEWER_NOT_LICENSED' | 'HEALTH_UNVERIFIED';
}

export interface TurnTheTablesHunterSlainParams {
  readonly targetAccountId: string;
  readonly hunterAccountId: string;
  readonly hunterAvailableBalance: number;
  readonly targetCurrentHp: number;
  readonly targetMaxHp?: number;
  readonly isWilderness: boolean;
  readonly timestampUtcMs?: number;
}

export interface TurnTheTablesHunterSlainResult {
  readonly validDefense: boolean;
  readonly turnTheTablesResult?: TurnTheTablesResult;
  readonly revokedLicense?: TrackerLicense;
  readonly rejectionReason?: 'NOT_WILDERNESS' | 'NO_ACTIVE_LICENSE';
}

// ============================================================================
// Core Calculation & Evaluation Functions
// ============================================================================

/**
 * Returns sampling interval in seconds based on target's killstreak.
 * Normal: 30 seconds.
 * Radar Overdrive (Streak 7–9): 5 seconds.
 */
export function getSamplingIntervalSeconds(targetStreak: number): number {
  return targetStreak >= RADAR_OVERDRIVE_STREAK_THRESHOLD
    ? RADAR_OVERDRIVE_INTERVAL_SECONDS
    : NORMAL_SAMPLING_INTERVAL_SECONDS;
}

/**
 * Checks whether target location sample has expired and should be updated.
 */
export function shouldUpdateSample(
  lastSampleUtcMs: number,
  currentUtcMs: number,
  targetStreak: number
): boolean {
  const intervalMs = getSamplingIntervalSeconds(targetStreak) * 1000;
  return currentUtcMs - lastSampleUtcMs >= intervalMs;
}

/**
 * Formats Bedrock Action-Bar HUD display string for a player holding the tracking compass.
 */
export function formatTrackerCompassHud(params: TrackerCompassHudParams): string {
  const {
    isOnline,
    targetDimensionId,
    hunterDimensionId,
    targetLocation,
    hunterLocation,
    targetBiome,
    resolution = DEFAULT_SPATIAL_RESOLUTION_METERS,
  } = params;

  if (!isOnline) {
    return '🧭 Target: Signal Lost (Offline)';
  }

  if (
    !targetDimensionId ||
    !hunterDimensionId ||
    targetDimensionId.toLowerCase() !== hunterDimensionId.toLowerCase()
  ) {
    return '🧭 Target: Signal Lost (Different Dimension)';
  }

  if (
    !targetLocation ||
    !hunterLocation ||
    !Number.isFinite(targetLocation.x) ||
    !Number.isFinite(targetLocation.z) ||
    !Number.isFinite(hunterLocation.x) ||
    !Number.isFinite(hunterLocation.z)
  ) {
    return '🧭 Target: Signal Lost (Unavailable)';
  }

  const dx = targetLocation.x - hunterLocation.x;
  const dz = targetLocation.z - hunterLocation.z;
  const distance2D = Math.sqrt(dx * dx + dz * dz);

  const approxDist = formatApproximateDistance(distance2D, resolution);
  const direction = calculateCardinalDirection(hunterLocation, targetLocation);
  const biome = formatBiomeName(targetBiome ?? 'Unknown');

  return `🧭 Target: ${approxDist} ${direction} (${biome})`;
}

/**
 * Evaluates Heartbeat Warning for a contracted target.
 * Triggers when any active licensed hunter enters within 150 blocks radius in the same dimension.
 * Coalesces multiple hunters and rate-limits warning/sound every 5 seconds.
 */
export function evaluateHeartbeatWarning(
  params: HeartbeatEvaluationParams
): HeartbeatEvaluationResult {
  const {
    targetLocation,
    targetDimensionId,
    hunters,
    lastHeartbeatUtcMs = 0,
    currentUtcMs = Date.now(),
  } = params;

  const nearbyHunterAccountIds: string[] = [];
  let minDistance = Number.POSITIVE_INFINITY;

  for (const hunter of hunters) {
    if (!hunter.hasActiveLicense) continue;
    if (hunter.hunterDimensionId.toLowerCase() !== targetDimensionId.toLowerCase()) continue;

    const dx = hunter.hunterLocation.x - targetLocation.x;
    const dy = hunter.hunterLocation.y - targetLocation.y;
    const dz = hunter.hunterLocation.z - targetLocation.z;
    const distance3D = Math.sqrt(dx * dx + dy * dy + dz * dz);

    if (distance3D <= HEARTBEAT_TRIGGER_RADIUS_BLOCKS) {
      nearbyHunterAccountIds.push(hunter.hunterAccountId);
      if (distance3D < minDistance) {
        minDistance = distance3D;
      }
    }
  }

  if (nearbyHunterAccountIds.length === 0) {
    return deepFreeze({
      shouldTrigger: false,
      nearbyHunterAccountIds: Object.freeze([]),
      minDistance: Number.POSITIVE_INFINITY,
      warningMessage: HEARTBEAT_WARNING_MESSAGE,
      soundCue: HEARTBEAT_SOUND_CUE,
      rateLimited: false,
      timestampUtcMs: currentUtcMs,
    });
  }

  const isRateLimited = currentUtcMs - lastHeartbeatUtcMs < HEARTBEAT_RATE_LIMIT_MS;

  return deepFreeze({
    shouldTrigger: !isRateLimited,
    nearbyHunterAccountIds: Object.freeze(nearbyHunterAccountIds),
    minDistance,
    warningMessage: HEARTBEAT_WARNING_MESSAGE,
    soundCue: HEARTBEAT_SOUND_CUE,
    rateLimited: isRateLimited,
    timestampUtcMs: currentUtcMs,
  });
}

/**
 * Evaluates Adrenaline Dash when a target takes damage.
 * The first time a target takes damage from an active tracking hunter:
 * grants Speed II for 5 seconds. Cooldown: 120 seconds, persisted against relog.
 */
export function evaluateAdrenalineDash(params: AdrenalineDashParams): AdrenalineDashResult {
  const {
    damageAmount,
    isWilderness,
    hasActiveTrackingLicense,
    currentCooldownUntilUtcMs = 0,
    currentUtcMs = Date.now(),
  } = params;

  if (!hasActiveTrackingLicense) {
    return deepFreeze({
      granted: false,
      reason: 'NO_ACTIVE_LICENSE',
      speedLevel: 0,
      durationSeconds: 0,
      newCooldownUntilUtcMs: currentCooldownUntilUtcMs,
    });
  }

  if (!isWilderness) {
    return deepFreeze({
      granted: false,
      reason: 'NOT_WILDERNESS',
      speedLevel: 0,
      durationSeconds: 0,
      newCooldownUntilUtcMs: currentCooldownUntilUtcMs,
    });
  }

  if (typeof damageAmount !== 'number' || !Number.isFinite(damageAmount) || damageAmount <= 0) {
    return deepFreeze({
      granted: false,
      reason: 'ZERO_DAMAGE',
      speedLevel: 0,
      durationSeconds: 0,
      newCooldownUntilUtcMs: currentCooldownUntilUtcMs,
    });
  }

  if (currentUtcMs < currentCooldownUntilUtcMs) {
    return deepFreeze({
      granted: false,
      reason: 'ON_COOLDOWN',
      speedLevel: 0,
      durationSeconds: 0,
      remainingCooldownMs: currentCooldownUntilUtcMs - currentUtcMs,
      newCooldownUntilUtcMs: currentCooldownUntilUtcMs,
    });
  }

  const newCooldownUntilUtcMs = currentUtcMs + ADRENALINE_COOLDOWN_MS;

  return deepFreeze({
    granted: true,
    speedLevel: ADRENALINE_SPEED_LEVEL,
    durationSeconds: ADRENALINE_SPEED_DURATION_SECONDS,
    newCooldownUntilUtcMs,
  });
}

/**
 * Evaluates Executioner Sense particle trail visibility.
 * Emits red dust particle trail when target's health is below 4 hearts (8 HP).
 * Visible ONLY to active licensed hunters tracking this target.
 */
export function evaluateExecutionerSense(
  params: ExecutionerSenseEvaluationParams
): ExecutionerSenseEvaluationResult {
  const {
    targetCurrentHp,
    hasActiveLicenseOnTarget,
  } = params;

  if (!hasActiveLicenseOnTarget) {
    return deepFreeze({
      shouldEmitParticles: false,
      targetCurrentHp,
      hpThreshold: EXECUTIONER_SENSE_HP_THRESHOLD,
      particleId: EXECUTIONER_SENSE_PARTICLE_ID,
      reason: 'VIEWER_NOT_LICENSED',
    });
  }

  if(!Number.isFinite(targetCurrentHp)||targetCurrentHp<=0){
    return deepFreeze({shouldEmitParticles:false,targetCurrentHp,hpThreshold:EXECUTIONER_SENSE_HP_THRESHOLD,particleId:EXECUTIONER_SENSE_PARTICLE_ID,reason:'HEALTH_UNVERIFIED'});
  }

  if (targetCurrentHp >= EXECUTIONER_SENSE_HP_THRESHOLD) {
    return deepFreeze({
      shouldEmitParticles: false,
      targetCurrentHp,
      hpThreshold: EXECUTIONER_SENSE_HP_THRESHOLD,
      particleId: EXECUTIONER_SENSE_PARTICLE_ID,
      reason: 'HEALTH_ABOVE_THRESHOLD',
    });
  }

  return deepFreeze({
    shouldEmitParticles: true,
    targetCurrentHp,
    hpThreshold: EXECUTIONER_SENSE_HP_THRESHOLD,
    particleId: EXECUTIONER_SENSE_PARTICLE_ID,
  });
}

// ============================================================================
// State Machine & Tracker Compass Runtime Manager
// ============================================================================

export interface BedrockPlayerLike {
  readonly id: string;
  readonly name?: string;
  readonly isValid?: boolean;
  readonly selectedSlotIndex?: number;
  getDynamicProperty?(key: string): unknown;
  setDynamicProperty?(key: string, value: unknown): void;
  onScreenDisplay?: {
    setActionBar(text: string): void;
  };
  playSound?(soundId: string, options?: { volume?: number; pitch?: number }): void;
  spawnParticle?(particleId:string,location:{x:number;y:number;z:number}):void;
  addEffect?(
    effectId: string,
    durationTicks: number,
    options?: { amplifier?: number; showParticles?: boolean }
  ): void;
  dimension?: BedrockDimensionLike;
  location?: { readonly x: number; readonly y: number; readonly z: number };
  getComponent?(componentId: string): unknown;
}

export interface BedrockDimensionLike {
  readonly id: string;
  spawnParticle?(particleId: string, location: { x: number; y: number; z: number }): void;
  getBiome?(location: { x: number; y: number; z: number }): { id: string } | undefined;
}

/**
 * Identifies whether an item is a tracking/bounty compass.
 */
export function isTrackerCompassItem(item: { typeId?: string } | undefined | null): boolean {
  if (!item || typeof item.typeId !== 'string') return false;
  return item.typeId === 'economy:bounty_compass' ||
         item.typeId === 'minecraft:compass' ||
         item.typeId === 'minecraft:lodestone_compass';
}

/**
 * Checks if a player is currently holding a tracking compass in their main hand or offhand.
 */
export function isHoldingTrackerCompass(player: BedrockPlayerLike): boolean {
  if (!player || player.isValid === false) return false;

  try {
    // Check equippable component if present (Mainhand or Offhand)
    const equippable = player.getComponent?.('minecraft:equippable') as {
      getEquipment?(slot: string): { typeId?: string } | undefined;
    } | undefined;
    if (equippable && typeof equippable.getEquipment === 'function') {
      const mainHand = equippable.getEquipment('Mainhand');
      if (isTrackerCompassItem(mainHand)) {
        return true;
      }
      const offHand = equippable.getEquipment('Offhand');
      if (isTrackerCompassItem(offHand)) {
        return true;
      }
    }

    // Check inventory component by selectedSlotIndex
    const inv = player.getComponent?.('inventory') as {
      container?: {
        getItem?(slot: number): { typeId?: string } | undefined;
      };
    } | undefined;
    if (inv?.container && typeof inv.container.getItem === 'function' && typeof player.selectedSlotIndex === 'number') {
      const item = inv.container.getItem(player.selectedSlotIndex);
      if (isTrackerCompassItem(item)) {
        return true;
      }
    }
  } catch {
    return false;
  }

  return false;
}

export interface HeldBountyCompassIdentity {
  readonly target: string;
  readonly hunter: string;
  readonly licenseId: string;
  readonly episode: number;
}

/** Reads a complete identity from a held custom compass. Entitlement remains
 * authoritative server state; metadata alone never grants tracking access. */
export function getHeldBountyCompassIdentity(player: BedrockPlayerLike): HeldBountyCompassIdentity | undefined {
  if (!player || player.isValid === false) return undefined;
  const identity = (item: any): HeldBountyCompassIdentity | undefined => {
    if (item?.typeId !== 'economy:bounty_compass') return;
    const target=item.getDynamicProperty?.('economy:target'),hunter=item.getDynamicProperty?.('economy:hunter');
    const licenseId=item.getDynamicProperty?.('economy:license_id'),episode=item.getDynamicProperty?.('economy:episode');
    if (typeof target!=='string'||!target||typeof hunter!=='string'||!hunter||typeof licenseId!=='string'||!licenseId||!Number.isSafeInteger(episode)||episode<1) return;
    return {target,hunter,licenseId,episode};
  };
  try {
    const equippable=player.getComponent?.('minecraft:equippable') as {getEquipment?(slot:string):unknown}|undefined;
    for (const slot of ['Mainhand','Offhand']) {
      const found=identity(equippable?.getEquipment?.(slot));
      if(found)return found;
    }
    const inv=(player.getComponent?.('minecraft:inventory')??player.getComponent?.('inventory')) as {container?:{getItem?(slot:number):unknown}}|undefined;
    if(typeof player.selectedSlotIndex==='number')return identity(inv?.container?.getItem?.(player.selectedSlotIndex));
  } catch { /* Unreadable identity cannot authorize tracking. */ }
  return undefined;
}

export function getHeldBountyCompassTarget(player: BedrockPlayerLike): string | undefined {
  return getHeldBountyCompassIdentity(player)?.target;
}

/**
 * Removes revoked/invalid bounty compasses from player inventory and hands.
 */
export function cleanupPlayerBountyCompasses(
  player: BedrockPlayerLike,
  filter?: { target?: string; hunter?: string; licenseId?: string; episode?: number }
): number {
  return cleanupPlayerBountyCompassesReport(player, filter).removed;
}

/** As cleanupPlayerBountyCompasses, and also reports whether every slot and hand was examined, so a
 * caller that would otherwise scan the same player again can skip only a completed scan. */
export function cleanupPlayerBountyCompassesReport(
  player: BedrockPlayerLike,
  filter?: { target?: string; hunter?: string; licenseId?: string; episode?: number }
): { removed: number; complete: boolean } {
  if (!player || player.isValid === false) return { removed: 0, complete: false };
  let removed = 0, complete = false;
  try {
    const inv = (player.getComponent?.('minecraft:inventory') ?? player.getComponent?.('inventory')) as {
      container?: {
        size?: number;
        getItem?(slot: number): { typeId?: string; getDynamicProperty?(key: string): unknown } | undefined;
        setItem?(slot: number, item?: unknown): void;
      };
    } | undefined;

    const equippable = player.getComponent?.('minecraft:equippable') as {
      getEquipment?(slot: string): { typeId?: string; getDynamicProperty?(key: string): unknown } | undefined;
      setEquipment?(slot: string, item?: unknown): void;
    } | undefined;

    const matchesFilter = (item: { typeId?: string; getDynamicProperty?(key: string): unknown } | undefined): boolean => {
      if (!item) return false;
      // Only custom bounty compasses are ever removed, so the type decides first; ordinary items and
      // regular compasses no longer pay for up to eight metadata reads before being rejected.
      if (item.typeId !== 'economy:bounty_compass') return false;
      // Same fields, current key first and legacy key as fallback, read only when the filter needs them.
      if (filter?.target !== undefined && filter.target !== (item.getDynamicProperty?.('economy:target') ?? item.getDynamicProperty?.('target'))) return false;
      if (filter?.hunter !== undefined && filter.hunter !== (item.getDynamicProperty?.('economy:hunter') ?? item.getDynamicProperty?.('hunter'))) return false;
      if (filter?.licenseId !== undefined && filter.licenseId !== (item.getDynamicProperty?.('economy:license_id') ?? item.getDynamicProperty?.('license_id'))) return false;
      if (filter?.episode !== undefined && filter.episode !== (item.getDynamicProperty?.('economy:episode') ?? item.getDynamicProperty?.('episode'))) return false;
      return true;
    };

    if (inv?.container && typeof inv.container.getItem === 'function' && typeof inv.container.setItem === 'function') {
      const size = typeof inv.container.size === 'number' ? inv.container.size : 36;
      for (let i = 0; i < size; i++) {
        const item = inv.container.getItem(i);
        if (matchesFilter(item)) {
          inv.container.setItem(i, undefined);
          removed++;
        }
      }
    }

    if (equippable && typeof equippable.getEquipment === 'function' && typeof equippable.setEquipment === 'function') {
      const offHand = equippable.getEquipment('Offhand');
      if (matchesFilter(offHand)) {
        equippable.setEquipment('Offhand', undefined);
        removed++;
      }
      const mainHand = equippable.getEquipment('Mainhand');
      if (matchesFilter(mainHand)) {
        equippable.setEquipment('Mainhand', undefined);
        removed++;
      }
    }
    complete = true;
  } catch {
    // Graceful recovery
  }
  return { removed, complete };
}

/**
 * Checks whether the player already holds or carries a valid bounty tracking compass
 * targeting a specific player account. Validates owner and episode when present to prevent
 * foreign, forged, or stale compasses from satisfying the possession check.
 */
export function hasPlayerBountyCompass(
  player: BedrockPlayerLike,
  targetAccount: string,
  expectedHunter?: string,
  expectedEpisode?: number,
  expectedLicense?: string
): boolean {
  if (!player || player.isValid === false || !targetAccount) return false;
  try {
    const ownerId = expectedHunter ?? (player as any)?.accountId ?? (player as any)?.account ?? (player as any)?.id ?? (player as any)?.name;

    const matchesCompass = (item: any): boolean => {
      if (item?.typeId !== 'economy:bounty_compass') return false;
      const itemTarget = item.getDynamicProperty?.('economy:target') ?? item.getDynamicProperty?.('target');
      if (itemTarget !== targetAccount) return false;

      const itemHunter = item.getDynamicProperty?.('economy:hunter');
      if (itemHunter !== undefined) {
        if (!ownerId || itemHunter !== ownerId) {
          // Foreign compass belonging to another hunter
          return false;
        }
      } else if (expectedHunter !== undefined) {
        // Expected hunter specified; compass lacking owner dynamic property is forged/invalid
        return false;
      }

      const itemEpisode = item.getDynamicProperty?.('economy:episode');
      if (expectedEpisode !== undefined) {
        if (itemEpisode === undefined || itemEpisode !== expectedEpisode) {
          // Stale compass from a previous bounty episode or missing episode
          return false;
        }
      }

      if (expectedLicense !== undefined && item.getDynamicProperty?.('economy:license_id') !== expectedLicense) return false;
      return true;
    };

    const inv = (player.getComponent?.('minecraft:inventory') ?? player.getComponent?.('inventory')) as {
      container?: {
        size?: number;
        getItem?(slot: number): { typeId?: string; getDynamicProperty?(key: string): unknown } | undefined;
      };
    } | undefined;
    if (inv?.container && typeof inv.container.getItem === 'function') {
      const size = typeof inv.container.size === 'number' ? inv.container.size : 36;
      for (let i = 0; i < size; i++) {
        const item = inv.container.getItem(i);
        if (matchesCompass(item)) return true;
      }
    }

    const equippable = player.getComponent?.('minecraft:equippable') as {
      getEquipment?(slot: string): { typeId?: string; getDynamicProperty?(key: string): unknown } | undefined;
    } | undefined;
    if (equippable && typeof equippable.getEquipment === 'function') {
      if (matchesCompass(equippable.getEquipment('Offhand'))) return true;
      if (matchesCompass(equippable.getEquipment('Mainhand'))) return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Safely renders Action-Bar message to a Bedrock player.
 */
export function renderTrackerCompassHud(player: BedrockPlayerLike, text: string): boolean {
  if (!player || player.isValid === false || !player.onScreenDisplay) return false;
  try {
    // Standing guidance: yields to any event or critical notice (STYLE.md § Action bar).
    return writeHudOnce(player as Parameters<typeof writeHudOnce>[0], text, { priority: 'direction', ticks: 30 });
  } catch {
    return false;
  }
}

/**
 * Safely plays Heartbeat sound cue to a Bedrock player.
 */
export function playHeartbeatSound(player: BedrockPlayerLike): boolean {
  if (!player || player.isValid === false || typeof player.playSound !== 'function') return false;
  try {
    player.playSound(HEARTBEAT_SOUND_CUE, { volume: 1.0, pitch: 0.8 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Safely applies Adrenaline Speed II effect to a Bedrock player for 5 seconds (100 ticks).
 */
export function applyAdrenalineSpeedEffect(player: BedrockPlayerLike): boolean {
  if (!player || player.isValid === false || typeof player.addEffect !== 'function') return false;
  try {
    player.addEffect('speed', ADRENALINE_SPEED_DURATION_TICKS, {
      amplifier: ADRENALINE_SPEED_AMPLIFIER,
      showParticles: true,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Emits only through the licensed viewer's private Player API. Never falls back
 * to Dimension.spawnParticle, which would expose the trail to bystanders.
 */
export function spawnExecutionerParticles(
  viewer: BedrockPlayerLike | undefined,
  location: { x: number; y: number; z: number }
): boolean {
  if (!viewer || viewer.isValid!==true || typeof viewer.spawnParticle !== 'function') return false;
  try {
    viewer.spawnParticle(EXECUTIONER_SENSE_PARTICLE_ID, location);
    return true;
  } catch {
    return false;
  }
}

/**
 * Syncs persisted Adrenaline cooldown from player's dynamic property into manager.
 */
export function syncPlayerAdrenalineCooldownFromDynamicProperty(
  player: BedrockPlayerLike,
  manager: TrackerCompassManager
): void {
  if (!player || typeof player.getDynamicProperty !== 'function') return;
  try {
    const accountId = player.getDynamicProperty(DP_ACCOUNT_ID);
    const cooldown = player.getDynamicProperty(DP_ADRENALINE_COOLDOWN);
    if (typeof accountId === 'string' && typeof cooldown === 'number' && Number.isFinite(cooldown)) {
      manager.setPlayerAdrenalineCooldown(accountId, cooldown);
    }
  } catch {
    // Dynamic property access failure handled safely
  }
}

/**
 * Persists Adrenaline cooldown to player's dynamic property to prevent relog abuse.
 */
export function persistPlayerAdrenalineCooldownToDynamicProperty(
  player: BedrockPlayerLike,
  cooldownUntilUtcMs: number
): void {
  if (!player || typeof player.setDynamicProperty !== 'function') return;
  try {
    player.setDynamicProperty(DP_ADRENALINE_COOLDOWN, cooldownUntilUtcMs);
  } catch {
    // Dynamic property write failure handled safely
  }
}

export interface PersistedTrackerState {
  readonly licenses: readonly TrackerLicense[];
  readonly adrenalineCooldowns: Readonly<Record<string, number>>;
  readonly targetSamples: readonly TargetLocationSample[];
}

export class TrackerCompassManager {
  private readonly licenses: Map<string, TrackerLicense> = new Map();
  private readonly hunterToActiveLicenseId: Map<string, string> = new Map();
  private readonly targetToActiveLicenseIds: Map<string, Set<string>> = new Map();
  private readonly targetSamples: Map<string, TargetLocationSample> = new Map();
  private readonly targetHeartbeatLastTriggerMs: Map<string, number> = new Map();
  private readonly targetAdrenalineCooldownUntilMs: Map<string, number> = new Map();
  private nextLicenseSeq = 1;

  constructor() {}

  /**
   * Issues a Lodestone Tracker Compass License.
   * - Costs 2 coins via date-aware fee router.
   * - Binds hunter account to target account.
   * - Idempotent: returning existing license if hunter is already actively tracking this target.
   * - If hunter already has an active license for a different target, revokes it before issuing new.
   */
  public issueLicense(params: IssueTrackerLicenseParams): IssueTrackerLicenseResult {
    const {
      hunterAccountId,
      targetAccountId,
      currentDailyPot,
      currentFreeTreasury,
      epochMs = Date.now(),
    } = params;

    if (!hunterAccountId || typeof hunterAccountId !== 'string' || hunterAccountId.trim() === '') {
      throw new TrackerCompassError('INVALID_HUNTER_ACCOUNT', 'hunterAccountId must be a non-empty string');
    }
    if (!targetAccountId || typeof targetAccountId !== 'string' || targetAccountId.trim() === '') {
      throw new TrackerCompassError('INVALID_TARGET_ACCOUNT', 'targetAccountId must be a non-empty string');
    }
    if (hunterAccountId === targetAccountId) {
      throw new TrackerCompassError('CANNOT_TRACK_SELF', 'Hunter cannot purchase tracking license on themselves');
    }

    // Check if hunter already has an active license for this exact target
    const existingActiveLicenseId = this.hunterToActiveLicenseId.get(hunterAccountId);
    if (existingActiveLicenseId) {
      const existingLicense = this.licenses.get(existingActiveLicenseId);
      if (existingLicense && existingLicense.active && existingLicense.targetAccountId === targetAccountId) {
        // Return existing license without double-charging
        const zeroFeeRouting = routeDateAwareFee({
          fee: 0,
          epochMs,
          currentDailyPot,
          currentFreeTreasury,
          feeSource: 'trackerLicense',
        });
        return deepFreeze({
          license: existingLicense,
          feeRouting: zeroFeeRouting,
          isExisting: true,
        });
      }

      // If tracking a different target, revoke previous license
      if (existingLicense && existingLicense.active) {
        this.revokeLicense(hunterAccountId, 'MANUAL_REVOCATION', epochMs);
      }
    }

    // Charge 2 coins through date-aware fee router
    const feeRouting = routeDateAwareFee({
      fee: TRACKER_LICENSE_COST,
      epochMs,
      currentDailyPot,
      currentFreeTreasury,
      feeSource: 'trackerLicense',
    });

    const licenseId = `lic_${hunterAccountId}_${targetAccountId}_${epochMs}_${this.nextLicenseSeq++}`;
    const newLicense: TrackerLicense = deepFreeze({
      licenseId,
      hunterAccountId,
      targetAccountId,
      issuedAtUtcMs: epochMs,
      costCoins: TRACKER_LICENSE_COST,
      active: true,
    });

    this.licenses.set(licenseId, newLicense);
    this.hunterToActiveLicenseId.set(hunterAccountId, licenseId);

    let targetSet = this.targetToActiveLicenseIds.get(targetAccountId);
    if (!targetSet) {
      targetSet = new Set();
      this.targetToActiveLicenseIds.set(targetAccountId, targetSet);
    }
    targetSet.add(licenseId);

    return deepFreeze({
      license: newLicense,
      feeRouting,
      isExisting: false,
    });
  }

  /**
   * Revokes an active tracking license for a hunter.
   */
  public revokeLicense(
    hunterAccountId: string,
    reason: TrackerLicenseRevokeReason,
    timestampUtcMs = Date.now()
  ): TrackerLicense | undefined {
    const licenseId = this.hunterToActiveLicenseId.get(hunterAccountId);
    if (!licenseId) return undefined;

    const license = this.licenses.get(licenseId);
    if (!license || !license.active) return undefined;

    const updatedLicense: TrackerLicense = deepFreeze({
      ...license,
      active: false,
      revokedReason: reason,
      revokedAtUtcMs: timestampUtcMs,
    });

    this.licenses.set(licenseId, updatedLicense);
    this.hunterToActiveLicenseId.delete(hunterAccountId);

    const targetSet = this.targetToActiveLicenseIds.get(license.targetAccountId);
    if (targetSet) {
      targetSet.delete(licenseId);
      if (targetSet.size === 0) {
        this.targetToActiveLicenseIds.delete(license.targetAccountId);
      }
    }

    return updatedLicense;
  }

  /**
   * Revokes all active tracking licenses targeting a specific player (e.g. on target death or survival maturity).
   */
  public revokeAllLicensesForTarget(
    targetAccountId: string,
    reason: TrackerLicenseRevokeReason,
    timestampUtcMs = Date.now()
  ): readonly TrackerLicense[] {
    const targetSet = this.targetToActiveLicenseIds.get(targetAccountId);
    if (!targetSet || targetSet.size === 0) return Object.freeze([]);

    const revoked: TrackerLicense[] = [];
    const licenseIds = Array.from(targetSet);

    for (const licId of licenseIds) {
      const license = this.licenses.get(licId);
      if (license && license.active) {
        const rev = this.revokeLicense(license.hunterAccountId, reason, timestampUtcMs);
        if (rev) revoked.push(rev);
      }
    }

    return deepFreeze(revoked);
  }

  /**
   * Revokes any active tracking license held by a hunter (e.g. upon hunter death).
   */
  public revokeAllLicensesForHunter(
    hunterAccountId: string,
    reason: TrackerLicenseRevokeReason,
    timestampUtcMs = Date.now()
  ): TrackerLicense | undefined {
    return this.revokeLicense(hunterAccountId, reason, timestampUtcMs);
  }

  /**
   * Retrieves the active license for a hunter, if one exists.
   */
  public getActiveLicenseForHunter(hunterAccountId: string): TrackerLicense | undefined {
    const licId = this.hunterToActiveLicenseId.get(hunterAccountId);
    if (!licId) return undefined;
    const lic = this.licenses.get(licId);
    return lic && lic.active ? lic : undefined;
  }

  /**
   * Retrieves all active licenses targeting a specific target player.
   */
  public getActiveLicensesForTarget(targetAccountId: string): readonly TrackerLicense[] {
    const targetSet = this.targetToActiveLicenseIds.get(targetAccountId);
    if (!targetSet) return Object.freeze([]);

    const activeList: TrackerLicense[] = [];
    for (const licId of targetSet) {
      const lic = this.licenses.get(licId);
      if (lic && lic.active) {
        activeList.push(lic);
      }
    }
    return deepFreeze(activeList);
  }

  /**
   * Checks if a hunter has an active license tracking a specific target.
   */
  public isHunterTrackingTarget(hunterAccountId: string, targetAccountId: string): boolean {
    const active = this.getActiveLicenseForHunter(hunterAccountId);
    return active !== undefined && active.targetAccountId === targetAccountId;
  }

  /**
   * Updates or records a target's position sample with radar interval enforcement.
   */
  public recordTargetSample(sample: TargetLocationSample): TargetLocationSample {
    const frozen = deepFreeze({ ...sample });
    this.targetSamples.set(sample.targetAccountId, frozen);
    return frozen;
  }

  /**
   * Retrieves the cached target position sample.
   */
  public getTargetSample(targetAccountId: string): TargetLocationSample | undefined {
    return this.targetSamples.get(targetAccountId);
  }

  /**
   * Generates the Action-Bar HUD display string for a hunter holding a tracking compass.
   */
  public getHunterCompassHud(
    hunterAccountId: string,
    hunterLocation?: { x: number; y: number; z: number },
    hunterDimensionId?: string,
    resolution: 10 | 50 = DEFAULT_SPATIAL_RESOLUTION_METERS
  ): string | null {
    const license = this.getActiveLicenseForHunter(hunterAccountId);
    if (!license || !license.active) {
      return null;
    }

    const sample = this.targetSamples.get(license.targetAccountId);
    if (!sample) {
      return '🧭 Target: Signal Lost (Unavailable)';
    }

    return formatTrackerCompassHud({
      isOnline: sample.isOnline,
      targetDimensionId: sample.dimensionId,
      hunterDimensionId,
      targetLocation: sample.location,
      hunterLocation,
      targetBiome: sample.biome,
      resolution,
    });
  }

  /**
   * Evaluates Heartbeat Warning for a target against all active tracking hunters.
   */
  public checkHeartbeat(
    targetAccountId: string,
    targetLocation: { x: number; y: number; z: number },
    targetDimensionId: string,
    hunterLocations: ReadonlyArray<{
      hunterAccountId: string;
      hunterLocation: { x: number; y: number; z: number };
      hunterDimensionId: string;
    }>,
    currentUtcMs = Date.now()
  ): HeartbeatEvaluationResult {
    const activeLicenses = this.getActiveLicensesForTarget(targetAccountId);
    const activeHunterSet = new Set(activeLicenses.map(lic => lic.hunterAccountId));

    const enrichedHunters = hunterLocations.map(h => ({
      hunterAccountId: h.hunterAccountId,
      hunterLocation: h.hunterLocation,
      hunterDimensionId: h.hunterDimensionId,
      hasActiveLicense: activeHunterSet.has(h.hunterAccountId),
    }));

    const lastHeartbeat = this.targetHeartbeatLastTriggerMs.get(targetAccountId) ?? 0;
    const result = evaluateHeartbeatWarning({
      targetAccountId,
      targetLocation,
      targetDimensionId,
      hunters: enrichedHunters,
      lastHeartbeatUtcMs: lastHeartbeat,
      currentUtcMs,
    });

    if (result.shouldTrigger) {
      this.targetHeartbeatLastTriggerMs.set(targetAccountId, currentUtcMs);
    }

    return result;
  }

  /**
   * Handles target damage event and evaluates Adrenaline Dash.
   */
  public onTargetDamaged(
    targetAccountId: string,
    attackerAccountId: string,
    damageAmount: number,
    isWilderness: boolean,
    currentUtcMs = Date.now()
  ): AdrenalineDashResult {
    const hasLicense = this.isHunterTrackingTarget(attackerAccountId, targetAccountId);
    const currentCooldown = this.targetAdrenalineCooldownUntilMs.get(targetAccountId) ?? 0;

    const result = evaluateAdrenalineDash({
      targetAccountId,
      hunterAccountId: attackerAccountId,
      damageAmount,
      isWilderness,
      hasActiveTrackingLicense: hasLicense,
      currentCooldownUntilUtcMs: currentCooldown,
      currentUtcMs,
    });

    if (result.granted) {
      this.targetAdrenalineCooldownUntilMs.set(targetAccountId, result.newCooldownUntilUtcMs);
    }

    return result;
  }

  /**
   * Evaluates whether Executioner Sense red particle trail should be emitted.
   */
  public checkExecutionerSense(
    targetAccountId: string,
    targetCurrentHp: number,
    viewerAccountId: string
  ): ExecutionerSenseEvaluationResult {
    const hasActiveLicense = this.isHunterTrackingTarget(viewerAccountId, targetAccountId);
    return evaluateExecutionerSense({
      targetAccountId,
      targetCurrentHp,
      viewerAccountId,
      hasActiveLicenseOnTarget: hasActiveLicense,
    });
  }

  /**
   * Handles Turn the Tables defense when a contracted target slays their hunter in wilderness.
   * - Heals target +3 hearts (6 HP, capped at targetMaxHp).
   * - Transfers min(5, hunter.balance) to target.
   * - Revokes hunter's tracking license server-side (`TURN_THE_TABLES`).
   * - Bounty on target remains intact.
   * - Target does not gain Slayer streak.
   */
  public onHunterSlainByTarget(
    params: TurnTheTablesHunterSlainParams
  ): TurnTheTablesHunterSlainResult {
    const {
      targetAccountId,
      hunterAccountId,
      hunterAvailableBalance,
      targetCurrentHp,
      targetMaxHp = DEFAULT_MAX_HP,
      isWilderness,
      timestampUtcMs = Date.now(),
    } = params;

    if (!isWilderness) {
      return deepFreeze({
        validDefense: false,
        rejectionReason: 'NOT_WILDERNESS',
      });
    }

    const hasActiveLicense = this.isHunterTrackingTarget(hunterAccountId, targetAccountId);
    if (!hasActiveLicense) {
      return deepFreeze({
        validDefense: false,
        rejectionReason: 'NO_ACTIVE_LICENSE',
      });
    }

    // Process combat settlement via core Turn the Tables
    const turnResult = resolveTurnTheTables({
      targetAccountId,
      hunterAccountId,
      hunterAvailableBalance,
      targetCurrentHp,
      targetMaxHp,
      timestampUtcMs,
    });

    // Revoke hunter's tracking license server-side
    const revokedLicense = this.revokeLicense(hunterAccountId, 'TURN_THE_TABLES', timestampUtcMs);

    return deepFreeze({
      validDefense: true,
      turnTheTablesResult: turnResult,
      revokedLicense,
    });
  }

  /**
   * Persists or exports state for crash recovery and relog cooldown protection.
   */
  public exportState(): PersistedTrackerState {
    const licenses = Array.from(this.licenses.values());
    const adrenalineCooldowns: Record<string, number> = {};
    for (const [k, v] of this.targetAdrenalineCooldownUntilMs.entries()) {
      adrenalineCooldowns[k] = v;
    }
    const samples = Array.from(this.targetSamples.values());

    return deepFreeze({
      licenses,
      adrenalineCooldowns,
      targetSamples: samples,
    });
  }

  /**
   * Restores state from persisted record.
   */
  public importState(state: PersistedTrackerState): void {
    this.licenses.clear();
    this.hunterToActiveLicenseId.clear();
    this.targetToActiveLicenseIds.clear();
    this.targetSamples.clear();
    this.targetHeartbeatLastTriggerMs.clear();
    this.targetAdrenalineCooldownUntilMs.clear();

    for (const lic of state.licenses) {
      const frozen = deepFreeze({ ...lic });
      this.licenses.set(lic.licenseId, frozen);
      if (lic.active) {
        this.hunterToActiveLicenseId.set(lic.hunterAccountId, lic.licenseId);
        let set = this.targetToActiveLicenseIds.get(lic.targetAccountId);
        if (!set) {
          set = new Set();
          this.targetToActiveLicenseIds.set(lic.targetAccountId, set);
        }
        set.add(lic.licenseId);
      }
    }

    for (const [accId, cd] of Object.entries(state.adrenalineCooldowns)) {
      this.targetAdrenalineCooldownUntilMs.set(accId, cd);
    }

    for (const sample of state.targetSamples) {
      this.targetSamples.set(sample.targetAccountId, deepFreeze({ ...sample }));
    }
  }

  /**
   * Sets/restores a specific player's persisted Adrenaline cooldown (e.g. from Bedrock dynamic property on login).
   */
  public setPlayerAdrenalineCooldown(accountId: string, cooldownUntilUtcMs: number): void {
    if (cooldownUntilUtcMs > 0) {
      this.targetAdrenalineCooldownUntilMs.set(accountId, cooldownUntilUtcMs);
    } else {
      this.targetAdrenalineCooldownUntilMs.delete(accountId);
    }
  }

  /**
   * Gets a player's active Adrenaline cooldown timestamp.
   */
  public getPlayerAdrenalineCooldown(accountId: string): number {
    return this.targetAdrenalineCooldownUntilMs.get(accountId) ?? 0;
  }
}
