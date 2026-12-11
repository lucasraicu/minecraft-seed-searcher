/**
 * Central Bank & Player Economy - Weekly Saturday Mega Lottery ($L_{\text{mega}}$)
 *
 * SPECIFICATION & INVARIANTS:
 * 1. Mega Lottery Liability Model:
 *    L_mega = megaReservedPrize + megaPrizeClaims + megaRefundLiabilities
 *    - megaReservedPrize: Exactly 200 coins reserved from Royal Treasury at round open.
 *    - megaPrizeClaims: 200 coins held for the winning player claim upon a successful draw.
 *    - megaRefundLiabilities: Cumulative ticket payments (10 coins per ticket) held in escrow
 *      during sales. CANNOT be spent or diverted before quorum determination.
 *
 * 2. Sales Window & Civil Schedule (America/Chicago):
 *    - Sales open: Sunday 00:00:00.000 local Chicago time.
 *    - Sales close: Saturday 21:59:59.999 local Chicago time (Saturday 22:00:00.000 exclusive).
 *    - Target draw time: Saturday 22:00:00.000 local Chicago time.
 *    - Ticket price: Exactly 10 coins.
 *    - Limit: Maximum 3 tickets per account per round.
 *
 * 3. Quorum Requirements & Draw Rules:
 *    - Quorum requirement: Minimum 3 distinct buyer accounts (distinctBuyerCount >= 3).
 *    - If Quorum >= 3 (Successful Draw):
 *      - Uniformly picks 1 winning ticket among all sold tickets.
 *      - 200c prize moves from megaReservedPrize to megaPrizeClaims (or immediate credit).
 *      - megaRefundLiabilities is fully released into freeTreasury.
 *    - If Quorum < 3 (Quorum Failure):
 *      - Round is CANCELLED immediately.
 *      - 100% full refund of all tickets to buyers from megaRefundLiabilities.
 *      - 200c prize reservation is released back to freeTreasury.
 *      - NO postponement, NO rollover to midweek.
 *
 * 4. Immutability & Safety:
 *    - Pure functional methods with zero side-effects.
 *    - Deeply frozen immutable objects returned from all operations.
 *    - Strict safe integer arithmetic and monetary delta conservation.
 */

import {
  utcEpochToChicagoCivil,
  chicagoCivilToUtcEpoch,
  dayOfWeek,
  civilToDays,
  daysToCivil,
  formatDateKey,
  parseDateKey,
  assertValidEpoch,
} from './lottery_schedule.js';

import {
  RoyalTreasuryState,
  MacroMonetaryDeltas,
  deepFreeze,
  assertSafeInteger,
  assertMonetaryDeltaConservation,
  reserveMegaJackpot,
  releaseMegaJackpotToTreasury,
  creditMegaRefundLiabilitiesToTreasury,
} from './royal_treasury.js';

// ============================================================================
// Authoritative Constants
// ============================================================================

export const MEGA_PRIZE_COINS = 200;
export const MEGA_TICKET_PRICE_COINS = 10;
export const MEGA_MAX_TICKETS_PER_ACCOUNT = 3;
export const MEGA_QUORUM_ACCOUNTS = 3;

export const MEGA_DRAW_TARGET_HOUR = 22;
export const MEGA_DRAW_TARGET_MINUTE = 0;
export const MEGA_DRAW_TARGET_SECOND = 0;
export const MEGA_FUNDING_DEADLINE_HOUR = 12;
export const MEGA_FUNDING_DEADLINE_MINUTE = 0;

export const SUNDAY_DAY_OF_WEEK = 0;
export const SATURDAY_DAY_OF_WEEK = 6;

// ============================================================================
// Domain Types & Interfaces
// ============================================================================

export type MegaRoundStatus =
  | 'UNOPENED'
  | 'OPEN'
  | 'CLOSED_WAITING_DRAW'
  | 'DRAWN'
  | 'CANCELLED';

export interface MegaTicketRecord {
  readonly ticketId: string;
  readonly accountId: string;
  readonly roundId: string;
  readonly purchasedAtMs: number;
  readonly purchaseIndex: number;
}

export interface MegaRefundRecord {
  readonly accountId: string;
  readonly ticketCount: number;
  readonly refundCoins: number;
  readonly status: 'PENDING' | 'CREDITED';
}

export interface MegaRoundSchedule {
  readonly roundId: string;
  readonly startDateKey: string;
  readonly drawDateKey: string;
  readonly weekStartEpochMs: number;
  readonly fundingCloseEpochMs?: number;
  readonly salesCloseEpochMs: number;
  readonly drawTargetEpochMs: number;
  readonly roundEndEpochMs: number;
}

