import { measured, FOCUSED_OPTIMIZATIONS } from "./profiling.mjs";
/**
 * Central Bank & Player Economy - COW Trusted Storage Gateway
 * Provides immutable in-memory cached views, isolated per-transaction dirty drafts,
 * and executes synchronous two-commit transactions (INTENT + FINAL).
 */

import { COW_CONSTANTS, COW_OPTIMIZATIONS, PUBLICATION_OUTCOMES, CATEGORY_PREFIXES, computeChecksum, utf8ByteLength, getMonotonicNow } from './constants.mjs';
import { MonotonicKeyAllocator } from './keys.mjs';
import { requiresSegmentation, segmentRecord, reassembleSegmentedRecord } from './segmentation.mjs';
import {
  buildTreeFromEntries,
  buildTreeFromEntriesChunked,
  applyTreeMutations,
  scanAllEntriesInTree,
  lookupRecordInTree,
  cacheVerifiedPage,
  COW_COUNTERS,
  jsonStringByteLength,
} from './tree.mjs';
import {
  ExecutionFence,
  publishCandidateRoot,
  createEncodedRoot,
  registerPreencodedRoot,
  AmbiguousPublicationError,
  recoverPublicationState,
  rollbackUnfinishedIntent,
} from './publication.mjs';

export { createEncodedRoot, registerPreencodedRoot };

export const GATEWAY_IMMUTABLE_TAG = Symbol.for('COW_GATEWAY_IMMUTABLE');

export function markGatewayImmutable(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  if (obj[GATEWAY_IMMUTABLE_TAG]) return obj;
  for (const key of Object.keys(obj)) {
    markGatewayImmutable(obj[key]);
  }
  try {
    Object.defineProperty(obj, GATEWAY_IMMUTABLE_TAG, {
      value: true,
      enumerable: false,
      writable: false,
      configurable: false,
    });
  } catch (_) {}
  Object.freeze(obj);
  return obj;
}

export function isGatewayOwnedImmutable(obj) {
  if (!obj || typeof obj !== 'object') return false;
  if (!Object.isFrozen(obj)) return false;
  return obj[GATEWAY_IMMUTABLE_TAG] === true;
}

function deepFreeze(obj) {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  if (obj[GATEWAY_IMMUTABLE_TAG]) {
    return obj;
  }
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (val !== null && typeof val === 'object' && !Object.isFrozen(val)) {
      deepFreeze(val);
    }
  }
  try {
    Object.defineProperty(obj, GATEWAY_IMMUTABLE_TAG, {
      value: true,
      enumerable: false,
      writable: false,
      configurable: false,
    });
  } catch (_) {}
  Object.freeze(obj);
  return obj;
}

/**
 * Fee routing formula from approved specification:
 * fund = min(fee, max(0, 100 - pot))
 * burn = fee - fund
 * @param {number} feeCoins
 * @param {number} currentPotCoins
 * @returns {{ fundCoins: number, burnCoins: number }}
 */
export function routeFee(feeCoins, currentPotCoins) {
  if (typeof feeCoins !== 'number' || feeCoins <= 0) {
    return { fundCoins: 0, burnCoins: 0 };
  }
  const headroom = Math.max(0, 100 - (currentPotCoins ?? 0));
  const fundCoins = Math.min(feeCoins, headroom);
  const burnCoins = feeCoins - fundCoins;
  return { fundCoins, burnCoins };
}

/**
 * Fractional sales tax carry mod 20 from approved specification:
 * taxCoins = floor((gross + carry) / 20)
 * nextCarry = (gross + carry) % 20
 * @param {number} grossCoins
 * @param {number} [currentCarry=0]
 * @returns {{ taxCoins: number, nextCarry: number }}
 */
export function calculateSalesTax(grossCoins, currentCarry = 0) {
  const total = (grossCoins ?? 0) + (currentCarry ?? 0);
  const taxCoins = Math.floor(total / 20);
  const nextCarry = total % 20;
  return { taxCoins, nextCarry };
}

