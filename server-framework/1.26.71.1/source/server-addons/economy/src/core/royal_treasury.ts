/**
 * Central Bank & Player Economy - Royal Event Treasury ($T_{\text{royal}}$)
 *
 * SPECIFICATION & INVARIANTS:
 * 1. Vault Diamond Backing:
 *    - All treasury liabilities are backed by physical vault diamonds:
 *      T_royal = freeTreasury + reservedAscension + ascensionClaims
 *    - Backing ratio: 1 diamond = 10 coins mint value.
 *    - Initial Genesis Seed: 12,800 coins backed by 1,280 verified diamonds.
 *
 * 2. Macro-Monetary Conservation Law:
 *    C + J_jobs + J_arena + J_bounty + L_daily + L_mega + T_royal + B = 10 * R
 *    where:
 *      C: Circulating player coins (account balances)
 *      J_jobs: Job / request escrow
 *      J_arena: Arena stakes escrow
 *      J_bounty: Civic & player bounty escrow
 *      L_daily = dailyFunding + dailyReserved + dailyClaims
 *      L_mega = megaReservedPrize + megaPrizeClaims + megaRefundLiabilities
 *      T_royal = freeTreasury + reservedAscension + ascensionClaims
 *      B: Cumulative burned coins (unspendable)
 *      R: Native vault reserve diamonds
 *
 * 3. Diamond Replenishment:
 *    - Verified administrative deposit of D diamonds adds 10*D coins to freeTreasury
 *      and increments vault diamonds R by D.
 *    - Macro delta: delta(T_royal) = +10D, delta(R) = +D, preserving delta(T_royal) = 10 * delta(R).
 *
 * 4. Event Commitments from Treasury:
 *    - Civic Bounty: 50 coins reserved from freeTreasury into J_bounty upon 5-kill Rampage.
 *    - Gladiator Ascension: 200 coins reserved from freeTreasury into reservedAscension
 *      upon 10-kill Ascension. On qualifying settlement, moves to ascensionClaims or player balance.
 *    - Mega Jackpot: 200 coins reserved from freeTreasury into L_mega (megaReservedPrize)
 *      at the start of the weekly Saturday Mega round.
 *
 * 5. Date-Aware Commercial Fee Routing:
 *    - Sunday through Friday (00:00:00 to 23:59:59 America/Chicago):
 *      Commercial fees route to Daily Lottery funding pot (cap 100), overflow replenishes Treasury.
 *    - Saturday (00:00:00 to 23:59:59 America/Chicago):
 *      ALL commercial fees route 100% to Royal Treasury (freeTreasury).
 *      Saturday Daily Lottery and its ticket sales are disabled.
 *
 * 6. Immutability & Safety:
 *    - Pure functional methods with zero outside side-effects.
 *    - Deeply frozen immutable objects returned from all operations.
 *    - Strict safe integer arithmetic, fail-closed solvency and low-water alerts.
 */

import { STARTING_TREASURY_COINS, STARTING_TREASURY_DIAMONDS, TREASURY_LOW_FREE_COINS } from './treasury_policy.js';
import {
  utcEpochToChicagoCivil,
  dayOfWeek,
  assertValidEpoch,
} from './lottery_schedule.js';

// ============================================================================
// Authoritative Constants
// ============================================================================

export const INITIAL_TREASURY_SEED_COINS = STARTING_TREASURY_COINS;
export const INITIAL_TREASURY_BACKING_DIAMONDS = STARTING_TREASURY_DIAMONDS;
export const DIAMOND_TO_COIN_MINT_RATE = 10;

export const CIVIC_BOUNTY_RESERVATION_COINS = 50;
export const GLADIATOR_ASCENSION_RESERVATION_COINS = 200;
export const MEGA_JACKPOT_RESERVATION_COINS = 200;

export const DAILY_LOTTERY_CAP_COINS = 100;
export const DEFAULT_TREASURY_LOW_WATER_THRESHOLD = TREASURY_LOW_FREE_COINS;

export const SATURDAY_DAY_OF_WEEK = 6;

export const VALID_COMMERCIAL_FEE_SOURCES = Object.freeze([
  'marketTax',
  'withdrawal',
  'stallOpening',
  'stallUpgrade',
  'requestUpgrade',
  'arenaFee',
  'bountyFee',
  'trackerLicense',
] as const);

// ============================================================================
// Domain Types & Interfaces
// ============================================================================

export type CommercialFeeSource = (typeof VALID_COMMERCIAL_FEE_SOURCES)[number];

export interface RoyalTreasuryState {
  /** Unreserved coins available in Royal Treasury for new commitments */
  readonly freeTreasury: number;
  /** Coins reserved for wilderness Gladiator Ascension (200 per active ascension candidate) */
  readonly reservedAscension: number;
  /** Coins held for pending Ascension claims (e.g. offline/cap-blocked ascenders) */
  readonly ascensionClaims: number;
  /** Total backing reserve diamonds in native vault (R). 1 diamond = 10 coins */
  readonly backingDiamonds: number;
  /** Monotonic revision number */
  readonly revision: number;
}

/**
 * Full macro-economic ledger snapshot for verifying system-wide monetary conservation:
 * C + J_jobs + J_arena + J_bounty + L_daily + L_mega + T_royal + B === 10 * R
 */
export interface MacroEconomyLedger {
  /** Circulating player coins (account balances) */
  readonly C: number;
  /** Job / request escrow */
  readonly J_jobs: number;
  /** Arena stakes escrow */
  readonly J_arena: number;
  /** Civic & player bounty escrow */
  readonly J_bounty: number;
  /** Daily lottery pot + claims */
  readonly L_daily: number;
  /** Mega lottery pot + claims + refund liabilities */
  readonly L_mega: number;
  /** Royal event treasury liabilities (freeTreasury + reservedAscension + ascensionClaims) */
  readonly T_royal: number;
  /** Cumulative burned coins (unspendable) */
  readonly B: number;
  /** Native vault reserve diamonds */
  readonly R: number;
}