export interface MegaRoundState {
  readonly roundId: string;
  readonly status: MegaRoundStatus;
  readonly schedule: MegaRoundSchedule;
  /** Financial liabilities (L_mega components) */
  readonly megaReservedPrize: number;
  readonly megaPrizeClaims: number;
  readonly megaRefundLiabilities: number;
  /** Sold tickets */
  readonly tickets: readonly MegaTicketRecord[];
  /** Tickets per buyer account */
  readonly accountTicketCounts: Readonly<Record<string, number>>;
  /** Number of distinct buyer accounts */
  readonly distinctBuyerCount: number;
  /** Draw outcome details (if drawn) */
  readonly winnerAccountId?: string;
  readonly winningTicketId?: string;
  readonly winningTicketIndex?: number;
  readonly drawnAtMs?: number;
  /** Cancellation outcome details (if cancelled) */
  readonly cancellationReason?: string;
  readonly cancelledAtMs?: number;
  readonly refunds?: readonly MegaRefundRecord[];
  /** Monotonic revision number */
  readonly revision: number;
}

export interface MegaDrawEvaluationResult {
  readonly nextRound: MegaRoundState;
  readonly outcome: 'DRAWN' | 'CANCELLED';
  readonly winnerAccountId?: string;
  readonly winningTicketId?: string;
  readonly winningTicketIndex?: number;
  readonly refunds?: readonly MegaRefundRecord[];
  readonly deltas: MacroMonetaryDeltas;
}

// ============================================================================
// Errors & Error Codes
// ============================================================================

export type MegaLotteryErrorCode =
  | 'INVALID_ARGUMENT'
  | 'UNSAFE_INTEGER'
  | 'NEGATIVE_AMOUNT'
  | 'INVALID_STATE'
  | 'SALES_CLOSED'
  | 'TICKET_COUNT_OUT_OF_RANGE'
  | 'TICKET_LIMIT_EXCEEDED'
  | 'INSUFFICIENT_FUNDS'
  | 'DRAW_PREMATURE'
  | 'ALREADY_DRAWN'
  | 'ALREADY_CANCELLED'
  | 'QUORUM_FAILED'
  | 'UNAUTHORIZED_CLAIM'
  | 'NO_PRIZE_TO_CLAIM'
  | 'NO_REFUND_AVAILABLE';

export class MegaLotteryError extends Error {
  public readonly code: MegaLotteryErrorCode;
  public readonly details?: Readonly<Record<string, unknown>>;

  constructor(
    code: MegaLotteryErrorCode,
    message: string,
    details?: Readonly<Record<string, unknown>>
  ) {
    super(`[MegaLottery:${code}] ${message}`);
    this.name = 'MegaLotteryError';
    this.code = code;
    this.details = details ? deepFreeze({ ...details }) : undefined;
    Object.freeze(this);
  }
}

// ============================================================================
// Calculation Helpers
// ============================================================================

/**
 * Calculates total liabilities for the Mega Lottery:
 * L_mega = megaReservedPrize + megaPrizeClaims + megaRefundLiabilities
 */
export function calculateMegaLiabilities(state: MegaRoundState): number {
  assertSafeInteger(state.megaReservedPrize, 'state.megaReservedPrize');
  assertSafeInteger(state.megaPrizeClaims, 'state.megaPrizeClaims');
  assertSafeInteger(state.megaRefundLiabilities, 'state.megaRefundLiabilities');
  return state.megaReservedPrize + state.megaPrizeClaims + state.megaRefundLiabilities;
}

// ============================================================================
// Schedule Resolution
// ============================================================================

/**
 * Computes the Mega round schedule for the week containing epochMs in America/Chicago.
 * Week starts Sunday 00:00:00 CST/CDT and ends Saturday 23:59:59.999 CST/CDT.
 * Sales close Saturday 22:00:00 CST/CDT (draw time).
 */