function resolveAuthoritativeRecord(gateway, prefix, key, candidate) {
  if (!candidate) return null;
  if (candidate.isSegmented) {
    const hydrated = gateway.getRecord(prefix, key);
    if (!hydrated) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Failed to resolve segmented record ${prefix}:${key}`);
    }
    return hydrated;
  }
  return candidate;
}

/**
 * Authoritatively computes and asserts the monetary conservation invariant C + J + L + B = 10R
 * from actual cached accounts and committed subledgers.
 * C includes account coins + pendingCoins.
 * J is validated against actual funded job slots in econ_job.
 * L is validated against active round pot/reserved and protected claims in econ_lottery.
 * Safe integers are strictly validated across all fields and sums.
 * Throws immediately if broken.
 * @param {StorageGateway} gateway
 * @param {string} [label='']
 * @returns {{ C: number, J: number, L: number, B: number, R: number, totalLiabilities: number }}
 */
export function assertMonetaryConservation(gateway, label = '') {
  const baseRoot = gateway.getActiveMasterRoot();
  if (!baseRoot) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: No active master root [${label}]`);
  }
  const root = gateway.activeDraft?.totals
    ? { ...baseRoot, ...gateway.activeDraft.totals }
    : baseRoot;

  if (
    COW_OPTIMIZATIONS.factorE &&
    !(root.publicHeldCoins ?? 0) && !gateway.cache.get('econ_hold')?.size && !gateway.activeDraft?.dirtyRecords?.get('econ_hold')?.size &&
    gateway.activeDraft &&
    gateway.verifiedAggregates &&
    gateway.verifiedAggregates.revision === baseRoot.generation
  ) {
    // Delta-based verified aggregates evaluation
    const accMap = gateway.cache.get('econ_acc');
    const draftAccMap = gateway.activeDraft?.dirtyRecords?.get('econ_acc');
    let deltaC = 0;
    if (draftAccMap && draftAccMap.size > 0) {
      for (const [accId, newAcc] of draftAccMap.entries()) {
        const oldAcc = accMap?.get(accId);
        const oldVal = oldAcc ? ((oldAcc.coins ?? 0) + (oldAcc.pendingCoins ?? 0)) : 0;
        const newVal = newAcc ? ((newAcc.coins ?? 0) + (newAcc.pendingCoins ?? 0)) : 0;
        if (newAcc) {
          if (!Number.isSafeInteger(newAcc.coins) || newAcc.coins < 0) {
            throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe coins in ${accId}: ${newAcc.coins} [${label}]`);
          }
          const pending = newAcc.pendingCoins ?? 0;
          if (!Number.isSafeInteger(pending) || pending < 0) {
            throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe pendingCoins in ${accId}: ${pending} [${label}]`);
          }
        }
        deltaC += (newVal - oldVal);
      }
    }

    const jobMap = gateway.cache.get('econ_job');
    const draftJobMap = gateway.activeDraft?.dirtyRecords?.get('econ_job');
    let deltaJ = 0;
    if (draftJobMap && draftJobMap.size > 0) {
      for (const [jobId, newJob] of draftJobMap.entries()) {
        const oldJob = jobMap?.get(jobId);
        let oldEsc = 0;
        if (oldJob && oldJob.status !== 'CANCELLED' && oldJob.status !== 'REFUNDED' && Array.isArray(oldJob.jobSlots)) {
          for (const s of oldJob.jobSlots) {
            if (s.status === 'OPEN' || s.status === 'FUNDED' || s.status === 'ESCROWED') oldEsc += (s.escrowCoins ?? 0);
          }
        }
        let newEsc = 0;
        if (newJob && newJob.status !== 'CANCELLED' && newJob.status !== 'REFUNDED' && Array.isArray(newJob.jobSlots)) {
          for (const s of newJob.jobSlots) {
            if (s.status === 'OPEN' || s.status === 'FUNDED' || s.status === 'ESCROWED') newEsc += (s.escrowCoins ?? 0);
          }
        }
        deltaJ += (newEsc - oldEsc);
      }
    }

    const lotMap = gateway.cache.get('econ_lottery');
    const draftLotMap = gateway.activeDraft?.dirtyRecords?.get('econ_lottery');
    let deltaPot = 0;
    let deltaReserved = 0;
    let deltaClaims = 0;
    if (draftLotMap && draftLotMap.size > 0) {
      for (const [lotId, newLot] of draftLotMap.entries()) {
        const oldLot = lotMap?.get(lotId);
        if (oldLot?.type === 'ACTIVE_ROUND') {
          deltaPot -= (oldLot.potCoins ?? 0);
          deltaReserved -= (oldLot.reservedCoins ?? 0);
        } else if (oldLot?.type === 'WINNER_CLAIM' && oldLot.status === 'PROTECTED') {
          deltaClaims -= (oldLot.prizeCoins ?? 0);
        }
        if (newLot?.type === 'ACTIVE_ROUND') {
          deltaPot += (newLot.potCoins ?? 0);
          deltaReserved += (newLot.reservedCoins ?? 0);
        } else if (newLot?.type === 'WINNER_CLAIM' && newLot.status === 'PROTECTED') {
          deltaClaims += (newLot.prizeCoins ?? 0);
        }
      }
    }
    const deltaL = deltaPot + deltaReserved + deltaClaims;

    const baseTotals = baseRoot;
    const baseB = (baseTotals.withdrawalBurnCoins ?? 0) + (baseTotals.marketTaxBurnCoins ?? 0) + (baseTotals.ticketBurnCoins ?? 0) + (baseTotals.otherFeeBurnCoins ?? 0);
    const rootB = (root.withdrawalBurnCoins ?? 0) + (root.marketTaxBurnCoins ?? 0) + (root.ticketBurnCoins ?? 0) + (root.otherFeeBurnCoins ?? 0);
    const deltaB = rootB - baseB;
    const deltaR = (root.reserveDiamonds ?? 0) - (baseTotals.reserveDiamonds ?? 0);

    const candC = gateway.verifiedAggregates.C + deltaC;
    const candJ = gateway.verifiedAggregates.J + deltaJ;
    const candL = gateway.verifiedAggregates.L + deltaL;
    const candB = gateway.verifiedAggregates.B + deltaB;
    const candR = gateway.verifiedAggregates.R + deltaR;

    if (!Number.isSafeInteger(candC) || candC < 0 ||
        !Number.isSafeInteger(candJ) || candJ < 0 ||
        !Number.isSafeInteger(candL) || candL < 0 ||
        !Number.isSafeInteger(candB) || candB < 0 ||
        !Number.isSafeInteger(candR) || candR < 0) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Non-safe integer in delta aggregates [${label}]`);
    }

    if (candJ !== (root.jobHeldCoins ?? 0)) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Job escrow mismatch [${label}]: actual funded job slots(${candJ}) !== root.jobHeldCoins(${root.jobHeldCoins ?? 0})`);
    }

    const rootPot = root.lotteryPotCoins ?? 0;
    const rootReserved = root.lotteryReservedCoins ?? 0;
    const rootClaims = root.lotteryClaimsCoins ?? 0;
    const expectedPot = (baseTotals.lotteryPotCoins ?? 0) + deltaPot;
    const expectedReserved = (baseTotals.lotteryReservedCoins ?? 0) + deltaReserved;
    const expectedClaims = (baseTotals.lotteryClaimsCoins ?? 0) + deltaClaims;

    if (rootPot !== expectedPot) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery pot mismatch [${label}]: record(${expectedPot}) !== root(${rootPot})`);
    }
    if (rootReserved !== expectedReserved) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery reserved mismatch [${label}]: record(${expectedReserved}) !== root(${rootReserved})`);
    }
    if (rootClaims !== expectedClaims) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery claims mismatch [${label}]: record(${expectedClaims}) !== root(${rootClaims})`);
    }

    const candTotal = candC + candJ + candL + candB;
    const candExpected = 10 * candR;
    if (candTotal !== candExpected) {
      throw new Error(`MONETARY_CONSERVATION_BROKEN [${label}]: C(${candC}) + J(${candJ}) + L(${candL}) + B(${candB}) = ${candTotal} !== 10 * R(${candR}) = ${candExpected}`);
    }

    return { C: candC, J: candJ, L: candL, B: candB, R: candR, totalLiabilities: candTotal };
  }

  // 1. Circulation C from authoritative accounts snapshot (including pendingCoins & draft dirty records)
  let C = 0;
  const accMap = gateway.cache.get('econ_acc');
  const draftAccMap = gateway.activeDraft?.dirtyRecords?.get('econ_acc');

  if (!draftAccMap || draftAccMap.size === 0) {
    if (accMap) {
      for (const [accId, rawAcc] of accMap.entries()) {
        const acc = resolveAuthoritativeRecord(gateway, 'econ_acc', accId, rawAcc);
        if (!acc) continue;
        if (!Number.isSafeInteger(acc.coins) || acc.coins < 0) {
          throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe coins in ${acc.accountId}: ${acc.coins} [${label}]`);
        }
        const pending = acc.pendingCoins ?? 0;
        if (!Number.isSafeInteger(pending) || pending < 0) {
          throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe pendingCoins in ${acc.accountId}: ${pending} [${label}]`);
        }
        C += acc.coins + pending;
      }
    }
  } else {
    const allAccountIds = new Set();
    if (accMap) for (const k of accMap.keys()) allAccountIds.add(k);
    for (const k of draftAccMap.keys()) allAccountIds.add(k);

    for (const accId of allAccountIds) {
      const rawAcc = draftAccMap.has(accId) ? draftAccMap.get(accId) : accMap?.get(accId);
      const acc = resolveAuthoritativeRecord(gateway, 'econ_acc', accId, rawAcc);
      if (!acc) continue;
      if (!Number.isSafeInteger(acc.coins) || acc.coins < 0) {
        throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe coins in ${acc.accountId}: ${acc.coins} [${label}]`);
      }
      const pending = acc.pendingCoins ?? 0;
      if (!Number.isSafeInteger(pending) || pending < 0) {
        throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or non-safe pendingCoins in ${acc.accountId}: ${pending} [${label}]`);
      }
      C += acc.coins + pending;
    }
  }
  if (!Number.isSafeInteger(C)) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: Non-safe integer total circulation C: ${C} [${label}]`);
  }

  // 2. Job escrow J: Compare against funded jobs in econ_job
  let actualJobEscrow = 0;
  const jobMap = gateway.cache.get('econ_job');
  const draftJobMap = gateway.activeDraft?.dirtyRecords?.get('econ_job');

  if ((jobMap && jobMap.size > 0) || (draftJobMap && draftJobMap.size > 0)) {
    if (!draftJobMap || draftJobMap.size === 0) {
      if (jobMap) {
        for (const [jobId, rawJob] of jobMap.entries()) {
          const job = resolveAuthoritativeRecord(gateway, 'econ_job', jobId, rawJob);
          if (!job) continue;
          if (job.status !== 'CANCELLED' && job.status !== 'REFUNDED') {
            if (Array.isArray(job.jobSlots)) {
              for (const slot of job.jobSlots) {
                if (slot.status === 'OPEN' || slot.status === 'FUNDED' || slot.status === 'ESCROWED') {
                  const esc = slot.escrowCoins ?? 0;
                  if (!Number.isSafeInteger(esc) || esc < 0) {
                    throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid escrowCoins in job ${job.jobId}: ${esc} [${label}]`);
                  }
                  actualJobEscrow += esc;
                }
              }
            }
          }
        }
      }
    } else {
      const allJobIds = new Set();
      if (jobMap) for (const k of jobMap.keys()) allJobIds.add(k);
      for (const k of draftJobMap.keys()) allJobIds.add(k);

      for (const jobId of allJobIds) {
        const rawJob = draftJobMap.has(jobId) ? draftJobMap.get(jobId) : jobMap?.get(jobId);
        const job = resolveAuthoritativeRecord(gateway, 'econ_job', jobId, rawJob);
        if (!job) continue;
        if (job.status !== 'CANCELLED' && job.status !== 'REFUNDED') {
          if (Array.isArray(job.jobSlots)) {
            for (const slot of job.jobSlots) {
              if (slot.status === 'OPEN' || slot.status === 'FUNDED' || slot.status === 'ESCROWED') {
                const esc = slot.escrowCoins ?? 0;
                if (!Number.isSafeInteger(esc) || esc < 0) {
                  throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid escrowCoins in job ${job.jobId}: ${esc} [${label}]`);
                }
                actualJobEscrow += esc;
              }
            }
          }
        }
      }
    }
    const rootJobHeld = root.jobHeldCoins ?? 0;
    if (!Number.isSafeInteger(rootJobHeld) || rootJobHeld < 0) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid root.jobHeldCoins: ${rootJobHeld} [${label}]`);
    }
    if (actualJobEscrow !== rootJobHeld) {
      throw new Error(
        `MONETARY_CONSERVATION_ERROR: Job escrow mismatch [${label}]: actual funded job slots(${actualJobEscrow}) !== root.jobHeldCoins(${rootJobHeld})`
      );
    }
  }
  const J = root.jobHeldCoins ?? 0;

  // 3. Lottery liabilities L = pot + reserved + claims (validated against active round & claims)
  const lotMap = gateway.cache.get('econ_lottery');
  const draftLotMap = gateway.activeDraft?.dirtyRecords?.get('econ_lottery');

  if ((lotMap && lotMap.size > 0) || (draftLotMap && draftLotMap.size > 0)) {
    let recPot = 0;
    let recReserved = 0;
    let recClaims = 0;
    if (!draftLotMap || draftLotMap.size === 0) {
      if (lotMap) {
        for (const [recId, rawRec] of lotMap.entries()) {
          const rec = resolveAuthoritativeRecord(gateway, 'econ_lottery', recId, rawRec);
          if (!rec) continue;
          if (rec.type === 'ACTIVE_ROUND') {
          if (!Number.isSafeInteger(rec.potCoins ?? 0) || (rec.potCoins ?? 0) < 0 || !Number.isSafeInteger(rec.reservedCoins ?? 0) || (rec.reservedCoins ?? 0) < 0) throw new Error('MONETARY_CONSERVATION_ERROR: Invalid lottery record component');
            recPot += rec.potCoins ?? 0;
            recReserved += rec.reservedCoins ?? 0;
          } else if (rec.type === 'WINNER_CLAIM' && rec.status === 'PROTECTED') {
            const prize = rec.prizeCoins ?? 0;
            if (!Number.isSafeInteger(prize) || prize < 0) {
              throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid prizeCoins in claim ${rec.claimId}: ${prize} [${label}]`);
            }
            recClaims += prize;
          }
        }
      }
    } else {
      const allLotKeys = new Set();
      if (lotMap) for (const k of lotMap.keys()) allLotKeys.add(k);
      for (const k of draftLotMap.keys()) allLotKeys.add(k);

      for (const lotKey of allLotKeys) {
        const rawRec = draftLotMap.has(lotKey) ? draftLotMap.get(lotKey) : lotMap?.get(lotKey);
        const rec = resolveAuthoritativeRecord(gateway, 'econ_lottery', lotKey, rawRec);
        if (!rec) continue;
        if (rec.type === 'ACTIVE_ROUND') {
          if (!Number.isSafeInteger(rec.potCoins ?? 0) || (rec.potCoins ?? 0) < 0 || !Number.isSafeInteger(rec.reservedCoins ?? 0) || (rec.reservedCoins ?? 0) < 0) throw new Error('MONETARY_CONSERVATION_ERROR: Invalid lottery record component');
          recPot += rec.potCoins ?? 0;
          recReserved += rec.reservedCoins ?? 0;
        } else if (rec.type === 'WINNER_CLAIM' && rec.status === 'PROTECTED') {
          const prize = rec.prizeCoins ?? 0;
          if (!Number.isSafeInteger(prize) || prize < 0) {
            throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid prizeCoins in claim ${rec.claimId}: ${prize} [${label}]`);
          }
          recClaims += prize;
        }
      }
    }
    const rootPot = root.lotteryPotCoins ?? 0;
    const rootReserved = root.lotteryReservedCoins ?? 0;
    const rootClaims = root.lotteryClaimsCoins ?? 0;
    if (recPot !== rootPot) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery pot mismatch [${label}]: record(${recPot}) !== root(${rootPot})`);
    }
    if (recReserved !== rootReserved) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery reserved mismatch [${label}]: record(${recReserved}) !== root(${rootReserved})`);
    }
    if (recClaims !== rootClaims) {
      throw new Error(`MONETARY_CONSERVATION_ERROR: Lottery claims mismatch [${label}]: record(${recClaims}) !== root(${rootClaims})`);
    }
  }
  const pot = root.lotteryPotCoins ?? 0;
  const reserved = root.lotteryReservedCoins ?? 0;
  const claims = root.lotteryClaimsCoins ?? 0;
  if (!Number.isSafeInteger(pot) || !Number.isSafeInteger(reserved) || !Number.isSafeInteger(claims)) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: Non-safe integer lottery fields in root [${label}]`);
  }
  const L = pot + reserved + claims;
  if (pot < 0 || reserved < 0 || claims < 0 || !Number.isSafeInteger(root.jobHeldCoins ?? 0) || (root.jobHeldCoins ?? 0) < 0) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: Negative or invalid escrow component [${label}]`);
  }

  // 4. Cumulative burns B = withdrawal + marketTax + ticket + otherFee
  const wBurn = root.withdrawalBurnCoins ?? 0;
  const mBurn = root.marketTaxBurnCoins ?? 0;
  const tBurn = root.ticketBurnCoins ?? 0;
  const oBurn = root.otherFeeBurnCoins ?? 0;
  if (
    !Number.isSafeInteger(wBurn) || wBurn < 0 ||
    !Number.isSafeInteger(mBurn) || mBurn < 0 ||
    !Number.isSafeInteger(tBurn) || tBurn < 0 ||
    !Number.isSafeInteger(oBurn) || oBurn < 0
  ) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: Non-safe integer burn counters in root [${label}]`);
  }
  const B = wBurn + mBurn + tBurn + oBurn;

  // 5. Reserve diamonds R
  const R = root.reserveDiamonds ?? 0;
  if (!Number.isSafeInteger(R) || R < 0) {
    throw new Error(`MONETARY_CONSERVATION_ERROR: Non-safe integer reserveDiamonds in root: ${R} [${label}]`);
  }

  // Public liabilities group Royal Treasury, arena/bounty/mega and auction escrow.
  // Every held record is checked individually; offsetting invalid values never cancel out.
  const holdMap = gateway.cache.get('econ_hold');
  const dirtyHolds = gateway.activeDraft?.dirtyRecords?.get('econ_hold');
  const holdKeys = new Set([...(holdMap?.keys() ?? []), ...(dirtyHolds?.keys() ?? [])]);
  let H = 0;
  for (const key of holdKeys) {
    const raw = dirtyHolds?.has(key) ? dirtyHolds.get(key) : holdMap?.get(key);
    const hold = resolveAuthoritativeRecord(gateway, 'econ_hold', key, raw);
    if (!hold) continue;
    if (!['HELD', 'SETTLED'].includes(hold.status) || !Number.isSafeInteger(hold.coins) || hold.coins < 0 ||
        (hold.status === 'SETTLED' && hold.coins !== 0)) throw new Error(`MONETARY_CONSERVATION_ERROR: Invalid public hold ${key}`);
    if (hold.status === 'HELD') H += hold.coins;
    if (!Number.isSafeInteger(H)) throw new Error('MONETARY_CONSERVATION_ERROR: Public hold total overflow');
  }
  if (H !== (root.publicHeldCoins ?? 0)) throw new Error('MONETARY_CONSERVATION_ERROR: Public holds mismatch');
  const totalLiabilities = C + J + L + H + B;
  const expectedTotal = 10 * R;
  if (![C, J, L, B, totalLiabilities, expectedTotal].every(Number.isSafeInteger)) throw new Error('MONETARY_CONSERVATION_ERROR: Total overflow');

  if (totalLiabilities !== expectedTotal) {
    throw new Error(
      `MONETARY_CONSERVATION_BROKEN [${label}]: C(${C}) + J(${J}) + L(${L}) + B(${B}) = ${totalLiabilities} !== 10 * R(${R}) = ${expectedTotal}`
    );
  }

  return { C, J, L, B, R, totalLiabilities };
}