/**
 * Monetary transaction deltas representing balance changes across all economy sectors.
 * Preserves macro-conservation:
 * deltaC + deltaJ_jobs + deltaJ_arena + deltaJ_bounty + deltaL_daily + deltaL_mega + deltaT_royal + deltaB === 10 * deltaR
 */
export interface MacroMonetaryDeltas {
  readonly deltaC: number;
  readonly deltaJ_jobs: number;
  readonly deltaJ_arena: number;
  readonly deltaJ_bounty: number;
  readonly deltaL_daily: number;
  readonly deltaL_mega: number;
  readonly deltaT_royal: number;
  readonly deltaB: number;
  readonly deltaR: number;
}

export interface ReplenishmentAuditInfo {
  readonly operatorId: string;
  readonly operationId: string;
  readonly timestampMs: number;
  readonly note?: string;
}

export interface DateAwareFeeRoutingResult {
  readonly epochMs: number;
  readonly dateKey: string;
  readonly dayOfWeek: number;
  readonly isSaturdayChicago: boolean;
  readonly grossFee: number;
  readonly feeSource: CommercialFeeSource;
  readonly destination: 'ROYAL_TREASURY' | 'DAILY_LOTTERY';
  readonly fundedDaily: number;
  readonly fundedTreasury: number;
  readonly burnedCoins: number;
  readonly nextDailyPot: number;
  readonly nextFreeTreasury: number;
  readonly deltas: MacroMonetaryDeltas;
}

export type TreasuryHealthStatus = 'HEALTHY' | 'LOW_WATER' | 'INSOLVENT';

export interface TreasuryHealthReport {
  readonly freeTreasury: number;
  readonly reservedAscension: number;
  readonly ascensionClaims: number;
  readonly totalRoyalTreasury: number;
  readonly backingDiamonds: number;
  readonly backingCoinsEquivalent: number;
  readonly isSolvent: boolean;
  readonly isLowWater: boolean;
  readonly lowWaterThreshold: number;
  readonly coverageRatio: number;
  readonly status: TreasuryHealthStatus;
  readonly warningMessage?: string;
}

// ============================================================================
// Errors & Error Codes
// ============================================================================

export type RoyalTreasuryErrorCode =
  | 'INVALID_ARGUMENT'
  | 'UNSAFE_INTEGER'
  | 'NEGATIVE_AMOUNT'
  | 'INSUFFICIENT_TREASURY_FUNDS'
  | 'INSUFFICIENT_ASCENSION_RESERVE'
  | 'INSUFFICIENT_ASCENSION_CLAIMS'
  | 'INSUFFICIENT_DIAMONDS'
  | 'INVALID_FEE_SOURCE'
  | 'CONSERVATION_VIOLATION'
  | 'INSOLVENT_TREASURY';

export class RoyalTreasuryError extends Error {
  public readonly code: RoyalTreasuryErrorCode;
  public readonly details?: Readonly<Record<string, unknown>>;

  constructor(
    code: RoyalTreasuryErrorCode,
    message: string,
    details?: Readonly<Record<string, unknown>>
  ) {
    super(`[RoyalTreasury:${code}] ${message}`);
    this.name = 'RoyalTreasuryError';
    this.code = code;
    this.details = details ? deepFreeze({ ...details }) : undefined;
    Object.freeze(this);
  }
}

// ============================================================================
// Deep Freeze Helper
// ============================================================================

export function deepFreeze<T>(obj: T): Readonly<T> {
  if (obj === null || typeof obj !== 'object') {
    return obj as Readonly<T>;
  }
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    const val = (obj as Record<string, unknown>)[key];
    if (val !== null && typeof val === 'object' && !Object.isFrozen(val)) {
      deepFreeze(val);
    }
  }
  return obj as Readonly<T>;
}

// ============================================================================
// Validation & Assertions
// ============================================================================

export function assertInteger(value: unknown, name: string): asserts value is number {
  if (typeof value !== 'number') {
    throw new RoyalTreasuryError(
      'INVALID_ARGUMENT',
      `Expected ${name} to be a number, got ${typeof value} (${String(value)})`,
      { name, value }
    );
  }
  if (!Number.isFinite(value) || Number.isNaN(value) || !Number.isSafeInteger(value)) {
    throw new RoyalTreasuryError(
      'UNSAFE_INTEGER',
      `Expected ${name} to be a safe integer, got ${value}`,
      { name, value }
    );
  }
}

export function assertSafeInteger(value: unknown, name: string): asserts value is number {
  if (typeof value !== 'number') {
    throw new RoyalTreasuryError(
      'INVALID_ARGUMENT',
      `Expected ${name} to be a number, got ${typeof value} (${String(value)})`,
      { name, value }
    );
  }
  if (!Number.isFinite(value) || Number.isNaN(value)) {
    throw new RoyalTreasuryError(
      'INVALID_ARGUMENT',
      `Expected ${name} to be a finite number, got ${value}`,
      { name, value }
    );
  }
  if (!Number.isSafeInteger(value)) {
    throw new RoyalTreasuryError(
      'UNSAFE_INTEGER',
      `Expected ${name} to be a safe integer, got ${value}`,
      { name, value }
    );
  }
  if (value < 0) {
    throw new RoyalTreasuryError(
      'NEGATIVE_AMOUNT',
      `Expected ${name} to be non-negative, got ${value}`,
      { name, value }
    );
  }
}

export function assertPositiveInteger(value: unknown, name: string): asserts value is number {
  assertSafeInteger(value, name);
  if (value <= 0) {
    throw new RoyalTreasuryError(
      'INVALID_ARGUMENT',
      `Expected ${name} to be strictly positive (> 0), got ${value}`,
      { name, value }
    );
  }
}

