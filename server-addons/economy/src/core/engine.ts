/**
 * Central Bank & Player Economy - Economy Engine
 * Pure TypeScript authoritative domain engine for all economy operations.
 * Strictly synchronous, deadlock-free, fail-closed on external ambiguity.
 * Durability repairs: immutable generation persistence, pre-effect intents,
 * safe remainder escrow without whole-item dupes, startup fencing, and frozen gateway.
 */

import { Ledger, totalWealth } from './ledger.js';
import { ResourceLocker } from './locks.js';
import { EscrowCapacityError, type EscrowPort, type InventoryPort, type ItemDeliveryResult, type StoragePort } from './ports.js';
import { StorageManager } from './storage.js';
import type {
  AccountRecord,
  AdminReceipt,
  BalanceReport,
  BankCommissionRecord,
  BlockBounds,
  BlockCoord,
  BuyReceipt,
  ClaimRecoveryReceipt,
  DelistReceipt,
  DepositReceipt,
  DiagnosticsReport,
  EconomyConfig,
  ForecloseReceipt,
  LeaderboardEntry,
  ListReceipt,
  LotRecord,
  OperationRecord,
  OperationType,
  QuarantineRecord,
  StallLocation,
  StallRecord,
  WithdrawReceipt,
} from './types.js';
import {
  DEFAULT_ECONOMY_CONFIG,
  EconomyError,
  type EconomyResult,
  fail,
  ok,
} from './types.js';

export class EconomyEngine<TItem = unknown> {
  private readonly config: EconomyConfig;
  private readonly locker = new ResourceLocker();
  private readonly storageManager: StorageManager;
  private readonly ledger: Ledger;
  private shardBytesUsage: Record<string, number> = {};
  private opSeq = 0;
  private lotSeq = 0;
  private recSeq = 0;
  private frozen = false;
  private freezeReason?: string;
  private readonly fencedOpIds = new Set<string>();
  private readonly fencedAccounts = new Set<string>();
  private globalFenced = false;

  constructor(
    private readonly storagePort: StoragePort,
    private readonly escrowPort: EscrowPort<TItem>,
    private readonly inventoryPort: InventoryPort<TItem>,
    customConfig?: Partial<EconomyConfig>
  ) {
    this.config = { ...DEFAULT_ECONOMY_CONFIG, ...customConfig };
    this.storageManager = new StorageManager(this.storagePort, this.config);
    this.ledger = new Ledger(this.config);
  }

  public getConfig(): EconomyConfig {
    return this.config;
  }

  public getLedger(): Ledger {
    return this.ledger;
  }

  public isFrozen(): boolean {
    return this.frozen;
  }

  public getFrozenReason(): string | undefined {
    return this.freezeReason;
  }

  public isAccountFenced(accountId: string): boolean {
    return this.globalFenced || this.fencedAccounts.has(accountId);
  }

  public getFencedOpIds(): string[] {
    return Array.from(this.fencedOpIds);
  }

  public getFencedAccounts(): string[] {
    return Array.from(this.fencedAccounts);
  }

  private freezeGateway(reason: string): void {
    this.frozen = true;
    this.freezeReason = reason;
  }

  private checkReady(accountIds?: string | string[]): EconomyResult<never> | null {
    if (this.ledger.corrupted) {
      return fail('READ_ONLY_MODE', `Ledger in read-only mode: ${this.ledger.corruptionReason ?? 'data corruption'}`);
    }
    if (this.frozen) {
      return fail('READ_ONLY_MODE', `Mutation gateway is frozen: ${this.freezeReason ?? 'storage write failure'}`);
    }
    if (this.globalFenced) {
      return fail('READ_ONLY_MODE', 'Mutation gateway is fenced by in-flight interrupted global operation(s)');
    }
    if (accountIds === undefined) {
      if (this.fencedOpIds.size > 0) {
        return fail('READ_ONLY_MODE', 'Mutation gateway is fenced by in-flight interrupted operation(s)');
      }
    } else {
      const ids = Array.isArray(accountIds) ? accountIds : [accountIds];
      for (const id of ids) {
        if (this.fencedAccounts.has(id)) {
          return fail('READ_ONLY_MODE', `Account '${id}' is fenced by in-flight interrupted operation until explicit reconciliation`);
        }
      }
    }
    return null;
  }

  private checkRecoveryCapacity(ownerAccountId: string, additionalCount = 1): EconomyResult<never> | null {
    let totalPending = 0;
    let accountPending = 0;
    for (const rec of this.ledger.recoveries.values()) {
      if (rec.status === 'PENDING' || rec.status === 'BLOCKED') {
        totalPending++;
        if (rec.ownerAccountId === ownerAccountId) {
          accountPending++;
        }
      }
    }
    if (totalPending + additionalCount > this.config.maxTotalRecoveries) {
      return fail('QUARANTINE_ERROR', `Total recoveries would exceed system limit of ${this.config.maxTotalRecoveries}`);
    }
    if (accountPending + additionalCount > this.config.maxRecoveriesPerAccount) {
      return fail(
        'QUARANTINE_ERROR',
        `Account '${ownerAccountId}' would exceed recovery capacity of ${this.config.maxRecoveriesPerAccount}`
      );
    }
    return null;
  }

  private validateDelivery(
    result: ItemDeliveryResult<TItem> | undefined,
    requestedCount: number
  ): { valid: boolean; deliveredCount: number; remainderCount: number; remainderItem?: TItem; reason?: string } {
    const invalid = (reason: string) => ({valid: false, deliveredCount: 0, remainderCount: requestedCount, reason});
    if (!result || result.ambiguous) return invalid('Delivery result missing or marked ambiguous');
    if (!Number.isSafeInteger(result.overflowCount) || result.overflowCount < 0) return invalid('Invalid overflow count');
    const remainder = result.remainderCount ?? result.overflowCount;
    if (!Number.isSafeInteger(remainder) || remainder < 0 || remainder !== result.overflowCount) {
      return invalid('Overflow and remainder counts disagree');
    }
    if (result.success === true) {
      // deliveredCount is optional for compatibility, but if supplied it is evidence
      // and must agree. A contradictory success must never release a reservation.
      if (remainder !== 0 || result.remainderItem !== undefined ||
          (result.deliveredCount !== undefined && result.deliveredCount !== requestedCount)) {
        return invalid('Successful delivery has contradictory count or remainder evidence');
      }
      return {valid: true, deliveredCount: requestedCount, remainderCount: 0};
    }
    const delivered = result.deliveredCount;
    if (result.success !== false || !Number.isSafeInteger(delivered) || delivered! < 0 ||
        remainder < 1 || delivered! + remainder !== requestedCount) {
      return invalid('Partial delivery counts do not prove the requested amount');
    }
    const unprovenRemainder = (reason: string) => ({valid: false, deliveredCount: delivered!, remainderCount: remainder, reason});
    if (result.remainderItem === undefined || result.remainderItem === null) return unprovenRemainder('Reported remainder item was absent');
    try {
      if (this.inventoryPort.createPreview(result.remainderItem).amount !== remainder) return unprovenRemainder('Remainder preview amount disagrees');
      const rawAmount = (result.remainderItem as {amount?: unknown}).amount;
      if (typeof rawAmount === 'number' && rawAmount !== remainder) return unprovenRemainder('Remainder item amount disagrees');
    } catch (error) {
      return unprovenRemainder(`Remainder inspection failed: ${String(error)}`);
    }
    return {valid: true, deliveredCount: delivered!, remainderCount: remainder, remainderItem: result.remainderItem};
  }

  /**
   * Initializes the engine by synchronously loading and parsing state.
   * If corruption is detected, enters read-only mode and records actionable diagnostics.
   * Interrupted in-flight operations are detected, quarantined, and fenced against unsafe retry.
   */
  public initialize(): EconomyResult<DiagnosticsReport> {
    try {
      const data = this.storageManager.loadAll();
      if (data === null) {
        // Brand-new economy: initialize generation 1 and commit
        this.ledger.generation = 1;
        this.ledger.reserveDiamonds = 0;
        this.commit();
      } else {
        this.ledger.loadFromParsed(data);
        this.shardBytesUsage = data.shardBytesUsage;
        // Validate before reconciliation can publish a new generation. A bad
        // legacy reserve must never be silently blessed by schema migration.
        if (!this.ledger.checkInvariant().holds) throw new Error('Reserve invariant failed; startup and migration refused');
        this.reconcileStartupOperations();
        if (data.schemaVersion === 1) this.commit();
      }
      return ok(this.getDiagnostics());
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.ledger.markCorrupted(reason);
      return fail('CORRUPTED_DATA', `Failed to initialize economy ledger: ${reason}`, {
        error: reason,
      });
    }
  }

  private reconcileStartupOperations(): void {
    this.fencedOpIds.clear();
    this.fencedAccounts.clear();
    this.globalFenced = false;

    let pendingCount = 0;
    for (const op of this.ledger.operations) {
      if (op.status === 'PENDING') {
        op.status = 'QUARANTINED';
        op.failureReason = `INTERRUPTED_AT_STARTUP: In-flight operation fenced at generation ${op.generation}`;
        this.fencedOpIds.add(op.opId);
        pendingCount++;
      } else if (op.status === 'QUARANTINED') {
        this.fencedOpIds.add(op.opId);
      }
    }

    this.recomputeFences();

    if (pendingCount > 0) {
      this.commit();
    }
  }

