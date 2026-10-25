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
  public generation = 0;
  public bankCommission: BankCommissionRecord | null = null;
  public corrupted = false;
  public corruptionReason?: string;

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
  }): void {
    this.generation = data.generation;
    this.reserveDiamonds = data.reserveDiamonds;
    this.bankCommission = data.bankCommission;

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

  public checkInvariant(): {
    holds: boolean;
    totalCoins: number;
    expectedReserveCoins: number;
    diff: number;
  } {
    const totalCoins = this.calculateTotalCoins();
    const expectedReserveCoins = this.reserveDiamonds * this.config.diamondToCoinRate;
    const diff = totalCoins - expectedReserveCoins;
    return {
      holds: Number.isSafeInteger(totalCoins) && Number.isSafeInteger(expectedReserveCoins) && diff === 0,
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
        (op) => op.status === 'PENDING' || op.status === 'QUARANTINED' || keptResolvedIds.has(op.opId)
      );
    }
  }

  public getDiagnostics(shardBytesUsage: Record<string, number> = {}): DiagnosticsReport {
    const invariant = this.checkInvariant();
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
