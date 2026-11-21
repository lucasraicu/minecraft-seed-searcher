/**
 * Central Bank & Player Economy - Economy Engine
 * Pure TypeScript authoritative domain engine for all economy operations.
 * Strictly synchronous, deadlock-free, fail-closed on external ambiguity.
 */

import { Ledger } from './ledger.js';
import { ResourceLocker } from './locks.js';
import type { EscrowPort, InventoryPort, StoragePort } from './ports.js';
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
  OperationStatus,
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

  /**
   * Initializes the engine by synchronously loading and parsing state.
   * If corruption is detected, enters read-only mode and records actionable diagnostics.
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
      }
      return ok(this.ledger.getDiagnostics(this.shardBytesUsage));
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.ledger.markCorrupted(reason);
      return fail('CORRUPTED_DATA', `Failed to initialize economy ledger: ${reason}`, {
        error: reason,
      });
    }
  }

  public commit(): void {
    if (this.ledger.corrupted) {
      throw new EconomyError('READ_ONLY_MODE', 'Cannot commit mutations to corrupted ledger');
    }
    this.ledger.generation++;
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
    if (this.ledger.corrupted) return fail('READ_ONLY_MODE', 'Ledger in read-only mode');

    return this.locker.withLocks(['global:bank'], () => {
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
      this.recordOp('COMMISSION_BANK', adminId, { origin, bounds, structureHash, dimension });
      this.commit();
      return ok(record);
    });
  }

  public decommissionBank(adminId: string): EconomyResult<void> {
    if (this.ledger.corrupted) return fail('READ_ONLY_MODE', 'Ledger in read-only mode');

    return this.locker.withLocks(['global:bank'], () => {
      this.ledger.bankCommission = null;
      this.recordOp('DECOMMISSION_BANK', adminId, {});
      this.commit();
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
      const sanitizedName = this.sanitizeDisplayName(displayName || accountId);
      acc = {
        accountId,
        displayName: sanitizedName,
        coins: 0,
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
    if (this.ledger.corrupted) return fail('READ_ONLY_MODE', 'Ledger in read-only mode');

    return this.locker.withLocks([`acc:${accountId}`], () => {
      const acc = this.ledger.accounts.get(accountId);
      if (!acc) return fail('ACCOUNT_NOT_FOUND', `Account '${accountId}' not found`);

      const sanitized = this.sanitizeDisplayName(newDisplayName);
      acc.displayName = sanitized;
      acc.revision++;
      acc.updatedAt = Date.now();
      this.commit();
      return ok(acc);
    });
  }

  public getBalance(accountId: string): EconomyResult<BalanceReport> {
    const acc = this.ledger.accounts.get(accountId);
    if (!acc) return fail('ACCOUNT_NOT_FOUND', `Account '${accountId}' not found`);

    return ok({
      coins: acc.coins,
      diamondEquivalent: Math.floor(acc.coins / this.config.diamondToCoinRate),
      firstListingMilestonePending: acc.firstListingMilestonePending,
      revision: acc.revision,
    });
  }

  public clearMilestonePending(accountId: string): EconomyResult<void> {
    if (this.ledger.corrupted) return fail('READ_ONLY_MODE', 'Ledger in read-only mode');

    return this.locker.withLocks([`acc:${accountId}`], () => {
      const acc = this.ledger.accounts.get(accountId);
      if (!acc) return fail('ACCOUNT_NOT_FOUND', `Account '${accountId}' not found`);

      if (acc.firstListingMilestonePending) {
        acc.firstListingMilestonePending = false;
        acc.revision++;
        acc.updatedAt = Date.now();
        this.commit();
      }
      return ok(undefined);
    });
  }

  // ==========================================
  // TELLER APIS (1:10 RATIO)
  // ==========================================

  public deposit(accountId: string, diamondCount: number): EconomyResult<DepositReceipt> {
    if (this.ledger.corrupted) return fail('READ_ONLY_MODE', 'Ledger in read-only mode');
    if (!Number.isSafeInteger(diamondCount) || diamondCount < 1) {
      return fail('INVALID_AMOUNT', 'Deposit diamond count must be an integer >= 1');
    }

    return this.locker.withLocks([`acc:${accountId}`, 'global:reserve'], () => {
      const acc = this.getOrCreateAccount(accountId, accountId);
      const coinsToCredit = diamondCount * this.config.diamondToCoinRate;

      if (acc.coins + coinsToCredit > this.config.maxBalanceCoins) {
        return fail('BALANCE_OVERFLOW', `Deposit exceeds maximum balance cap of ${this.config.maxBalanceCoins}`);
      }

      const availableDiamonds = this.inventoryPort.countDiamonds(accountId);
      if (availableDiamonds < diamondCount) {
        return fail('INSUFFICIENT_ITEMS', `Holder only has ${availableDiamonds} diamonds; requires ${diamondCount}`);
      }

      const removal = this.inventoryPort.removeDiamonds(accountId, diamondCount);
      if (!removal.success || removal.removedCount !== diamondCount) {
        return fail('INSUFFICIENT_ITEMS', 'Failed to remove diamonds from player inventory');
      }

      acc.coins += coinsToCredit;
      acc.revision++;
      acc.updatedAt = Date.now();
      this.ledger.reserveDiamonds += diamondCount;

      const op = this.recordOp(
        'DEPOSIT',
        accountId,
        { diamondCount, coinsToCredit },
        [accountId]
      );
      this.commit();

      return ok({
        opId: op.opId,
        accountId,
        diamondCount,
        coinsCredited: coinsToCredit,
        newBalanceCoins: acc.coins,
        reserveDiamonds: this.ledger.reserveDiamonds,
        timestamp: op.timestamp,
      });
    });
  }

  public withdraw(accountId: string, coinAmount: number): EconomyResult<WithdrawReceipt> {
    if (this.ledger.corrupted) return fail('READ_ONLY_MODE', 'Ledger in read-only mode');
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

      // Debit ledger balance and reserve
      acc.coins -= coinsToDebit;
      acc.revision++;
      acc.updatedAt = Date.now();
      this.ledger.reserveDiamonds -= diamondsToDispense;

      // Deliver diamonds to player inventory
      let dispenseSuccess = false;
      try {
        const addResult = this.inventoryPort.addDiamonds(accountId, diamondsToDispense);
        dispenseSuccess = Boolean(addResult.success && addResult.addedCount === diamondsToDispense);
      } catch (err) {
        dispenseSuccess = false;
      }

      if (!dispenseSuccess) {
        // FAIL-CLOSED CRASH AMBIGUITY / QUARANTINE!
        // Never refund blindly to player coins. Move diamonds into quarantine liability.
        const recoveryId = this.generateRecoveryId();
        const slotKey = `rec_dia_${recoveryId}`;
        this.ledger.recoveries.set(recoveryId, {
          recoveryId,
          ownerAccountId: accountId,
          opId: '',
          escrowSlotKey: slotKey,
          itemPreview: {
            typeId: 'minecraft:diamond',
            amount: diamondsToDispense,
          },
          count: diamondsToDispense,
          reason: 'WITHDRAW_DISPENSE_AMBIGUITY',
          status: 'PENDING',
          createdAt: Date.now(),
        });

        this.recordOp(
          'WITHDRAW',
          accountId,
          { coinAmount, coinsToDebit, diamondsToDispense, remainderCoins, quarantined: true, recoveryId },
          [accountId],
          'QUARANTINED',
          'Diamond dispense encountered external failure; placed into quarantine recovery queue'
        );
        this.commit();

        return fail(
          'QUARANTINE_ERROR',
          `Diamond dispensing failed ambiguously. Dispense liability quarantined under recoveryId '${recoveryId}'.`,
          { recoveryId }
        );
      }

      const op = this.recordOp(
        'WITHDRAW',
        accountId,
        { coinAmount, coinsToDebit, diamondsToDispense, remainderCoins },
        [accountId]
      );
      this.commit();

      return ok({
        opId: op.opId,
        accountId,
        coinsDebited: coinsToDebit,
        diamondCountDispensed: diamondsToDispense,
        remainderCoins,
        newBalanceCoins: acc.coins,
        reserveDiamonds: this.ledger.reserveDiamonds,
        timestamp: op.timestamp,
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
    if (this.ledger.corrupted) return fail('READ_ONLY_MODE', 'Ledger in read-only mode');

    return this.locker.withLocks([`acc:${accountId}`, `stl:${stallId}`], () => {
      this.getOrCreateAccount(accountId, accountId);

      if (this.ledger.stalls.has(stallId)) {
        return fail('STALL_ALREADY_EXISTS', `Stall '${stallId}' is already claimed`);
      }

      const existingStall = this.ledger.getStallByOwner(accountId);
      if (existingStall) {
        return fail(
          'STALL_LIMIT_EXCEEDED',
          `Account '${accountId}' already owns stall '${existingStall.stallId}' (max 1 stall/account)`
        );
      }

      const stall: StallRecord = {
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
      this.recordOp('CLAIM_STALL', accountId, { stallId, location }, [accountId]);
      this.commit();
      return ok(stall);
    });
  }

  public renameStall(accountId: string, stallId: string, newDisplayName: string): EconomyResult<StallRecord> {
    if (this.ledger.corrupted) return fail('READ_ONLY_MODE', 'Ledger in read-only mode');

    return this.locker.withLocks([`acc:${accountId}`, `stl:${stallId}`], () => {
      const stall = this.ledger.stalls.get(stallId);
      if (!stall) return fail('STALL_NOT_FOUND', `Stall '${stallId}' not found`);
      if (stall.ownerAccountId !== accountId) {
        return fail('STALL_NOT_OWNED', `Account '${accountId}' does not own stall '${stallId}'`);
      }

      stall.displayName = this.sanitizeDisplayName(newDisplayName);
      stall.revision++;
      stall.updatedAt = Date.now();
      this.recordOp('RENAME_STALL', accountId, { stallId, displayName: stall.displayName }, [accountId]);
      this.commit();
      return ok(stall);
    });
  }

  public abandonStall(accountId: string, stallId: string): EconomyResult<void> {
    if (this.ledger.corrupted) return fail('READ_ONLY_MODE', 'Ledger in read-only mode');

    return this.locker.withLocks([`acc:${accountId}`, `stl:${stallId}`], () => {
      const stall = this.ledger.stalls.get(stallId);
      if (!stall) return fail('STALL_NOT_FOUND', `Stall '${stallId}' not found`);
      if (stall.ownerAccountId !== accountId) {
        return fail('STALL_NOT_OWNED', `Account '${accountId}' does not own stall '${stallId}'`);
      }

      // Stall must have 0 active lots
      for (const lotId of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId);
        if (lot && lot.status === 'ACTIVE') {
          return fail('STALL_HAS_ACTIVE_LOTS', `Cannot abandon stall '${stallId}' with active lots`);
        }
      }

      this.ledger.stalls.delete(stallId);
      this.recordOp('ABANDON_STALL', accountId, { stallId }, [accountId]);
      this.commit();
      return ok(undefined);
    });
  }

  public forecloseStall(adminId: string, stallId: string, reason: string): EconomyResult<ForecloseReceipt> {
    if (this.ledger.corrupted) return fail('READ_ONLY_MODE', 'Ledger in read-only mode');

    return this.locker.withLocks([`stl:${stallId}`], () => {
      const stall = this.ledger.stalls.get(stallId);
      if (!stall) return fail('STALL_NOT_FOUND', `Stall '${stallId}' not found`);

      let foreclosedCount = 0;
      let quarantinedCount = 0;

      for (const lotId of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId);
        if (lot && lot.status === 'ACTIVE') {
          lot.status = 'FORECLOSED';
          lot.revision++;
          lot.updatedAt = Date.now();
          foreclosedCount++;

          const recoveryId = this.generateRecoveryId();
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            ownerAccountId: lot.sellerAccountId,
            opId: '',
            escrowSlotKey: lot.escrowSlotKey,
            itemPreview: lot.itemPreview,
            count: lot.count,
            reason: `STALL_FORECLOSED: ${reason}`,
            status: 'PENDING',
            createdAt: Date.now(),
          });
          quarantinedCount += lot.count;
        }
      }

      const ownerAccountId = stall.ownerAccountId;
      this.ledger.stalls.delete(stallId);

      const op = this.recordOp(
        'FORECLOSE_STALL',
        adminId,
        { stallId, ownerAccountId, reason, foreclosedCount, quarantinedCount },
        [ownerAccountId]
      );
      this.commit();

      return ok({
        opId: op.opId,
        stallId,
        ownerAccountId,
        lotsForeclosed: foreclosedCount,
        quarantinedItemCount: quarantinedCount,
        timestamp: op.timestamp,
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
    if (this.ledger.corrupted) return fail('READ_ONLY_MODE', 'Ledger in read-only mode');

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

      // Check stall capacity (max lots)
      let activeLots = 0;
      for (const lotId of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId);
        if (lot && lot.status === 'ACTIVE') activeLots++;
      }
      if (activeLots >= this.config.maxLotsPerStall) {
        return fail('LOT_LIMIT_EXCEEDED', `Stall reached maximum capacity of ${this.config.maxLotsPerStall} lots`);
      }

      // Refuse unsupported item types BEFORE removal
      const support = this.inventoryPort.isSupportedItem(item);
      if (!support.supported) {
        return fail('ITEM_TYPE_UNSUPPORTED', support.reason ?? 'Item type is unsupported for economy listing');
      }

      // Verify seller inventory has the item
      const preview = this.inventoryPort.createPreview(item);
      const removal = this.inventoryPort.removeItem(sellerAccountId, (it) => it === item, count);
      if (!removal.success || !removal.item) {
        return fail('INSUFFICIENT_ITEMS', removal.errorReason ?? 'Failed to remove item from seller inventory');
      }

      // Escrow the item
      const lotId = this.generateLotId();
      const escrowSlotKey = `esc_${stallId}_${lotId}`;
      this.escrowPort.deposit(escrowSlotKey, removal.item);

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

      // Check first-listing milestone #8
      let milestonePending = false;
      if (!seller.hasListedBefore) {
        seller.hasListedBefore = true;
        seller.firstListingMilestonePending = true;
        milestonePending = true;
        seller.revision++;
        seller.updatedAt = Date.now();
      }

      const op = this.recordOp(
        'LIST',
        sellerAccountId,
        { stallId, lotId, priceCoins, count, milestonePending },
        [sellerAccountId]
      );
      this.commit();

      return ok({
        opId: op.opId,
        stallId,
        lotId,
        sellerAccountId,
        priceCoins,
        count,
        escrowSlotKey,
        itemPreview: preview,
        firstListingMilestonePending: milestonePending,
        timestamp: op.timestamp,
      });
    });
  }

  public repriceLot(
    sellerAccountId: string,
    lotId: string,
    newPriceCoins: number,
    expectedRevision?: number
  ): EconomyResult<LotRecord> {
    if (this.ledger.corrupted) return fail('READ_ONLY_MODE', 'Ledger in read-only mode');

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
        return fail(
          'STALE_REVISION',
          `Stale revision: expected ${expectedRevision}, actual is ${lot.revision}`
        );
      }

      lot.priceCoins = newPriceCoins;
      lot.revision++;
      lot.updatedAt = Date.now();

      this.recordOp('REPRICE', sellerAccountId, { lotId, newPriceCoins }, [sellerAccountId]);
      this.commit();
      return ok(lot);
    });
  }

  public delistLot(
    sellerAccountId: string,
    lotId: string,
    expectedRevision?: number
  ): EconomyResult<DelistReceipt> {
    if (this.ledger.corrupted) return fail('READ_ONLY_MODE', 'Ledger in read-only mode');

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

      const item = this.escrowPort.withdraw(lot.escrowSlotKey);

      let deliverSuccess = false;
      try {
        const addRes = this.inventoryPort.addItem(sellerAccountId, item);
        deliverSuccess = Boolean(addRes.success && addRes.overflowCount === 0);
      } catch (err) {
        deliverSuccess = false;
      }

      if (!deliverSuccess) {
        // Quarantine to seller's recovery queue
        const recoveryId = this.generateRecoveryId();
        const recSlotKey = `rec_${recoveryId}`;
        this.escrowPort.deposit(recSlotKey, item);

        this.ledger.recoveries.set(recoveryId, {
          recoveryId,
          ownerAccountId: sellerAccountId,
          opId: '',
          escrowSlotKey: recSlotKey,
          itemPreview: lot.itemPreview,
          count: lot.count,
          reason: 'DELIST_DELIVERY_FAILURE',
          status: 'PENDING',
          createdAt: Date.now(),
        });

        lot.status = 'DELISTED';
        lot.revision++;
        lot.updatedAt = Date.now();
        this.recordOp('DELIST', sellerAccountId, { lotId, quarantined: true, recoveryId }, [sellerAccountId]);
        this.commit();

        return fail(
          'QUARANTINE_ERROR',
          `Delist delivery failed; item preserved in recovery queue with ID '${recoveryId}'`,
          { recoveryId }
        );
      }

      lot.status = 'DELISTED';
      lot.revision++;
      lot.updatedAt = Date.now();

      const op = this.recordOp('DELIST', sellerAccountId, { lotId, returnedCount: lot.count }, [sellerAccountId]);
      this.commit();

      return ok({
        opId: op.opId,
        stallId: lot.stallId,
        lotId,
        sellerAccountId,
        returnedCount: lot.count,
        timestamp: op.timestamp,
      });
    });
  }

  public buyLot(
    buyerAccountId: string,
    lotId: string,
    options?: { expectedRevision?: number; expectedPrice?: number }
  ): EconomyResult<BuyReceipt> {
    if (this.ledger.corrupted) return fail('READ_ONLY_MODE', 'Ledger in read-only mode');

    const prelimLot = this.ledger.lots.get(lotId);
    if (!prelimLot) return fail('LOT_NOT_FOUND', `Lot '${lotId}' not found`);

    // Deterministic sorted lock order across buyer, seller, and lot
    const lockKeys = [
      `acc:${buyerAccountId}`,
      `acc:${prelimLot.sellerAccountId}`,
      `lot:${lotId}`,
    ];

    return this.locker.withLocks(lockKeys, () => {
      const lot = this.ledger.lots.get(lotId);
      if (!lot) return fail('LOT_NOT_FOUND', `Lot '${lotId}' not found`);
      if (lot.status !== 'ACTIVE') {
        return fail('LOT_NOT_ACTIVE', `Lot '${lotId}' is no longer active (status: ${lot.status})`);
      }

      // Stale UI checks
      if (options?.expectedRevision !== undefined && lot.revision !== options.expectedRevision) {
        return fail('STALE_REVISION', `Stale lot revision: expected ${options.expectedRevision}, actual ${lot.revision}`);
      }
      if (options?.expectedPrice !== undefined && lot.priceCoins !== options.expectedPrice) {
        return fail('STALE_PRICE', `Stale lot price: expected ${options.expectedPrice}, actual ${lot.priceCoins}`);
      }

      // Anti-self-purchase
      if (buyerAccountId === lot.sellerAccountId) {
        return fail('CANNOT_BUY_OWN_LOT', 'Sellers cannot purchase their own lots');
      }

      const buyer = this.getOrCreateAccount(buyerAccountId, buyerAccountId);
      if (buyer.coins < lot.priceCoins) {
        return fail(
          'INSUFFICIENT_FUNDS',
          `Buyer has ${buyer.coins} coins; lot requires ${lot.priceCoins} coins`
        );
      }

      // Offline seller account credit
      const seller = this.getOrCreateAccount(lot.sellerAccountId, lot.sellerAccountId);
      if (seller.coins + lot.priceCoins > this.config.maxBalanceCoins) {
        return fail('BALANCE_OVERFLOW', 'Seller account would exceed maximum balance cap');
      }

      const escrowItem = this.escrowPort.peek(lot.escrowSlotKey);
      if (!escrowItem) {
        return fail('ESCROW_ERROR', `Missing escrow item for lot '${lotId}'`);
      }

      // Qualify buyer inventory capacity BEFORE taking coins or removing item from escrow
      const capacity = this.inventoryPort.getAvailableCapacity(buyerAccountId, escrowItem, lot.count);
      if (capacity < lot.count) {
        return fail(
          'INSUFFICIENT_ITEM_SPACE',
          `Buyer inventory only has capacity for ${capacity} items; requires ${lot.count}`
        );
      }

      // Transfer coins (strictly conserved!)
      buyer.coins -= lot.priceCoins;
      buyer.revision++;
      buyer.updatedAt = Date.now();

      seller.coins += lot.priceCoins;
      seller.revision++;
      seller.updatedAt = Date.now();

      // Withdraw item from escrow
      const item = this.escrowPort.withdraw(lot.escrowSlotKey);

      let deliverSuccess = false;
      let recoveryId: string | undefined;

      try {
        const addRes = this.inventoryPort.addItem(buyerAccountId, item);
        deliverSuccess = Boolean(addRes.success && addRes.overflowCount === 0);
      } catch (err) {
        deliverSuccess = false;
      }

      if (!deliverSuccess) {
        // FAIL-CLOSED CRASH AMBIGUITY / QUARANTINE!
        // Never refund seller or duplicate item. Hold item in buyer's recovery queue.
        recoveryId = this.generateRecoveryId();
        const recSlotKey = `rec_${recoveryId}`;
        this.escrowPort.deposit(recSlotKey, item);

        this.ledger.recoveries.set(recoveryId, {
          recoveryId,
          ownerAccountId: buyerAccountId,
          opId: '',
          escrowSlotKey: recSlotKey,
          itemPreview: lot.itemPreview,
          count: lot.count,
          reason: 'BUY_DELIVERY_AMBIGUITY',
          status: 'PENDING',
          createdAt: Date.now(),
        });
      }

      lot.status = 'SOLD';
      lot.revision++;
      lot.updatedAt = Date.now();

      const op = this.recordOp(
        'BUY',
        buyerAccountId,
        {
          stallId: lot.stallId,
          lotId,
          sellerAccountId: lot.sellerAccountId,
          priceCoins: lot.priceCoins,
          count: lot.count,
          quarantined: !deliverSuccess,
          recoveryId,
        },
        [buyerAccountId, lot.sellerAccountId],
        deliverSuccess ? 'COMMITTED' : 'QUARANTINED',
        deliverSuccess ? undefined : 'Buyer item delivery ambiguous; placed into quarantine recovery'
      );
      this.commit();

      return ok({
        opId: op.opId,
        stallId: lot.stallId,
        lotId,
        buyerAccountId,
        sellerAccountId: lot.sellerAccountId,
        priceCoins: lot.priceCoins,
        count: lot.count,
        quarantined: !deliverSuccess,
        recoveryId,
        timestamp: op.timestamp,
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
    if (this.ledger.corrupted) return fail('READ_ONLY_MODE', 'Ledger in read-only mode');

    return this.locker.withLocks([`acc:${accountId}`, `rec:${recoveryId}`], () => {
      const rec = this.ledger.recoveries.get(recoveryId);
      if (!rec) return fail('RECOVERY_NOT_FOUND', `Recovery entry '${recoveryId}' not found`);
      if (rec.ownerAccountId !== accountId) {
        return fail('RECOVERY_NOT_FOUND', `Recovery entry '${recoveryId}' belongs to another account`);
      }
      if (rec.status !== 'PENDING') {
        return fail('RECOVERY_ALREADY_CLAIMED', `Recovery entry '${recoveryId}' is already ${rec.status}`);
      }

      // Check item in escrow
      const escrowItem = this.escrowPort.peek(rec.escrowSlotKey);
      if (!escrowItem) {
        return fail('ESCROW_ERROR', `Missing item in escrow slot '${rec.escrowSlotKey}'`);
      }

      // Qualify player inventory capacity BEFORE removing from escrow
      const capacity = this.inventoryPort.getAvailableCapacity(accountId, escrowItem, rec.count);
      if (capacity < rec.count) {
        return fail(
          'INSUFFICIENT_ITEM_SPACE',
          `Inventory capacity (${capacity}) is insufficient for ${rec.count} items`
        );
      }

      const item = this.escrowPort.withdraw(rec.escrowSlotKey);
      const addRes = this.inventoryPort.addItem(accountId, item);
      if (!addRes.success || addRes.overflowCount > 0) {
        // Restore to escrow
        this.escrowPort.deposit(rec.escrowSlotKey, item);
        return fail('INSUFFICIENT_ITEM_SPACE', 'Failed to add item to inventory during recovery claim');
      }

      rec.status = 'CLAIMED';
      rec.claimedAt = Date.now();

      const op = this.recordOp('RECOVERY_CLAIM', accountId, { recoveryId, count: rec.count }, [accountId]);
      this.commit();

      return ok({
        opId: op.opId,
        recoveryId,
        accountId,
        count: rec.count,
        timestamp: op.timestamp,
      });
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
    if (this.ledger.corrupted) return fail('READ_ONLY_MODE', 'Ledger in read-only mode');

    if (!Number.isSafeInteger(amount) || amount <= 0 || amount % this.config.diamondToCoinRate !== 0) {
      return fail(
        'INVALID_AMOUNT',
        `Admin give amount must be a positive integer multiple of ${this.config.diamondToCoinRate}`
      );
    }

    return this.locker.withLocks([`acc:${targetAccountId}`, 'global:reserve'], () => {
      const target = this.getOrCreateAccount(targetAccountId, targetAccountId);

      if (target.coins + amount > this.config.maxBalanceCoins) {
        return fail('BALANCE_OVERFLOW', `Target account would exceed balance cap of ${this.config.maxBalanceCoins}`);
      }

      const reserveIncrease = amount / this.config.diamondToCoinRate;
      target.coins += amount;
      target.revision++;
      target.updatedAt = Date.now();
      this.ledger.reserveDiamonds += reserveIncrease;

      const op = this.recordOp(
        'ADMIN_GIVE',
        adminId,
        { targetAccountId, amount, reason, reserveIncrease },
        [targetAccountId]
      );
      this.commit();

      return ok({
        opId: op.opId,
        targetAccountId,
        amountCoins: amount,
        reserveChangeDiamonds: reserveIncrease,
        newBalanceCoins: target.coins,
        newReserveDiamonds: this.ledger.reserveDiamonds,
        timestamp: op.timestamp,
      });
    });
  }

  public adminTakeCoins(
    adminId: string,
    targetAccountId: string,
    amount: number,
    reason: string
  ): EconomyResult<AdminReceipt> {
    if (this.ledger.corrupted) return fail('READ_ONLY_MODE', 'Ledger in read-only mode');

    if (!Number.isSafeInteger(amount) || amount <= 0 || amount % this.config.diamondToCoinRate !== 0) {
      return fail(
        'INVALID_AMOUNT',
        `Admin take amount must be a positive integer multiple of ${this.config.diamondToCoinRate}`
      );
    }

    return this.locker.withLocks([`acc:${targetAccountId}`, 'global:reserve'], () => {
      const target = this.ledger.accounts.get(targetAccountId);
      if (!target) return fail('ACCOUNT_NOT_FOUND', `Account '${targetAccountId}' not found`);

      if (target.coins < amount) {
        return fail('INSUFFICIENT_FUNDS', `Target account has ${target.coins} coins; requires ${amount}`);
      }

      const reserveDecrease = amount / this.config.diamondToCoinRate;
      if (this.ledger.reserveDiamonds < reserveDecrease) {
        return fail('INSUFFICIENT_RESERVE', 'Bank reserve has insufficient diamonds for backed deduction');
      }

      target.coins -= amount;
      target.revision++;
      target.updatedAt = Date.now();
      this.ledger.reserveDiamonds -= reserveDecrease;

      const op = this.recordOp(
        'ADMIN_TAKE',
        adminId,
        { targetAccountId, amount, reason, reserveDecrease },
        [targetAccountId]
      );
      this.commit();

      return ok({
        opId: op.opId,
        targetAccountId,
        amountCoins: amount,
        reserveChangeDiamonds: -reserveDecrease,
        newBalanceCoins: target.coins,
        newReserveDiamonds: this.ledger.reserveDiamonds,
        timestamp: op.timestamp,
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
    return this.ledger.getDiagnostics(this.shardBytesUsage);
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

  private recordOp(
    type: OperationType,
    initiatorAccountId: string,
    details: Record<string, unknown>,
    affectedAccounts: string[] = [],
    status: OperationStatus = 'COMMITTED',
    failureReason?: string
  ): OperationRecord {
    const beforeRevisions: Record<string, number> = {};
    const afterRevisions: Record<string, number> = {};

    for (const accId of affectedAccounts) {
      const acc = this.ledger.accounts.get(accId);
      if (acc) {
        beforeRevisions[accId] = acc.revision - 1;
        afterRevisions[accId] = acc.revision;
      }
    }

    const op: OperationRecord = {
      opId: this.generateOpId(type),
      type,
      status,
      initiatorAccountId,
      timestamp: Date.now(),
      details,
      affectedAccounts,
      beforeRevisions,
      afterRevisions,
      generation: this.ledger.generation,
      failureReason,
    };

    this.ledger.appendOperation(op);
    return op;
  }
}