  private recomputeFences(): void {
    this.fencedAccounts.clear();
    this.globalFenced = false;

    for (const opId of this.fencedOpIds) {
      const op = this.ledger.operations.find((o) => o.opId === opId);
      if (!op) continue;

      if (
        !op.affectedAccounts ||
        op.affectedAccounts.length === 0 ||
        op.type === 'COMMISSION_BANK' ||
        op.type === 'DECOMMISSION_BANK'
      ) {
        this.globalFenced = true;
      }

      if (op.affectedAccounts && op.affectedAccounts.length > 0) {
        for (const accId of op.affectedAccounts) {
          this.fencedAccounts.add(accId);
        }
      }
      if (op.initiatorAccountId && op.initiatorAccountId !== 'system') {
        this.fencedAccounts.add(op.initiatorAccountId);
      }
    }
  }

  public reconcileFencedOperation(
    adminId: string,
    opId: string,
    action: 'DISMISS' | 'RESOLVE',
    reason?: string
  ): EconomyResult<OperationRecord> {
    if (this.ledger.corrupted) {
      return fail('READ_ONLY_MODE', `Ledger in read-only mode: ${this.ledger.corruptionReason}`);
    }
    if (this.frozen) {
      return fail('READ_ONLY_MODE', `Mutation gateway is frozen: ${this.freezeReason}`);
    }

    const op = this.ledger.operations.find((o) => o.opId === opId);
    if (!op || !this.fencedOpIds.has(opId)) {
      return fail('QUARANTINE_ERROR', `Operation '${opId}' is not currently fenced`);
    }

    op.status = action === 'RESOLVE' ? 'COMMITTED' : 'FAILED';
    const auditEvidence = reason && reason.trim().length > 0 ? `: ${reason.trim()}` : '';
    op.failureReason = `${op.failureReason ?? ''} [RECONCILED: ${action} by ${adminId}${auditEvidence}]`;
    this.fencedOpIds.delete(opId);
    this.recomputeFences();
    this.ledger.pruneOperations();

    try {
      this.commit();
    } catch (err) {
      return fail('STORAGE_ERROR', `Failed to commit operation reconciliation: ${String(err)}`);
    }

    return ok(op);
  }

  private quarantineOperation(op: OperationRecord, reason: string): void {
    op.status = 'QUARANTINED';
    op.failureReason = reason;
    this.fencedOpIds.add(op.opId);
    this.recomputeFences();
  }

  public commit(allowIfFrozen = false): void {
    if (this.ledger.corrupted) {
      throw new EconomyError('READ_ONLY_MODE', 'Cannot commit mutations to corrupted ledger');
    }
    if (this.frozen && !allowIfFrozen) {
      throw new EconomyError('READ_ONLY_MODE', `Cannot commit mutations to frozen gateway: ${this.freezeReason}`);
    }
    // Newly quarantined effects must fence the current process as well as reloads.
    for (const operation of this.ledger.operations) {
      if (operation.status === 'QUARANTINED') this.fencedOpIds.add(operation.opId);
    }
    this.recomputeFences();
    this.ledger.pruneOperations();
    this.ledger.generation++;
    try {
      this.shardBytesUsage = this.storageManager.saveAll({
        generation: this.ledger.generation,
        reserveDiamonds: this.ledger.reserveDiamonds,
        bankCommission: this.ledger.bankCommission,
        accounts: Array.from(this.ledger.accounts.values()),
        stalls: Array.from(this.ledger.stalls.values()),
        lots: Array.from(this.ledger.lots.values()),
        recoveries: Array.from(this.ledger.recoveries.values()),
        operations: this.ledger.operations,
      });
    } catch (err) {
      this.freezeGateway(`Storage write failed at generation ${this.ledger.generation}: ${String(err)}`);
      throw err;
    }
  }

  /**
   * Persists a unique operation intent BEFORE any external inventory or escrow side effects.
   * If persistence fails, the gateway is frozen immediately, preventing contradictory success.
   */
  private createAndPersistIntent(
    type: OperationType,
    initiatorAccountId: string,
    details: Record<string, unknown>,
    affectedAccounts: string[] = []
  ): OperationRecord {
    let pendingCount = 0;
    let unresolvedCount = 0;
    for (const op of this.ledger.operations) {
      if (op.status === 'PENDING') {
        pendingCount++;
        unresolvedCount++;
      } else if (op.status === 'QUARANTINED') {
        unresolvedCount++;
      }
    }
    if (pendingCount > 0) {
      throw new EconomyError(
        'READ_ONLY_MODE',
        `Cannot persist new intent: ${pendingCount} pending operation(s) in flight`
      );
    }
    if (unresolvedCount >= this.config.maxTotalRecoveries) {
      throw new EconomyError(
        'QUARANTINE_ERROR',
        `Cannot persist new intent: unresolved operations limit of ${this.config.maxTotalRecoveries} exceeded`
      );
    }

    const beforeRevisions: Record<string, number> = {};
    const afterRevisions: Record<string, number> = {};

    for (const accId of affectedAccounts) {
      const acc = this.ledger.accounts.get(accId);
      if (acc) {
        beforeRevisions[accId] = acc.revision;
        afterRevisions[accId] = acc.revision + 1;
      }
    }

    const op: OperationRecord = {
      opId: this.generateOpId(type),
      type,
      status: 'PENDING',
      initiatorAccountId,
      timestamp: Date.now(),
      details,
      affectedAccounts,
      beforeRevisions,
      afterRevisions,
      generation: this.ledger.generation,
    };

    this.ledger.appendOperation(op);
    this.commit();
    return op;
  }

  // ==========================================
  // BANK COMMISSIONING & STATUS
  // ==========================================

