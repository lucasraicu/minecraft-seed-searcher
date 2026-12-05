/**
 * Central Bank & Player Economy - Monetary Fee & Capacity Policy
 *
 * Strict, pure mathematical calculations and monetary delta derivations for:
 * - Diamond deposits (10 coins per diamond mint rate)
 * - Diamond withdrawals (10 coins base + 1 coin withdrawal fee = 11 coins per diamond)
 * - Sales tax (5% stall sales tax with exact 0..19 per-seller carry)
 * - Live fee routing fills the Daily pot up to 100 outside Saturday. The Royal Treasury receives the remainder.
 * - Daily tickets cost 5 coins each and use the same live routing. Mega stakes stay refundable until settlement.
 * - Stall listing capacity (0->5 cost 10, 5->10 cost 10, 10->20 cost 20; no 15 or jumps)
 * - Special Requests capacity (1 free, 1->5 cost 10)
 * - Stall claim/reclaim pricing (tier 0: 10 coins -> tier 5; existing tier: 0 coins retain tier)
 *
 * ARCHITECTURAL CONTRACT & DECLARATIONS:
 * 1. Physical Container Isolation: This module performs pure mathematical calculations
 *    and monetary delta derivations only. It declares and performs NO physical diamond,
 *    chest, slot, or inventory manipulation.
 * 2. Immutable Policy Contract: All exports and returned calculation results are deeply
 *    frozen, pure, and deterministic. No state mutation, storage writes, jobs engine
 *    interactions, or shard manipulations occur here.
 * 3. Authority: Operates strictly under the authoritative rules established in
 *    LOTTERY_FINAL_FUNDING_AND_SCHEDULE.md and PAID_CAPACITY_PROGRESSION.md.
 * 4. Monetary Invariant: delta(C + J + L + B) === 10 * delta(R) holds across every
 *    transaction delta tuple.
 */

// ============================================================================
// Authoritative Constants
// ============================================================================

export const DIAMOND_TO_COIN_RATE = 10;
export const WITHDRAWAL_BASE_COINS_PER_DIAMOND = 10;
export const WITHDRAWAL_FEE_COINS_PER_DIAMOND = 1;
export const WITHDRAWAL_TOTAL_COINS_PER_DIAMOND = 11; // 10 base + 1 fee

export const SALES_TAX_DIVISOR = 20; // 5% = 1/20
export const MAX_SALES_TAX_CARRY = 19;

export const LOTTERY_MAX_UNALLOCATED_POT = 100;
export const LOTTERY_TICKET_PRICE_COINS = 5;
export const LOTTERY_MIN_TICKETS_PER_PURCHASE = 1;
export const LOTTERY_MAX_TICKETS_PER_PURCHASE = 5;
export const LOTTERY_MAX_TICKETS_PER_ACCOUNT = 5;

// Stall listing tiers (0 = unopened, 5 = starter, 10 = intermediate, 20 = final)
export const STALL_TIER_NONE = 0;
export const STALL_TIER_STARTER = 5;
export const STALL_TIER_INTERMEDIATE = 10;
export const STALL_TIER_MAX = 20;
export const VALID_STALL_TIERS = Object.freeze([0, 5, 10, 20] as const);

export const STALL_OPENING_COST_COINS = 10; // 0 -> 5
export const STALL_UPGRADE_10_COST_COINS = 10; // 5 -> 10
export const STALL_UPGRADE_20_COST_COINS = 20; // 10 -> 20
export const STALL_TOTAL_CUMULATIVE_COST_COINS = 40; // 10 + 10 + 20

// Special Requests capacity tiers (1 = free starter, 5 = upgraded)
export const REQUEST_CAPACITY_STARTER = 1;
export const REQUEST_CAPACITY_MAX = 5;
export const VALID_REQUEST_CAPACITIES = Object.freeze([1, 5] as const);
export const REQUEST_UPGRADE_COST_COINS = 10; // 1 -> 5

// Combined full unlock cost: stall (40) + requests (10) = 50 coins (5 diamonds)
export const FULL_CAPACITY_CUMULATIVE_COST_COINS = 50;

// ============================================================================
// Domain Types & Interfaces
// ============================================================================

export type StallListingTier = (typeof VALID_STALL_TIERS)[number];
export type RequestCapacity = (typeof VALID_REQUEST_CAPACITIES)[number];

export type FeeSource =
  | 'marketTax'
  | 'withdrawal'
  | 'stallOpening'
  | 'stallUpgrade'
  | 'requestUpgrade'
  | 'ticket';

export type NonTicketFeeSource = Exclude<FeeSource, 'ticket'>;

/**
 * Monetary transaction deltas representing balance changes.
 * Preserves macro-invariant: deltaC + deltaJ + deltaL + deltaB === 10 * deltaR.
 */