export class StorageGateway {
  /**
   * @param {{
   *   loadShard: (k: string) => string | null,
   *   saveShard: (k: string, v: string) => void,
   *   deleteShard?: (k: string) => void,
   *   listShardKeys?: (prefix: string) => string[]
   * }} storagePort
   * @param {object} [options]
   */
  constructor(storagePort, options = {}) {
    this.storagePort = storagePort;
    this.fence = new ExecutionFence();
    this.keyAllocator = new MonotonicKeyAllocator(options.initialSeqHWM ?? 0);

    this.activeMeta = null;
    this.activeMasterRoot = null;
    this.previousMasterRoot = null;

    /** @type {Map<string, Map<string, any>>} */
    this.cache = new Map();
    for (const prefix of CATEGORY_PREFIXES) {
      this.cache.set(prefix, new Map());
    }

    this.activeDraft = null;
    this.verifiedAggregates = null;
  }

  _recomputeAggregates() {
    return measured("aggregate_rebuild", () => {
    let C = 0;
    const accMap = this.cache.get('econ_acc');
    if (accMap) {
      for (const [accId, rawAcc] of accMap.entries()) {
        const acc = resolveAuthoritativeRecord(this, 'econ_acc', accId, rawAcc);
        if (!acc) continue;
        C += (acc.coins ?? 0) + (acc.pendingCoins ?? 0);
      }
    }

    let J = 0;
    const jobMap = this.cache.get('econ_job');
    if (jobMap) {
      for (const [jobId, rawJob] of jobMap.entries()) {
        const job = resolveAuthoritativeRecord(this, 'econ_job', jobId, rawJob);
        if (!job || job.status === 'CANCELLED' || job.status === 'REFUNDED') continue;
        if (Array.isArray(job.jobSlots)) {
          for (const s of job.jobSlots) {
            if (s.status === 'OPEN' || s.status === 'FUNDED' || s.status === 'ESCROWED') {
              J += s.escrowCoins ?? 0;
            }
          }
        }
      }
    }

    let L = 0;
    const lotMap = this.cache.get('econ_lottery');
    if (lotMap) {
      for (const [recId, rawLot] of lotMap.entries()) {
        const rec = resolveAuthoritativeRecord(this, 'econ_lottery', recId, rawLot);
        if (!rec) continue;
        if (rec.type === 'ACTIVE_ROUND') {
          if (!Number.isSafeInteger(rec.potCoins ?? 0) || (rec.potCoins ?? 0) < 0 || !Number.isSafeInteger(rec.reservedCoins ?? 0) || (rec.reservedCoins ?? 0) < 0) throw new Error('MONETARY_CONSERVATION_ERROR: Invalid lottery record component');
          L += (rec.potCoins ?? 0) + (rec.reservedCoins ?? 0);
        } else if (rec.type === 'WINNER_CLAIM' && rec.status === 'PROTECTED') {
          L += rec.prizeCoins ?? 0;
        }
      }
    }

    const totals = this.getTotals();
    const B = (totals.withdrawalBurnCoins ?? 0) + (totals.marketTaxBurnCoins ?? 0) + (totals.ticketBurnCoins ?? 0) + (totals.otherFeeBurnCoins ?? 0);
    const R = totals.reserveDiamonds ?? 0;
    const revision = this.activeMasterRoot?.generation ?? 0;
    this.verifiedAggregates = { revision, C, J, L, B, R };
    return this.verifiedAggregates;
    });
  }