export function assertSafeDelta(value: unknown, name: string): asserts value is number {
  if (typeof value !== 'number') {
    throw new RoyalTreasuryError(
      'INVALID_ARGUMENT',
      `Expected delta ${name} to be a number, got ${typeof value}`,
      { name, value }
    );
  }
  if (!Number.isFinite(value) || Number.isNaN(value)) {
    throw new RoyalTreasuryError(
      'INVALID_ARGUMENT',
      `Expected delta ${name} to be finite, got ${value}`,
      { name, value }
    );
  }
  if (!Number.isSafeInteger(value)) {
    throw new RoyalTreasuryError(
      'UNSAFE_INTEGER',
      `Expected delta ${name} to be a safe integer, got ${value}`,
      { name, value }
    );
  }
}

export function createZeroDeltas(): MacroMonetaryDeltas {
  return deepFreeze({
    deltaC: 0,
    deltaJ_jobs: 0,
    deltaJ_arena: 0,
    deltaJ_bounty: 0,
    deltaL_daily: 0,
    deltaL_mega: 0,
    deltaT_royal: 0,
    deltaB: 0,
    deltaR: 0,
  });
}

/**
 * Calculates total Royal Treasury liability:
 * T_royal = freeTreasury + reservedAscension + ascensionClaims
 */
export function calculateRoyalTreasuryTotal(state: RoyalTreasuryState): number {
  assertInteger(state.freeTreasury, 'state.freeTreasury');
  assertSafeInteger(state.reservedAscension, 'state.reservedAscension');
  assertSafeInteger(state.ascensionClaims, 'state.ascensionClaims');
  return state.freeTreasury + state.reservedAscension + state.ascensionClaims;
}

/**
 * Verifies system-wide macro monetary invariant:
 * C + J_jobs + J_arena + J_bounty + L_daily + L_mega + T_royal + B === 10 * R
 */
export function verifyMacroInvariant(ledger: MacroEconomyLedger): boolean {
  assertSafeInteger(ledger.C, 'ledger.C');
  assertSafeInteger(ledger.J_jobs, 'ledger.J_jobs');
  assertSafeInteger(ledger.J_arena, 'ledger.J_arena');
  assertSafeInteger(ledger.J_bounty, 'ledger.J_bounty');
  assertSafeInteger(ledger.L_daily, 'ledger.L_daily');
  assertSafeInteger(ledger.L_mega, 'ledger.L_mega');
  assertSafeInteger(ledger.T_royal, 'ledger.T_royal');
  assertSafeInteger(ledger.B, 'ledger.B');
  assertSafeInteger(ledger.R, 'ledger.R');

  const left =
    ledger.C +
    ledger.J_jobs +
    ledger.J_arena +
    ledger.J_bounty +
    ledger.L_daily +
    ledger.L_mega +
    ledger.T_royal +
    ledger.B;
  const right = ledger.R * DIAMOND_TO_COIN_MINT_RATE;
  return left === right;
}

export function assertMacroInvariant(ledger: MacroEconomyLedger, context: string = 'MacroInvariant'): void {
  if (!verifyMacroInvariant(ledger)) {
    const left =
      ledger.C +
      ledger.J_jobs +
      ledger.J_arena +
      ledger.J_bounty +
      ledger.L_daily +
      ledger.L_mega +
      ledger.T_royal +
      ledger.B;
    const right = ledger.R * DIAMOND_TO_COIN_MINT_RATE;
    throw new RoyalTreasuryError(
      'CONSERVATION_VIOLATION',
      `Macro-monetary invariant violated in ${context}: C + J_jobs + J_arena + J_bounty + L_daily + L_mega + T_royal + B (${left}) !== 10 * R (${right})`,
      { ledger, left, right }
    );
  }
}

/**
 * Verifies delta conservation across any monetary operation:
 * deltaC + deltaJ_jobs + deltaJ_arena + deltaJ_bounty + deltaL_daily + deltaL_mega + deltaT_royal + deltaB === 10 * deltaR
 */
export function verifyMonetaryDeltaConservation(deltas: MacroMonetaryDeltas): boolean {
  assertSafeDelta(deltas.deltaC, 'deltaC');
  assertSafeDelta(deltas.deltaJ_jobs, 'deltaJ_jobs');
  assertSafeDelta(deltas.deltaJ_arena, 'deltaJ_arena');
  assertSafeDelta(deltas.deltaJ_bounty, 'deltaJ_bounty');
  assertSafeDelta(deltas.deltaL_daily, 'deltaL_daily');
  assertSafeDelta(deltas.deltaL_mega, 'deltaL_mega');
  assertSafeDelta(deltas.deltaT_royal, 'deltaT_royal');
  assertSafeDelta(deltas.deltaB, 'deltaB');
  assertSafeDelta(deltas.deltaR, 'deltaR');

  const sumCoins =
    deltas.deltaC +
    deltas.deltaJ_jobs +
    deltas.deltaJ_arena +
    deltas.deltaJ_bounty +
    deltas.deltaL_daily +
    deltas.deltaL_mega +
    deltas.deltaT_royal +
    deltas.deltaB;
  const sumDiamondsMint = deltas.deltaR * DIAMOND_TO_COIN_MINT_RATE;
  return sumCoins === sumDiamondsMint;
}

export function assertMonetaryDeltaConservation(
  deltas: MacroMonetaryDeltas,
  context: string = 'DeltaConservation'
): void {
  if (!verifyMonetaryDeltaConservation(deltas)) {
    const sumCoins =
      deltas.deltaC +
      deltas.deltaJ_jobs +
      deltas.deltaJ_arena +
      deltas.deltaJ_bounty +
      deltas.deltaL_daily +
      deltas.deltaL_mega +
      deltas.deltaT_royal +
      deltas.deltaB;
    const sumDiamondsMint = deltas.deltaR * DIAMOND_TO_COIN_MINT_RATE;
    throw new RoyalTreasuryError(
      'CONSERVATION_VIOLATION',
      `Monetary delta conservation violated in ${context}: deltaCoins (${sumCoins}) !== 10 * deltaR (${sumDiamondsMint})`,
      { deltas, sumCoins, sumDiamondsMint }
    );
  }
}