export interface MonetaryDeltas {
  /** Delta in circulating player coins (account balances) */
  readonly deltaC: number;
  /** Delta in job/requests escrow coins */
  readonly deltaJ: number;
  /** Delta in unallocated lottery pot coins */
  readonly deltaL: number;
  /** Delta in cumulative burned coins */
  readonly deltaB: number;
  /** Delta in bank reserve diamonds (1 diamond = 10 coins mint value) */
  readonly deltaR: number;
}

export interface FeeRoutingResult {
  readonly grossFee: number;
  readonly fundedCoins: number;
  readonly burnedCoins: number;
  readonly nextUnallocatedPot: number;
  readonly feeSource: NonTicketFeeSource;
  readonly deltas: MonetaryDeltas;
}

export interface DepositCalculation {
  readonly diamondCount: number;
  readonly coinsCredited: number;
  readonly deltas: MonetaryDeltas;
}

export interface MaxWithdrawalCalculation {
  readonly availableCoins: number;
  readonly maxDiamonds: number;
  readonly baseCoinsDebited: number;
  readonly feeCoins: number;
  readonly totalCoinsDebited: number;
  readonly remainderCoins: number;
}

export interface WithdrawalCalculation {
  readonly diamondCount: number;
  readonly baseCoinsDebited: number;
  readonly feeCoins: number;
  readonly totalCoinsDebited: number;
  readonly fundedCoins: number;
  readonly burnedCoins: number;
  readonly nextUnallocatedPot: number;
  readonly deltas: MonetaryDeltas;
}

export interface SalesTaxCalculation {
  readonly grossPrice: number;
  readonly initialCarry: number;
  readonly taxCoins: number;
  readonly nextCarry: number;
  readonly netSellerCoins: number;
  readonly fundedCoins: number;
  readonly burnedCoins: number;
  readonly nextUnallocatedPot: number;
  readonly deltas: MonetaryDeltas;
}

export interface TicketPurchaseCalculation {
  readonly ticketCount: number;
  readonly currentAccountTickets: number;
  readonly newAccountTickets: number;
  readonly totalCostCoins: number;
  readonly fundedCoins: 0;
  readonly burnedCoins: number;
  readonly deltas: MonetaryDeltas;
}

export interface StallUpgradeCalculation {
  readonly currentTier: StallListingTier;
  readonly targetTier: StallListingTier;
  readonly costCoins: number;
  readonly feeSource: 'stallOpening' | 'stallUpgrade';
  readonly fundedCoins: number;
  readonly burnedCoins: number;
  readonly nextUnallocatedPot: number;
  readonly deltas: MonetaryDeltas;
}

export interface StallClaimCalculation {
  readonly currentTier: StallListingTier;
  readonly effectiveTier: StallListingTier;
  readonly isFirstOpening: boolean;
  readonly costCoins: number;
  readonly fundedCoins: number;
  readonly burnedCoins: number;
  readonly nextUnallocatedPot: number;
  readonly deltas: MonetaryDeltas;
}

export interface RequestUpgradeCalculation {
  readonly currentCapacity: RequestCapacity;
  readonly targetCapacity: RequestCapacity;
  readonly costCoins: number;
  readonly feeSource: 'requestUpgrade';
  readonly fundedCoins: number;
  readonly burnedCoins: number;
  readonly nextUnallocatedPot: number;
  readonly deltas: MonetaryDeltas;
}

// ============================================================================
// Domain Errors
// ============================================================================

export type FeePolicyErrorCode =
  | 'INVALID_INTEGER'
  | 'NEGATIVE_AMOUNT'
  | 'UNSAFE_INTEGER'
  | 'INVALID_CARRY'
  | 'INVALID_POT'
  | 'INVALID_FEE_SOURCE'
  | 'INSUFFICIENT_FUNDS'
  | 'TICKET_COUNT_OUT_OF_RANGE'
  | 'TICKET_LIMIT_EXCEEDED'
  | 'INVALID_STALL_TIER'
  | 'INVALID_TIER_TRANSITION'
  | 'INVALID_REQUEST_CAPACITY'
  | 'INVALID_CAPACITY_TRANSITION'
  | 'INVALID_DELTA'
  | 'CONSERVATION_VIOLATION';

export class FeePolicyError extends Error {
  public readonly code: FeePolicyErrorCode;
  public readonly details?: Readonly<Record<string, unknown>>;

  constructor(
    code: FeePolicyErrorCode,
    message: string,
    details?: Readonly<Record<string, unknown>>
  ) {
    super(`[FeePolicy:${code}] ${message}`);
    this.name = 'FeePolicyError';
    this.code = code;
    this.details = details ? Object.freeze({ ...details }) : undefined;
    Object.freeze(this);
  }
}