  getFence() {
    return this.fence;
  }

  getKeyAllocator() {
    return this.keyAllocator;
  }

  getActiveMasterRoot() {
    return this.activeMasterRoot;
  }

  getPreviousMasterRoot() {
    return this.previousMasterRoot;
  }

  getActiveMeta() {
    return this.activeMeta;
  }

  assertConservation(label = '') {
    return assertMonetaryConservation(this, label);
  }

  /**
   * Initializes gateway from an existing master root and meta pointer,
   * warming up in-memory cache with deep-frozen records.
   * @param {object} masterRoot
   * @param {object} meta
   * @param {object | null} [previousMasterRoot=null]
   */
  initFromRoot(masterRoot, meta, previousMasterRoot = null) {
    this.fence.assertNotFenced();
    if (!masterRoot || typeof masterRoot !== 'object') {
      throw new TypeError('STORAGE_ERROR: Invalid masterRoot provided to initFromRoot');
    }
    if (!meta || typeof meta !== 'object') {
      throw new TypeError('STORAGE_ERROR: Invalid meta provided to initFromRoot');
    }

    if (meta.currentRootKey) {
      if (masterRoot.pageKey && masterRoot.pageKey !== meta.currentRootKey) {
        throw new Error(
          `STORAGE_ERROR: Master root pageKey mismatch (expected '${meta.currentRootKey}', got '${masterRoot.pageKey}')`
        );
      }
      if (masterRoot.currentRootKey && masterRoot.currentRootKey !== meta.currentRootKey) {
        throw new Error(
          `STORAGE_ERROR: Master root currentRootKey mismatch (expected '${meta.currentRootKey}', got '${masterRoot.currentRootKey}')`
        );
      }
      if (!Object.isFrozen(masterRoot) && masterRoot.pageKey !== meta.currentRootKey) {
        masterRoot.pageKey = meta.currentRootKey;
      }
    }

    if (previousMasterRoot && meta.previousRootKey) {
      if (previousMasterRoot.pageKey && previousMasterRoot.pageKey !== meta.previousRootKey) {
        throw new Error(
          `STORAGE_ERROR: Previous master root pageKey mismatch (expected '${meta.previousRootKey}', got '${previousMasterRoot.pageKey}')`
        );
      }
      if (previousMasterRoot.currentRootKey && previousMasterRoot.currentRootKey !== meta.previousRootKey) {
        throw new Error(
          `STORAGE_ERROR: Previous master root currentRootKey mismatch (expected '${meta.previousRootKey}', got '${previousMasterRoot.currentRootKey}')`
        );
      }
      if (!Object.isFrozen(previousMasterRoot) && previousMasterRoot.pageKey !== meta.previousRootKey) {
        previousMasterRoot.pageKey = meta.previousRootKey;
      }
    }

    this.activeMasterRoot = deepFreeze(masterRoot);
    this.activeMeta = deepFreeze(meta);
    this.previousMasterRoot = previousMasterRoot ? deepFreeze(previousMasterRoot) : null;
    this.keyAllocator.advanceSeqHWM(masterRoot.seqHWM || 0);
    if (previousMasterRoot && previousMasterRoot.seqHWM) {
      this.keyAllocator.advanceSeqHWM(previousMasterRoot.seqHWM);
    }

    // Warm up in-memory cache for all categories
    for (const prefix of CATEGORY_PREFIXES) {
      const catDesc = masterRoot.categoryRoots ? masterRoot.categoryRoots[prefix] : null;
      const catMap = new Map();
      if (catDesc && catDesc.pageKey) {
        const rawEntries = scanAllEntriesInTree(this.storagePort, catDesc);
        for (const entry of rawEntries) {
          let record = entry.data;
          if (entry.isSegmented) {
            record = reassembleSegmentedRecord(entry, this.storagePort);
          }
          catMap.set(entry.key, deepFreeze(record));
        }
      }
      this.cache.set(prefix, catMap);
    }
    if (!FOCUSED_OPTIMIZATIONS.enabled || COW_OPTIMIZATIONS.factorE) this._recomputeAggregates();
    else this.verifiedAggregates = null;
  }

  /**
   * Recovers gateway state from storagePort using authoritative econ_meta pointer.
   * Warms up in-memory cache and rehydrates active and previous master roots.
   * @returns {{ meta: object, masterRoot: object, previousMasterRoot: object | null } | null}
   */
  recover() {
    this.fence.assertNotFenced();
    const recovered = recoverPublicationState(this.storagePort);
    if (!recovered) {
      return null;
    }
    this.initFromRoot(recovered.masterRoot, recovered.meta, recovered.previousMasterRoot);
    return recovered;
  }

  /**
   * Static helper to create and recover a StorageGateway in one step.
   * @param {object} storagePort
   * @param {object} [options={}]
   * @returns {StorageGateway | null}
   */
  static recover(storagePort, options = {}) {
    const gw = new StorageGateway(storagePort, options);
    const rec = gw.recover();
    if (!rec) return null;
    return gw;
  }

  /**
   * Initializes a fresh database with the provided initial dataset.
   * @param {number} generation
   * @param {Record<string, any[]>} initialCategories
   * @param {object} totals
   * @returns {{ meta: object, masterRoot: object }}
   */
  initFresh(generation, initialCategories, totals) {
    this.fence.assertNotFenced();
    const candidatePages = [];
    const categoryRoots = {};

    for (const prefix of CATEGORY_PREFIXES) {
      const records = initialCategories[prefix] || [];
      const treeEntries = [];

      for (const rec of records) {
        const recordKey = this._extractRecordKey(prefix, rec);
        const clonedRec = JSON.parse(JSON.stringify(rec));
        COW_COUNTERS.encodeCount++;
        const encodedPayload = JSON.stringify(clonedRec);
        const encodedBytes = utf8ByteLength(encodedPayload);
        if (encodedBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
          const { descriptor, segmentPages } = segmentRecord(
            recordKey,
            clonedRec,
            generation,
            this.keyAllocator,
            null,
            null,
            { encodedPayload, byteLength: encodedBytes }
          );
          for (const sp of segmentPages) candidatePages.push(sp);
          treeEntries.push(descriptor);
        } else {
          const entryObj = { key: recordKey, data: clonedRec };
          Object.defineProperty(entryObj, '_bytes', {
            value: 16 + jsonStringByteLength(recordKey) + encodedBytes,
            writable: false,
            enumerable: false,
            configurable: true,
          });
          treeEntries.push(entryObj);
        }
      }

      const catDesc = buildTreeFromEntries(prefix, generation, treeEntries, this.keyAllocator, candidatePages);
      categoryRoots[prefix] = catDesc;
    }

    const seqHWM = this.keyAllocator.getSeqHWM();
    const masterRoot = {
      type: 'master_root',
      schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
      layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
      generation,
      seqHWM,
      reserveDiamonds: totals.reserveDiamonds ?? 0,
      withdrawalBurnCoins: totals.withdrawalBurnCoins ?? 0,
      marketTaxBurnCoins: totals.marketTaxBurnCoins ?? 0,
      ticketBurnCoins: totals.ticketBurnCoins ?? 0,
      otherFeeBurnCoins: totals.otherFeeBurnCoins ?? 0,
      jobHeldCoins: totals.jobHeldCoins ?? 0,
      lotteryPotCoins: totals.lotteryPotCoins ?? 0,
      lotteryReservedCoins: totals.lotteryReservedCoins ?? 0,
      lotteryClaimsCoins: totals.lotteryClaimsCoins ?? 0,
      publicHeldCoins: totals.publicHeldCoins ?? 0,
      marketTaxSplitBit: totals.marketTaxSplitBit ?? 0,
      categoryRoots,
      timestamp: Date.now(),
      phase: 'FINAL',
    };

    const encoded = createEncodedRoot(masterRoot, this.keyAllocator, generation);

    const pubResult = publishCandidateRoot(
      this.storagePort,
      encoded.candidate,
      encoded.rootKey,
      candidatePages,
      null,
      this.fence,
      { rootRaw: encoded.rootRaw, rootBytes: encoded.rootBytes, rootChecksum: encoded.rootChecksum }
    );

    if (pubResult.outcome !== PUBLICATION_OUTCOMES.COMMITTED) {
      throw new Error(`Failed to initialize fresh COW store: outcome ${pubResult.outcome}`);
    }

    this.initFromRoot(encoded.candidate, pubResult.meta);
    return { meta: this.activeMeta, masterRoot: this.activeMasterRoot };
  }

