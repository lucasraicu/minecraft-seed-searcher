/**
 * Unit & Invariant Tests - Weekly Saturday Mega Lottery ($L_{\text{mega}}$)
 *
 * Verifies:
 * 1. Mega Lottery liability model: L_mega = megaReservedPrize + megaPrizeClaims + megaRefundLiabilities.
 * 2. Schedule calculations & America/Chicago boundaries:
 *    - Sales open Sunday 00:00:00 to Saturday 21:59:59.999 (22:00:00 exclusive).
 *    - Draw target: Saturday 22:00:00.
 *    - Multi-week and DST transitions.
 * 3. Round opening with 200-coin Treasury reservation.
 * 4. Ticket purchasing:
 *    - 10 coins per ticket, max 3 tickets per account per round.
 *    - Strict sales window enforcement.
 *    - Refund liabilities protection during round.
 * 5. Draw evaluation with Quorum Met (>= 3 distinct accounts):
 *    - Uniform random ticket selection.
 *    - 200c prize moves to megaPrizeClaims.
 *    - megaRefundLiabilities released into freeTreasury.
 *    - Winner prize claiming and conservation.
 * 6. Draw evaluation with Quorum Failed (< 3 distinct accounts):
 *    - Immediate round CANCELLATION (no postponement, no rollover).
 *    - 100% full ticket refunds to all buyers from megaRefundLiabilities.
 *    - 200c prize reservation returned to freeTreasury.
 *    - Full delta conservation across all sectors.
 * 7. Combined end-to-end integration with RoyalTreasuryState.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  MEGA_PRIZE_COINS,
  MEGA_TICKET_PRICE_COINS,
  MEGA_MAX_TICKETS_PER_ACCOUNT,
  MEGA_QUORUM_ACCOUNTS,
  MEGA_DRAW_TARGET_HOUR,
  MEGA_DRAW_TARGET_MINUTE,
  MEGA_DRAW_TARGET_SECOND,
  MegaLotteryError,
  calculateMegaLiabilities,
  computeMegaRoundSchedule,
  isMegaSalesWindowOpen,
  createUnopenedMegaRound,
  openMegaRound,
  purchaseMegaTickets,
  closeMegaSales,
  evaluateMegaDraw,
  claimMegaPrize,
  settleMegaRefund,
  evaluateAndSettleMegaDrawWithTreasury,
  MegaRoundState,
} from '../../src/core/mega_lottery.js';

import {
  createInitialTreasuryState,
  calculateRoyalTreasuryTotal,
  verifyMacroInvariant,
  MacroEconomyLedger,
} from '../../src/core/royal_treasury.js';

import {
  chicagoCivilToUtcEpoch,
} from '../../src/core/lottery_schedule.js';

describe('Mega Lottery Engine ($L_{mega})', () => {
  describe('Constants & Configuration', () => {
    it('exposes correct authoritative constants', () => {
      assert.equal(MEGA_PRIZE_COINS, 200);
      assert.equal(MEGA_TICKET_PRICE_COINS, 10);
      assert.equal(MEGA_MAX_TICKETS_PER_ACCOUNT, 3);
      assert.equal(MEGA_QUORUM_ACCOUNTS, 3);
      assert.equal(MEGA_DRAW_TARGET_HOUR, 22);
      assert.equal(MEGA_DRAW_TARGET_MINUTE, 0);
      assert.equal(MEGA_DRAW_TARGET_SECOND, 0);
    });
  });

  describe('Schedule & America/Chicago Boundaries', () => {
    it('computes correct Sunday 00:00 to Saturday 22:00 boundaries for a midweek date', () => {
      // Wednesday 2026-10-28 14:30 Chicago time (CDT)
      const midWeekEpoch = chicagoCivilToUtcEpoch(2026, 10, 28, 14, 30, 0, 0).epochMs;
      const schedule = computeMegaRoundSchedule(midWeekEpoch);

      assert.equal(schedule.startDateKey, '2026-10-25'); // Sunday
      assert.equal(schedule.drawDateKey, '2026-10-31');  // Saturday
      assert.equal(schedule.roundId, 'mega-2026-10-31');

      const expectedWeekStart = chicagoCivilToUtcEpoch(2026, 10, 25, 0, 0, 0, 0).epochMs;
      const expectedSalesClose = chicagoCivilToUtcEpoch(2026, 10, 31, 22, 0, 0, 0).epochMs;
      const expectedRoundEnd = chicagoCivilToUtcEpoch(2026, 10, 31, 23, 59, 59, 999).epochMs;

      assert.equal(schedule.weekStartEpochMs, expectedWeekStart);
      assert.equal(schedule.salesCloseEpochMs, expectedSalesClose);
      assert.equal(schedule.drawTargetEpochMs, expectedSalesClose);
      assert.equal(schedule.roundEndEpochMs, expectedRoundEnd);
      assert.ok(Object.isFrozen(schedule));
    });

    it('computes correct boundaries when queried on Saturday morning', () => {
      // Saturday 2026-10-31 09:00 Chicago time
      const satMorning = chicagoCivilToUtcEpoch(2026, 10, 31, 9, 0, 0, 0).epochMs;
      const schedule = computeMegaRoundSchedule(satMorning);

      assert.equal(schedule.startDateKey, '2026-10-25');
      assert.equal(schedule.drawDateKey, '2026-10-31');
      assert.equal(schedule.roundId, 'mega-2026-10-31');
    });

    it('computes next week when queried on the following Sunday', () => {
      // Sunday 2026-11-01 00:00:01 Chicago time (Fall back DST day)
      const nextSunday = chicagoCivilToUtcEpoch(2026, 11, 1, 0, 0, 1, 0).epochMs;
      const schedule = computeMegaRoundSchedule(nextSunday);

      assert.equal(schedule.startDateKey, '2026-11-01');
      assert.equal(schedule.drawDateKey, '2026-11-07');
      assert.equal(schedule.roundId, 'mega-2026-11-07');
    });
  });

  describe('Round Opening & Treasury Reservation', () => {
    it('creates an unopened round state with zero initial liabilities', () => {
      const schedule = computeMegaRoundSchedule(
        chicagoCivilToUtcEpoch(2026, 10, 28, 12, 0, 0, 0).epochMs
      );
      const unopened = createUnopenedMegaRound(schedule);
      assert.equal(unopened.status, 'UNOPENED');
      assert.equal(unopened.megaReservedPrize, 0);
      assert.equal(unopened.megaRefundLiabilities, 0);
      assert.equal(unopened.megaPrizeClaims, 0);
      assert.equal(calculateMegaLiabilities(unopened), 0);
    });

    it('opens round and reserves 200 coins from Royal Treasury into megaReservedPrize', () => {
      const schedule = computeMegaRoundSchedule(
        chicagoCivilToUtcEpoch(2026, 10, 28, 12, 0, 0, 0).epochMs
      );
      const treasury = createInitialTreasuryState(10_000, 1_000);

      const res = openMegaRound(schedule, treasury);
      assert.equal(res.nextRound.status, 'OPEN');
      assert.equal(res.nextRound.megaReservedPrize, 200);
      assert.equal(res.nextRound.megaPrizeClaims, 0);
      assert.equal(res.nextRound.megaRefundLiabilities, 0);
      assert.equal(calculateMegaLiabilities(res.nextRound), 200);

      // Treasury debited 200 coins
      assert.equal(res.nextTreasury.freeTreasury, 9_800);
      assert.equal(calculateRoyalTreasuryTotal(res.nextTreasury), 9_800);

      // Conservation: deltaT_royal = -200, deltaL_mega = +200
      assert.equal(res.deltas.deltaT_royal, -200);
      assert.equal(res.deltas.deltaL_mega, 200);
      assert.ok(Object.isFrozen(res.nextRound));
    });
  });

  describe('Ticket Purchases & Refund Liabilities Escrow', () => {
    const schedule = computeMegaRoundSchedule(
      chicagoCivilToUtcEpoch(2026, 10, 28, 12, 0, 0, 0).epochMs
    );
    const treasury = createInitialTreasuryState(10_000, 1_000);
    const { nextRound: openRound } = openMegaRound(schedule, treasury);

    it('allows purchasing 1..3 tickets within sales window', () => {
      const nowEpoch = chicagoCivilToUtcEpoch(2026, 10, 28, 15, 0, 0, 0).epochMs;
      const buy1 = purchaseMegaTickets(openRound, 'player_alice', 2, 100, nowEpoch);

      assert.equal(buy1.costCoins, 20);
      assert.equal(buy1.buyerRemainingCoins, 80);
      assert.equal(buy1.nextRound.tickets.length, 2);
      assert.equal(buy1.nextRound.accountTicketCounts['player_alice'], 2);
      assert.equal(buy1.nextRound.distinctBuyerCount, 1);
      assert.equal(buy1.nextRound.megaRefundLiabilities, 20);
      assert.equal(calculateMegaLiabilities(buy1.nextRound), 220); // 200 prize + 20 refund liabilities

      // Buy 1 more ticket for player_alice (reaches maximum 3 tickets)
      const buy2 = purchaseMegaTickets(buy1.nextRound, 'player_alice', 1, 80, nowEpoch);
      assert.equal(buy2.nextRound.accountTicketCounts['player_alice'], 3);
      assert.equal(buy2.nextRound.distinctBuyerCount, 1);
      assert.equal(buy2.nextRound.megaRefundLiabilities, 30);
    });

    it('enforces max 3 tickets per account per round', () => {
      const nowEpoch = chicagoCivilToUtcEpoch(2026, 10, 28, 15, 0, 0, 0).epochMs;
      const buy = purchaseMegaTickets(openRound, 'player_bob', 3, 100, nowEpoch);

      assert.throws(
        () => purchaseMegaTickets(buy.nextRound, 'player_bob', 1, 70, nowEpoch),
        (err: unknown) => {
          assert.ok(err instanceof MegaLotteryError);
          assert.equal(err.code, 'TICKET_LIMIT_EXCEEDED');
          return true;
        }
      );
    });

    it('increments distinctBuyerCount accurately across different accounts', () => {
      const nowEpoch = chicagoCivilToUtcEpoch(2026, 10, 28, 15, 0, 0, 0).epochMs;
      let round = openRound;

      round = purchaseMegaTickets(round, 'acc_1', 1, 50, nowEpoch).nextRound;
      assert.equal(round.distinctBuyerCount, 1);

      round = purchaseMegaTickets(round, 'acc_1', 2, 50, nowEpoch).nextRound;
      assert.equal(round.distinctBuyerCount, 1); // Same account

      round = purchaseMegaTickets(round, 'acc_2', 2, 50, nowEpoch).nextRound;
      assert.equal(round.distinctBuyerCount, 2); // Second account

      round = purchaseMegaTickets(round, 'acc_3', 1, 50, nowEpoch).nextRound;
      assert.equal(round.distinctBuyerCount, 3); // Third account (quorum reached!)
    });

    it('rejects ticket purchases when sales are closed', () => {
      // Saturday 22:00:00.000 Chicago time (draw time)
      const drawTimeEpoch = chicagoCivilToUtcEpoch(2026, 10, 31, 22, 0, 0, 0).epochMs;

      assert.throws(
        () => purchaseMegaTickets(openRound, 'late_buyer', 1, 50, drawTimeEpoch),
        (err: unknown) => {
          assert.ok(err instanceof MegaLotteryError);
          assert.equal(err.code, 'SALES_CLOSED');
          return true;
        }
      );
    });

    it('rejects ticket purchases with insufficient buyer coins', () => {
      const nowEpoch = chicagoCivilToUtcEpoch(2026, 10, 28, 15, 0, 0, 0).epochMs;
      assert.throws(
        () => purchaseMegaTickets(openRound, 'broke_player', 2, 15, nowEpoch),
        /INSUFFICIENT_FUNDS/
      );
    });

    it('transitions from OPEN to CLOSED_WAITING_DRAW at sales close', () => {
      const sat2200 = chicagoCivilToUtcEpoch(2026, 10, 31, 22, 0, 0, 0).epochMs;
      const closed = closeMegaSales(openRound, sat2200);
      assert.equal(closed.status, 'CLOSED_WAITING_DRAW');

      const sat2100 = chicagoCivilToUtcEpoch(2026, 10, 31, 21, 0, 0, 0).epochMs;
      assert.throws(() => closeMegaSales(openRound, sat2100), /INVALID_STATE/);
    });

    it('verifies sales window status helper', () => {
      const midWeek = chicagoCivilToUtcEpoch(2026, 10, 28, 12, 0, 0, 0).epochMs;
      const sat2159 = chicagoCivilToUtcEpoch(2026, 10, 31, 21, 59, 59, 999).epochMs;
      const sat2200 = chicagoCivilToUtcEpoch(2026, 10, 31, 22, 0, 0, 0).epochMs;

      assert.equal(isMegaSalesWindowOpen(openRound, midWeek), true);
      assert.equal(isMegaSalesWindowOpen(openRound, sat2159), true);
      assert.equal(isMegaSalesWindowOpen(openRound, sat2200), false);
    });
  });

  describe('Draw Evaluation - Quorum Met (>= 3 distinct accounts)', () => {
    function createQuorumMetRound(): MegaRoundState {
      const schedule = computeMegaRoundSchedule(
        chicagoCivilToUtcEpoch(2026, 10, 28, 12, 0, 0, 0).epochMs
      );
      const treasury = createInitialTreasuryState(10_000, 1_000);
      let { nextRound: round } = openMegaRound(schedule, treasury);

      const buyEpoch = chicagoCivilToUtcEpoch(2026, 10, 29, 10, 0, 0, 0).epochMs;
      round = purchaseMegaTickets(round, 'alice', 2, 100, buyEpoch).nextRound; // 2 tickets
      round = purchaseMegaTickets(round, 'bob', 1, 100, buyEpoch).nextRound;   // 1 ticket
      round = purchaseMegaTickets(round, 'charlie', 3, 100, buyEpoch).nextRound; // 3 tickets
      // Total: 6 tickets sold, 60 coins refund liabilities, 3 distinct buyers
      return round;
    }

    it('draws a random winner, moves 200c to claims, and releases ticket liabilities to Treasury', () => {
      const round = createQuorumMetRound();
      assert.equal(round.distinctBuyerCount, 3);
      assert.equal(round.tickets.length, 6);
      assert.equal(round.megaRefundLiabilities, 60);

      const drawEpoch = chicagoCivilToUtcEpoch(2026, 10, 31, 22, 0, 0, 0).epochMs;

      // Deterministic RNG picking index 1 (ticket 2, belonging to alice)
      const rng = () => 0.25; // Math.floor(0.25 * 6) = 1
      const res = evaluateMegaDraw(round, drawEpoch, rng);

      assert.equal(res.outcome, 'DRAWN');
      assert.equal(res.winnerAccountId, 'alice');
      assert.equal(res.winningTicketIndex, 1);
      assert.equal(res.nextRound.status, 'DRAWN');
      assert.equal(res.nextRound.megaReservedPrize, 0);
      assert.equal(res.nextRound.megaPrizeClaims, 200);
      assert.equal(res.nextRound.megaRefundLiabilities, 0);
      assert.equal(calculateMegaLiabilities(res.nextRound), 200);

      // Delta: ticket liabilities (60 coins) released from L_mega to Royal Treasury
      assert.equal(res.deltas.deltaL_mega, -60);
      assert.equal(res.deltas.deltaT_royal, 60);
    });

    it('allows winning player to claim 200-coin prize', () => {
      const round = createQuorumMetRound();
      const drawEpoch = chicagoCivilToUtcEpoch(2026, 10, 31, 22, 0, 0, 0).epochMs;
      const { nextRound: drawnRound } = evaluateMegaDraw(round, drawEpoch, () => 0.1);

      const winner = drawnRound.winnerAccountId!;
      const claim = claimMegaPrize(drawnRound, winner);

      assert.equal(claim.prizeCoins, 200);
      assert.equal(claim.nextRound.megaPrizeClaims, 0);
      assert.equal(calculateMegaLiabilities(claim.nextRound), 0);
      assert.equal(claim.deltas.deltaL_mega, -200);
      assert.equal(claim.deltas.deltaC, 200);
    });

    it('rejects claim from non-winning account', () => {
      const round = createQuorumMetRound();
      const drawEpoch = chicagoCivilToUtcEpoch(2026, 10, 31, 22, 0, 0, 0).epochMs;
      const { nextRound: drawnRound } = evaluateMegaDraw(round, drawEpoch, () => 0.1);

      assert.throws(
        () => claimMegaPrize(drawnRound, 'impostor_account'),
        /UNAUTHORIZED_CLAIM/
      );
    });
  });

  describe('Draw Evaluation - Quorum Failed (< 3 distinct accounts)', () => {
    function createQuorumFailedRound(): MegaRoundState {
      const schedule = computeMegaRoundSchedule(
        chicagoCivilToUtcEpoch(2026, 10, 28, 12, 0, 0, 0).epochMs
      );
      const treasury = createInitialTreasuryState(10_000, 1_000);
      let { nextRound: round } = openMegaRound(schedule, treasury);

      const buyEpoch = chicagoCivilToUtcEpoch(2026, 10, 29, 10, 0, 0, 0).epochMs;
      round = purchaseMegaTickets(round, 'alice', 3, 100, buyEpoch).nextRound; // 3 tickets
      round = purchaseMegaTickets(round, 'bob', 2, 100, buyEpoch).nextRound;   // 2 tickets
      // Total: 5 tickets sold, 50 coins refund liabilities, ONLY 2 distinct buyers (quorum < 3)
      return round;
    }

    it('cancels round, issues 100% full refunds, returns 200c prize to Treasury, and NO postponement', () => {
      const round = createQuorumFailedRound();
      assert.equal(round.distinctBuyerCount, 2);
      assert.equal(round.tickets.length, 5);
      assert.equal(round.megaRefundLiabilities, 50);

      const drawEpoch = chicagoCivilToUtcEpoch(2026, 10, 31, 22, 0, 0, 0).epochMs;
      const res = evaluateMegaDraw(round, drawEpoch);

      assert.equal(res.outcome, 'CANCELLED');
      assert.ok(/QUORUM_FAILED/.test(res.nextRound.cancellationReason || ''));
      assert.equal(res.nextRound.status, 'CANCELLED');
      assert.equal(res.nextRound.winnerAccountId, undefined);
      assert.equal(res.nextRound.megaReservedPrize, 0);
      assert.equal(res.nextRound.megaPrizeClaims, 0);
      // Retained as counted liability until settled!
      assert.equal(res.nextRound.megaRefundLiabilities, 50);
      assert.equal(calculateMegaLiabilities(res.nextRound), 50);

      // Verify 100% full refunds generated
      assert.equal(res.refunds?.length, 2);
      const aliceRefund = res.refunds?.find((r) => r.accountId === 'alice');
      const bobRefund = res.refunds?.find((r) => r.accountId === 'bob');
      assert.equal(aliceRefund?.ticketCount, 3);
      assert.equal(aliceRefund?.refundCoins, 30);
      assert.equal(bobRefund?.ticketCount, 2);
      assert.equal(bobRefund?.refundCoins, 20);

      // Monetary Deltas on cancellation:
      // - 200 prize returned to Treasury: deltaT_royal = +200
      // - L_mega discharges prize: deltaL_mega = -200
      // - Player refund liabilities remain in L_mega until individual settlement
      assert.equal(res.deltas.deltaT_royal, 200);
      assert.equal(res.deltas.deltaC, 0);
      assert.equal(res.deltas.deltaL_mega, -200);
    });

    it('allows settling individual pending refunds with balancing deltas', () => {
      const round = createQuorumFailedRound();
      const drawEpoch = chicagoCivilToUtcEpoch(2026, 10, 31, 22, 0, 0, 0).epochMs;
      const { nextRound: cancelledRound } = evaluateMegaDraw(round, drawEpoch);

      assert.equal(calculateMegaLiabilities(cancelledRound), 50);
      const settleAlice = settleMegaRefund(cancelledRound, 'alice');
      assert.equal(settleAlice.refundCoins, 30);
      assert.equal(settleAlice.deltas.deltaC, 30);
      assert.equal(settleAlice.deltas.deltaL_mega, -30);
      assert.equal(calculateMegaLiabilities(settleAlice.nextRound), 20);

      const aliceRecord = settleAlice.nextRound.refunds?.find((r) => r.accountId === 'alice');
      assert.equal(aliceRecord?.status, 'CREDITED');

      // Attempting to settle again throws
      assert.throws(
        () => settleMegaRefund(settleAlice.nextRound, 'alice'),
        /already CREDITED/
      );

      // Settle Bob as well
      const settleBob = settleMegaRefund(settleAlice.nextRound, 'bob');
      assert.equal(settleBob.refundCoins, 20);
      assert.equal(calculateMegaLiabilities(settleBob.nextRound), 0);
    });
  });

  describe('Premature Draw Enforcement', () => {
    it('throws DRAW_PREMATURE if evaluated before Saturday 22:00:00 Chicago', () => {
      const schedule = computeMegaRoundSchedule(
        chicagoCivilToUtcEpoch(2026, 10, 28, 12, 0, 0, 0).epochMs
      );
      const treasury = createInitialTreasuryState(10_000, 1_000);
      const { nextRound: round } = openMegaRound(schedule, treasury);

      // Saturday 21:59:59.000 Chicago
      const beforeDraw = chicagoCivilToUtcEpoch(2026, 10, 31, 21, 59, 59, 0).epochMs;
      assert.throws(
        () => evaluateMegaDraw(round, beforeDraw),
        (err: unknown) => {
          assert.ok(err instanceof MegaLotteryError);
          assert.equal(err.code, 'DRAW_PREMATURE');
          return true;
        }
      );
    });
  });

  describe('End-to-End Treasury & Mega Lottery Integration', () => {
    it('executes full round lifecycle and verifies system macro invariant at every step', () => {
      // 1. Initial macro ledger
      let treasury = createInitialTreasuryState(10_000, 1_000);
      let ledger: MacroEconomyLedger = {
        C: 5_000,
        J_jobs: 0,
        J_arena: 0,
        J_bounty: 0,
        L_daily: 0,
        L_mega: 0,
        T_royal: 10_000,
        B: 0,
        R: 1_500, // 15,000 coins total
      };
      assert.ok(verifyMacroInvariant(ledger));

      // 2. Open Mega Round
      const schedule = computeMegaRoundSchedule(
        chicagoCivilToUtcEpoch(2026, 10, 28, 12, 0, 0, 0).epochMs
      );
      const openResult = openMegaRound(schedule, treasury);
      let megaRound = openResult.nextRound;
      treasury = openResult.nextTreasury;

      ledger = {
        ...ledger,
        T_royal: calculateRoyalTreasuryTotal(treasury),
        L_mega: calculateMegaLiabilities(megaRound),
      };
      assert.equal(ledger.T_royal, 9_800);
      assert.equal(ledger.L_mega, 200);
      assert.ok(verifyMacroInvariant(ledger));

      // 3. Three distinct buyers purchase tickets
      const buyEpoch = chicagoCivilToUtcEpoch(2026, 10, 29, 12, 0, 0, 0).epochMs;
      const b1 = purchaseMegaTickets(megaRound, 'alice', 2, 100, buyEpoch);
      megaRound = b1.nextRound;
      const b2 = purchaseMegaTickets(megaRound, 'bob', 1, 100, buyEpoch);
      megaRound = b2.nextRound;
      const b3 = purchaseMegaTickets(megaRound, 'charlie', 3, 100, buyEpoch);
      megaRound = b3.nextRound;

      // Total 6 tickets = 60 coins debited from C into L_mega
      ledger = {
        ...ledger,
        C: ledger.C - 60,
        L_mega: calculateMegaLiabilities(megaRound),
      };
      assert.equal(ledger.C, 4_940);
      assert.equal(ledger.L_mega, 260); // 200 prize + 60 refund liabilities
      assert.ok(verifyMacroInvariant(ledger));

      // 4. Saturday draw at 22:00:00 (Quorum Met)
      const drawEpoch = chicagoCivilToUtcEpoch(2026, 10, 31, 22, 0, 0, 0).epochMs;
      const settleResult = evaluateAndSettleMegaDrawWithTreasury(
        megaRound,
        treasury,
        drawEpoch,
        () => 0.5
      );

      megaRound = settleResult.nextRound;
      treasury = settleResult.nextTreasury;

      // 60 coins refund liabilities transferred to Treasury
      ledger = {
        ...ledger,
        T_royal: calculateRoyalTreasuryTotal(treasury),
        L_mega: calculateMegaLiabilities(megaRound),
      };
      assert.equal(ledger.T_royal, 9_860); // 9800 + 60 ticket revenues
      assert.equal(ledger.L_mega, 200);   // 200 prize in claims
      assert.ok(verifyMacroInvariant(ledger));

      // 5. Winner claims prize
      const winner = megaRound.winnerAccountId!;
      const claimResult = claimMegaPrize(megaRound, winner);
      megaRound = claimResult.nextRound;

      ledger = {
        ...ledger,
        C: ledger.C + 200,
        L_mega: calculateMegaLiabilities(megaRound),
      };
      assert.equal(ledger.C, 5_140);
      assert.equal(ledger.L_mega, 0);
      assert.equal(ledger.T_royal, 9_860);
      assert.ok(verifyMacroInvariant(ledger));
    });

    it('preserves exact ticket IDs, schedule and liabilities across 91-ticket UUID pool and CLOSED_WAITING_DRAW transition', () => {
      const openEpoch = Date.UTC(2026, 11, 1, 18);
      const drawEpoch = Date.UTC(2026, 11, 6, 4);
      const schedule = computeMegaRoundSchedule(openEpoch);
      const treasury = createInitialTreasuryState(1_000, 100);
      let round = openMegaRound(schedule, treasury).nextRound;
      for (let i = 1; i <= 31; i++) {
        const accountId = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
        const count = i <= 30 ? 3 : 1;
        round = purchaseMegaTickets(round, accountId, count, 100, openEpoch).nextRound;
      }
      assert.equal(round.tickets.length, 91);
      assert.equal(round.distinctBuyerCount, 31);
      assert.equal(round.megaRefundLiabilities, 910);

      const closed = closeMegaSales(round, drawEpoch);
      assert.equal(closed.status, 'CLOSED_WAITING_DRAW');
      const drawn = evaluateMegaDraw(closed, drawEpoch, { pickIndex: () => 90 });
      assert.equal(drawn.outcome, 'DRAWN');
      assert.equal(drawn.winnerAccountId, '00000000-0000-4000-8000-000000000031');
      assert.equal(drawn.winningTicketIndex, 90);
      assert.equal(drawn.winningTicketId, `${schedule.roundId}-00000000-0000-4000-8000-000000000031-91`);
      assert.deepEqual(drawn.nextRound.schedule, schedule);
      assert.deepEqual(drawn.nextRound.tickets, round.tickets);
      assert.equal(calculateMegaLiabilities(drawn.nextRound), 200);
    });
  });
});