// ============================================================================
// Safe Integer & Conservation Validators
// ============================================================================

/**
 * Asserts that a value is a finite, safe integer >= 0.
 */
export function assertSafeInteger(value: unknown, name: string): asserts value is number {
  if (typeof value !== 'number') {
    throw new FeePolicyError(
      'INVALID_INTEGER',
      `Expected ${name} to be a number, got ${typeof value} (${String(value)})`,
      { name, value }
    );
  }
  if (!Number.isFinite(value) || Number.isNaN(value)) {
    throw new FeePolicyError(
      'INVALID_INTEGER',
      `Expected ${name} to be a finite number, got ${value}`,
      { name, value }
    );
  }
  if (!Number.isSafeInteger(value)) {
    throw new FeePolicyError(
      'UNSAFE_INTEGER',
      `Expected ${name} to be a safe integer, got ${value}`,
      { name, value }
    );
  }
  if (value < 0) {
    throw new FeePolicyError(
      'NEGATIVE_AMOUNT',
      `Expected ${name} to be non-negative, got ${value}`,
      { name, value }
    );
  }
}

/**
 * Asserts that a value is a finite, safe integer delta (can be negative, zero, or positive).
 */
export function assertSafeDelta(value: unknown, name: string): asserts value is number {
  if (typeof value !== 'number') {
    throw new FeePolicyError(
      'INVALID_DELTA',
      `Expected delta ${name} to be a number, got ${typeof value} (${String(value)})`,
      { name, value }
    );
  }
  if (!Number.isFinite(value) || Number.isNaN(value) || !Number.isSafeInteger(value)) {
    throw new FeePolicyError(
      'INVALID_DELTA',
      `Expected delta ${name} to be a safe integer, got ${value}`,
      { name, value }
    );
  }
}

/**
 * Validates macro-monetary conservation: delta(C + J + L + B) === 10 * delta(R).
 */
export function assertMonetaryConservation(deltas: MonetaryDeltas): void {
  assertSafeDelta(deltas.deltaC, 'deltaC');
  assertSafeDelta(deltas.deltaJ, 'deltaJ');
  assertSafeDelta(deltas.deltaL, 'deltaL');
  assertSafeDelta(deltas.deltaB, 'deltaB');
  assertSafeDelta(deltas.deltaR, 'deltaR');

  const coinsChange = deltas.deltaC + deltas.deltaJ + deltas.deltaL + deltas.deltaB;
  const reserveEquivalentChange = DIAMOND_TO_COIN_RATE * deltas.deltaR;

  if (coinsChange !== reserveEquivalentChange) {
    throw new FeePolicyError(
      'CONSERVATION_VIOLATION',
      `Monetary conservation violated: delta(C+J+L+B)=${coinsChange} != 10*delta(R)=${reserveEquivalentChange}`,
      { deltas, coinsChange, reserveEquivalentChange }
    );
  }
}

// ============================================================================
// Type Guards & Query Helpers for Owners A and D
// ============================================================================

export function isStallListingTier(tier: unknown): tier is StallListingTier {
  return typeof tier === 'number' && (VALID_STALL_TIERS as readonly number[]).includes(tier);
}

export function assertStallListingTier(tier: unknown, name = 'stallListingTier'): asserts tier is StallListingTier {
  if (!isStallListingTier(tier)) {
    throw new FeePolicyError(
      'INVALID_STALL_TIER',
      `Expected ${name} to be one of [${VALID_STALL_TIERS.join(', ')}], got ${String(tier)}`,
      { name, tier }
    );
  }
}

export function isRequestCapacity(capacity: unknown): capacity is RequestCapacity {
  return typeof capacity === 'number' && (VALID_REQUEST_CAPACITIES as readonly number[]).includes(capacity);
}

export function assertRequestCapacity(capacity: unknown, name = 'requestCapacity'): asserts capacity is RequestCapacity {
  if (!isRequestCapacity(capacity)) {
    throw new FeePolicyError(
      'INVALID_REQUEST_CAPACITY',
      `Expected ${name} to be one of [${VALID_REQUEST_CAPACITIES.join(', ')}], got ${String(capacity)}`,
      { name, capacity }
    );
  }
}

/**
 * Returns the next available stall listing tier and cost for UI preview (Owner D)
 * or null if already at max capacity (tier 20).
 */
