import {personalCycleTerms,type CombatTermsVersion} from './competitive_policy.js';
/**
 * Central Bank & Player Economy - Streak Powers & Gladiator Ascension Logic
 *
 * Pure TypeScript state machine and calculation engine for:
 * - Slayer kills and killstreak tracking (best streak permanent retention)
 * - Domain isolation: strictly separating wilderness bounty kills from arena matches
 * - Progressive streak powers (Tiers: 0-2, 3-4, 5-6, 7-9, 10 Ascension)
 * - Arena perk suppression (strictly disabling all combat buffs inside Colosseum)
 * - Melee combat mechanics (Flame Strikes ignition, Thunderclap Crits slowness)
 * - Phoenix Defiance strictly one-time lifeline per streak
 * - Gladiator Ascension at 10 kills with Royal Treasury jackpot & bounty sweep
 *
 * SPECIFICATION CONTRACT:
 * 1. ONLY committed eligible wilderness bounty kills increment Slayer kills and current streak.
 * 2. Arena Colosseum matches (wins, losses, knockouts, draws) NEVER increment or reset wilderness
 *    streaks, and NEVER trigger Ascension or streak powers.
 * 3. Streak resets to 0 on: wilderness PvP death, wilderness PvE death (mobs/fall/lava/void),
 *    or tagged combat disconnect execution.
 * 4. killStreakBest is permanently recorded and NEVER resets (persists across deaths and Ascension).
 * 5. Rated Colosseum arena matches strictly suppress ALL streak perks: no Speed, no Night Vision,
 *    no Strength, no Flame Strikes, no Slowness, and NO Phoenix Defiance.
 * 6. Pure, immutable, deterministic functions with zero Minecraft BDS runtime dependencies.
 */

// ============================================================================
// Authoritative Constants
// ============================================================================

export const STREAK_TIER_NONE_MAX = 2;
export const STREAK_TIER_WIND_TRAIL_MIN = 3;
export const STREAK_TIER_WIND_TRAIL_MAX = 4;
export const STREAK_TIER_RAMPAGE_MIN = 5;
export const STREAK_TIER_RAMPAGE_MAX = 6;
export const STREAK_TIER_THUNDERCLAP_MIN = 7;
export const STREAK_TIER_THUNDERCLAP_MAX = 9;
export const ASCENSION_STREAK_THRESHOLD = 10;

// Economic awards & sweeps
export const ASCENSION_JACKPOT_TREASURY_COINS = 200;
export const CIVIC_BOUNTY_RAMPAGE_COINS = 50;
export const MAX_PLAYER_BOUNTY_ON_HEAD_COINS = 50;
export const MAX_ASCENSION_TOTAL_SWEEP_COINS = 300; // 200 Treasury + 50 Civic + 50 Player

// Power durations & parameters
export const TIER_3_KILL_SPEED_LEVEL = 1;
export const TIER_3_KILL_SPEED_DURATION_SECONDS = 5.0;

export const TIER_5_PASSIVE_SPEED_LEVEL = 2; // Speed II while the streak is active
export const TIER_5_FLAME_STRIKES_DURATION_SECONDS = 2.5;
// Rampage's on-kill absorption hearts are retired (owner decision, December 5). The constants stay at
// zero so saved kill-reward records from earlier builds still validate and replay as recorded.
export const TIER_5_KILL_ABSORPTION_HEARTS = 0;
export const TIER_5_KILL_ABSORPTION_HP = 0;
export const TIER_5_KILL_ABSORPTION_DURATION_SECONDS = 0;

export const TIER_7_PASSIVE_STRENGTH_LEVEL = 1; // Strength I while the streak is active
export const TIER_7_THUNDERCLAP_SLOWNESS_LEVEL = 1;
export const TIER_7_THUNDERCLAP_SLOWNESS_DURATION_SECONDS = 2.0;

export const PHOENIX_HP_RESTORED = 8; // 4 hearts = 8 HP
export const PHOENIX_SPEED_LEVEL = 2; // Speed II
export const PHOENIX_SPEED_DURATION_SECONDS = 4.0;
export const PHOENIX_KNOCKBACK_BLOCKS = 5.0;
export const PHOENIX_SOUND_CUE = 'TEMPLE_GONG' as const;

export const HUNTER_RADAR_INTERVAL_NORMAL_SECONDS = 30;
export const HUNTER_RADAR_INTERVAL_OVERDRIVE_SECONDS = 5;

// Announcement templates
export const ASCENSION_ANNOUNCEMENT_TEMPLATE = '§6[ASCENSION] {player} has achieved a 10-Kill Gladiator Ascension!';
export const RAMPAGE_ANNOUNCEMENT_TEMPLATE = '§c[RAMPAGE] {player} is on a 5-Kill Rampage! A 50-Coin Civic Bounty has been issued!';
export const KILLING_SPREE_ANNOUNCEMENT_TEMPLATE = '§e[STREAK] {player} is on a 3-Kill Streak!';
export const PHOENIX_ANNOUNCEMENT_TEMPLATE = '§6[PHOENIX] Phoenix Defiance activated! Fatal blow intercepted for {player}.';