  /**
   * Incremental async boot builder that publishes pages in tick-metered batches,
   * yielding only outside transactions and fencing execution until verified and complete.
   * Eliminates Bedrock script watchdog timeouts for 256 accounts.
   *
   * @param {number} generation
   * @param {Record<string, any[]>} initialCategories
   * @param {object} totals
   * @param {object} [options]
   * @param {(ticks: number) => Promise<void>} [options.sleepTicks]
   * @param {(progress: object) => void} [options.onProgress]
   * @param {number} [options.publishBatchSize=16]
   * @returns {Promise<{ meta: object, masterRoot: object }>}
   */
  async initFreshChunked(generation, initialCategories, totals, options = {}) {
    // Startup fence gates all transactions until bootstrap is completely verified
    this.fence.fence('BOOTSTRAP_IN_PROGRESS');

    const sleepFn = options.sleepTicks || (async () => {});
    const progressFn = options.onProgress || (() => {});
    const batchSize = options.publishBatchSize || 16;
    const categoryRoots = {};

    progressFn({ event: 'boot_builder_start', generation });

    for (const prefix of CATEGORY_PREFIXES) {
      const records = initialCategories[prefix] || [];
      const treeEntries = [];
      const stagedSegmentPages = [];

      for (let rIdx = 0; rIdx < records.length; rIdx++) {
        const rec = records[rIdx];
        const recordKey = this._extractRecordKey(prefix, rec);
        const clonedRec = JSON.parse(JSON.stringify(rec));
        COW_COUNTERS.encodeCount++;
        const encodedPayload = JSON.stringify(clonedRec);
        const encodedBytes = utf8ByteLength(encodedPayload);
        if (encodedBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
          const { descriptor, segmentPages } = segmentRecord(
            recordKey,
            clonedRec,
            generation,
            this.keyAllocator,
            null,
            null,
            { encodedPayload, byteLength: encodedBytes }
          );
          Object.defineProperty(descriptor, '_fullRecord', {
            value: clonedRec,
            writable: false,
            enumerable: false,
            configurable: true,
          });
          for (const sp of segmentPages) stagedSegmentPages.push(sp);
          treeEntries.push(descriptor);
        } else {
          const entryObj = { key: recordKey, data: clonedRec };
          Object.defineProperty(entryObj, '_bytes', {
            value: 16 + jsonStringByteLength(recordKey) + encodedBytes,
            writable: false,
            enumerable: false,
            configurable: true,
          });
          treeEntries.push(entryObj);
        }
        if (records.length > 50 && (rIdx + 1) % 50 === 0) {
          await sleepFn(1);
        }
      }

      // Directly hydrate this.cache during tree construction
      const catMap = this.cache.get(prefix);
      catMap.clear();

      const catDesc = await buildTreeFromEntriesChunked(
        prefix,
        generation,
        treeEntries,
        this.keyAllocator,
        this.storagePort,
        {
          sleepTicks: sleepFn,
          onProgress: progressFn,
          batchSize,
          hydrateCache: catMap,
          stagedSegmentPages,
        }
      );
      categoryRoots[prefix] = catDesc;
      await sleepFn(1);
    }

    const seqHWM = this.keyAllocator.getSeqHWM();
    const masterRoot = {
      type: 'master_root',
      schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
      layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
      generation,
      seqHWM,
      reserveDiamonds: totals.reserveDiamonds ?? 0,
      withdrawalBurnCoins: totals.withdrawalBurnCoins ?? 0,
      marketTaxBurnCoins: totals.marketTaxBurnCoins ?? 0,
      ticketBurnCoins: totals.ticketBurnCoins ?? 0,
      otherFeeBurnCoins: totals.otherFeeBurnCoins ?? 0,
      jobHeldCoins: totals.jobHeldCoins ?? 0,
      lotteryPotCoins: totals.lotteryPotCoins ?? 0,
      lotteryReservedCoins: totals.lotteryReservedCoins ?? 0,
      lotteryClaimsCoins: totals.lotteryClaimsCoins ?? 0,
      publicHeldCoins: totals.publicHeldCoins ?? 0,
      marketTaxSplitBit: totals.marketTaxSplitBit ?? 0,
      categoryRoots,
      timestamp: Date.now(),
      phase: 'FINAL',
    };

    const encoded = createEncodedRoot(masterRoot, this.keyAllocator, generation);

    // Clear bootstrap fence to allow master root publication
    this.fence.clearFence();

    // candidatePages already published and verified in buildTreeFromEntriesChunked
    const pubResult = publishCandidateRoot(
      this.storagePort,
      encoded.candidate,
      encoded.rootKey,
      [], // candidatePages already written and verified
      null,
      this.fence,
      { rootRaw: encoded.rootRaw, rootBytes: encoded.rootBytes, rootChecksum: encoded.rootChecksum }
    );

    if (pubResult.outcome !== PUBLICATION_OUTCOMES.COMMITTED) {
      this.fence.fence(`BOOTSTRAP_FAILED: outcome ${pubResult.outcome}`);
      throw new Error(`Failed to initialize fresh chunked COW store: outcome ${pubResult.outcome}`);
    }

    this.activeMasterRoot = deepFreeze(encoded.candidate);
    this.activeMeta = deepFreeze(pubResult.meta);
    this.keyAllocator.advanceSeqHWM(encoded.candidate.seqHWM || 0);
    if (!FOCUSED_OPTIMIZATIONS.enabled || COW_OPTIMIZATIONS.factorE) this._recomputeAggregates();
    else this.verifiedAggregates = null;

    // Bootstrap verified and complete
    this.fence.clearFence();

    progressFn({ event: 'boot_builder_complete', rootKey: encoded.rootKey, generation });
    return { meta: this.activeMeta, masterRoot: this.activeMasterRoot };
  }

  _extractRecordKey(prefix, record) {
    if (!record || typeof record !== 'object') {
      throw new TypeError(`Cannot extract key from invalid record in ${prefix}`);
    }
    let key = null;
    switch (prefix) {
      case 'econ_acc': key = record.accountId; break;
      case 'econ_stl': key = record.stallId; break;
      case 'econ_lot': key = record.lotId; break;
      case 'econ_rec': key = record.recoveryId; break;
      case 'econ_op': key = record.opId; break;
      case 'econ_job': key = record.jobId; break;
      case 'econ_hold': key = record.holdId; break;
      case 'econ_tpl': key = record.templateId; break;
      case 'econ_sale': key = record.saleId || record.receiptId; break;
      case 'econ_ret': key = record.manifestId; break;
      case 'econ_lottery':
        key = record.ticketId || record.claimId || (record.roundId !== undefined ? `round_${record.roundId}` : null) || record.entityKey || record.id || record.key;
        break;
      default:
        key = record.id || record.key;
        break;
    }
    if (!key || typeof key !== 'string') {
      throw new TypeError(`Record in ${prefix} missing required unique identifier string key: ${JSON.stringify(record).slice(0, 80)}`);
    }
    return key;
  }

  /**
   * Retrieves a record by category and key (returns deep-frozen cached object).
   * Falls back to verified lookup from storage tree on cache miss, preventing
   * a cold or partial cache from silently returning null for an existing account.
   * @param {string} prefix
   * @param {string} key
   * @returns {any | null}
   */
  getRecord(prefix, key) {
    if (this.activeDraft) {
      if (this.activeDraft.dirtyRecords.has(prefix)) {
        const draftCat = this.activeDraft.dirtyRecords.get(prefix);
        if (draftCat.has(key)) {
          return draftCat.get(key);
        }
      }
      if (this.activeDraft.intentRecords.has(prefix)) {
        const intentCat = this.activeDraft.intentRecords.get(prefix);
        if (intentCat.has(key)) {
          return intentCat.get(key);
        }
      }
    }
    const catMap = this.cache.get(prefix);
    if (catMap && catMap.has(key)) {
      let cached = catMap.get(key);
      if (cached && cached.isSegmented) {
        cached = deepFreeze(reassembleSegmentedRecord(cached, this.storagePort));
        catMap.set(key, cached);
      }
      return cached;
    }

    // Cache miss: verified tree lookup fallback from active master root
    const root = this.activeDraft?.intentRoot || this.activeMasterRoot;
    if (root && root.categoryRoots && root.categoryRoots[prefix]) {
      const catDesc = root.categoryRoots[prefix];
      const entry = lookupRecordInTree(this.storagePort, catDesc, key);
      if (entry) {
        let record = entry.data;
        if (entry.isSegmented) {
          record = reassembleSegmentedRecord(entry, this.storagePort);
        }
        const frozen = deepFreeze(record);
        if (catMap) {
          catMap.set(key, frozen);
        }
        return frozen;
      }
    }

    return null;
  }