export function computeMegaRoundSchedule(epochMs: number): Readonly<MegaRoundSchedule> {
  assertValidEpoch(epochMs, 'epochMs');

  const civil = utcEpochToChicagoCivil(epochMs);
  const dow = dayOfWeek(civil.year, civil.month, civil.day); // 0 = Sunday, ..., 6 = Saturday

  const currentCivilDays = civilToDays(civil.year, civil.month, civil.day);
  const sundayDays = currentCivilDays - dow;
  const saturdayDays = sundayDays + SATURDAY_DAY_OF_WEEK;

  const sundayCivil = daysToCivil(sundayDays);
  const saturdayCivil = daysToCivil(saturdayDays);

  const startDateKey = formatDateKey(sundayCivil.year, sundayCivil.month, sundayCivil.day);
  const drawDateKey = formatDateKey(saturdayCivil.year, saturdayCivil.month, saturdayCivil.day);
  const roundId = `mega-${drawDateKey}`;

  const weekStartEpochMs = chicagoCivilToUtcEpoch(
    sundayCivil.year,
    sundayCivil.month,
    sundayCivil.day,
    0,
    0,
    0,
    0
  ).epochMs;

  const fundingCloseEpochMs = chicagoCivilToUtcEpoch(
    saturdayCivil.year,
    saturdayCivil.month,
    saturdayCivil.day,
    MEGA_FUNDING_DEADLINE_HOUR,
    MEGA_FUNDING_DEADLINE_MINUTE,
    0,
    0
  ).epochMs;

  const salesCloseEpochMs = chicagoCivilToUtcEpoch(
    saturdayCivil.year,
    saturdayCivil.month,
    saturdayCivil.day,
    MEGA_DRAW_TARGET_HOUR,
    MEGA_DRAW_TARGET_MINUTE,
    MEGA_DRAW_TARGET_SECOND,
    0
  ).epochMs;

  const drawTargetEpochMs = salesCloseEpochMs;

  const roundEndEpochMs = chicagoCivilToUtcEpoch(
    saturdayCivil.year,
    saturdayCivil.month,
    saturdayCivil.day,
    23,
    59,
    59,
    999
  ).epochMs;

  return deepFreeze({
    roundId,
    startDateKey,
    drawDateKey,
    weekStartEpochMs,
    fundingCloseEpochMs,
    salesCloseEpochMs,
    drawTargetEpochMs,
    roundEndEpochMs,
  });
}

/**
 * Returns Saturday 12:00:00 Chicago funding cutoff epoch for a Mega schedule,
 * falling back to drawDateKey for persisted rounds created before fundingCloseEpochMs existed.
 */
export function megaFundingCloseEpochMs(schedule: MegaRoundSchedule): number {
  if (schedule.fundingCloseEpochMs !== undefined) return schedule.fundingCloseEpochMs;
  const civil = parseDateKey(schedule.drawDateKey);
  return chicagoCivilToUtcEpoch(
    civil.year,
    civil.month,
    civil.day,
    MEGA_FUNDING_DEADLINE_HOUR,
    MEGA_FUNDING_DEADLINE_MINUTE,
    0,
    0
  ).epochMs;
}

export type MegaWeekPhase =
  | 'OPEN'
  | 'SALES_CLOSED'
  | 'DRAWN'
  | 'CANCELLED'
  | 'AWAITING_FUNDING'
  | 'MISSED_FUNDING_CUTOFF';

export interface MegaWeekStatus {
  readonly phase: MegaWeekPhase;
  readonly currentWeek: Readonly<MegaRoundSchedule>;
  readonly fundingCloseEpochMs: number;
  readonly currentRound?: MegaRoundState;
  readonly latestRound?: MegaRoundState;
  readonly freeTreasuryCoins: number;
  readonly missingCoins: number;
}

/**
 * Classifies the active Mega Lottery week from shared schedule, round state, and free treasury reserve.
 */
export function getMegaWeekStatus(
  round: MegaRoundState | undefined,
  freeTreasuryCoins: number,
  nowEpochMs: number
): MegaWeekStatus {
  const currentWeek = computeMegaRoundSchedule(nowEpochMs);
  const fundingCloseEpochMs = megaFundingCloseEpochMs(currentWeek);
  const currentRound = round && round.roundId === currentWeek.roundId ? round : undefined;
  const free = Math.max(0, Math.floor(freeTreasuryCoins));
  const missingCoins = Math.max(0, MEGA_PRIZE_COINS - free);
  let phase: MegaWeekPhase;
  if (currentRound?.status === 'OPEN') {
    phase = isMegaSalesWindowOpen(currentRound, nowEpochMs) ? 'OPEN' : 'SALES_CLOSED';
  } else if (currentRound?.status === 'CLOSED_WAITING_DRAW') {
    phase = 'SALES_CLOSED';
  } else if (currentRound?.status === 'DRAWN') {
    phase = 'DRAWN';
  } else if (currentRound?.status === 'CANCELLED') {
    phase = 'CANCELLED';
  } else if (nowEpochMs < fundingCloseEpochMs) {
    phase = 'AWAITING_FUNDING';
  } else {
    phase = 'MISSED_FUNDING_CUTOFF';
  }
  return {
    phase,
    currentWeek,
    fundingCloseEpochMs,
    currentRound,
    latestRound: round,
    freeTreasuryCoins: free,
    missingCoins,
  };
}

