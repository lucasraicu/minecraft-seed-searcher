/**
 * Unit & Invariant Tests - Royal Event Treasury ($T_{\text{royal}}$)
 *
 * Verifies:
 * 1. Vault diamond backing & Genesis seed invariants (10,000 coins / 1,000 diamonds).
 * 2. Macro-economic conservation: C + J_jobs + J_arena + J_bounty + L_daily + L_mega + T_royal + B === 10 * R.
 * 3. Diamond replenishment with native custody audit.
 * 4. Civic bounty reservation (50 coins) and delta conservation.
 * 5. Gladiator Ascension reservation (200 coins), immediate credit, pending claims, and cancellation.
 * 6. Mega Jackpot reservation (200 coins), cancellation refund, and ticket liability release.
 * 7. Date-aware commercial fee routing:
 *    - Sunday–Friday: Daily Lottery pot (cap 100), overflow burns into B.
 *    - Saturday (00:00:00 to 23:59:59 America/Chicago): 100% to Royal Treasury, Daily disabled.
 *    - Chicago DST & midnight boundary transitions.
 * 8. Monitoring, solvency, low-water warnings, and serialization round-trips.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  INITIAL_TREASURY_SEED_COINS,
  INITIAL_TREASURY_BACKING_DIAMONDS,
  DIAMOND_TO_COIN_MINT_RATE,
  CIVIC_BOUNTY_RESERVATION_COINS,
  GLADIATOR_ASCENSION_RESERVATION_COINS,
  MEGA_JACKPOT_RESERVATION_COINS,
  DAILY_LOTTERY_CAP_COINS,
  DEFAULT_TREASURY_LOW_WATER_THRESHOLD,
  RoyalTreasuryError,
  createInitialTreasuryState,
  calculateRoyalTreasuryTotal,
  verifyMacroInvariant,
  assertMacroInvariant,
  verifyMonetaryDeltaConservation,
  assertMonetaryDeltaConservation,
  depositDiamondReplenishment,
  reserveCivicBounty,
  reserveGladiatorAscension,
  settleGladiatorAscensionClaim,
  claimPendingAscension,
  cancelGladiatorAscension,
  reserveMegaJackpot,
  releaseMegaJackpotToTreasury,
  creditMegaRefundLiabilitiesToTreasury,
  isSaturdayInChicago,
  isDailyLotteryEnabledOnDate,
  routeDateAwareFee,
  checkTreasuryHealth,
  serializeRoyalTreasuryState,
  deserializeRoyalTreasuryState,
  MacroEconomyLedger,
  MacroMonetaryDeltas,
  RoyalTreasuryState,
} from '../../src/core/royal_treasury.js';

import {
  chicagoCivilToUtcEpoch,
} from '../../src/core/lottery_schedule.js';

describe('Royal Event Treasury ($T_{royal})', () => {
  describe('Constants & Authoritative Configuration', () => {
    it('exposes correct authoritative constants', () => {
      assert.equal(INITIAL_TREASURY_SEED_COINS, 12_800);
      assert.equal(INITIAL_TREASURY_BACKING_DIAMONDS, 1_280);
      assert.equal(DIAMOND_TO_COIN_MINT_RATE, 10);
      assert.equal(CIVIC_BOUNTY_RESERVATION_COINS, 50);
      assert.equal(GLADIATOR_ASCENSION_RESERVATION_COINS, 200);
      assert.equal(MEGA_JACKPOT_RESERVATION_COINS, 200);
      assert.equal(DAILY_LOTTERY_CAP_COINS, 100);
      assert.equal(DEFAULT_TREASURY_LOW_WATER_THRESHOLD, 250);
    });
  });

  describe('Genesis State & Diamond Backing', () => {
    it('creates genesis state with 12,800 coins and 1,280 backing diamonds', () => {
      const state = createInitialTreasuryState();
      assert.equal(state.freeTreasury, 12_800);
      assert.equal(state.reservedAscension, 0);
      assert.equal(state.ascensionClaims, 0);
      assert.equal(state.backingDiamonds, 1_280);
      assert.equal(state.revision, 0);
      assert.equal(calculateRoyalTreasuryTotal(state), 12_800);
      assert.ok(Object.isFrozen(state));
    });

    it('creates custom state when backing strictly equals 10 * diamonds', () => {
      const state = createInitialTreasuryState(5_000, 500);
      assert.equal(state.freeTreasury, 5_000);
      assert.equal(state.backingDiamonds, 500);
      assert.equal(calculateRoyalTreasuryTotal(state), 5_000);
    });

    it('rejects mismatched genesis seed where coins !== 10 * diamonds', () => {
      assert.throws(
        () => createInitialTreasuryState(10_000, 999),
        (err: unknown) => {
          assert.ok(err instanceof RoyalTreasuryError);
          assert.equal(err.code, 'CONSERVATION_VIOLATION');
          return true;
        }
      );
    });

    it('rejects negative or non-integer genesis inputs', () => {
      assert.throws(() => createInitialTreasuryState(-100, -10));
      assert.throws(() => createInitialTreasuryState(10.5 as number, 1.05 as number));
      assert.throws(() => createInitialTreasuryState(NaN, 100));
    });
  });

  describe('Macro-Monetary Conservation Invariants', () => {
    it('verifies valid macro-economic ledger balance', () => {
      const ledger: MacroEconomyLedger = {
        C: 4_000,
        J_jobs: 500,
        J_arena: 300,
        J_bounty: 200,
        L_daily: 80,
        L_mega: 220,
        T_royal: 9_000,
        B: 700,
        R: 1_500, // 15,000 coins equivalent
      };
      // 4000 + 500 + 300 + 200 + 80 + 220 + 9000 + 700 = 15,000 = 10 * 1500
      assert.ok(verifyMacroInvariant(ledger));
      assertMacroInvariant(ledger);
    });

    it('detects unbacked coins in macro-ledger', () => {
      const ledger: MacroEconomyLedger = {
        C: 4_001,
        J_jobs: 500,
        J_arena: 300,
        J_bounty: 200,
        L_daily: 80,
        L_mega: 220,
        T_royal: 9_000,
        B: 700,
        R: 1_500,
      };
      assert.equal(verifyMacroInvariant(ledger), false);
      assert.throws(
        () => assertMacroInvariant(ledger, 'TestAudit'),
        /Macro-monetary invariant violated in TestAudit/
      );
    });

    it('verifies monetary delta conservation across various flows', () => {
      const balancedDeltas: MacroMonetaryDeltas = {
        deltaC: -100,
        deltaJ_jobs: 50,
        deltaJ_arena: 0,
        deltaJ_bounty: 0,
        deltaL_daily: 20,
        deltaL_mega: 0,
        deltaT_royal: 0,
        deltaB: 30,
        deltaR: 0,
      };
      assert.ok(verifyMonetaryDeltaConservation(balancedDeltas));
      assertMonetaryDeltaConservation(balancedDeltas);

      const diamondDeltas: MacroMonetaryDeltas = {
        deltaC: 0,
        deltaJ_jobs: 0,
        deltaJ_arena: 0,
        deltaJ_bounty: 0,
        deltaL_daily: 0,
        deltaL_mega: 0,
        deltaT_royal: 500,
        deltaB: 0,
        deltaR: 50, // 50 * 10 = 500
      };
      assert.ok(verifyMonetaryDeltaConservation(diamondDeltas));
      assertMonetaryDeltaConservation(diamondDeltas);
    });

    it('rejects imbalanced monetary deltas', () => {
      const imbalanced: MacroMonetaryDeltas = {
        deltaC: 10,
        deltaJ_jobs: 0,
        deltaJ_arena: 0,
        deltaJ_bounty: 0,
        deltaL_daily: 0,
        deltaL_mega: 0,
        deltaT_royal: 0,
        deltaB: 0,
        deltaR: 0,
      };
      assert.equal(verifyMonetaryDeltaConservation(imbalanced), false);
      assert.throws(() => assertMonetaryDeltaConservation(imbalanced));
    });
  });

  describe('Diamond Replenishment ($D \\to 10D$)', () => {
    it('replenishes treasury with verified diamond deposit', () => {
      const state = createInitialTreasuryState(10_000, 1_000);
      const audit = {
        operatorId: 'admin_1',
        operationId: 'replenish_001',
        timestampMs: 1730000000000,
        note: 'Seasonal tournament backing top-up',
      };

      const result = depositDiamondReplenishment(state, 250, audit);
      assert.equal(result.coinsAdded, 2_500);
      assert.equal(result.nextState.freeTreasury, 12_500);
      assert.equal(result.nextState.backingDiamonds, 1_250);
      assert.equal(result.nextState.revision, 1);
      assert.equal(result.auditRecord?.operationId, 'replenish_001');

      // Macro deltas: deltaT_royal = +2500, deltaR = +250
      assert.equal(result.deltas.deltaT_royal, 2_500);
      assert.equal(result.deltas.deltaR, 250);
      assert.ok(verifyMonetaryDeltaConservation(result.deltas));
    });

    it('rejects non-positive diamond amounts', () => {
      const state = createInitialTreasuryState();
      assert.throws(() => depositDiamondReplenishment(state, 0));
      assert.throws(() => depositDiamondReplenishment(state, -5));
      assert.throws(() => depositDiamondReplenishment(state, 12.3));
    });
  });

  describe('Civic Bounty Commitments (50 coins)', () => {
    it('reserves 50 coins from freeTreasury into J_bounty for a 5-kill Rampage', () => {
      const state = createInitialTreasuryState(10_000, 1_000);
      const res = reserveCivicBounty(state);

      assert.equal(res.reservedAmount, 50);
      assert.equal(res.nextState.freeTreasury, 9_950);
      assert.equal(res.nextState.revision, 1);
      assert.equal(res.deltas.deltaT_royal, -50);
      assert.equal(res.deltas.deltaJ_bounty, 50);
      assert.ok(verifyMonetaryDeltaConservation(res.deltas));
    });

    it('throws INSUFFICIENT_TREASURY_FUNDS if freeTreasury is under 50 coins', () => {
      const state: RoyalTreasuryState = {
        freeTreasury: 40,
        reservedAscension: 0,
        ascensionClaims: 0,
        backingDiamonds: 4,
        revision: 0,
      };

      assert.throws(
        () => reserveCivicBounty(state),
        (err: unknown) => {
          assert.ok(err instanceof RoyalTreasuryError);
          assert.equal(err.code, 'INSUFFICIENT_TREASURY_FUNDS');
          return true;
        }
      );
    });
  });

  describe('Gladiator Ascension Commitments (200 coins)', () => {
    it('reserves 200 coins into reservedAscension', () => {
      const state = createInitialTreasuryState(10_000, 1_000);
      const res = reserveGladiatorAscension(state);

      assert.equal(res.reservedAmount, 200);
      assert.equal(res.nextState.freeTreasury, 9_800);
      assert.equal(res.nextState.reservedAscension, 200);
      assert.equal(calculateRoyalTreasuryTotal(res.nextState), 10_000);
      assert.ok(verifyMonetaryDeltaConservation(res.deltas));
    });

    it('settles Ascension claim with immediate credit to player balance', () => {
      const state: RoyalTreasuryState = {
        freeTreasury: 9_800,
        reservedAscension: 200,
        ascensionClaims: 0,
        backingDiamonds: 1_000,
        revision: 1,
      };

      const res = settleGladiatorAscensionClaim(state, true);
      assert.equal(res.creditedAmount, 200);
      assert.equal(res.destination, 'PLAYER_BALANCE');
      assert.equal(res.nextState.reservedAscension, 0);
      assert.equal(res.nextState.ascensionClaims, 0);
      assert.equal(res.deltas.deltaC, 200);
      assert.equal(res.deltas.deltaT_royal, -200);
      assert.ok(verifyMonetaryDeltaConservation(res.deltas));
    });

    it('settles Ascension claim to pending ascensionClaims when player is offline/blocked', () => {
      const state: RoyalTreasuryState = {
        freeTreasury: 9_800,
        reservedAscension: 200,
        ascensionClaims: 0,
        backingDiamonds: 1_000,
        revision: 1,
      };

      const res = settleGladiatorAscensionClaim(state, false);
      assert.equal(res.destination, 'ASCENSION_CLAIMS');
      assert.equal(res.nextState.reservedAscension, 0);
      assert.equal(res.nextState.ascensionClaims, 200);
      assert.equal(calculateRoyalTreasuryTotal(res.nextState), 10_000); // T_royal unchanged
      assert.ok(verifyMonetaryDeltaConservation(res.deltas));
    });

    it('claims pending Ascension claim once player unblocks', () => {
      const state: RoyalTreasuryState = {
        freeTreasury: 9_800,
        reservedAscension: 0,
        ascensionClaims: 200,
        backingDiamonds: 1_000,
        revision: 2,
      };

      const res = claimPendingAscension(state);
      assert.equal(res.claimedAmount, 200);
      assert.equal(res.nextState.ascensionClaims, 0);
      assert.equal(res.deltas.deltaC, 200);
      assert.equal(res.deltas.deltaT_royal, -200);
      assert.ok(verifyMonetaryDeltaConservation(res.deltas));
    });

    it('cancels reserved Ascension and returns 200 coins to freeTreasury', () => {
      const state: RoyalTreasuryState = {
        freeTreasury: 9_800,
        reservedAscension: 200,
        ascensionClaims: 0,
        backingDiamonds: 1_000,
        revision: 1,
      };

      const res = cancelGladiatorAscension(state);
      assert.equal(res.releasedAmount, 200);
      assert.equal(res.nextState.freeTreasury, 10_000);
      assert.equal(res.nextState.reservedAscension, 0);
      assert.ok(verifyMonetaryDeltaConservation(res.deltas));
    });

    it('fails closed when attempting to settle or cancel unreserved Ascension', () => {
      const state = createInitialTreasuryState();
      assert.throws(() => settleGladiatorAscensionClaim(state, true), /INSUFFICIENT_ASCENSION_RESERVE/);
      assert.throws(() => cancelGladiatorAscension(state), /INSUFFICIENT_ASCENSION_RESERVE/);
      assert.throws(() => claimPendingAscension(state), /INSUFFICIENT_ASCENSION_CLAIMS/);
    });
  });

  describe('Mega Jackpot Commitments & Releases', () => {
    it('reserves 200 coins for Saturday Mega Jackpot', () => {
      const state = createInitialTreasuryState(10_000, 1_000);
      const res = reserveMegaJackpot(state);

      assert.equal(res.reservedAmount, 200);
      assert.equal(res.nextState.freeTreasury, 9_800);
      assert.equal(res.deltas.deltaT_royal, -200);
      assert.equal(res.deltas.deltaL_mega, 200);
      assert.ok(verifyMonetaryDeltaConservation(res.deltas));
    });

    it('releases 200 coins back to freeTreasury upon cancelled Mega round', () => {
      const state: RoyalTreasuryState = {
        freeTreasury: 9_800,
        reservedAscension: 0,
        ascensionClaims: 0,
        backingDiamonds: 1_000,
        revision: 1,
      };

      const res = releaseMegaJackpotToTreasury(state, 200);
      assert.equal(res.releasedAmount, 200);
      assert.equal(res.nextState.freeTreasury, 10_000);
      assert.equal(res.deltas.deltaL_mega, -200);
      assert.equal(res.deltas.deltaT_royal, 200);
      assert.ok(verifyMonetaryDeltaConservation(res.deltas));
    });

    it('credits ticket sales liabilities into freeTreasury upon successful draw', () => {
      const state: RoyalTreasuryState = {
        freeTreasury: 9_800,
        reservedAscension: 0,
        ascensionClaims: 0,
        backingDiamonds: 1_000,
        revision: 1,
      };

      // 6 tickets sold = 60 coins
      const res = creditMegaRefundLiabilitiesToTreasury(state, 60);
      assert.equal(res.releasedAmount, 60);
      assert.equal(res.nextState.freeTreasury, 9_860);
      assert.equal(res.deltas.deltaL_mega, -60);
      assert.equal(res.deltas.deltaT_royal, 60);
      assert.ok(verifyMonetaryDeltaConservation(res.deltas));
    });
  });

  describe('Date-Aware Commercial Fee Routing', () => {
    // 2026-10-23 is Friday, 2026-10-24 is Saturday, 2026-10-25 is Sunday
    const fridayEpochMs = chicagoCivilToUtcEpoch(2026, 10, 23, 14, 0, 0, 0).epochMs;
    const saturdayEpochMs = chicagoCivilToUtcEpoch(2026, 10, 24, 14, 0, 0, 0).epochMs;
    const sundayEpochMs = chicagoCivilToUtcEpoch(2026, 10, 25, 14, 0, 0, 0).epochMs;

    it('correctly identifies Saturday in Chicago', () => {
      assert.equal(isSaturdayInChicago(fridayEpochMs), false);
      assert.equal(isSaturdayInChicago(saturdayEpochMs), true);
      assert.equal(isSaturdayInChicago(sundayEpochMs), false);
    });

    it('disables Daily Lottery on Saturday and enables on other days', () => {
      assert.equal(isDailyLotteryEnabledOnDate(fridayEpochMs), true);
      assert.equal(isDailyLotteryEnabledOnDate(saturdayEpochMs), false);
      assert.equal(isDailyLotteryEnabledOnDate(sundayEpochMs), true);
    });

    it('routes commercial fees to Daily Lottery on Friday (Sunday–Friday rule)', () => {
      const res = routeDateAwareFee({
        fee: 30,
        epochMs: fridayEpochMs,
        currentDailyPot: 80,
        currentFreeTreasury: 10_000,
        feeSource: 'marketTax',
      });

      assert.equal(res.isSaturdayChicago, false);
      assert.equal(res.destination, 'DAILY_LOTTERY');
      assert.equal(res.fundedDaily, 20); // Headroom to 100
      assert.equal(res.burnedCoins, 0); // Overflow replenishes Treasury
      assert.equal(res.fundedTreasury, 10);
      assert.equal(res.nextDailyPot, 100);
      assert.equal(res.nextFreeTreasury, 10_010);
      assert.equal(res.deltas.deltaC, -30);
      assert.equal(res.deltas.deltaL_daily, 20);
      assert.equal(res.deltas.deltaB, 0);
      assert.equal(res.deltas.deltaT_royal, 10);
      assert.ok(verifyMonetaryDeltaConservation(res.deltas));
    });

    it('routes 100% of commercial fees to Royal Treasury on Saturday', () => {
      const res = routeDateAwareFee({
        fee: 30,
        epochMs: saturdayEpochMs,
        currentDailyPot: 80,
        currentFreeTreasury: 10_000,
        feeSource: 'marketTax',
      });

      assert.equal(res.isSaturdayChicago, true);
      assert.equal(res.destination, 'ROYAL_TREASURY');
      assert.equal(res.fundedDaily, 0);
      assert.equal(res.burnedCoins, 0);
      assert.equal(res.fundedTreasury, 30);
      assert.equal(res.nextDailyPot, 80); // Preserved unchanged
      assert.equal(res.nextFreeTreasury, 10_030);
      assert.equal(res.deltas.deltaC, -30);
      assert.equal(res.deltas.deltaT_royal, 30);
      assert.equal(res.deltas.deltaL_daily, 0);
      assert.equal(res.deltas.deltaB, 0);
      assert.ok(verifyMonetaryDeltaConservation(res.deltas));
    });

    it('accurately transitions routing across Saturday midnight boundaries', () => {
      // Friday 23:59:59.999 Chicago time
      const friEnd = chicagoCivilToUtcEpoch(2026, 10, 23, 23, 59, 59, 999).epochMs;
      // Saturday 00:00:00.000 Chicago time
      const satStart = chicagoCivilToUtcEpoch(2026, 10, 24, 0, 0, 0, 0).epochMs;
      // Saturday 23:59:59.999 Chicago time
      const satEnd = chicagoCivilToUtcEpoch(2026, 10, 24, 23, 59, 59, 999).epochMs;
      // Sunday 00:00:00.000 Chicago time
      const sunStart = chicagoCivilToUtcEpoch(2026, 10, 25, 0, 0, 0, 0).epochMs;

      assert.equal(isSaturdayInChicago(friEnd), false);
      assert.equal(isSaturdayInChicago(satStart), true);
      assert.equal(isSaturdayInChicago(satEnd), true);
      assert.equal(isSaturdayInChicago(sunStart), false);

      const resFriEnd = routeDateAwareFee({
        fee: 10,
        epochMs: friEnd,
        currentDailyPot: 50,
        currentFreeTreasury: 10_000,
        feeSource: 'arenaFee',
      });
      assert.equal(resFriEnd.destination, 'DAILY_LOTTERY');

      const resSatStart = routeDateAwareFee({
        fee: 10,
        epochMs: satStart,
        currentDailyPot: 50,
        currentFreeTreasury: 10_000,
        feeSource: 'arenaFee',
      });
      assert.equal(resSatStart.destination, 'ROYAL_TREASURY');

      const resSatEnd = routeDateAwareFee({
        fee: 10,
        epochMs: satEnd,
        currentDailyPot: 50,
        currentFreeTreasury: 10_000,
        feeSource: 'trackerLicense',
      });
      assert.equal(resSatEnd.destination, 'ROYAL_TREASURY');

      const resSunStart = routeDateAwareFee({
        fee: 10,
        epochMs: sunStart,
        currentDailyPot: 50,
        currentFreeTreasury: 10_000,
        feeSource: 'bountyFee',
      });
      assert.equal(resSunStart.destination, 'DAILY_LOTTERY');
    });

    it('rejects invalid fee sources', () => {
      assert.throws(
        () =>
          routeDateAwareFee({
            fee: 10,
            epochMs: saturdayEpochMs,
            currentDailyPot: 50,
            currentFreeTreasury: 10_000,
            // @ts-expect-error testing invalid fee source
            feeSource: 'counterfeitMint',
          }),
        /INVALID_FEE_SOURCE/
      );
    });
  });

  describe('Health, Solvency & Low-Water Monitoring', () => {
    it('reports HEALTHY when solvent and above low-water threshold', () => {
      const state = createInitialTreasuryState(10_000, 1_000);
      const health = checkTreasuryHealth(state, 500);

      assert.equal(health.status, 'HEALTHY');
      assert.equal(health.isSolvent, true);
      assert.equal(health.isLowWater, false);
      assert.equal(health.coverageRatio, 1.0);
      assert.equal(health.warningMessage, undefined);
    });

    it('reports LOW_WATER when freeTreasury falls below threshold', () => {
      const state: RoyalTreasuryState = {
        freeTreasury: 450,
        reservedAscension: 200,
        ascensionClaims: 0,
        backingDiamonds: 100, // 1,000 coins backing
        revision: 5,
      };
      const health = checkTreasuryHealth(state, 500);

      assert.equal(health.status, 'LOW_WATER');
      assert.equal(health.isSolvent, true);
      assert.equal(health.isLowWater, true);
      assert.ok(/below low-water threshold/.test(health.warningMessage || ''));
    });

    it('reports INSOLVENT when free treasury is in deficit or liabilities exceed global backing', () => {
      const state: RoyalTreasuryState = {
        freeTreasury: -200,
        reservedAscension: 200,
        ascensionClaims: 0,
        backingDiamonds: 100,
        revision: 5,
      };
      const health = checkTreasuryHealth(state, 500);

      assert.equal(health.status, 'INSOLVENT');
      assert.equal(health.isSolvent, false);
      assert.ok(/insolvent/i.test(health.warningMessage || ''));

      // Also checks when global backing is exceeded
      const statePositive: RoyalTreasuryState = {
        freeTreasury: 1200,
        reservedAscension: 0,
        ascensionClaims: 0,
        backingDiamonds: 100,
        revision: 5,
      };
      const healthGlobal = checkTreasuryHealth(statePositive, { globalBackingDiamonds: 100 });
      assert.equal(healthGlobal.status, 'INSOLVENT');
      assert.equal(healthGlobal.isSolvent, false);
    });

    it('remains HEALTHY when legitimate fee replenishment increases Treasury above genesis diamonds', () => {
      const saturdayEpochMs = chicagoCivilToUtcEpoch(2026, 10, 24, 14, 0, 0, 0).epochMs;
      const initial = createInitialTreasuryState(10_000, 1_000);
      const feeRes = routeDateAwareFee({
        fee: 50,
        epochMs: saturdayEpochMs,
        currentDailyPot: 0,
        currentFreeTreasury: initial.freeTreasury,
        feeSource: 'withdrawal',
      });
      const nextState: RoyalTreasuryState = {
        ...initial,
        freeTreasury: feeRes.nextFreeTreasury,
      };
      const macro = {
        C: 0,
        J_jobs: 0,
        J_arena: 0,
        J_bounty: 0,
        L_daily: 0,
        L_mega: 0,
        T_royal: nextState.freeTreasury,
        B: 0,
        R: 1005,
      };
      assert.ok(verifyMacroInvariant(macro));
      const health = checkTreasuryHealth(nextState);
      assert.equal(health.status, 'HEALTHY');
      assert.equal(health.isSolvent, true);
    });
  });

  describe('State Serialization & Deserialization', () => {
    it('round-trips RoyalTreasuryState through JSON faithfully', () => {
      const original: RoyalTreasuryState = {
        freeTreasury: 9_600,
        reservedAscension: 200,
        ascensionClaims: 200,
        backingDiamonds: 1_000,
        revision: 7,
      };

      const json = serializeRoyalTreasuryState(original);
      const restored = deserializeRoyalTreasuryState(json);

      assert.deepEqual(restored, original);
      assert.ok(Object.isFrozen(restored));
    });

    it('rejects corrupted JSON during deserialization', () => {
      assert.throws(() => deserializeRoyalTreasuryState('not a json'));
      assert.throws(() => deserializeRoyalTreasuryState(JSON.stringify({ freeTreasury: -100 })));
      assert.throws(() => deserializeRoyalTreasuryState(JSON.stringify({ freeTreasury: 100, revision: 'abc' })));
    });
  });
});