  getAccount(accountId) {
    return this.getRecord('econ_acc', accountId);
  }

  getStall(stallId) {
    return this.getRecord('econ_stl', stallId);
  }

  getLot(lotId) {
    return this.getRecord('econ_lot', lotId);
  }

  getJob(jobId) {
    return this.getRecord('econ_job', jobId);
  }

  getSale(saleId) {
    return this.getRecord('econ_sale', saleId);
  }

  getTotals() {
    const root = this.activeDraft?.totals || this.activeMasterRoot;
    if (!root) {
      return {
        reserveDiamonds: 0,
        withdrawalBurnCoins: 0,
        marketTaxBurnCoins: 0,
        ticketBurnCoins: 0,
        otherFeeBurnCoins: 0,
        jobHeldCoins: 0,
        lotteryPotCoins: 0,
        lotteryReservedCoins: 0,
        lotteryClaimsCoins: 0,
        publicHeldCoins: 0,
        marketTaxSplitBit: 0,
      };
    }
    return {
      reserveDiamonds: root.reserveDiamonds,
      withdrawalBurnCoins: root.withdrawalBurnCoins,
      marketTaxBurnCoins: root.marketTaxBurnCoins,
      ticketBurnCoins: root.ticketBurnCoins,
      otherFeeBurnCoins: root.otherFeeBurnCoins,
      jobHeldCoins: root.jobHeldCoins,
      lotteryPotCoins: root.lotteryPotCoins,
      lotteryReservedCoins: root.lotteryReservedCoins,
      lotteryClaimsCoins: root.lotteryClaimsCoins,
      publicHeldCoins: root.publicHeldCoins ?? 0,
      marketTaxSplitBit: root.marketTaxSplitBit,
    };
  }

  /**
   * Begins an isolated per-transaction dirty draft with distinct monotonic generations
   * for INTENT and FINAL commits.
   * @param {number} genIntent
   * @param {number} [genFinal]
   */
  beginTransactionDraft(genIntent, genFinal) {
    this.fence.assertNotFenced();
    if (this.activeDraft) {
      throw new Error('STORAGE_ERROR: Cannot begin transaction draft; transaction already active');
    }

    const intentGen = Number.isSafeInteger(genIntent) ? genIntent : 1;
    const finalGen = Number.isSafeInteger(genFinal) ? genFinal : intentGen + 1;
    if (finalGen <= intentGen) {
      throw new Error(`STORAGE_ERROR: genFinal (${finalGen}) must be strictly greater than genIntent (${intentGen})`);
    }

    this.activeDraft = {
      genIntent: intentGen,
      genFinal: finalGen,
      dirtyRecords: new Map(), // Staged for FINAL
      intentRecords: new Map(), // Staged for INTENT (e.g. econ_op intent journal)
      preEncoded: new Map(), // Cached { raw, byteLength } for staged records
      totals: { ...this.getTotals() }, // Final totals
      intentTotals: { ...this.getTotals() }, // Intent totals (unchanged balances)
      intentCommitted: false,
      intentRoot: null,
      intentRootKey: null,
      intentPages: [],
    };
  }

  /**
   * Stages a mutation specifically for the INTENT commit (e.g. econ_op intent journal).
   * External input is cloned and deep-frozen to guarantee alias immutability.
   * @param {string} prefix
   * @param {string} key
   * @param {any | null} record
   */
  stageIntentRecord(prefix, key, record) {
    if (!this.activeDraft) {
      throw new Error('STORAGE_ERROR: No active transaction draft');
    }
    if (!this.activeDraft.intentRecords.has(prefix)) {
      this.activeDraft.intentRecords.set(prefix, new Map());
    }
    if (record === null) {
      this.activeDraft.intentRecords.get(prefix).set(key, null);
      this.activeDraft.preEncoded?.delete(`intent:${prefix}:${key}`);
      return;
    }
    COW_COUNTERS.encodeCount++;
    const raw = JSON.stringify(record);
    const byteLength = utf8ByteLength(raw);
    let cloned;
    if (COW_OPTIMIZATIONS.factorB && isGatewayOwnedImmutable(record)) {
      cloned = record;
    } else {
      cloned = deepFreeze(JSON.parse(raw));
    }
    this.activeDraft.intentRecords.get(prefix).set(key, cloned);
    this.activeDraft.preEncoded?.set(`intent:${prefix}:${key}`, { raw, byteLength });
  }

  /**
   * Updates monetary totals for the INTENT commit (e.g. pending liabilities).
   * @param {Partial<object>} totalsDelta
   */
  stageIntentTotals(totalsDelta) {
    if (!this.activeDraft) {
      throw new Error('STORAGE_ERROR: No active transaction draft');
    }
    Object.assign(this.activeDraft.intentTotals, totalsDelta);
  }

  /**
   * Stages a mutation in the active draft context for FINAL commit.
   * External input is cloned and deep-frozen to guarantee alias immutability.
   * @param {string} prefix
   * @param {string} key
   * @param {any | null} record
   */
  stageRecord(prefix, key, record) {
    if (!this.activeDraft) {
      throw new Error('STORAGE_ERROR: No active transaction draft');
    }
    if (!this.activeDraft.dirtyRecords.has(prefix)) {
      this.activeDraft.dirtyRecords.set(prefix, new Map());
    }
    if (record === null) {
      this.activeDraft.dirtyRecords.get(prefix).set(key, null);
      this.activeDraft.preEncoded?.delete(`final:${prefix}:${key}`);
      return;
    }
    COW_COUNTERS.encodeCount++;
    const raw = JSON.stringify(record);
    const byteLength = utf8ByteLength(raw);
    let cloned;
    if (COW_OPTIMIZATIONS.factorB && isGatewayOwnedImmutable(record)) {
      cloned = record;
    } else {
      cloned = deepFreeze(JSON.parse(raw));
    }
    this.activeDraft.dirtyRecords.get(prefix).set(key, cloned);
    this.activeDraft.preEncoded?.set(`final:${prefix}:${key}`, { raw, byteLength });
  }

  /**
   * Updates monetary / balance conservation totals in draft for FINAL commit.
   * @param {Partial<object>} totalsDelta
   */
  stageTotals(totalsDelta) {
    if (!this.activeDraft) {
      throw new Error('STORAGE_ERROR: No active transaction draft');
    }
    Object.assign(this.activeDraft.totals, totalsDelta);
  }