/**
 * Determines whether ticket sales are currently open for a given round at nowEpochMs.
 */
export function isMegaSalesWindowOpen(state: Pick<MegaRoundState,'status'|'schedule'>, nowEpochMs: number): boolean {
  if (state.status !== 'OPEN') return false;
  return nowEpochMs >= state.schedule.weekStartEpochMs && nowEpochMs < state.schedule.salesCloseEpochMs;
}

// ============================================================================
// Lifecycle Transitions
// ============================================================================

/**
 * Creates a new UNOPENED Mega lottery round for a schedule.
 */
export function createUnopenedMegaRound(schedule: MegaRoundSchedule): Readonly<MegaRoundState> {
  return deepFreeze({
    roundId: schedule.roundId,
    status: 'UNOPENED',
    schedule,
    megaReservedPrize: 0,
    megaPrizeClaims: 0,
    megaRefundLiabilities: 0,
    tickets: [],
    accountTicketCounts: {},
    distinctBuyerCount: 0,
    revision: 0,
  });
}

/**
 * Opens a Mega lottery round by reserving 200 coins from Royal Treasury into megaReservedPrize.
 * deltaT_royal = -200, deltaL_mega = +200.
 */
export function openMegaRound(
  schedule: MegaRoundSchedule,
  treasuryState: RoyalTreasuryState
): Readonly<{
  nextRound: MegaRoundState;
  nextTreasury: RoyalTreasuryState;
  deltas: MacroMonetaryDeltas;
}> {
  const treasuryReservation = reserveMegaJackpot(treasuryState);

  const nextRound: MegaRoundState = deepFreeze({
    roundId: schedule.roundId,
    status: 'OPEN',
    schedule,
    megaReservedPrize: MEGA_PRIZE_COINS,
    megaPrizeClaims: 0,
    megaRefundLiabilities: 0,
    tickets: [],
    accountTicketCounts: {},
    distinctBuyerCount: 0,
    revision: 1,
  });

  return deepFreeze({
    nextRound,
    nextTreasury: treasuryReservation.nextState,
    deltas: treasuryReservation.deltas,
  });
}

/**
 * Purchases 1..3 Mega Lottery tickets for an account.
 * - Ticket price: 10 coins.
 * - Max 3 tickets per account per round.
 * - Ticket payments are held in megaRefundLiabilities and cannot be spent elsewhere before quorum decision.
 * deltaC = -cost, deltaL_mega = +cost.
 */