// ============================================================================
// Core State Creation & Diamond Replenishment
// ============================================================================

/**
 * Initializes the Royal Event Treasury state with Genesis seed.
 * Default: 10,000 coins backed by 1,000 diamonds.
 */
export function createInitialTreasuryState(
  seedCoins: number = INITIAL_TREASURY_SEED_COINS,
  backingDiamonds: number = INITIAL_TREASURY_BACKING_DIAMONDS
): Readonly<RoyalTreasuryState> {
  assertSafeInteger(seedCoins, 'seedCoins');
  assertSafeInteger(backingDiamonds, 'backingDiamonds');

  const expectedCoins = backingDiamonds * DIAMOND_TO_COIN_MINT_RATE;
  if (seedCoins !== expectedCoins) {
    throw new RoyalTreasuryError(
      'CONSERVATION_VIOLATION',
      `Genesis seed coins (${seedCoins}) must strictly equal backing diamonds * 10 (${expectedCoins})`,
      { seedCoins, backingDiamonds, expectedCoins }
    );
  }

  return deepFreeze({
    freeTreasury: seedCoins,
    reservedAscension: 0,
    ascensionClaims: 0,
    backingDiamonds,
    revision: 0,
  });
}

/**
 * Authenticated administrative replenishment with native vault diamonds.
 * Every deposited diamond adds 10 coins directly to freeTreasury and increments backingDiamonds by D.
 * Preserves delta(T_royal) === 10 * delta(R).
 */
export function depositDiamondReplenishment(
  state: RoyalTreasuryState,
  diamondCount: number,
  audit?: ReplenishmentAuditInfo
): Readonly<{
  nextState: RoyalTreasuryState;
  coinsAdded: number;
  auditRecord?: ReplenishmentAuditInfo;
  deltas: MacroMonetaryDeltas;
}> {
  assertPositiveInteger(diamondCount, 'diamondCount');
  assertSafeInteger(state.freeTreasury, 'state.freeTreasury');
  assertSafeInteger(state.backingDiamonds, 'state.backingDiamonds');

  const coinsAdded = diamondCount * DIAMOND_TO_COIN_MINT_RATE;
  const nextFreeTreasury = state.freeTreasury + coinsAdded;
  const nextBackingDiamonds = state.backingDiamonds + diamondCount;

  const nextState: RoyalTreasuryState = deepFreeze({
    freeTreasury: nextFreeTreasury,
    reservedAscension: state.reservedAscension,
    ascensionClaims: state.ascensionClaims,
    backingDiamonds: nextBackingDiamonds,
    revision: state.revision + 1,
  });

  const deltas: MacroMonetaryDeltas = deepFreeze({
    deltaC: 0,
    deltaJ_jobs: 0,
    deltaJ_arena: 0,
    deltaJ_bounty: 0,
    deltaL_daily: 0,
    deltaL_mega: 0,
    deltaT_royal: coinsAdded,
    deltaB: 0,
    deltaR: diamondCount,
  });

  assertMonetaryDeltaConservation(deltas, 'depositDiamondReplenishment');

  return deepFreeze({
    nextState,
    coinsAdded,
    auditRecord: audit ? deepFreeze({ ...audit }) : undefined,
    deltas,
  });
}

// ============================================================================
// Event Commitments from Treasury
// ============================================================================

/**
 * Reserves 50 coins for a Civic Bounty upon a player reaching a 5-kill Rampage.
 * Transfers 50 coins from freeTreasury into J_bounty escrow.
 * deltaT_royal = -50, deltaJ_bounty = +50.
 */
export function reserveCivicBounty(state: RoyalTreasuryState): Readonly<{
  nextState: RoyalTreasuryState;
  reservedAmount: number;
  deltas: MacroMonetaryDeltas;
}> {
  assertSafeInteger(state.freeTreasury, 'state.freeTreasury');

  if (state.freeTreasury < CIVIC_BOUNTY_RESERVATION_COINS) {
    throw new RoyalTreasuryError(
      'INSUFFICIENT_TREASURY_FUNDS',
      `Insufficient free treasury funds to reserve Civic Bounty (${CIVIC_BOUNTY_RESERVATION_COINS} coins required, available: ${state.freeTreasury})`,
      { required: CIVIC_BOUNTY_RESERVATION_COINS, available: state.freeTreasury }
    );
  }

  const nextState: RoyalTreasuryState = deepFreeze({
    freeTreasury: state.freeTreasury - CIVIC_BOUNTY_RESERVATION_COINS,
    reservedAscension: state.reservedAscension,
    ascensionClaims: state.ascensionClaims,
    backingDiamonds: state.backingDiamonds,
    revision: state.revision + 1,
  });

  const deltas: MacroMonetaryDeltas = deepFreeze({
    deltaC: 0,
    deltaJ_jobs: 0,
    deltaJ_arena: 0,
    deltaJ_bounty: CIVIC_BOUNTY_RESERVATION_COINS,
    deltaL_daily: 0,
    deltaL_mega: 0,
    deltaT_royal: -CIVIC_BOUNTY_RESERVATION_COINS,
    deltaB: 0,
    deltaR: 0,
  });

  assertMonetaryDeltaConservation(deltas, 'reserveCivicBounty');

  return deepFreeze({
    nextState,
    reservedAmount: CIVIC_BOUNTY_RESERVATION_COINS,
    deltas,
  });
}

/**
 * Reserves 200 coins for Gladiator Ascension upon a player reaching a 10-kill Ascension threshold.
 * Moves 200 coins from freeTreasury to reservedAscension within Royal Treasury.
 * Net deltaT_royal = 0.
 */