  /**
   * Synchronous Commit 1 (INTENT Generation Commit):
   * Copies changed paths for dirty intent records (e.g. op journal), builds candidate intent master root,
   * writes child pages, and publishes stable pointer econ_meta LAST with verified 3-way readback.
   * Balances remain unchanged (no half-applied financial effects).
   * @param {object} [options]
   * @returns {{ outcome: string, writtenKeys: string[], intentRootKey: string, meta?: object, timing?: object }}
   */
  commitIntent(options = {}) {
    this.fence.assertNotFenced();
    if (!this.activeDraft) {
      throw new Error('STORAGE_ERROR: No active transaction draft to commit intent');
    }
    if (this.activeDraft.intentCommitted) {
      throw new Error('STORAGE_ERROR: Intent already committed for current draft');
    }

    const detailedTiming = (options && options.detailedTiming === false) ? false : true;
    const now = (options && options.now) ? options.now : getMonotonicNow;
    function safeNow() {
      try {
        const v = now();
        return typeof v === 'number' ? v : 0;
      } catch (_) {
        return 0;
      }
    }

    const tCommitStart = safeNow();
    let totalSegMs = 0;

    const generation = this.activeDraft.genIntent;
    const candidatePages = [];
    const baseCategoryRoots = this.activeMasterRoot?.categoryRoots || {};
    const intentCategoryRoots = { ...baseCategoryRoots };

    // Apply intent mutations (from intentRecords, or fallback to econ_op in dirtyRecords)
    const intentMapToApply = new Map(this.activeDraft.intentRecords);
    if (intentMapToApply.size === 0 && this.activeDraft.dirtyRecords.has('econ_op')) {
      intentMapToApply.set('econ_op', this.activeDraft.dirtyRecords.get('econ_op'));
    }

    const treeTiming = detailedTiming ? { pathcopyMs: 0, serializeHashMs: 0, treeMs: 0, now } : null;
    const tTreeStart = detailedTiming ? safeNow() : 0;

    for (const [prefix, dirtyMap] of intentMapToApply.entries()) {
      if (dirtyMap.size === 0) continue;

      const currentCatDesc = intentCategoryRoots[prefix] || null;
      const formattedDirty = new Map();

      for (const [key, rec] of dirtyMap.entries()) {
        if (rec === null) {
          formattedDirty.set(key, null);
        } else {
          const tSegSingleStart = detailedTiming ? safeNow() : 0;
          const cached = this.activeDraft?.preEncoded?.get(`intent:${prefix}:${key}`);
          let encodedPayload;
          let encodedBytes;
          if (cached && typeof cached.raw === 'string') {
            encodedPayload = cached.raw;
            encodedBytes = cached.byteLength;
          } else {
            COW_COUNTERS.encodeCount++;
            encodedPayload = JSON.stringify(rec);
            encodedBytes = utf8ByteLength(encodedPayload);
          }

          if (encodedBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
            let existingDescriptor = null;
            if (currentCatDesc) {
              const existingEntry = lookupRecordInTree(this.storagePort, currentCatDesc, key);
              if (existingEntry && existingEntry.isSegmented) {
                existingDescriptor = existingEntry;
              }
            }
            const { descriptor, segmentPages } = segmentRecord(
              key,
              rec,
              generation,
              this.keyAllocator,
              existingDescriptor,
              this.storagePort,
              { encodedPayload, byteLength: encodedBytes }
            );
            if (detailedTiming) totalSegMs += Math.max(0, safeNow() - tSegSingleStart);
            for (const sp of segmentPages) candidatePages.push(sp);
            formattedDirty.set(key, descriptor);
          } else {
            const entryObj = { key, data: rec };
            Object.defineProperty(entryObj, '_bytes', {
              value: 16 + jsonStringByteLength(key) + encodedBytes,
              writable: false,
              enumerable: false,
              configurable: true,
            });
            formattedDirty.set(key, entryObj);
          }
        }
      }

      const updatedDesc = applyTreeMutations(
        prefix,
        generation,
        currentCatDesc,
        formattedDirty,
        this.storagePort,
        this.keyAllocator,
        candidatePages,
        { timing: treeTiming, now }
      );
      intentCategoryRoots[prefix] = updatedDesc;
    }

    const treeMs = detailedTiming ? Math.max(0, safeNow() - tTreeStart) : 0;
    const seqHWM = this.keyAllocator.getSeqHWM();
    const intentMasterRoot = {
      type: 'master_root',
      schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
      layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
      generation,
      seqHWM,
      ...this.activeDraft.intentTotals,
      categoryRoots: intentCategoryRoots,
      timestamp: Date.now(),
      phase: 'INTENT',
    };

    const tRootSerStart = detailedTiming ? safeNow() : 0;
    const encoded = createEncodedRoot(intentMasterRoot, this.keyAllocator, generation);
    const intentRootKey = encoded.rootKey;
    const intentRaw = encoded.rootRaw;
    const intentBytes = encoded.rootBytes;
    const intentChecksum = encoded.rootChecksum;
    const rootSerializeHashMs = detailedTiming ? Math.max(0, safeNow() - tRootSerStart) : 0;

    // Publish following strict order: child pages first, intent root second, econ_meta LAST!
    const pubResult = publishCandidateRoot(
      this.storagePort,
      encoded.candidate,
      intentRootKey,
      candidatePages,
      this.activeMeta,
      this.fence,
      { ...options, rootRaw: intentRaw, rootBytes: intentBytes, rootChecksum: intentChecksum }
    );

    const pagePublishReadbackMs = pubResult.timing?.pagePublishReadbackMs ?? 0;
    const rootPublishReadbackMs = pubResult.timing?.rootPublishReadbackMs ?? 0;
    const metaPublishReadbackMs = pubResult.timing?.metaPublishReadbackMs ?? 0;
    const totalPublishMs = pubResult.timing?.totalPublishMs ?? (pagePublishReadbackMs + rootPublishReadbackMs + metaPublishReadbackMs);

    let cachePromotionMs = 0;
    if (pubResult.outcome === PUBLICATION_OUTCOMES.COMMITTED) {
      const tCacheStart = safeNow();
      for (const page of candidatePages) {
        const nodeToCache = page.node || null;
        if (nodeToCache && (nodeToCache.type === 'cow_leaf' || nodeToCache.type === 'cow_index')) {
          cacheVerifiedPage(this.storagePort, page.key, nodeToCache, page.checksum);
        } else {
          try {
            const parsed = JSON.parse(page.raw);
            if (parsed && (parsed.type === 'cow_leaf' || parsed.type === 'cow_index')) {
              cacheVerifiedPage(this.storagePort, page.key, parsed, page.checksum);
            }
          } catch (_) {}
        }
      }

      this.previousMasterRoot = this.activeMasterRoot;
      this.activeMasterRoot = deepFreeze(intentMasterRoot);
      this.activeMeta = deepFreeze(pubResult.meta);

      this.activeDraft.intentCommitted = true;
      this.activeDraft.intentRoot = intentMasterRoot;
      this.activeDraft.intentRootKey = intentRootKey;
      this.activeDraft.intentPages = candidatePages;
      cachePromotionMs = Math.max(0, safeNow() - tCacheStart);

      const totalCommitMs = Math.max(0, safeNow() - tCommitStart);
      const segmentationMs = totalSegMs;
      const accountedMs = treeMs + segmentationMs + rootSerializeHashMs + totalPublishMs + cachePromotionMs;
      const residualMs = Math.max(0, totalCommitMs - accountedMs);

      const timing = {
        totalCommitMs,
        treeMs,
        pathcopyMs: treeTiming?.pathcopyMs ?? 0,
        serializeHashMs: treeTiming?.serializeHashMs ?? 0,
        segmentationMs,
        rootSerializeHashMs,
        pagePublishReadbackMs,
        rootPublishReadbackMs,
        metaPublishReadbackMs,
        totalPublishMs,
        cachePromotionMs,
        residualMs,
      };

      return {
        outcome: PUBLICATION_OUTCOMES.COMMITTED,
        writtenKeys: pubResult.writtenKeys,
        intentRootKey,
        meta: this.activeMeta,
        timing,
      };
    }

    // Outcome was PROVEN_NOT_PUBLISHED
    const totalCommitMs = Math.max(0, safeNow() - tCommitStart);
    const segmentationMs = totalSegMs;
    const accountedMs = treeMs + segmentationMs + rootSerializeHashMs + totalPublishMs;
    const residualMs = Math.max(0, totalCommitMs - accountedMs);

    const timing = {
      totalCommitMs,
      treeMs,
      pathcopyMs: treeTiming?.pathcopyMs ?? 0,
      serializeHashMs: treeTiming?.serializeHashMs ?? 0,
      segmentationMs,
      rootSerializeHashMs,
      pagePublishReadbackMs,
      rootPublishReadbackMs,
      metaPublishReadbackMs,
      totalPublishMs,
      cachePromotionMs: 0,
      residualMs,
    };

    const outcome = pubResult.outcome;
    return {
      outcome,
      writtenKeys: pubResult.writtenKeys,
      intentRootKey,
      meta: this.activeMeta,
      timing,
    };
  }