export function purchaseMegaTickets(
  state: MegaRoundState,
  accountId: string,
  ticketCount: number,
  buyerAvailableCoins: number,
  nowEpochMs: number
): Readonly<{
  nextRound: MegaRoundState;
  costCoins: number;
  buyerRemainingCoins: number;
  deltas: MacroMonetaryDeltas;
}> {
  assertValidEpoch(nowEpochMs, 'nowEpochMs');
  assertSafeInteger(ticketCount, 'ticketCount');
  assertSafeInteger(buyerAvailableCoins, 'buyerAvailableCoins');

  if (typeof accountId !== 'string' || accountId.trim() === '') {
    throw new MegaLotteryError('INVALID_ARGUMENT', 'accountId must be a non-empty string');
  }

  if (state.status !== 'OPEN') {
    throw new MegaLotteryError(
      'INVALID_STATE',
      `Cannot purchase tickets: round ${state.roundId} is in status ${state.status} (expected OPEN)`
    );
  }

  if (nowEpochMs < state.schedule.weekStartEpochMs || nowEpochMs >= state.schedule.salesCloseEpochMs) {
    throw new MegaLotteryError(
      'SALES_CLOSED',
      `Cannot purchase tickets: current time ${nowEpochMs} is outside the sales window [${state.schedule.weekStartEpochMs}, ${state.schedule.salesCloseEpochMs})`
    );
  }

  if (ticketCount < 1 || ticketCount > MEGA_MAX_TICKETS_PER_ACCOUNT) {
    throw new MegaLotteryError(
      'TICKET_COUNT_OUT_OF_RANGE',
      `ticketCount must be between 1 and ${MEGA_MAX_TICKETS_PER_ACCOUNT}, got ${ticketCount}`
    );
  }

  const existingCount = state.accountTicketCounts[accountId] || 0;
  if (existingCount + ticketCount > MEGA_MAX_TICKETS_PER_ACCOUNT) {
    throw new MegaLotteryError(
      'TICKET_LIMIT_EXCEEDED',
      `Purchase exceeds per-account limit of ${MEGA_MAX_TICKETS_PER_ACCOUNT} tickets (current: ${existingCount}, requested: ${ticketCount})`
    );
  }

  const costCoins = ticketCount * MEGA_TICKET_PRICE_COINS;
  if (buyerAvailableCoins < costCoins) {
    throw new MegaLotteryError(
      'INSUFFICIENT_FUNDS',
      `Insufficient coins for Mega ticket purchase (cost: ${costCoins}, available: ${buyerAvailableCoins})`
    );
  }

  const newTickets: MegaTicketRecord[] = [];
  for (let i = 0; i < ticketCount; i++) {
    const purchaseIndex = state.tickets.length + i;
    const ticketId = `${state.roundId}-${accountId}-${purchaseIndex + 1}`;
    newTickets.push({
      ticketId,
      accountId,
      roundId: state.roundId,
      purchasedAtMs: nowEpochMs,
      purchaseIndex,
    });
  }

  const nextTickets = [...state.tickets, ...newTickets];
  const nextAccountCounts = {
    ...state.accountTicketCounts,
    [accountId]: existingCount + ticketCount,
  };
  const nextDistinctBuyers = existingCount === 0 ? state.distinctBuyerCount + 1 : state.distinctBuyerCount;
  const nextRefundLiabilities = state.megaRefundLiabilities + costCoins;

  const nextRound: MegaRoundState = deepFreeze({
    roundId: state.roundId,
    status: 'OPEN',
    schedule: state.schedule,
    megaReservedPrize: state.megaReservedPrize,
    megaPrizeClaims: state.megaPrizeClaims,
    megaRefundLiabilities: nextRefundLiabilities,
    tickets: nextTickets,
    accountTicketCounts: nextAccountCounts,
    distinctBuyerCount: nextDistinctBuyers,
    revision: state.revision + 1,
  });

  const deltas: MacroMonetaryDeltas = deepFreeze({
    deltaC: -costCoins,
    deltaJ_jobs: 0,
    deltaJ_arena: 0,
    deltaJ_bounty: 0,
    deltaL_daily: 0,
    deltaL_mega: costCoins,
    deltaT_royal: 0,
    deltaB: 0,
    deltaR: 0,
  });

  assertMonetaryDeltaConservation(deltas, 'purchaseMegaTickets');

  return deepFreeze({
    nextRound,
    costCoins,
    buyerRemainingCoins: buyerAvailableCoins - costCoins,
    deltas,
  });
}

/**
 * Closes admissions and transitions to CLOSED_WAITING_DRAW once sales close at 21:59:59.999 Chicago.
 */
export function closeMegaSales(state: MegaRoundState, nowEpochMs: number): Readonly<MegaRoundState> {
  assertValidEpoch(nowEpochMs, 'nowEpochMs');

  if (state.status !== 'OPEN') {
    return state;
  }

  if (nowEpochMs < state.schedule.salesCloseEpochMs) {
    throw new MegaLotteryError(
      'INVALID_STATE',
      `Cannot close sales early: current time ${nowEpochMs} is before salesCloseEpochMs ${state.schedule.salesCloseEpochMs}`
    );
  }

  return deepFreeze({
    ...state,
    status: 'CLOSED_WAITING_DRAW',
    revision: state.revision + 1,
  });
}

type MegaPicker = (() => number) | {pickIndex:(population:number)=>number};

export function selectMegaTicketIndex(population: number, rng: MegaPicker): number {
  if (typeof rng === 'function') {
    const fraction = rng();
    const bounded = Math.max(0, Math.min(0.999999999999, Number.isFinite(fraction) ? fraction : 0));
    return Math.floor(bounded * population);
  }
  const index = rng.pickIndex(population);
  if (!Number.isSafeInteger(index) || index < 0 || index >= population)
    throw new MegaLotteryError('INVALID_STATE', 'Ticket index outside the current draw');
  return index;
}