// ============================================================================
// Types & Interfaces
// ============================================================================

export class StreakPowersError extends Error {
  public readonly code: string;
  constructor(code: string, message: string) {
    super(`[StreakPowers:${code}] ${message}`);
    this.name = 'StreakPowersError';
    this.code = code;
  }
}

/**
 * Persisted and in-memory player streak state.
 */
export interface PlayerStreakState {
  readonly accountId: string;
  readonly displayName: string;
  readonly currentStreak: number;
  readonly killStreakBest: number;
  readonly slayerKillsTotal: number;
  readonly phoenixAvailable: boolean;
  readonly phoenixConsumedThisStreak: boolean;
  readonly totalAscensions: number;
  readonly lastAscensionTimestamp?: number;
}

/**
 * Effective active powers calculated for a player based on their streak and location context.
 */
export interface EffectiveStreakPowers {
  readonly streak: number;
  readonly inArena: boolean;

  // Active persistent buffs (wilderness only)
  readonly speedBuffLevel: number;
  readonly hasNightVision: boolean;

  // Passive / on-hit combat powers
  readonly flameStrikesEnabled: boolean;
  readonly flameStrikesDurationSeconds: number;
  readonly thunderclapCritsEnabled: boolean;
  readonly thunderclapSlownessLevel: number;
  readonly thunderclapSlownessDurationSeconds: number;

  // On-kill powers
  readonly onKillSpeedLevel: number;
  readonly onKillSpeedDurationSeconds: number;
  readonly onKillHungerRefill: boolean;
  readonly onKillSaturationRefill: boolean;
  readonly onKillAbsorptionHearts: number;
  readonly onKillAbsorptionHp: number;
  readonly onKillAbsorptionDurationSeconds: number;

  // Lifeline
  readonly phoenixDefianceEligible: boolean;

  // Radar update frequency
  readonly hunterRadarIntervalSeconds: number;

  // Cosmetics & Civics
  readonly whiteWindTrail: boolean;
  readonly fieryAura: boolean;
  readonly civicBountyQualified: boolean;
}

/**
 * Result of evaluating a melee weapon hit.
 */
export interface MeleeHitEffects {
  readonly inArena: boolean;
  readonly igniteEnemies: boolean;
  readonly igniteDurationSeconds: number;
  readonly inflictSlowness: boolean;
  readonly slownessLevel: number;
  readonly slownessDurationSeconds: number;
}

/**
 * Context provided when processing a wilderness bounty kill.
 */
export interface WildernessBountyKillContext {
  readonly killerAccountId: string;
  readonly killerDisplayName: string;
  readonly victimAccountId: string;
  readonly victimDisplayName: string;
  readonly isEligibleWildernessBounty: boolean;
  readonly inArena?: boolean;
  readonly activeCivicBountyOnKiller?: number;
  readonly activePlayerBountyOnKiller?: number;
  readonly timestamp: number;
  /** Recorded cycle promises, never inferred from the current server defaults. */
  readonly cashTerms?: {readonly funded:boolean}&(
    {readonly termsVersion:CombatTermsVersion}|
    {readonly civicHunterCoins:25|50;readonly ascensionCoins:100|200}
  );
}

/**
 * Immediate buffs granted upon achieving an eligible kill.
 */
export interface KillRewards {
  readonly speedGranted: boolean;
  readonly speedLevel: number;
  readonly speedDurationSeconds: number;
  readonly hungerRefilled: boolean;
  readonly saturationRefilled: boolean;
  readonly absorptionGranted: boolean;
  readonly absorptionHearts: number;
  readonly absorptionHp: number;
  readonly absorptionDurationSeconds: number;
  readonly absorptionRefreshOnly: boolean;
}

/**
 * Hall of Fame induction record for 10-kill Gladiator Ascension.
 */
export interface HallOfFameEntry {
  readonly inductionId: string;
  readonly accountId: string;
  readonly displayName: string;
  readonly timestamp: number;
  readonly streakRetired: number;
  readonly treasuryRewardCoins: number;
  readonly civicBountySweptCoins: number;
  readonly playerBountySweptCoins: number;
  readonly totalCoinsAwarded: number;
  readonly slayerKillsTotal: number;
  readonly ascensionNumber: number;
}

/**
 * Full settlement details when Ascension triggers.
 */
export interface AscensionResult {
  readonly achieved: boolean;
  readonly treasuryJackpotCoins: number;
  readonly civicBountySweptCoins: number;
  readonly playerBountySweptCoins: number;
  readonly totalCoinsAwarded: number;
  readonly globalAnnouncement: string;
  readonly hallOfFameEntry: HallOfFameEntry;
  readonly activeBountiesCleared: boolean;
}

