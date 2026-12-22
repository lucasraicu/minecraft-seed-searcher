/**
 * Bounty Board State Machine & Turn the Tables Defense Logic - Comprehensive Unit Tests
 *
 * Verifies:
 * 1. Dual-Pool Bounty Model (50 Civic + 50 Player = 100 Max):
 *    - 50-coin server civic bounty on 5-kill Outlaw Rampage
 *    - 10, 20, 30, 40, 50 coin player contributions
 *    - 50-coin player pool ceiling & overflow rejection before charging
 *    - Non-refundable 10% fee (1c on 10, 2c on 20, 3c on 30, 4c on 40, 5c on 50)
 * 2. Timing & Deadlines in America/Chicago civil time:
 *    - Posting before 20:30 Chicago expires at 21:30 same calendar day
 *    - Posting at or after 20:30 Chicago rolls over to 21:30 following calendar day
 *    - DST transitions (CST vs CDT) handled deterministically
 *    - 4-hour manual cancellation lock
 * 3. Evening Survival Settlement (at 21:30 Chicago):
 *    - Outlaw receives 100% Civic (50) + 50% Player Pool (up to 25) = up to 75 coins
 *    - Contributing posters receive 50% pro-rata refund of principal
 *    - Fees retained (non-refundable)
 *    - Conservation: targetPayout + totalRefunds === civicPool + playerPool
 * 4. Hunter Bounty Claim (Outlaw Slain before 21:30):
 *    - Hunter receives 100% Civic (50) + 100% Player Pool (up to 50) = up to 100 coins
 *    - Contributing posters receive Severed Player Head item preview with streak lore
 *    - Rejects claim on expired bounty or self-claim
 * 5. Turn the Tables (Self-Defense Counter-Kill):
 *    - Target heals +3 Hearts (6 HP, clamped to maxHp)
 *    - Target receives min(5, hunter.availableBalance)
 *    - Hunter tracking license revoked
 *    - Bounty on target remains 100% intact on the board
 *    - Target does NOT gain Slayer streak
 * 6. Immutability, Deep Freeze, and State Snapshot Export/Import
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BountyEngine,
  BountyEngineError,
  CIVIC_BOUNTY_AMOUNT,
  CIVIC_BOUNTY_REQUIRED_STREAK,
  MAX_PLAYER_POOL,
  MAX_TOTAL_BOUNTY,
  MAX_SURVIVAL_PAYOUT,
  VALID_PLAYER_CONTRIBUTION_AMOUNTS,
  POSTING_FEE_PERCENT,
  BOUNTY_TIMEZONE,
  ROLLOVER_CUTOFF_HOUR,
  ROLLOVER_CUTOFF_MINUTE,
  EXPIRY_HOUR,
  EXPIRY_MINUTE,
  CANCELLATION_LOCK_DURATION_MS,
  TURN_THE_TABLES_HEARTS_HEALED,
  TURN_THE_TABLES_HP_HEALED,
  TURN_THE_TABLES_MAX_COIN_TRANSFER,
  DEFAULT_MAX_HP,
  isValidBountyAmount,
  calculatePostingFee,
  calculateBountyExpiry,
  isCancellationUnlocked,
  isContractExpired,
  resolveTurnTheTables,
  generateSeveredHeadLore,
  deepFreeze,
} from '../../src/core/bounty_engine.js';
import {
  chicagoCivilToUtcEpoch,
  utcEpochToChicagoCivil,
} from '../../src/core/lottery_schedule.js';

describe('Bounty Engine & Combat Logic', () => {

  // ==========================================================================
  // 1. Authoritative Constants & Calculation Helpers
  // ==========================================================================
  describe('Authoritative Constants & Calculation Helpers', () => {
    it('exports correct authoritative constants matching specification', () => {
      assert.equal(CIVIC_BOUNTY_AMOUNT, 50);
      assert.equal(CIVIC_BOUNTY_REQUIRED_STREAK, 5);
      assert.equal(MAX_PLAYER_POOL, 50);
      assert.equal(MAX_TOTAL_BOUNTY, 100);
      assert.equal(MAX_SURVIVAL_PAYOUT, 75);
      assert.equal(POSTING_FEE_PERCENT, 10);
      assert.equal(BOUNTY_TIMEZONE, 'America/Chicago');
      assert.equal(ROLLOVER_CUTOFF_HOUR, 21);
      assert.equal(ROLLOVER_CUTOFF_MINUTE, 30);
      assert.equal(EXPIRY_HOUR, 21);
      assert.equal(EXPIRY_MINUTE, 30);
      assert.equal(CANCELLATION_LOCK_DURATION_MS, 4 * 60 * 60 * 1000);
      assert.equal(TURN_THE_TABLES_HEARTS_HEALED, 3);
      assert.equal(TURN_THE_TABLES_HP_HEALED, 6);
      assert.equal(TURN_THE_TABLES_MAX_COIN_TRANSFER, 5);
      assert.equal(DEFAULT_MAX_HP, 20);
      assert.deepEqual(VALID_PLAYER_CONTRIBUTION_AMOUNTS, [10, 20, 30, 40, 50]);
    });

    it('isValidBountyAmount validates strictly 10, 20, 30, 40, 50', () => {
      assert.equal(isValidBountyAmount(10), true);
      assert.equal(isValidBountyAmount(20), true);
      assert.equal(isValidBountyAmount(30), true);
      assert.equal(isValidBountyAmount(40), true);
      assert.equal(isValidBountyAmount(50), true);

      // Invalids
      assert.equal(isValidBountyAmount(0), false);
      assert.equal(isValidBountyAmount(5), false);
      assert.equal(isValidBountyAmount(15), false);
      assert.equal(isValidBountyAmount(25), false);
      assert.equal(isValidBountyAmount(60), false);
      assert.equal(isValidBountyAmount(100), false);
      assert.equal(isValidBountyAmount(-10), false);
      assert.equal(isValidBountyAmount(10.5), false);
      assert.equal(isValidBountyAmount(NaN), false);
      assert.equal(isValidBountyAmount(Infinity), false);
      assert.equal(isValidBountyAmount('20'), false);
      assert.equal(isValidBountyAmount(null), false);
      assert.equal(isValidBountyAmount(undefined), false);
    });

    it('calculatePostingFee computes exact 10% non-refundable fee', () => {
      assert.equal(calculatePostingFee(10), 1);
      assert.equal(calculatePostingFee(20), 2);
      assert.equal(calculatePostingFee(30), 3);
      assert.equal(calculatePostingFee(40), 4);
      assert.equal(calculatePostingFee(50), 5);

      assert.throws(() => calculatePostingFee(15), (err: unknown) => {
        return err instanceof BountyEngineError && err.code === 'INVALID_BOUNTY_AMOUNT';
      });
      assert.throws(() => calculatePostingFee(0), (err: unknown) => {
        return err instanceof BountyEngineError && err.code === 'INVALID_BOUNTY_AMOUNT';
      });
      assert.throws(() => calculatePostingFee(60), (err: unknown) => {
        return err instanceof BountyEngineError && err.code === 'INVALID_BOUNTY_AMOUNT';
      });
    });
  });

  // ==========================================================================
  // 2. Timing & Deadlines in America/Chicago Civil Time
  // ==========================================================================
  describe('Timing & Deadlines (America/Chicago Civil Calendar)', () => {
    it('expires after the second21:30 session when posted before the first cutoff', () => {
      // 2026-10-25 14:00:00 CDT (Daylight Time)
      const posted = chicagoCivilToUtcEpoch(2026, 10, 25, 14, 0, 0, 0).epochMs;
      const expiry = calculateBountyExpiry(posted);

      const expiryCivil = utcEpochToChicagoCivil(expiry);
      assert.equal(expiryCivil.dateKey, '2026-10-26');
      assert.equal(expiryCivil.hour, 21);
      assert.equal(expiryCivil.minute, 30);
      assert.equal(expiryCivil.second, 0);

      // Exact boundary: 2026-10-25 20:29:59.999 CDT (1 ms before cutoff)
      const justBeforeCutoff = chicagoCivilToUtcEpoch(2026, 10, 25, 20, 29, 59, 999).epochMs;
      const expiryBefore = calculateBountyExpiry(justBeforeCutoff);
      const civilBefore = utcEpochToChicagoCivil(expiryBefore);
      assert.equal(civilBefore.dateKey, '2026-10-26');
      assert.equal(civilBefore.hour, 21);
      assert.equal(civilBefore.minute, 30);
    });

    it('posts at20:30 finish tomorrow; grace-period posts finish the day after tomorrow', () => {
      // Exact boundary: 2026-10-25 20:30:00.000 CDT
      const exactCutoff = chicagoCivilToUtcEpoch(2026, 10, 25, 20, 30, 0, 0).epochMs;
      const expiryExact = calculateBountyExpiry(exactCutoff);
      const civilExact = utcEpochToChicagoCivil(expiryExact);
      assert.equal(civilExact.dateKey, '2026-10-26'); // Second hunting session
      const boundary = chicagoCivilToUtcEpoch(2026,10,25,21,30).epochMs;
      assert.equal(utcEpochToChicagoCivil(calculateBountyExpiry(boundary)).dateKey,'2026-10-27');
      assert.equal(civilExact.hour, 21);
      assert.equal(civilExact.minute, 30);

      // Late night: 2026-10-25 23:45:00 CDT
      const lateNight = chicagoCivilToUtcEpoch(2026, 10, 25, 23, 45, 0, 0).epochMs;
      const expiryLate = calculateBountyExpiry(lateNight);
      const civilLate = utcEpochToChicagoCivil(expiryLate);
      assert.equal(civilLate.dateKey, '2026-10-27');
      assert.equal(civilLate.hour, 21);
      assert.equal(civilLate.minute, 30);
    });

    it('handles standard time (CST) and daylight time (CDT) accurately', () => {
      // CST in winter: 2026-01-15 15:00:00 CST
      const winterPosted = chicagoCivilToUtcEpoch(2026, 1, 15, 15, 0, 0, 0).epochMs;
      const winterExpiry = calculateBountyExpiry(winterPosted);
      const winterCivil = utcEpochToChicagoCivil(winterExpiry);
      assert.equal(winterCivil.dateKey, '2026-01-16');
      assert.equal(winterCivil.hour, 21);
      assert.equal(winterCivil.minute, 30);
      assert.equal(winterCivil.isDst, false);
      assert.equal(winterCivil.offsetMinutes, -360);

      // CDT in summer: 2026-07-04 15:00:00 CDT
      const summerPosted = chicagoCivilToUtcEpoch(2026, 7, 4, 15, 0, 0, 0).epochMs;
      const summerExpiry = calculateBountyExpiry(summerPosted);
      const summerCivil = utcEpochToChicagoCivil(summerExpiry);
      assert.equal(summerCivil.dateKey, '2026-07-05');
      assert.equal(summerCivil.hour, 21);
      assert.equal(summerCivil.minute, 30);
      assert.equal(summerCivil.isDst, true);
      assert.equal(summerCivil.offsetMinutes, -300);
    });

    it('rejects invalid or non-integer timestamps in calculateBountyExpiry', () => {
      assert.throws(() => calculateBountyExpiry(0), /postedAtUtcMs must be a positive safe integer/);
      assert.throws(() => calculateBountyExpiry(-100), /postedAtUtcMs must be a positive safe integer/);
      assert.throws(() => calculateBountyExpiry(NaN), /postedAtUtcMs must be a positive safe integer/);
    });
  });

  // ==========================================================================
  // 3. Civic Bounty Creation & Rampage Trigger
  // ==========================================================================
  describe('Civic Bounty Creation on 5-Kill Rampage', () => {
    it('creates a 50-coin civic bounty when outlaw reaches 5-kill streak', () => {
      const engine = new BountyEngine();
      const now = chicagoCivilToUtcEpoch(2026, 10, 25, 12, 0, 0, 0).epochMs;

      const contract = engine.createCivicBounty('outlaw_steve', 5, now);

      assert.equal(contract.targetAccountId, 'outlaw_steve');
      assert.equal(contract.targetStreak, 5);
      assert.equal(contract.civicPool, 50);
      assert.equal(contract.playerPool, 0);
      assert.equal(contract.totalPool, 50);
      assert.equal(contract.status, 'ACTIVE');
      assert.equal(contract.contributions.length, 0);
      assert.equal(contract.createdAtUtcMs, now);

      const expiryCivil = utcEpochToChicagoCivil(contract.expiryUtcMs);
      assert.equal(expiryCivil.dateKey, '2026-10-26');
      assert.equal(expiryCivil.hour, 21);
      assert.equal(expiryCivil.minute, 30);
    });

    it('rejects civic bounty creation if streak is less than 5', () => {
      const engine = new BountyEngine();
      const now = Date.now();

      assert.throws(
        () => engine.createCivicBounty('steve', 4, now),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'RAMPAGE_STREAK_REQUIRED'
      );
      assert.throws(
        () => engine.createCivicBounty('steve', 0, now),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'RAMPAGE_STREAK_REQUIRED'
      );
    });

    it('rejects duplicate active bounty creation on the same target', () => {
      const engine = new BountyEngine();
      const now = Date.now();

      engine.createCivicBounty('outlaw_alex', 5, now);

      assert.throws(
        () => engine.createCivicBounty('outlaw_alex', 6, now),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'BOUNTY_ALREADY_ACTIVE'
      );
    });

    it('updates outlaw streak on subsequent kills', () => {
      const engine = new BountyEngine();
      const now = Date.now();

      engine.createCivicBounty('outlaw_alex', 5, now);
      const updated = engine.updateTargetStreak('outlaw_alex', 7);

      assert.equal(updated.targetStreak, 7);
      assert.equal(engine.getActiveContract('outlaw_alex')?.targetStreak, 7);

      // Rejects lower streak
      assert.throws(
        () => engine.updateTargetStreak('outlaw_alex', 6),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'INVALID_ARGUMENT'
      );
    });
  });

  // ==========================================================================
  // 4. Player Contributions, Fees & Ceiling Enforcement
  // ==========================================================================
  describe('Player Pool Contributions & Ceiling Enforcement', () => {
    it('accepts player contributions and debits principal + 10% fee', () => {
      const engine = new BountyEngine();
      const now = chicagoCivilToUtcEpoch(2026, 10, 25, 14, 0, 0, 0).epochMs;
      const contract = engine.createCivicBounty('outlaw_steve', 5, now);

      const res = engine.addPlayerContribution('outlaw_steve', 'player_alice', 20, now + 1000);

      assert.equal(res.contribution.posterAccountId, 'player_alice');
      assert.equal(res.contribution.amount, 20); // Principal
      assert.equal(res.contribution.fee, 2);      // Non-refundable 10% fee
      assert.equal(res.contribution.totalCost, 22); // Total charged to poster
      assert.equal(res.contribution.status, 'ACTIVE');
      assert.equal(res.contribution.expiryUtcMs, contract.expiryUtcMs);
      assert.equal(res.contribution.cancellationUnlockUtcMs, now + 1000 + 4 * 3600 * 1000);

      assert.equal(res.contract.civicPool, 50);
      assert.equal(res.contract.playerPool, 20);
      assert.equal(res.contract.totalPool, 70);
    });

    it('rejects target posting bounty on themselves', () => {
      const engine = new BountyEngine();
      const now = Date.now();
      engine.createCivicBounty('outlaw_steve', 5, now);

      assert.throws(
        () => engine.addPlayerContribution('outlaw_steve', 'outlaw_steve', 10, now),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'CANNOT_BOUNTY_SELF'
      );
    });

    it('rejects postings that would exceed 50 player pool ceiling before charging', () => {
      const engine = new BountyEngine();
      const now = Date.now();
      engine.createCivicBounty('outlaw_steve', 5, now);

      // Alice posts 30 coins (pool: 30)
      engine.addPlayerContribution('outlaw_steve', 'alice', 30, now);

      // Bob tries to post 30 coins (30 + 30 = 60 > 50 ceiling) -> MUST REJECT BEFORE CHARGING!
      assert.throws(
        () => engine.addPlayerContribution('outlaw_steve', 'bob', 30, now),
        (err: unknown) => {
          assert.ok(err instanceof BountyEngineError);
          assert.equal(err.code, 'BOUNTY_CEILING_EXCEEDED');
          assert.equal(err.details?.currentPool, 30);
          assert.equal(err.details?.requested, 30);
          assert.equal(err.details?.maxAllowed, 20);
          return true;
        }
      );

      // Player pool remains strictly 30 (not clamped or partially charged)
      const current = engine.getActiveContract('outlaw_steve')!;
      assert.equal(current.playerPool, 30);
      assert.equal(current.totalPool, 80);

      // Bob posts 20 coins instead -> fits exactly into 50 ceiling
      engine.addPlayerContribution('outlaw_steve', 'bob', 20, now);
      const maxed = engine.getActiveContract('outlaw_steve')!;
      assert.equal(maxed.playerPool, 50);
      assert.equal(maxed.totalPool, 100); // 50 civic + 50 player = 100 grand total jackpot ceiling

      // Now any additional contribution is rejected
      assert.throws(
        () => engine.addPlayerContribution('outlaw_steve', 'charlie', 10, now),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'BOUNTY_CEILING_EXCEEDED'
      );
    });

    it('rejects invalid contribution amounts', () => {
      const engine = new BountyEngine();
      const now = Date.now();
      engine.createCivicBounty('outlaw_steve', 5, now);

      assert.throws(
        () => engine.addPlayerContribution('outlaw_steve', 'alice', 15, now),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'INVALID_BOUNTY_AMOUNT'
      );
      assert.throws(
        () => engine.addPlayerContribution('outlaw_steve', 'alice', 0, now),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'INVALID_BOUNTY_AMOUNT'
      );
    });

    it('rejects contribution when contract has already expired', () => {
      const engine = new BountyEngine();
      const posted = chicagoCivilToUtcEpoch(2026, 10, 25, 14, 0, 0, 0).epochMs;
      const contract = engine.createCivicBounty('outlaw_steve', 5, posted);

      const afterExpiry = contract.expiryUtcMs + 1000;
      assert.throws(
        () => engine.addPlayerContribution('outlaw_steve', 'alice', 10, afterExpiry),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'BOUNTY_EXPIRED'
      );
    });
  });

  // ==========================================================================
  // 5. 4-Hour Manual Cancellation Lock
  // ==========================================================================
  describe('4-Hour Manual Cancellation Lock', () => {
    it('refuses cancellation before 4 hours have elapsed', () => {
      const engine = new BountyEngine();
      const postTime = chicagoCivilToUtcEpoch(2026, 10, 25, 10, 0, 0, 0).epochMs;
      engine.createCivicBounty('outlaw_steve', 5, postTime);

      const { contribution } = engine.addPlayerContribution('outlaw_steve', 'alice', 20, postTime);

      // Attempt cancel after 3 hours (10,800,000 ms < 14,400,000 ms)
      const threeHoursLater = postTime + 3 * 60 * 60 * 1000;
      assert.equal(isCancellationUnlocked(contribution, threeHoursLater), false);

      assert.throws(
        () => engine.cancelContribution(contribution.contributionId, 'alice', threeHoursLater),
        (err: unknown) => {
          assert.ok(err instanceof BountyEngineError);
          assert.equal(err.code, 'BOUNTY_CANCELLATION_LOCKED');
          return true;
        }
      );
    });

    it('allows poster to cancel after 4 hours, refunding principal and retaining 10% fee', () => {
      const engine = new BountyEngine();
      const postTime = chicagoCivilToUtcEpoch(2026, 10, 25, 10, 0, 0, 0).epochMs;
      engine.createCivicBounty('outlaw_steve', 5, postTime);

      const { contribution } = engine.addPlayerContribution('outlaw_steve', 'alice', 20, postTime);

      // Cancel at exactly 4 hours later (14:00)
      const fourHoursLater = postTime + 4 * 60 * 60 * 1000;
      assert.equal(isCancellationUnlocked(contribution, fourHoursLater), true);

      const cancelRes = engine.cancelContribution(contribution.contributionId, 'alice', fourHoursLater);

      assert.equal(cancelRes.posterAccountId, 'alice');
      assert.equal(cancelRes.principalRefund, 20); // 100% of principal refunded
      assert.equal(cancelRes.feeRetained, 2);      // Non-refundable fee retained
      assert.equal(cancelRes.contract.playerPool, 0); // Pool deducted
      assert.equal(cancelRes.contract.totalPool, 50);

      // Re-verifies contribution state
      const updatedContrib = cancelRes.contract.contributions.find(c => c.contributionId === contribution.contributionId)!;
      assert.equal(updatedContrib.status, 'CANCELLED');
      assert.equal(updatedContrib.refundAmount, 20);
    });

    it('rejects cancellation by unauthorized accounts', () => {
      const engine = new BountyEngine();
      const postTime = chicagoCivilToUtcEpoch(2026, 10, 25, 10, 0, 0, 0).epochMs;
      engine.createCivicBounty('outlaw_steve', 5, postTime);
      const { contribution } = engine.addPlayerContribution('outlaw_steve', 'alice', 20, postTime);

      const fourHoursLater = postTime + 4 * 60 * 60 * 1000;
      assert.throws(
        () => engine.cancelContribution(contribution.contributionId, 'bob', fourHoursLater),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'UNAUTHORIZED_CANCELLATION'
      );
    });

    it('rejects duplicate cancellation attempts', () => {
      const engine = new BountyEngine();
      const postTime = chicagoCivilToUtcEpoch(2026, 10, 25, 10, 0, 0, 0).epochMs;
      engine.createCivicBounty('outlaw_steve', 5, postTime);
      const { contribution } = engine.addPlayerContribution('outlaw_steve', 'alice', 20, postTime);

      const fourHoursLater = postTime + 4 * 60 * 60 * 1000;
      engine.cancelContribution(contribution.contributionId, 'alice', fourHoursLater);

      assert.throws(
        () => engine.cancelContribution(contribution.contributionId, 'alice', fourHoursLater + 1000),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'CONTRIBUTION_ALREADY_CANCELLED'
      );
    });

    it('four-hour cancellation lock remains independent of the two-session bounty expiry', () => {
      const engine = new BountyEngine();
      // Posted at 19:00 Chicago time
      const postTime = chicagoCivilToUtcEpoch(2026, 10, 25, 19, 0, 0, 0).epochMs;
      const contract = engine.createCivicBounty('outlaw_steve', 5, postTime);
      const { contribution } = engine.addPlayerContribution('outlaw_steve', 'alice', 20, postTime);

      // Expiry is 21:30 (2.5 hours after posting)
      assert.equal(contract.expiryUtcMs, postTime + 26.5 * 3600 * 1000);
      // Cancellation lock unlocks at 23:00 (4 hours after posting)
      assert.equal(contribution.cancellationUnlockUtcMs, postTime + 4 * 3600 * 1000);

      // At 22:00 (after 21:30 expiry, before 23:00 unlock):
      const at2200 = postTime + 3 * 3600 * 1000;
      assert.throws(
        () => engine.cancelContribution(contribution.contributionId, 'alice', at2200),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'BOUNTY_CANCELLATION_LOCKED'
      );
    });
  });

  // ==========================================================================
  // 6. Evening Survival Settlement (at 21:30 Chicago)
  // ==========================================================================
  describe('Evening Survival Settlement (at 21:30 Chicago)', () => {
    it('refuses survival settlement before 21:30 Chicago expiry', () => {
      const engine = new BountyEngine();
      const postTime = chicagoCivilToUtcEpoch(2026, 10, 25, 15, 0, 0, 0).epochMs;
      const contract = engine.createCivicBounty('outlaw_steve', 5, postTime);
      engine.addPlayerContribution('outlaw_steve', 'alice', 20, postTime);

      const beforeExpiry = contract.expiryUtcMs - 1000;
      assert.equal(isContractExpired(contract, beforeExpiry), false);

      assert.throws(
        () => engine.settleSurvival('outlaw_steve', beforeExpiry),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'CANNOT_SETTLE_BEFORE_EXPIRY'
      );
    });

    it('settles survival: outlaw wins 50 civic + 50% player pool (up to 75), posters receive 50% pro-rata refund', () => {
      const engine = new BountyEngine();
      const postTime = chicagoCivilToUtcEpoch(2026, 10, 25, 15, 0, 0, 0).epochMs;
      const contract = engine.createCivicBounty('outlaw_steve', 5, postTime);

      // Alice contributes 20 (fee 2)
      // Bob contributes 20 (fee 2)
      // Charlie contributes 10 (fee 1)
      // Total player pool = 50 coins (Max)
      engine.addPlayerContribution('outlaw_steve', 'alice', 20, postTime + 1000);
      engine.addPlayerContribution('outlaw_steve', 'bob', 20, postTime + 2000);
      engine.addPlayerContribution('outlaw_steve', 'charlie', 10, postTime + 3000);

      // Settle at 21:30 Chicago
      const settleTime = contract.expiryUtcMs;
      assert.equal(isContractExpired(contract, settleTime), true);

      const settlement = engine.settleSurvival('outlaw_steve', settleTime);

      // Outlaw payout: 50 civic + 25 (50% of 50 player pool) = 75 coins!
      assert.equal(settlement.targetAccountId, 'outlaw_steve');
      assert.equal(settlement.civicPayout, 50);
      assert.equal(settlement.playerPoolPayout, 25);
      assert.equal(settlement.targetPayout, 75);

      // Poster refunds: exactly 50% of each poster's principal
      assert.equal(settlement.posterRefunds.length, 3);
      const aliceRefund = settlement.posterRefunds.find(r => r.posterAccountId === 'alice')!;
      const bobRefund = settlement.posterRefunds.find(r => r.posterAccountId === 'bob')!;
      const charlieRefund = settlement.posterRefunds.find(r => r.posterAccountId === 'charlie')!;

      assert.equal(aliceRefund.originalPrincipal, 20);
      assert.equal(aliceRefund.refundPrincipal, 10);
      assert.equal(aliceRefund.feeRetained, 2);

      assert.equal(bobRefund.originalPrincipal, 20);
      assert.equal(bobRefund.refundPrincipal, 10);
      assert.equal(bobRefund.feeRetained, 2);

      assert.equal(charlieRefund.originalPrincipal, 10);
      assert.equal(charlieRefund.refundPrincipal, 5);
      assert.equal(charlieRefund.feeRetained, 1);

      assert.equal(settlement.totalRefundedToPosters, 25); // 10 + 10 + 5 = 25
      assert.equal(settlement.totalFeesRetained, 5);        // 2 + 2 + 1 = 5

      // Conservation Invariant: Outlaw Payout (75) + Posters Refunded (25) === Original Civic (50) + Original Player Pool (50) = 100
      assert.equal(settlement.targetPayout + settlement.totalRefundedToPosters, 100);

      // Contract state after survival
      assert.equal(settlement.contract.civicPool, 0);
      assert.equal(settlement.contract.playerPool, 0);
      assert.equal(settlement.contract.totalPool, 0);
      assert.equal(settlement.contract.status, 'SURVIVED_BY_TARGET');

      // Target is no longer active outlaw
      assert.equal(engine.getActiveContract('outlaw_steve'), undefined);
    });

    it('settles survival correctly with partial player pool (e.g. 30 coins)', () => {
      const engine = new BountyEngine();
      const postTime = chicagoCivilToUtcEpoch(2026, 10, 25, 12, 0, 0, 0).epochMs;
      const contract = engine.createCivicBounty('outlaw_steve', 5, postTime);
      engine.addPlayerContribution('outlaw_steve', 'alice', 30, postTime + 1000);

      const settlement = engine.settleSurvival('outlaw_steve', contract.expiryUtcMs);

      assert.equal(settlement.civicPayout, 50);
      assert.equal(settlement.playerPoolPayout, 15); // 50% of 30
      assert.equal(settlement.targetPayout, 65);     // 50 + 15 = 65
      assert.equal(settlement.totalRefundedToPosters, 15);
      assert.equal(settlement.targetPayout + settlement.totalRefundedToPosters, 80); // 50 + 30 = 80
    });

    it('refuses double survival settlement', () => {
      const engine = new BountyEngine();
      const postTime = chicagoCivilToUtcEpoch(2026, 10, 25, 12, 0, 0, 0).epochMs;
      const contract = engine.createCivicBounty('outlaw_steve', 5, postTime);

      engine.settleSurvival('outlaw_steve', contract.expiryUtcMs);

      assert.throws(
        () => engine.settleSurvival('outlaw_steve', contract.expiryUtcMs + 1000),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'BOUNTY_ALREADY_SETTLED'
      );
    });
  });

  // ==========================================================================
  // 7. Hunter Bounty Claim (Outlaw Slain before 21:30)
  // ==========================================================================
  describe('Hunter Bounty Claim (Outlaw Slain in Wilderness)', () => {
    it('hunter claims 100% civic + 100% player pool (up to 100), posters receive Severed Head trophy', () => {
      const engine = new BountyEngine();
      const postTime = chicagoCivilToUtcEpoch(2026, 10, 25, 14, 0, 0, 0).epochMs;
      const contract = engine.createCivicBounty('outlaw_steve', 6, postTime);
      assert.equal(contract.civicPool, 50);

      engine.addPlayerContribution('outlaw_steve', 'alice', 20, postTime + 1000);
      engine.addPlayerContribution('outlaw_steve', 'bob', 30, postTime + 2000);

      // Hunter kills outlaw at 18:00 (before 21:30 expiry)
      const killTime = chicagoCivilToUtcEpoch(2026, 10, 25, 18, 0, 0, 0).epochMs;
      const claimRes = engine.claimBounty('outlaw_steve', 'hunter_zane', killTime);

      // Hunter receives 100% of both pools: 50 civic + 50 player = 100 coins!
      assert.equal(claimRes.hunterAccountId, 'hunter_zane');
      assert.equal(claimRes.civicPayout, 50);
      assert.equal(claimRes.playerPoolPayout, 50);
      assert.equal(claimRes.hunterPayout, 100);

      // Contributing posters receive Outlaw's Severed Player Head item preview record with streak lore
      assert.equal(claimRes.headRewards.length, 2);
      const aliceHead = claimRes.headRewards.find(h => h.recipientAccountId === 'alice')!;
      const bobHead = claimRes.headRewards.find(h => h.recipientAccountId === 'bob')!;

      assert.equal(aliceHead.targetAccountId, 'outlaw_steve');
      assert.equal(aliceHead.hunterAccountId, 'hunter_zane');
      assert.equal(aliceHead.targetStreak, 6);
      assert.equal(aliceHead.itemName, 'minecraft:player_head');
      assert.equal(aliceHead.displayName, "§cOutlaw outlaw_steve's Severed Head");
      assert.ok(aliceHead.lore.some(l => l.includes('6 Kills')));
      assert.ok(aliceHead.lore.some(l => l.includes('outlaw_steve')));
      assert.ok(aliceHead.lore.some(l => l.includes('hunter_zane')));

      assert.equal(bobHead.targetStreak, 6);
      assert.equal(bobHead.displayName, "§cOutlaw outlaw_steve's Severed Head");

      // State post claim
      assert.equal(claimRes.contract.civicPool, 0);
      assert.equal(claimRes.contract.playerPool, 0);
      assert.equal(claimRes.contract.status, 'CLAIMED_BY_HUNTER');
      assert.equal(engine.getActiveContract('outlaw_steve'), undefined);
    });

    it('rejects hunter claiming bounty on themselves', () => {
      const engine = new BountyEngine();
      const postTime = chicagoCivilToUtcEpoch(2026, 10, 25, 14, 0, 0, 0).epochMs;
      engine.createCivicBounty('outlaw_steve', 5, postTime);

      assert.throws(
        () => engine.claimBounty('outlaw_steve', 'outlaw_steve', postTime + 1000),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'CANNOT_CLAIM_OWN_BOUNTY'
      );
    });

    it('rejects hunter claiming bounty after 21:30 expiry', () => {
      const engine = new BountyEngine();
      const postTime = chicagoCivilToUtcEpoch(2026, 10, 25, 14, 0, 0, 0).epochMs;
      const contract = engine.createCivicBounty('outlaw_steve', 5, postTime);

      for (const time of [contract.expiryUtcMs, contract.expiryUtcMs + 1]) {
        assert.throws(
          () => engine.claimBounty('outlaw_steve', 'hunter_zane', time),
          (err: unknown) => err instanceof BountyEngineError && err.code === 'CANNOT_CLAIM_EXPIRED_BOUNTY'
        );
      }
      assert.ok(engine.claimBounty('outlaw_steve','hunter_zane',contract.expiryUtcMs-1));
    });

    it('rejects claiming an already settled bounty', () => {
      const engine = new BountyEngine();
      const postTime = chicagoCivilToUtcEpoch(2026, 10, 25, 14, 0, 0, 0).epochMs;
      const contract = engine.createCivicBounty('outlaw_steve', 5, postTime);

      engine.claimBounty('outlaw_steve', 'hunter_zane', postTime + 1000);

      assert.throws(
        () => engine.claimBounty(contract.contractId, 'hunter_bob', postTime + 2000),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'BOUNTY_ALREADY_SETTLED'
      );
    });
  });

  // ==========================================================================
  // 8. Turn the Tables (Self-Defense Counter-Kill)
  // ==========================================================================
  describe('Turn the Tables (Self-Defense Counter-Kill)', () => {
    it('target counter-kills hunter: heals +3 Hearts (6 HP) and transfers min(5, balance)', () => {
      const hunterBalance = 15;
      const targetHp = 10;
      const targetMaxHp = 20;

      const res = resolveTurnTheTables({
        targetAccountId: 'outlaw_steve',
        hunterAccountId: 'hunter_zane',
        hunterAvailableBalance: hunterBalance,
        targetCurrentHp: targetHp,
        targetMaxHp,
      });

      // Target heals +3 Hearts = 6 HP (from 10 to 16)
      assert.equal(res.heartsHealed, 3);
      assert.equal(res.hpHealed, 6);
      assert.equal(res.targetPreviousHp, 10);
      assert.equal(res.targetNewHp, 16);

      // Transfers min(5, 15) = 5 coins
      assert.equal(res.coinsTransferred, 5);
      assert.equal(res.hunterOriginalBalance, 15);
      assert.equal(res.hunterNewBalance, 10);

      // Hunter tracking license broken
      assert.equal(res.hunterLicenseRevoked, true);

      // Bounty remains 100% intact
      assert.equal(res.bountyIntact, true);

      // Target does NOT gain Slayer streak for defending against a hunter
      assert.equal(res.gainsSlayerStreak, false);
      assert.equal(res.slayerStreakDelta, 0);
    });

    it('clamps heal to targetMaxHp', () => {
      const res = resolveTurnTheTables({
        targetAccountId: 'outlaw_steve',
        hunterAccountId: 'hunter_zane',
        hunterAvailableBalance: 10,
        targetCurrentHp: 18,
        targetMaxHp: 20,
      });

      // 18 + 6 would be 24, clamped to 20 -> healed 2 HP
      assert.equal(res.targetNewHp, 20);
      assert.equal(res.hpHealed, 2);
      assert.equal(res.heartsHealed, 3);
    });

    it('transfers min(5, balance) when hunter has less than 5 coins (e.g. 3 coins)', () => {
      const res = resolveTurnTheTables({
        targetAccountId: 'outlaw_steve',
        hunterAccountId: 'hunter_broke',
        hunterAvailableBalance: 3,
        targetCurrentHp: 14,
      });

      assert.equal(res.coinsTransferred, 3);
      assert.equal(res.hunterOriginalBalance, 3);
      assert.equal(res.hunterNewBalance, 0);
    });

    it('transfers 0 coins when hunter has 0 balance', () => {
      const res = resolveTurnTheTables({
        targetAccountId: 'outlaw_steve',
        hunterAccountId: 'hunter_penniless',
        hunterAvailableBalance: 0,
        targetCurrentHp: 14,
      });

      assert.equal(res.coinsTransferred, 0);
      assert.equal(res.hunterOriginalBalance, 0);
      assert.equal(res.hunterNewBalance, 0);
    });

    it('verifies active wanted bounty contract remains 100% intact through engine call', () => {
      const engine = new BountyEngine();
      const now = chicagoCivilToUtcEpoch(2026, 10, 25, 14, 0, 0, 0).epochMs;
      engine.createCivicBounty('outlaw_steve', 5, now);
      engine.addPlayerContribution('outlaw_steve', 'alice', 30, now);

      const contractBefore = engine.getActiveContract('outlaw_steve')!;
      assert.equal(contractBefore.civicPool, 50);
      assert.equal(contractBefore.playerPool, 30);
      assert.equal(contractBefore.totalPool, 80);
      assert.equal(contractBefore.status, 'ACTIVE');

      const defenseRes = engine.processTurnTheTables({
        targetAccountId: 'outlaw_steve',
        hunterAccountId: 'hunter_zane',
        hunterAvailableBalance: 20,
        targetCurrentHp: 12,
      });

      assert.equal(defenseRes.bountyIntact, true);
      assert.equal(defenseRes.coinsTransferred, 5);
      assert.equal(defenseRes.heartsHealed, 3);

      // Contract on the board is completely unchanged!
      const contractAfter = engine.getActiveContract('outlaw_steve')!;
      assert.equal(contractAfter.civicPool, 50);
      assert.equal(contractAfter.playerPool, 30);
      assert.equal(contractAfter.totalPool, 80);
      assert.equal(contractAfter.status, 'ACTIVE');
      assert.equal(contractAfter.contributions.length, 1);
    });

    it('rejects target and hunter being the same account', () => {
      assert.throws(
        () => resolveTurnTheTables({
          targetAccountId: 'steve',
          hunterAccountId: 'steve',
          hunterAvailableBalance: 10,
          targetCurrentHp: 10,
        }),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'CANNOT_COUNTER_KILL_SELF'
      );
    });

    it('rejects invalid argument types in resolveTurnTheTables', () => {
      assert.throws(
        () => resolveTurnTheTables({
          targetAccountId: '',
          hunterAccountId: 'hunter',
          hunterAvailableBalance: 10,
          targetCurrentHp: 10,
        }),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'INVALID_ARGUMENT'
      );
      assert.throws(
        () => resolveTurnTheTables({
          targetAccountId: 'target',
          hunterAccountId: 'hunter',
          hunterAvailableBalance: -5,
          targetCurrentHp: 10,
        }),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'INVALID_ARGUMENT'
      );
    });
  });

  // ==========================================================================
  // 9. Immutability, Deep Freeze & State Snapshot
  // ==========================================================================
  describe('Immutability, Deep Freeze & State Snapshot Export/Import', () => {
    it('deepFreeze prevents mutation of objects and nested structures', () => {
      const obj = {
        name: 'test',
        nested: { count: 42, tags: ['a', 'b'] },
      };
      const frozen = deepFreeze(obj);

      assert.equal(Object.isFrozen(frozen), true);
      assert.equal(Object.isFrozen(frozen.nested), true);
      assert.equal(Object.isFrozen(frozen.nested.tags), true);

      assert.throws(() => {
        (frozen as { name: string }).name = 'mutated';
      }, TypeError);

      assert.throws(() => {
        (frozen.nested as { count: number }).count = 99;
      }, TypeError);
    });

    it('engine returns deeply frozen contract states', () => {
      const engine = new BountyEngine();
      const now = Date.now();
      const contract = engine.createCivicBounty('outlaw_steve', 5, now);

      assert.equal(Object.isFrozen(contract), true);
      assert.equal(Object.isFrozen(contract.contributions), true);

      const query = engine.getActiveContract('outlaw_steve')!;
      assert.equal(Object.isFrozen(query), true);

      const allActive = engine.getAllActiveContracts();
      assert.equal(Object.isFrozen(allActive), true);
    });

    it('exports and imports state snapshots losslessly', () => {
      const engine = new BountyEngine();
      const now = chicagoCivilToUtcEpoch(2026, 10, 25, 14, 0, 0, 0).epochMs;
      engine.createCivicBounty('outlaw_steve', 5, now);
      engine.addPlayerContribution('outlaw_steve', 'alice', 20, now + 1000);

      const snapshot = engine.exportState();
      assert.equal(snapshot.contracts.length, 1);
      assert.equal(snapshot.contracts[0].targetAccountId, 'outlaw_steve');
      assert.equal(snapshot.contracts[0].playerPool, 20);

      // Restore into new engine
      const restored = BountyEngine.fromSnapshot(snapshot);
      const activeContract = restored.getActiveContract('outlaw_steve')!;
      assert.equal(activeContract.targetAccountId, 'outlaw_steve');
      assert.equal(activeContract.civicPool, 50);
      assert.equal(activeContract.playerPool, 20);
      assert.equal(activeContract.totalPool, 70);
      assert.equal(activeContract.contributions.length, 1);
      assert.equal(activeContract.contributions[0].posterAccountId, 'alice');

      // Next ID generation resumes correctly
      const secondBounty = restored.createCivicBounty('outlaw_alex', 5, now);
      assert.notEqual(secondBounty.contractId, activeContract.contractId);
    });

    it('generates standard lore preview for Severed Player Head', () => {
      const lore = generateSeveredHeadLore('outlaw_steve', 'hunter_zane', 7, Date.now());
      assert.ok(Array.isArray(lore));
      assert.equal(lore.length, 5);
      assert.ok(lore[0].includes('outlaw_steve'));
      assert.ok(lore[1].includes('hunter_zane'));
      assert.ok(lore[2].includes('7 Kills'));
      assert.ok(lore[3].includes('Bounty Hunt Trophy'));
    });
  });

  // ==========================================================================
  // 10. Advanced Lifecycle, Multiple Hunters & Pool Conservation Invariants
  // ==========================================================================
  describe('Advanced Lifecycle, Multiple Hunters & Pool Conservation Invariants', () => {
    it('verifies exact integer conservation across all player pool increments (0, 10, 20, 30, 40, 50)', () => {
      const amounts = [0, 10, 20, 30, 40, 50] as const;

      for (const poolAmount of amounts) {
        const engine = new BountyEngine();
        const postTime = chicagoCivilToUtcEpoch(2026, 10, 25, 12, 0, 0, 0).epochMs;
        const contract = engine.createCivicBounty(`outlaw_${poolAmount}`, 5, postTime);

        if (poolAmount > 0) {
          engine.addPlayerContribution(`outlaw_${poolAmount}`, 'poster_1', poolAmount, postTime + 1000);
        }

        const settlement = engine.settleSurvival(`outlaw_${poolAmount}`, contract.expiryUtcMs);

        const expectedCivic = 50;
        const expectedPlayerShare = poolAmount / 2;
        const expectedOutlawTotal = expectedCivic + expectedPlayerShare;
        const expectedRefund = poolAmount / 2;

        assert.equal(settlement.civicPayout, expectedCivic);
        assert.equal(settlement.playerPoolPayout, expectedPlayerShare);
        assert.equal(settlement.targetPayout, expectedOutlawTotal);
        assert.equal(settlement.totalRefundedToPosters, expectedRefund);

        // Strict conservation check
        assert.equal(settlement.targetPayout + settlement.totalRefundedToPosters, 50 + poolAmount);
      }
    });

    it('handles cancellation followed by re-contribution up to 50-coin ceiling', () => {
      const engine = new BountyEngine();
      const postTime = chicagoCivilToUtcEpoch(2026, 10, 25, 12, 0, 0, 0).epochMs;
      engine.createCivicBounty('outlaw_steve', 5, postTime);

      // Alice posts 30, Bob posts 20 -> player pool = 50
      const c1 = engine.addPlayerContribution('outlaw_steve', 'alice', 30, postTime).contribution;
      engine.addPlayerContribution('outlaw_steve', 'bob', 20, postTime + 1000);

      assert.equal(engine.getActiveContract('outlaw_steve')!.playerPool, 50);

      // Charlie tries to post 10 -> rejected
      assert.throws(
        () => engine.addPlayerContribution('outlaw_steve', 'charlie', 10, postTime + 2000),
        (err: unknown) => err instanceof BountyEngineError && err.code === 'BOUNTY_CEILING_EXCEEDED'
      );

      // 4 hours later, Alice cancels her 30 coins
      const fourHoursLater = postTime + 4 * 3600 * 1000;
      const cancelRes = engine.cancelContribution(c1.contributionId, 'alice', fourHoursLater);
      assert.equal(cancelRes.principalRefund, 30);
      assert.equal(cancelRes.feeRetained, 3);
      assert.equal(engine.getActiveContract('outlaw_steve')!.playerPool, 20);

      // Now Charlie can post 30 coins!
      engine.addPlayerContribution('outlaw_steve', 'charlie', 30, fourHoursLater + 1000);
      assert.equal(engine.getActiveContract('outlaw_steve')!.playerPool, 50);

      // Hunter claims bounty
      const claim = engine.claimBounty('outlaw_steve', 'hunter_dan', fourHoursLater + 2000);
      assert.equal(claim.hunterPayout, 100);

      // Only Bob and Charlie get Severed Heads (Alice was cancelled)
      assert.equal(claim.headRewards.length, 2);
      const recipients = claim.headRewards.map(h => h.recipientAccountId).sort();
      assert.deepEqual(recipients, ['bob', 'charlie']);
    });

    it('supports multiple sequential Turn the Tables defenses while bounty remains intact', () => {
      const engine = new BountyEngine();
      const now = chicagoCivilToUtcEpoch(2026, 10, 25, 14, 0, 0, 0).epochMs;
      engine.createCivicBounty('outlaw_steve', 5, now);
      engine.addPlayerContribution('outlaw_steve', 'alice', 40, now);

      // Defense 1 vs Hunter 1 (hunter has 10 coins, target is at 8 HP)
      const def1 = engine.processTurnTheTables({
        targetAccountId: 'outlaw_steve',
        hunterAccountId: 'hunter_1',
        hunterAvailableBalance: 10,
        targetCurrentHp: 8,
        targetMaxHp: 20,
      });
      assert.equal(def1.coinsTransferred, 5);
      assert.equal(def1.targetNewHp, 14); // 8 + 6 = 14
      assert.equal(def1.bountyIntact, true);

      // Contract still 100% intact
      assert.equal(engine.getActiveContract('outlaw_steve')!.totalPool, 90);

      // Defense 2 vs Hunter 2 (hunter has 3 coins, target is now at 14 HP)
      const def2 = engine.processTurnTheTables({
        targetAccountId: 'outlaw_steve',
        hunterAccountId: 'hunter_2',
        hunterAvailableBalance: 3,
        targetCurrentHp: 14,
        targetMaxHp: 20,
      });
      assert.equal(def2.coinsTransferred, 3);
      assert.equal(def2.targetNewHp, 20); // 14 + 6 = 20 (clamped)
      assert.equal(def2.bountyIntact, true);

      // Contract still 100% intact
      assert.equal(engine.getActiveContract('outlaw_steve')!.totalPool, 90);
      assert.equal(engine.getActiveContract('outlaw_steve')!.status, 'ACTIVE');
    });

    it('supports creating a new bounty contract after previous one was claimed or survived', () => {
      const engine = new BountyEngine();
      const day1 = chicagoCivilToUtcEpoch(2026, 10, 25, 12, 0, 0, 0).epochMs;

      // Contract 1: Steve hits 5 kills, hunter slays him
      const c1 = engine.createCivicBounty('steve', 5, day1);
      engine.claimBounty('steve', 'hunter_bob', day1 + 3600 * 1000);
      assert.equal(engine.getActiveContract('steve'), undefined);

      // Steve starts over, reaches 5 kills again on Day 2
      const day2 = chicagoCivilToUtcEpoch(2026, 10, 26, 14, 0, 0, 0).epochMs;
      const c2 = engine.createCivicBounty('steve', 5, day2);

      assert.notEqual(c1.contractId, c2.contractId);
      assert.equal(c2.status, 'ACTIVE');
      assert.equal(c2.civicPool, 50);
      assert.equal(engine.getActiveContract('steve')!.contractId, c2.contractId);

      // Check all contracts history
      const all = engine.getAllContracts();
      assert.equal(all.length, 2);
    });

    it('queries poster contributions across multiple contracts correctly', () => {
      const engine = new BountyEngine();
      const now = chicagoCivilToUtcEpoch(2026, 10, 25, 12, 0, 0, 0).epochMs;

      engine.createCivicBounty('outlaw_1', 5, now);
      engine.createCivicBounty('outlaw_2', 5, now);

      engine.addPlayerContribution('outlaw_1', 'alice', 20, now + 1000);
      engine.addPlayerContribution('outlaw_2', 'alice', 30, now + 2000);
      engine.addPlayerContribution('outlaw_1', 'bob', 10, now + 3000);

      const aliceContribs = engine.getPosterContributions('alice');
      assert.equal(aliceContribs.length, 2);
      assert.equal(aliceContribs[0].amount, 20);
      assert.equal(aliceContribs[1].amount, 30);

      const bobContribs = engine.getPosterContributions('bob');
      assert.equal(bobContribs.length, 1);
      assert.equal(bobContribs[0].amount, 10);

      const unknownContribs = engine.getPosterContributions('nobody');
      assert.equal(unknownContribs.length, 0);
    });
  });
});