/**
 * Evaluates the Saturday Mega Jackpot draw at Saturday 22:00:00 America/Chicago:
 * - Quorum requirement: distinctBuyerCount >= 3.
 *
 * Case Quorum Met (>= 3):
 * - Exactly 1 winning ticket selected uniformly at random.
 * - 200c prize moves from megaReservedPrize to megaPrizeClaims (deltaL_mega = 0).
 * - megaRefundLiabilities released into freeTreasury (deltaL_mega = -RL, deltaT_royal = +RL).
 *
 * Case Quorum Failed (< 3):
 * - Round is CANCELLED immediately.
 * - 200c prize reservation returned to freeTreasury (deltaL_mega = -200, deltaT_royal = +200).
 * - 100% full refund of all tickets to buyers from megaRefundLiabilities (deltaL_mega = -RL, deltaC = +RL).
 * - NO postponement, NO rollover to midweek.
 */
export function evaluateMegaDraw(
  state: MegaRoundState,
  nowEpochMs: number,
  rng: MegaPicker = Math.random
): Readonly<MegaDrawEvaluationResult> {
  assertValidEpoch(nowEpochMs, 'nowEpochMs');

  if (state.status !== 'OPEN' && state.status !== 'CLOSED_WAITING_DRAW') {
    throw new MegaLotteryError(
      'INVALID_STATE',
      `Cannot evaluate draw: round ${state.roundId} is in status ${state.status} (expected OPEN or CLOSED_WAITING_DRAW)`
    );
  }

  if (nowEpochMs < state.schedule.drawTargetEpochMs) {
    throw new MegaLotteryError(
      'DRAW_PREMATURE',
      `Cannot draw prematurely: current time ${nowEpochMs} is before drawTargetEpochMs ${state.schedule.drawTargetEpochMs}`
    );
  }

  const hasQuorum = state.distinctBuyerCount >= MEGA_QUORUM_ACCOUNTS;

  if (hasQuorum) {
    // Quorum met: select 1 random winner among all sold tickets
    if (state.tickets.length === 0) {
      throw new MegaLotteryError('INVALID_STATE', 'Quorum met but zero tickets in pool');
    }

    const winningTicketIndex = selectMegaTicketIndex(state.tickets.length, rng);
    const winningTicket = state.tickets[winningTicketIndex];
    const winnerAccountId = winningTicket.accountId;

    const nextRound: MegaRoundState = deepFreeze({
      roundId: state.roundId,
      status: 'DRAWN',
      schedule: state.schedule,
      megaReservedPrize: 0,
      megaPrizeClaims: MEGA_PRIZE_COINS,
      megaRefundLiabilities: 0,
      tickets: state.tickets,
      accountTicketCounts: state.accountTicketCounts,
      distinctBuyerCount: state.distinctBuyerCount,
      winnerAccountId,
      winningTicketId: winningTicket.ticketId,
      winningTicketIndex,
      drawnAtMs: nowEpochMs,
      revision: state.revision + 1,
    });

    // Monetary deltas:
    // - Prize moves within L_mega from reserved to claims (0 net)
    // - Ticket refund liabilities released to Royal Treasury
    const deltas: MacroMonetaryDeltas = deepFreeze({
      deltaC: 0,
      deltaJ_jobs: 0,
      deltaJ_arena: 0,
      deltaJ_bounty: 0,
      deltaL_daily: 0,
      deltaL_mega: -state.megaRefundLiabilities,
      deltaT_royal: state.megaRefundLiabilities,
      deltaB: 0,
      deltaR: 0,
    });

    assertMonetaryDeltaConservation(deltas, 'evaluateMegaDraw:QuorumMet');

    return deepFreeze({
      nextRound,
      outcome: 'DRAWN',
      winnerAccountId,
      winningTicketId: winningTicket.ticketId,
      winningTicketIndex,
      deltas,
    });
  } else {
    // Quorum failed (< 3 distinct accounts): CANCEL and 100% full refund
    const cancellationReason = `QUORUM_FAILED: Distinct buyer count (${state.distinctBuyerCount}) did not meet minimum quorum of ${MEGA_QUORUM_ACCOUNTS}`;

    const refunds: MegaRefundRecord[] = [];
    for (const [accountId, ticketCount] of Object.entries(state.accountTicketCounts)) {
      if (ticketCount > 0) {
        refunds.push({
          accountId,
          ticketCount,
          refundCoins: ticketCount * MEGA_TICKET_PRICE_COINS,
          status: 'PENDING',
        });
      }
    }

    const nextRound: MegaRoundState = deepFreeze({
      roundId: state.roundId,
      status: 'CANCELLED',
      schedule: state.schedule,
      megaReservedPrize: 0,
      megaPrizeClaims: 0,
      megaRefundLiabilities: state.megaRefundLiabilities, // Retain as counted liability until settled!
      tickets: state.tickets,
      accountTicketCounts: state.accountTicketCounts,
      distinctBuyerCount: state.distinctBuyerCount,
      cancellationReason,
      cancelledAtMs: nowEpochMs,
      refunds,
      revision: state.revision + 1,
    });

    // Monetary deltas:
    // - 200c prize reservation returns to freeTreasury: deltaT_royal = +200
    // - Ticket funds remain backed in megaRefundLiabilities until individual settleMegaRefund credits C
    // - L_mega discharges the prize reservation: deltaL_mega = -200
    const deltas: MacroMonetaryDeltas = deepFreeze({
      deltaC: 0,
      deltaJ_jobs: 0,
      deltaJ_arena: 0,
      deltaJ_bounty: 0,
      deltaL_daily: 0,
      deltaL_mega: -MEGA_PRIZE_COINS,
      deltaT_royal: MEGA_PRIZE_COINS,
      deltaB: 0,
      deltaR: 0,
    });

    assertMonetaryDeltaConservation(deltas, 'evaluateMegaDraw:QuorumFailed');

    return deepFreeze({
      nextRound,
      outcome: 'CANCELLED',
      cancellationReason,
      refunds,
      deltas,
    });
  }
}