/**
 * Comprehensive result of processing a wilderness bounty kill.
 */
export interface StreakKillResult {
  readonly success: boolean;
  readonly ineligibleReason?:
    | 'NOT_ELIGIBLE_WILDERNESS_BOUNTY'
    | 'ARENA_MATCH_ISOLATED'
    | 'SELF_KILL_DISALLOWED'
    | 'INVALID_INPUT';
  readonly previousState: PlayerStreakState;
  readonly newState: PlayerStreakState;
  readonly killRewards: KillRewards | null;
  readonly isKillingSpree: boolean;
  readonly killingSpreeAnnouncement: string | null;
  readonly isRampage: boolean;
  readonly rampageAnnouncement: string | null;
  readonly civicBountyStaked: boolean;
  readonly civicBountyAmount: number;
  readonly isAscension: boolean;
  readonly ascensionResult: AscensionResult | null;
  readonly effectivePowers: EffectiveStreakPowers;
}

/**
 * Valid death causes that reset wilderness streak.
 */
export type StreakResetCause =
  | 'WILDERNESS_PVP_DEATH'
  | 'WILDERNESS_PVE_DEATH'
  | 'TAGGED_DISCONNECT_EXECUTION';

/**
 * Result of resetting a streak on death or disconnect execution.
 */
export interface StreakResetResult {
  readonly resetOccurred: boolean;
  readonly cause: StreakResetCause;
  readonly previousStreak: number;
  readonly newState: PlayerStreakState;
  readonly effectivePowers: EffectiveStreakPowers;
}

/**
 * Result of Phoenix Defiance lifeline invocation check.
 */
export interface PhoenixLifelineResult {
  readonly triggered: boolean;
  readonly reason?: 'SUPPRESSED_IN_ARENA' | 'INSUFFICIENT_STREAK' | 'ALREADY_CONSUMED_THIS_STREAK';
  readonly updatedState: PlayerStreakState;
  readonly effects?: {
    readonly damageIntercepted: boolean;
    readonly hpRestored: number;
    readonly speedLevel: number;
    readonly speedDurationSeconds: number;
    readonly knockbackPushBlocks: number;
    readonly soundCue: 'TEMPLE_GONG';
    readonly announcement: string;
  };
}

/**
 * Colosseum arena match outcome types.
 */
export type ArenaMatchOutcomeType = 'WIN' | 'LOSS' | 'KNOCKOUT' | 'DRAW';

export interface ArenaMatchOutcome {
  readonly accountId: string;
  readonly outcomeType: ArenaMatchOutcomeType;
  readonly timestamp: number;
}

export interface ArenaMatchResult {
  readonly isolated: true;
  readonly stateUnchanged: true;
  readonly previousState: PlayerStreakState;
  readonly newState: PlayerStreakState;
  readonly message: string;
}

// ============================================================================
// Validation & Formatting Helpers
// ============================================================================

export function assertSafeInteger(val: unknown, name: string): asserts val is number {
  if (typeof val !== 'number' || !Number.isSafeInteger(val)) {
    throw new StreakPowersError('INVALID_INPUT', `${name} must be a safe integer: received ${String(val)}`);
  }
}

export function formatAscensionAnnouncement(playerName: string): string {
  const safeName = playerName.trim() || 'Unknown Fighter';
  return ASCENSION_ANNOUNCEMENT_TEMPLATE.replace('{player}', safeName);
}

export function formatRampageAnnouncement(playerName: string): string {
  const safeName = playerName.trim() || 'Unknown Fighter';
  return RAMPAGE_ANNOUNCEMENT_TEMPLATE.replace('{player}', safeName);
}

export function formatKillingSpreeAnnouncement(playerName: string): string {
  const safeName = playerName.trim() || 'Unknown Fighter';
  return KILLING_SPREE_ANNOUNCEMENT_TEMPLATE.replace('{player}', safeName);
}

export function formatPhoenixAnnouncement(playerName: string): string {
  const safeName = playerName.trim() || 'Unknown Fighter';
  return PHOENIX_ANNOUNCEMENT_TEMPLATE.replace('{player}', safeName);
}

// ============================================================================
// State Creation & Immutability
// ============================================================================

/**
 * Creates a clean, initial PlayerStreakState.
 */
export function createInitialStreakState(accountId: string, displayName = ''): PlayerStreakState {
  if (!accountId || typeof accountId !== 'string' || accountId.trim().length === 0) {
    throw new StreakPowersError('INVALID_ACCOUNT_ID', 'accountId must be a non-empty string');
  }

  return Object.freeze({
    accountId: accountId.trim(),
    displayName: typeof displayName === 'string' ? displayName.trim() : '',
    currentStreak: 0,
    killStreakBest: 0,
    slayerKillsTotal: 0,
    phoenixAvailable: false,
    phoenixConsumedThisStreak: false,
    totalAscensions: 0,
  });
}