export function reserveGladiatorAscension(state: RoyalTreasuryState): Readonly<{
  nextState: RoyalTreasuryState;
  reservedAmount: number;
  deltas: MacroMonetaryDeltas;
}> {
  assertSafeInteger(state.freeTreasury, 'state.freeTreasury');

  if (state.freeTreasury < GLADIATOR_ASCENSION_RESERVATION_COINS) {
    throw new RoyalTreasuryError(
      'INSUFFICIENT_TREASURY_FUNDS',
      `Insufficient free treasury funds to reserve Gladiator Ascension (${GLADIATOR_ASCENSION_RESERVATION_COINS} coins required, available: ${state.freeTreasury})`,
      { required: GLADIATOR_ASCENSION_RESERVATION_COINS, available: state.freeTreasury }
    );
  }

  const nextState: RoyalTreasuryState = deepFreeze({
    freeTreasury: state.freeTreasury - GLADIATOR_ASCENSION_RESERVATION_COINS,
    reservedAscension: state.reservedAscension + GLADIATOR_ASCENSION_RESERVATION_COINS,
    ascensionClaims: state.ascensionClaims,
    backingDiamonds: state.backingDiamonds,
    revision: state.revision + 1,
  });

  const deltas: MacroMonetaryDeltas = createZeroDeltas();
  assertMonetaryDeltaConservation(deltas, 'reserveGladiatorAscension');

  return deepFreeze({
    nextState,
    reservedAmount: GLADIATOR_ASCENSION_RESERVATION_COINS,
    deltas,
  });
}

/**
 * Settles a qualifying Gladiator Ascension claim.
 * - If immediateCreditToPlayer === true: 200 coins credit directly to player balance (deltaC = +200, deltaT_royal = -200).
 * - If immediateCreditToPlayer === false (e.g. offline/cap-blocked): 200 coins move from reservedAscension to ascensionClaims (deltaT_royal = 0).
 */
export function settleGladiatorAscensionClaim(
  state: RoyalTreasuryState,
  immediateCreditToPlayer: boolean
): Readonly<{
  nextState: RoyalTreasuryState;
  creditedAmount: number;
  destination: 'PLAYER_BALANCE' | 'ASCENSION_CLAIMS';
  deltas: MacroMonetaryDeltas;
}> {
  assertSafeInteger(state.reservedAscension, 'state.reservedAscension');

  if (state.reservedAscension < GLADIATOR_ASCENSION_RESERVATION_COINS) {
    throw new RoyalTreasuryError(
      'INSUFFICIENT_ASCENSION_RESERVE',
      `Cannot settle Ascension claim: reservedAscension is ${state.reservedAscension}, required: ${GLADIATOR_ASCENSION_RESERVATION_COINS}`,
      { required: GLADIATOR_ASCENSION_RESERVATION_COINS, reserved: state.reservedAscension }
    );
  }

  if (immediateCreditToPlayer) {
    const nextState: RoyalTreasuryState = deepFreeze({
      freeTreasury: state.freeTreasury,
      reservedAscension: state.reservedAscension - GLADIATOR_ASCENSION_RESERVATION_COINS,
      ascensionClaims: state.ascensionClaims,
      backingDiamonds: state.backingDiamonds,
      revision: state.revision + 1,
    });

    const deltas: MacroMonetaryDeltas = deepFreeze({
      deltaC: GLADIATOR_ASCENSION_RESERVATION_COINS,
      deltaJ_jobs: 0,
      deltaJ_arena: 0,
      deltaJ_bounty: 0,
      deltaL_daily: 0,
      deltaL_mega: 0,
      deltaT_royal: -GLADIATOR_ASCENSION_RESERVATION_COINS,
      deltaB: 0,
      deltaR: 0,
    });

    assertMonetaryDeltaConservation(deltas, 'settleGladiatorAscensionClaim:immediate');

    return deepFreeze({
      nextState,
      creditedAmount: GLADIATOR_ASCENSION_RESERVATION_COINS,
      destination: 'PLAYER_BALANCE',
      deltas,
    });
  } else {
    const nextState: RoyalTreasuryState = deepFreeze({
      freeTreasury: state.freeTreasury,
      reservedAscension: state.reservedAscension - GLADIATOR_ASCENSION_RESERVATION_COINS,
      ascensionClaims: state.ascensionClaims + GLADIATOR_ASCENSION_RESERVATION_COINS,
      backingDiamonds: state.backingDiamonds,
      revision: state.revision + 1,
    });

    const deltas: MacroMonetaryDeltas = createZeroDeltas();
    assertMonetaryDeltaConservation(deltas, 'settleGladiatorAscensionClaim:claims');

    return deepFreeze({
      nextState,
      creditedAmount: GLADIATOR_ASCENSION_RESERVATION_COINS,
      destination: 'ASCENSION_CLAIMS',
      deltas,
    });
  }
}

/**
 * Claims a previously held pending Ascension claim for an offline/unblocked player.
 * deltaAscensionClaims = -200, deltaC = +200, deltaT_royal = -200.
 */
export function claimPendingAscension(state: RoyalTreasuryState): Readonly<{
  nextState: RoyalTreasuryState;
  claimedAmount: number;
  deltas: MacroMonetaryDeltas;
}> {
  assertSafeInteger(state.ascensionClaims, 'state.ascensionClaims');

  if (state.ascensionClaims < GLADIATOR_ASCENSION_RESERVATION_COINS) {
    throw new RoyalTreasuryError(
      'INSUFFICIENT_ASCENSION_CLAIMS',
      `Cannot claim pending Ascension: ascensionClaims is ${state.ascensionClaims}, required: ${GLADIATOR_ASCENSION_RESERVATION_COINS}`,
      { required: GLADIATOR_ASCENSION_RESERVATION_COINS, claims: state.ascensionClaims }
    );
  }

  const nextState: RoyalTreasuryState = deepFreeze({
    freeTreasury: state.freeTreasury,
    reservedAscension: state.reservedAscension,
    ascensionClaims: state.ascensionClaims - GLADIATOR_ASCENSION_RESERVATION_COINS,
    backingDiamonds: state.backingDiamonds,
    revision: state.revision + 1,
  });

  const deltas: MacroMonetaryDeltas = deepFreeze({
    deltaC: GLADIATOR_ASCENSION_RESERVATION_COINS,
    deltaJ_jobs: 0,
    deltaJ_arena: 0,
    deltaJ_bounty: 0,
    deltaL_daily: 0,
    deltaL_mega: 0,
    deltaT_royal: -GLADIATOR_ASCENSION_RESERVATION_COINS,
    deltaB: 0,
    deltaR: 0,
  });

  assertMonetaryDeltaConservation(deltas, 'claimPendingAscension');

  return deepFreeze({
    nextState,
    claimedAmount: GLADIATOR_ASCENSION_RESERVATION_COINS,
    deltas,
  });
}