export function getNextStallTier(
  currentTier: StallListingTier
): Readonly<{ nextTier: StallListingTier; costCoins: number }> | null {
  assertStallListingTier(currentTier, 'currentTier');
  switch (currentTier) {
    case STALL_TIER_NONE:
      return Object.freeze({ nextTier: STALL_TIER_STARTER, costCoins: STALL_OPENING_COST_COINS });
    case STALL_TIER_STARTER:
      return Object.freeze({ nextTier: STALL_TIER_INTERMEDIATE, costCoins: STALL_UPGRADE_10_COST_COINS });
    case STALL_TIER_INTERMEDIATE:
      return Object.freeze({ nextTier: STALL_TIER_MAX, costCoins: STALL_UPGRADE_20_COST_COINS });
    case STALL_TIER_MAX:
      return null;
  }
}

/**
 * Returns the next Special Requests capacity and cost for UI preview (Owner D)
 * or null if already at max capacity (5 requests).
 */
export function getNextRequestCapacity(
  currentCapacity: RequestCapacity
): Readonly<{ nextCapacity: RequestCapacity; costCoins: number }> | null {
  assertRequestCapacity(currentCapacity, 'currentCapacity');
  switch (currentCapacity) {
    case REQUEST_CAPACITY_STARTER:
      return Object.freeze({ nextCapacity: REQUEST_CAPACITY_MAX, costCoins: REQUEST_UPGRADE_COST_COINS });
    case REQUEST_CAPACITY_MAX:
      return null;
  }
}

/**
 * Returns the remaining ticket purchase headroom for an account in the current round.
 */
export function getTicketHeadroom(currentAccountTickets: number): number {
  assertSafeInteger(currentAccountTickets, 'currentAccountTickets');
  if (currentAccountTickets > LOTTERY_MAX_TICKETS_PER_ACCOUNT) {
    return 0;
  }
  return LOTTERY_MAX_TICKETS_PER_ACCOUNT - currentAccountTickets;
}

// ============================================================================
// Core Policy Calculations
// ============================================================================

/**
 * Routes a collected non-ticket integer fee against the unallocated next-prize pot Q (0..100).
 *
 * Rule:
 * fund = min(F, max(0, 100 - Q))
 * burn = F - fund
 *
 * Neither reserved prizes nor unpaid winner claims are inputs; routing applies
 * strictly against unallocated pot headroom.
 */
export function routeNonTicketFee(
  fee: number,
  currentUnallocatedPot: number,
  feeSource: NonTicketFeeSource
): Readonly<FeeRoutingResult> {
  assertSafeInteger(fee, 'fee');
  assertSafeInteger(currentUnallocatedPot, 'currentUnallocatedPot');

  if (currentUnallocatedPot > LOTTERY_MAX_UNALLOCATED_POT) {
    throw new FeePolicyError(
      'INVALID_POT',
      `Current unallocated pot must be between 0 and ${LOTTERY_MAX_UNALLOCATED_POT}, got ${currentUnallocatedPot}`,
      { currentUnallocatedPot }
    );
  }

  const validSources: readonly NonTicketFeeSource[] = [
    'marketTax',
    'withdrawal',
    'stallOpening',
    'stallUpgrade',
    'requestUpgrade',
  ];
  if (!validSources.includes(feeSource)) {
    throw new FeePolicyError(
      'INVALID_FEE_SOURCE',
      `Invalid non-ticket fee source: ${String(feeSource)}`,
      { feeSource }
    );
  }

  const potHeadroom = Math.max(0, LOTTERY_MAX_UNALLOCATED_POT - currentUnallocatedPot);
  const fundedCoins = Math.min(fee, potHeadroom);
  const burnedCoins = fee - fundedCoins;
  const nextUnallocatedPot = currentUnallocatedPot + fundedCoins;

  const deltas: MonetaryDeltas = Object.freeze({
    deltaC: fee === 0 ? 0 : -fee,
    deltaJ: 0,
    deltaL: fundedCoins,
    deltaB: burnedCoins,
    deltaR: 0,
  });

  assertMonetaryConservation(deltas);

  return Object.freeze({
    grossFee: fee,
    fundedCoins,
    burnedCoins,
    nextUnallocatedPot,
    feeSource,
    deltas,
  });
}

/**
 * Calculates coins credited for a pure diamond deposit.
 * Rate: 1 diamond = 10 coins mint.
 * Declares NO physical diamond slot operations.
 */
export function calculateDeposit(diamondCount: number): Readonly<DepositCalculation> {
  assertSafeInteger(diamondCount, 'diamondCount');

  const maxDiamonds = Math.floor(Number.MAX_SAFE_INTEGER / DIAMOND_TO_COIN_RATE);
  if (diamondCount > maxDiamonds) {
    throw new FeePolicyError(
      'UNSAFE_INTEGER',
      `Diamond deposit count ${diamondCount} would overflow safe integer coins`,
      { diamondCount, maxDiamonds }
    );
  }

  const coinsCredited = diamondCount * DIAMOND_TO_COIN_RATE;

  const deltas: MonetaryDeltas = Object.freeze({
    deltaC: coinsCredited,
    deltaJ: 0,
    deltaL: 0,
    deltaB: 0,
    deltaR: diamondCount,
  });

  assertMonetaryConservation(deltas);

  return Object.freeze({
    diamondCount,
    coinsCredited,
    deltas,
  });
}

