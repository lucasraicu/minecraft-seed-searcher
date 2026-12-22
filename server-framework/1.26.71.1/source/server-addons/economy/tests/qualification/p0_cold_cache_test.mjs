/**
 * P0 Mandatory Correctness Baseline Tests
 * Verifies logical cache hydration, cold/warm monetary consistency across
 * segmented accounts, jobs, and lottery claims crossing boundary ceilings.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { StorageGateway, assertMonetaryConservation } from '../../tools/qualification/cow/gateway.mjs';
import { MonotonicKeyAllocator } from '../../tools/qualification/cow/keys.mjs';
import { COW_CONSTANTS } from '../../tools/qualification/cow/constants.mjs';

class MockStoragePort {
  constructor() {
    this.shards = new Map();
  }
  loadShard(key) {
    return this.shards.has(key) ? this.shards.get(key) : null;
  }
  saveShard(key, value) {
    this.shards.set(key, value);
  }
  deleteShard(key) {
    this.shards.delete(key);
  }
}

test('P0.1: Cold and warm job escrow consistency reproduces and passes ARGON cases', async () => {
  // Case 1: actualHeld = 10, declaredHeld = 0 -> Must REJECT both cold and warm
  {
    const port = new MockStoragePort();
    const alloc = new MonotonicKeyAllocator();
    const gw = new StorageGateway(port, alloc);

    const largeJob = {
      jobId: 'job_seg_c1',
      status: 'ACTIVE',
      jobSlots: [
        { slotId: 1, status: 'FUNDED', escrowCoins: 10 },
        { slotId: 2, status: 'OPEN', escrowCoins: 0 },
      ],
      pad: 'x'.repeat(4500),
    };

    const initialCategories = {
      econ_acc: [{ accountId: 'acc_1', coins: 1000, pendingCoins: 0 }],
      econ_stl: [],
      econ_lot: [],
      econ_job: [largeJob],
      econ_sale: [],
      econ_op: [],
      econ_rec: [],
      econ_cfg: [],
      econ_lottery: [],
    };

    const totals = {
      reserveDiamonds: 100,
      withdrawalBurnCoins: 0,
      marketTaxBurnCoins: 0,
      ticketBurnCoins: 0,
      otherFeeBurnCoins: 0,
      jobHeldCoins: 0, // Declaring 0 when actual is 10
      lotteryPotCoins: 0,
      lotteryReservedCoins: 0,
      lotteryClaimsCoins: 0,
      marketTaxSplitBit: 0,
    };

    await gw.initFreshChunked(1, initialCategories, totals);

    // Cold check MUST reject
    assert.throws(
      () => gw.assertConservation('cold_c1'),
      /MONETARY_CONSERVATION_ERROR: Job escrow mismatch/
    );

    // Hydrate explicitly
    gw.getRecord('econ_job', 'job_seg_c1');

    // Warm check MUST ALSO reject with exact same mismatch
    assert.throws(
      () => gw.assertConservation('warm_c1'),
      /MONETARY_CONSERVATION_ERROR: Job escrow mismatch/
    );
  }

  // Case 2: actualHeld = 10, declaredHeld = 10 -> Must ACCEPT both cold and warm
  {
    const port = new MockStoragePort();
    const alloc = new MonotonicKeyAllocator();
    const gw = new StorageGateway(port, alloc);

    const largeJob = {
      jobId: 'job_seg_c2',
      status: 'ACTIVE',
      jobSlots: [
        { slotId: 1, status: 'FUNDED', escrowCoins: 10 },
        { slotId: 2, status: 'OPEN', escrowCoins: 0 },
      ],
      pad: 'y'.repeat(4500),
    };

    const initialCategories = {
      econ_acc: [{ accountId: 'acc_1', coins: 1000, pendingCoins: 0 }],
      econ_stl: [],
      econ_lot: [],
      econ_job: [largeJob],
      econ_sale: [],
      econ_op: [],
      econ_rec: [],
      econ_cfg: [],
      econ_lottery: [],
    };

    // 1000 (C) + 10 (J) = 1010 = 10 * 101 (R)
    const totals = {
      reserveDiamonds: 101,
      withdrawalBurnCoins: 0,
      marketTaxBurnCoins: 0,
      ticketBurnCoins: 0,
      otherFeeBurnCoins: 0,
      jobHeldCoins: 10,
      lotteryPotCoins: 0,
      lotteryReservedCoins: 0,
      lotteryClaimsCoins: 0,
      marketTaxSplitBit: 0,
    };

    await gw.initFreshChunked(1, initialCategories, totals);

    // Cold check MUST accept
    const coldTotals = gw.assertConservation('cold_c2');
    assert.equal(coldTotals.J, 10);
    assert.equal(coldTotals.C, 1000);

    // Hydrate explicitly
    gw.getRecord('econ_job', 'job_seg_c2');

    // Warm check MUST accept and be identical
    const warmTotals = gw.assertConservation('warm_c2');
    assert.deepEqual(coldTotals, warmTotals);
  }
});

test('P0.1: Segmented accounts (>4KiB) include coins + pendingCoins cold and warm', async () => {
  const port = new MockStoragePort();
  const alloc = new MonotonicKeyAllocator();
  const gw = new StorageGateway(port, alloc);

  const largeAcc = {
    accountId: 'acc_segmented',
    coins: 450,
    pendingCoins: 50,
    metadataPad: 'z'.repeat(5000), // Exceeds 4 KiB segment ceiling
  };

  const initialCategories = {
    econ_acc: [largeAcc],
    econ_stl: [],
    econ_lot: [],
    econ_job: [],
    econ_sale: [],
    econ_op: [],
    econ_rec: [],
    econ_cfg: [],
    econ_lottery: [],
  };

  // 450 + 50 = 500 = 10 * 50
  const totals = {
    reserveDiamonds: 50,
    withdrawalBurnCoins: 0,
    marketTaxBurnCoins: 0,
    ticketBurnCoins: 0,
    otherFeeBurnCoins: 0,
    jobHeldCoins: 0,
    lotteryPotCoins: 0,
    lotteryReservedCoins: 0,
    lotteryClaimsCoins: 0,
    marketTaxSplitBit: 0,
  };

  await gw.initFreshChunked(1, initialCategories, totals);

  // Cold conservation
  const cold = gw.assertConservation('cold_segmented_acc');
  assert.equal(cold.C, 500);

  // Warm conservation
  gw.getRecord('econ_acc', 'acc_segmented');
  const warm = gw.assertConservation('warm_segmented_acc');
  assert.equal(warm.C, 500);
  assert.deepEqual(cold, warm);
});

test('P0.1: Segmented lottery claim and active round (>4KiB) include liabilities cold and warm', async () => {
  const port = new MockStoragePort();
  const alloc = new MonotonicKeyAllocator();
  const gw = new StorageGateway(port, alloc);

  const largeClaim = {
    claimId: 'claim_segmented',
    type: 'WINNER_CLAIM',
    status: 'PROTECTED',
    prizeCoins: 100,
    claimPad: 'w'.repeat(4800),
  };

  const initialCategories = {
    econ_acc: [{ accountId: 'acc_1', coins: 900, pendingCoins: 0 }],
    econ_stl: [],
    econ_lot: [],
    econ_job: [],
    econ_sale: [],
    econ_op: [],
    econ_rec: [],
    econ_cfg: [],
    econ_lottery: [largeClaim],
  };

  // 900 (C) + 100 (L) = 1000 = 10 * 100 (R)
  const totals = {
    reserveDiamonds: 100,
    withdrawalBurnCoins: 0,
    marketTaxBurnCoins: 0,
    ticketBurnCoins: 0,
    otherFeeBurnCoins: 0,
    jobHeldCoins: 0,
    lotteryPotCoins: 0,
    lotteryReservedCoins: 0,
    lotteryClaimsCoins: 100,
    marketTaxSplitBit: 0,
  };

  await gw.initFreshChunked(1, initialCategories, totals);

  // Cold
  const cold = gw.assertConservation('cold_lottery');
  assert.equal(cold.L, 100);

  // Warm
  gw.getRecord('econ_lottery', 'claim_segmented');
  const warm = gw.assertConservation('warm_lottery');
  assert.equal(warm.L, 100);
  assert.deepEqual(cold, warm);
});