/**
 * Returns a deeply frozen clone of a streak state.
 */
export function freezeStreakState(state: PlayerStreakState): PlayerStreakState {
  return Object.freeze({
    accountId: state.accountId,
    displayName: state.displayName,
    currentStreak: state.currentStreak,
    killStreakBest: state.killStreakBest,
    slayerKillsTotal: state.slayerKillsTotal,
    phoenixAvailable: state.phoenixAvailable,
    phoenixConsumedThisStreak: state.phoenixConsumedThisStreak,
    totalAscensions: state.totalAscensions,
    ...(state.lastAscensionTimestamp !== undefined ? { lastAscensionTimestamp: state.lastAscensionTimestamp } : {}),
  });
}

// ============================================================================
// Core Calculation Functions
// ============================================================================

/**
 * Pure function returning active perks according to streak and arena status.
 *
 * SPECIFICATION CONTRACT:
 * - Rated Colosseum arena matches strictly suppress ALL streak perks:
 *   no Speed, no Night Vision, no Strength, no Flame Strikes, no Slowness, and NO Phoenix Defiance.
 * - In wilderness:
 *   - streak 0-2: No special powers.
 *   - streak 3-4: On kill Speed I (5s) + full hunger and saturation refill; white wind trail.
 *   - streak 5-6: Speed II + Night Vision while active; Melee Flame Strikes (2.5s); on kill full hunger and
 *                 saturation refill. White wind trail. Civic bounty qualified. (No absorption hearts, no fiery aura.)
 *   - streak 7-9: Strength I while active. Jump crits inflict Slowness I (2s). Phoenix Defiance lifeline eligible.
 *                 Hunter radar 5s overdrive. Plus all streak 5-6 perks.
 * Strength is reported by passiveStrengthLevel(), not by this record, so saved recovery records keep
 * the same fields and stay readable by earlier builds during a rollback.
 *   - streak 10+: All powers of streak 7-9 (prior to Ascension retirement).
 */
export function evaluateEffectivePowers(
  streak: number,
  inArena: boolean,
  phoenixConsumed = false
): EffectiveStreakPowers {
  const safeStreak = typeof streak === 'number' && Number.isSafeInteger(streak) ? Math.max(0, streak) : 0;

  // ARENA PERK SUPPRESSION: Rated arena suppresses ALL perks unconditionally.
  if (inArena) {
    return Object.freeze({
      streak: safeStreak,
      inArena: true,
      speedBuffLevel: 0,
      hasNightVision: false,
      flameStrikesEnabled: false,
      flameStrikesDurationSeconds: 0,
      thunderclapCritsEnabled: false,
      thunderclapSlownessLevel: 0,
      thunderclapSlownessDurationSeconds: 0,
      onKillSpeedLevel: 0,
      onKillSpeedDurationSeconds: 0,
      onKillHungerRefill: false,
      onKillSaturationRefill: false,
      onKillAbsorptionHearts: 0,
      onKillAbsorptionHp: 0,
      onKillAbsorptionDurationSeconds: 0,
      phoenixDefianceEligible: false,
      hunterRadarIntervalSeconds: HUNTER_RADAR_INTERVAL_NORMAL_SECONDS,
      whiteWindTrail: false,
      fieryAura: false,
      civicBountyQualified: false,
    });
  }

  // Wilderness powers progression
  const tier3Plus = safeStreak >= STREAK_TIER_WIND_TRAIL_MIN;
  const tier5Plus = safeStreak >= STREAK_TIER_RAMPAGE_MIN;
  const tier7Plus = safeStreak >= STREAK_TIER_THUNDERCLAP_MIN;

  return Object.freeze({
    streak: safeStreak,
    inArena: false,

    // Active buffs while streak maintained
    speedBuffLevel: tier5Plus ? TIER_5_PASSIVE_SPEED_LEVEL : 0,
    hasNightVision: tier5Plus,

    // Passive combat powers
    flameStrikesEnabled: tier5Plus,
    flameStrikesDurationSeconds: tier5Plus ? TIER_5_FLAME_STRIKES_DURATION_SECONDS : 0,
    thunderclapCritsEnabled: tier7Plus,
    thunderclapSlownessLevel: tier7Plus ? TIER_7_THUNDERCLAP_SLOWNESS_LEVEL : 0,
    thunderclapSlownessDurationSeconds: tier7Plus ? TIER_7_THUNDERCLAP_SLOWNESS_DURATION_SECONDS : 0,

    // On-kill powers
    // At streak 3-4, kill grants 5s Speed I. At streak 5+, permanent Speed I is already active.
    onKillSpeedLevel: tier3Plus && !tier5Plus ? TIER_3_KILL_SPEED_LEVEL : 0,
    onKillSpeedDurationSeconds: tier3Plus && !tier5Plus ? TIER_3_KILL_SPEED_DURATION_SECONDS : 0,
    onKillHungerRefill: tier3Plus,
    onKillSaturationRefill: tier3Plus,
    // Absorption hearts are retired at every tier.
    onKillAbsorptionHearts: 0,
    onKillAbsorptionHp: 0,
    onKillAbsorptionDurationSeconds: 0,

    // Lifeline: eligible if streak >= 7 and not yet consumed
    phoenixDefianceEligible: tier7Plus && !phoenixConsumed,

    // Hunter Radar Overdrive: accelerates from 30s to 5s at streak 7+
    hunterRadarIntervalSeconds: tier7Plus
      ? HUNTER_RADAR_INTERVAL_OVERDRIVE_SECONDS
      : HUNTER_RADAR_INTERVAL_NORMAL_SECONDS,

    // Cosmetics & Civics
    whiteWindTrail: tier3Plus,
    // The fiery aura is retired at every tier; the field stays for saved-record compatibility.
    fieryAura: false,
    civicBountyQualified: tier5Plus,
  });
}