/**
 * Calculates maximum diamond cashout floor given available player coins: floor(available / 11).
 * Each diamond requires 10 coins base + 1 coin withdrawal fee.
 *
 * NOTE: calculateMaxWithdrawal is strictly an available-budget ceiling derived from the player's
 * circulating coin balance. The storage/teller gateway must independently check recorded reserve R
 * (bankReserveDiamonds), native physical container capacity, and hardware/dispenser readiness
 * before executing a withdrawal (this module enforces pure monetary policy and introduces NO new
 * physical bank vault requirement).
 */
export function calculateMaxWithdrawal(availableCoins: number): Readonly<MaxWithdrawalCalculation> {
  assertSafeInteger(availableCoins, 'availableCoins');

  // Available-budget ceiling (gateway must check recorded R, native capacity, and readiness)
  const maxDiamonds = Math.floor(availableCoins / WITHDRAWAL_TOTAL_COINS_PER_DIAMOND);
  const baseCoinsDebited = maxDiamonds * WITHDRAWAL_BASE_COINS_PER_DIAMOND;
  const feeCoins = maxDiamonds * WITHDRAWAL_FEE_COINS_PER_DIAMOND;
  const totalCoinsDebited = maxDiamonds * WITHDRAWAL_TOTAL_COINS_PER_DIAMOND;
  const remainderCoins = availableCoins - totalCoinsDebited;

  return Object.freeze({
    availableCoins,
    maxDiamonds,
    baseCoinsDebited,
    feeCoins,
    totalCoinsDebited,
    remainderCoins,
  });
}

/**
 * Calculates withdrawal debits, fee routing, and monetary deltas for dispensing D diamonds.
 * Base coins: 10 * D; Fee: 1 * D; Total debited: 11 * D.
 * Fee routes against unallocated pot Q (0..100).
 * Declares NO physical diamond slot operations.
 */
export function calculateWithdrawal(
  diamondCount: number,
  currentUnallocatedPot: number,
  availableCoins?: number
): Readonly<WithdrawalCalculation> {
  assertSafeInteger(diamondCount, 'diamondCount');
  assertSafeInteger(currentUnallocatedPot, 'currentUnallocatedPot');

  const maxDiamonds = Math.floor(Number.MAX_SAFE_INTEGER / WITHDRAWAL_TOTAL_COINS_PER_DIAMOND);
  if (diamondCount > maxDiamonds) {
    throw new FeePolicyError(
      'UNSAFE_INTEGER',
      `Withdrawal diamond count ${diamondCount} would overflow safe integer debit`,
      { diamondCount, maxDiamonds }
    );
  }

  const baseCoinsDebited = diamondCount * WITHDRAWAL_BASE_COINS_PER_DIAMOND;
  const feeCoins = diamondCount * WITHDRAWAL_FEE_COINS_PER_DIAMOND;
  const totalCoinsDebited = diamondCount * WITHDRAWAL_TOTAL_COINS_PER_DIAMOND;

  if (availableCoins !== undefined) {
    assertSafeInteger(availableCoins, 'availableCoins');
    if (availableCoins < totalCoinsDebited) {
      throw new FeePolicyError(
        'INSUFFICIENT_FUNDS',
        `Insufficient available coins: required ${totalCoinsDebited} (${baseCoinsDebited} base + ${feeCoins} fee), available ${availableCoins}`,
        { required: totalCoinsDebited, available: availableCoins, diamondCount }
      );
    }
  }

  const routing = routeNonTicketFee(feeCoins, currentUnallocatedPot, 'withdrawal');

  // MACRO DELTA CONTRACT:
  // withdraw top-level deltas include fee; do NOT route or debit again.
  // totalCoinsDebited includes base (10*D) + fee (1*D); deltaC is -totalCoinsDebited.
  // Fee routing is already accounted for in deltaL (funded) and deltaB (burned).
  const deltas: MonetaryDeltas = Object.freeze({
    deltaC: totalCoinsDebited === 0 ? 0 : -totalCoinsDebited,
    deltaJ: 0,
    deltaL: routing.fundedCoins,
    deltaB: routing.burnedCoins,
    deltaR: diamondCount === 0 ? 0 : -diamondCount,
  });

  assertMonetaryConservation(deltas);

  return Object.freeze({
    diamondCount,
    baseCoinsDebited,
    feeCoins,
    totalCoinsDebited,
    fundedCoins: routing.fundedCoins,
    burnedCoins: routing.burnedCoins,
    nextUnallocatedPot: routing.nextUnallocatedPot,
    deltas,
  });
}

