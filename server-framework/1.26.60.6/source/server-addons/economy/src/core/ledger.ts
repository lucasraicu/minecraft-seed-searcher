/**
 * Central Bank & Player Economy - Authoritative In-Memory Ledger
 * Encapsulates the core world-property state and invariant calculations.
 */

import type {
  AccountRecord,
  BankCommissionRecord,
  DiagnosticsReport,
  EconomyConfig,
  LeaderboardEntry,
  LotRecord,
  OperationRecord,
  QuarantineRecord,
  StallRecord,
} from './types.js';
import { createPublicHoldReadValidator, emptyMonetaryState, validateMonetaryState, validatePublicHold, checkedCoinSum, type MonetaryState, type PublicHoldRecord } from './financial_state.js';
import { validateAuctionCalendar, validateCrownRecord, type AuctionCalendarConfig, type CrownAuctionState, type CrownAuctionClaim } from './auction_calendar.js';

import {PublicHolds} from './public_holds.js';

export function totalWealth(account: Pick<AccountRecord, 'coins' | 'pendingCoins'>): number {
  return account.coins + account.pendingCoins;
}

export function compareWealth(a: AccountRecord, b: AccountRecord): number {
  return totalWealth(b) - totalWealth(a) || (a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0);
}

export class Ledger {
  public accounts = new Map<string, AccountRecord>();
  public stalls = new Map<string, StallRecord>();
  public lots = new Map<string, LotRecord>();
  public recoveries = new Map<string, QuarantineRecord>();
  public operations: OperationRecord[] = [];
  public reserveDiamonds = 0;
  public monetary: MonetaryState = emptyMonetaryState();
  public publicHolds = new PublicHolds();
  public auctionCalendar: AuctionCalendarConfig | null = null;
  public auctions = new Map<string, CrownAuctionState>();
  public auctionClaims = new Map<string, CrownAuctionClaim>();
  public generation = 0;
  public bankCommission: BankCommissionRecord | null = null;
  public corrupted = false;
  public corruptionReason?: string;
  private readonly validateDiagnosticHold = createPublicHoldReadValidator();

  constructor(public readonly config: EconomyConfig) {}

  public loadFromParsed(data: {
    generation: number;
    reserveDiamonds: number;
    bankCommission: BankCommissionRecord | null;
    accounts: AccountRecord[];
    stalls: StallRecord[];
    lots: LotRecord[];
    recoveries: QuarantineRecord[];
    operations: OperationRecord[];
    monetary?: MonetaryState;
    publicHolds?: PublicHoldRecord[];
    auctionCalendar?: AuctionCalendarConfig | null;
    auctions?: CrownAuctionState[];
    auctionClaims?: CrownAuctionClaim[];
  }): void {
    this.generation = data.generation;
    this.reserveDiamonds = data.reserveDiamonds;
    this.bankCommission = data.bankCommission;
    this.monetary = validateMonetaryState(data.monetary ?? emptyMonetaryState());
    this.publicHolds.clear();
    for (const record of data.publicHolds ?? []) {
      const hold = validatePublicHold(record);
      if (this.publicHolds.has(hold.holdId)) throw new Error('Duplicate public hold identity');
      this.publicHolds.set(hold.holdId, hold);
    }
    this.auctionCalendar = data.auctionCalendar ? validateAuctionCalendar(data.auctionCalendar) : null;
    this.auctions.clear();this.auctionClaims.clear();
    for(const raw of [...(data.auctions ?? []),...(data.auctionClaims ?? [])]) {
      const record=validateCrownRecord(raw);
      if(this.auctions.has(record.id)||this.auctionClaims.has(record.id))throw new Error('Duplicate auction record');
      if(record.recordType==='AUCTION')this.auctions.set(record.id,record);else this.auctionClaims.set(record.id,record);
    }

    this.accounts.clear();
    for (const acc of data.accounts) {
      this.accounts.set(acc.accountId, acc);
    }

    this.stalls.clear();
    for (const stall of data.stalls) {
      this.stalls.set(stall.stallId, stall);
    }

    this.lots.clear();
    for (const lot of data.lots) {
      this.lots.set(lot.lotId, lot);
    }

    this.recoveries.clear();
    for (const rec of data.recoveries) {
      this.recoveries.set(rec.recoveryId, rec);
    }

    this.operations = [...data.operations];
    this.pruneOperations();
    this.corrupted = false;
    delete this.corruptionReason;
  }

  public markCorrupted(reason: string): void {
    this.corrupted = true;
    this.corruptionReason = reason;
  }

  public calculateTotalCoins(): number {
    let total = 0;
    for (const acc of this.accounts.values()) {
      total += totalWealth(acc);
    }
    return total;
  }

  public checkInvariant() {
    return this.validateInvariant(validatePublicHold);
  }

