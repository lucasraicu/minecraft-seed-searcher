/**
 * Monetary Fee & Capacity Policy - Comprehensive Unit & Invariant Contract Tests
 *
 * Verifies:
 * - Deposit monetary policy (D * 10 coins mint rate, deltaC = +10D, deltaR = +D)
 * - Withdrawal monetary policy (base 10D + fee D = 11D, cashout floor available/11)
 * - Sales tax policy (5% exact integer tax with per-seller carry 0..19)
 * - Quotient-remainder decomposition (prevents overflow on MAX_SAFE_INTEGER gross + carry)
 * - Exhaustive carry 0..19 across diverse prices
 * - Non-ticket fee routing against unallocated pot Q (0..100): fund min(F, 100-Q), burn F-fund
 * - Lottery ticket purchases (5 coins * K, 1..5 tickets, 100% burned, zero to lottery pot)
 * - Stall capacity progression (0->5 cost 10, 5->10 cost 10, 10->20 cost 20, no 15/jumps)
 * - Stall claim/reclaim pricing (tier 0: 10 coins -> 5; tier 5/10/20: 0 coins retain tier)
 * - Special Requests capacity progression (1->5 cost 10 coins)
 * - Input validation (negative, NaN, Infinity, -Infinity, fraction, boolean, string, object)
 * - Output immutability (deeply frozen return objects)
 * - Macro-invariant conservation: delta(C + J + L + B) === 10 * delta(R) across all flows
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  DIAMOND_TO_COIN_RATE,
  WITHDRAWAL_BASE_COINS_PER_DIAMOND,
  WITHDRAWAL_FEE_COINS_PER_DIAMOND,
  WITHDRAWAL_TOTAL_COINS_PER_DIAMOND,
  SALES_TAX_DIVISOR,
  MAX_SALES_TAX_CARRY,
  LOTTERY_MAX_UNALLOCATED_POT,
  LOTTERY_TICKET_PRICE_COINS,
  LOTTERY_MIN_TICKETS_PER_PURCHASE,
  LOTTERY_MAX_TICKETS_PER_PURCHASE,
  LOTTERY_MAX_TICKETS_PER_ACCOUNT,
  STALL_TIER_NONE,
  STALL_TIER_STARTER,
  STALL_TIER_INTERMEDIATE,
  STALL_TIER_MAX,
  VALID_STALL_TIERS,
  STALL_OPENING_COST_COINS,
  STALL_UPGRADE_10_COST_COINS,
  STALL_UPGRADE_20_COST_COINS,
  STALL_TOTAL_CUMULATIVE_COST_COINS,
  REQUEST_CAPACITY_STARTER,
  REQUEST_CAPACITY_MAX,
  VALID_REQUEST_CAPACITIES,
  REQUEST_UPGRADE_COST_COINS,
  FULL_CAPACITY_CUMULATIVE_COST_COINS,
  FeePolicyError,
  assertSafeInteger,
  assertSafeDelta,
  assertMonetaryConservation,
  isStallListingTier,
  assertStallListingTier,
  isRequestCapacity,
  assertRequestCapacity,
  getNextStallTier,
  getNextRequestCapacity,
  getTicketHeadroom,
  routeNonTicketFee,
  calculateDeposit,
  calculateMaxWithdrawal,
  calculateWithdrawal,
  calculateSalesTax,
  calculateTicketPurchase,
  calculateStallUpgrade,
  calculateStallClaim,
  calculateRequestUpgrade,
} from '../../src/core/fee_policy.js';

function expectPolicyError(fn: () => void, expectedCode?: string): void {
  let threw = false;
  try {
    fn();
  } catch (err: unknown) {
    threw = true;
    assert.equal(err instanceof FeePolicyError, true);
    if (expectedCode !== undefined) {
      assert.equal((err as FeePolicyError).code, expectedCode);
    }
  }
  assert.equal(threw, true, 'Expected function to throw FeePolicyError');
}

describe('Fee Policy - Authoritative Constants & Domain Setup', () => {
  it('exposes correct immutable constants matching approved rules', () => {
    assert.equal(DIAMOND_TO_COIN_RATE, 10);
    assert.equal(WITHDRAWAL_BASE_COINS_PER_DIAMOND, 10);
    assert.equal(WITHDRAWAL_FEE_COINS_PER_DIAMOND, 1);
    assert.equal(WITHDRAWAL_TOTAL_COINS_PER_DIAMOND, 11);
    assert.equal(SALES_TAX_DIVISOR, 20);
    assert.equal(MAX_SALES_TAX_CARRY, 19);
    assert.equal(LOTTERY_MAX_UNALLOCATED_POT, 100);
    assert.equal(LOTTERY_TICKET_PRICE_COINS, 5);
    assert.equal(LOTTERY_MIN_TICKETS_PER_PURCHASE, 1);
    assert.equal(LOTTERY_MAX_TICKETS_PER_PURCHASE, 5);
    assert.equal(LOTTERY_MAX_TICKETS_PER_ACCOUNT, 5);

    assert.equal(STALL_TIER_NONE, 0);
    assert.equal(STALL_TIER_STARTER, 5);
    assert.equal(STALL_TIER_INTERMEDIATE, 10);
    assert.equal(STALL_TIER_MAX, 20);

    assert.equal(STALL_OPENING_COST_COINS, 10);
    assert.equal(STALL_UPGRADE_10_COST_COINS, 10);
    assert.equal(STALL_UPGRADE_20_COST_COINS, 20);
    assert.equal(STALL_TOTAL_CUMULATIVE_COST_COINS, 40);

    assert.equal(REQUEST_CAPACITY_STARTER, 1);
    assert.equal(REQUEST_CAPACITY_MAX, 5);
    assert.equal(REQUEST_UPGRADE_COST_COINS, 10);
    assert.equal(FULL_CAPACITY_CUMULATIVE_COST_COINS, 50);

    assert.deepEqual(VALID_STALL_TIERS, [0, 5, 10, 20]);
    assert.deepEqual(VALID_REQUEST_CAPACITIES, [1, 5]);
    assert.ok(Object.isFrozen(VALID_STALL_TIERS));
    assert.ok(Object.isFrozen(VALID_REQUEST_CAPACITIES));
  });

  it('validates tier and capacity guards and assertions', () => {
    assert.equal(isStallListingTier(STALL_TIER_NONE), true);
    assert.equal(isStallListingTier(STALL_TIER_STARTER), true);
    assert.equal(isStallListingTier(STALL_TIER_INTERMEDIATE), true);
    assert.equal(isStallListingTier(STALL_TIER_MAX), true);
    assert.equal(isStallListingTier(15), false);
    assert.equal(isStallListingTier(-1), false);
    assert.equal(isStallListingTier('5'), false);

    assertStallListingTier(STALL_TIER_NONE);
    assertStallListingTier(STALL_TIER_STARTER);
    assertStallListingTier(STALL_TIER_INTERMEDIATE);
    assertStallListingTier(STALL_TIER_MAX);
    expectPolicyError(() => assertStallListingTier(15), 'INVALID_STALL_TIER');

    assert.equal(isRequestCapacity(REQUEST_CAPACITY_STARTER), true);
    assert.equal(isRequestCapacity(REQUEST_CAPACITY_MAX), true);
    assert.equal(isRequestCapacity(0), false);
    assert.equal(isRequestCapacity(10), false);
    assert.equal(isRequestCapacity('1'), false);

    assertRequestCapacity(REQUEST_CAPACITY_STARTER);
    assertRequestCapacity(REQUEST_CAPACITY_MAX);
    expectPolicyError(() => assertRequestCapacity(10), 'INVALID_REQUEST_CAPACITY');
  });
});

describe('Fee Policy - Safe Integer & Delta Validators', () => {
  it('accepts safe non-negative integers', () => {
    assertSafeInteger(0, 'test');
    assertSafeInteger(1, 'test');
    assertSafeInteger(100, 'test');
    assertSafeInteger(Number.MAX_SAFE_INTEGER, 'test');
  });

  it('rejects invalid, negative, fractional, or non-number inputs', () => {
    const invalidInputs: unknown[] = [
      -1,
      -100,
      1.5,
      0.1,
      NaN,
      Infinity,
      -Infinity,
      '0',
      '10',
      true,
      false,
      null,
      undefined,
      {},
      [],
      Number.MAX_SAFE_INTEGER + 1,
    ];

    for (const val of invalidInputs) {
      expectPolicyError(() => assertSafeInteger(val, 'val'));
    }
  });

  it('validates safe integer deltas (including negative and positive)', () => {
    assertSafeDelta(0, 'delta');
    assertSafeDelta(-11, 'delta');
    assertSafeDelta(10, 'delta');
    assertSafeDelta(-Number.MAX_SAFE_INTEGER, 'delta');
    assertSafeDelta(Number.MAX_SAFE_INTEGER, 'delta');

    expectPolicyError(() => assertSafeDelta(1.5, 'delta'), 'INVALID_DELTA');
    expectPolicyError(() => assertSafeDelta(NaN, 'delta'), 'INVALID_DELTA');
    expectPolicyError(() => assertSafeDelta(Infinity, 'delta'), 'INVALID_DELTA');
    expectPolicyError(() => assertSafeDelta('5', 'delta'), 'INVALID_DELTA');
  });

  it('enforces exact delta max safe guard and rejects undefined/unsafe intermediates', () => {
    // Exact delta boundaries at safe integer limits
    assertSafeDelta(Number.MAX_SAFE_INTEGER, 'delta');
    assertSafeDelta(-Number.MAX_SAFE_INTEGER, 'delta');

    // Rejects undefined, null, non-safe integers beyond MAX_SAFE_INTEGER
    expectPolicyError(() => assertSafeDelta(undefined as any, 'delta'), 'INVALID_DELTA');
    expectPolicyError(() => assertSafeDelta(null as any, 'delta'), 'INVALID_DELTA');
    expectPolicyError(() => assertSafeDelta(Number.MAX_SAFE_INTEGER + 1, 'delta'), 'INVALID_DELTA');
    expectPolicyError(() => assertSafeDelta(-Number.MAX_SAFE_INTEGER - 1, 'delta'), 'INVALID_DELTA');
    expectPolicyError(() => assertSafeDelta(-Infinity, 'delta'), 'INVALID_DELTA');

    // Conservation assertion guards against undefined or unsafe intermediate deltas
    expectPolicyError(
      () =>
        assertMonetaryConservation({
          deltaC: undefined as any,
          deltaJ: 0,
          deltaL: 0,
          deltaB: 0,
          deltaR: 0,
        }),
      'INVALID_DELTA'
    );
    expectPolicyError(
      () =>
        assertMonetaryConservation({
          deltaC: 0,
          deltaJ: undefined as any,
          deltaL: 0,
          deltaB: 0,
          deltaR: 0,
        }),
      'INVALID_DELTA'
    );
    expectPolicyError(
      () =>
        assertMonetaryConservation({
          deltaC: 0,
          deltaJ: 0,
          deltaL: undefined as any,
          deltaB: 0,
          deltaR: 0,
        }),
      'INVALID_DELTA'
    );
    expectPolicyError(
      () =>
        assertMonetaryConservation({
          deltaC: 0,
          deltaJ: 0,
          deltaL: 0,
          deltaB: undefined as any,
          deltaR: 0,
        }),
      'INVALID_DELTA'
    );
    expectPolicyError(
      () =>
        assertMonetaryConservation({
          deltaC: 0,
          deltaJ: 0,
          deltaL: 0,
          deltaB: 0,
          deltaR: undefined as any,
        }),
      'INVALID_DELTA'
    );
    expectPolicyError(
      () =>
        assertMonetaryConservation({
          deltaC: Number.MAX_SAFE_INTEGER + 1,
          deltaJ: 0,
          deltaL: 0,
          deltaB: 0,
          deltaR: 0,
        }),
      'INVALID_DELTA'
    );
  });

  it('enforces macro-monetary conservation: delta(C + J + L + B) === 10 * delta(R)', () => {
    // Valid balanced deltas
    assertMonetaryConservation({
      deltaC: 10,
      deltaJ: 0,
      deltaL: 0,
      deltaB: 0,
      deltaR: 1,
    });
    assertMonetaryConservation({
      deltaC: -11,
      deltaJ: 0,
      deltaL: 1,
      deltaB: 0,
      deltaR: -1,
    });
    assertMonetaryConservation({
      deltaC: -5,
      deltaJ: 0,
      deltaL: 0,
      deltaB: 5,
      deltaR: 0,
    });

    // Unbalanced deltas throw CONSERVATION_VIOLATION
    expectPolicyError(
      () =>
        assertMonetaryConservation({
          deltaC: 10,
          deltaJ: 0,
          deltaL: 0,
          deltaB: 0,
          deltaR: 0, // Should be 1
        }),
      'CONSERVATION_VIOLATION'
    );
  });
});

describe('Fee Policy - Deposit Calculations (10 coins/diamond)', () => {
  it('calculates pure diamond deposits and preserves conservation', () => {
    const testCases = [
      { diamonds: 0, expectedCoins: 0 },
      { diamonds: 1, expectedCoins: 10 },
      { diamonds: 5, expectedCoins: 50 },
      { diamonds: 64, expectedCoins: 640 },
      { diamonds: 1000, expectedCoins: 10000 },
    ];

    for (const { diamonds, expectedCoins } of testCases) {
      const res = calculateDeposit(diamonds);
      assert.equal(res.diamondCount, diamonds);
      assert.equal(res.coinsCredited, expectedCoins);
      assert.deepEqual(res.deltas, {
        deltaC: expectedCoins,
        deltaJ: 0,
        deltaL: 0,
        deltaB: 0,
        deltaR: diamonds,
      });
      assert.equal(res.deltas.deltaC + res.deltas.deltaJ + res.deltas.deltaL + res.deltas.deltaB, 10 * res.deltas.deltaR);
      assert.ok(Object.isFrozen(res));
      assert.ok(Object.isFrozen(res.deltas));
    }
  });

  it('rejects invalid, negative, or overflow deposit amounts', () => {
    expectPolicyError(() => calculateDeposit(-1), 'NEGATIVE_AMOUNT');
    expectPolicyError(() => calculateDeposit(1.5), 'UNSAFE_INTEGER');
    expectPolicyError(() => calculateDeposit(NaN), 'INVALID_INTEGER');
    expectPolicyError(() => calculateDeposit(Infinity), 'INVALID_INTEGER');
    // Overflow check
    expectPolicyError(() => calculateDeposit(Number.MAX_SAFE_INTEGER), 'UNSAFE_INTEGER');
  });
});

describe('Fee Policy - Cashout Floor & Withdrawal Calculations', () => {
  it('computes max withdrawal cashout floor: floor(available / 11)', () => {
    const floorCases = [
      { available: 0, expectedMax: 0, base: 0, fee: 0, total: 0, rem: 0 },
      { available: 10, expectedMax: 0, base: 0, fee: 0, total: 0, rem: 10 },
      { available: 11, expectedMax: 1, base: 10, fee: 1, total: 11, rem: 0 },
      { available: 21, expectedMax: 1, base: 10, fee: 1, total: 11, rem: 10 },
      { available: 22, expectedMax: 2, base: 20, fee: 2, total: 22, rem: 0 },
      { available: 25, expectedMax: 2, base: 20, fee: 2, total: 22, rem: 3 },
      { available: 110, expectedMax: 10, base: 100, fee: 10, total: 110, rem: 0 },
      { available: 115, expectedMax: 10, base: 100, fee: 10, total: 110, rem: 5 },
    ];

    for (const tc of floorCases) {
      const res = calculateMaxWithdrawal(tc.available);
      assert.equal(res.availableCoins, tc.available);
      assert.equal(res.maxDiamonds, tc.expectedMax);
      assert.equal(res.baseCoinsDebited, tc.base);
      assert.equal(res.feeCoins, tc.fee);
      assert.equal(res.totalCoinsDebited, tc.total);
      assert.equal(res.remainderCoins, tc.rem);
      assert.ok(Object.isFrozen(res));
    }
  });

  it('calculates withdrawal with fee routing and strict conservation', () => {
    // Case 1: D=1 diamond, pot Q=0 (room 100 -> all 1 coin fee funds pot)
    const res1 = calculateWithdrawal(1, 0, 11);
    assert.equal(res1.diamondCount, 1);
    assert.equal(res1.baseCoinsDebited, 10);
    assert.equal(res1.feeCoins, 1);
    assert.equal(res1.totalCoinsDebited, 11);
    assert.equal(res1.fundedCoins, 1);
    assert.equal(res1.burnedCoins, 0);
    assert.equal(res1.nextUnallocatedPot, 1);
    assert.deepEqual(res1.deltas, {
      deltaC: -11,
      deltaJ: 0,
      deltaL: 1,
      deltaB: 0,
      deltaR: -1,
    });
    assert.equal(res1.deltas.deltaC + res1.deltas.deltaL + res1.deltas.deltaB, 10 * res1.deltas.deltaR);

    // Case 2: D=5 diamonds, pot Q=98 (room 2 -> 2 funds pot, 3 burns)
    const res2 = calculateWithdrawal(5, 98, 100);
    assert.equal(res2.diamondCount, 5);
    assert.equal(res2.baseCoinsDebited, 50);
    assert.equal(res2.feeCoins, 5);
    assert.equal(res2.totalCoinsDebited, 55);
    assert.equal(res2.fundedCoins, 2);
    assert.equal(res2.burnedCoins, 3);
    assert.equal(res2.nextUnallocatedPot, 100);
    assert.deepEqual(res2.deltas, {
      deltaC: -55,
      deltaJ: 0,
      deltaL: 2,
      deltaB: 3,
      deltaR: -5,
    });
    assert.equal(res2.deltas.deltaC + res2.deltas.deltaL + res2.deltas.deltaB, 10 * res2.deltas.deltaR);

    // Case 3: D=10 diamonds, pot Q=100 (room 0 -> all 10 coins fee burn)
    const res3 = calculateWithdrawal(10, 100);
    assert.equal(res3.fundedCoins, 0);
    assert.equal(res3.burnedCoins, 10);
    assert.equal(res3.nextUnallocatedPot, 100);
    assert.deepEqual(res3.deltas, {
      deltaC: -110,
      deltaJ: 0,
      deltaL: 0,
      deltaB: 10,
      deltaR: -10,
    });
    assert.equal(res3.deltas.deltaC + res3.deltas.deltaL + res3.deltas.deltaB, 10 * res3.deltas.deltaR);
  });

  it('rejects withdrawal if available coins are insufficient', () => {
    // 2 diamonds require 22 coins; player has 21
    expectPolicyError(() => calculateWithdrawal(2, 0, 21), 'INSUFFICIENT_FUNDS');
  });

  it('rejects invalid withdrawal inputs', () => {
    expectPolicyError(() => calculateWithdrawal(-1, 0), 'NEGATIVE_AMOUNT');
    expectPolicyError(() => calculateWithdrawal(1.5, 0), 'UNSAFE_INTEGER');
    expectPolicyError(() => calculateWithdrawal(1, -1), 'NEGATIVE_AMOUNT');
    expectPolicyError(() => calculateWithdrawal(1, 101), 'INVALID_POT');
  });

  it('clarifies maxWithdrawal is available-budget ceiling; gateway must check recorded R, native capacity, readiness', () => {
    // calculateMaxWithdrawal computes player cashout ceiling floor(available / 11) purely from coin balance.
    // The gateway must check recorded reserve R (bankReserveDiamonds), native capacity, and dispenser readiness;
    // there is no new physical bank vault requirement.
    const budget1 = calculateMaxWithdrawal(22);
    assert.equal(budget1.maxDiamonds, 2);
    assert.equal(budget1.totalCoinsDebited, 22);

    const budget2 = calculateMaxWithdrawal(109);
    assert.equal(budget2.maxDiamonds, 9);
    assert.equal(budget2.totalCoinsDebited, 99);
    assert.equal(budget2.remainderCoins, 10);
  });

  it('proves withdrawal top-level deltas include fee and must NOT be routed or debited again', () => {
    const res = calculateWithdrawal(2, 50, 22);
    // withdraw top-level deltas include fee; do NOT route or debit again
    assert.equal(res.diamondCount, 2);
    assert.equal(res.baseCoinsDebited, 20);
    assert.equal(res.feeCoins, 2);
    assert.equal(res.totalCoinsDebited, 22);
    assert.equal(res.deltas.deltaC, -22); // Top-level deltaC (-22) already includes base (20) + fee (2).
    assert.equal(res.deltas.deltaL + res.deltas.deltaB, res.feeCoins); // Fee already routed.
    // Callers must not debit feeCoins again or submit an extra routing for the fee.
  });
});

describe('Fee Policy - Non-Ticket Fee Routing against Pot Q (0..100)', () => {
  it('correctly splits fees between unallocated pot headroom and burn', () => {
    // Doc example: Q=98, F=5 -> 2 lottery / 3 burn
    const r1 = routeNonTicketFee(5, 98, 'withdrawal');
    assert.equal(r1.grossFee, 5);
    assert.equal(r1.fundedCoins, 2);
    assert.equal(r1.burnedCoins, 3);
    assert.equal(r1.nextUnallocatedPot, 100);
    assert.equal(r1.feeSource, 'withdrawal');

    // Pot empty Q=0, F=50 -> 50 fund / 0 burn
    const r2 = routeNonTicketFee(50, 0, 'marketTax');
    assert.equal(r2.fundedCoins, 50);
    assert.equal(r2.burnedCoins, 0);
    assert.equal(r2.nextUnallocatedPot, 50);

    // Pot empty Q=0, F=150 -> 100 fund / 50 burn
    const r3 = routeNonTicketFee(150, 0, 'stallOpening');
    assert.equal(r3.fundedCoins, 100);
    assert.equal(r3.burnedCoins, 50);
    assert.equal(r3.nextUnallocatedPot, 100);

    // Pot full Q=100, F=20 -> 0 fund / 20 burn
    const r4 = routeNonTicketFee(20, 100, 'stallUpgrade');
    assert.equal(r4.fundedCoins, 0);
    assert.equal(r4.burnedCoins, 20);
    assert.equal(r4.nextUnallocatedPot, 100);

    // Zero fee F=0, Q=50 -> 0 fund / 0 burn
    const r5 = routeNonTicketFee(0, 50, 'requestUpgrade');
    assert.equal(r5.fundedCoins, 0);
    assert.equal(r5.burnedCoins, 0);
    assert.equal(r5.nextUnallocatedPot, 50);
  });

  it('densely checks pot Q from 0 to 100 with various fee amounts', () => {
    const testFees = [0, 1, 2, 5, 10, 20, 50, 99, 100, 150];
    for (let q = 0; q <= 100; q++) {
      for (const f of testFees) {
        const res = routeNonTicketFee(f, q, 'marketTax');
        const expectedFund = Math.min(f, 100 - q);
        const expectedBurn = f - expectedFund;
        assert.equal(res.fundedCoins, expectedFund);
        assert.equal(res.burnedCoins, expectedBurn);
        assert.equal(res.nextUnallocatedPot, q + expectedFund);
        assert.equal(res.deltas.deltaC, f === 0 ? 0 : -f);
        assert.equal(res.deltas.deltaL, expectedFund);
        assert.equal(res.deltas.deltaB, expectedBurn);
        assert.equal(res.deltas.deltaC + res.deltas.deltaL + res.deltas.deltaB, 0);
      }
    }
  });

  it('rejects invalid pot or fee source', () => {
    expectPolicyError(() => routeNonTicketFee(5, 101, 'marketTax'), 'INVALID_POT');
    expectPolicyError(() => routeNonTicketFee(5, -1, 'marketTax'), 'NEGATIVE_AMOUNT');
    expectPolicyError(() => routeNonTicketFee(-5, 50, 'marketTax'), 'NEGATIVE_AMOUNT');
    // 'ticket' is not a non-ticket fee
    expectPolicyError(() => routeNonTicketFee(5, 50, 'ticket' as any), 'INVALID_FEE_SOURCE');
  });
});

describe('Fee Policy - Exhaustive 5% Sales Tax with Per-Seller Carry 0..19', () => {
  it('exhaustively validates all carry values 0..19 across diverse prices', () => {
    const prices = [
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 19, 20, 21, 25, 39, 40, 41, 50, 99, 100, 105, 500, 9999,
    ];

    for (let carry = 0; carry <= MAX_SALES_TAX_CARRY; carry++) {
      for (const price of prices) {
        const expectedTax = Math.floor((price + carry) / 20);
        const expectedCarry = (price + carry) % 20;
        const expectedNet = price - expectedTax;

        const res = calculateSalesTax(price, carry, 50);

        assert.equal(res.grossPrice, price);
        assert.equal(res.initialCarry, carry);
        assert.equal(res.taxCoins, expectedTax);
        assert.equal(res.nextCarry, expectedCarry);
        assert.equal(res.netSellerCoins, expectedNet);
        assert.equal(res.taxCoins + res.netSellerCoins, price);

        // Verify monetary deltas
        assert.equal(res.deltas.deltaC, expectedTax === 0 ? 0 : -expectedTax);
        assert.equal(res.deltas.deltaL + res.deltas.deltaB, expectedTax);
        assert.equal(res.deltas.deltaC + res.deltas.deltaL + res.deltas.deltaB, 0);
        assert.ok(Object.isFrozen(res));
      }
    }
  });

  it('verifies exact four 5-coin sales from carry 0 collects exactly 1 tax coin', () => {
    let carry = 0;
    let totalTaxCollected = 0;
    let totalSellerProceeds = 0;

    // Sale 1
    const sale1 = calculateSalesTax(5, carry, 0);
    assert.equal(sale1.taxCoins, 0);
    assert.equal(sale1.nextCarry, 5);
    assert.equal(sale1.netSellerCoins, 5);
    totalTaxCollected += sale1.taxCoins;
    totalSellerProceeds += sale1.netSellerCoins;
    carry = sale1.nextCarry;

    // Sale 2
    const sale2 = calculateSalesTax(5, carry, 0);
    assert.equal(sale2.taxCoins, 0);
    assert.equal(sale2.nextCarry, 10);
    assert.equal(sale2.netSellerCoins, 5);
    totalTaxCollected += sale2.taxCoins;
    totalSellerProceeds += sale2.netSellerCoins;
    carry = sale2.nextCarry;

    // Sale 3
    const sale3 = calculateSalesTax(5, carry, 0);
    assert.equal(sale3.taxCoins, 0);
    assert.equal(sale3.nextCarry, 15);
    assert.equal(sale3.netSellerCoins, 5);
    totalTaxCollected += sale3.taxCoins;
    totalSellerProceeds += sale3.netSellerCoins;
    carry = sale3.nextCarry;

    // Sale 4
    const sale4 = calculateSalesTax(5, carry, 0);
    assert.equal(sale4.taxCoins, 1);
    assert.equal(sale4.nextCarry, 0);
    assert.equal(sale4.netSellerCoins, 4);
    totalTaxCollected += sale4.taxCoins;
    totalSellerProceeds += sale4.netSellerCoins;
    carry = sale4.nextCarry;

    assert.equal(totalTaxCollected, 1);
    assert.equal(totalSellerProceeds, 19);
    assert.equal(totalTaxCollected + totalSellerProceeds, 20); // 4 * 5 = 20
    assert.equal(carry, 0);
  });

  it('verifies nineteen 1-coin sales collect 0 tax, 20th collects 1 tax', () => {
    let carry = 0;
    let totalTax = 0;

    for (let i = 1; i <= 19; i++) {
      const res = calculateSalesTax(1, carry, 0);
      assert.equal(res.taxCoins, 0);
      assert.equal(res.nextCarry, i);
      carry = res.nextCarry;
    }
    assert.equal(carry, 19);

    const sale20 = calculateSalesTax(1, carry, 0);
    assert.equal(sale20.taxCoins, 1);
    assert.equal(sale20.nextCarry, 0);
    totalTax += sale20.taxCoins;
    assert.equal(totalTax, 1);
  });

  it('prevents overflow on MAX_SAFE_INTEGER using quotient-remainder decomposition', () => {
    // grossPrice = Number.MAX_SAFE_INTEGER (9007199254740991)
    // carry = 19
    // Mathematical sum would be 9007199254741010 (> MAX_SAFE_INTEGER).
    // Quotient remainder decomposition must handle this safely without throwing.
    const maxSafe = Number.MAX_SAFE_INTEGER;
    for (let carry = 0; carry <= 19; carry++) {
      const res = calculateSalesTax(maxSafe, carry, 0);

      // Verify quotient remainder decomposition formula:
      const q = Math.floor(maxSafe / 20);
      const r = maxSafe % 20;
      const sumRem = r + carry;
      const expectedTax = q + Math.floor(sumRem / 20);
      const expectedCarry = sumRem % 20;
      const expectedNet = maxSafe - expectedTax;

      assert.equal(res.taxCoins, expectedTax);
      assert.equal(res.nextCarry, expectedCarry);
      assert.equal(res.netSellerCoins, expectedNet);
      assert.equal(res.taxCoins + res.netSellerCoins, maxSafe);
      assert.ok(Number.isSafeInteger(res.taxCoins));
      assert.ok(Number.isSafeInteger(res.netSellerCoins));
      assert.ok(res.taxCoins > 0);
      assert.ok(res.netSellerCoins > 0);
    }
  });

  it('rejects invalid carry or gross price', () => {
    expectPolicyError(() => calculateSalesTax(10, 20, 0), 'INVALID_CARRY');
    expectPolicyError(() => calculateSalesTax(10, -1, 0), 'NEGATIVE_AMOUNT');
    expectPolicyError(() => calculateSalesTax(-1, 0, 0), 'NEGATIVE_AMOUNT');
    expectPolicyError(() => calculateSalesTax(10.5, 0, 0), 'UNSAFE_INTEGER');
  });

  it('requires explicit pot for sales tax; omission or undefined/null throws INVALID_INTEGER', () => {
    // Missing pot at runtime must throw INVALID_INTEGER and not silently assume pot=0
    expectPolicyError(() => (calculateSalesTax as any)(100, 0), 'INVALID_INTEGER');
    expectPolicyError(() => calculateSalesTax(100, 0, undefined as any), 'INVALID_INTEGER');
    expectPolicyError(() => calculateSalesTax(100, 0, null as any), 'INVALID_INTEGER');
    expectPolicyError(() => calculateSalesTax(100, 0, '0' as any), 'INVALID_INTEGER');
    expectPolicyError(() => calculateSalesTax(100, 0, -1), 'NEGATIVE_AMOUNT');
    expectPolicyError(() => calculateSalesTax(100, 0, 101), 'INVALID_POT');
  });

  it('verifies pot routing regressions across full pot 100, 99 vs zero with exact macro deltaC assertion', () => {
    // Test price = 100, carry = 0 -> tax = 5, net = 95
    // 1. Pot = 0: 5 funded into pot, 0 burned, next pot = 5
    const resPot0 = calculateSalesTax(100, 0, 0);
    assert.equal(resPot0.taxCoins, 5);
    assert.equal(resPot0.fundedCoins, 5);
    assert.equal(resPot0.burnedCoins, 0);
    assert.equal(resPot0.nextUnallocatedPot, 5);

    // 2. Pot = 99: 1 funded into pot (fills to 100), 4 burned, next pot = 100
    const resPot99 = calculateSalesTax(100, 0, 99);
    assert.equal(resPot99.taxCoins, 5);
    assert.equal(resPot99.fundedCoins, 1);
    assert.equal(resPot99.burnedCoins, 4);
    assert.equal(resPot99.nextUnallocatedPot, 100);

    // 3. Pot = 100: 0 funded into pot, 5 burned, next pot = 100
    const resPot100 = calculateSalesTax(100, 0, 100);
    assert.equal(resPot100.taxCoins, 5);
    assert.equal(resPot100.fundedCoins, 0);
    assert.equal(resPot100.burnedCoins, 5);
    assert.equal(resPot100.nextUnallocatedPot, 100);

    // Exact macro deltaC only assertion and comment:
    // sale individual buyer -gross / seller +net, macro deltaC = -tax is NOT an additional account debit.
    // Buyer pays grossPrice (-100), seller receives netSellerCoins (+95); net circulating change is -5 (-taxCoins).
    assert.equal(resPot0.deltas.deltaC, -resPot0.taxCoins);
    assert.equal(resPot99.deltas.deltaC, -resPot99.taxCoins);
    assert.equal(resPot100.deltas.deltaC, -resPot100.taxCoins);
  });
});

describe('Fee Policy - Lottery Ticket Purchases (ALL burn, zero L)', () => {
  it('calculates ticket purchases: 5 coins/ticket, all burned, zero to pot', () => {
    for (let k = 1; k <= 5; k++) {
      const cost = k * 5;
      const res = calculateTicketPurchase(k, 0, cost);

      assert.equal(res.ticketCount, k);
      assert.equal(res.currentAccountTickets, 0);
      assert.equal(res.newAccountTickets, k);
      assert.equal(res.totalCostCoins, cost);
      assert.equal(res.fundedCoins, 0); // ZERO to pot!
      assert.equal(res.burnedCoins, cost); // ALL burned!

      assert.deepEqual(res.deltas, {
        deltaC: -cost,
        deltaJ: 0,
        deltaL: 0,
        deltaB: cost,
        deltaR: 0,
      });
      assert.equal(res.deltas.deltaC + res.deltas.deltaB, 0);
      assert.ok(Object.isFrozen(res));
    }
  });

  it('enforces 5-ticket cap per account per round', () => {
    // Current has 3, buying 2 -> OK (total 5)
    const res = calculateTicketPurchase(2, 3);
    assert.equal(res.newAccountTickets, 5);

    // Current has 3, buying 3 -> fails (total 6 > 5)
    expectPolicyError(() => calculateTicketPurchase(3, 3), 'TICKET_LIMIT_EXCEEDED');

    // Current already has 5, buying 1 -> fails
    expectPolicyError(() => calculateTicketPurchase(1, 5), 'TICKET_LIMIT_EXCEEDED');

    // Current has 6 (corrupted/invalid state) -> fails
    expectPolicyError(() => calculateTicketPurchase(1, 6), 'TICKET_LIMIT_EXCEEDED');
  });

  it('validates ticket purchase quantity bounds (1..5)', () => {
    expectPolicyError(() => calculateTicketPurchase(0, 0), 'TICKET_COUNT_OUT_OF_RANGE');
    expectPolicyError(() => calculateTicketPurchase(-1, 0), 'NEGATIVE_AMOUNT');
    expectPolicyError(() => calculateTicketPurchase(6, 0), 'TICKET_COUNT_OUT_OF_RANGE');
    expectPolicyError(() => calculateTicketPurchase(1.5, 0), 'UNSAFE_INTEGER');
    expectPolicyError(() => calculateTicketPurchase(NaN, 0), 'INVALID_INTEGER');
  });

  it('checks available coins for ticket purchases', () => {
    // 5 tickets cost 25 coins; available 24
    expectPolicyError(() => calculateTicketPurchase(5, 0, 24), 'INSUFFICIENT_FUNDS');

    // Exact funds: 25 available
    const exact = calculateTicketPurchase(5, 0, 25);
    assert.equal(exact.totalCostCoins, 25);
  });

  it('computes ticket purchase headroom correctly', () => {
    assert.equal(getTicketHeadroom(0), 5);
    assert.equal(getTicketHeadroom(1), 4);
    assert.equal(getTicketHeadroom(3), 2);
    assert.equal(getTicketHeadroom(5), 0);
    assert.equal(getTicketHeadroom(6), 0);
  });
});

describe('Fee Policy - Stall Listing Capacity Progression', () => {
  it('accepts only valid consecutive transitions: 0->5 (10c), 5->10 (10c), 10->20 (20c)', () => {
    // 0 -> 5
    const r1 = calculateStallUpgrade(0, 5, 0);
    assert.equal(r1.costCoins, 10);
    assert.equal(r1.feeSource, 'stallOpening');
    assert.equal(r1.fundedCoins, 10);
    assert.equal(r1.burnedCoins, 0);
    assert.equal(r1.nextUnallocatedPot, 10);
    assert.deepEqual(r1.deltas, { deltaC: -10, deltaJ: 0, deltaL: 10, deltaB: 0, deltaR: 0 });

    // 5 -> 10
    const r2 = calculateStallUpgrade(5, 10, 10);
    assert.equal(r2.costCoins, 10);
    assert.equal(r2.feeSource, 'stallUpgrade');
    assert.equal(r2.fundedCoins, 10);
    assert.equal(r2.burnedCoins, 0);
    assert.equal(r2.nextUnallocatedPot, 20);

    // 10 -> 20
    const r3 = calculateStallUpgrade(10, 20, 20);
    assert.equal(r3.costCoins, 20);
    assert.equal(r3.feeSource, 'stallUpgrade');
    assert.equal(r3.fundedCoins, 20);
    assert.equal(r3.burnedCoins, 0);
    assert.equal(r3.nextUnallocatedPot, 40);

    // Cumulative total check: 10 + 10 + 20 = 40
    assert.equal(r1.costCoins + r2.costCoins + r3.costCoins, STALL_TOTAL_CUMULATIVE_COST_COINS);
  });

  it('rejects invalid jumps, non-existent tiers (like 15), downgrades, and no-ops', () => {
    const invalidTransitions: [any, any][] = [
      [0, 10], // jump
      [0, 20], // jump
      [5, 20], // shortcut rejected
      [0, 15], // 15 doesn't exist
      [5, 15],
      [15, 20],
      [10, 5], // downgrade
      [20, 10], // downgrade
      [5, 0], // downgrade
      [0, 0], // no-op
      [5, 5], // no-op
      [10, 10], // no-op
      [20, 20], // no-op
      [20, 30], // invalid tier
      [-1, 5], // invalid tier
    ];

    for (const [from, to] of invalidTransitions) {
      expectPolicyError(() => calculateStallUpgrade(from, to, 0));
    }
  });

  it('checks available funds for stall upgrades', () => {
    expectPolicyError(() => calculateStallUpgrade(10, 20, 0, 19), 'INSUFFICIENT_FUNDS');
    const res = calculateStallUpgrade(10, 20, 0, 20);
    assert.equal(res.costCoins, 20);
  });

  it('provides correct next stall tier previews for Owner D', () => {
    assert.deepEqual(getNextStallTier(0), { nextTier: 5, costCoins: 10 });
    assert.deepEqual(getNextStallTier(5), { nextTier: 10, costCoins: 10 });
    assert.deepEqual(getNextStallTier(10), { nextTier: 20, costCoins: 20 });
    assert.equal(getNextStallTier(20), null);
  });
});

describe('Fee Policy - Stall Claim & Reclaim Pricing', () => {
  it('charges 10 coins for tier 0 (first opening) and sets effective tier to 5', () => {
    const res = calculateStallClaim(0, 0);
    assert.equal(res.currentTier, 0);
    assert.equal(res.effectiveTier, 5);
    assert.equal(res.isFirstOpening, true);
    assert.equal(res.costCoins, 10);
    assert.equal(res.fundedCoins, 10);
    assert.equal(res.burnedCoins, 0);
    assert.equal(res.nextUnallocatedPot, 10);
    assert.deepEqual(res.deltas, { deltaC: -10, deltaJ: 0, deltaL: 10, deltaB: 0, deltaR: 0 });
  });

  it('charges 0 coins for existing tier owners (5, 10, 20) reclaiming an available stall', () => {
    for (const tier of [5, 10, 20] as const) {
      const res = calculateStallClaim(tier, 50);
      assert.equal(res.currentTier, tier);
      assert.equal(res.effectiveTier, tier);
      assert.equal(res.isFirstOpening, false);
      assert.equal(res.costCoins, 0);
      assert.equal(res.fundedCoins, 0);
      assert.equal(res.burnedCoins, 0);
      assert.equal(res.nextUnallocatedPot, 50);
      assert.deepEqual(res.deltas, { deltaC: 0, deltaJ: 0, deltaL: 0, deltaB: 0, deltaR: 0 });
    }
  });

  it('rejects invalid tiers during stall claim', () => {
    expectPolicyError(() => calculateStallClaim(15 as any, 0), 'INVALID_STALL_TIER');
    expectPolicyError(() => calculateStallClaim(-1 as any, 0), 'INVALID_STALL_TIER');
  });
});

describe('Fee Policy - Special Requests Capacity Progression', () => {
  it('accepts only 1 -> 5 upgrade for 10 coins, routed to unallocated pot', () => {
    const res = calculateRequestUpgrade(1, 5, 0);
    assert.equal(res.currentCapacity, 1);
    assert.equal(res.targetCapacity, 5);
    assert.equal(res.costCoins, 10);
    assert.equal(res.feeSource, 'requestUpgrade');
    assert.equal(res.fundedCoins, 10);
    assert.equal(res.burnedCoins, 0);
    assert.equal(res.nextUnallocatedPot, 10);
    assert.deepEqual(res.deltas, { deltaC: -10, deltaJ: 0, deltaL: 10, deltaB: 0, deltaR: 0 });
  });

  it('rejects invalid request capacity transitions', () => {
    const invalid: [any, any][] = [
      [1, 1],
      [5, 5],
      [5, 1], // downgrade
      [0, 5], // starter is 1
      [1, 10], // max is 5
      [-1, 5],
    ];

    for (const [from, to] of invalid) {
      expectPolicyError(() => calculateRequestUpgrade(from, to, 0));
    }
  });

  it('checks available funds for Special Requests upgrade', () => {
    expectPolicyError(() => calculateRequestUpgrade(1, 5, 0, 9), 'INSUFFICIENT_FUNDS');
    const res = calculateRequestUpgrade(1, 5, 0, 10);
    assert.equal(res.costCoins, 10);
  });

  it('provides correct next request capacity preview for Owner D', () => {
    assert.deepEqual(getNextRequestCapacity(1), { nextCapacity: 5, costCoins: 10 });
    assert.equal(getNextRequestCapacity(5), null);
  });

  it('verifies cumulative combined capacity unlock is exactly 50 coins (5 diamonds)', () => {
    // Stall: 0->5 (10) + 5->10 (10) + 10->20 (20) = 40 coins
    // Special Requests: 1->5 (10) = 10 coins
    // Total = 50 coins = 5 diamonds at 10 coins/diamond
    assert.equal(STALL_TOTAL_CUMULATIVE_COST_COINS + REQUEST_UPGRADE_COST_COINS, FULL_CAPACITY_CUMULATIVE_COST_COINS);
    assert.equal(FULL_CAPACITY_CUMULATIVE_COST_COINS / DIAMOND_TO_COIN_RATE, 5);
  });
});

describe('Fee Policy - Comprehensive Type & Non-Integer Edge Cases', () => {
  it('strictly validates all inputs across all policy functions against non-number types', () => {
    const corruptInputs: unknown[] = [
      '10',
      true,
      false,
      null,
      undefined,
      [],
      {},
      () => {},
      NaN,
      Infinity,
      -Infinity,
      -5,
      2.5,
    ];

    for (const input of corruptInputs) {
      expectPolicyError(() => calculateDeposit(input as any));
      expectPolicyError(() => calculateMaxWithdrawal(input as any));
      expectPolicyError(() => calculateWithdrawal(input as any, 0));
      expectPolicyError(() => calculateWithdrawal(1, input as any));
      expectPolicyError(() => calculateSalesTax(input as any, 0, 0));
      expectPolicyError(() => calculateSalesTax(10, input as any, 0));
      expectPolicyError(() => calculateSalesTax(10, 0, input as any));
      expectPolicyError(() => calculateTicketPurchase(input as any, 0));
      expectPolicyError(() => calculateTicketPurchase(1, input as any));
      expectPolicyError(() => routeNonTicketFee(input as any, 0, 'marketTax'));
      expectPolicyError(() => routeNonTicketFee(10, input as any, 'marketTax'));
    }
  });

  it('ensures all returned objects are deeply frozen and immutable', () => {
    const dep = calculateDeposit(5);
    assert.ok(Object.isFrozen(dep));
    assert.ok(Object.isFrozen(dep.deltas));

    const withdr = calculateWithdrawal(2, 50);
    assert.ok(Object.isFrozen(withdr));
    assert.ok(Object.isFrozen(withdr.deltas));

    const tax = calculateSalesTax(100, 5, 20);
    assert.ok(Object.isFrozen(tax));
    assert.ok(Object.isFrozen(tax.deltas));

    const tkt = calculateTicketPurchase(2, 1);
    assert.ok(Object.isFrozen(tkt));
    assert.ok(Object.isFrozen(tkt.deltas));

    const upg = calculateStallUpgrade(0, 5, 0);
    assert.ok(Object.isFrozen(upg));
    assert.ok(Object.isFrozen(upg.deltas));

    const clm = calculateStallClaim(0, 0);
    assert.ok(Object.isFrozen(clm));
    assert.ok(Object.isFrozen(clm.deltas));

    const req = calculateRequestUpgrade(1, 5, 0);
    assert.ok(Object.isFrozen(req));
    assert.ok(Object.isFrozen(req.deltas));
  });
});

describe('Fee Policy - Monetary Conservation Invariant Regressions', () => {
  it('proves delta(C + J + L + B) === 10 * delta(R) across all financial operations', () => {
    // 1. Deposits
    for (let d = 0; d <= 100; d += 5) {
      const dep = calculateDeposit(d);
      assert.equal(
        dep.deltas.deltaC + dep.deltas.deltaJ + dep.deltas.deltaL + dep.deltas.deltaB,
        10 * dep.deltas.deltaR
      );
    }

    // 2. Withdrawals
    for (let d = 0; d <= 20; d += 2) {
      for (const q of [0, 50, 98, 99, 100]) {
        const w = calculateWithdrawal(d, q);
        assert.equal(
          w.deltas.deltaC + w.deltas.deltaJ + w.deltas.deltaL + w.deltas.deltaB,
          10 * w.deltas.deltaR
        );
      }
    }

    // 3. Ticket purchases
    for (let k = 1; k <= 5; k++) {
      const t = calculateTicketPurchase(k, 0);
      assert.equal(
        t.deltas.deltaC + t.deltas.deltaJ + t.deltas.deltaL + t.deltas.deltaB,
        10 * t.deltas.deltaR
      );
    }

    // 4. Stall upgrades and claim
    for (const q of [0, 50, 98, 100]) {
      const u1 = calculateStallUpgrade(0, 5, q);
      assert.equal(u1.deltas.deltaC + u1.deltas.deltaJ + u1.deltas.deltaL + u1.deltas.deltaB, 10 * u1.deltas.deltaR);

      const u2 = calculateStallUpgrade(5, 10, q);
      assert.equal(u2.deltas.deltaC + u2.deltas.deltaJ + u2.deltas.deltaL + u2.deltas.deltaB, 10 * u2.deltas.deltaR);

      const u3 = calculateStallUpgrade(10, 20, q);
      assert.equal(u3.deltas.deltaC + u3.deltas.deltaJ + u3.deltas.deltaL + u3.deltas.deltaB, 10 * u3.deltas.deltaR);

      const c0 = calculateStallClaim(0, q);
      assert.equal(c0.deltas.deltaC + c0.deltas.deltaJ + c0.deltas.deltaL + c0.deltas.deltaB, 10 * c0.deltas.deltaR);

      const c5 = calculateStallClaim(5, q);
      assert.equal(c5.deltas.deltaC + c5.deltas.deltaJ + c5.deltas.deltaL + c5.deltas.deltaB, 10 * c5.deltas.deltaR);
    }

    // 5. Special Requests upgrade
    for (const q of [0, 50, 98, 100]) {
      const r = calculateRequestUpgrade(1, 5, q);
      assert.equal(r.deltas.deltaC + r.deltas.deltaJ + r.deltas.deltaL + r.deltas.deltaB, 10 * r.deltas.deltaR);
    }

    // 6. Sales tax
    for (let c = 0; c <= 19; c += 3) {
      for (const p of [0, 1, 5, 20, 99, 100]) {
        for (const q of [0, 98, 100]) {
          const s = calculateSalesTax(p, c, q);
          assert.equal(
            s.deltas.deltaC + s.deltas.deltaJ + s.deltas.deltaL + s.deltas.deltaB,
            10 * s.deltas.deltaR
          );
        }
      }
    }
  });
});