/**
 * Cancels a reserved Gladiator Ascension (e.g. candidate died or streak reset prior to qualifying kill).
 * Returns 200 coins from reservedAscension back to freeTreasury.
 * deltaT_royal = 0.
 */
export function cancelGladiatorAscension(state: RoyalTreasuryState): Readonly<{
  nextState: RoyalTreasuryState;
  releasedAmount: number;
  deltas: MacroMonetaryDeltas;
}> {
  assertSafeInteger(state.reservedAscension, 'state.reservedAscension');

  if (state.reservedAscension < GLADIATOR_ASCENSION_RESERVATION_COINS) {
    throw new RoyalTreasuryError(
      'INSUFFICIENT_ASCENSION_RESERVE',
      `Cannot cancel Ascension reservation: reservedAscension is ${state.reservedAscension}, required: ${GLADIATOR_ASCENSION_RESERVATION_COINS}`,
      { required: GLADIATOR_ASCENSION_RESERVATION_COINS, reserved: state.reservedAscension }
    );
  }

  const nextState: RoyalTreasuryState = deepFreeze({
    freeTreasury: state.freeTreasury + GLADIATOR_ASCENSION_RESERVATION_COINS,
    reservedAscension: state.reservedAscension - GLADIATOR_ASCENSION_RESERVATION_COINS,
    ascensionClaims: state.ascensionClaims,
    backingDiamonds: state.backingDiamonds,
    revision: state.revision + 1,
  });

  const deltas: MacroMonetaryDeltas = createZeroDeltas();
  assertMonetaryDeltaConservation(deltas, 'cancelGladiatorAscension');

  return deepFreeze({
    nextState,
    releasedAmount: GLADIATOR_ASCENSION_RESERVATION_COINS,
    deltas,
  });
}

/**
 * Reserves 200 coins from freeTreasury into Mega Lottery (L_mega) prize reservation.
 * deltaT_royal = -200, deltaL_mega = +200.
 */
export function reserveMegaJackpot(state: RoyalTreasuryState): Readonly<{
  nextState: RoyalTreasuryState;
  reservedAmount: number;
  deltas: MacroMonetaryDeltas;
}> {
  assertSafeInteger(state.freeTreasury, 'state.freeTreasury');

  if (state.freeTreasury < MEGA_JACKPOT_RESERVATION_COINS) {
    throw new RoyalTreasuryError(
      'INSUFFICIENT_TREASURY_FUNDS',
      `Insufficient free treasury funds to reserve Saturday Mega Jackpot (${MEGA_JACKPOT_RESERVATION_COINS} coins required, available: ${state.freeTreasury})`,
      { required: MEGA_JACKPOT_RESERVATION_COINS, available: state.freeTreasury }
    );
  }

  const nextState: RoyalTreasuryState = deepFreeze({
    freeTreasury: state.freeTreasury - MEGA_JACKPOT_RESERVATION_COINS,
    reservedAscension: state.reservedAscension,
    ascensionClaims: state.ascensionClaims,
    backingDiamonds: state.backingDiamonds,
    revision: state.revision + 1,
  });

  const deltas: MacroMonetaryDeltas = deepFreeze({
    deltaC: 0,
    deltaJ_jobs: 0,
    deltaJ_arena: 0,
    deltaJ_bounty: 0,
    deltaL_daily: 0,
    deltaL_mega: MEGA_JACKPOT_RESERVATION_COINS,
    deltaT_royal: -MEGA_JACKPOT_RESERVATION_COINS,
    deltaB: 0,
    deltaR: 0,
  });

  assertMonetaryDeltaConservation(deltas, 'reserveMegaJackpot');

  return deepFreeze({
    nextState,
    reservedAmount: MEGA_JACKPOT_RESERVATION_COINS,
    deltas,
  });
}

/**
 * Releases unspent Mega Jackpot prize (200 coins) back into freeTreasury when a Mega round is cancelled.
 * deltaL_mega = -200, deltaT_royal = +200.
 */
export function releaseMegaJackpotToTreasury(
  state: RoyalTreasuryState,
  amount: number = MEGA_JACKPOT_RESERVATION_COINS
): Readonly<{
  nextState: RoyalTreasuryState;
  releasedAmount: number;
  deltas: MacroMonetaryDeltas;
}> {
  assertPositiveInteger(amount, 'amount');

  const nextState: RoyalTreasuryState = deepFreeze({
    freeTreasury: state.freeTreasury + amount,
    reservedAscension: state.reservedAscension,
    ascensionClaims: state.ascensionClaims,
    backingDiamonds: state.backingDiamonds,
    revision: state.revision + 1,
  });

  const deltas: MacroMonetaryDeltas = deepFreeze({
    deltaC: 0,
    deltaJ_jobs: 0,
    deltaJ_arena: 0,
    deltaJ_bounty: 0,
    deltaL_daily: 0,
    deltaL_mega: -amount,
    deltaT_royal: amount,
    deltaB: 0,
    deltaR: 0,
  });

  assertMonetaryDeltaConservation(deltas, 'releaseMegaJackpotToTreasury');

  return deepFreeze({
    nextState,
    releasedAmount: amount,
    deltas,
  });
}

