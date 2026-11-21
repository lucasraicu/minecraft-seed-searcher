/**
 * Central Bank & Player Economy - COW Qualification Workflow Mutation Builders
 * Production-portable, reusable mutation builders for representative economic workflows.
 * Shared between Node qualification tests and native Bedrock qualification probe.
 *
 * Implements strict workload semantics:
 * 1. deposit: 5 diamonds -> 50 coins credit to accA, reserveDiamonds += 5
 * 2. withdraw: 2 diamonds -> 22 coins debit from accA (20 diamonds value + 2 coin fee routed to pot/burn)
 * 3. transfer: 30 coins from accA to accB
 * 4. buy_receipt_restock: 45 coins purchase, 20-receipt ring in accB, tax carry mod 20 routed to pot/burn
 * 5. job_delivery: 5 DISTINCT eligible funded jobs/slots each paid ONCE into worker pendingCoins (J -= 10, C += 10, 10R conserved)
 * 6. job_pickup: poster collects actual PAID delivery with NO money/J movement, manifest stocked once
 * 7. lottery_ticket_burn: uses separate round (round 2) strictly enforcing max 5 tickets/account/round, 5 coins burned
 * 8. draw_prize_claim: 5 DISTINCT saved protected claims credited AVAILABLE exactly once (clm_000..clm_004, winner coins += 100, L -= 100, C += 100)
 * 9. offline_credit: 25 coins debited from available coins, credited to recipient pendingCoins (C strictly conserved)
 * 10. return_162_manifest: large 162-slot segmented return manifest restock rewrite
 * 11. split_overflow_churn: 5 distinct templates staged to pressure B+ tree fanout and index node splits
 */

import { routeFee, calculateSalesTax } from './gateway.mjs';
import { appendReceiptToAccount } from './receipts.mjs';

export const WORKFLOW_NAMES = Object.freeze([
  'deposit',
  'withdraw',
  'transfer',
  'buy_receipt_restock',
  'job_delivery',
  'job_pickup',
  'lottery_ticket_burn',
  'draw_prize_claim',
  'offline_credit',
  'return_162_manifest',
  'split_overflow_churn',
]);

/**
 * Counts existing ticket entries for an account in a round across cache and active draft.
 * @param {import('./gateway.mjs').StorageGateway} gateway
 * @param {number} roundId
 * @param {string} accountId
 * @returns {number}
 */
export function getAccountTicketCount(gateway, roundId, accountId) {
  let count = 0;
  const seenKeys = new Set();
  const draftLotMap = gateway.activeDraft?.dirtyRecords?.get('econ_lottery');
  if (draftLotMap) {
    for (const [key, rec] of draftLotMap.entries()) {
      seenKeys.add(key);
      if (rec && rec.type === 'TICKET_ENTRY' && rec.roundId === roundId && rec.accountId === accountId) {
        count++;
      }
    }
  }
  const lotMap = gateway.cache.get('econ_lottery');
  if (lotMap) {
    for (const [key, rec] of lotMap.entries()) {
      if (seenKeys.has(key)) continue;
      if (rec && rec.type === 'TICKET_ENTRY' && rec.roundId === roundId && rec.accountId === accountId) {
        count++;
      }
    }
  }
  return count;
}

/**
 * Stages representative dirty mutations for the INTENT commit phase.
 * @param {import('./gateway.mjs').StorageGateway} gateway
 * @param {string} wfName
 * @param {{
 *   pop: number,
 *   sampleIndex: number,
 *   genIntent: number,
 *   genFinal: number,
 *   timestamp: number,
 *   accAId?: string,
 *   accBId?: string
 * }} ctx
 * @returns {string} Intent journal payload
 */