/**
 * Calculates exact 5% sales tax with per-seller carry (0..19).
 *
 * Exact formula:
 * tax = floor((gross + carry) / 20)
 * nextCarry = (gross + carry) % 20
 * net = gross - tax
 *
 * Quotient-Remainder Decomposition:
 * Avoids throwing on valid max safe gross + carry overflow:
 * gross = 20 * q + r, where 0 <= r <= 19
 * (gross + carry) = 20 * q + (r + carry)
 * (r + carry) in [0, 38], decomposed into 20 * q_rem + rem
 * tax = q + q_rem
 * nextCarry = rem
 * All intermediate additions remain <= 38, proving no safe integer overflow occurs.
 *
 * NOTE: currentUnallocatedPot (0..100) is required for all settlements and previews.
 * Omission must fail closed and throw INVALID_INTEGER rather than silently assuming an empty fund.
 */
export function calculateSalesTax(
  grossPrice: number,
  sellerCarry: number,
  currentUnallocatedPot: number
): Readonly<SalesTaxCalculation> {
  assertSafeInteger(grossPrice, 'grossPrice');
  assertSafeInteger(sellerCarry, 'sellerCarry');

  if (sellerCarry > MAX_SALES_TAX_CARRY) {
    throw new FeePolicyError(
      'INVALID_CARRY',
      `Seller carry must be an integer between 0 and ${MAX_SALES_TAX_CARRY}, got ${sellerCarry}`,
      { sellerCarry }
    );
  }

  assertSafeInteger(currentUnallocatedPot, 'currentUnallocatedPot');
  if (currentUnallocatedPot > LOTTERY_MAX_UNALLOCATED_POT) {
    throw new FeePolicyError(
      'INVALID_POT',
      `Current unallocated pot must be between 0 and ${LOTTERY_MAX_UNALLOCATED_POT}, got ${currentUnallocatedPot}`,
      { currentUnallocatedPot }
    );
  }

  // Quotient-remainder decomposition
  const q = Math.floor(grossPrice / SALES_TAX_DIVISOR);
  const r = grossPrice % SALES_TAX_DIVISOR;
  const sumRem = r + sellerCarry;
  const qRem = Math.floor(sumRem / SALES_TAX_DIVISOR);
  const nextCarry = sumRem % SALES_TAX_DIVISOR;

  const taxCoins = q + qRem;
  const netSellerCoins = grossPrice - taxCoins;

  // Route collected whole tax coins
  const routing = routeNonTicketFee(taxCoins, currentUnallocatedPot, 'marketTax');

  // Deltas: buyer -grossPrice, seller +netSellerCoins -> net deltaC = -taxCoins.
  // MACRO DELTA CONTRACT:
  // sale individual buyer -gross / seller +net, macro deltaC = -tax is NOT an additional account debit.
  const deltas: MonetaryDeltas = Object.freeze({
    deltaC: taxCoins === 0 ? 0 : -taxCoins,
    deltaJ: 0,
    deltaL: routing.fundedCoins,
    deltaB: routing.burnedCoins,
    deltaR: 0,
  });

  assertMonetaryConservation(deltas);

  return Object.freeze({
    grossPrice,
    initialCarry: sellerCarry,
    taxCoins,
    nextCarry,
    netSellerCoins,
    fundedCoins: routing.fundedCoins,
    burnedCoins: routing.burnedCoins,
    nextUnallocatedPot: routing.nextUnallocatedPot,
    deltas,
  });
}

/**
 * Calculates ticket purchase costs, burned payments, and monetary deltas.
 *
 * Rules:
 * - 5 coins per ticket.
 * - Maximum 5 tickets per account per round.
 * - ALL ticket payments are burned (zero to lottery pot: deltaL = 0, deltaB = +totalCost).
 * - Buying tickets does not fund the prize.
 */