/**
 * Credits ticket sales liabilities (megaRefundLiabilities) into freeTreasury upon a successful Mega draw (quorum >= 3).
 * deltaL_mega = -amount, deltaT_royal = +amount.
 */
export function creditMegaRefundLiabilitiesToTreasury(
  state: RoyalTreasuryState,
  amount: number
): Readonly<{
  nextState: RoyalTreasuryState;
  releasedAmount: number;
  deltas: MacroMonetaryDeltas;
}> {
  assertSafeInteger(amount, 'amount');
  if (amount === 0) {
    return deepFreeze({
      nextState: state,
      releasedAmount: 0,
      deltas: createZeroDeltas(),
    });
  }

  const nextState: RoyalTreasuryState = deepFreeze({
    freeTreasury: state.freeTreasury + amount,
    reservedAscension: state.reservedAscension,
    ascensionClaims: state.ascensionClaims,
    backingDiamonds: state.backingDiamonds,
    revision: state.revision + 1,
  });

  const deltas: MacroMonetaryDeltas = deepFreeze({
    deltaC: 0,
    deltaJ_jobs: 0,
    deltaJ_arena: 0,
    deltaJ_bounty: 0,
    deltaL_daily: 0,
    deltaL_mega: -amount,
    deltaT_royal: amount,
    deltaB: 0,
    deltaR: 0,
  });

  assertMonetaryDeltaConservation(deltas, 'creditMegaRefundLiabilitiesToTreasury');

  return deepFreeze({
    nextState,
    releasedAmount: amount,
    deltas,
  });
}

// ============================================================================
// Date-Aware Commercial Fee Routing
// ============================================================================

/**
 * Determines whether a given UTC epoch millisecond falls on Saturday in America/Chicago.
 */
export function isSaturdayInChicago(epochMs: number): boolean {
  assertValidEpoch(epochMs, 'epochMs');
  const civil = utcEpochToChicagoCivil(epochMs);
  const dow = dayOfWeek(civil.year, civil.month, civil.day);
  return dow === SATURDAY_DAY_OF_WEEK;
}

/**
 * Checks whether Daily Lottery is permitted on the specified date.
 * Daily Lottery runs Sunday through Friday. Saturday Daily is strictly disabled.
 */
export function isDailyLotteryEnabledOnDate(epochMs: number): boolean {
  return !isSaturdayInChicago(epochMs);
}

/**
 * Routes commercial fees with full date-awareness:
 * - On Sunday–Friday: Fees route to Daily Lottery up to cap 100; excess replenishes Treasury.
 * - On Saturday (00:00:00 to 23:59:59 America/Chicago): ALL commercial fees route 100% to Royal Treasury (freeTreasury).
 *   Saturday Daily Lottery is disabled.
 */
export function routeDateAwareFee(params: {
  fee: number;
  epochMs: number;
  currentDailyPot: number;
  currentFreeTreasury: number;
  feeSource: CommercialFeeSource;
}): Readonly<DateAwareFeeRoutingResult> {
  const { fee, epochMs, currentDailyPot, currentFreeTreasury, feeSource } = params;

  assertSafeInteger(fee, 'fee');
  assertValidEpoch(epochMs, 'epochMs');
  assertSafeInteger(currentDailyPot, 'currentDailyPot');
  assertSafeInteger(currentFreeTreasury, 'currentFreeTreasury');

  if (!VALID_COMMERCIAL_FEE_SOURCES.includes(feeSource)) {
    throw new RoyalTreasuryError(
      'INVALID_FEE_SOURCE',
      `Invalid commercial fee source: ${String(feeSource)}`,
      { feeSource, validSources: VALID_COMMERCIAL_FEE_SOURCES }
    );
  }

  const civil = utcEpochToChicagoCivil(epochMs);
  const dow = dayOfWeek(civil.year, civil.month, civil.day);
  const isSaturday = dow === SATURDAY_DAY_OF_WEEK;

  if (isSaturday) {
    // Saturday: 100% goes to Royal Treasury (freeTreasury).
    const fundedTreasury = fee;
    const fundedDaily = 0;
    const burnedCoins = 0;
    const nextDailyPot = currentDailyPot;
    const nextFreeTreasury = currentFreeTreasury + fundedTreasury;
    assertSafeInteger(nextFreeTreasury, 'nextFreeTreasury');

    const deltas: MacroMonetaryDeltas = deepFreeze({
      deltaC: -fee,
      deltaJ_jobs: 0,
      deltaJ_arena: 0,
      deltaJ_bounty: 0,
      deltaL_daily: 0,
      deltaL_mega: 0,
      deltaT_royal: fundedTreasury,
      deltaB: 0,
      deltaR: 0,
    });

    assertMonetaryDeltaConservation(deltas, 'routeDateAwareFee:Saturday');

    return deepFreeze({
      epochMs,
      dateKey: civil.dateKey,
      dayOfWeek: dow,
      isSaturdayChicago: true,
      grossFee: fee,
      feeSource,
      destination: 'ROYAL_TREASURY',
      fundedDaily,
      fundedTreasury,
      burnedCoins,
      nextDailyPot,
      nextFreeTreasury,
      deltas,
    });
  } else {
    // Sunday - Friday: Routes to Daily Lottery (cap 100), overflow replenishes Treasury.
    const potHeadroom = Math.max(0, DAILY_LOTTERY_CAP_COINS - currentDailyPot);
    const fundedDaily = Math.min(fee, potHeadroom);
    const burnedCoins = 0;
    const fundedTreasury = fee - fundedDaily;
    const nextDailyPot = currentDailyPot + fundedDaily;
    const nextFreeTreasury = currentFreeTreasury + fundedTreasury;
    assertSafeInteger(nextFreeTreasury, 'nextFreeTreasury');

    const deltas: MacroMonetaryDeltas = deepFreeze({
      deltaC: -fee,
      deltaJ_jobs: 0,
      deltaJ_arena: 0,
      deltaJ_bounty: 0,
      deltaL_daily: fundedDaily,
      deltaL_mega: 0,
      deltaT_royal: fundedTreasury,
      deltaB: 0,
      deltaR: 0,
    });

    assertMonetaryDeltaConservation(deltas, 'routeDateAwareFee:Daily');

    return deepFreeze({
      epochMs,
      dateKey: civil.dateKey,
      dayOfWeek: dow,
      isSaturdayChicago: false,
      grossFee: fee,
      feeSource,
      destination: 'DAILY_LOTTERY',
      fundedDaily,
      fundedTreasury,
      burnedCoins,
      nextDailyPot,
      nextFreeTreasury,
      deltas,
    });
  }
}