export function buildWorkflowIntent(gateway, wfName, ctx) {
  const pop = ctx.pop;
  const s = ctx.sampleIndex;
  const genIntent = ctx.genIntent;
  const timestamp = ctx.timestamp;
  const accAId = ctx.accAId || 'acc_0000';
  const accBId = ctx.accBId || `acc_${Math.min(pop - 1, 1).toString().padStart(4, '0')}`;

  let intentJournalPayload = '';

  if (wfName === 'deposit') {
    const opId = `op_dep_${pop}_${s}`;
    gateway.stageIntentRecord('econ_op', opId, {
      opId,
      type: 'DEPOSIT',
      status: 'INTENT',
      accountId: accAId,
      diamonds: 5,
      coinsCredit: 50,
      timestamp,
    });
    intentJournalPayload = JSON.stringify({ type: 'INTENT', op: 'DEPOSIT', gen: genIntent, acc: accAId });
  } else if (wfName === 'withdraw') {
    const opId = `op_wdr_${pop}_${s}`;
    const currentTotals = gateway.getTotals();
    const { fundCoins, burnCoins } = routeFee(2, currentTotals.lotteryPotCoins);
    gateway.stageIntentRecord('econ_op', opId, {
      opId,
      type: 'WITHDRAW',
      status: 'INTENT',
      accountId: accAId,
      diamonds: 2,
      coinsDebit: 22,
      fee: 2,
      fundCoins,
      burnCoins,
      timestamp,
    });
    intentJournalPayload = JSON.stringify({ type: 'INTENT', op: 'WITHDRAW', gen: genIntent, acc: accAId });
  } else if (wfName === 'transfer') {
    const opId = `op_xfr_${pop}_${s}`;
    gateway.stageIntentRecord('econ_op', opId, {
      opId,
      type: 'TRANSFER',
      status: 'INTENT',
      senderId: accAId,
      recipientId: accBId,
      amount: 30,
      timestamp,
    });
    intentJournalPayload = JSON.stringify({ type: 'INTENT', op: 'TRANSFER', gen: genIntent, amt: 30 });
  } else if (wfName === 'buy_receipt_restock') {
    const opId = `op_buy_${pop}_${s}`;
    const price = 45;
    const accB = gateway.getAccount(accBId);
    const { taxCoins } = calculateSalesTax(price, accB?.taxCarry ?? 0);
    const currentTotals = gateway.getTotals();
    const { fundCoins, burnCoins } = routeFee(taxCoins, currentTotals.lotteryPotCoins);
    gateway.stageIntentRecord('econ_op', opId, {
      opId,
      type: 'BUY',
      status: 'INTENT',
      buyerId: accAId,
      sellerId: accBId,
      price,
      taxCoins,
      fundCoins,
      burnCoins,
      timestamp,
    });
    intentJournalPayload = JSON.stringify({ type: 'INTENT', op: 'BUY', gen: genIntent, price });
  } else if (wfName === 'job_delivery') {
    const opId = `op_jobdel_${pop}_${s}`;
    // 5 DISTINCT eligible funded jobs: job_0000..job_0004
    const jobId = `job_${s.toString().padStart(4, '0')}`;
    gateway.stageIntentRecord('econ_op', opId, {
      opId,
      type: 'JOB_DELIVERY',
      status: 'INTENT',
      jobId,
      workerId: accBId,
      slotIndex: 0,
      payout: 10,
      timestamp,
    });
    intentJournalPayload = JSON.stringify({ type: 'INTENT', op: 'JOB_DELIVERY', gen: genIntent, jobId });
  } else if (wfName === 'job_pickup') {
    const opId = `op_jobpick_${pop}_${s}`;
    // 5 DISTINCT delivered jobs to collect: job_0000..job_0004
    const jobId = `job_${s.toString().padStart(4, '0')}`;
    gateway.stageIntentRecord('econ_op', opId, {
      opId,
      type: 'JOB_PICKUP',
      status: 'INTENT',
      jobId,
      posterId: accAId,
      slotIndex: 0,
      timestamp,
    });
    intentJournalPayload = JSON.stringify({ type: 'INTENT', op: 'JOB_PICKUP', gen: genIntent, jobId });
  } else if (wfName === 'lottery_ticket_burn') {
    const roundId = ctx.roundId ?? 2;
    const ticketId = ctx.ticketId || `ticket_burst_${pop}_${s}`;
    const round = gateway.getRecord('econ_lottery', `round_${roundId}`);
    const accA = gateway.getAccount(accAId);
    const existingTicket = gateway.getRecord('econ_lottery', ticketId);
    const currentTicketCount = getAccountTicketCount(gateway, roundId, accAId);

    const isReplay = existingTicket !== null && existingTicket !== undefined;
    const isClosed = !round || round.status !== 'OPEN';
    const isOvercap = currentTicketCount >= 5;
    const isInsufficient = !accA || accA.coins < 5;
    const isRejected = isClosed || isOvercap || isInsufficient;

    const opId = ctx.opId || `op_ticket_${pop}_${s}`;
    if (!isReplay && !isRejected) {
      gateway.stageIntentRecord('econ_op', opId, {
        opId,
        type: 'LOTTERY_TICKET',
        status: 'INTENT',
        buyerId: accAId,
        roundId,
        ticketIndex: s,
        ticketId,
        costCoins: 5,
        timestamp,
      });
      intentJournalPayload = JSON.stringify({ type: 'INTENT', op: 'LOTTERY_TICKET', gen: genIntent, round: roundId, ticketIndex: s, ticketId, status: 'INTENT' });
    } else {
      const reason = isReplay ? 'REPLAY' : (isClosed ? 'ROUND_CLOSED' : (isOvercap ? 'OVERCAP' : 'INSUFFICIENT_FUNDS'));
      gateway.stageIntentRecord('econ_op', opId, {
        opId,
        type: 'LOTTERY_TICKET',
        status: isReplay ? 'REPLAY' : 'REJECTED',
        buyerId: accAId,
        roundId,
        ticketIndex: s,
        ticketId,
        reason,
        timestamp,
      });
      intentJournalPayload = JSON.stringify({ type: 'INTENT', op: 'LOTTERY_TICKET', status: isReplay ? 'REPLAY' : 'REJECTED', reason, gen: genIntent, round: roundId, ticketIndex: s, ticketId });
    }
  } else if (wfName === 'draw_prize_claim') {
    const opId = `op_claim_${pop}_${s}`;
    // 5 DISTINCT saved protected claims: clm_000..clm_004
    const claimId = `clm_${s.toString().padStart(3, '0')}`;
    gateway.stageIntentRecord('econ_op', opId, {
      opId,
      type: 'PRIZE_CLAIM',
      status: 'INTENT',
      claimId,
      winnerId: accAId,
      prizeCoins: 100,
      timestamp,
    });
    intentJournalPayload = JSON.stringify({ type: 'INTENT', op: 'PRIZE_CLAIM', gen: genIntent, claimId });
  } else if (wfName === 'offline_credit') {
    const opId = `op_off_${pop}_${s}`;
    gateway.stageIntentRecord('econ_op', opId, {
      opId,
      type: 'OFFLINE_CREDIT',
      status: 'INTENT',
      senderId: accAId,
      recipientId: accBId,
      amount: 25,
      timestamp,
    });
    intentJournalPayload = JSON.stringify({ type: 'INTENT', op: 'OFFLINE_CREDIT', gen: genIntent, amt: 25 });
  } else if (wfName === 'return_162_manifest') {
    const opId = `op_ret_${pop}_${s}`;
    gateway.stageIntentRecord('econ_op', opId, {
      opId,
      type: 'RETURN_MANIFEST',
      status: 'INTENT',
      manifestId: 'ret_0',
      sellerId: accAId,
      timestamp,
    });
    intentJournalPayload = JSON.stringify({ type: 'INTENT', op: 'RETURN_MANIFEST', gen: genIntent });
  } else {
    // split_overflow_churn
    const opId = `op_churn_${pop}_${s}`;
    gateway.stageIntentRecord('econ_op', opId, {
      opId,
      type: 'SPLIT_CHURN',
      status: 'INTENT',
      timestamp,
    });
    intentJournalPayload = JSON.stringify({ type: 'INTENT', op: 'SPLIT_CHURN', gen: genIntent });
  }

  return intentJournalPayload;
}