/**
 * Strength amplifier level granted while a wilderness streak is active: Strength I at 7+ kills,
 * none below 7 or in the Colosseum.
 */
export function passiveStrengthLevel(streak: number, inArena: boolean): number {
  if (inArena || typeof streak !== 'number' || !Number.isSafeInteger(streak)) return 0;
  return streak >= STREAK_TIER_THUNDERCLAP_MIN ? TIER_7_PASSIVE_STRENGTH_LEVEL : 0;
}

/**
 * Pure evaluation of a melee strike for passive combat powers.
 * Evaluates Flame Strikes (streak >= 5) and Thunderclap Crits (streak >= 7 jump crits).
 * Suppressed completely inside arena.
 */
export function evaluateMeleeHit(
  streak: number,
  inArena: boolean,
  isJumpCrit: boolean
): MeleeHitEffects {
  if (inArena) {
    return Object.freeze({
      inArena: true,
      igniteEnemies: false,
      igniteDurationSeconds: 0,
      inflictSlowness: false,
      slownessLevel: 0,
      slownessDurationSeconds: 0,
    });
  }

  const safeStreak = typeof streak === 'number' && Number.isSafeInteger(streak) ? Math.max(0, streak) : 0;
  const flameStrikes = safeStreak >= STREAK_TIER_RAMPAGE_MIN;
  const thunderclap = safeStreak >= STREAK_TIER_THUNDERCLAP_MIN && Boolean(isJumpCrit);

  return Object.freeze({
    inArena: false,
    igniteEnemies: flameStrikes,
    igniteDurationSeconds: flameStrikes ? TIER_5_FLAME_STRIKES_DURATION_SECONDS : 0,
    inflictSlowness: thunderclap,
    slownessLevel: thunderclap ? TIER_7_THUNDERCLAP_SLOWNESS_LEVEL : 0,
    slownessDurationSeconds: thunderclap ? TIER_7_THUNDERCLAP_SLOWNESS_DURATION_SECONDS : 0,
  });
}

/**
 * Checks whether Phoenix Defiance can trigger.
 */
export function canTriggerPhoenix(state: PlayerStreakState, inArena: boolean): boolean {
  if (inArena) return false;
  return state.currentStreak >= STREAK_TIER_THUNDERCLAP_MIN && state.phoenixAvailable && !state.phoenixConsumedThisStreak;
}

/**
 * Evaluates and executes the Phoenix Defiance lifeline check when a fatal hit is intercepted.
 *
 * SPECIFICATION CONTRACT:
 * - Strictly ONE-TIME per streak lifeline.
 * - When fatal hit would occur in wilderness:
 *   - Intercept damage (player survives)
 *   - Push enemies ~5 blocks
 *   - Restore 4 hearts (8 HP)
 *   - Grant Speed II for 4 seconds
 *   - Play temple gong sound cue
 *   - Once consumed, CANNOT trigger again on this streak.
 * - Strictly suppressed in Arena Colosseum (fatal blow proceeds, no Phoenix).
 */