  private validateInvariant(validateHold: typeof validatePublicHold): {
    holds: boolean;
    totalCoins: number;
    expectedReserveCoins: number;
    diff: number;
  } {
    const totalCoins = this.calculateTotalCoins();
    const expectedReserveCoins = this.reserveDiamonds * this.config.diamondToCoinRate;
    const monetary = validateMonetaryState(this.monetary);
    const obligations = checkedCoinSum(Object.values(monetary), 'all monetary obligations');
    const actualPublicHeld = checkedCoinSum(Array.from(this.publicHolds.values(), hold => {
      const valid = validateHold(hold);return valid.status === 'HELD' ? valid.coins : 0;
    }), 'public held coins');
    const totalLiabilities = checkedCoinSum([totalCoins, obligations], 'currency invariant');
    for(const auction of this.auctions.values()) {
      const checked=validateCrownRecord(auction);
      if(checked.recordType!=='AUCTION')throw new Error('Wrong auction record type');
      const held=this.publicHolds.get(`bid:${auction.id}`);
      if(auction.status==='OPEN'&&auction.currentBid>0) {
        if(!held||held.kind!=='AUCTION_ESCROW'||held.ownerAccountId!==auction.highBidderAccountId||held.coins!==auction.currentBid||held.status!=='HELD') {
          throw new Error('Active auction bid does not match its funded hold');
        }
      }else if(held)throw new Error('Closed/unfunded auction still owns bid escrow');
    }
    for(const claim of this.auctionClaims.values()) {
      validateCrownRecord(claim);
      const auction=this.auctions.get(claim.auctionId);
      if(!auction||auction.status!=='SETTLED'||auction.highBidderAccountId!==claim.winnerAccountId||auction.currentBid!==claim.winningBidAmount||auction.day!==claim.day)throw new Error('Auction claim has no matching settlement');
    }
    const diff = totalLiabilities - expectedReserveCoins;
    return {
      holds: Number.isSafeInteger(totalCoins) && Number.isSafeInteger(expectedReserveCoins) && diff === 0 && actualPublicHeld === monetary.publicHeldCoins,
      totalCoins,
      expectedReserveCoins,
      diff,
    };
  }

  public getLeaderboard(limit = 100): LeaderboardEntry[] {
    const sorted = Array.from(this.accounts.values())
      .sort(compareWealth)
      .slice(0, limit);

    let rank = 1;
    return sorted.map((acc, index) => {
      if (index > 0 && totalWealth(acc) !== totalWealth(sorted[index - 1])) rank = index + 1;
      return ({
      rank,
      accountId: acc.accountId,
      displayName: acc.displayName,
      coins: totalWealth(acc),
      availableCoins: acc.coins,
      pendingCoins: acc.pendingCoins,
      diamondEquivalent: Math.floor(totalWealth(acc) / this.config.diamondToCoinRate),
    });
    });
  }

  public getChatTopAccounts(): LeaderboardEntry[] {
    return this.getLeaderboard(5);
  }

  public getHologramTopAccounts(): LeaderboardEntry[] {
    return this.getLeaderboard(3);
  }

  public getStallByOwner(ownerAccountId: string): StallRecord | undefined {
    for (const stall of this.stalls.values()) {
      if (stall.ownerAccountId === ownerAccountId && stall.status !== 'DRAINING') {
        return stall;
      }
    }
    return undefined;
  }

  public appendOperation(op: OperationRecord): void {
    this.operations.push(op);
    this.pruneOperations();
  }

  public pruneOperations(): void {
    const pinnedOperations = new Set<string>();
    for (const recovery of this.recoveries.values()) {
      if (recovery.status === 'PENDING' || recovery.status === 'BLOCKED') pinnedOperations.add(recovery.opId);
    }
    for (const hold of this.publicHolds.values()) if (hold.status === 'HELD' && hold.operationId) pinnedOperations.add(hold.operationId);
    for (const op of this.operations) {
      if (op.type === 'BUY' && op.details.saleCompleted === true && op.details.saleAnnouncementClaimed !== true) pinnedOperations.add(op.opId);
    }
    const resolved: OperationRecord[] = [];
    for (const op of this.operations) {
      if (op.status !== 'PENDING' && op.status !== 'QUARANTINED') {
        resolved.push(op);
      }
    }

    if (resolved.length > this.config.maxAuditLogEntries) {
      const keptResolvedIds = new Set(
        resolved.slice(-this.config.maxAuditLogEntries).map((o) => o.opId)
      );
      this.operations = this.operations.filter(
        (op) => op.status === 'PENDING' || op.status === 'QUARANTINED' || pinnedOperations.has(op.opId) || keptResolvedIds.has(op.opId)
      );
    }
  }

  public getDiagnostics(shardBytesUsage: Record<string, number> = {}): DiagnosticsReport {
    const invariant = this.validateInvariant(this.validateDiagnosticHold);
    let activeLots = 0;
    for (const lot of this.lots.values()) {
      if (lot.status === 'ACTIVE') {
        activeLots++;
      }
    }

    let pendingQuarantine = 0;
    let blockedQuarantine = 0;
    for (const rec of this.recoveries.values()) {
      if (rec.status === 'PENDING') {
        pendingQuarantine++;
      } else if (rec.status === 'BLOCKED') {
        blockedQuarantine++;
      }
    }

    const warnings: string[] = [];
    if (this.corrupted) {
      warnings.push(`DATA_CORRUPTION: ${this.corruptionReason ?? 'unknown'}`);
    }
    if (!invariant.holds) {
      warnings.push(
        `INVARIANT_DISCREPANCY: total coins (${invariant.totalCoins}) !== reserve coins (${invariant.expectedReserveCoins}), diff = ${invariant.diff}`
      );
    }
    if (pendingQuarantine > 0) {
      warnings.push(`QUARANTINE_PENDING: ${pendingQuarantine} items waiting in recovery queue`);
    }
    if (blockedQuarantine > 0) {
      warnings.push(`QUARANTINE_BLOCKED: ${blockedQuarantine} ambiguous incident(s) require admin review`);
    }

    return {
      healthy: !this.corrupted && invariant.holds,
      totalAccounts: this.accounts.size,
      totalCoins: invariant.totalCoins,
      reserveDiamonds: this.reserveDiamonds,
      invariantHolds: invariant.holds,
      discrepancyCoins: invariant.diff,
      activeStalls: this.stalls.size,
      activeLots,
      quarantineCount: this.recoveries.size,
      pendingQuarantineCount: pendingQuarantine,
      currentGeneration: this.generation,
      shardCount: Object.keys(shardBytesUsage).length,
      shardBytesUsage,
      warnings,
    };
  }
}