  /**
   * Synchronous Commit 2 (FINAL Generation Commit):
   * Copies changed final paths, builds candidate final master root, publishes child pages,
   * and updates stable pointer econ_meta LAST with verified 3-way readback.
   * @param {object} [options]
   * @returns {{ outcome: string, writtenKeys: string[], finalRootKey: string, meta: object, timing?: object }}
   */
  commitFinal(options = {}) {
    this.fence.assertNotFenced();
    if (!this.activeDraft) {
      throw new Error('STORAGE_ERROR: No active transaction draft to commit final');
    }
    if (!this.activeDraft.intentCommitted) {
      throw new Error('STORAGE_ERROR: Cannot commit final before intent is committed');
    }

    const detailedTiming = (options && options.detailedTiming === false) ? false : true;
    const now = (options && options.now) ? options.now : getMonotonicNow;
    function safeNow() {
      try {
        const v = now();
        return typeof v === 'number' ? v : 0;
      } catch (_) {
        return 0;
      }
    }

    const tCommitStart = safeNow();
    let totalSegMs = 0;

    const treeTiming = detailedTiming ? { pathcopyMs: 0, serializeHashMs: 0, treeMs: 0, now } : null;
    const tTreeStart = detailedTiming ? safeNow() : 0;
    const generation = this.activeDraft.genFinal;
    const candidatePages = [];
    const baseCategoryRoots = this.activeDraft.intentRoot?.categoryRoots || this.activeMasterRoot?.categoryRoots || {};
    const finalCategoryRoots = { ...baseCategoryRoots };

    // Apply all final dirty mutations
    for (const [prefix, dirtyMap] of this.activeDraft.dirtyRecords.entries()) {
      if (dirtyMap.size === 0) continue;

      const currentCatDesc = finalCategoryRoots[prefix] || null;
      const formattedDirty = new Map();

      for (const [key, rec] of dirtyMap.entries()) {
        if (rec === null) {
          formattedDirty.set(key, null);
        } else {
          const tSegSingleStart = detailedTiming ? safeNow() : 0;
          const cached = this.activeDraft?.preEncoded?.get(`final:${prefix}:${key}`);
          let encodedPayload;
          let encodedBytes;
          if (cached && typeof cached.raw === 'string') {
            encodedPayload = cached.raw;
            encodedBytes = cached.byteLength;
          } else {
            COW_COUNTERS.encodeCount++;
            encodedPayload = JSON.stringify(rec);
            encodedBytes = utf8ByteLength(encodedPayload);
          }

          if (encodedBytes > COW_CONSTANTS.MAX_SEGMENT_BYTES) {
            let existingDescriptor = null;
            if (currentCatDesc) {
              const existingEntry = lookupRecordInTree(this.storagePort, currentCatDesc, key);
              if (existingEntry && existingEntry.isSegmented) {
                existingDescriptor = existingEntry;
              }
            }
            const { descriptor, segmentPages } = segmentRecord(
              key,
              rec,
              generation,
              this.keyAllocator,
              existingDescriptor,
              this.storagePort,
              { encodedPayload, byteLength: encodedBytes }
            );
            if (detailedTiming) totalSegMs += Math.max(0, safeNow() - tSegSingleStart);
            for (const sp of segmentPages) candidatePages.push(sp);
            formattedDirty.set(key, descriptor);
          } else {
            const entryObj = { key, data: rec };
            Object.defineProperty(entryObj, '_bytes', {
              value: 16 + jsonStringByteLength(key) + encodedBytes,
              writable: false,
              enumerable: false,
              configurable: true,
            });
            formattedDirty.set(key, entryObj);
          }
        }
      }

      const updatedDesc = applyTreeMutations(
        prefix,
        generation,
        currentCatDesc,
        formattedDirty,
        this.storagePort,
        this.keyAllocator,
        candidatePages,
        { timing: treeTiming, now }
      );
      finalCategoryRoots[prefix] = updatedDesc;
    }

    const treeMs = detailedTiming ? Math.max(0, safeNow() - tTreeStart) : 0;
    const seqHWM = this.keyAllocator.getSeqHWM();
    const finalMasterRoot = {
      type: 'master_root',
      schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
      layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
      generation,
      seqHWM,
      ...this.activeDraft.totals,
      categoryRoots: finalCategoryRoots,
      timestamp: Date.now(),
      phase: 'FINAL',
    };

    const tRootSerStart = detailedTiming ? safeNow() : 0;
    const encoded = createEncodedRoot(finalMasterRoot, this.keyAllocator, generation);
    const finalRootKey = encoded.rootKey;
    const finalRaw = encoded.rootRaw;
    const finalBytes = encoded.rootBytes;
    const finalChecksum = encoded.rootChecksum;
    const rootSerializeHashMs = detailedTiming ? Math.max(0, safeNow() - tRootSerStart) : 0;

    // Publish following strict order: child pages first, final root second, econ_meta LAST!
    const pubResult = publishCandidateRoot(
      this.storagePort,
      encoded.candidate,
      finalRootKey,
      candidatePages,
      this.activeMeta,
      this.fence,
      { ...options, rootRaw: finalRaw, rootBytes: finalBytes, rootChecksum: finalChecksum }
    );

    const pagePublishReadbackMs = pubResult.timing?.pagePublishReadbackMs ?? 0;
    const rootPublishReadbackMs = pubResult.timing?.rootPublishReadbackMs ?? 0;
    const metaPublishReadbackMs = pubResult.timing?.metaPublishReadbackMs ?? 0;
    const totalPublishMs = pubResult.timing?.totalPublishMs ?? (pagePublishReadbackMs + rootPublishReadbackMs + metaPublishReadbackMs);

    let cachePromotionMs = 0;
    if (pubResult.outcome === PUBLICATION_OUTCOMES.COMMITTED) {
      const tCacheStart = safeNow();
      for (const page of candidatePages) {
        const nodeToCache = page.node || null;
        if (nodeToCache && (nodeToCache.type === 'cow_leaf' || nodeToCache.type === 'cow_index')) {
          cacheVerifiedPage(this.storagePort, page.key, nodeToCache, page.checksum);
        } else {
          try {
            const parsed = JSON.parse(page.raw);
            if (parsed && (parsed.type === 'cow_leaf' || parsed.type === 'cow_index')) {
              cacheVerifiedPage(this.storagePort, page.key, parsed, page.checksum);
            }
          } catch (_) {}
        }
      }

      // Commit successful: promote dirty draft to in-memory deep-frozen cache
      for (const [prefix, dirtyMap] of this.activeDraft.dirtyRecords.entries()) {
        const catMap = this.cache.get(prefix);
        if (catMap) {
          for (const [key, rec] of dirtyMap.entries()) {
            if (rec === null) {
              catMap.delete(key);
            } else {
              catMap.set(key, deepFreeze(rec));
            }
          }
        }
      }

      this.previousMasterRoot = this.activeMasterRoot;
      this.activeMasterRoot = deepFreeze(finalMasterRoot);
      this.activeMeta = deepFreeze(pubResult.meta);
      this.activeDraft = null;
      if (FOCUSED_OPTIMIZATIONS.enabled && !COW_OPTIMIZATIONS.factorE) {
        this.verifiedAggregates = null;
      } else if (this.verifiedAggregates) {
        this._recomputeAggregates();
      }
      cachePromotionMs = Math.max(0, safeNow() - tCacheStart);

      const totalCommitMs = Math.max(0, safeNow() - tCommitStart);
      const segmentationMs = totalSegMs;
      const accountedMs = treeMs + segmentationMs + rootSerializeHashMs + totalPublishMs + cachePromotionMs;
      const residualMs = Math.max(0, totalCommitMs - accountedMs);

      const timing = {
        totalCommitMs,
        treeMs,
        pathcopyMs: treeTiming?.pathcopyMs ?? 0,
        serializeHashMs: treeTiming?.serializeHashMs ?? 0,
        segmentationMs,
        rootSerializeHashMs,
        pagePublishReadbackMs,
        rootPublishReadbackMs,
        metaPublishReadbackMs,
        totalPublishMs,
        cachePromotionMs,
        residualMs,
      };

      return {
        outcome: PUBLICATION_OUTCOMES.COMMITTED,
        writtenKeys: pubResult.writtenKeys,
        finalRootKey,
        meta: this.activeMeta,
        timing,
      };
    }

    const totalCommitMs = Math.max(0, safeNow() - tCommitStart);
    const segmentationMs = totalSegMs;
    const accountedMs = treeMs + segmentationMs + rootSerializeHashMs + totalPublishMs;
    const residualMs = Math.max(0, totalCommitMs - accountedMs);

    const timing = {
      totalCommitMs,
      treeMs,
      pathcopyMs: treeTiming?.pathcopyMs ?? 0,
      serializeHashMs: treeTiming?.serializeHashMs ?? 0,
      segmentationMs,
      rootSerializeHashMs,
      pagePublishReadbackMs,
      rootPublishReadbackMs,
      metaPublishReadbackMs,
      totalPublishMs,
      cachePromotionMs: 0,
      residualMs,
    };

    const outcome = pubResult.outcome;
    this.activeDraft = null;
    return {
      outcome,
      writtenKeys: pubResult.writtenKeys,
      finalRootKey,
      meta: this.activeMeta,
      timing,
    };
  }

  /**
   * Discards the active in-memory transaction draft without modifying persistent storage.
   * If intent was committed to storage, the published INTENT root, meta, and journal evidence
   * are preserved in storage and in activeMasterRoot/activeMeta.
   */
  rollbackDraft() {
    this.activeDraft = null;
  }

  /**
   * Explicit operator / qualification recovery API to roll back an unfinished INTENT to previous root.
   * Must ONLY be invoked from clearly proven safe operator / qualification recovery flows,
   * NOT from generic error catches.
   * @param {{ state: string, previousRootKey: string }} [recoveredIntent]
   * @returns {{ meta: object, masterRoot: object }}
   */
  rollbackUnfinishedIntent(recoveredIntent = null) {
    const intent = recoveredIntent || (this.activeMeta?.phase === 'INTENT' ? {
      state: 'INTENT_PENDING',
      previousRootKey: this.previousMasterRoot?.pageKey || this.activeMeta.previousRootKey,
    } : null);
    if (!intent || intent.state !== 'INTENT_PENDING') {
      throw new Error('RECOVERY_ERROR: Can only roll back when in INTENT_PENDING state');
    }
    const rb = rollbackUnfinishedIntent(this.storagePort, intent);
    this.activeMasterRoot = this.previousMasterRoot || deepFreeze(rb.masterRoot);
    this.activeMeta = deepFreeze(rb.meta);
    this.previousMasterRoot = null;
    this.activeDraft = null;
    for (const prefix of CATEGORY_PREFIXES) {
      const catDesc = this.activeMasterRoot.categoryRoots ? this.activeMasterRoot.categoryRoots[prefix] : null;
      const catMap = new Map();
      if (catDesc && catDesc.pageKey) {
        const rawEntries = scanAllEntriesInTree(this.storagePort, catDesc);
        for (const entry of rawEntries) {
          let record = entry.data;
          if (entry.isSegmented) {
            record = reassembleSegmentedRecord(entry, this.storagePort);
          }
          catMap.set(entry.key, deepFreeze(record));
        }
      }
      this.cache.set(prefix, catMap);
    }
    return rb;
  }
}