export function processPhoenixLifeline(
  state: PlayerStreakState,
  inArena: boolean
): PhoenixLifelineResult {
  if (inArena) {
    return Object.freeze({
      triggered: false,
      reason: 'SUPPRESSED_IN_ARENA',
      updatedState: state,
    });
  }

  if (state.currentStreak < STREAK_TIER_THUNDERCLAP_MIN) {
    return Object.freeze({
      triggered: false,
      reason: 'INSUFFICIENT_STREAK',
      updatedState: state,
    });
  }

  if (state.phoenixConsumedThisStreak || !state.phoenixAvailable) {
    return Object.freeze({
      triggered: false,
      reason: 'ALREADY_CONSUMED_THIS_STREAK',
      updatedState: state,
    });
  }

  // Lifeline succeeds!
  const updatedState: PlayerStreakState = Object.freeze({
    accountId: state.accountId,
    displayName: state.displayName,
    currentStreak: state.currentStreak,
    killStreakBest: state.killStreakBest,
    slayerKillsTotal: state.slayerKillsTotal,
    phoenixAvailable: false,
    phoenixConsumedThisStreak: true,
    totalAscensions: state.totalAscensions,
    ...(state.lastAscensionTimestamp !== undefined ? { lastAscensionTimestamp: state.lastAscensionTimestamp } : {}),
  });

  return Object.freeze({
    triggered: true,
    updatedState,
    effects: Object.freeze({
      damageIntercepted: true,
      hpRestored: PHOENIX_HP_RESTORED,
      speedLevel: PHOENIX_SPEED_LEVEL,
      speedDurationSeconds: PHOENIX_SPEED_DURATION_SECONDS,
      knockbackPushBlocks: PHOENIX_KNOCKBACK_BLOCKS,
      soundCue: PHOENIX_SOUND_CUE,
      announcement: formatPhoenixAnnouncement(state.displayName || state.accountId),
    }),
  });
}

/**
 * Resets streak to 0 upon death or tagged disconnect execution.
 *
 * SPECIFICATION CONTRACT:
 * - Resets currentStreak to 0.
 * - Resets phoenixAvailable and phoenixConsumedThisStreak to false (ready for next streak).
 * - killStreakBest is PERMANENTLY recorded and NEVER resets!
 * - slayerKillsTotal is PERMANENTLY preserved and never decreases.
 */
export function processStreakReset(
  state: PlayerStreakState,
  cause: StreakResetCause
): StreakResetResult {
  const previousStreak = state.currentStreak;
  const newBest = Math.max(state.killStreakBest, previousStreak);

  const newState: PlayerStreakState = Object.freeze({
    accountId: state.accountId,
    displayName: state.displayName,
    currentStreak: 0,
    killStreakBest: newBest,
    slayerKillsTotal: state.slayerKillsTotal,
    phoenixAvailable: false,
    phoenixConsumedThisStreak: false,
    totalAscensions: state.totalAscensions,
    ...(state.lastAscensionTimestamp !== undefined ? { lastAscensionTimestamp: state.lastAscensionTimestamp } : {}),
  });

  const effectivePowers = evaluateEffectivePowers(0, false, false);

  return Object.freeze({
    resetOccurred: previousStreak > 0,
    cause,
    previousStreak,
    newState,
    effectivePowers,
  });
}

/**
 * Handles Arena Colosseum match outcome.
 *
 * SPECIFICATION CONTRACT:
 * - Arena Colosseum matches (wins, losses, knockouts, draws) NEVER increment or reset wilderness streaks,
 *   and NEVER trigger Ascension or streak powers.
 * - State is 100% unchanged.
 */
export function processArenaMatch(
  state: PlayerStreakState,
  outcome: ArenaMatchOutcome
): ArenaMatchResult {
  return Object.freeze({
    isolated: true,
    stateUnchanged: true,
    previousState: state,
    newState: state,
    message: `Arena match outcome '${outcome.outcomeType}' strictly isolated; wilderness streak maintained at ${state.currentStreak}.`,
  });
}

export function streakKillRewards(newStreak: number): KillRewards | null {
  if (newStreak >= ASCENSION_STREAK_THRESHOLD) return null;
  if (newStreak >= STREAK_TIER_RAMPAGE_MIN) {
    // Streak 5+: full hunger and saturation refill. Passive Speed II is already active; no absorption.
    return Object.freeze({
      speedGranted: false,
      speedLevel: 0,
      speedDurationSeconds: 0,
      hungerRefilled: true,
      saturationRefilled: true,
      absorptionGranted: false,
      absorptionHearts: 0,
      absorptionHp: 0,
      absorptionDurationSeconds: 0,
      absorptionRefreshOnly: false,
    });
  }
  if (newStreak >= STREAK_TIER_WIND_TRAIL_MIN) {
    // Streak 3-4: Speed I (5s) + hunger refill
    return Object.freeze({
      speedGranted: true,
      speedLevel: TIER_3_KILL_SPEED_LEVEL,
      speedDurationSeconds: TIER_3_KILL_SPEED_DURATION_SECONDS,
      hungerRefilled: true,
      saturationRefilled: true,
      absorptionGranted: false,
      absorptionHearts: 0,
      absorptionHp: 0,
      absorptionDurationSeconds: 0,
      absorptionRefreshOnly: false,
    });
  }
  return null;
}