/**
 * Claims the 200-coin Mega jackpot prize for the winning account.
 * Moves 200 coins from megaPrizeClaims to player balance C.
 * deltaL_mega = -200, deltaC = +200.
 */
export function claimMegaPrize(
  state: MegaRoundState,
  accountId: string
): Readonly<{
  nextRound: MegaRoundState;
  prizeCoins: number;
  deltas: MacroMonetaryDeltas;
}> {
  if (state.status !== 'DRAWN') {
    throw new MegaLotteryError(
      'INVALID_STATE',
      `Cannot claim Mega prize: round is in status ${state.status} (expected DRAWN)`
    );
  }

  if (state.winnerAccountId !== accountId) {
    throw new MegaLotteryError(
      'UNAUTHORIZED_CLAIM',
      `Account ${accountId} is not the winner of Mega round ${state.roundId} (winner: ${state.winnerAccountId})`
    );
  }

  if (state.megaPrizeClaims < MEGA_PRIZE_COINS) {
    throw new MegaLotteryError(
      'NO_PRIZE_TO_CLAIM',
      `No prize claims remaining to claim in round ${state.roundId} (claims: ${state.megaPrizeClaims})`
    );
  }

  const nextRound: MegaRoundState = deepFreeze({
    ...state,
    megaPrizeClaims: state.megaPrizeClaims - MEGA_PRIZE_COINS,
    revision: state.revision + 1,
  });

  const deltas: MacroMonetaryDeltas = deepFreeze({
    deltaC: MEGA_PRIZE_COINS,
    deltaJ_jobs: 0,
    deltaJ_arena: 0,
    deltaJ_bounty: 0,
    deltaL_daily: 0,
    deltaL_mega: -MEGA_PRIZE_COINS,
    deltaT_royal: 0,
    deltaB: 0,
    deltaR: 0,
  });

  assertMonetaryDeltaConservation(deltas, 'claimMegaPrize');

  return deepFreeze({
    nextRound,
    prizeCoins: MEGA_PRIZE_COINS,
    deltas,
  });
}

/**
 * Settles a pending ticket refund for an account after round cancellation.
 * Discharges the refund from megaRefundLiabilities and returns balancing monetary deltas.
 */
export function settleMegaRefund(
  state: MegaRoundState,
  accountId: string
): Readonly<{
  nextRound: MegaRoundState;
  refundCoins: number;
  deltas: MacroMonetaryDeltas;
}> {
  if (state.status !== 'CANCELLED') {
    throw new MegaLotteryError(
      'INVALID_STATE',
      `Cannot settle refund: round ${state.roundId} is in status ${state.status} (expected CANCELLED)`
    );
  }

  if (!state.refunds) {
    throw new MegaLotteryError('NO_REFUND_AVAILABLE', 'No refunds recorded on cancelled round');
  }

  const recordIndex = state.refunds.findIndex((r) => r.accountId === accountId);
  if (recordIndex === -1) {
    throw new MegaLotteryError(
      'NO_REFUND_AVAILABLE',
      `No refund record found for account ${accountId} in round ${state.roundId}`
    );
  }

  const record = state.refunds[recordIndex];
  if (record.status === 'CREDITED') {
    throw new MegaLotteryError(
      'NO_REFUND_AVAILABLE',
      `Refund for account ${accountId} in round ${state.roundId} is already CREDITED`
    );
  }

  const updatedRefunds = state.refunds.map((r, i) =>
    i === recordIndex ? { ...r, status: 'CREDITED' as const } : r
  );

  const nextRefundLiabilities = Math.max(0, state.megaRefundLiabilities - record.refundCoins);

  const nextRound: MegaRoundState = deepFreeze({
    ...state,
    megaRefundLiabilities: nextRefundLiabilities,
    refunds: updatedRefunds,
    revision: state.revision + 1,
  });

  const deltas: MacroMonetaryDeltas = deepFreeze({
    deltaC: record.refundCoins,
    deltaJ_jobs: 0,
    deltaJ_arena: 0,
    deltaJ_bounty: 0,
    deltaL_daily: 0,
    deltaL_mega: -record.refundCoins,
    deltaT_royal: 0,
    deltaB: 0,
    deltaR: 0,
  });

  assertMonetaryDeltaConservation(deltas, 'settleMegaRefund');

  return deepFreeze({
    nextRound,
    refundCoins: record.refundCoins,
    deltas,
  });
}