export function calculateTicketPurchase(
  ticketCount: number,
  currentAccountTickets: number,
  availableCoins?: number
): Readonly<TicketPurchaseCalculation> {
  assertSafeInteger(ticketCount, 'ticketCount');
  assertSafeInteger(currentAccountTickets, 'currentAccountTickets');

  if (
    ticketCount < LOTTERY_MIN_TICKETS_PER_PURCHASE ||
    ticketCount > LOTTERY_MAX_TICKETS_PER_PURCHASE
  ) {
    throw new FeePolicyError(
      'TICKET_COUNT_OUT_OF_RANGE',
      `Ticket purchase quantity must be between ${LOTTERY_MIN_TICKETS_PER_PURCHASE} and ${LOTTERY_MAX_TICKETS_PER_PURCHASE}, got ${ticketCount}`,
      { ticketCount }
    );
  }

  if (currentAccountTickets > LOTTERY_MAX_TICKETS_PER_ACCOUNT) {
    throw new FeePolicyError(
      'TICKET_LIMIT_EXCEEDED',
      `Account already holds ${currentAccountTickets} tickets, which exceeds maximum of ${LOTTERY_MAX_TICKETS_PER_ACCOUNT}`,
      { currentAccountTickets, maxTickets: LOTTERY_MAX_TICKETS_PER_ACCOUNT }
    );
  }

  const newAccountTickets = currentAccountTickets + ticketCount;
  if (newAccountTickets > LOTTERY_MAX_TICKETS_PER_ACCOUNT) {
    const headroom = LOTTERY_MAX_TICKETS_PER_ACCOUNT - currentAccountTickets;
    throw new FeePolicyError(
      'TICKET_LIMIT_EXCEEDED',
      `Cannot purchase ${ticketCount} tickets: account already holds ${currentAccountTickets} (max ${LOTTERY_MAX_TICKETS_PER_ACCOUNT}, headroom ${headroom})`,
      { currentAccountTickets, ticketCount, headroom, maxTickets: LOTTERY_MAX_TICKETS_PER_ACCOUNT }
    );
  }

  const totalCostCoins = ticketCount * LOTTERY_TICKET_PRICE_COINS;

  if (availableCoins !== undefined) {
    assertSafeInteger(availableCoins, 'availableCoins');
    if (availableCoins < totalCostCoins) {
      throw new FeePolicyError(
        'INSUFFICIENT_FUNDS',
        `Insufficient available coins for tickets: required ${totalCostCoins}, available ${availableCoins}`,
        { required: totalCostCoins, available: availableCoins, ticketCount }
      );
    }
  }

  // ALL burned, zero to lottery pot
  const deltas: MonetaryDeltas = Object.freeze({
    deltaC: -totalCostCoins,
    deltaJ: 0,
    deltaL: 0,
    deltaB: totalCostCoins,
    deltaR: 0,
  });

  assertMonetaryConservation(deltas);

  return Object.freeze({
    ticketCount,
    currentAccountTickets,
    newAccountTickets,
    totalCostCoins,
    fundedCoins: 0,
    burnedCoins: totalCostCoins,
    deltas,
  });
}

/**
 * Calculates stall listing capacity upgrades.
 *
 * Strict consecutive transitions only:
 * - 0 -> 5: cost 10 coins (opening)
 * - 5 -> 10: cost 10 coins (intermediate)
 * - 10 -> 20: cost 20 coins (final)
 * No 15-listing tier and no skipping jumps (e.g., 0->10, 0->20, 5->20 rejected).
 * Fee routes into lottery unallocated pot Q (0..100).
 */
export function calculateStallUpgrade(
  currentTier: StallListingTier,
  targetTier: StallListingTier,
  currentUnallocatedPot: number,
  availableCoins?: number
): Readonly<StallUpgradeCalculation> {
  assertStallListingTier(currentTier, 'currentTier');
  assertStallListingTier(targetTier, 'targetTier');
  assertSafeInteger(currentUnallocatedPot, 'currentUnallocatedPot');

  let costCoins: number;
  let feeSource: 'stallOpening' | 'stallUpgrade';

  if (currentTier === STALL_TIER_NONE && targetTier === STALL_TIER_STARTER) {
    costCoins = STALL_OPENING_COST_COINS;
    feeSource = 'stallOpening';
  } else if (currentTier === STALL_TIER_STARTER && targetTier === STALL_TIER_INTERMEDIATE) {
    costCoins = STALL_UPGRADE_10_COST_COINS;
    feeSource = 'stallUpgrade';
  } else if (currentTier === STALL_TIER_INTERMEDIATE && targetTier === STALL_TIER_MAX) {
    costCoins = STALL_UPGRADE_20_COST_COINS;
    feeSource = 'stallUpgrade';
  } else {
    throw new FeePolicyError(
      'INVALID_TIER_TRANSITION',
      `Invalid stall tier transition ${currentTier} -> ${targetTier}. Only consecutive transitions 0->5, 5->10, and 10->20 are allowed.`,
      { currentTier, targetTier }
    );
  }

  if (availableCoins !== undefined) {
    assertSafeInteger(availableCoins, 'availableCoins');
    if (availableCoins < costCoins) {
      throw new FeePolicyError(
        'INSUFFICIENT_FUNDS',
        `Insufficient available coins for stall upgrade: required ${costCoins}, available ${availableCoins}`,
        { required: costCoins, available: availableCoins, currentTier, targetTier }
      );
    }
  }

  const routing = routeNonTicketFee(costCoins, currentUnallocatedPot, feeSource);

  return Object.freeze({
    currentTier,
    targetTier,
    costCoins,
    feeSource,
    fundedCoins: routing.fundedCoins,
    burnedCoins: routing.burnedCoins,
    nextUnallocatedPot: routing.nextUnallocatedPot,
    deltas: routing.deltas,
  });
}