// ============================================================================
// Monitoring, Health & Solvency Check
// ============================================================================

export interface TreasuryHealthOptions {
  readonly lowWaterThreshold?: number;
  readonly globalBackingDiamonds?: number;
  readonly globalMacroLedger?: MacroEconomyLedger;
}

/**
 * Checks the solvency and health of the Royal Treasury.
 * Alerts when freeTreasury falls below lowWaterThreshold.
 *
 * NOTE: Commercial fees (e.g. Saturday fees, license fees) legitimately replenish
 * free Treasury from circulating supply, which is backed globally in the central bank vault.
 * Solvency within Treasury means commitments are covered and freeTreasury >= 0.
 * Global backing invariant is verified if globalMacroLedger is provided.
 */
export function checkTreasuryHealth(
  state: RoyalTreasuryState,
  optionsOrThreshold?: number | TreasuryHealthOptions
): Readonly<TreasuryHealthReport> {
  const options: TreasuryHealthOptions =
    typeof optionsOrThreshold === 'number'
      ? { lowWaterThreshold: optionsOrThreshold }
      : optionsOrThreshold ?? {};

  const lowWaterThreshold = options.lowWaterThreshold ?? DEFAULT_TREASURY_LOW_WATER_THRESHOLD;

  assertInteger(state.freeTreasury, 'state.freeTreasury');
  assertSafeInteger(state.reservedAscension, 'state.reservedAscension');
  assertSafeInteger(state.ascensionClaims, 'state.ascensionClaims');
  assertSafeInteger(state.backingDiamonds, 'state.backingDiamonds');
  assertSafeInteger(lowWaterThreshold, 'lowWaterThreshold');

  const totalRoyalTreasury = calculateRoyalTreasuryTotal(state);
  const genesisBackingCoins = state.backingDiamonds * DIAMOND_TO_COIN_MINT_RATE;

  // Solvency check:
  // 1. Treasury must not be in a deficit (freeTreasury >= 0, commitments >= 0).
  // 2. If global macro ledger provided, verify global macro invariant.
  // 3. If global backing diamonds provided, total treasury must not exceed total bank backing.
  let isSolvent = state.freeTreasury >= 0 && state.reservedAscension >= 0 && state.ascensionClaims >= 0;

  if (options.globalMacroLedger) {
    isSolvent = isSolvent && verifyMacroInvariant(options.globalMacroLedger);
  }
  if (options.globalBackingDiamonds !== undefined) {
    const globalBackingCoins = options.globalBackingDiamonds * DIAMOND_TO_COIN_MINT_RATE;
    isSolvent = isSolvent && totalRoyalTreasury <= globalBackingCoins;
  }

  const isLowWater = state.freeTreasury < lowWaterThreshold;
  const coverageRatio =
    totalRoyalTreasury > 0
      ? genesisBackingCoins / totalRoyalTreasury
      : 1.0;

  let status: TreasuryHealthStatus = 'HEALTHY';
  let warningMessage: string | undefined;

  if (!isSolvent) {
    status = 'INSOLVENT';
    warningMessage = `CRITICAL: Royal Treasury is insolvent (freeTreasury: ${state.freeTreasury}, liabilities: ${totalRoyalTreasury})`;
  } else if (isLowWater) {
    status = 'LOW_WATER';
    warningMessage = `WARNING: Free Treasury funds (${state.freeTreasury}) below low-water threshold (${lowWaterThreshold})`;
  }

  return deepFreeze({
    freeTreasury: state.freeTreasury,
    reservedAscension: state.reservedAscension,
    ascensionClaims: state.ascensionClaims,
    totalRoyalTreasury,
    backingDiamonds: state.backingDiamonds,
    backingCoinsEquivalent: genesisBackingCoins,
    isSolvent,
    isLowWater,
    lowWaterThreshold,
    coverageRatio,
    status,
    warningMessage,
  });
}

// ============================================================================
// Serialization & Deserialization
// ============================================================================

export function serializeRoyalTreasuryState(state: RoyalTreasuryState): string {
  return JSON.stringify(state);
}

export function deserializeRoyalTreasuryState(json: string): Readonly<RoyalTreasuryState> {
  const parsed = JSON.parse(json);
  if (!parsed || typeof parsed !== 'object') {
    throw new RoyalTreasuryError('INVALID_ARGUMENT', 'Invalid JSON for RoyalTreasuryState');
  }

  assertSafeInteger(parsed.freeTreasury, 'parsed.freeTreasury');
  assertSafeInteger(parsed.reservedAscension, 'parsed.reservedAscension');
  assertSafeInteger(parsed.ascensionClaims, 'parsed.ascensionClaims');
  assertSafeInteger(parsed.backingDiamonds, 'parsed.backingDiamonds');
  assertSafeInteger(parsed.revision, 'parsed.revision');

  return deepFreeze({
    freeTreasury: parsed.freeTreasury,
    reservedAscension: parsed.reservedAscension,
    ascensionClaims: parsed.ascensionClaims,
    backingDiamonds: parsed.backingDiamonds,
    revision: parsed.revision,
  });
}