  public commissionBank(
    adminId: string,
    origin: BlockCoord,
    bounds: BlockBounds,
    structureHash: string,
    dimension: string
  ): EconomyResult<BankCommissionRecord> {
    const blocked = this.checkReady();
    if (blocked) return blocked;

    return this.locker.withLocks(['global:bank'], () => {
      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent('COMMISSION_BANK', adminId, {
          origin,
          bounds,
          structureHash,
          dimension,
        });
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to persist commission intent: ${String(err)}`);
      }

      const record: BankCommissionRecord = {
        commissioned: true,
        origin,
        bounds,
        structureHash,
        dimension,
        commissionedAt: Date.now(),
        commissionedBy: adminId,
      };

      this.ledger.bankCommission = record;
      intent.status = 'COMMITTED';
      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to commit bank commission: ${String(err)}`);
      }
      return ok(record);
    });
  }

  public decommissionBank(adminId: string): EconomyResult<void> {
    const blocked = this.checkReady();
    if (blocked) return blocked;

    return this.locker.withLocks(['global:bank'], () => {
      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent('DECOMMISSION_BANK', adminId, {});
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to persist decommission intent: ${String(err)}`);
      }

      this.ledger.bankCommission = null;
      intent.status = 'COMMITTED';
      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to commit bank decommission: ${String(err)}`);
      }
      return ok(undefined);
    });
  }

  public getBankCommission(): BankCommissionRecord | null {
    return this.ledger.bankCommission;
  }

  // ==========================================
  // ACCOUNT APIS
  // ==========================================

  public getOrCreateAccount(accountId: string, displayName: string): AccountRecord {
    let acc = this.ledger.accounts.get(accountId);
    if (!acc) {
      if (this.ledger.corrupted || this.frozen || this.globalFenced || this.fencedAccounts.has(accountId)) {
        throw new EconomyError('READ_ONLY_MODE', 'Cannot create account in read-only / frozen / fenced mode');
      }
      const sanitizedName = this.sanitizeDisplayName(displayName || accountId);
      acc = {
        accountId,
        displayName: sanitizedName,
        coins: 0,
        pendingCoins: 0,
        lifetimeSalesCoins: 0,
        salesTrackedSince: Date.now(),
        revision: 1,
        firstListingMilestonePending: false,
        hasListedBefore: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      this.ledger.accounts.set(accountId, acc);
      this.commit();
    }
    return acc;
  }

  public getAccount(accountId: string): AccountRecord | null {
    return this.ledger.accounts.get(accountId) ?? null;
  }

  public updateDisplayName(accountId: string, newDisplayName: string): EconomyResult<AccountRecord> {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;

    return this.locker.withLocks([`acc:${accountId}`], () => {
      const acc = this.ledger.accounts.get(accountId);
      if (!acc) return fail('ACCOUNT_NOT_FOUND', `Account '${accountId}' not found`);

      const sanitized = this.sanitizeDisplayName(newDisplayName);
      acc.displayName = sanitized;
      acc.revision++;
      acc.updatedAt = Date.now();
      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to commit display name update: ${String(err)}`);
      }
      return ok(acc);
    });
  }

  public getBalance(accountId: string): EconomyResult<BalanceReport> {
    const acc = this.ledger.accounts.get(accountId);
    if (!acc) return fail('ACCOUNT_NOT_FOUND', `Account '${accountId}' not found`);

    return ok({
      coins: acc.coins,
      pendingCoins: acc.pendingCoins,
      totalWealth: totalWealth(acc),
      lifetimeSalesCoins: acc.lifetimeSalesCoins,
      salesTrackedSince: acc.salesTrackedSince,
      diamondEquivalent: Math.floor(acc.coins / this.config.diamondToCoinRate),
      firstListingMilestonePending: acc.firstListingMilestonePending,
      revision: acc.revision,
    });
  }

  /** Ledger-only transfer; runtime must enforce physical teller proximity. */
  public collectEarnings(accountId: string, expectedRevision?: number): EconomyResult<{ collectedCoins: number; availableCoins: number; opId?: string }> {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`acc:${accountId}`], () => {
      const account = this.ledger.accounts.get(accountId);
      if (!account) return fail('ACCOUNT_NOT_FOUND', 'Account not found');
      if (expectedRevision !== undefined && expectedRevision !== account.revision) return fail('STALE_REVISION', 'Balance changed; review earnings again');
      if (account.pendingCoins === 0) return ok({collectedCoins: 0, availableCoins: account.coins});
      const amount = account.pendingCoins;
      try {
        const intent = this.createAndPersistIntent('COLLECT_EARNINGS', accountId, {amount}, [accountId]);
        account.coins += amount;
        account.pendingCoins = 0;
        account.revision++;
        account.updatedAt = Date.now();
        intent.status = 'COMMITTED';
        this.commit();
        return ok({collectedCoins: amount, availableCoins: account.coins, opId: intent.opId});
      } catch (error) { return fail('STORAGE_ERROR', `Earnings collection held: ${String(error)}`); }
    });
  }

  public clearMilestonePending(accountId: string): EconomyResult<void> {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;

    return this.locker.withLocks([`acc:${accountId}`], () => {
      const acc = this.ledger.accounts.get(accountId);
      if (!acc) return fail('ACCOUNT_NOT_FOUND', `Account '${accountId}' not found`);

      if (acc.firstListingMilestonePending) {
        acc.firstListingMilestonePending = false;
        acc.revision++;
        acc.updatedAt = Date.now();
        try {
          this.commit();
        } catch (err) {
          return fail('STORAGE_ERROR', `Failed to commit milestone clear: ${String(err)}`);
        }
      }
      return ok(undefined);
    });
  }

  // ==========================================
  // TELLER APIS (1:10 RATIO)
  // ==========================================

  public deposit(accountId: string, diamondCount: number): EconomyResult<DepositReceipt> {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;

    if (!Number.isSafeInteger(diamondCount) || diamondCount < 1) {
      return fail('INVALID_AMOUNT', 'Deposit diamond count must be an integer >= 1');
    }

    return this.locker.withLocks([`acc:${accountId}`, 'global:reserve'], () => {
      const acc = this.getOrCreateAccount(accountId, accountId);
      const coinsToCredit = diamondCount * this.config.diamondToCoinRate;

      if (totalWealth(acc) + coinsToCredit > this.config.maxBalanceCoins) {
        return fail('BALANCE_OVERFLOW', `Deposit exceeds maximum balance cap of ${this.config.maxBalanceCoins}`);
      }

      const availableDiamonds = this.inventoryPort.countDiamonds(accountId);
      if (availableDiamonds < diamondCount) {
        return fail('INSUFFICIENT_ITEMS', `Holder only has ${availableDiamonds} diamonds; requires ${diamondCount}`);
      }

      // Persist intent before external inventory effects
      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent(
          'DEPOSIT',
          accountId,
          { diamondCount, coinsToCredit },
          [accountId]
        );
      } catch (err) {
        if (err instanceof EconomyError) {
          return fail(err.code, err.message, err.context);
        }
        return fail('STORAGE_ERROR', `Failed to persist deposit intent: ${String(err)}`);
      }

      let removal: { success: boolean; removedCount: number };
      try {
        removal = this.inventoryPort.removeDiamonds(accountId, diamondCount);
      } catch (err) {
        this.freezeGateway(`Diamond removal threw unexpectedly: ${String(err)}`);
        this.quarantineOperation(intent, `Diamond removal threw unexpectedly: ${String(err)}`);
        try {
          this.commit();
        } catch (_) {}
        return fail('READ_ONLY_MODE', `Diamond removal threw unexpectedly; gateway frozen: ${String(err)}`);
      }

      if (!removal.success || removal.removedCount !== diamondCount) {
        intent.status = 'FAILED';
        intent.failureReason = 'Failed to remove diamonds from player inventory';
        try {
          this.commit();
        } catch (_) {
          // ignore cleanup commit failure
        }
        return fail('INSUFFICIENT_ITEMS', 'Failed to remove diamonds from player inventory');
      }

      acc.coins += coinsToCredit;
      acc.revision++;
      acc.updatedAt = Date.now();
      this.ledger.reserveDiamonds += diamondCount;
      intent.status = 'COMMITTED';

      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Storage failure during deposit commit: ${String(err)}`);
      }

      return ok({
        opId: intent.opId,
        accountId,
        diamondCount,
        coinsCredited: coinsToCredit,
        newBalanceCoins: acc.coins,
        reserveDiamonds: this.ledger.reserveDiamonds,
        timestamp: intent.timestamp,
      });
    });
  }

  public withdraw(accountId: string, coinAmount: number): EconomyResult<WithdrawReceipt> {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;

    if (!Number.isSafeInteger(coinAmount) || coinAmount < this.config.diamondToCoinRate) {
      return fail(
        'INVALID_AMOUNT',
        `Withdrawal coin amount must be >= ${this.config.diamondToCoinRate} coins`
      );
    }

    return this.locker.withLocks([`acc:${accountId}`, 'global:reserve'], () => {
      const acc = this.ledger.accounts.get(accountId);
      if (!acc) return fail('ACCOUNT_NOT_FOUND', `Account '${accountId}' not found`);

      const diamondsToDispense = Math.floor(coinAmount / this.config.diamondToCoinRate);
      const coinsToDebit = diamondsToDispense * this.config.diamondToCoinRate;
      const remainderCoins = coinAmount % this.config.diamondToCoinRate;

      if (acc.coins < coinsToDebit) {
        return fail('INSUFFICIENT_FUNDS', `Account has ${acc.coins} coins; requires ${coinsToDebit}`);
      }

      if (this.ledger.reserveDiamonds < diamondsToDispense) {
        return fail('INSUFFICIENT_RESERVE', 'Bank reserve has insufficient diamonds for withdrawal');
      }

      // Qualify player inventory capacity BEFORE taking coins
      const capacity = this.inventoryPort.getDiamondCapacity(accountId);
      if (capacity < diamondsToDispense) {
        return fail(
          'INSUFFICIENT_ITEM_SPACE',
          `Inventory capacity (${capacity}) is insufficient for ${diamondsToDispense} diamonds`
        );
      }

      // Qualify recovery capacity BEFORE taking coins or modifying reserve
      const capErr = this.checkRecoveryCapacity(accountId, 1);
      if (capErr) return capErr;

      // Persist intent BEFORE external inventory effects
      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent(
          'WITHDRAW',
          accountId,
          { coinAmount, coinsToDebit, diamondsToDispense, remainderCoins },
          [accountId]
        );
      } catch (err) {
        if (err instanceof EconomyError) {
          return fail(err.code, err.message, err.context);
        }
        return fail('STORAGE_ERROR', `Failed to persist withdraw intent: ${String(err)}`);
      }

      // Debit ledger balance and reserve
      acc.coins -= coinsToDebit;
      acc.revision++;
      acc.updatedAt = Date.now();
      this.ledger.reserveDiamonds -= diamondsToDispense;

      // Deliver diamonds to player inventory
      let dispenseSuccess = false;
      let dispenseError: unknown = undefined;
      try {
        const addResult = this.inventoryPort.addDiamonds(accountId, diamondsToDispense);
        dispenseSuccess = Boolean(addResult.success && addResult.addedCount === diamondsToDispense);
      } catch (err) {
        dispenseError = err;
        dispenseSuccess = false;
      }

      if (!dispenseSuccess) {
        // FAIL-CLOSED CRASH AMBIGUITY / QUARANTINE!
        // Uncertain error yields blocked incident with NO physical recovery item.
        const recoveryId = this.generateRecoveryId();

        this.ledger.recoveries.set(recoveryId, {
          recoveryId,
          ownerAccountId: accountId,
          opId: intent.opId,
          escrowSlotKey: '', // no physical recovery item in escrow
          itemPreview: {
            typeId: 'minecraft:diamond',
            amount: diamondsToDispense,
          },
          count: diamondsToDispense,
          reason: `WITHDRAW_DISPENSE_AMBIGUITY: ${dispenseError ? String(dispenseError) : 'External dispense failure'}`,
          status: 'BLOCKED',
          createdAt: Date.now(),
        });

        intent.status = 'QUARANTINED';
        intent.failureReason = 'Diamond dispense encountered external failure; placed into blocked quarantine';

        try {
          this.commit();
        } catch (err) {
          return fail('STORAGE_ERROR', `Storage failure during quarantine commit: ${String(err)}`);
        }

        return fail(
          'QUARANTINE_ERROR',
          `Diamond dispensing failed ambiguously. Dispense liability quarantined under recoveryId '${recoveryId}'.`,
          { recoveryId }
        );
      }

      intent.status = 'COMMITTED';
      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Storage failure during withdraw commit: ${String(err)}`);
      }

      return ok({
        opId: intent.opId,
        accountId,
        coinsDebited: coinsToDebit,
        diamondCountDispensed: diamondsToDispense,
        remainderCoins,
        newBalanceCoins: acc.coins,
        reserveDiamonds: this.ledger.reserveDiamonds,
        timestamp: intent.timestamp,
      });
    });
  }

  // ==========================================
  // STALL APIS (CLAIM, RENAME, ABANDON, FORECLOSE)
  // ==========================================

  public claimStall(
    accountId: string,
    stallId: string,
    displayName: string,
    location: StallLocation
  ): EconomyResult<StallRecord> {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;

    return this.locker.withLocks([`acc:${accountId}`, `stl:${stallId}`], () => {
      this.getOrCreateAccount(accountId, accountId);

      if (this.ledger.stalls.has(stallId)) {
        return fail('STALL_ALREADY_EXISTS', `Stall '${stallId}' is already claimed`);
      }

      try { if (!this.escrowPort.isStallEmpty(stallId)) return fail('ESCROW_ERROR', 'Stall storage is not clear; turnover refused'); }
      catch (error) { return fail('ESCROW_ERROR', `Storage unavailable: ${String(error)}`); }
      const existingStall = this.ledger.getStallByOwner(accountId);
      if (existingStall) {
        return fail(
          'STALL_LIMIT_EXCEEDED',
          `Account '${accountId}' already owns stall '${existingStall.stallId}' (max 1 stall/account)`
        );
      }

      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent('CLAIM_STALL', accountId, { stallId, location }, [accountId]);
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to persist claim stall intent: ${String(err)}`);
      }

      const stall: StallRecord = {
        status: 'ACTIVE',
        stallId,
        ownerAccountId: accountId,
        displayName: this.sanitizeDisplayName(displayName || stallId),
        location,
        revision: 1,
        lotIds: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      this.ledger.stalls.set(stallId, stall);
      intent.status = 'COMMITTED';
      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to commit stall claim: ${String(err)}`);
      }
      return ok(stall);
    });
  }

  public renameStall(accountId: string, stallId: string, newDisplayName: string): EconomyResult<StallRecord> {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;

    return this.locker.withLocks([`acc:${accountId}`, `stl:${stallId}`], () => {
      const stall = this.ledger.stalls.get(stallId);
      if (!stall) return fail('STALL_NOT_FOUND', `Stall '${stallId}' not found`);
      if (stall.ownerAccountId !== accountId) {
        return fail('STALL_NOT_OWNED', `Account '${accountId}' does not own stall '${stallId}'`);
      }

      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent(
          'RENAME_STALL',
          accountId,
          { stallId, newDisplayName },
          [accountId]
        );
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to persist rename stall intent: ${String(err)}`);
      }

      stall.displayName = this.sanitizeDisplayName(newDisplayName);
      stall.revision++;
      stall.updatedAt = Date.now();
      intent.status = 'COMMITTED';
      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to commit rename stall: ${String(err)}`);
      }
      return ok(stall);
    });
  }

  /**
   * Abandon safely assigns unsold active lots to owner recovery before releasing stall.
   * Serializes with buyLot by locking all active lot keys in deterministic order.
   */
  public abandonStall(accountId: string, stallId: string): EconomyResult<void> {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;

    const prelimStall = this.ledger.stalls.get(stallId);
    if (!prelimStall) return fail('STALL_NOT_FOUND', `Stall '${stallId}' not found`);
    if (prelimStall.ownerAccountId !== accountId) {
      return fail('STALL_NOT_OWNED', `Account '${accountId}' does not own stall '${stallId}'`);
    }

    // Deterministic locks across account, stall, and all lot IDs to serialize with buyLot
    const lotLockKeys = prelimStall.lotIds.map((id) => `lot:${id}`);
    const lockKeys = [`acc:${accountId}`, `stl:${stallId}`, ...lotLockKeys];

    return this.locker.withLocks(lockKeys, () => {
      const stall = this.ledger.stalls.get(stallId);
      if (!stall) return fail('STALL_NOT_FOUND', `Stall '${stallId}' not found`);
      if (stall.ownerAccountId !== accountId) {
        return fail('STALL_NOT_OWNED', `Account '${accountId}' does not own stall '${stallId}'`);
      }

      // Count active lots that require owner recovery
      let activeLotsCount = 0;
      for (const lotId of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId);
        if (lot && lot.status === 'ACTIVE') activeLotsCount++;
      }

      // Check recovery capacity guard
      if (activeLotsCount > 0) {
        const capErr = this.checkRecoveryCapacity(accountId, activeLotsCount);
        if (capErr) return capErr;
      }

      // Persist intent before effects
      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent(
          'ABANDON_STALL',
          accountId,
          { stallId, activeLotsCount },
          [accountId]
        );
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to persist abandon stall intent: ${String(err)}`);
      }

      // Safely move all unsold active lots to owner recovery before deleting stall
      for (const lotId of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId);
        if (lot && lot.status === 'ACTIVE') {
          lot.status = 'DELISTED';
          lot.revision++;
          lot.updatedAt = Date.now();

          const recoveryId = this.generateRecoveryId();
          const recSlotKey = lot.escrowSlotKey;
          let present = false;
          try { present = this.escrowPort.has(recSlotKey); }
          catch (error) { this.quarantineOperation(intent, `Abandon stock unavailable: ${String(error)}`); }

          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: accountId,
            opId: intent.opId,
            escrowSlotKey: recSlotKey,
            itemPreview: lot.itemPreview,
            count: lot.count,
            reason: 'STALL_ABANDONED',
            status: present ? 'PENDING' : 'BLOCKED',
            createdAt: Date.now(),
          });
        }
      }

      stall.status = 'DRAINING';
      stall.lotIds = [];
      stall.revision++;
      this.releaseDrainedStalls();
      if (intent.status !== 'QUARANTINED') intent.status = 'COMMITTED';
      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to commit stall abandonment: ${String(err)}`);
      }

      return ok(undefined);
    });
  }

  private releaseDrainedStalls(): void {
    for (const [id, stall] of this.ledger.stalls) {
      if (stall.status !== 'DRAINING') continue;
      const held = Array.from(this.ledger.recoveries.values()).some(r =>
        r.originStallId === id && (r.status === 'PENDING' || r.status === 'BLOCKED'));
      if (held || this.isAccountFenced(stall.ownerAccountId)) continue;
      try { if (this.escrowPort.isStallEmpty(id)) this.ledger.stalls.delete(id); }
      catch (_) { /* Storage unavailable is never proof of emptiness. */ }
    }
  }

  public forecloseStall(adminId: string, stallId: string, reason: string): EconomyResult<ForecloseReceipt> {
    const prelimStall = this.ledger.stalls.get(stallId);
    if (!prelimStall) return fail('STALL_NOT_FOUND', `Stall '${stallId}' not found`);

    const blocked = this.checkReady(prelimStall.ownerAccountId);
    if (blocked) return blocked;

    const lotLockKeys = prelimStall.lotIds.map((id) => `lot:${id}`);
    const lockKeys = [`stl:${stallId}`, ...lotLockKeys];

    return this.locker.withLocks(lockKeys, () => {
      const stall = this.ledger.stalls.get(stallId);
      if (!stall) return fail('STALL_NOT_FOUND', `Stall '${stallId}' not found`);

      let foreclosedCount = 0;
      let quarantinedCount = 0;
      for (const lotId of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId);
        if (lot && lot.status === 'ACTIVE') {
          foreclosedCount++;
          quarantinedCount += lot.count;
        }
      }

      const ownerAccountId = stall.ownerAccountId;
      if (foreclosedCount > 0) {
        const capErr = this.checkRecoveryCapacity(ownerAccountId, foreclosedCount);
        if (capErr) return capErr;
      }

      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent(
          'FORECLOSE_STALL',
          adminId,
          { stallId, ownerAccountId, reason, foreclosedCount, quarantinedCount },
          [ownerAccountId]
        );
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to persist foreclose stall intent: ${String(err)}`);
      }

      for (const lotId of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId);
        if (lot && lot.status === 'ACTIVE') {
          lot.status = 'FORECLOSED';
          lot.revision++;
          lot.updatedAt = Date.now();

          const recoveryId = this.generateRecoveryId();
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: lot.sellerAccountId,
            opId: intent.opId,
            escrowSlotKey: lot.escrowSlotKey,
            itemPreview: lot.itemPreview,
            count: lot.count,
            reason: `STALL_FORECLOSED: ${reason}`,
            status: 'PENDING',
            createdAt: Date.now(),
          });
        }
      }

      stall.status = 'DRAINING';
      stall.lotIds = [];
      stall.revision++;
      this.releaseDrainedStalls();
      intent.status = 'COMMITTED';
      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to commit foreclose stall: ${String(err)}`);
      }

      return ok({
        opId: intent.opId,
        stallId,
        ownerAccountId,
        lotsForeclosed: foreclosedCount,
        quarantinedItemCount: quarantinedCount,
        timestamp: intent.timestamp,
      });
    });
  }

  // ==========================================
  // SHOP LISTING APIS (LIST, REPRICE, DELIST, BUY)
  // ==========================================

  public listLot(
    sellerAccountId: string,
    stallId: string,
    item: TItem,
    priceCoins: number,
    count: number
  ): EconomyResult<ListReceipt> {
    const blocked = this.checkReady(sellerAccountId);
    if (blocked) return blocked;

    if (!Number.isSafeInteger(priceCoins) || priceCoins < this.config.minPriceCoins || priceCoins > this.config.maxPriceCoins) {
      return fail(
        'INVALID_PRICE',
        `Listing price must be between ${this.config.minPriceCoins} and ${this.config.maxPriceCoins} coins`
      );
    }

    if (!Number.isSafeInteger(count) || count < 1) {
      return fail('INVALID_AMOUNT', 'Listing count must be an integer >= 1');
    }

    return this.locker.withLocks([`acc:${sellerAccountId}`, `stl:${stallId}`], () => {
      const seller = this.getOrCreateAccount(sellerAccountId, sellerAccountId);
      const stall = this.ledger.stalls.get(stallId);
      if (!stall) return fail('STALL_NOT_FOUND', `Stall '${stallId}' not found`);
      if (stall.ownerAccountId !== sellerAccountId) {
        return fail('STALL_NOT_OWNED', `Account '${sellerAccountId}' does not own stall '${stallId}'`);
      }

      if (stall.status === 'DRAINING') return fail('STALL_NOT_OWNED', 'Stall is closing; collect remaining goods at the teller');

      let activeLots = 0;
      for (const lotId of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId);
        if (lot && lot.status === 'ACTIVE') activeLots++;
      }
      if (activeLots >= this.config.maxLotsPerStall) {
        return fail('LOT_LIMIT_EXCEEDED', `Stall reached maximum capacity of ${this.config.maxLotsPerStall} lots`);
      }

      // Refuse unsupported item types BEFORE removal from seller inventory
      const support = this.inventoryPort.isSupportedItem(item);
      if (!support.supported) {
        return fail('ITEM_TYPE_UNSUPPORTED', support.reason ?? 'Item type is unsupported for economy listing');
      }

      const preview = this.inventoryPort.createPreview(item);
      const lotId = this.generateLotId();
      const escrowSlotKey = `esc_${stallId}_${lotId}`;
      let intent: OperationRecord;

      try {
        intent = this.createAndPersistIntent(
          'LIST',
          sellerAccountId,
          { stallId, lotId, escrowSlotKey, priceCoins, count },
          [sellerAccountId]
        );
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to persist list intent: ${String(err)}`);
      }

      try { this.escrowPort.reserve(escrowSlotKey, stallId); }
      catch (error) {
        if (error instanceof EscrowCapacityError) {
          // This typed rejection guarantees no metadata or inventory effect.
          intent.status = 'FAILED';
          intent.failureReason = error.message;
          try { this.commit(); } catch (failure) { return fail('STORAGE_ERROR', `Failed to record full storage: ${String(failure)}`); }
          return fail('ESCROW_ERROR', error.message);
        }
        // Other errors may follow a metadata write. Preserve the intent.
        this.quarantineOperation(intent, `Storage reservation failed: ${String(error)}`);
        try { this.commit(); } catch (_) {}
        return fail('ESCROW_ERROR', `Storage reservation failed; listing held: ${String(error)}`);
      }

      let removal: { success: boolean; item?: TItem; errorReason?: string };
      try {
        removal = this.inventoryPort.removeItem(sellerAccountId, (it) => it === item, count);
      } catch (err) {
        this.freezeGateway(`removeItem threw unexpectedly during listLot: ${String(err)}`);
        this.quarantineOperation(intent, `Item removal threw unexpectedly: ${String(err)}`);
        try {
          this.commit();
        } catch (_) {}
        return fail('READ_ONLY_MODE', `Item removal threw unexpectedly; gateway frozen: ${String(err)}`);
      }

      if (!removal.success || !removal.item) {
        try { this.escrowPort.release(escrowSlotKey); } catch (error) { this.freezeGateway(`Reservation release failed: ${String(error)}`); }
        intent.status = 'FAILED';
        intent.failureReason = removal.errorReason ?? 'Failed to remove item from seller inventory';
        try {
          this.commit();
        } catch (_) {}
        return fail('INSUFFICIENT_ITEMS', removal.errorReason ?? 'Failed to remove item from seller inventory');
      }

      try {
        this.escrowPort.deposit(escrowSlotKey, removal.item);
      } catch (err) {
        this.freezeGateway(`escrow deposit threw unexpectedly during listLot: ${String(err)}`);
        this.quarantineOperation(intent, `Escrow deposit threw unexpectedly: ${String(err)}`);
        try {
          this.commit();
        } catch (_) {}
        return fail('READ_ONLY_MODE', `Escrow deposit threw unexpectedly; gateway frozen: ${String(err)}`);
      }

      const lotRecord: LotRecord = {
        lotId,
        stallId,
        sellerAccountId,
        priceCoins,
        count,
        escrowSlotKey,
        itemPreview: preview,
        revision: 1,
        status: 'ACTIVE',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      this.ledger.lots.set(lotId, lotRecord);
      stall.lotIds.push(lotId);
      stall.updatedAt = Date.now();

      let milestonePending = false;
      if (!seller.hasListedBefore) {
        seller.hasListedBefore = true;
        seller.firstListingMilestonePending = true;
        milestonePending = true;
        seller.revision++;
        seller.updatedAt = Date.now();
      }

      intent.status = 'COMMITTED';
      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to commit list lot: ${String(err)}`);
      }

      return ok({
        opId: intent.opId,
        stallId,
        lotId,
        sellerAccountId,
        priceCoins,
        count,
        escrowSlotKey,
        itemPreview: preview,
        firstListingMilestonePending: milestonePending,
        timestamp: intent.timestamp,
      });
    });
  }

  public repriceLot(
    sellerAccountId: string,
    lotId: string,
    newPriceCoins: number,
    expectedRevision?: number
  ): EconomyResult<LotRecord> {
    const blocked = this.checkReady(sellerAccountId);
    if (blocked) return blocked;

    if (!Number.isSafeInteger(newPriceCoins) || newPriceCoins < this.config.minPriceCoins || newPriceCoins > this.config.maxPriceCoins) {
      return fail(
        'INVALID_PRICE',
        `New price must be between ${this.config.minPriceCoins} and ${this.config.maxPriceCoins} coins`
      );
    }

    return this.locker.withLocks([`acc:${sellerAccountId}`, `lot:${lotId}`], () => {
      const lot = this.ledger.lots.get(lotId);
      if (!lot) return fail('LOT_NOT_FOUND', `Lot '${lotId}' not found`);
      if (lot.sellerAccountId !== sellerAccountId) {
        return fail('LOT_NOT_OWNED', `Account '${sellerAccountId}' does not own lot '${lotId}'`);
      }
      if (lot.status !== 'ACTIVE') {
        return fail('LOT_NOT_ACTIVE', `Lot '${lotId}' is not active`);
      }

      if (expectedRevision !== undefined && lot.revision !== expectedRevision) {
        return fail('STALE_REVISION', `Stale revision: expected ${expectedRevision}, actual is ${lot.revision}`);
      }

      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent('REPRICE', sellerAccountId, { lotId, newPriceCoins }, [sellerAccountId]);
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to persist reprice intent: ${String(err)}`);
      }

      lot.priceCoins = newPriceCoins;
      lot.revision++;
      lot.updatedAt = Date.now();
      intent.status = 'COMMITTED';

      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to commit reprice: ${String(err)}`);
      }

      return ok(lot);
    });
  }

  public delistLot(
    sellerAccountId: string,
    lotId: string,
    expectedRevision?: number
  ): EconomyResult<DelistReceipt> {
    const blocked = this.checkReady(sellerAccountId);
    if (blocked) return blocked;

    const preliminary = this.ledger.lots.get(lotId);
    if (!preliminary) return fail('LOT_NOT_FOUND', `Lot '${lotId}' not found`);
    return this.locker.withLocks([`acc:${sellerAccountId}`, `lot:${lotId}`, `stl:${preliminary.stallId}`, `esc:${preliminary.escrowSlotKey}`], () => {
      const lot = this.ledger.lots.get(lotId);
      if (!lot) return fail('LOT_NOT_FOUND', `Lot '${lotId}' not found`);
      if (lot.sellerAccountId !== sellerAccountId) {
        return fail('LOT_NOT_OWNED', `Account '${sellerAccountId}' does not own lot '${lotId}'`);
      }
      if (lot.status !== 'ACTIVE') {
        return fail('LOT_NOT_ACTIVE', `Lot '${lotId}' is not active`);
      }

      if (expectedRevision !== undefined && lot.revision !== expectedRevision) {
        return fail('STALE_REVISION', `Stale revision: expected ${expectedRevision}, actual ${lot.revision}`);
      }

      const escrowItem = this.escrowPort.peek(lot.escrowSlotKey);
      if (!escrowItem) {
        return fail('ESCROW_ERROR', `Missing escrow item at slot '${lot.escrowSlotKey}'`);
      }

      // Qualify seller inventory capacity BEFORE removing from escrow
      const capacity = this.inventoryPort.getAvailableCapacity(sellerAccountId, escrowItem, lot.count);
      if (capacity < lot.count) {
        return fail('INSUFFICIENT_ITEM_SPACE', 'Seller inventory has insufficient space to receive delisted item');
      }

      // Qualify recovery capacity BEFORE effects
      const capErr = this.checkRecoveryCapacity(sellerAccountId, 1);
      if (capErr) return capErr;

      // Persist intent before effects
      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent('DELIST', sellerAccountId, { lotId, count: lot.count }, [sellerAccountId]);
      } catch (err) {
        if (err instanceof EconomyError) {
          return fail(err.code, err.message, err.context);
        }
        return fail('STORAGE_ERROR', `Failed to persist delist intent: ${String(err)}`);
      }

      let item: TItem;
      try {
        item = this.escrowPort.withdraw(lot.escrowSlotKey);
      } catch (err) {
        this.quarantineOperation(intent, `Escrow withdraw threw: ${String(err)}`);
        try {
          this.commit(true);
        } catch (_) {}
        this.freezeGateway(`Escrow withdraw threw during delist: ${String(err)}`);
        return fail('READ_ONLY_MODE', `Escrow withdrawal threw unexpectedly; gateway frozen: ${String(err)}`);
      }

      let addRes: ItemDeliveryResult<TItem> | undefined;
      let addException: unknown = undefined;

      try {
        addRes = this.inventoryPort.addItem(sellerAccountId, item);
      } catch (err) {
        addException = err;
      }

      // 1. Ambiguous delivery / exception: uncertain error yields blocked incident with no whole-item recreation
      if (addException !== undefined) {
        const recoveryId = this.generateRecoveryId();

        this.ledger.recoveries.set(recoveryId, {
          recoveryId,
          originStallId: lot.stallId,
          ownerAccountId: sellerAccountId,
          opId: intent.opId,
          escrowSlotKey: '', // no physical recovery item in escrow
          itemPreview: lot.itemPreview,
          count: lot.count,
          reason: `DELIST_DELIVERY_AMBIGUITY: ${String(addException)}`,
          status: 'BLOCKED',
          createdAt: Date.now(),
        });

        lot.status = 'DELISTED';
        lot.revision++;
        lot.updatedAt = Date.now();
        intent.status = 'QUARANTINED';
        intent.failureReason = 'Delist delivery ambiguous; incident blocked pending investigation';

        try {
          this.commit();
        } catch (err) {
          return fail('STORAGE_ERROR', `Storage failure during delist quarantine commit: ${String(err)}`);
        }

        return fail(
          'QUARANTINE_ERROR',
          `Delist delivery failed ambiguously; incident quarantined under recoveryId '${recoveryId}'`,
          { recoveryId }
        );
      }

      // 2. Partial delivery with validated remainder: accept ONLY actual proven remainderItem, no fallback clone
      const remainderVal = this.validateDelivery(addRes, lot.count);
      if (!remainderVal.valid || remainderVal.remainderCount > 0) {
        const recoveryId = this.generateRecoveryId();
        const recSlotKey = lot.escrowSlotKey;

        if (remainderVal.valid && remainderVal.remainderItem !== undefined && remainderVal.remainderCount > 0) {
          try {
            this.escrowPort.deposit(recSlotKey, remainderVal.remainderItem);
          } catch (err) {
            this.freezeGateway(`Escrow deposit threw during delist remainder: ${String(err)}`);
            this.quarantineOperation(intent, `Escrow deposit threw: ${String(err)}`);
            try {
              this.commit();
            } catch (_) {}
            return fail('READ_ONLY_MODE', `Escrow deposit threw unexpectedly; gateway frozen: ${String(err)}`);
          }

          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: sellerAccountId,
            opId: intent.opId,
            escrowSlotKey: recSlotKey,
            itemPreview: lot.itemPreview,
            count: remainderVal.remainderCount,
            reason: 'DELIST_PARTIAL_DELIVERY_REMAINDER',
            status: 'PENDING',
            createdAt: Date.now(),
          });
        } else {
          // Absent, ambiguous, or contradictory remainder => BLOCKED, no fallback clone, no escrow deposit
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: sellerAccountId,
            opId: intent.opId,
            escrowSlotKey: '',
            itemPreview: lot.itemPreview,
            count: remainderVal.remainderCount,
            reason: `DELIST_PARTIAL_AMBIGUITY: ${remainderVal.reason ?? 'Contradictory or absent remainder'}`,
            status: 'BLOCKED',
            createdAt: Date.now(),
          });
        }

        lot.status = 'DELISTED';
        lot.revision++;
        lot.updatedAt = Date.now();
        intent.status = remainderVal.valid ? 'COMMITTED' : 'QUARANTINED';

        try {
          this.commit();
        } catch (err) {
          return fail('STORAGE_ERROR', `Storage failure during delist partial commit: ${String(err)}`);
        }

        return fail(
          'QUARANTINE_ERROR',
          `Delist partially delivered (${remainderVal.deliveredCount} delivered, ${remainderVal.remainderCount} in recovery)`,
          { recoveryId, deliveredCount: remainderVal.deliveredCount, remainderCount: remainderVal.remainderCount }
        );
      }

      // 3. Full delivery success
      try { this.escrowPort.release(lot.escrowSlotKey); }
      catch (error) { this.quarantineOperation(intent, `Release failed: ${String(error)}`); this.freezeGateway('Escrow release failed'); try {this.commit(true);} catch (_) {} return fail('READ_ONLY_MODE', 'Delivery recorded for investigation; storage release failed'); }
      lot.status = 'DELISTED';
      lot.revision++;
      lot.updatedAt = Date.now();
      intent.status = 'COMMITTED';

      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Storage failure during delist commit: ${String(err)}`);
      }

      return ok({
        opId: intent.opId,
        stallId: lot.stallId,
        lotId,
        sellerAccountId,
        returnedCount: lot.count,
        timestamp: intent.timestamp,
      });
    });
  }

  public buyLot(
    buyerAccountId: string,
    lotId: string,
    options?: { expectedRevision?: number; expectedPrice?: number }
  ): EconomyResult<BuyReceipt> {
    const buyerBlocked = this.checkReady(buyerAccountId);
    if (buyerBlocked) return buyerBlocked;

    const prelimLot = this.ledger.lots.get(lotId);
    if (!prelimLot) return fail('LOT_NOT_FOUND', `Lot '${lotId}' not found`);

    const sellerBlocked = this.checkReady(prelimLot.sellerAccountId);
    if (sellerBlocked) return sellerBlocked;

    const lockKeys = [
      `acc:${buyerAccountId}`,
      `acc:${prelimLot.sellerAccountId}`,
      `lot:${lotId}`,
      `stl:${prelimLot.stallId}`,
      `esc:${prelimLot.escrowSlotKey}`,
    ];

    return this.locker.withLocks(lockKeys, () => {
      const lot = this.ledger.lots.get(lotId);
      if (!lot) return fail('LOT_NOT_FOUND', `Lot '${lotId}' not found`);
      if (lot.status !== 'ACTIVE') {
        return fail('LOT_NOT_ACTIVE', `Lot '${lotId}' is no longer active (status: ${lot.status})`);
      }

      if (options?.expectedRevision !== undefined && lot.revision !== options.expectedRevision) {
        return fail('STALE_REVISION', `Stale lot revision: expected ${options.expectedRevision}, actual ${lot.revision}`);
      }
      if (options?.expectedPrice !== undefined && lot.priceCoins !== options.expectedPrice) {
        return fail('STALE_PRICE', `Stale lot price: expected ${options.expectedPrice}, actual ${lot.priceCoins}`);
      }

      if (buyerAccountId === lot.sellerAccountId) {
        return fail('CANNOT_BUY_OWN_LOT', 'Sellers cannot purchase their own lots');
      }

      const buyer = this.getOrCreateAccount(buyerAccountId, buyerAccountId);
      if (buyer.coins < lot.priceCoins) {
        return fail('INSUFFICIENT_FUNDS', `Buyer has ${buyer.coins} coins; lot requires ${lot.priceCoins} coins`);
      }

      const seller = this.getOrCreateAccount(lot.sellerAccountId, lot.sellerAccountId);
      if (totalWealth(seller) + lot.priceCoins > this.config.maxBalanceCoins) {
        return fail('BALANCE_OVERFLOW', 'Seller account would exceed maximum balance cap');
      }
      if (!Number.isSafeInteger(seller.lifetimeSalesCoins + lot.priceCoins)) {
        return fail('BALANCE_OVERFLOW', 'Lifetime sales counter exceeds exact integer capacity');
      }

      const escrowItem = this.escrowPort.peek(lot.escrowSlotKey);
      if (!escrowItem) {
        return fail('ESCROW_ERROR', `Missing escrow item for lot '${lotId}'`);
      }

      const capacity = this.inventoryPort.getAvailableCapacity(buyerAccountId, escrowItem, lot.count);
      if (capacity < lot.count) {
        return fail(
          'INSUFFICIENT_ITEM_SPACE',
          `Buyer inventory only has capacity for ${capacity} items; requires ${lot.count}`
        );
      }

      // Qualify recovery capacity BEFORE taking coins or modifying escrow
      const capErr = this.checkRecoveryCapacity(buyerAccountId, 1);
      if (capErr) return capErr;

      // Persist intent before effects
      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent(
          'BUY',
          buyerAccountId,
          {
            stallId: lot.stallId,
            lotId,
            sellerAccountId: lot.sellerAccountId,
            priceCoins: lot.priceCoins,
            count: lot.count,
          },
          [buyerAccountId, lot.sellerAccountId]
        );
      } catch (err) {
        if (err instanceof EconomyError) {
          return fail(err.code, err.message, err.context);
        }
        return fail('STORAGE_ERROR', `Failed to persist buy intent: ${String(err)}`);
      }

      // Strictly conserved coin transfer
      buyer.coins -= lot.priceCoins;
      buyer.revision++;
      buyer.updatedAt = Date.now();

      seller.pendingCoins += lot.priceCoins;
      seller.lifetimeSalesCoins += lot.priceCoins;
      seller.revision++;
      seller.updatedAt = Date.now();

      let item: TItem;
      try {
        item = this.escrowPort.withdraw(lot.escrowSlotKey);
      } catch (err) {
        this.quarantineOperation(intent, `Escrow withdraw threw: ${String(err)}`);
        try {
          this.commit(true);
        } catch (_) {}
        this.freezeGateway(`Escrow withdraw threw during buy: ${String(err)}`);
        return fail('READ_ONLY_MODE', `Escrow withdrawal threw unexpectedly; gateway frozen: ${String(err)}`);
      }

      let addRes: ItemDeliveryResult<TItem> | undefined;
      let addException: unknown = undefined;

      try {
        addRes = this.inventoryPort.addItem(buyerAccountId, item);
      } catch (err) {
        addException = err;
      }

      let recoveryId: string | undefined;

      // 1. Ambiguous delivery / exception: uncertain error yields blocked incident with no whole-item recreation
      if (addException !== undefined) {
        recoveryId = this.generateRecoveryId();

        this.ledger.recoveries.set(recoveryId, {
          recoveryId,
          originStallId: lot.stallId,
          ownerAccountId: buyerAccountId,
          opId: intent.opId,
          escrowSlotKey: '', // no physical recovery item in escrow
          itemPreview: lot.itemPreview,
          count: lot.count,
          reason: `BUY_DELIVERY_AMBIGUITY: ${String(addException)}`,
          status: 'BLOCKED',
          createdAt: Date.now(),
        });

        lot.status = 'SOLD';
        lot.revision++;
        lot.updatedAt = Date.now();
        intent.status = 'QUARANTINED';
        intent.failureReason = 'Buyer item delivery ambiguous; incident blocked pending investigation';

        try {
          this.commit();
        } catch (err) {
          return fail('STORAGE_ERROR', `Storage failure during buy quarantine commit: ${String(err)}`);
        }

        return ok({
          opId: intent.opId,
          stallId: lot.stallId,
          lotId,
          buyerAccountId,
          sellerAccountId: lot.sellerAccountId,
          priceCoins: lot.priceCoins,
          count: lot.count,
          quarantined: true,
          recoveryId,
          timestamp: intent.timestamp,
        });
      }

      // 2. Partial delivery with validated remainder: accept ONLY actual proven remainderItem, no fallback clone
      const remainderVal = this.validateDelivery(addRes, lot.count);
      if (!remainderVal.valid || remainderVal.remainderCount > 0) {
        recoveryId = this.generateRecoveryId();
        const recSlotKey = lot.escrowSlotKey;

        if (remainderVal.valid && remainderVal.remainderItem !== undefined && remainderVal.remainderCount > 0) {
          try {
            this.escrowPort.deposit(recSlotKey, remainderVal.remainderItem);
          } catch (err) {
            this.freezeGateway(`Escrow deposit threw during buy remainder: ${String(err)}`);
            this.quarantineOperation(intent, `Escrow deposit threw: ${String(err)}`);
            try {
              this.commit();
            } catch (_) {}
            return fail('READ_ONLY_MODE', `Escrow deposit threw unexpectedly; gateway frozen: ${String(err)}`);
          }

          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: buyerAccountId,
            opId: intent.opId,
            escrowSlotKey: recSlotKey,
            itemPreview: lot.itemPreview,
            count: remainderVal.remainderCount,
            reason: 'BUY_PARTIAL_DELIVERY_REMAINDER',
            status: 'PENDING',
            createdAt: Date.now(),
          });
        } else {
          // Absent, ambiguous, or contradictory remainder => BLOCKED, no fallback clone, no escrow deposit
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: buyerAccountId,
            opId: intent.opId,
            escrowSlotKey: '',
            itemPreview: lot.itemPreview,
            count: remainderVal.remainderCount,
            reason: `BUY_PARTIAL_AMBIGUITY: ${remainderVal.reason ?? 'Contradictory or absent remainder'}`,
            status: 'BLOCKED',
            createdAt: Date.now(),
          });
        }

        lot.status = 'SOLD';
        lot.revision++;
        lot.updatedAt = Date.now();
        intent.status = remainderVal.valid ? 'COMMITTED' : 'QUARANTINED';

        try {
          this.commit();
        } catch (err) {
          return fail('STORAGE_ERROR', `Storage failure during buy partial commit: ${String(err)}`);
        }

        return ok({
          opId: intent.opId,
          stallId: lot.stallId,
          lotId,
          buyerAccountId,
          sellerAccountId: lot.sellerAccountId,
          priceCoins: lot.priceCoins,
          count: lot.count,
          quarantined: true,
          recoveryId,
          timestamp: intent.timestamp,
        });
      }

      // 3. Full delivery success
      try { this.escrowPort.release(lot.escrowSlotKey); }
      catch (error) { this.quarantineOperation(intent, `Release failed: ${String(error)}`); this.freezeGateway('Escrow release failed'); try {this.commit(true);} catch (_) {} return fail('READ_ONLY_MODE', 'Delivery recorded for investigation; storage release failed'); }
      lot.status = 'SOLD';
      lot.revision++;
      lot.updatedAt = Date.now();
      intent.status = 'COMMITTED';

      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Storage failure during buy commit: ${String(err)}`);
      }

      return ok({
        opId: intent.opId,
        stallId: lot.stallId,
        lotId,
        buyerAccountId,
        sellerAccountId: lot.sellerAccountId,
        priceCoins: lot.priceCoins,
        count: lot.count,
        quarantined: false,
        timestamp: intent.timestamp,
      });
    });
  }

  // ==========================================
  // RECOVERY & OWNER CLAIMS
  // ==========================================

  public getRecoveryEntries(accountId: string): QuarantineRecord[] {
    const list: QuarantineRecord[] = [];
    for (const rec of this.ledger.recoveries.values()) {
      if (rec.ownerAccountId === accountId) {
        list.push(rec);
      }
    }
    return list;
  }

  public claimRecoveryItem(accountId: string, recoveryId: string): EconomyResult<ClaimRecoveryReceipt> {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;

    const preliminary = this.ledger.recoveries.get(recoveryId);
    if (!preliminary) return fail('RECOVERY_NOT_FOUND', `Recovery entry '${recoveryId}' not found`);
    const lockKeys = [`acc:${accountId}`, `rec:${recoveryId}`, `esc:${preliminary.escrowSlotKey}`];
    if (preliminary.originStallId) lockKeys.push(`stl:${preliminary.originStallId}`);
    return this.locker.withLocks(lockKeys, () => {
      const rec = this.ledger.recoveries.get(recoveryId);
      if (!rec) return fail('RECOVERY_NOT_FOUND', `Recovery entry '${recoveryId}' not found`);
      if (rec.ownerAccountId !== accountId) {
        return fail('RECOVERY_NOT_FOUND', `Recovery entry '${recoveryId}' belongs to another account`);
      }
      if (rec.status === 'BLOCKED') {
        return fail(
          'QUARANTINE_ERROR',
          `Recovery entry '${recoveryId}' is blocked for investigation and cannot be claimed automatically`
        );
      }
      if (rec.status !== 'PENDING') {
        return fail('RECOVERY_ALREADY_CLAIMED', `Recovery entry '${recoveryId}' is already ${rec.status}`);
      }

      if (!rec.escrowSlotKey || !this.escrowPort.has(rec.escrowSlotKey)) {
        return fail('ESCROW_ERROR', `No untouched physical escrow item exists for recovery slot '${rec.escrowSlotKey}'`);
      }

      const escrowItem = this.escrowPort.peek(rec.escrowSlotKey);
      if (!escrowItem) {
        return fail('ESCROW_ERROR', `Missing item in escrow slot '${rec.escrowSlotKey}'`);
      }

      const capacity = this.inventoryPort.getAvailableCapacity(accountId, escrowItem, rec.count);
      if (capacity < rec.count) {
        return fail(
          'INSUFFICIENT_ITEM_SPACE',
          `Inventory capacity (${capacity}) is insufficient for ${rec.count} items`
        );
      }

      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent('RECOVERY_CLAIM', accountId, { recoveryId, count: rec.count }, [accountId]);
      } catch (err) {
        if (err instanceof EconomyError) {
          return fail(err.code, err.message, err.context);
        }
        return fail('STORAGE_ERROR', `Failed to persist recovery claim intent: ${String(err)}`);
      }

      let item: TItem;
      try {
        item = this.escrowPort.withdraw(rec.escrowSlotKey);
      } catch (err) {
        this.freezeGateway(`Escrow withdraw threw during claim: ${String(err)}`);
        this.quarantineOperation(intent, `Escrow withdraw threw: ${String(err)}`);
        try {
          this.commit();
        } catch (_) {}
        return fail('READ_ONLY_MODE', `Escrow withdrawal threw unexpectedly; gateway frozen: ${String(err)}`);
      }

      let addRes: ItemDeliveryResult<TItem> | undefined;
      let addException: unknown = undefined;

      try {
        addRes = this.inventoryPort.addItem(accountId, item);
      } catch (err) {
        addException = err;
      }

      // If exception occurred during claim delivery: mark BLOCKED with NO physical item in escrow
      if (addException !== undefined) {
        rec.status = 'BLOCKED';
        rec.escrowSlotKey = '';
        rec.reason = `CLAIM_DELIVERY_AMBIGUITY: ${String(addException)}`;
        intent.status = 'QUARANTINED';
        intent.failureReason = 'Recovery claim delivery ambiguous; entry blocked';
        try {
          this.commit();
        } catch (_) {}
        return fail('QUARANTINE_ERROR', 'Delivery failed ambiguously during recovery claim; incident blocked');
      }

      const remainderVal = this.validateDelivery(addRes, rec.count);
      if (!remainderVal.valid || remainderVal.remainderCount > 0) {

        if (remainderVal.valid && remainderVal.remainderItem !== undefined && remainderVal.remainderCount > 0) {
          try {
            this.escrowPort.deposit(rec.escrowSlotKey, remainderVal.remainderItem);
          } catch (err) {
            this.freezeGateway(`Escrow deposit threw during claim remainder: ${String(err)}`);
            this.quarantineOperation(intent, `Escrow deposit threw: ${String(err)}`);
            try {
              this.commit();
            } catch (_) {}
            return fail('READ_ONLY_MODE', `Escrow deposit threw unexpectedly; gateway frozen: ${String(err)}`);
          }
          rec.count = remainderVal.remainderCount;
          rec.status = 'PENDING';
        } else {
          // Contradictory/absent remainder -> BLOCKED, no fallback clone, no escrow deposit
          rec.count = remainderVal.remainderCount;
          rec.status = 'BLOCKED';
          rec.escrowSlotKey = '';
          rec.reason = `CLAIM_PARTIAL_AMBIGUITY: ${remainderVal.reason ?? 'Contradictory or absent remainder'}`;
        }

        intent.status = remainderVal.valid ? 'COMMITTED' : 'QUARANTINED';
        try {
          this.commit();
        } catch (err) {
          return fail('STORAGE_ERROR', `Storage failure during partial claim commit: ${String(err)}`);
        }

        if (!remainderVal.valid) return fail('QUARANTINE_ERROR', 'Recovery delivery evidence is contradictory or incomplete; incident blocked', {recoveryId});
        return ok({
          opId: intent.opId,
          recoveryId,
          accountId,
          count: remainderVal.deliveredCount,
          timestamp: intent.timestamp,
        });
      }

      try { this.escrowPort.release(rec.escrowSlotKey); }
      catch (error) { this.quarantineOperation(intent, `Recovery release failed: ${String(error)}`); this.freezeGateway('Recovery release failed'); try {this.commit(true);} catch (_) {} return fail('READ_ONLY_MODE', 'Recovery requires investigation'); }
      rec.status = 'CLAIMED';
      rec.claimedAt = Date.now();
      this.releaseDrainedStalls();
      intent.status = 'COMMITTED';

      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Storage failure during claim commit: ${String(err)}`);
      }

      return ok({
        opId: intent.opId,
        recoveryId,
        accountId,
        count: rec.count,
        timestamp: intent.timestamp,
      });
    });
  }

  public reviewRecoveryIncident(
    adminId: string,
    recoveryId: string,
    action: 'APPROVE' | 'REJECT'
  ): EconomyResult<QuarantineRecord> {
    const recCheck = this.ledger.recoveries.get(recoveryId);
    if (!recCheck) return fail('RECOVERY_NOT_FOUND', `Recovery entry '${recoveryId}' not found`);

    const blocked = this.checkReady(recCheck.ownerAccountId);
    if (blocked) return blocked;

    return this.locker.withLocks([`rec:${recoveryId}`], () => {
      const rec = this.ledger.recoveries.get(recoveryId);
      if (!rec) return fail('RECOVERY_NOT_FOUND', `Recovery entry '${recoveryId}' not found`);
      if (rec.status !== 'BLOCKED') {
        return fail('QUARANTINE_ERROR', `Recovery entry '${recoveryId}' is not blocked (status: ${rec.status})`);
      }

      if (action === 'APPROVE') {
        // MUST NEVER make claimable or APPROVE absent proven untouched existing escrow!
        // Admin APPROVE alone is NOT proof of item not delivered!
        if (!rec.escrowSlotKey || !this.escrowPort.has(rec.escrowSlotKey)) {
          return fail(
            'QUARANTINE_ERROR',
            `Cannot approve recovery entry '${recoveryId}': absent proven untouched existing escrow item`
          );
        }
      }

      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent('ADMIN_TAKE', adminId, { recoveryId, action });
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to persist review intent: ${String(err)}`);
      }

      rec.status = action === 'APPROVE' ? 'PENDING' : 'WRITTEN_OFF';
      rec.reason = `${rec.reason} [REVIEWED: ${action} by ${adminId}]`;
      intent.status = 'COMMITTED';

      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to commit incident review: ${String(err)}`);
      }

      return ok(rec);
    });
  }

  // ==========================================
  // BACKED ADMIN GIVE / TAKE
  // ==========================================

  public adminGiveCoins(
    adminId: string,
    targetAccountId: string,
    amount: number,
    reason: string
  ): EconomyResult<AdminReceipt> {
    const blocked = this.checkReady(targetAccountId);
    if (blocked) return blocked;

    if (!Number.isSafeInteger(amount) || amount <= 0 || amount % this.config.diamondToCoinRate !== 0) {
      return fail(
        'INVALID_AMOUNT',
        `Admin give amount must be a positive integer multiple of ${this.config.diamondToCoinRate}`
      );
    }

    return this.locker.withLocks([`acc:${targetAccountId}`, 'global:reserve'], () => {
      const target = this.getOrCreateAccount(targetAccountId, targetAccountId);

      if (totalWealth(target) + amount > this.config.maxBalanceCoins) {
        return fail('BALANCE_OVERFLOW', `Target account would exceed balance cap of ${this.config.maxBalanceCoins}`);
      }

      const reserveIncrease = amount / this.config.diamondToCoinRate;

      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent(
          'ADMIN_GIVE',
          adminId,
          { targetAccountId, amount, reason, reserveIncrease },
          [targetAccountId]
        );
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to persist admin give intent: ${String(err)}`);
      }

      target.coins += amount;
      target.revision++;
      target.updatedAt = Date.now();
      this.ledger.reserveDiamonds += reserveIncrease;
      intent.status = 'COMMITTED';

      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Storage failure during admin give commit: ${String(err)}`);
      }

      return ok({
        opId: intent.opId,
        targetAccountId,
        amountCoins: amount,
        reserveChangeDiamonds: reserveIncrease,
        newBalanceCoins: target.coins,
        newReserveDiamonds: this.ledger.reserveDiamonds,
        timestamp: intent.timestamp,
      });
    });
  }

  public adminTakeCoins(
    adminId: string,
    targetAccountId: string,
    amount: number,
    reason: string
  ): EconomyResult<AdminReceipt> {
    const blocked = this.checkReady(targetAccountId);
    if (blocked) return blocked;

    if (!Number.isSafeInteger(amount) || amount <= 0 || amount % this.config.diamondToCoinRate !== 0) {
      return fail(
        'INVALID_AMOUNT',
        `Admin take amount must be a positive integer multiple of ${this.config.diamondToCoinRate}`
      );
    }

    return this.locker.withLocks([`acc:${targetAccountId}`, 'global:reserve'], () => {
      const target = this.ledger.accounts.get(targetAccountId);
      if (!target) return fail('ACCOUNT_NOT_FOUND', `Account '${targetAccountId}' not found`);

      if (totalWealth(target) < amount) {
        return fail('INSUFFICIENT_FUNDS', `Target account has ${target.coins} coins; requires ${amount}`);
      }

      const reserveDecrease = amount / this.config.diamondToCoinRate;
      if (this.ledger.reserveDiamonds < reserveDecrease) {
        return fail('INSUFFICIENT_RESERVE', 'Bank reserve has insufficient diamonds for backed deduction');
      }

      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent(
          'ADMIN_TAKE',
          adminId,
          { targetAccountId, amount, reason, reserveDecrease },
          [targetAccountId]
        );
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to persist admin take intent: ${String(err)}`);
      }

      const fromAvailable = Math.min(target.coins, amount);
      target.coins -= fromAvailable;
      target.pendingCoins -= amount - fromAvailable;
      target.revision++;
      target.updatedAt = Date.now();
      this.ledger.reserveDiamonds -= reserveDecrease;
      intent.status = 'COMMITTED';

      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Storage failure during admin take commit: ${String(err)}`);
      }

      return ok({
        opId: intent.opId,
        targetAccountId,
        amountCoins: amount,
        reserveChangeDiamonds: -reserveDecrease,
        newBalanceCoins: target.coins,
        newReserveDiamonds: this.ledger.reserveDiamonds,
        timestamp: intent.timestamp,
      });
    });
  }

  // ==========================================
  // RANKINGS & BROADCAST DATA
  // ==========================================

  public getLeaderboard(limit = 100): LeaderboardEntry[] {
    return this.ledger.getLeaderboard(limit);
  }

  public getChatTopAccounts(): LeaderboardEntry[] {
    return this.ledger.getChatTopAccounts();
  }

  public getHologramTopAccounts(): LeaderboardEntry[] {
    return this.ledger.getHologramTopAccounts();
  }

  // ==========================================
  // DIAGNOSTICS & AUDITING
  // ==========================================

  public getDiagnostics(): DiagnosticsReport {
    const diag = this.ledger.getDiagnostics(this.shardBytesUsage);
    const extraWarnings = [...diag.warnings];
    if (this.frozen) {
      extraWarnings.push(`GATEWAY_FROZEN: ${this.freezeReason ?? 'storage write failure'}`);
    }
    if (this.fencedOpIds.size > 0) {
      extraWarnings.push(`INTERRUPTED_OPERATIONS_FENCED: ${this.fencedOpIds.size} interrupted operation(s) fenced on startup`);
    }
    if (this.fencedAccounts.size > 0) {
      extraWarnings.push(`FENCED_ACCOUNTS: ${this.fencedAccounts.size} account(s) fenced pending explicit reconciliation`);
    }
    return {
      ...diag,
      healthy: !this.ledger.corrupted && !this.frozen && this.fencedOpIds.size === 0 && diag.invariantHolds,
      warnings: extraWarnings,
    };
  }

  public getAuditLog(limit = 50): OperationRecord[] {
    return this.ledger.operations.slice(-limit);
  }

  // ==========================================
  // INTERNAL HELPERS
  // ==========================================

  private sanitizeDisplayName(name: string): string {
    const trimmed = name.trim().replace(/§[0-9a-fk-or]/gi, '');
    const clean = trimmed.length > 0 ? trimmed : 'Unknown';
    return clean.slice(0, this.config.maxDisplayNameLength);
  }

  private generateOpId(type: OperationType): string {
    return `op_${type.toLowerCase()}_${Date.now()}_${++this.opSeq}`;
  }

  private generateLotId(): string {
    return `lot_${Date.now()}_${++this.lotSeq}`;
  }

  private generateRecoveryId(): string {
    return `rec_${Date.now()}_${++this.recSeq}`;
  }
}
