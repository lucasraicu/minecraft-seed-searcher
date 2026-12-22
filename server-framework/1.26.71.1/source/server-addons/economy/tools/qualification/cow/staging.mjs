/**
 * Central Bank & Player Economy - Tick-Metered Fixture Staging
 * Stages the full qualification envelope across ticks OUTSIDE measured transactions.
 * Bounded batches prevent Minecraft Script Engine watchdog timeouts (< 10000ms).
 * Fixed full envelope: 20 stalls / 3240 buffer slots + 1080 job slots,
 * 1000 lifecycles, 1000 ops, 1000 recoveries, 1280 tickets, 128 claims, 50 history.
 * Guarantees zero chest overflow (<= 54 job slots per stall) and legitimate balanced funds
 * without arbitrary burn pad.
 */

import {
  COW_CONSTANTS,
  PERSISTENCE_CEILINGS,
  computeChecksum,
  utf8ByteLength,
} from './constants.mjs';
import { StorageGateway } from './gateway.mjs';

function mulberry32(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Stages the complete standardized qualification envelope in metered tick batches.
 * Yields ticks using the provided sleepFn so no single tick exceeds watchdog limits.
 *
 * @param {StorageGateway} gateway
 * @param {number} population
 * @param {object} [options]
 * @param {(ticks: number) => Promise<void>} [options.sleepTicks]
 * @param {(progress: object) => void} [options.onProgress]
 * @returns {Promise<{
 *   gateway: StorageGateway,
 *   population: number,
 *   elapsedMs: number,
 *   accountCount: number,
 *   stallCount: number,
 *   saleCount: number,
 *   jobCount: number,
 *   lotteryCount: number,
 *   totals: object
 * }>}
 */
export async function stageStagedEnvelope(gateway, population, options = {}) {
  const sleepFn = options.sleepTicks || (async () => {});
  const progressFn = options.onProgress || (() => {});
  const seed = options.seed ?? 1337;
  const rng = mulberry32(seed);

  const numAccounts = Math.min(population, PERSISTENCE_CEILINGS.MAX_ACCOUNTS);
  // Fixed full envelope: 20 stalls across all populations
  const numStalls = 20;
  const boundaryReceipts = population === 256;
  const numOps = 1000;
  const numRecoveries = 1000;
  const numLifecycles = 1000;

  const tStart = Date.now();
  progressFn({ event: 'staging_start', population, numAccounts, numStalls });

  const categories = {
    econ_acc: [],
    econ_stl: [],
    econ_lot: [],
    econ_rec: [],
    econ_op: [],
    econ_job: [],
    econ_tpl: [],
    econ_sale: [],
    econ_ret: [],
    econ_lottery: [],
  };

  // 1. Generate Accounts & detailed receipts in econ_sale (32 accounts per batch)
  const accountBatchSize = 32;
  let totalCirculation = 0;

  for (let start = 0; start < numAccounts; start += accountBatchSize) {
    const end = Math.min(start + accountBatchSize, numAccounts);
    for (let i = start; i < end; i++) {
      const accId = `acc_${i.toString().padStart(4, '0')}`;
      const receiptRing = [];
      // Legitimate balanced funds: each account deposited diamonds (1 diamond = 10 coins)
      // Every account coin balance is an exact multiple of 10
      const coins = 1000 + (i % 20) * 10;
      totalCirculation += coins;

      // Generate 20 detailed receipts (1024 bytes each if boundaryReceipts) in econ_sale
      for (let r = 0; r < PERSISTENCE_CEILINGS.MAX_RECEIPTS_PER_ACCOUNT; r++) {
        const saleId = `sal_${accId}_${r}`;
        receiptRing.push(saleId);

        const saleRecord = {
          saleId,
          opId: `op_sale_${i}_${r}`,
          lotId: `lot_${i % 20}_${r % 2}`,
          sellerAccountId: accId,
          buyerAccountId: `acc_${((i + 1) % numAccounts).toString().padStart(4, '0')}`,
          priceCoins: 25 + (r % 10),
          taxCoins: 1,
          lotteryShareCoins: 1,
          burnedShareCoins: 0,
          timestamp: 1700000000000 + i * 10000 + r * 100,
          payload: '',
        };

        if (boundaryReceipts) {
          const baseBytes = utf8ByteLength(JSON.stringify(saleRecord));
          const needed = PERSISTENCE_CEILINGS.MAX_RECEIPT_BYTES - baseBytes;
          const prefixStr = '§b★_';
          const prefixBytes = utf8ByteLength(prefixStr);
          const padLen = Math.max(0, needed - prefixBytes);
          saleRecord.payload = prefixStr + 'x'.repeat(padLen);
          const checkBytes = utf8ByteLength(JSON.stringify(saleRecord));
          if (checkBytes > PERSISTENCE_CEILINGS.MAX_RECEIPT_BYTES) {
            const over = checkBytes - PERSISTENCE_CEILINGS.MAX_RECEIPT_BYTES;
            saleRecord.payload = prefixStr + 'x'.repeat(Math.max(0, padLen - over));
          }
        } else {
          saleRecord.payload = `Receipt #${r} for account ${accId}: Town market item purchase.`;
        }

        categories.econ_sale.push(saleRecord);
      }

      // Compact Account Record with stable 20-receipt ring buffer
      const accountRecord = {
        accountId: accId,
        displayName: `§6Merchant_🦊_${accId}`,
        coins,
        pendingCoins: 0,
        lifetimeSalesCoins: 1200 + i * 20,
        salesTrackedSince: 1700000000000,
        revision: 1 + (i % 5),
        receiptRing,
        unreadSaleCount: 20,
        unreadTotalCoins: 480,
        unreadGrossCoins: 500,
        unreadTaxCoins: 20,
        assignedColumnId: i < 20 ? `col_${i.toString().padStart(2, '0')}` : null,
        createdAt: 1700000000000,
        updatedAt: 1700000000000 + i * 50,
      };

      categories.econ_acc.push(accountRecord);
    }

    progressFn({ event: 'staging_batch', category: 'econ_acc', loaded: end, total: numAccounts });
    await sleepFn(1);
  }

  // 2. Generate 20 Stalls (each with 162 buffer slots = 3,240 buffer slots total)
  for (let s = 0; s < numStalls; s++) {
    const stallId = `stall_${s.toString().padStart(3, '0')}`;
    const ownerId = categories.econ_acc[s % numAccounts].accountId;
    const bufferSlots = [];
    for (let b = 0; b < PERSISTENCE_CEILINGS.BUFFER_SLOTS_PER_STALL; b++) {
      bufferSlots.push({
        slotIndex: b,
        slotKey: `${stallId}_buf_${b}`,
        typeId: b % 2 === 0 ? 'minecraft:diamond' : 'minecraft:emerald',
        count: 1 + (b % 64),
        status: 'BUFFERED',
      });
    }

    const stallRecord = {
      stallId,
      ownerAccountId: ownerId,
      columnId: `col_${s.toString().padStart(2, '0')}`,
      displayName: `§aStall_${stallId}`,
      location: { dimension: 'overworld', x: 180 + s * 3, y: 64, z: 480 },
      status: 'ACTIVE',
      revision: 1,
      lotIds: [`lot_${s}_0`, `lot_${s}_1`],
      bufferSlots,
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    };
    categories.econ_stl.push(stallRecord);
  }
  progressFn({ event: 'staging_batch', category: 'econ_stl', count: categories.econ_stl.length });
  await sleepFn(1);

  // 3. Generate Lots (2 per stall = 40 lots total)
  for (let l = 0; l < numStalls * 2; l++) {
    const stallIdx = Math.floor(l / 2);
    const lotId = `lot_${stallIdx}_${l % 2}`;
    categories.econ_lot.push({
      lotId,
      stallId: categories.econ_stl[stallIdx].stallId,
      sellerAccountId: categories.econ_stl[stallIdx].ownerAccountId,
      priceCoins: 50 + l * 5,
      count: 16,
      escrowSlotKey: `esc_${lotId}`,
      itemPreview: { typeId: 'minecraft:iron_sword', amount: 1 },
      revision: 1,
      status: 'ACTIVE',
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    });
  }
  await sleepFn(1);

  // 4. Generate Jobs: 1,000 lifecycles distributed across 20 stalls.
  // Exactly 54 slots per stall max ceiling = 1,080 job slots total across all 20 stalls.
  // Each stall s gets 50 jobs:
  // Jobs 0..3 have 2 slots each (8 slots total, slotIndex 0..7).
  // Jobs 4..49 have 1 slot each (46 slots total, slotIndex 8..53).
  // Total slots per stall = 8 + 46 = 54 slots! Exactly PERSISTENCE_CEILINGS.MAX_JOB_SLOTS_PER_STALL!
  // Guaranteed zero chest overflow.
  const stallCurrentSlotIndex = new Array(numStalls).fill(0);
  const jobBatchSize = 100;
  let totalFundedJobEscrow = 0;

  for (let start = 0; start < numLifecycles; start += jobBatchSize) {
    const end = Math.min(start + jobBatchSize, numLifecycles);
    for (let j = start; j < end; j++) {
      const stallIdx = j % numStalls;
      const jobIdxInStall = Math.floor(j / numStalls);
      const stallId = categories.econ_stl[stallIdx].stallId;
      const jobId = `job_${j.toString().padStart(4, '0')}`;

      // 4 jobs per stall have 2 slots; remaining 46 have 1 slot
      const slotsCount = jobIdxInStall < 4 ? 2 : 1;
      const jobSlots = [];

      for (let sIdx = 0; sIdx < slotsCount; sIdx++) {
        const slotNumber = stallCurrentSlotIndex[stallIdx]++;
        if (slotNumber >= PERSISTENCE_CEILINGS.MAX_JOB_SLOTS_PER_STALL) {
          throw new Error(
            `STAGING_ERROR: Stall ${stallId} exceeded max job slots (${slotNumber} >= ${PERSISTENCE_CEILINGS.MAX_JOB_SLOTS_PER_STALL})`
          );
        }
        const escrow = 10;
        totalFundedJobEscrow += escrow;
        jobSlots.push({
          slotIndex: slotNumber,
          slotKey: `${stallId}_job_${slotNumber}`,
          escrowCoins: escrow,
          status: 'OPEN',
        });
      }

      categories.econ_job.push({
        jobId,
        posterAccountId: categories.econ_stl[stallIdx].ownerAccountId,
        stallId,
        bountyRewardCoins: 50,
        status: 'OPEN',
        jobSlots,
        createdAt: 1700000000000 + j * 500,
        updatedAt: 1700000000000 + j * 500,
      });
    }
    progressFn({ event: 'staging_batch', category: 'econ_job', loaded: end, total: numLifecycles });
    await sleepFn(1);
  }

  // Verify exactly 54 slots per stall across all 20 stalls (total 1080 slots)
  for (let s = 0; s < numStalls; s++) {
    if (stallCurrentSlotIndex[s] !== PERSISTENCE_CEILINGS.MAX_JOB_SLOTS_PER_STALL) {
      throw new Error(
        `STAGING_ERROR: Stall ${s} slot count mismatch: got ${stallCurrentSlotIndex[s]}, expected 54`
      );
    }
  }

  // 5. Restock templates (1 per stall = 20 total)
  for (let t = 0; t < numStalls; t++) {
    categories.econ_tpl.push({
      templateId: `tpl_${t}`,
      stallId: categories.econ_stl[t].stallId,
      targetTypeId: 'minecraft:golden_apple',
      bundleCount: 4,
      targetPriceCoins: 80,
      active: true,
    });
  }

  // 6. Return manifests (including large 162-slot manifest for segmentation verification)
  for (let rm = 0; rm < numStalls; rm++) {
    const isLarge = rm === 0;
    const items = [];
    const itemCount = isLarge ? 162 : 12;
    for (let it = 0; it < itemCount; it++) {
      items.push({
        slotIndex: it,
        typeId: it % 2 === 0 ? 'minecraft:diamond' : 'minecraft:emerald',
        count: 1 + (it % 64),
        tag: `§eManifest_Item_${it}_§aVerified`,
      });
    }
    categories.econ_ret.push({
      manifestId: `ret_${rm}`,
      stallId: categories.econ_stl[rm].stallId,
      sellerAccountId: categories.econ_stl[rm].ownerAccountId,
      itemCount,
      items,
      status: 'CLAIMED',
      createdAt: 1700000000000,
    });
  }
  await sleepFn(1);

  // 7. Recoveries (1,000 records)
  for (let rc = 0; rc < numRecoveries; rc++) {
    categories.econ_rec.push({
      recoveryId: `rec_${rc.toString().padStart(4, '0')}`,
      ownerAccountId: categories.econ_acc[rc % numAccounts].accountId,
      opId: `op_err_${rc}`,
      escrowSlotKey: `rec_slot_${rc}`,
      itemPreview: { typeId: 'minecraft:diamond_chestplate', amount: 1 },
      count: 1,
      reason: 'Physical delivery timeout quarantine',
      status: 'PENDING',
      createdAt: 1700000000000 + rc * 100,
    });
  }
  await sleepFn(1);

  // 8. Operations journal (1,000 records)
  for (let op = 0; op < numOps; op++) {
    categories.econ_op.push({
      opId: `op_${op.toString().padStart(4, '0')}`,
      type: 'BUY',
      status: 'COMMITTED',
      initiatorAccountId: categories.econ_acc[op % numAccounts].accountId,
      timestamp: 1700000000000 + op * 300,
      details: { lotId: `lot_${op % numStalls}_0`, price: 50 },
      affectedAccounts: [
        categories.econ_acc[op % numAccounts].accountId,
        categories.econ_stl[op % numStalls].ownerAccountId,
      ],
      beforeRevisions: {},
      afterRevisions: {},
      generation: 1,
    });
  }
  await sleepFn(1);

  // 9. Lottery: 1280 tickets (all burned), 128 protected claims, 50 history rounds
  categories.econ_lottery.push({
    type: 'ACTIVE_ROUND',
    roundId: 1,
    tier: 100,
    prizeCoins: 100,
    potCoins: 100, // Capped at 100
    reservedCoins: 0,
    status: 'OPEN',
    scheduleDate: '2026-10-25',
    drawTime: '22:00 America/Chicago',
    createdAt: 1700000000000,
  });

  // Dedicated round 2 for qualification ticket purchase/burn (starts with 0 tickets, open)
  categories.econ_lottery.push({
    type: 'ACTIVE_ROUND',
    roundId: 2,
    tier: 100,
    prizeCoins: 100,
    potCoins: 0,
    reservedCoins: 0,
    status: 'OPEN',
    scheduleDate: '2026-10-25',
    drawTime: '23:00 America/Chicago',
    createdAt: 1700000000000,
  });

  const totalTickets = PERSISTENCE_CEILINGS.LOTTERY_TICKETS_PER_ROUND; // exactly 1280 tickets
  for (let tk = 0; tk < totalTickets; tk++) {
    const accIdx = tk % numAccounts;
    categories.econ_lottery.push({
      type: 'TICKET_ENTRY',
      ticketId: `t_${tk.toString().padStart(4, '0')}`,
      accountId: categories.econ_acc[accIdx].accountId,
      roundId: 1,
      costCoins: 5,
      burned: true,
      purchasedAt: 1700000000000 + tk * 10,
    });
  }

  const numClaims = PERSISTENCE_CEILINGS.LOTTERY_PROTECTED_CLAIMS_CEILING; // exactly 128 claims
  for (let pc = 0; pc < numClaims; pc++) {
    categories.econ_lottery.push({
      type: 'WINNER_CLAIM',
      claimId: `clm_${pc.toString().padStart(3, '0')}`,
      roundId: 1,
      winnerAccountId: categories.econ_acc[pc % numAccounts].accountId,
      prizeCoins: 100,
      status: 'PROTECTED',
      createdAt: 1700000000000 + pc * 50,
    });
  }

  for (let lh = 0; lh < PERSISTENCE_CEILINGS.LOTTERY_HISTORY_CEILING; lh++) { // 50 history
    categories.econ_lottery.push({
      type: 'ROUND_HISTORY',
      roundId: 100 + lh,
      tier: 100,
      prizeCoins: 100,
      winnerAccountId: categories.econ_acc[lh % numAccounts].accountId,
      drawnAt: 1700000000000 - lh * 3600000,
    });
  }
  await sleepFn(1);

  // Monetary Conservation: C + J + L + B = 10R
  // Fully balanced without any fake pads:
  // J: 1080 funded slots * 10 coins = 10,800
  // L: pot(100) + claims(128 * 100 = 12,800) = 12,900
  // B: ticket burn(1280 * 5 = 6400) + withdrawal burn(150) + market tax burn(450) + otherFee(0) = 7,000
  // C: totalCirculation (each account has 1000 + (i%20)*10, so totalCirculation is an exact multiple of 10)
  // J + L + B = 10800 + 12900 + 7000 = 30,700 (exact multiple of 10!)
  // Total liabilities = C + 30,700 is naturally an exact multiple of 10!
  // R = Total liabilities / 10 is an exact integer diamond reserve! Zero arbitrary padding!
  const jobHeldCoins = totalFundedJobEscrow; // 10,800
  const lotteryPotCoins = 100;
  const lotteryClaimsCoins = numClaims * 100; // 12,800
  const lotteryReservedCoins = 0;
  const ticketBurnCoins = totalTickets * 5; // 6,400
  const withdrawalBurnCoins = 150;
  const marketTaxBurnCoins = 450;
  const otherFeeBurnCoins = 0;

  const totalBurn = ticketBurnCoins + withdrawalBurnCoins + marketTaxBurnCoins + otherFeeBurnCoins;
  const totalLiabilities = totalCirculation + jobHeldCoins + lotteryPotCoins + lotteryClaimsCoins + totalBurn;

  if (totalLiabilities % 10 !== 0) {
    throw new Error(`STAGING_ERROR: Construct failure: totalLiabilities ${totalLiabilities} not divisible by 10`);
  }
  const reserveDiamonds = totalLiabilities / 10;

  const totals = {
    reserveDiamonds,
    withdrawalBurnCoins,
    marketTaxBurnCoins,
    ticketBurnCoins,
    otherFeeBurnCoins,
    jobHeldCoins,
    lotteryPotCoins,
    lotteryReservedCoins,
    lotteryClaimsCoins,
    marketTaxSplitBit: 0,
  };

  progressFn({ event: 'staging_init_store_start' });
  const initResult = await gateway.initFreshChunked(1, categories, totals, {
    sleepTicks: sleepFn,
    onProgress: progressFn,
  });
  progressFn({ event: 'staging_init_store_end', rootKey: initResult.masterRoot.pageKey });

  const elapsedMs = Date.now() - tStart;
  progressFn({ event: 'staging_complete', elapsedMs, population });

  return {
    gateway,
    population,
    elapsedMs,
    accountCount: categories.econ_acc.length,
    stallCount: categories.econ_stl.length,
    saleCount: categories.econ_sale.length,
    jobCount: categories.econ_job.length,
    lotteryCount: categories.econ_lottery.length,
    totals,
  };
}