/**
 * Processes an eligible wilderness bounty kill and performs state progression & Ascension logic.
 *
 * SPECIFICATION CONTRACT:
 * 1. ONLY committed eligible wilderness bounty kills increment Slayer kills and current streak.
 * 2. Ineligible kills (non-bounty, arena, self-kills) produce zero changes.
 * 3. Kill rewards:
 *    - Streak 3-4: Speed I (5s) + full hunger/saturation refill.
 *    - Streak 5-6: full hunger/saturation refill (passive Speed II and Night Vision are already active).
 *                  5th kill triggers Rampage announcement & 50-coin civic bounty qualification.
 *    - Streak 7-9: Strength I, jump-crit Slowness I (2s), Phoenix Defiance armed (if not yet consumed), radar overdrive.
 *    - Streak 10: Gladiator Ascension!
 *      - 200-Coin Ascension Jackpot from Royal Treasury.
 *      - Sweeps active bounty on player's head (50 civic + up to 50 player = up to 300 coins).
 *      - Global announcement: §6[ASCENSION] <Player> has achieved a 10-Kill Gladiator Ascension!
 *      - Inducted into Hall of Fame.
 *      - Graceful retirement: current streak and streak powers reset to 0; best streak permanently retained as at least 10.
 */
export function processWildernessBountyKill(
  state: PlayerStreakState,
  context: WildernessBountyKillContext
): StreakKillResult {
  // Input validations
  if (context.inArena) {
    return Object.freeze({
      success: false,
      ineligibleReason: 'ARENA_MATCH_ISOLATED',
      previousState: state,
      newState: state,
      killRewards: null,
      isKillingSpree: false,
      killingSpreeAnnouncement: null,
      isRampage: false,
      rampageAnnouncement: null,
      civicBountyStaked: false,
      civicBountyAmount: 0,
      isAscension: false,
      ascensionResult: null,
      effectivePowers: evaluateEffectivePowers(state.currentStreak, true, state.phoenixConsumedThisStreak),
    });
  }

  if (!context.isEligibleWildernessBounty) {
    return Object.freeze({
      success: false,
      ineligibleReason: 'NOT_ELIGIBLE_WILDERNESS_BOUNTY',
      previousState: state,
      newState: state,
      killRewards: null,
      isKillingSpree: false,
      killingSpreeAnnouncement: null,
      isRampage: false,
      rampageAnnouncement: null,
      civicBountyStaked: false,
      civicBountyAmount: 0,
      isAscension: false,
      ascensionResult: null,
      effectivePowers: evaluateEffectivePowers(state.currentStreak, false, state.phoenixConsumedThisStreak),
    });
  }

  if (context.killerAccountId === context.victimAccountId) {
    return Object.freeze({
      success: false,
      ineligibleReason: 'SELF_KILL_DISALLOWED',
      previousState: state,
      newState: state,
      killRewards: null,
      isKillingSpree: false,
      killingSpreeAnnouncement: null,
      isRampage: false,
      rampageAnnouncement: null,
      civicBountyStaked: false,
      civicBountyAmount: 0,
      isAscension: false,
      ascensionResult: null,
      effectivePowers: evaluateEffectivePowers(state.currentStreak, false, state.phoenixConsumedThisStreak),
    });
  }

  // Valid, committed eligible wilderness bounty kill!
  const previousStreak = state.currentStreak;
  const newStreak = previousStreak + 1;
  const newSlayerKills = state.slayerKillsTotal + 1;
  const newBestStreak = Math.max(state.killStreakBest, newStreak);

  // Milestone triggers
  const isKillingSpree = newStreak === STREAK_TIER_WIND_TRAIL_MIN; // Streak 3
  const isRampage = newStreak === STREAK_TIER_RAMPAGE_MIN; // Streak 5
  const isAscension = newStreak >= ASCENSION_STREAK_THRESHOLD; // Streak 10

  const killerName = context.killerDisplayName.trim() || state.displayName.trim() || state.accountId;

  const killingSpreeAnnouncement = isKillingSpree ? formatKillingSpreeAnnouncement(killerName) : null;
  const recorded=context.cashTerms;
  const terms=!recorded?personalCycleTerms(1):'termsVersion' in recorded?personalCycleTerms(recorded.termsVersion):
    ([1,2] as const).map(personalCycleTerms).find(term=>
      term.civicHunterCoins===recorded.civicHunterCoins&&term.ascensionCoins===recorded.ascensionCoins);
  if(!terms||(recorded&&typeof recorded.funded!=='boolean'))throw new StreakPowersError('INVALID_INPUT','Invalid recorded cash terms');
  const cash={...terms,funded:recorded?.funded??true};
  const rampageAnnouncement = isRampage ? (context.cashTerms
    ? `§c[RAMPAGE] ${killerName} is on a 5-Kill Rampage!${cash.funded?` A ${cash.civicHunterCoins}-Coin Civic Bounty has been issued!`:' This cycle has no Treasury cash rewards.'}`
    : formatRampageAnnouncement(killerName)) : null;
  const civicBountyStaked = isRampage&&cash.funded;
  const civicBountyAmount = civicBountyStaked ? cash.civicHunterCoins : 0;

  // Phoenix lifeline management:
  // Arms when entering streak 7+ if not already consumed on this streak.
  let phoenixAvailable = state.phoenixAvailable;
  let phoenixConsumedThisStreak = state.phoenixConsumedThisStreak;

  if (newStreak >= STREAK_TIER_THUNDERCLAP_MIN && !phoenixConsumedThisStreak) {
    phoenixAvailable = true;
  }

  const killRewards = streakKillRewards(newStreak);

  // Handle Ascension if 10th kill reached
  if (isAscension) {
    // Sweeps active bounty on player's head (50 civic + up to 50 player)
    // CRITICAL: require exact verified active civic hold evidence!
    // If not explicitly provided, strictly default to 0 (never invent an unfunded 50-coin hold).
    const rawCivicBounty = context.activeCivicBountyOnKiller;
    const civicBountySwept = typeof rawCivicBounty === 'number' && Number.isSafeInteger(rawCivicBounty)
      ? Math.max(0, Math.min(rawCivicBounty, cash.civicHunterCoins))
      : 0;

    const rawPlayerBounty = context.activePlayerBountyOnKiller;
    const playerBountySwept = typeof rawPlayerBounty === 'number' && Number.isSafeInteger(rawPlayerBounty)
      ? Math.max(0, Math.min(rawPlayerBounty, MAX_PLAYER_BOUNTY_ON_HEAD_COINS))
      : 0;

    const treasuryJackpotCoins = cash.funded?cash.ascensionCoins:0;
    const totalCoinsAwarded = treasuryJackpotCoins + civicBountySwept + playerBountySwept; // 200 + civic + player

    const globalAnnouncement = recorded
      ? `§6[ASCENSION] ${killerName} reached Ascension! ${treasuryJackpotCoins>0?`Treasury prize: ${treasuryJackpotCoins} coins.`:'This cycle had no backed Treasury prize.'}`
      : formatAscensionAnnouncement(killerName);

    const hallOfFameEntry: HallOfFameEntry = Object.freeze({
      inductionId: `hof_${state.accountId}_${context.timestamp}`,
      accountId: state.accountId,
      displayName: killerName,
      timestamp: context.timestamp,
      streakRetired: ASCENSION_STREAK_THRESHOLD,
      treasuryRewardCoins: treasuryJackpotCoins,
      civicBountySweptCoins: civicBountySwept,
      playerBountySweptCoins: playerBountySwept,
      totalCoinsAwarded,
      slayerKillsTotal: newSlayerKills,
      ascensionNumber: state.totalAscensions + 1,
    });

    const hasBountiesToClear = civicBountySwept > 0 || playerBountySwept > 0;
    const ascensionResult: AscensionResult = Object.freeze({
      achieved: true,
      treasuryJackpotCoins,
      civicBountySweptCoins: civicBountySwept,
      playerBountySweptCoins: playerBountySwept,
      totalCoinsAwarded,
      globalAnnouncement,
      hallOfFameEntry,
      activeBountiesCleared: hasBountiesToClear,
    });

    // Graceful retirement:
    // current streak and streak powers reset to 0;
    // best streak permanently retained as at least 10!
    const retiredState: PlayerStreakState = Object.freeze({
      accountId: state.accountId,
      displayName: killerName,
      currentStreak: 0,
      killStreakBest: Math.max(newBestStreak, ASCENSION_STREAK_THRESHOLD),
      slayerKillsTotal: newSlayerKills,
      phoenixAvailable: false,
      phoenixConsumedThisStreak: false,
      totalAscensions: state.totalAscensions + 1,
      lastAscensionTimestamp: context.timestamp,
    });

    const effectivePowers = evaluateEffectivePowers(0, false, false);

    return Object.freeze({
      success: true,
      previousState: state,
      newState: retiredState,
      killRewards: null, // retired upon Ascension
      isKillingSpree: false,
      killingSpreeAnnouncement: null,
      isRampage: false,
      rampageAnnouncement: null,
      civicBountyStaked: false,
      civicBountyAmount: 0,
      isAscension: true,
      ascensionResult,
      effectivePowers,
    });
  }

  // Non-ascension normal streak advancement (1 to 9)
  const advancedState: PlayerStreakState = Object.freeze({
    accountId: state.accountId,
    displayName: killerName,
    currentStreak: newStreak,
    killStreakBest: newBestStreak,
    slayerKillsTotal: newSlayerKills,
    phoenixAvailable,
    phoenixConsumedThisStreak,
    totalAscensions: state.totalAscensions,
    ...(state.lastAscensionTimestamp !== undefined ? { lastAscensionTimestamp: state.lastAscensionTimestamp } : {}),
  });

  const effectivePowers = evaluateEffectivePowers(newStreak, false, phoenixConsumedThisStreak);

  return Object.freeze({
    success: true,
    previousState: state,
    newState: advancedState,
    killRewards,
    isKillingSpree,
    killingSpreeAnnouncement,
    isRampage,
    rampageAnnouncement,
    civicBountyStaked,
    civicBountyAmount,
    isAscension: false,
    ascensionResult: null,
    effectivePowers,
  });
}