/**
 * Calculates pricing for stall claim/reclaim based on player's saved listing tier.
 *
 * Rule:
 * - Tier 0: 10 coins cost, sets effective tier to 5 (first stall opening).
 * - Tier 5, 10, 20: 0 coins cost, retains existing purchased tier (reclaim).
 *
 * NOTE: Caller/storage gateway must verify physical stall availability and server-authenticated
 * account ownership. This function provides the pure price determination.
 */
export function calculateStallClaim(
  currentTier: StallListingTier,
  currentUnallocatedPot: number,
  availableCoins?: number
): Readonly<StallClaimCalculation> {
  assertStallListingTier(currentTier, 'currentTier');
  assertSafeInteger(currentUnallocatedPot, 'currentUnallocatedPot');

  if (currentTier === STALL_TIER_NONE) {
    const costCoins = STALL_OPENING_COST_COINS;
    if (availableCoins !== undefined) {
      assertSafeInteger(availableCoins, 'availableCoins');
      if (availableCoins < costCoins) {
        throw new FeePolicyError(
          'INSUFFICIENT_FUNDS',
          `Insufficient available coins for stall opening: required ${costCoins}, available ${availableCoins}`,
          { required: costCoins, available: availableCoins }
        );
      }
    }

    const routing = routeNonTicketFee(costCoins, currentUnallocatedPot, 'stallOpening');

    return Object.freeze({
      currentTier,
      effectiveTier: STALL_TIER_STARTER,
      isFirstOpening: true,
      costCoins,
      fundedCoins: routing.fundedCoins,
      burnedCoins: routing.burnedCoins,
      nextUnallocatedPot: routing.nextUnallocatedPot,
      deltas: routing.deltas,
    });
  }

  // Reclaim with existing entitlement: 0 cost, retains purchased tier
  const deltas: MonetaryDeltas = Object.freeze({
    deltaC: 0,
    deltaJ: 0,
    deltaL: 0,
    deltaB: 0,
    deltaR: 0,
  });

  assertMonetaryConservation(deltas);

  return Object.freeze({
    currentTier,
    effectiveTier: currentTier,
    isFirstOpening: false,
    costCoins: 0,
    fundedCoins: 0,
    burnedCoins: 0,
    nextUnallocatedPot: currentUnallocatedPot,
    deltas,
  });
}

/**
 * Calculates Special Requests capacity upgrades.
 *
 * Rule:
 * - Starter capacity: 1 open request (free after teller enablement).
 * - Upgraded capacity: 1 -> 5 open requests costs 10 coins.
 * - Fee routes into lottery unallocated pot Q (0..100).
 */
export function calculateRequestUpgrade(
  currentCapacity: RequestCapacity,
  targetCapacity: RequestCapacity,
  currentUnallocatedPot: number,
  availableCoins?: number
): Readonly<RequestUpgradeCalculation> {
  assertRequestCapacity(currentCapacity, 'currentCapacity');
  assertRequestCapacity(targetCapacity, 'targetCapacity');
  assertSafeInteger(currentUnallocatedPot, 'currentUnallocatedPot');

  if (currentCapacity === REQUEST_CAPACITY_STARTER && targetCapacity === REQUEST_CAPACITY_MAX) {
    const costCoins = REQUEST_UPGRADE_COST_COINS;

    if (availableCoins !== undefined) {
      assertSafeInteger(availableCoins, 'availableCoins');
      if (availableCoins < costCoins) {
        throw new FeePolicyError(
          'INSUFFICIENT_FUNDS',
          `Insufficient available coins for Special Requests upgrade: required ${costCoins}, available ${availableCoins}`,
          { required: costCoins, available: availableCoins, currentCapacity, targetCapacity }
        );
      }
    }

    const routing = routeNonTicketFee(costCoins, currentUnallocatedPot, 'requestUpgrade');

    return Object.freeze({
      currentCapacity,
      targetCapacity,
      costCoins,
      feeSource: 'requestUpgrade',
      fundedCoins: routing.fundedCoins,
      burnedCoins: routing.burnedCoins,
      nextUnallocatedPot: routing.nextUnallocatedPot,
      deltas: routing.deltas,
    });
  }

  throw new FeePolicyError(
    'INVALID_CAPACITY_TRANSITION',
    `Invalid Special Requests capacity transition ${currentCapacity} -> ${targetCapacity}. Only 1 -> 5 is allowed.`,
    { currentCapacity, targetCapacity }
  );
}