/**
 * Settles all pending ticket refunds for all accounts on a cancelled round at once.
 */
export function settleAllMegaRefunds(
  state: MegaRoundState
): Readonly<{
  nextRound: MegaRoundState;
  totalRefundedCoins: number;
  deltas: MacroMonetaryDeltas;
}> {
  if (state.status !== 'CANCELLED') {
    throw new MegaLotteryError('INVALID_STATE', `Round ${state.roundId} is not CANCELLED`);
  }
  const pendingRefunds = (state.refunds ?? []).filter((r) => r.status === 'PENDING');
  const totalCoins = pendingRefunds.reduce((sum, r) => sum + r.refundCoins, 0);

  const updatedRefunds = (state.refunds ?? []).map((r) => ({
    ...r,
    status: 'CREDITED' as const,
  }));

  const nextRound: MegaRoundState = deepFreeze({
    ...state,
    megaRefundLiabilities: 0,
    refunds: updatedRefunds,
    revision: state.revision + 1,
  });

  const deltas: MacroMonetaryDeltas = deepFreeze({
    deltaC: totalCoins,
    deltaJ_jobs: 0,
    deltaJ_arena: 0,
    deltaJ_bounty: 0,
    deltaL_daily: 0,
    deltaL_mega: -totalCoins,
    deltaT_royal: 0,
    deltaB: 0,
    deltaR: 0,
  });

  assertMonetaryDeltaConservation(deltas, 'settleAllMegaRefunds');

  return deepFreeze({
    nextRound,
    totalRefundedCoins: totalCoins,
    deltas,
  });
}

// ============================================================================
// Combined End-to-End Treasury & Mega Lottery Integration Helper
// ============================================================================

/**
 * Evaluates the Mega Jackpot draw and atomically settles all Treasury obligations:
 * - If DRAWN: releases ticket sales into freeTreasury.
 * - If CANCELLED: releases the 200 prize back to freeTreasury.
 */
export function evaluateAndSettleMegaDrawWithTreasury(
  roundState: MegaRoundState,
  treasuryState: RoyalTreasuryState,
  nowEpochMs: number,
  rng: () => number = Math.random
): Readonly<{
  nextRound: MegaRoundState;
  nextTreasury: RoyalTreasuryState;
  outcome: 'DRAWN' | 'CANCELLED';
  winnerAccountId?: string;
  winningTicketId?: string;
  refunds?: readonly MegaRefundRecord[];
  deltas: MacroMonetaryDeltas;
}> {
  const drawResult = evaluateMegaDraw(roundState, nowEpochMs, rng);

  let nextTreasury: RoyalTreasuryState;
  if (drawResult.outcome === 'DRAWN') {
    // Ticket revenue released to Treasury
    const treasuryCredit = creditMegaRefundLiabilitiesToTreasury(
      treasuryState,
      roundState.megaRefundLiabilities
    );
    nextTreasury = treasuryCredit.nextState;
  } else {
    // 200 prize returned to Treasury
    const treasuryRelease = releaseMegaJackpotToTreasury(
      treasuryState,
      MEGA_PRIZE_COINS
    );
    nextTreasury = treasuryRelease.nextState;
  }

  return deepFreeze({
    nextRound: drawResult.nextRound,
    nextTreasury,
    outcome: drawResult.outcome,
    winnerAccountId: drawResult.winnerAccountId,
    winningTicketId: drawResult.winningTicketId,
    refunds: drawResult.refunds,
    deltas: drawResult.deltas,
  });
}