/**
 * Stages authoritative mutations and custody transitions for the FINAL commit phase.
 * @param {import('./gateway.mjs').StorageGateway} gateway
 * @param {string} wfName
 * @param {{
 *   pop: number,
 *   sampleIndex: number,
 *   genIntent: number,
 *   genFinal: number,
 *   timestamp: number,
 *   accAId?: string,
 *   accBId?: string
 * }} ctx
 * @returns {string} Final journal payload
 */
export function buildWorkflowFinal(gateway, wfName, ctx) {
  const pop = ctx.pop;
  const s = ctx.sampleIndex;
  const genFinal = ctx.genFinal;
  const timestamp = ctx.timestamp;
  const accAId = ctx.accAId || 'acc_0000';
  const accBId = ctx.accBId || `acc_${Math.min(pop - 1, 1).toString().padStart(4, '0')}`;

  let finalJournalPayload = '';

  if (wfName === 'deposit') {
    const accA = gateway.getAccount(accAId);
    const currentTotals = gateway.getTotals();
    gateway.stageRecord('econ_acc', accAId, {
      ...accA,
      coins: accA.coins + 50,
      revision: accA.revision + 1,
    });
    gateway.stageTotals({
      reserveDiamonds: currentTotals.reserveDiamonds + 5,
    });
    const opId = `op_dep_${pop}_${s}`;
    gateway.stageRecord('econ_op', opId, {
      opId,
      type: 'DEPOSIT',
      status: 'COMMITTED',
      diamonds: 5,
      coinsCredit: 50,
      timestamp,
    });
    finalJournalPayload = JSON.stringify({ type: 'FINAL', op: 'DEPOSIT', gen: genFinal });
  } else if (wfName === 'withdraw') {
    const accA = gateway.getAccount(accAId);
    const currentTotals = gateway.getTotals();
    const { fundCoins, burnCoins } = routeFee(2, currentTotals.lotteryPotCoins);
    gateway.stageRecord('econ_acc', accAId, {
      ...accA,
      coins: accA.coins - 22,
      revision: accA.revision + 1,
    });
    gateway.stageTotals({
      reserveDiamonds: currentTotals.reserveDiamonds - 2,
      lotteryPotCoins: currentTotals.lotteryPotCoins + fundCoins,
      withdrawalBurnCoins: currentTotals.withdrawalBurnCoins + burnCoins,
    });
    const opId = `op_wdr_${pop}_${s}`;
    gateway.stageRecord('econ_op', opId, {
      opId,
      type: 'WITHDRAW',
      status: 'COMMITTED',
      diamonds: 2,
      coinsDebit: 22,
      timestamp,
    });
    finalJournalPayload = JSON.stringify({ type: 'FINAL', op: 'WITHDRAW', gen: genFinal });
  } else if (wfName === 'transfer') {
    const accA = gateway.getAccount(accAId);
    const accB = gateway.getAccount(accBId);
    gateway.stageRecord('econ_acc', accAId, {
      ...accA,
      coins: accA.coins - 30,
      revision: accA.revision + 1,
    });
    gateway.stageRecord('econ_acc', accBId, {
      ...accB,
      coins: accB.coins + 30,
      revision: accB.revision + 1,
    });
    const opId = `op_xfr_${pop}_${s}`;
    gateway.stageRecord('econ_op', opId, {
      opId,
      type: 'TRANSFER',
      status: 'COMMITTED',
      amount: 30,
      timestamp,
    });
    finalJournalPayload = JSON.stringify({ type: 'FINAL', op: 'TRANSFER', gen: genFinal });
  } else if (wfName === 'buy_receipt_restock') {
    const accA = gateway.getAccount(accAId);
    const accB = gateway.getAccount(accBId);
    const price = 45;
    const { taxCoins, nextCarry } = calculateSalesTax(price, accB?.taxCarry ?? 0);
    const currentTotals = gateway.getTotals();
    const { fundCoins, burnCoins } = routeFee(taxCoins, currentTotals.lotteryPotCoins);
    const netCoins = price - taxCoins;

    const saleId = `sal_burst_${pop}_${s}`;
    const saleRecord = {
      saleId,
      sellerAccountId: accBId,
      buyerAccountId: accAId,
      priceCoins: price,
      taxCoins,
      timestamp,
      payload: `Dirty burst sale transaction sample ${s} pop ${pop}`,
    };
    gateway.stageRecord('econ_sale', saleId, saleRecord);

    gateway.stageRecord('econ_acc', accAId, {
      ...accA,
      coins: accA.coins - price,
      revision: accA.revision + 1,
    });

    const updatedAccB = appendReceiptToAccount(
      {
        ...accB,
        pendingCoins: (accB.pendingCoins ?? 0) + netCoins,
        taxCarry: nextCarry,
        revision: accB.revision + 1,
      },
      saleRecord
    );
    gateway.stageRecord('econ_acc', accBId, updatedAccB);

    gateway.stageTotals({
      lotteryPotCoins: currentTotals.lotteryPotCoins + fundCoins,
      marketTaxBurnCoins: currentTotals.marketTaxBurnCoins + burnCoins,
    });

    const opId = `op_buy_${pop}_${s}`;
    gateway.stageRecord('econ_op', opId, {
      opId,
      type: 'BUY',
      status: 'COMMITTED',
      price,
      taxCoins,
      timestamp,
    });
    finalJournalPayload = JSON.stringify({ type: 'FINAL', op: 'BUY', gen: genFinal });
  } else if (wfName === 'job_delivery') {
    // 5 DISTINCT eligible funded jobs: job_0000..job_0004
    const jobId = `job_${s.toString().padStart(4, '0')}`;
    const job = gateway.getJob(jobId);
    if (!job) {
      throw new Error(`Job missing for delivery: ${jobId}`);
    }

    const slot0 = job.jobSlots ? job.jobSlots[0] : null;
    const isFunded = slot0 && (slot0.status === 'OPEN' || slot0.status === 'FUNDED') && slot0.escrowCoins > 0;

    if (isFunded) {
      const currentTotals = gateway.getTotals();
      const accB = gateway.getAccount(accBId);
      const payout = slot0.escrowCoins;

      // Payout goes strictly to PENDING (C = coins + pendingCoins strictly conserved)
      gateway.stageRecord('econ_acc', accBId, {
        ...accB,
        pendingCoins: (accB.pendingCoins ?? 0) + payout,
        revision: accB.revision + 1,
      });

      const updatedSlots = job.jobSlots.map((slot, idx) =>
        idx === 0
          ? {
              ...slot,
              status: 'DELIVERED',
              escrowCoins: 0,
              deliveredAt: timestamp,
              workerAccountId: accBId,
            }
          : slot
      );
      const allDelivered = updatedSlots.every((slot) => slot.status !== 'OPEN' && slot.status !== 'FUNDED');
      gateway.stageRecord('econ_job', jobId, { ...job, jobSlots: updatedSlots, status: allDelivered ? 'DELIVERED' : job.status });
      gateway.stageTotals({
        jobHeldCoins: currentTotals.jobHeldCoins - payout,
      });
    }

    const opId = `op_jobdel_${pop}_${s}`;
    gateway.stageRecord('econ_op', opId, {
      opId,
      type: 'JOB_DELIVERY',
      status: 'COMMITTED',
      jobId,
      workerId: accBId,
      slotIndex: 0,
      payout: isFunded ? 10 : 0,
      timestamp,
    });
    finalJournalPayload = JSON.stringify({ type: 'FINAL', op: 'JOB_DELIVERY', gen: genFinal, jobId });
  } else if (wfName === 'job_pickup') {
    // 5 DISTINCT delivered jobs to collect: job_0000..job_0004
    const jobId = `job_${s.toString().padStart(4, '0')}`;
    const job = gateway.getJob(jobId);
    if (!job) {
      throw new Error(`Job missing for pickup: ${jobId}`);
    }

    const slot0 = job.jobSlots ? job.jobSlots[0] : null;
    if (slot0 && slot0.status === 'DELIVERED') {
      // Mark actual PAID delivery collected with NO money/J movement
      const updatedSlots = job.jobSlots.map((slot, idx) =>
        idx === 0 ? { ...slot, status: 'COLLECTED', collectedAt: timestamp } : slot
      );
      const allCollected = updatedSlots.every((slot) => slot.status === 'COLLECTED');
      gateway.stageRecord('econ_job', jobId, { ...job, jobSlots: updatedSlots, status: allCollected ? 'COMPLETED' : job.status });
    }

    const opId = `op_jobpick_${pop}_${s}`;
    gateway.stageRecord('econ_op', opId, {
      opId,
      type: 'JOB_PICKUP',
      status: 'COMMITTED',
      jobId,
      posterId: accAId,
      timestamp,
    });
    finalJournalPayload = JSON.stringify({ type: 'FINAL', op: 'JOB_PICKUP', gen: genFinal, jobId });
  } else if (wfName === 'lottery_ticket_burn') {
    const roundId = ctx.roundId ?? 2;
    const ticketId = ctx.ticketId || `ticket_burst_${pop}_${s}`;
    const round = gateway.getRecord('econ_lottery', `round_${roundId}`);
    const accA = gateway.getAccount(accAId);
    const existingTicket = gateway.getRecord('econ_lottery', ticketId);
    const currentTicketCount = getAccountTicketCount(gateway, roundId, accAId);

    const isReplay = existingTicket !== null && existingTicket !== undefined;
    const isClosed = !round || round.status !== 'OPEN';
    const isOvercap = currentTicketCount >= 5;
    const isInsufficient = !accA || accA.coins < 5;
    const isRejected = isClosed || isOvercap || isInsufficient;

    const opId = ctx.opId || `op_ticket_${pop}_${s}`;

    if (!isReplay && !isRejected) {
      const currentTotals = gateway.getTotals();
      gateway.stageRecord('econ_acc', accAId, {
        ...accA,
        coins: accA.coins - 5,
        revision: accA.revision + 1,
      });
      gateway.stageRecord('econ_lottery', ticketId, {
        type: 'TICKET_ENTRY',
        ticketId,
        roundId,
        ticketIndex: s,
        accountId: accAId,
        costCoins: 5,
        burned: true,
        timestamp,
      });
      gateway.stageTotals({
        ticketBurnCoins: currentTotals.ticketBurnCoins + 5,
      });

      gateway.stageRecord('econ_op', opId, {
        opId,
        type: 'LOTTERY_TICKET',
        status: 'COMMITTED',
        roundId,
        ticketId,
        timestamp,
      });
      finalJournalPayload = JSON.stringify({ type: 'FINAL', op: 'LOTTERY_TICKET', gen: genFinal, round: roundId, ticketId, status: 'COMMITTED' });
    } else {
      // ZERO MUTATION: balance, burn, and ticket entries remain completely untouched!
      const reason = isReplay ? 'REPLAY' : (isClosed ? 'ROUND_CLOSED' : (isOvercap ? 'OVERCAP' : 'INSUFFICIENT_FUNDS'));
      gateway.stageRecord('econ_op', opId, {
        opId,
        type: 'LOTTERY_TICKET',
        status: isReplay ? 'REPLAY' : 'REJECTED',
        roundId,
        ticketId,
        reason,
        timestamp,
      });
      finalJournalPayload = JSON.stringify({ type: 'FINAL', op: 'LOTTERY_TICKET', gen: genFinal, round: roundId, ticketId, status: isReplay ? 'REPLAY' : 'REJECTED', reason });
    }
  } else if (wfName === 'draw_prize_claim') {
    // 5 DISTINCT saved protected claims: clm_000..clm_004
    const claimId = `clm_${s.toString().padStart(3, '0')}`;
    const claim = gateway.getRecord('econ_lottery', claimId);
    if (!claim) {
      throw new Error(`Winner claim missing: ${claimId}`);
    }

    // Only pay if still PROTECTED; duplicate attempts return prior result with NO charge/mint
    if (claim.status === 'PROTECTED') {
      const accA = gateway.getAccount(accAId);
      const currentTotals = gateway.getTotals();
      const prize = claim.prizeCoins ?? 100;

      // Credited AVAILABLE exactly once
      gateway.stageRecord('econ_acc', accAId, {
        ...accA,
        coins: accA.coins + prize,
        revision: accA.revision + 1,
      });
      gateway.stageRecord('econ_lottery', claimId, {
        ...claim,
        status: 'CLAIMED',
        claimedByAccountId: accAId,
        claimedAt: timestamp,
      });
      gateway.stageTotals({
        lotteryClaimsCoins: currentTotals.lotteryClaimsCoins - prize,
      });
    }

    const opId = `op_claim_${pop}_${s}`;
    gateway.stageRecord('econ_op', opId, {
      opId,
      type: 'PRIZE_CLAIM',
      status: 'COMMITTED',
      claimId,
      prizeCoins: 100,
      timestamp,
    });
    finalJournalPayload = JSON.stringify({ type: 'FINAL', op: 'PRIZE_CLAIM', gen: genFinal, claimId });
  } else if (wfName === 'offline_credit') {
    const accA = gateway.getAccount(accAId);
    const accB = gateway.getAccount(accBId);
    // Debit available coins from sender accA
    gateway.stageRecord('econ_acc', accAId, {
      ...accA,
      coins: accA.coins - 25,
      revision: accA.revision + 1,
    });
    // Credit pendingCoins for offline recipient accB (C = available + pending is strictly conserved)
    gateway.stageRecord('econ_acc', accBId, {
      ...accB,
      pendingCoins: (accB.pendingCoins ?? 0) + 25,
      revision: accB.revision + 1,
    });
    const opId = `op_off_${pop}_${s}`;
    gateway.stageRecord('econ_op', opId, {
      opId,
      type: 'OFFLINE_CREDIT',
      status: 'COMMITTED',
      senderId: accAId,
      recipientId: accBId,
      amount: 25,
      timestamp,
    });
    finalJournalPayload = JSON.stringify({ type: 'FINAL', op: 'OFFLINE_CREDIT', gen: genFinal });
  } else if (wfName === 'return_162_manifest') {
    const ret0 = gateway.getRecord('econ_ret', 'ret_0');
    gateway.stageRecord('econ_ret', 'ret_0', {
      ...ret0,
      status: 'RESTOCKED',
      updatedAt: timestamp,
    });
    const opId = `op_ret_${pop}_${s}`;
    gateway.stageRecord('econ_op', opId, {
      opId,
      type: 'RETURN_MANIFEST',
      status: 'COMMITTED',
      manifestId: 'ret_0',
      timestamp,
    });
    finalJournalPayload = JSON.stringify({ type: 'FINAL', op: 'RETURN_MANIFEST', gen: genFinal });
  } else {
    // split_overflow_churn: stage multiple distinct records to pressure fanout
    for (let c = 0; c < 5; c++) {
      gateway.stageRecord('econ_tpl', `tpl_churn_${pop}_${s}_${c}`, {
        templateId: `tpl_churn_${pop}_${s}_${c}`,
        stallId: 'stall_000',
        targetTypeId: 'minecraft:emerald',
        bundleCount: 8,
        targetPriceCoins: 120 + c,
        active: true,
      });
    }
    const opId = `op_churn_${pop}_${s}`;
    gateway.stageRecord('econ_op', opId, {
      opId,
      type: 'SPLIT_CHURN',
      status: 'COMMITTED',
      timestamp,
    });
    finalJournalPayload = JSON.stringify({ type: 'FINAL', op: 'SPLIT_CHURN', gen: genFinal });
  }

  return finalJournalPayload;
}
