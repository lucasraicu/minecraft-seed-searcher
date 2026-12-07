import {saveCrownOutbidNotice,saveCrownSettlementNotice} from './crown_notice_records.js';
import {STAFF_REFILL_MAX_DIAMONDS,STAFF_RESERVE_CONFIG,staffRefillPlan} from './treasury_policy.js';
import {prepareAcceptedCrownBid} from './auction_bid_evidence.js';
import {cargoFromListing,cargoRemaining,cargoClaimable,type RecoveryCargo} from './market_recovery.js';
/**
 * Central Bank & Player Economy - Economy Engine
 * Pure TypeScript authoritative domain engine for all economy operations.
 * Strictly synchronous, deadlock-free, fail-closed on external ambiguity.
 * Durability repairs: immutable generation persistence, pre-effect intents,
 * safe remainder escrow without whole-item dupes, startup fencing, and frozen gateway.
 */

import { Ledger, totalWealth } from './ledger.js';
import { ResourceLocker } from './locks.js';
import { EscrowCapacityError, type EscrowPort, type InventoryPort, type ItemDeliveryResult, type StoragePort, type RoyalDiamondSource,type NativeEscrowDeliveryPlan } from './ports.js';
import { StorageManager,utf8ByteLength } from './storage.js';
import {validateListingCatalog,quoteListing,type ListingCatalog,type ListingQuote} from './market_listing.js';
import { calculateWithdrawal, calculateSalesTax } from './fee_policy.js';
import { appendCompletedSale, validatedSalesFields } from './sale_receipts.js';
import { checkedCoinSum } from './financial_state.js';
import { routeCollectedFee } from './fee_router.js';
import { TREASURY_HOLD_ID } from './fee_router.js';
import {sellerTaxExempt,planCharterRebate,applyCharterRebate} from './weekly_competition.js';
import { utcEpochToChicagoCivil } from './lottery_schedule.js';
import type { PreparedCrownDelivery, CrownDeliveryReceipt } from './crown_claim_port.js';
import { CROWN_LOTS,crownAuctionWindow,crownDayAt,crownMinimumBid,validateAuctionCalendar,type CrownAuctionState } from './auction_calendar.js';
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
  TransferReceipt,
  UpgradeReceipt,
  UpgradeStallOptions,
  ColumnAllocationPort,
  SaleNoticeSnapshot,
  SaleAnnouncement,
} from './types.js';
import {
  DEFAULT_ECONOMY_CONFIG,
  EconomyError,
  type EconomyResult,
  fail,
  ok,
} from './types.js';

/** Timing policy for newly opened Crown auctions; shared by openCrownAuction and its read-only due check. */
const CROWN_TIMING_POLICY_VERSION=3;

export interface FinancialEntryCoordinator {
  /** True only when the owner used the gateway readiness check and all subsequent
   * work was read-only or used guarded publications. */
  beforeEntry(now:number):boolean|void;
  beforeCommit(ledger:Ledger,now:number):void;
}

export class EconomyEngine<TItem = unknown> {
  private stallCustodyGuard?:(stallId:string,creating?:boolean)=>boolean;
  public installStallCustodyGuard(guard:(stallId:string,creating?:boolean)=>boolean):void{if(this.stallCustodyGuard&&this.stallCustodyGuard!==guard)throw Error('Stall custody guard already installed');this.stallCustodyGuard=guard;}
  public isStallCustodyReady(stallId:string,creating=false):boolean{try{return !this.stallCustodyGuard||this.stallCustodyGuard(stallId,creating);}catch{return false;}}
  private stallCustodyBlocked(stallId:string,creating=false):EconomyResult<never>|null{return this.isStallCustodyReady(stallId,creating)?null:fail('READ_ONLY_MODE','Listing shelf originals must finish recall before this stall can change');}
  private catalogQualified?:()=>boolean;
  public installCatalogQualification(check:()=>boolean):()=>void {
    if(this.catalogQualified&&this.catalogQualified!==check)throw Error('Catalog qualification already has an owner');this.catalogQualified=check;
    return ()=>{if(this.catalogQualified===check)this.catalogQualified=undefined;};
  }
  private financialCoordinator?:FinancialEntryCoordinator;
  private financialClock:()=>number=Date.now;
  private enteringFinance=false;
  private nativeDeathCaptureAt?:number;
  private activeFinancialAt?:number;
  private departureSafetyScope?:{readonly accountId:string;readonly departedAt:number;readonly requestNow:number};
  private preserveWitnessObservedAt=false;
  private initializingStartupCommit=false;
  /** Only the gateway's zero-wallet native death capture uses this synchronous
   * scope. Observation before22:00 stays ordered before that cutoff even if the
   * clock crosses while the callback commits; later payouts use the real clock. */
  public withNativeDeathCaptureTime<T>(observedAt:number,transition:()=>T):T {
    if(!this.financialCoordinator)return transition();
    if(this.nativeDeathCaptureAt!==undefined||!Number.isSafeInteger(observedAt)||observedAt<0||observedAt>this.financialClock())throw Error('Invalid native death capture time');
    this.nativeDeathCaptureAt=observedAt;
    try{return transition();}finally{this.nativeDeathCaptureAt=undefined;}
  }
  public getDepartureSafetyScope():{readonly accountId:string;readonly departedAt:number;readonly requestNow:number}|undefined {
    return this.departureSafetyScope;
  }
  public withDepartureSafetyScope<T>(scope:{readonly accountId:string;readonly departedAt:number;readonly requestNow:number},transition:()=>T):T {
    if(this.departureSafetyScope!==undefined)throw Error('Nested departure safety scope is not allowed');
    this.departureSafetyScope=scope;
    try{return transition();}finally{this.departureSafetyScope=undefined;}
  }
  public shouldPreserveWitnessObservedAt():boolean {
    return this.preserveWitnessObservedAt;
  }
  /** Pins one entry timestamp across a synchronous transaction so crossing
   * 22:00 mid-call cannot stamp a post-cutoff witness onto an admitted pre-cutoff write. */
  public withFinancialScope<T>(transition:()=>T):T {
    if(this.activeFinancialAt!==undefined)return transition();
    const at=this.nativeDeathCaptureAt??this.financialClock();
    this.activeFinancialAt=at;
    try{return transition();}finally{this.activeFinancialAt=undefined;}
  }
  /** One shared evening owner. The guard runs before any draft or native
   * operation acquires mutable account/lot references. */
  public installFinancialCoordinator(owner:FinancialEntryCoordinator,clock:()=>number=Date.now):()=>void {
    if(this.financialCoordinator&&this.financialCoordinator!==owner)throw Error('A financial coordinator is already installed');
    this.financialCoordinator=owner;this.financialClock=clock;
    return ()=>{if(this.financialCoordinator===owner){this.financialCoordinator=undefined;this.financialClock=Date.now;}};
  }
  public enterFinancial():boolean {
    if(!this.financialCoordinator||this.enteringFinance)return false;
    this.enteringFinance=true;
    try{return this.financialCoordinator.beforeEntry(this.nativeDeathCaptureAt??this.activeFinancialAt??this.financialClock())===true;}
    finally{this.enteringFinance=false;}
  }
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
  private readonly saleNoticeSnapshots = new WeakMap<object, { accountId: string; acknowledgedSequence: number }>();

  constructor(
    private readonly storagePort: StoragePort,
    private readonly escrowPort: EscrowPort<TItem>,
    private readonly inventoryPort: InventoryPort<TItem>,
    customConfig?: Partial<EconomyConfig>,
    private readonly columnAllocator?: ColumnAllocationPort
  ) {
    this.config = { ...DEFAULT_ECONOMY_CONFIG, ...customConfig };
    this.storageManager = new StorageManager(this.storagePort, this.config);
    this.ledger = new Ledger(this.config);
  }

  public getConfig(): EconomyConfig {
    return this.storageManager.isCowEnabled() ? { ...this.config, storageBackend: 'cow' } : this.config;
  }

  public financialNow():number { return this.nativeDeathCaptureAt ?? this.activeFinancialAt ?? this.financialClock(); }

  public getLedger(): Ledger {
    return this.ledger;
  }

  /** Bounded maintenance outside business commits; unresolved custody stops sweeping. */
  public collectStorageGarbage(): { phase: string; swept: number } {
    if (this.frozen || this.ledger.corrupted || this.ledger.operations.some(op => op.status === 'PENDING' || op.status === 'QUARANTINED')) {
      return { phase: 'HELD', swept: 0 };
    }
    try { return this.storageManager.collectGarbage(); }
    catch (error) { this.freezeGateway(`Storage maintenance failed: ${String(error)}`); return { phase: 'HELD', swept: 0 }; }
  }

  public isFrozen(): boolean {
    return this.frozen;
  }

  public getFrozenReason(): string | undefined {
    return this.freezeReason;
  }

  public isAccountFenced(accountId: string): boolean {
    return this.globalFenced || this.fencedAccounts.has(accountId) || this.hasPendingCombatLog(accountId);
  }

  private hasPendingCombatLog(accountId:string):boolean {
    const hold=this.ledger.publicHolds.get(`combat:disconnect:${accountId}`);
    if(!hold)return false;
    try {
      const record=JSON.parse(hold.payload??'').data;
      if(record?.version===1&&record.accountId===accountId&&record.phase==='EXEMPT'&&record.safety?.status==='SAFE'&&
        typeof record.safety.requestId==='string'&&record.safety.requestId.length>0&&typeof record.safety.claimId==='string'&&record.safety.claimId.length>0&&
        Number.isSafeInteger(record.departedAt)&&Number.isSafeInteger(record.safety.checkedAt)&&record.safety.checkedAt>=record.departedAt&&record.safety.checkedAt<=record.departedAt+5000&&
        record.bootId===undefined&&record.executingAt===undefined&&record.deathAcknowledged===false&&record.financialAcknowledged===false&&record.graveId===undefined&&record.emptyCustody===undefined)return false;
      return !(record?.version===1&&record.accountId===accountId&&record.phase==='COMPLETE'&&
        record.deathAcknowledged===true&&record.financialAcknowledged===true&&
        (typeof record.graveId==='string'&&record.graveId.length>0||record.emptyCustody===true));
    }catch{return true;}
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
        if (this.fencedAccounts.has(id) || this.hasPendingCombatLog(id)) {
          return fail('READ_ONLY_MODE', `Account '${id}' is fenced by in-flight interrupted operation until explicit reconciliation`);
        }
      }
    }
    try{this.enterFinancial();}catch(error){return fail('READ_ONLY_MODE',`Evening settlement must finish before this transaction: ${String(error)}`);}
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
        const migratedPublicPolicy=this.reconcilePublicPolicy();
        this.shardBytesUsage = data.shardBytesUsage;
        // Validate before reconciliation can publish a new generation. A bad
        // legacy reserve must never be silently blessed by schema migration.
        if (!this.ledger.checkInvariant().holds) throw new Error('Reserve invariant failed; startup and migration refused');
        this.initializingStartupCommit = true;
        try {
          this.reconcileStartupOperations();
          if (data.schemaVersion === 1 || migratedPublicPolicy || (data.schemaVersion < 3 && this.config.storageBackend === 'cow')) this.commit();
        } finally {
          this.initializingStartupCommit = false;
        }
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

  private reconcilePublicPolicy():boolean {
    let changed=false;
    const old=this.ledger.publicHolds.get('royal_treasury');
    if(old){
      const canonical=this.ledger.publicHolds.get(TREASURY_HOLD_ID);
      if(old.kind!=='ROYAL_TREASURY'||old.status!=='HELD'||old.ownerAccountId||
        (canonical&&(canonical.kind!=='ROYAL_TREASURY'||canonical.status!=='HELD'||canonical.ownerAccountId)))
        throw new Error('Conflicting Royal Treasury migration identity');
      this.ledger.publicHolds.set(TREASURY_HOLD_ID,{...canonical,holdId:TREASURY_HOLD_ID,kind:'ROYAL_TREASURY',status:'HELD',
        coins:checkedCoinSum([canonical?.coins??0,old.coins],'Treasury migration'),revision:Math.max(canonical?.revision??0,old.revision)+1,
        createdAt:Math.min(canonical?.createdAt??old.createdAt,old.createdAt)});
      this.ledger.publicHolds.delete('royal_treasury');changed=true;
    }
    for(const auction of this.ledger.auctions.values()){
      if(auction.status!=='OPEN'||auction.timingPolicyVersion!==undefined)continue;
      const civil=utcEpochToChicagoCivil(auction.startEpochMs);
      const window=crownAuctionWindow(civil.dateKey,1);
      if(auction.scheduledEndEpochMs!==window.endEpochMs||auction.endEpochMs!==window.endEpochMs||
        auction.settlementEpochMs!==window.settlementEpochMs||auction.extensionsCount!==0)continue;
      this.ledger.auctions.set(auction.id,{...auction,timingPolicyVersion:2,revision:auction.revision+1});
      changed=true;
    }
    return changed;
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
        if(op.type==='AUCTION_CLAIM'&&typeof op.details.claimId==='string') {
          const claim=this.ledger.auctionClaims.get(op.details.claimId);
          if(claim&&claim.status!=='CLAIMED'){claim.status='BLOCKED';claim.operationId=op.opId;}
        }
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
    if (op.type === 'TRANSFER') {
      const sender = this.ledger.accounts.get(op.initiatorAccountId);
      const sequence = Number(op.details.requestId);
      if (sender && Number.isSafeInteger(sequence) && sequence > 0) {
        sender.lastTransferSequence = Math.max(sender.lastTransferSequence ?? 0, sequence);
      }
    }
    const auditEvidence = reason && reason.trim().length > 0 ? `: ${reason.trim()}` : '';
    op.failureReason = `${op.failureReason ?? ''} [RECONCILED: ${action} by ${adminId}${auditEvidence}]`;
    this.fencedOpIds.delete(opId);
    this.recomputeFences();
    this.ledger.pruneOperations();

    try {
      this.preserveWitnessObservedAt = true;
      try { this.commit(); } finally { this.preserveWitnessObservedAt = false; }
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

  private advanceStartupWitnessIfMatched(): void {
    if (!this.ledger.publicHolds.has('competition:launch')) return;
    const hold = this.ledger.publicHolds.get('evening:activity');
    if (!hold || hold.kind !== 'SERVICE_STATE' || hold.coins !== 0 || hold.status !== 'HELD' || hold.ownerAccountId || !hold.payload) return;
    let parsed: { version?: number; data?: { version?: number; generation?: number; observedAt?: number } };
    try { parsed = JSON.parse(hold.payload); } catch { return; }
    const data = parsed?.data;
    if (
      parsed?.version !== 1 || !data || data.version !== 1 ||
      data.generation !== this.ledger.generation ||
      !Number.isSafeInteger(data.observedAt) || (data.observedAt as number) < 0
    ) return;
    this.ledger.publicHolds.set('evening:activity', {
      ...hold,
      revision: hold.revision + 1,
      payload: JSON.stringify({ version: 1, data: { version: 1, generation: this.ledger.generation + 1, observedAt: data.observedAt } }),
    });
  }

  public commit(allowIfFrozen = false, persistencePhase: 'INTENT' | 'FINAL' = 'FINAL'): void {
    if (this.ledger.corrupted) {
      throw new EconomyError('READ_ONLY_MODE', 'Cannot commit mutations to corrupted ledger');
    }
    if (this.frozen && !allowIfFrozen) {
      throw new EconomyError('READ_ONLY_MODE', `Cannot commit mutations to frozen gateway: ${this.freezeReason}`);
    }
    if(this.financialCoordinator){
      try{this.financialCoordinator.beforeCommit(this.ledger,this.nativeDeathCaptureAt??this.activeFinancialAt??this.financialClock());}
      catch(error){this.freezeGateway(`Evening commit checkpoint failed: ${String(error)}`);throw error;}
    }else if(this.initializingStartupCommit){
      this.advanceStartupWitnessIfMatched();
    }
    // Capture threshold eligibility in the same authoritative commit as the
    // balance increase, before another transaction can spend it. Funding one's
    // request moves existing available coins and cannot increase total wealth.
    for(const account of this.ledger.accounts.values())if(!account.centralBankerMilestoneEligible&&account.coins+account.pendingCoins>=500){
      account.centralBankerMilestoneEligible=true;account.revision++;account.updatedAt=Date.now();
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
        monetary: this.ledger.monetary,
        publicHolds: Array.from(this.ledger.publicHolds.values()),
        auctionCalendar: this.ledger.auctionCalendar,
        auctions: Array.from(this.ledger.auctions.values()),
        auctionClaims: Array.from(this.ledger.auctionClaims.values()),
      }, persistencePhase);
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
    this.commit(false, 'INTENT');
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
  ): EconomyResult<BankCommissionRecord> { return this.withFinancialScope(() => {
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
  }); }

  public decommissionBank(adminId: string): EconomyResult<void> { return this.withFinancialScope(() => {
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
  }); }

  public getBankCommission(): BankCommissionRecord | null {
    return this.ledger.bankCommission;
  }

  // ==========================================
  // ACCOUNT APIS
  // ==========================================

  public getOrCreateAccount(accountId: string, displayName: string): AccountRecord {
    let acc = this.ledger.accounts.get(accountId);
    if (!acc) {
      return this.withFinancialScope(() => {
        this.enterFinancial();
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
        return acc;
      });
    }
    return acc;
  }

  public getAccount(accountId: string): AccountRecord | null {
    return this.ledger.accounts.get(accountId) ?? null;
  }

  public updateDisplayName(accountId: string, newDisplayName: string): EconomyResult<AccountRecord> { return this.withFinancialScope(() => {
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
  }); }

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
  public collectEarnings(accountId: string, expectedRevision?: number): EconomyResult<{ collectedCoins: number; availableCoins: number; opId?: string }> { return this.withFinancialScope(() => {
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
  }); }

  public clearMilestonePending(accountId: string): EconomyResult<void> { return this.withFinancialScope(() => {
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
  }); }

  // ==========================================
  // TELLER APIS (1:10 RATIO)
  // ==========================================

  /** Operator authorization is enforced by the runtime before invoking this API. */
  public configureCrownCalendar(adminId:string,calendarId:string,firstChicagoDate:string,now=Date.now()):EconomyResult<void>{ return this.withFinancialScope(()=>{
    const blocked=this.checkReady();if(blocked)return blocked;
    if(!this.storageManager.isCowEnabled())return fail('READ_ONLY_MODE','Crown auctions require the development COW gateway');
    try{validateAuctionCalendar({calendarId,firstChicagoDate,configuredBy:adminId,configuredAt:now});}
    catch(error){return fail('INVALID_AMOUNT',String(error));}
    return this.locker.withLocks(['global:crown-auction'],()=>{
      const previous = this.ledger.auctionCalendar;
      if (previous && now >= crownAuctionWindow(previous.firstChicagoDate, 1).startEpochMs)
        return fail('READ_ONLY_MODE', 'The Crown Auction calendar is locked after day one starts');
      if(this.ledger.auctionCalendar?.calendarId===calendarId)return fail('INVALID_AMOUNT','Calendar ID is already configured');
      if(Array.from(this.ledger.auctions.values()).some(a=>a.status==='OPEN'))return fail('READ_ONLY_MODE','Settle existing auctions before changing the calendar');
      if(Array.from(this.ledger.auctions.values()).some(a=>a.calendarId===calendarId))return fail('INVALID_AMOUNT','Do not reuse an old calendar ID');
      let intent:OperationRecord;
      try{intent=this.createAndPersistIntent('AUCTION_CONFIGURE',adminId,{calendarId,firstChicagoDate});}
      catch(error){return fail('STORAGE_ERROR',String(error));}
      this.ledger.auctionCalendar={calendarId,firstChicagoDate,configuredBy:adminId,configuredAt:now};intent.status='COMMITTED';
      try{this.commit();return ok(undefined);}catch(error){return fail('STORAGE_ERROR',String(error));}
    });
  });}

  /** Read-only and audit-free. False only when openCrownAuction(now) would return ok(null) or the
   * already-open auction without mutating: no calendar, no Crown day, outside the bidding window, or
   * today's auction already exists. Any doubt answers true so the caller keeps the authoritative path. */
  public crownAuctionOpenDue(now=Date.now()):boolean{
    try{
      const calendar=this.ledger.auctionCalendar;if(!calendar)return false;
      const day=crownDayAt(calendar.firstChicagoDate,now);if(day===null)return false;
      const window=crownAuctionWindow(calendar.firstChicagoDate,day,CROWN_TIMING_POLICY_VERSION);
      if(now<window.startEpochMs||now>=window.endEpochMs)return false;
      return !this.ledger.auctions.has(`crown:${calendar.calendarId}:${day}`);
    }catch{return true;}
  }

  public openCrownAuction(now=Date.now()):EconomyResult<CrownAuctionState|null>{ return this.withFinancialScope(()=>{
    const blocked=this.checkReady();if(blocked)return blocked;
    const calendar=this.ledger.auctionCalendar;if(!calendar)return ok(null);
    let day:number|null;
    try{day=crownDayAt(calendar.firstChicagoDate,now);}catch(error){return fail('INVALID_AMOUNT',String(error));}
    if(day===null)return ok(null);
    const timingPolicyVersion=CROWN_TIMING_POLICY_VERSION;
    const window=crownAuctionWindow(calendar.firstChicagoDate,day,timingPolicyVersion);
    // A server starting after close does not silently create a backdated bidding window.
    if(now<window.startEpochMs||now>=window.endEpochMs)return ok(null);
    const id=`crown:${calendar.calendarId}:${day}`;
    return this.locker.withLocks(['global:crown-auction'],()=>{
      const existing=this.ledger.auctions.get(id);if(existing)return ok({...existing});
      if(Array.from(this.ledger.auctions.values()).some(a=>a.status==='OPEN'))return fail('READ_ONLY_MODE','Prior auction settlement is pending');
      let intent:OperationRecord;
      try{intent=this.createAndPersistIntent('AUCTION_OPEN','system',{auctionId:id,day});}
      catch(error){return fail('STORAGE_ERROR',String(error));}
      const auction:CrownAuctionState={id,recordType:'AUCTION',calendarId:calendar.calendarId,day,startEpochMs:window.startEpochMs,
        scheduledEndEpochMs:window.endEpochMs,endEpochMs:window.endEpochMs,timingPolicyVersion,settlementEpochMs:window.settlementEpochMs,extensionsCount:0,revision:1,currentBid:0,highBidderAccountId:null,status:'OPEN'};
      this.ledger.auctions.set(id,auction);intent.status='COMMITTED';
      try{this.commit();return ok({...auction});}catch(error){return fail('STORAGE_ERROR',String(error));}
    });
  });}

  public bidCrownAuction(accountId:string,auctionId:string,amount:number,requestSequence:number,expectedRevision:number,now=Date.now()):EconomyResult<CrownAuctionState>{ return this.withFinancialScope(()=>{
    const blocked=this.checkReady(accountId);if(blocked)return blocked;
    if(!Number.isSafeInteger(amount)||amount<10||!Number.isSafeInteger(requestSequence)||requestSequence<1||!Number.isSafeInteger(now))return fail('INVALID_AMOUNT','Invalid auction bid');
    const preliminary=this.ledger.auctions.get(auctionId);
    if(!preliminary)return fail('INVALID_AMOUNT','Auction is not open');
    const affected=[accountId,...(preliminary.highBidderAccountId?[preliminary.highBidderAccountId]:[])];
    const fenced=this.checkReady(affected);if(fenced)return fenced;
    return this.locker.withLocks(['global:crown-auction',...affected.map(id=>`acc:${id}`)],()=>{
      const auction=this.ledger.auctions.get(auctionId)!,bidder=this.ledger.accounts.get(accountId);
      if(!bidder)return fail('ACCOUNT_NOT_FOUND','Visit a teller before bidding');
      if(!bidder.bankCardActivated)return fail('READ_ONLY_MODE','Activate your Server Card before bidding');
      if(auction.status!=='OPEN'||now<auction.startEpochMs||now>=auction.endEpochMs)return fail('INVALID_AMOUNT','Auction is closed');
      if(auction.revision!==expectedRevision)return fail('STALE_REVISION','Auction changed; review the current high bid');
      if(requestSequence<=(bidder.lastAuctionBidSequence??0))return fail('STALE_REVISION','Bid request was already consumed');
      if(amount<crownMinimumBid(auction.currentBid))return fail('INVALID_AMOUNT',`Minimum bid is ${crownMinimumBid(auction.currentBid)} coins`);
      const previousId=auction.highBidderAccountId,previous=previousId?this.ledger.accounts.get(previousId):null;
      const increase=amount-(previousId===accountId?auction.currentBid:0);
      if(increase>bidder.coins)return fail('INSUFFICIENT_FUNDS','Available coins do not cover this bid');
      if(amount>this.config.maxBalanceCoins)return fail('BALANCE_OVERFLOW','Bid exceeds account cap');
      const oldHold=this.ledger.publicHolds.get(`bid:${auctionId}`);
      if(auction.currentBid>0&&(!previous||!oldHold||oldHold.coins!==auction.currentBid||oldHold.ownerAccountId!==previousId))return fail('CORRUPTED_DATA','Prior bid escrow missing');
      let evidence:ReturnType<typeof prepareAcceptedCrownBid>;
      try{evidence=prepareAcceptedCrownBid(this.ledger.publicHolds,auctionId,accountId,amount,auction.revision+1,now);}catch(error){return fail('STORAGE_ERROR',String(error));}
      let intent:OperationRecord;
      try{intent=this.createAndPersistIntent('AUCTION_BID',accountId,{auctionId,amount,requestSequence,previousId,previousBid:auction.currentBid},affected);}
      catch(error){return fail('STORAGE_ERROR',String(error));}
      bidder.coins-=increase;bidder.lastAuctionBidSequence=requestSequence;bidder.revision++;bidder.updatedAt=now;
      const previousBid=auction.currentBid;
      let refunded=0;
      if(previous&&previousId!==accountId){
        if(totalWealth(previous)+auction.currentBid<=this.config.maxBalanceCoins){refunded=previousBid;previous.coins+=auction.currentBid;previous.revision++;previous.updatedAt=now;}
        else this.ledger.publicHolds.set(`refund:${intent.opId}`,{holdId:`refund:${intent.opId}`,kind:'PROTECTED_REFUND',ownerAccountId:previousId!,
          operationId:intent.opId,coins:auction.currentBid,status:'HELD',revision:1,createdAt:now});
      }
      // Derive H from actual held records, including cap-blocked refunds.
      this.ledger.publicHolds.set(`bid:${auctionId}`,{holdId:`bid:${auctionId}`,kind:'AUCTION_ESCROW',ownerAccountId:accountId,
        operationId:intent.opId,coins:amount,status:'HELD',revision:(oldHold?.revision??0)+1,createdAt:oldHold?.createdAt??now});
      this.ledger.monetary.publicHeldCoins=checkedCoinSum(Array.from(this.ledger.publicHolds.values(),h=>h.status==='HELD'?h.coins:0),'public holds');
      auction.currentBid=amount;auction.highBidderAccountId=accountId;auction.revision++;
      this.ledger.publicHolds.set(evidence.holdId,evidence);
      if(auction.timingPolicyVersion===undefined&&auction.endEpochMs-now<=120000&&auction.extensionsCount<5){auction.endEpochMs+=180000;auction.extensionsCount++;}
      if(previousId&&previousId!==accountId)saveCrownOutbidNotice(this.ledger.publicHolds,auction,previousId,previousBid,refunded,now);
      intent.status='COMMITTED';
      try{this.commit();return ok({...auction});}catch(error){return fail('STORAGE_ERROR',`Bid held for recovery: ${String(error)}`);}
    });
  });}

  public settleCrownAuction(auctionId:string,now=Date.now()):EconomyResult<void>{ return this.withFinancialScope(()=>{
    const blocked=this.checkReady();if(blocked)return blocked;
    return this.locker.withLocks(['global:crown-auction','global:royal-treasury'],()=>{
      const auction=this.ledger.auctions.get(auctionId);
      if(!auction)return fail('INVALID_AMOUNT','Auction missing');
      if(auction.status!=='OPEN')return ok(undefined);
      if(!Number.isSafeInteger(now)||now<(auction.settlementEpochMs??auction.endEpochMs))return fail('INVALID_AMOUNT','Auction rewards settle at the saved settlement time');
      const bid=this.ledger.publicHolds.get(`bid:${auctionId}`);
      if(auction.currentBid>0&&(!bid||bid.coins!==auction.currentBid||bid.ownerAccountId!==auction.highBidderAccountId))return fail('CORRUPTED_DATA','Funded winning bid missing');
      const treasury=this.ledger.publicHolds.get(TREASURY_HOLD_ID);
      const nextTreasury=checkedCoinSum([treasury?.coins??0,auction.currentBid],'Royal Treasury');
      let intent:OperationRecord;
      try{intent=this.createAndPersistIntent('AUCTION_SETTLE','system',{auctionId,winningBid:auction.currentBid,winner:auction.highBidderAccountId},auction.highBidderAccountId?[auction.highBidderAccountId]:[]);}
      catch(error){return fail('STORAGE_ERROR',String(error));}
      auction.status=auction.currentBid===0?'NO_BIDS':'SETTLED';auction.settledAt=now;auction.revision++;
      if(auction.currentBid>0){
        this.ledger.publicHolds.delete(`bid:${auctionId}`);
        this.ledger.publicHolds.set(TREASURY_HOLD_ID,{holdId:TREASURY_HOLD_ID,kind:'ROYAL_TREASURY',coins:nextTreasury,status:'HELD',revision:(treasury?.revision??0)+1,createdAt:treasury?.createdAt??now});
        const id=`claim:${auctionId}`;
        if(this.ledger.auctionClaims.has(id)){this.freezeGateway('Duplicate auction winner claim');return fail('CORRUPTED_DATA','Winner claim already exists');}
        this.ledger.auctionClaims.set(id,{id,recordType:'AUCTION_CLAIM',auctionId,winnerAccountId:auction.highBidderAccountId!,day:auction.day,
          winningBidAmount:auction.currentBid,settledAt:now,status:'PENDING',catalogVersion:1,rewardSpec:JSON.stringify(CROWN_LOTS[auction.day-1])});
      }
      saveCrownSettlementNotice(this.ledger.publicHolds,auction,now);
      intent.status='COMMITTED';
      try{this.commit();return ok(undefined);}catch(error){return fail('STORAGE_ERROR',`Auction settlement held: ${String(error)}`);}
    });
  });}

  /** Exact observed items/capacity must be prepared before this durable claim boundary. */
  public deliverCrownClaim(accountId:string,claimId:string,prepared:PreparedCrownDelivery,now=Date.now()):EconomyResult<CrownDeliveryReceipt>{ return this.withFinancialScope(()=>{
    const blocked=this.checkReady(accountId);if(blocked)return blocked;
    return this.locker.withLocks([`acc:${accountId}`,`crown-claim:${claimId}`],()=>{
      const claim=this.ledger.auctionClaims.get(claimId);
      if(!claim||claim.winnerAccountId!==accountId)return fail('INVALID_AMOUNT','Auction claim not owned by this account');
      if(claim.status==='CLAIMED')return ok({claimId,operationId:claim.operationId!,status:'CLAIMED',day:claim.day});
      if(claim.status!=='PENDING')return fail('QUARANTINE_ERROR','Auction delivery needs investigation; do not retry');
      if(claim.catalogVersion!==1||claim.rewardSpec!==JSON.stringify(CROWN_LOTS[claim.day-1]))return fail('QUARANTINE_ERROR','Saved auction reward definition requires review before delivery');
      if(!prepared.nativeQualified||!prepared.hasCapacity||prepared.day!==claim.day||typeof prepared.manifest!=='string'||
        !prepared.manifest||prepared.manifest.length>3000||!Number.isSafeInteger(now)||now<claim.settledAt)
        return fail('INVALID_AMOUNT','Qualified exact reward and full inventory capacity are required before claiming');
      let intent:OperationRecord;
      try{intent=this.createAndPersistIntent('AUCTION_CLAIM',accountId,{claimId,day:claim.day,manifest:prepared.manifest},[accountId]);}
      catch(error){return fail('STORAGE_ERROR',String(error));}
      claim.status='DELIVERY_INTENT';claim.operationId=intent.opId;
      let result:'DELIVERED'|'NOT_DELIVERED'|'AMBIGUOUS'='AMBIGUOUS';
      try{result=prepared.deliver(intent.opId);}catch{/* Native throw is ambiguous, never proof of no delivery. */}
      if(result==='DELIVERED'){
        claim.status='CLAIMED';claim.claimedAt=now;intent.status='COMMITTED';
      }else if(result==='NOT_DELIVERED'){
        claim.status='PENDING';delete claim.operationId;intent.status='FAILED';intent.failureReason='Native adapter proved zero delivery';
      }else{
        claim.status='BLOCKED';this.quarantineOperation(intent,'Auction item delivery ambiguous; native custody proof required');
      }
      try{this.commit();}catch(error){return fail('STORAGE_ERROR',`Auction delivery fenced after publication failure: ${String(error)}`);}
      if(result!=='DELIVERED')return fail('QUARANTINE_ERROR',result==='NOT_DELIVERED'?'Nothing delivered; capacity changed':'Delivery ambiguous; claim blocked for investigation');
      return ok({claimId,operationId:intent.opId,status:'CLAIMED',day:claim.day});
    });
  });}

  public collectProtectedRefund(accountId:string,holdId:string):EconomyResult<number>{ return this.withFinancialScope(()=>{
    const blocked=this.checkReady(accountId);if(blocked)return blocked;
    return this.locker.withLocks([`acc:${accountId}`,`hold:${holdId}`],()=>{
      const hold=this.ledger.publicHolds.get(holdId),account=this.ledger.accounts.get(accountId);
      if(!hold||hold.kind!=='PROTECTED_REFUND'||hold.ownerAccountId!==accountId||hold.status!=='HELD'||!account)return fail('INVALID_AMOUNT','Protected refund not available');
      const amount=hold.coins;if(totalWealth(account)+amount>this.config.maxBalanceCoins)return fail('BALANCE_OVERFLOW','Free balance headroom before collecting this protected refund');
      let intent:OperationRecord;
      try{intent=this.createAndPersistIntent('AUCTION_BID',accountId,{collectRefund:holdId,amount},[accountId]);}
      catch(error){return fail('STORAGE_ERROR',String(error));}
      account.coins+=amount;account.revision++;this.ledger.publicHolds.delete(holdId);this.ledger.monetary.publicHeldCoins-=amount;intent.status='COMMITTED';
      try{this.commit();return ok(amount);}catch(error){return fail('STORAGE_ERROR',String(error));}
    });
  });}

  /** Free teller activation; it reserves no stall, column or job storage. */
  public activateBankCard(accountId: string): EconomyResult<void> { return this.withFinancialScope(() => {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`acc:${accountId}`], () => {
      const account = this.ledger.accounts.get(accountId);
      if (!account) return fail('ACCOUNT_NOT_FOUND', 'Visit a teller to register your account');
      if (account.bankCardActivated) return ok(undefined);
      let intent: OperationRecord;
      try { intent = this.createAndPersistIntent('ACTIVATE_CARD', accountId, {}, [accountId]); }
      catch (error) { return fail('STORAGE_ERROR', `Card activation intent not saved: ${String(error)}`); }
      account.bankCardActivated = true;
      account.revision++;account.updatedAt = Date.now();
      intent.status = 'COMMITTED';intent.afterRevisions[accountId] = account.revision;
      try { this.commit(); }
      catch (error) { return fail('STORAGE_ERROR', `Card activation held for recovery: ${String(error)}`); }
      return ok(undefined);
    });
  }); }

  /** Account IDs must be resolved by the authenticated caller; names are never IDs. */
  public transferCoins(senderId: string, recipientId: string, amountCoins: number, requestId: string,
    expectedRevisions?: { sender: number; recipient: number }): EconomyResult<TransferReceipt> { return this.withFinancialScope(() => {
    const blocked = this.checkReady([senderId, recipientId]);
    if (blocked) return blocked;
    if (!senderId || !recipientId || senderId === recipientId || !Number.isSafeInteger(amountCoins) || amountCoins < 1 ||
        typeof requestId !== 'string' || !/^[1-9][0-9]{0,14}$/.test(requestId) || !Number.isSafeInteger(Number(requestId))) {
      return fail('INVALID_AMOUNT', 'Choose distinct registered accounts, a positive integer amount and a valid request ID');
    }
    return this.locker.withLocks([`acc:${senderId}`, `acc:${recipientId}`], () => {
      const previous = this.ledger.operations.find(op => op.type === 'TRANSFER' && op.initiatorAccountId === senderId && op.details.requestId === requestId);
      if (previous) {
        if (previous.details.recipientId !== recipientId || previous.details.amountCoins !== amountCoins) {
          return fail('INVALID_AMOUNT', 'Transfer request ID already belongs to different payment details');
        }
        if (previous.status === 'COMMITTED' && previous.details.receipt) return ok(previous.details.receipt as TransferReceipt);
        return fail('READ_ONLY_MODE', 'The original transfer is held for recovery; do not submit a replacement');
      }
      const sender = this.ledger.accounts.get(senderId), recipient = this.ledger.accounts.get(recipientId);
      if (!sender || !recipient) return fail('ACCOUNT_NOT_FOUND', 'Both transfer accounts must already be registered');
      if (Number(requestId) <= (sender.lastTransferSequence ?? 0)) return fail('INVALID_AMOUNT', 'Transfer request was already consumed');
      if (expectedRevisions && (sender.revision !== expectedRevisions.sender || recipient.revision !== expectedRevisions.recipient)) {
        return fail('INVALID_AMOUNT', 'Balances changed; review a fresh transfer confirmation');
      }
      if (sender.coins < amountCoins) return fail('INSUFFICIENT_FUNDS', 'Available coins do not cover this transfer');
      const recipientWealth = totalWealth(recipient) + amountCoins;
      if (!Number.isSafeInteger(recipientWealth) || recipientWealth > this.config.maxBalanceCoins) {
        return fail('BALANCE_OVERFLOW', 'Recipient balance cap would be exceeded, including pending earnings');
      }
      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent('TRANSFER', senderId, {
          requestId, recipientId, amountCoins, senderBefore: sender.coins, recipientBefore: recipient.coins,
          senderRevision: sender.revision, recipientRevision: recipient.revision,
        }, [senderId, recipientId]);
      } catch (error) { return fail('STORAGE_ERROR', `Transfer intent not committed: ${String(error)}`); }
      sender.coins -= amountCoins; recipient.coins += amountCoins;
      sender.lastTransferSequence = Number(requestId);
      sender.revision++; recipient.revision++;
      sender.updatedAt = recipient.updatedAt = Date.now();
      const receipt: TransferReceipt = {
        opId: intent.opId, requestId, senderAccountId: senderId, recipientAccountId: recipientId,
        amountCoins, senderAvailableCoins: sender.coins, recipientAvailableCoins: recipient.coins, timestamp: intent.timestamp,
      };
      intent.details.receipt = receipt;
      intent.afterRevisions[senderId] = sender.revision;
      intent.afterRevisions[recipientId] = recipient.revision;
      intent.status = 'COMMITTED';
      try { this.commit(); }
      catch (error) { return fail('STORAGE_ERROR', `Transfer held after persistence failure: ${String(error)}`); }
      return ok(receipt);
    });
  }); }

  public deposit(accountId: string, diamondCount: number): EconomyResult<DepositReceipt> { return this.withFinancialScope(() => {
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
  }); }

  /** Operator authorization belongs to the native caller. Real diamonds are consumed
   * once behind a durable intent; no personal balance is credited for the same backing. */
  public depositRoyalDiamonds(actorAccountId:string,diamondCount:number,requestSequence:number,source?:RoyalDiamondSource){
    if(!Number.isSafeInteger(requestSequence)||requestSequence<1)return fail<never>('INVALID_AMOUNT','A fresh deposit request sequence is required');
    return this.recordRoyalDeposit(actorAccountId,diamondCount,requestSequence,source);
  }

  /** The registered chest has its own custody. The operator is recorded as the
   * registration author; their personal inventory and replay cursor are unused. */
  public refillFromStaffChest(configuredBy:string,diamondCount:number,source:RoyalDiamondSource){
    return this.recordRoyalDeposit(configuredBy,diamondCount,undefined,source);
  }

  private checkStaffRefill(configuredBy:string,diamondCount:number,sourceId:string):EconomyResult<never>|null {
    const hold=this.ledger.publicHolds.get(STAFF_RESERVE_CONFIG);
    if(!hold?.payload||hold.kind!=='SERVICE_STATE'||hold.status!=='HELD'||hold.coins!==0)
      return fail('INVALID_AMOUNT','Active staff chest registration is missing');
    try{
      const envelope=JSON.parse(hold.payload),registration=envelope?.data;
      if(envelope?.version!==1||registration?.version!==1||registration.configuredBy!==configuredBy||registration.sourceId!==sourceId)
        return fail('STALE_REVISION','Staff chest registration changed');
      const free=this.ledger.publicHolds.get(TREASURY_HOLD_ID)?.coins??0;
      if(staffRefillPlan(free,diamondCount,true).diamonds!==diamondCount)
        return fail('STALE_REVISION','Treasury refill target changed');
    }catch(error){return fail('CORRUPTED_DATA',String(error));}
    return null;
  }

  private recordRoyalDeposit(actorAccountId:string,diamondCount:number,requestSequence:number|undefined,source?:RoyalDiamondSource):EconomyResult<{
    opId:string;requestedDiamonds:number;depositedDiamonds:number;treasuryCoins:number;timestamp:number}>{ return this.withFinancialScope(()=>{
    const automatic=requestSequence===undefined;
    const blocked=this.checkReady(automatic?undefined:actorAccountId);if(blocked)return blocked;
    if(!this.storageManager.isCowEnabled()||!Number.isSafeInteger(diamondCount)||diamondCount<1||
      !Number.isSafeInteger(diamondCount*10)||(automatic&&!source))
      return fail('INVALID_AMOUNT','A positive whole diamond quantity and fresh request sequence are required');
    if(source&&(typeof source.sourceId!=='string'||!/^[-a-zA-Z0-9_:./]{1,200}$/.test(source.sourceId)||diamondCount>STAFF_REFILL_MAX_DIAMONDS))
      return fail('INVALID_AMOUNT',`Registered staff source requires a valid identity and at most ${STAFF_REFILL_MAX_DIAMONDS} diamonds per operation`);
    return this.locker.withLocks([`acc:${actorAccountId}`,'global:reserve','global:royal-treasury',...(source?[`royal-source:${source.sourceId}`]:[])],()=>{
      if(automatic&&source){
        const invalid=this.checkStaffRefill(actorAccountId,diamondCount,source.sourceId);
        if(invalid)return invalid;
      }
      const actor=this.ledger.accounts.get(actorAccountId);if(!actor)return fail('ACCOUNT_NOT_FOUND','Operator bank account missing');
      if(requestSequence!==undefined&&requestSequence<=(actor.lastRoyalDepositSequence??0))return fail('INVALID_AMOUNT','Royal deposit request already consumed; inspect its audit receipt');
      const old=this.ledger.publicHolds.get(TREASURY_HOLD_ID),credit=diamondCount*10;
      if(old&&(old.kind!=='ROYAL_TREASURY'||old.status!=='HELD'))return fail('CORRUPTED_DATA','Royal Treasury identity invalid');
      if(!Number.isSafeInteger((old?.coins??0)+credit)||!Number.isSafeInteger((this.ledger.reserveDiamonds+diamondCount)*10))return fail('BALANCE_OVERFLOW','Royal deposit exceeds numeric backing capacity');
      let sourceSnapshot:{diamonds:number;manifest:string}|undefined;
      try{
        if(source){
          sourceSnapshot=source.inspect();
          if(!sourceSnapshot||!Number.isSafeInteger(sourceSnapshot.diamonds)||sourceSnapshot.diamonds<0||typeof sourceSnapshot.manifest!=='string'||
            !sourceSnapshot.manifest||sourceSnapshot.manifest.length>4096)throw Error('Registered source inspection is invalid');
        }
        if((sourceSnapshot?.diamonds??this.inventoryPort.countDiamonds(actorAccountId))<diamondCount)return fail('INSUFFICIENT_ITEMS','Diamond source lacks the required ordinary diamonds');
      }catch(error){return fail('STORAGE_ERROR',`Diamond source could not be inspected: ${String(error)}`);}
      let intent:OperationRecord;
      if(requestSequence!==undefined)actor.lastRoyalDepositSequence=requestSequence;
      try{intent=this.createAndPersistIntent('ROYAL_DEPOSIT',automatic?'staff_reserve_monitor':actorAccountId,
        {diamondCount,...(automatic?{configuredBy:actorAccountId}:{requestSequence}),...(source?{sourceId:source.sourceId,sourceManifest:sourceSnapshot!.manifest}:{})},automatic?[]:[actorAccountId]);}
      catch(error){return fail('STORAGE_ERROR',String(error));}
      let removed:number;
      try{
        const result=source?source.removeDiamonds(diamondCount,sourceSnapshot!.manifest):this.inventoryPort.removeDiamonds(actorAccountId,diamondCount);removed=result.removedCount;
        if(!Number.isSafeInteger(removed)||removed<0||removed>diamondCount||(result.success&&removed!==diamondCount))throw new Error('Native removal count is contradictory');
      }catch(error){
        this.quarantineOperation(intent,`Royal diamond custody ambiguous: ${String(error)}`);
        try{this.commit();}catch{/* Existing storage failure fence preserves the intent. */}
        return fail('QUARANTINE_ERROR','Diamond transfer uncertain; do not retry or mint Treasury funds');
      }
      if(removed===0){intent.status='FAILED';intent.failureReason='Native adapter proved zero diamonds removed';}
      else{
        this.ledger.reserveDiamonds+=removed;
        this.ledger.publicHolds.set(TREASURY_HOLD_ID,{holdId:TREASURY_HOLD_ID,kind:'ROYAL_TREASURY',status:'HELD',
          coins:(old?.coins??0)+removed*10,revision:(old?.revision??0)+1,createdAt:old?.createdAt??intent.timestamp});
        this.ledger.monetary.publicHeldCoins+=removed*10;
        intent.status='COMMITTED';intent.details.depositedDiamonds=removed;intent.details.treasuryCredit=removed*10;
      }
      try{this.commit();}catch(error){return fail('STORAGE_ERROR',`Royal deposit publication uncertain; inspect audit: ${String(error)}`);}
      if(!removed)return fail('INSUFFICIENT_ITEMS','No diamonds transferred');
      return ok({opId:intent.opId,requestedDiamonds:diamondCount,depositedDiamonds:removed,treasuryCoins:(old?.coins??0)+removed*10,timestamp:intent.timestamp});
    });
  });}

  /** Explicit diamond unit API. The development COW policy charges 11 coins per diamond. */
  public withdrawDiamonds(accountId: string, diamondCount: number): EconomyResult<WithdrawReceipt> {
    const unitPrice = this.storageManager.isCowEnabled() ? 11 : this.config.diamondToCoinRate;
    if (!Number.isSafeInteger(diamondCount) || diamondCount < 1 || !Number.isSafeInteger(diamondCount * unitPrice)) {
      return fail('INVALID_AMOUNT', 'Withdrawal quantity must be a positive safe integer number of diamonds');
    }
    return this.withdraw(accountId, diamondCount * unitPrice);
  }

  /** Compatibility API uses a coin budget; callers selecting diamonds use withdrawDiamonds. */
  public withdraw(accountId: string, coinAmount: number): EconomyResult<WithdrawReceipt> { return this.withFinancialScope(() => {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;

    const unitPrice = this.storageManager.isCowEnabled() ? 11 : this.config.diamondToCoinRate;
    if (!Number.isSafeInteger(coinAmount) || coinAmount < unitPrice) {
      return fail(
        'INVALID_AMOUNT',
        `Withdrawal coin budget must be >= ${unitPrice} coins for one diamond`
      );
    }

    return this.locker.withLocks([`acc:${accountId}`, 'global:reserve'], () => {
      const acc = this.ledger.accounts.get(accountId);
      if (!acc) return fail('ACCOUNT_NOT_FOUND', `Account '${accountId}' not found`);

      const diamondsToDispense = Math.floor(coinAmount / unitPrice);
      const coinsToDebit = diamondsToDispense * unitPrice;
      const remainderCoins = coinAmount % unitPrice;

      if (acc.coins < coinsToDebit) {
        return fail('INSUFFICIENT_FUNDS', `Account has ${acc.coins} coins; requires ${coinsToDebit}`);
      }
      const fee = this.storageManager.isCowEnabled()
        ? calculateWithdrawal(diamondsToDispense, this.ledger.monetary.lotteryPotCoins, acc.coins) : null;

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
      if (fee) {
        routeCollectedFee(this.ledger,fee.feeCoins,intent.timestamp,'withdrawal');
      }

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
        feeCoins: fee?.feeCoins ?? 0,
        diamondCountDispensed: diamondsToDispense,
        remainderCoins,
        newBalanceCoins: acc.coins,
        reserveDiamonds: this.ledger.reserveDiamonds,
        timestamp: intent.timestamp,
      });
    });
  }); }

  // ==========================================
  // STALL APIS (CLAIM, RENAME, ABANDON, FORECLOSE)
  // ==========================================

  public claimStall(
    accountId: string,
    stallId: string,
    displayName: string,
    location: StallLocation,
    options?: { skipFee?: boolean; requireFee?: boolean; tier?: 5 | 10 | 20; columnId?: string }
  ): EconomyResult<StallRecord> { return this.withFinancialScope(() => {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;

    return this.locker.withLocks([`acc:${accountId}`, `stl:${stallId}`], () => {
      const account = this.getOrCreateAccount(accountId, accountId);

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

      const isFeeRequired = !options?.skipFee && (options?.requireFee === true || account.bankCardActivated === true);
      if (isFeeRequired) {
        if (account.coins < 10) {
          return fail('INSUFFICIENT_FUNDS', `Insufficient available coins for stall opening: required 10, available ${account.coins}`);
        }
      }

      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent('CLAIM_STALL', accountId, { stallId, location, feePaid: isFeeRequired ? 10 : 0 }, [accountId]);
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to persist claim stall intent: ${String(err)}`);
      }

      if (isFeeRequired) {
        account.coins -= 10;
        account.revision++;
        account.updatedAt = Date.now();
        routeCollectedFee(this.ledger, 10, intent.timestamp,'stallOpening');
      }

      const stallTier = options?.tier ?? 5;
      let columnId = options?.columnId;
      if (!columnId && this.columnAllocator) {
        const allocated = this.columnAllocator.allocateColumn(stallId, accountId);
        if (allocated) columnId = allocated;
      }
      if (!columnId) {
        columnId = `col_${stallId}`;
      }
      const stall: StallRecord = {
        status: 'ACTIVE',
        stallId,
        ownerAccountId: accountId,
        displayName: this.sanitizeDisplayName(displayName || stallId),
        location,
        revision: 1,
        tier: stallTier,
        columnId,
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
  }); }

  public upgradeStall(
    accountId: string,
    stallId: string,
    options?: UpgradeStallOptions
  ): EconomyResult<UpgradeReceipt> { return this.withFinancialScope(() => {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;

    return this.locker.withLocks([`acc:${accountId}`, `stl:${stallId}`], () => {
      const stall = this.ledger.stalls.get(stallId);
      if (!stall) return fail('STALL_NOT_FOUND', `Stall '${stallId}' does not exist`);
      if (stall.ownerAccountId !== accountId) return fail('STALL_NOT_OWNED', 'Only the stall owner can upgrade listing capacity');

      const rawNonce = options?.requestId ?? options?.requestNonce;
      const nonceStr = rawNonce !== undefined ? String(rawNonce) : undefined;
      if (nonceStr !== undefined) {
        if (!/^[1-9][0-9]{0,14}$/.test(nonceStr) || !Number.isSafeInteger(Number(nonceStr))) {
          return fail('INVALID_AMOUNT', 'Upgrade request ID must be a positive integer sequence');
        }
        const previous = this.ledger.operations.find(
          op => op.type === 'UPGRADE_STALL' &&
                op.initiatorAccountId === accountId &&
                op.details.requestId === nonceStr
        );
        if (previous) {
          if (previous.details.stallId !== stallId) {
            return fail('INVALID_AMOUNT', 'Upgrade request ID already belongs to different upgrade details');
          }
          if (previous.status === 'COMMITTED' && previous.details.receipt) {
            return ok(previous.details.receipt as UpgradeReceipt);
          }
          return fail('READ_ONLY_MODE', 'The original upgrade is held for recovery; do not submit a replacement');
        }
        const account = this.ledger.accounts.get(accountId);
        if (account && Number(nonceStr) <= (account.lastUpgradeSequence ?? 0)) {
          return fail('STALE_REVISION', 'Upgrade request was already consumed');
        }
      }

      if (options?.expectedRevision !== undefined && stall.revision !== options.expectedRevision) {
        return fail('STALE_REVISION', `Stall revision changed; expected ${options.expectedRevision}, current ${stall.revision}`);
      }

      const currentTier = stall.tier ?? 5;
      if (currentTier >= 20) return fail('LOT_LIMIT_EXCEEDED', 'Stall is already at the maximum capacity tier (20 lots)');

      const targetTier = currentTier === 5 ? 10 : 20;
      const cost = targetTier === 10 ? 10 : 20;

      if (options?.expectedTier !== undefined && options.expectedTier !== targetTier) {
        return fail('STALE_REVISION', `Quoted upgrade tier changed; quoted ${options.expectedTier}, current target ${targetTier}`);
      }

      if (options?.expectedCost !== undefined && options.expectedCost !== cost) {
        return fail('STALE_PRICE', `Quoted upgrade cost changed; quoted ${options.expectedCost}, current cost ${cost}`);
      }

      const account = this.ledger.accounts.get(accountId);
      if (!account || account.coins < cost) {
        return fail('INSUFFICIENT_FUNDS', `Insufficient coins to upgrade stall listing capacity: required ${cost}, available ${account?.coins ?? 0}`);
      }

      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent('UPGRADE_STALL', accountId, {
          stallId,
          fromTier: currentTier,
          toTier: targetTier,
          cost,
          requestId: nonceStr,
        }, [accountId]);
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to persist upgrade stall intent: ${String(err)}`);
      }

      account.coins -= cost;
      if (nonceStr !== undefined) {
        account.lastUpgradeSequence = Math.max(account.lastUpgradeSequence ?? 0, Number(nonceStr));
      }
      account.revision++;
      account.updatedAt = Date.now();
      stall.tier = targetTier as 5 | 10 | 20;
      stall.revision++;
      stall.updatedAt = Date.now();

      routeCollectedFee(this.ledger, cost, intent.timestamp,'stallUpgrade');

      const receipt: UpgradeReceipt = {
        opId: intent.opId,
        stallId,
        accountId,
        previousTier: currentTier,
        newTier: targetTier,
        cost,
        requestId: nonceStr,
        timestamp: intent.timestamp,
      };

      intent.details.receipt = receipt;
      intent.afterRevisions[accountId] = account.revision;
      intent.status = 'COMMITTED';
      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to commit stall upgrade: ${String(err)}`);
      }

      return ok(receipt);
    });
  }); }

  public renameStall(accountId: string, stallId: string, newDisplayName: string): EconomyResult<StallRecord> { return this.withFinancialScope(() => {
    const custodyStall=stallId;if(custodyStall){const custody=this.stallCustodyBlocked(custodyStall);if(custody)return custody;}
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
  }); }

  /**
   * Abandon safely assigns unsold active lots to owner recovery before releasing stall.
   * Serializes with buyLot by locking all active lot keys in deterministic order.
   */
  public abandonStall(accountId: string, stallId: string): EconomyResult<void> { return this.withFinancialScope(() => {
    const custodyStall=stallId;if(custodyStall){const custody=this.stallCustodyBlocked(custodyStall);if(custody)return custody;}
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

      const compositeRecoveries=new Map<string,QuarantineRecord>();
      try{for(const id of stall.lotIds){const lot=this.ledger.lots.get(id);if(lot?.status==='ACTIVE'&&lot.catalog)compositeRecoveries.set(id,this.prepareCatalogRecovery(lot,accountId,'pending-operation','STALL_ABANDONED'));}}
      catch(error){return fail('QUARANTINE_ERROR',String(error));}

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

          const composite=compositeRecoveries.get(lotId);if(composite){this.ledger.recoveries.set(composite.recoveryId,{...composite,opId:intent.opId});continue;}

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
  }); }

  public reconcileDrainedStorage(): EconomyResult<void> { return this.withFinancialScope(() => {
    const blocked=this.checkReady();if(blocked)return blocked;
    const before=this.ledger.stalls.size;this.releaseDrainedStalls();
    if(this.ledger.stalls.size!==before){try{this.commit();}catch(error){return fail('STORAGE_ERROR',String(error));}}
    return ok(undefined);
  }); }

  private releaseDrainedStalls(): void {
    for (const [id, stall] of this.ledger.stalls) {
      if (stall.status !== 'DRAINING') continue;
      const held = Array.from(this.ledger.recoveries.values()).some(r =>
        r.originStallId === id && (r.status === 'PENDING' || r.status === 'BLOCKED'));
      if (held || this.isAccountFenced(stall.ownerAccountId)) continue;
      try {
        if (this.escrowPort.isStallEmpty(id)) {
          if (this.columnAllocator && stall.columnId) {
            this.columnAllocator.releaseColumn(stall.columnId, id);
          }
          // Paid listing rights belong to the player even when their emptied
          // market stall closes; the request service retains the same column.
          const bindings=this.ledger.publicHolds.get('bank:column_bindings');
          if(bindings?.payload){
            const payload=JSON.parse(bindings.payload);
            if(!Array.isArray(payload?.data?.rows))throw new Error('Invalid storage bindings');
            const row=payload.data.rows.find((r:{accountId:string;columnId:string;stallId:string})=>r.accountId===stall.ownerAccountId&&r.columnId===stall.columnId&&r.stallId===id);
            if(!row)throw new Error('Missing paid storage binding');
            row.marketTier=Math.max(row.marketTier,stall.tier??5);row.revision++;bindings.payload=JSON.stringify(payload);bindings.revision++;
          }
          this.ledger.stalls.delete(id);
        }
      }
      catch (_) { /* Storage unavailable is never proof of emptiness. */ }
    }
  }

  public forecloseStall(adminId: string, stallId: string, reason: string): EconomyResult<ForecloseReceipt> { return this.withFinancialScope(() => {
    const custodyStall=stallId;if(custodyStall){const custody=this.stallCustodyBlocked(custodyStall);if(custody)return custody;}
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
          quarantinedCount += lot.catalog?cargoRemaining(cargoFromListing(lot.catalog)):lot.count;
        }
      }

      const ownerAccountId = stall.ownerAccountId;
      if (foreclosedCount > 0) {
        const capErr = this.checkRecoveryCapacity(ownerAccountId, foreclosedCount);
        if (capErr) return capErr;
      }

      const compositeRecoveries=new Map<string,QuarantineRecord>();
      try{for(const id of stall.lotIds){const lot=this.ledger.lots.get(id);if(lot?.status==='ACTIVE'&&lot.catalog)compositeRecoveries.set(id,this.prepareCatalogRecovery(lot,ownerAccountId,'pending-operation',`STALL_FORECLOSED: ${reason}`));}}
      catch(error){return fail('QUARANTINE_ERROR',String(error));}

      let intent: OperationRecord;
      try {
        intent = this.createAndPersistIntent(
          'FORECLOSE_STALL',
          adminId,
          { stallId, ownerAccountId, shopName:stall.displayName, ownerName:this.ledger.accounts.get(ownerAccountId)?.displayName??ownerAccountId, reason, foreclosedCount, quarantinedCount },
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

          const composite=compositeRecoveries.get(lotId);if(composite){this.ledger.recoveries.set(composite.recoveryId,{...composite,opId:intent.opId});continue;}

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
  }); }

  // ==========================================
  // SHOP LISTING APIS (LIST, REPRICE, DELIST, BUY)
  // ==========================================

  public listLot(
    sellerAccountId: string,
    stallId: string,
    item: TItem,
    priceCoins: number,
    count: number,
    pack?:{name:string;components:readonly {item:TItem;count:number}[];stockCopies?:number;kind?:'LOT'}
  ): EconomyResult<ListReceipt> { return this.withFinancialScope(() => {
    const custodyStall=stallId;if(custodyStall){const custody=this.stallCustodyBlocked(custodyStall,true);if(custody)return custody;}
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

    const stock=pack?.kind==='LOT';
    if(stock&&(!Number.isSafeInteger(pack.stockCopies)||pack.stockCopies!<1||pack.stockCopies!>16||pack.components.length!==1))return fail('INVALID_AMOUNT','Stock must be one to sixteen complete purchases of one exact item');
    const selections=stock?Array.from({length:pack!.stockCopies!},()=>({item,count})):pack?.components??[{item,count}];
    if(pack&&(this.catalogQualified?.()!==true||!Array.isArray(selections)||selections.length<1||selections.length>(stock?16:6)))return fail('READ_ONLY_MODE','Pack custody is awaiting qualification');
    if(pack&&(!stock&&new Set(selections.map(c=>c.item)).size!==selections.length||selections.some(c=>!Number.isSafeInteger(c.count)||c.count<1)))return fail('INVALID_AMOUNT','Choose distinct actual component stacks and positive quantities');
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
      const stallListingLimit = Math.min(stall.tier ?? 5, this.config.maxLotsPerStall);
      if (activeLots >= stallListingLimit) {
        return fail('LOT_LIMIT_EXCEEDED', `Stall reached maximum capacity of ${stallListingLimit} lots`);
      }

      if(pack&&!stock&&(stall.tier??5)!==20)return fail('LOT_LIMIT_EXCEEDED','Pack listings require twenty listing slots');
      for(const selection of selections){const support=this.inventoryPort.isSupportedItem(selection.item);if(!support.supported)return fail('ITEM_TYPE_UNSUPPORTED',support.reason??'Item type is unsupported for economy listing');}
      const preview={...this.inventoryPort.createPreview(item),...(stock?{amount:count}:{})},lotId=this.generateLotId(),escrowSlotKey=`esc_${stallId}_${lotId}`;
      const keys=selections.map((_,index)=>index?`${escrowSlotKey}_c${index+1}`:escrowSlotKey);
      let catalog:ListingCatalog|undefined;
      if(pack){
        if(!this.inventoryPort.describeExactItem)return fail('ITEM_TYPE_UNSUPPORTED','Exact native component identity is unavailable');
        try{
          if(stock&&!this.inventoryPort.hasItem(sellerAccountId,it=>it===item,count*selections.length))throw Error('Total selected stock changed');
          catalog={version:1,kind:stock?'LOT':'PACK',name:pack.name,components:(stock?selections.slice(0,1):selections).map(selection=>{
            const native=this.inventoryPort.describeExactItem!(selection.item);
            if(selection.count>native.count||!this.inventoryPort.hasItem(sellerAccountId,it=>it===selection.item,selection.count))throw Error('Selected component stock changed');
            return {quantity:selection.count,nativeMaxStack:native.nativeMaxStack,identity:native.identity,preview:{...this.inventoryPort.createPreview(selection.item),amount:selection.count}};
          }),stock:stock?keys.map((key,index)=>({copyId:`${lotId}_stock${index+1}`,escrowSlotKeys:[key]})):[{copyId:lotId,escrowSlotKeys:keys}],offers:[]};
          validateListingCatalog(catalog,priceCoins);catalog=JSON.parse(JSON.stringify(catalog)) as ListingCatalog;if(utf8ByteLength(JSON.stringify(catalog))>22000)throw Error('Exact pack metadata exceeds the bounded listing record');
          const capacity=this.checkRecoveryCapacity(sellerAccountId,selections.length);if(capacity)return capacity;
        }catch(error){return fail('INVALID_AMOUNT',String(error));}
        if(!stock)count=selections.reduce((sum,selection)=>sum+selection.count,0);
      }
      let intent: OperationRecord;

      try {
        intent = this.createAndPersistIntent(
          'LIST',
          sellerAccountId,
          { stallId, lotId, escrowSlotKey, priceCoins, count,...(catalog?{...(stock?{stockComponent:{quantity:catalog.components[0].quantity,identity:catalog.components[0].identity,keys},initialStockCopies:selections.length,sourceSelection:this.inventoryPort.selectionEvidence?.(item)}:{packComponents:catalog.components.map((component,index)=>({key:keys[index],quantity:component.quantity,identity:component.identity}))}),componentIndex:0}:{} ) },
          [sellerAccountId]
        );
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to persist list intent: ${String(err)}`);
      }

      const reserved:string[]=[],stored:number[]=[];
      try{for(const key of keys){this.escrowPort.reserve(key,stallId);reserved.push(key);}}
      catch(error){
        if(error instanceof EscrowCapacityError){
          try{for(const key of reserved)this.escrowPort.release(key);}catch(releaseError){this.freezeGateway(`Reservation cleanup failed: ${String(releaseError)}`);this.quarantineOperation(intent,String(releaseError));try{this.commit();}catch{}return fail('READ_ONLY_MODE','Pack storage reservation is held');}
          intent.status='FAILED';intent.failureReason=error.message;try{this.commit();}catch(failure){return fail('STORAGE_ERROR',String(failure));}return fail('ESCROW_ERROR',error.message);
        }
        this.quarantineOperation(intent,`Storage reservation failed: ${String(error)}`);try{this.commit();}catch{}return fail('ESCROW_ERROR',`Storage reservation failed; listing held: ${String(error)}`);
      }
      const recoverStored=()=>{for(const index of stored){const recoveryId=this.generateRecoveryId();this.ledger.recoveries.set(recoveryId,{recoveryId,originStallId:stallId,ownerAccountId:sellerAccountId,opId:intent.opId,escrowSlotKey:keys[index],itemPreview:catalog!.components[stock?0:index].preview,count:selections[index].count,reason:'PACK_LISTING_INCOMPLETE_REAL_STOCK',status:'PENDING',createdAt:Date.now()});}};
      for(const [index,selection] of selections.entries()){
        if(pack){intent.details.componentIndex=index;try{this.commit();}catch(error){return fail('STORAGE_ERROR',`Component intent could not be persisted: ${String(error)}`);}}
        let removal:{success:boolean;item?:TItem;errorReason?:string};
        try{removal=this.inventoryPort.removeItem(sellerAccountId,it=>it===selection.item,selection.count);}
        catch(error){if(pack)recoverStored();this.freezeGateway(`removeItem threw unexpectedly during listLot: ${String(error)}`);this.quarantineOperation(intent,`Item removal threw unexpectedly: ${String(error)}`);try{this.commit();}catch{}return fail('READ_ONLY_MODE','Item removal is held for investigation');}
        if(!removal.success||!removal.item){
          if(pack)recoverStored();try{for(const key of reserved.slice(index))this.escrowPort.release(key);}catch(error){this.freezeGateway(`Reservation release failed: ${String(error)}`);}
          intent.status='FAILED';intent.failureReason=removal.errorReason??'Failed to remove item from seller inventory';try{this.commit();}catch{}return fail('INSUFFICIENT_ITEMS',removal.errorReason??'Listing incomplete; original stored components are available in recovery');
        }
        try{this.escrowPort.deposit(keys[index],removal.item);if(catalog){const actual=this.inventoryPort.describeExactItem!(removal.item);if(actual.identity!==catalog.components[stock?0:index].identity||actual.count!==selection.count)throw Error('Removed component identity or quantity differs from the confirmed pack');}stored.push(index);}
        catch(error){if(pack)recoverStored();this.freezeGateway(`escrow deposit threw unexpectedly during listLot: ${String(error)}`);this.quarantineOperation(intent,`Escrow deposit threw unexpectedly: ${String(error)}`);try{this.commit();}catch{}return fail('READ_ONLY_MODE','Escrow deposit is held for investigation');}
      }

      const lotRecord: LotRecord = {
        ...(catalog?{catalog}:{}),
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
  }); }

  /** One logical capacity slot, at most16 independently owned complete purchases. */
  public listStock(sellerAccountId:string,stallId:string,item:TItem,unitsPerPurchase:number,priceCoins:number,totalUnits:number,name:string):EconomyResult<ListReceipt>{
    if(!Number.isSafeInteger(unitsPerPurchase)||unitsPerPurchase<1||!Number.isSafeInteger(totalUnits)||totalUnits<unitsPerPurchase||totalUnits%unitsPerPurchase!==0)return fail('INVALID_AMOUNT','Stock must be a whole multiple of the units per purchase; remainders stay in inventory');
    return this.listLot(sellerAccountId,stallId,item,priceCoins,unitsPerPurchase,{name,components:[{item,count:unitsPerPurchase}],kind:'LOT',stockCopies:totalUnits/unitsPerPurchase});
  }

  public listPack(sellerAccountId:string,stallId:string,name:string,components:readonly {item:TItem;count:number}[],priceCoins:number):EconomyResult<ListReceipt> {
    if(!components.length)return fail('INVALID_AMOUNT','Choose one to six real pack components');
    return this.listLot(sellerAccountId,stallId,components[0].item,priceCoins,components[0].count,{name,components});
  }

  public quoteLot(lotId:string,copies=1):EconomyResult<ListingQuote> {
    const lot=this.ledger.lots.get(lotId);if(!lot)return fail('LOT_NOT_FOUND','Listing not found');
    try{return ok(quoteListing(lot,copies,lot.catalog));}catch(error){return fail('LOT_NOT_ACTIVE',String(error));}
  }

  public repriceLot(
    sellerAccountId: string,
    lotId: string,
    newPriceCoins: number,
    expectedRevision?: number
  ): EconomyResult<LotRecord> { return this.withFinancialScope(() => {
    const custodyStall=this.ledger.lots.get(lotId)?.stallId;if(custodyStall){const custody=this.stallCustodyBlocked(custodyStall);if(custody)return custody;}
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

      if (lot.catalog) lot.catalog.offers = [];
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
  }); }

  public delistLot(
    sellerAccountId: string,
    lotId: string,
    expectedRevision?: number
  ): EconomyResult<DelistReceipt> { return this.withFinancialScope(() => {
    const custodyStall=this.ledger.lots.get(lotId)?.stallId;if(custodyStall){const custody=this.stallCustodyBlocked(custodyStall);if(custody)return custody;}
    const blocked = this.checkReady(sellerAccountId);
    if (blocked) return blocked;

    const preliminary = this.ledger.lots.get(lotId);
    if (!preliminary) return fail('LOT_NOT_FOUND', `Lot '${lotId}' not found`);
    if(preliminary.catalog)return this.locker.withLocks([`acc:${sellerAccountId}`,`stl:${preliminary.stallId}`,`lot:${lotId}`,...preliminary.catalog.stock.flatMap(copy=>copy.escrowSlotKeys.map(key=>`esc:${key}`))],()=>{
      const lot=this.ledger.lots.get(lotId);if(!lot||lot.sellerAccountId!==sellerAccountId)return fail('LOT_NOT_OWNED','Choose one of your listings');
      if(lot.status!=='ACTIVE'||expectedRevision!==undefined&&lot.revision!==expectedRevision)return fail('STALE_REVISION','Listing changed');
      const capacity=this.checkRecoveryCapacity(sellerAccountId,1);if(capacity)return capacity;
      let intent:OperationRecord;try{intent=this.createAndPersistIntent('DELIST',sellerAccountId,{lotId,composite:true},[sellerAccountId]);}catch(error){return fail('STORAGE_ERROR',String(error));}
      let recovery:QuarantineRecord;try{recovery=this.prepareCatalogRecovery(lot,sellerAccountId,intent.opId,'COMPOSITE_DELISTED');this.ledger.recoveries.set(recovery.recoveryId,recovery);}catch(error){intent.status='FAILED';intent.failureReason=String(error);try{this.commit();}catch{}return fail('QUARANTINE_ERROR',String(error));}
      lot.status='DELISTED';lot.revision++;lot.updatedAt=Date.now();intent.status='COMMITTED';try{this.commit();}catch(error){return fail('STORAGE_ERROR',String(error));}
      return ok({opId:intent.opId,stallId:lot.stallId,lotId,sellerAccountId,returnedCount:0,recoveryId:recovery.recoveryId,queuedCount:recovery.count,timestamp:intent.timestamp});
    });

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
  }); }

  private static unannouncedSale(record: OperationRecord): boolean {
    return record.type === 'BUY' && record.details.saleCompleted === true && record.details.saleAnnouncementClaimed !== true;
  }

  /** Read-only hint for the announcement poll: true when a durable completed sale record has not been
   * claimed. No readiness, lock or audit; claimNextSaleAnnouncement remains the authority. */
  public hasPendingSaleAnnouncement(): boolean {
    return this.ledger.operations.some(EconomyEngine.unannouncedSale);
  }

  public claimNextSaleAnnouncement(): EconomyResult<SaleAnnouncement | null> { return this.withFinancialScope(() => {
    const blocked = this.checkReady();
    if (blocked) return blocked;
    return this.locker.withLocks(['global:sale-announcements'], () => {
      const op = this.ledger.operations.find(EconomyEngine.unannouncedSale);
      if (!op) return ok(null);
      const receipt = op.details.saleReceipt as import('./types.js').DetailedSaleReceipt | undefined;
      if (!receipt || receipt.saleId !== op.opId) return fail('CORRUPTED_DATA', 'Completed sale receipt missing; announcement held');
      const announcement: SaleAnnouncement = { opId: op.opId, buyerDisplayName: receipt.buyerDisplayName,
        sellerDisplayName: String(op.details.sellerDisplayName ?? 'Seller'), itemDisplayName: receipt.itemDisplayName,
        count: receipt.bundleCount, priceCoins: receipt.grossCoins };
      op.details.saleAnnouncementClaimed = true;
      try { this.commit(); }
      catch (error) { return fail('STORAGE_ERROR', `Announcement claim not proven saved: ${String(error)}`); }
      return ok(announcement);
    });
  }); }

  public captureSaleNotice(accountId: string): SaleNoticeSnapshot | null {
    const account = this.ledger.accounts.get(accountId);
    if (!account) return null;
    const fields = validatedSalesFields(account);
    if (!fields.unreadSaleCount) return null;
    const snapshot = Object.freeze({ throughSequence: fields.salesCompletionSequence, count: fields.unreadSaleCount,
      grossCoins: fields.unreadSaleGrossCoins, taxCoins: fields.unreadSaleTaxCoins, netCoins: fields.unreadSaleNetCoins,
      ...(fields.unreadSaleRebateCoins?{charterRebateCoins:fields.unreadSaleRebateCoins}:{}) });
    this.saleNoticeSnapshots.set(snapshot, { accountId, acknowledgedSequence: fields.salesAcknowledgedSequence });
    return snapshot;
  }

  public acknowledgeSaleNotice(accountId: string, snapshot: SaleNoticeSnapshot): EconomyResult<void> { return this.withFinancialScope(() => {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    const evidence = this.saleNoticeSnapshots.get(snapshot);
    if (!evidence || evidence.accountId !== accountId) return fail('STALE_REVISION', 'Sale notice snapshot is not an authenticated captured range');
    return this.locker.withLocks([`acc:${accountId}`], () => {
      const account = this.ledger.accounts.get(accountId);
      if (!account) return fail('ACCOUNT_NOT_FOUND', 'Sale notice account missing');
      const fields = validatedSalesFields(account);
      if (fields.salesAcknowledgedSequence !== evidence.acknowledgedSequence || snapshot.throughSequence > fields.salesCompletionSequence) {
        return fail('STALE_REVISION', 'This sale notice was already superseded');
      }
      account.salesAcknowledgedSequence = snapshot.throughSequence;
      account.unreadSaleCount = fields.unreadSaleCount - snapshot.count;
      account.unreadSaleGrossCoins = fields.unreadSaleGrossCoins - snapshot.grossCoins;
      account.unreadSaleTaxCoins = fields.unreadSaleTaxCoins - snapshot.taxCoins;
      account.unreadSaleNetCoins = fields.unreadSaleNetCoins - snapshot.netCoins;
      account.unreadSaleRebateCoins = fields.unreadSaleRebateCoins - (snapshot.charterRebateCoins??0);
      account.revision++;account.updatedAt = Date.now();
      try { validatedSalesFields(account);this.commit(); }
      catch (error) { return fail('STORAGE_ERROR', `Sale notice acknowledgement held: ${String(error)}`); }
      this.saleNoticeSnapshots.delete(snapshot);
      return ok(undefined);
    });
  }); }

  private completeDeliveredSale(operation: OperationRecord): void {
    if (operation.type !== 'BUY') throw new Error('Not a market purchase');
    if (operation.details.saleCompleted === true) return;
    const details = operation.details;
    const hold = this.ledger.publicHolds.get(`sale:${operation.opId}`);
    const sellerId = details.sellerAccountId;
    const gross = details.priceCoins;
    if (typeof sellerId !== 'string' || typeof gross !== 'number' || !Number.isSafeInteger(gross) || gross < 1 ||
        !hold || hold.kind !== 'SALE_ESCROW' || hold.operationId !== operation.opId || hold.status !== 'HELD' ||
        hold.ownerAccountId !== operation.initiatorAccountId || hold.coins !== gross || this.ledger.monetary.publicHeldCoins < gross) {
      throw new Error('Sale escrow evidence does not match the delivered purchase');
    }
    const seller = this.ledger.accounts.get(sellerId);
    if (!seller) throw new Error('Sale seller missing');
    const completedAt=this.financialNow(),carry=seller.marketTaxRemainder??0;
    const tax=sellerTaxExempt(this.ledger,sellerId,completedAt)?{taxCoins:0,nextCarry:carry,netSellerCoins:gross}:
      calculateSalesTax(gross,carry,this.ledger.monetary.lotteryPotCoins);
    const rebate=planCharterRebate(this.ledger,sellerId,tax.taxCoins,completedAt);
    if (checkedCoinSum([seller.coins, seller.pendingCoins, tax.netSellerCoins,rebate.coins], 'seller headroom') > this.config.maxBalanceCoins) {
      throw new Error('Seller earnings exceed balance cap; sale entitlement remains held');
    }
    const next = { ...seller, pendingCoins: checkedCoinSum([seller.pendingCoins, tax.netSellerCoins,rebate.coins], 'seller pending'),
      lifetimeSalesCoins: checkedCoinSum([seller.lifetimeSalesCoins, gross], 'lifetime gross'),
      marketTaxRemainder: tax.nextCarry, revision: checkedCoinSum([seller.revision, 1], 'seller revision'), updatedAt: Date.now() };
    const receipt = appendCompletedSale(next, {
      saleId: operation.opId, buyerDisplayName: String(details.buyerDisplayName ?? operation.initiatorAccountId),
      itemDisplayName: String(details.itemDisplayName ?? 'Market item'), bundleCount: Number(details.displayCount??details.count),
      grossCoins: gross, taxCoins: tax.taxCoins, netCoins: tax.netSellerCoins, timestamp: completedAt,...(rebate.coins?{charterRebateCoins:rebate.coins}:{}),
    });

    const lot = typeof details.lotId === 'string' ? this.ledger.lots.get(details.lotId) : undefined;
    if (lot) {
      const restocked = typeof details.restockedCopies === 'number' && details.restockedCopies > 0;
      lot.deliveredRestockSales = checkedCoinSum([lot.deliveredRestockSales ?? 0, restocked ? 1 : 0], 'delivered restock sales');
      if (restocked || (!lot.catalog && lot.lotId.startsWith('restock_'))) next.hasSoldRestockedStock = true;
      details.lotSaleRecorded = true;
    }
    Object.assign(seller, next);
    this.ledger.publicHolds.delete(hold.holdId);
    this.ledger.monetary.publicHeldCoins -= gross;
    routeCollectedFee(this.ledger,tax.taxCoins,completedAt,'marketTax');
    applyCharterRebate(this.ledger,rebate);
    details.saleCompleted = true;details.saleReceipt = receipt;if(rebate.coins)details.charterRebateCoins=rebate.coins;
  }

  private catalogForLegacy(lot:LotRecord):ListingCatalog {
    const item=this.escrowPort.peek(lot.escrowSlotKey),actual=item&&this.inventoryPort.describeExactItem?.(item);
    if(!item||!actual||actual.count!==lot.count||this.escrowPort.owns?.(lot.escrowSlotKey,lot.stallId)!==true)throw Error('The original native listing slot is missing, changed or unowned');
    const name=Array.from((lot.itemPreview.nameTag||lot.itemPreview.typeId).replace(/§./g,'').replace(/[\x00-\x1f\x7f]/g,' ').trim()).slice(0,48).join('')||'Market item';
    const catalog:ListingCatalog={version:1,kind:'LOT',name,components:[{quantity:lot.count,nativeMaxStack:actual.nativeMaxStack,identity:actual.identity,preview:{...lot.itemPreview,amount:lot.count}}],stock:[{copyId:lot.lotId,escrowSlotKeys:[lot.escrowSlotKey]}],offers:[]};validateListingCatalog(catalog,lot.priceCoins);return JSON.parse(JSON.stringify(catalog));
  }

  /** Funding, stock ownership and one existing recovery record publish in the
   * same final financial root BEFORE any native delivery starts. */
  private beginCatalogCheckout(buyerAccountId:string,lotId:string,options?:{expectedRevision?:number;expectedPrice?:number;copies?:number;expectedTotal?:number}):EconomyResult<BuyReceipt> {
    if(!this.storageManager.isCowEnabled())return fail('READ_ONLY_MODE','Qualified checkout requires the existing financial root');
    const prelim=this.ledger.lots.get(lotId);if(!prelim)return fail('LOT_NOT_FOUND','Listing not found');const blocked=this.checkReady([buyerAccountId,prelim.sellerAccountId]);if(blocked)return blocked;
    const keys=prelim.catalog?.stock.flatMap(copy=>copy.escrowSlotKeys)??[prelim.escrowSlotKey];
    return this.locker.withLocks([`acc:${buyerAccountId}`,`acc:${prelim.sellerAccountId}`,`stl:${prelim.stallId}`,`lot:${lotId}`,...keys.map(key=>`esc:${key}`)],()=>{
      const lot=this.ledger.lots.get(lotId);if(!lot||lot.status!=='ACTIVE')return fail('LOT_NOT_ACTIVE','Listing is no longer active');
      if(buyerAccountId===lot.sellerAccountId)return fail('CANNOT_BUY_OWN_LOT','Sellers cannot buy their own listing');
      if(options?.expectedRevision!==undefined&&lot.revision!==options.expectedRevision)return fail('STALE_REVISION','Listing changed; review its current contents');
      if(options?.expectedPrice!==undefined&&lot.priceCoins!==options.expectedPrice)return fail('STALE_PRICE','Base price changed');
      const stall=this.ledger.stalls.get(lot.stallId);if(!stall||stall.status!=='ACTIVE'||stall.ownerAccountId!==lot.sellerAccountId)return fail('STALL_NOT_OWNED','This shop is no longer trading');
      let catalog:ListingCatalog,quote:ListingQuote,recovery:QuarantineRecord;
      try{
        catalog=lot.catalog?JSON.parse(JSON.stringify(lot.catalog)):this.catalogForLegacy(lot);quote=quoteListing(lot,options?.copies??1,catalog);
        if(options?.expectedTotal!==undefined&&quote.priceCoins!==options.expectedTotal)return fail('STALE_PRICE','Listing total changed; confirm the base price');
        if((catalog.kind==='PACK'||catalog.components.length>1)&&(stall.tier??5)!==20)return fail('LOT_LIMIT_EXCEEDED','This listing no longer has its required entitlement');
        catalog.offers=[];
        const selected={...catalog,stock:quote.stock};recovery=this.prepareCatalogRecovery({...lot,catalog:selected},buyerAccountId,'pending-operation','PURCHASE_COMPONENTS');
        if(recovery.cargo!.pieces.some(piece=>piece.phase!=='PENDING'))return fail('ESCROW_ERROR','A complete exact component set is unavailable');
        const items=recovery.cargo!.pieces.map(piece=>{if(this.escrowPort.owns?.(piece.escrowSlotKey,lot.stallId)!==true)throw Error('Stock belongs to another storage domain');const item=this.escrowPort.peek(piece.escrowSlotKey);if(!item)throw Error('Stock is unavailable');return item;});
        if(this.inventoryPort.canReceiveItems?.(buyerAccountId,items)!==true)return fail('INSUFFICIENT_ITEM_SPACE','Make room for the whole purchase before paying');
      }catch(error){return fail('ESCROW_ERROR',String(error));}
      const capacity=this.checkRecoveryCapacity(buyerAccountId,1);if(capacity)return capacity;
      const buyer=this.getOrCreateAccount(buyerAccountId,buyerAccountId),seller=this.getOrCreateAccount(lot.sellerAccountId,lot.sellerAccountId);
      if(buyer.coins<quote.priceCoins)return fail('INSUFFICIENT_FUNDS',`Purchase needs ${quote.priceCoins} coins; available balance is ${buyer.coins}`);
      if(totalWealth(seller)+quote.priceCoins>this.config.maxBalanceCoins||!Number.isSafeInteger(seller.lifetimeSalesCoins+quote.priceCoins))return fail('BALANCE_OVERFLOW','Seller earnings would exceed their balance limit');
      let intent:OperationRecord;const count=quote.components.reduce((sum,component)=>sum+component.quantity,0);
      try{intent=this.createAndPersistIntent('BUY',buyerAccountId,{stallId:lot.stallId,lotId,sellerAccountId:lot.sellerAccountId,priceCoins:quote.priceCoins,count,copies:quote.copies,restockedCopies:quote.stock.filter(copy=>copy.copyId.startsWith('restock_')).length,displayCount:catalog.kind==='PACK'||catalog.components.length>1?quote.copies:count,recoveryId:recovery.recoveryId,buyerDisplayName:buyer.displayName,sellerDisplayName:seller.displayName,itemDisplayName:catalog.name},[buyerAccountId,lot.sellerAccountId]);}
      catch(error){return fail('STORAGE_ERROR',String(error));}
      buyer.coins-=quote.priceCoins;buyer.revision++;buyer.updatedAt=Date.now();
      this.ledger.publicHolds.set(`sale:${intent.opId}`,{holdId:`sale:${intent.opId}`,kind:'SALE_ESCROW',operationId:intent.opId,ownerAccountId:buyerAccountId,coins:quote.priceCoins,status:'HELD',revision:1,createdAt:intent.timestamp});this.ledger.monetary.publicHeldCoins+=quote.priceCoins;
      this.ledger.recoveries.set(recovery.recoveryId,{...recovery,opId:intent.opId});
      catalog.stock=catalog.stock.slice(quote.copies);this.ledger.lots.set(lotId,{...lot,catalog,escrowSlotKey:catalog.stock[0]?.escrowSlotKeys[0]??lot.escrowSlotKey,status:catalog.stock.length?'ACTIVE':'SOLD',revision:lot.revision+1,updatedAt:Date.now()});
      intent.status='COMMITTED';try{this.commit();}catch(error){return fail('STORAGE_ERROR',String(error));}
      return ok({opId:intent.opId,stallId:lot.stallId,lotId,buyerAccountId,sellerAccountId:lot.sellerAccountId,priceCoins:quote.priceCoins,count,copies:quote.copies,quarantined:false,deliveryPending:true,recoveryId:recovery.recoveryId,timestamp:intent.timestamp});
    });
  }

  public isSaleCompleted(opId:string):boolean {return this.ledger.operations.some(op=>op.opId===opId&&op.type==='BUY'&&op.details.saleCompleted===true);}

  public buyLot(
    buyerAccountId: string,
    lotId: string,
    options?: { expectedRevision?: number; expectedPrice?: number;copies?:number;expectedTotal?:number }
  ): EconomyResult<BuyReceipt> { return this.withFinancialScope(() => {
    const custodyStall=this.ledger.lots.get(lotId)?.stallId;if(custodyStall){const custody=this.stallCustodyBlocked(custodyStall);if(custody)return custody;}
    const buyerBlocked = this.checkReady(buyerAccountId);
    if (buyerBlocked) return buyerBlocked;

    const prelimLot = this.ledger.lots.get(lotId);
    if (!prelimLot) return fail('LOT_NOT_FOUND', `Lot '${lotId}' not found`);
    if(this.catalogQualified?.()===true)return this.beginCatalogCheckout(buyerAccountId,lotId,options);
    if(prelimLot.catalog||options?.copies!==undefined&&options.copies!==1)return fail('READ_ONLY_MODE','Composite checkout is awaiting qualification');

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
            buyerDisplayName: buyer.displayName,
            sellerDisplayName: seller.displayName,
            itemDisplayName: (lot.itemPreview.nameTag || lot.itemPreview.typeId).slice(0, 160),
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

      if (this.storageManager.isCowEnabled()) {
        this.ledger.publicHolds.set(`sale:${intent.opId}`, {
          holdId: `sale:${intent.opId}`, kind: 'SALE_ESCROW', operationId: intent.opId,
          ownerAccountId: buyerAccountId, coins: lot.priceCoins, status: 'HELD', revision: 1, createdAt: intent.timestamp,
        });
        this.ledger.monetary.publicHeldCoins += lot.priceCoins;
      } else {
        seller.pendingCoins += lot.priceCoins;
        seller.lifetimeSalesCoins += lot.priceCoins;
        seller.revision++;
        seller.updatedAt = Date.now();
      }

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

      if (this.storageManager.isCowEnabled()) {
        try { this.completeDeliveredSale(intent); }
        catch (error) { this.freezeGateway(`Sale settlement failed: ${String(error)}`);return fail('STORAGE_ERROR', 'Delivered sale held for settlement review'); }
      }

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
  }); }

  /** Existing recovery queue, one record per listing/purchase. Every physical
   * component keeps its own source address and state within that record. */
  private prepareCatalogRecovery(lot:LotRecord,owner:string,opId:string,reason:string):QuarantineRecord {
    if(!lot.catalog)throw Error('Composite custody is missing');const cargo:RecoveryCargo=cargoFromListing(lot.catalog);
    for(const piece of cargo.pieces){try{
      const item=this.escrowPort.peek(piece.escrowSlotKey),actual=item&&this.inventoryPort.describeExactItem?.(item);
      if(!actual||actual.identity!==cargo.components[piece.component].identity||actual.count!==piece.count)piece.phase='BLOCKED';
    }catch{piece.phase='BLOCKED';}}
    const recoveryId=this.generateRecoveryId(),record:QuarantineRecord={recoveryId,originStallId:lot.stallId,ownerAccountId:owner,opId,escrowSlotKey:'',itemPreview:lot.itemPreview,count:cargoRemaining(cargo),reason,status:cargoClaimable(cargo)?'PENDING':'BLOCKED',createdAt:Date.now(),cargo};
    if(utf8ByteLength(JSON.stringify(record))>27000)throw Error('Composite recovery exceeds its bounded existing record');
    return record;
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

  /** One native component per call permits the UI runner to yield between
   * durable steps. Confirmed components are never transferred a second time. */
  private claimCargoRecovery(accountId:string,recoveryId:string):EconomyResult<ClaimRecoveryReceipt> {
    const initial=this.ledger.recoveries.get(recoveryId)!;
    const sale=this.ledger.operations.find(op=>op.opId===initial.opId&&op.type==='BUY');
    const keys=[`acc:${accountId}`,`rec:${recoveryId}`,...initial.cargo!.pieces.map(piece=>`esc:${piece.escrowSlotKey}`)];
    if(initial.originStallId)keys.push(`stl:${initial.originStallId}`);if(sale&&typeof sale.details.sellerAccountId==='string')keys.push(`acc:${sale.details.sellerAccountId}`);
    return this.locker.withLocks(keys,()=>{
      const rec=this.ledger.recoveries.get(recoveryId),cargo=rec?.cargo;
      if(!rec||!cargo||rec.ownerAccountId!==accountId)return fail('RECOVERY_NOT_FOUND','Recovery belongs to another account');
      if(rec.status==='CLAIMED'||rec.status==='WRITTEN_OFF')return fail('RECOVERY_ALREADY_CLAIMED','Recovery is already closed');
      const pending=cargo.pieces.filter(piece=>piece.phase==='PENDING'),piece=pending[0];if(!piece)return fail('QUARANTINE_ERROR','Remaining components require native investigation');
      try{
        const items=pending.map(entry=>{const item=this.escrowPort.peek(entry.escrowSlotKey),actual=item&&this.inventoryPort.describeExactItem?.(item);if(!item||!actual||actual.identity!==cargo.components[entry.component].identity||actual.count!==entry.count-entry.delivered)throw Error('A recovery component changed or is unavailable');return item;});
        if(this.inventoryPort.canReceiveItems?.(accountId,items)!==true)return fail('INSUFFICIENT_ITEM_SPACE','Make room for all remaining complete components before collecting');
      }catch(error){return fail('ESCROW_ERROR',String(error));}
      const requested=piece.count-piece.delivered;let intent:OperationRecord,nativePlan:NativeEscrowDeliveryPlan|undefined;
      try{nativePlan=this.escrowPort.prepareNativeDelivery?.(piece.escrowSlotKey,accountId);if(nativePlan&&(!nativePlan.manifest||utf8ByteLength(nativePlan.manifest)>12000))throw Error('Native delivery evidence is unavailable or too large');}catch(error){return fail('ESCROW_ERROR',String(error));}
      try{intent=this.createAndPersistIntent('RECOVERY_CLAIM',accountId,{recoveryId,component:cargo.pieces.indexOf(piece),count:requested,...(nativePlan?{nativeDeliveryManifest:nativePlan.manifest}:{})},sale?[accountId,String(sale.details.sellerAccountId)]:[accountId]);piece.phase='INTENT';this.commit();}
      catch(error){return fail('STORAGE_ERROR',String(error));}
      const refresh=()=>{rec.count=cargoRemaining(cargo);rec.status=rec.count===0?'CLAIMED':cargoClaimable(cargo)?'PENDING':'BLOCKED';if(rec.status==='CLAIMED')rec.claimedAt=Date.now();};
      let observed:{valid:boolean;deliveredCount:number;remainderCount:number;remainderItem?:TItem;reason?:string};
      if(nativePlan){
        try{
          const result=nativePlan.execute(),valid=result.status!=='AMBIGUOUS'&&Number.isSafeInteger(result.deliveredCount)&&result.deliveredCount>=0&&Number.isSafeInteger(result.remainderCount)&&result.remainderCount>=0&&result.deliveredCount+result.remainderCount===requested&&
            (result.status==='DELIVERED'?result.remainderCount===0:result.status==='NO_EFFECT'?result.deliveredCount===0:result.status==='PARTIAL'&&result.deliveredCount>0&&result.remainderCount>0);
          observed={valid,deliveredCount:result.deliveredCount,remainderCount:result.remainderCount};
          if(!valid)throw Error('Native source and recipient observations are uncertain');
        }catch(error){piece.phase='BLOCKED';refresh();this.quarantineOperation(intent,`Native container transfer uncertain: ${String(error)}`);try{this.commit();}catch{}return fail('QUARANTINE_ERROR','Native component transfer is held for investigation; its original physical custody will not be replayed');}
      }else{
      let item:TItem;
      try{item=this.escrowPort.withdraw(piece.escrowSlotKey);}
      catch(error){piece.phase='BLOCKED';refresh();this.quarantineOperation(intent,`Composite withdrawal uncertain: ${String(error)}`);this.freezeGateway('Composite native custody needs investigation');try{this.commit(true);}catch{}return fail('READ_ONLY_MODE','Component withdrawal is held for review');}
      let delivery:ItemDeliveryResult<TItem>|undefined,exception:unknown;
      try{delivery=this.inventoryPort.addItem(accountId,item);}catch(error){exception=error;}
      observed=this.validateDelivery(delivery,requested);
      if(exception!==undefined||!observed.valid){piece.phase='BLOCKED';refresh();this.quarantineOperation(intent,`Composite delivery ambiguous: ${String(exception??observed.reason)}`);try{this.commit();}catch{}return fail('QUARANTINE_ERROR','This component is held; confirmed earlier components will not be issued again');}
      if(observed.remainderCount){
        try{const actual=this.inventoryPort.describeExactItem?.(observed.remainderItem!);if(!actual||actual.identity!==cargo.components[piece.component].identity||actual.count!==observed.remainderCount)throw Error('Remainder identity differs from original stock');this.escrowPort.deposit(piece.escrowSlotKey,observed.remainderItem!);}
        catch(error){piece.phase='BLOCKED';refresh();this.quarantineOperation(intent,`Composite remainder uncertain: ${String(error)}`);this.freezeGateway('Composite remainder requires investigation');try{this.commit(true);}catch{}return fail('READ_ONLY_MODE','Actual remainder is held for review');}
      }
      }
      piece.delivered+=observed.deliveredCount;piece.phase=observed.remainderCount?'PENDING':'CLAIMED';refresh();
      if(!observed.remainderCount){try{this.escrowPort.release(piece.escrowSlotKey);}catch(error){this.quarantineOperation(intent,`Composite empty reservation release failed: ${String(error)}`);this.freezeGateway('Composite storage cleanup requires investigation');try{this.commit(true);}catch{}return fail('READ_ONLY_MODE','Delivery is recorded; storage cleanup is held');}}
      if(cargoRemaining(cargo)===0&&this.storageManager.isCowEnabled()&&sale&&!Array.from(this.ledger.recoveries.values()).some(other=>other.opId===sale.opId&&other.status!=='CLAIMED')){
        try{this.completeDeliveredSale(sale);}catch(error){this.quarantineOperation(intent,String(error));try{this.commit();}catch{}return fail('STORAGE_ERROR','Delivered purchase awaits sale settlement');}
      }
      intent.status='COMMITTED';this.releaseDrainedStalls();try{this.commit();}catch(error){return fail('STORAGE_ERROR',String(error));}
      return ok({opId:intent.opId,recoveryId,accountId,count:observed.deliveredCount,timestamp:intent.timestamp,moreRemaining:cargoClaimable(cargo),blockedRemainder:cargo.pieces.some(entry=>entry.phase==='BLOCKED'||entry.phase==='INTENT')});
    });
  }

  public claimRecoveryItem(accountId: string, recoveryId: string): EconomyResult<ClaimRecoveryReceipt> { return this.withFinancialScope(() => {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;

    const preliminary = this.ledger.recoveries.get(recoveryId);
    if (!preliminary) return fail('RECOVERY_NOT_FOUND', `Recovery entry '${recoveryId}' not found`);
    if(preliminary.cargo)return this.claimCargoRecovery(accountId,recoveryId);
    const lockKeys = [`acc:${accountId}`, `rec:${recoveryId}`, `esc:${preliminary.escrowSlotKey}`];
    if (preliminary.originStallId) lockKeys.push(`stl:${preliminary.originStallId}`);
    const saleOperation = this.ledger.operations.find(op => op.opId === preliminary.opId && op.type === 'BUY');
    if (saleOperation && typeof saleOperation.details.sellerAccountId === 'string') lockKeys.push(`acc:${saleOperation.details.sellerAccountId}`);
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
      if (this.storageManager.isCowEnabled() && saleOperation &&
          !Array.from(this.ledger.recoveries.values()).some(other => other.opId === saleOperation.opId && other.status !== 'CLAIMED')) {
        try { this.completeDeliveredSale(saleOperation); }
        catch (error) { this.freezeGateway(`Recovered sale settlement failed: ${String(error)}`);return fail('STORAGE_ERROR', 'Delivered recovery held for sale settlement review'); }
      }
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
  }); }

  public reviewRecoveryIncident(
    adminId: string,
    recoveryId: string,
    action: 'APPROVE' | 'REJECT',
    reason?:string,
    expectedSnapshot?:string
  ): EconomyResult<QuarantineRecord> { return this.withFinancialScope(() => {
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

      if(expectedSnapshot!==undefined&&JSON.stringify(rec)!==expectedSnapshot)return fail('STALE_REVISION','Recovery evidence changed during review');
      if(rec.cargo&&(!reason||reason.trim().length<16||reason.trim().length>512))return fail('QUARANTINE_ERROR','Document the original component investigation in 16 to 512 characters');
      if (action === 'APPROVE'&&rec.cargo) {
        try{for(const piece of rec.cargo.pieces){
          if(piece.phase==='CLAIMED')continue;
          const item=this.escrowPort.peek(piece.escrowSlotKey),actual=item&&this.inventoryPort.describeExactItem?.(item);
          if(!actual||actual.identity!==rec.cargo.components[piece.component].identity||actual.count!==piece.count-piece.delivered||!rec.originStallId||this.escrowPort.owns?.(piece.escrowSlotKey,rec.originStallId)!==true)throw Error('Every remaining component must exist untouched in its original owned native slot');
        }}catch(error){return fail('QUARANTINE_ERROR',`Cannot approve composite recovery: ${String(error)}`);}
      }else if (action === 'APPROVE') {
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
        intent = this.createAndPersistIntent('ADMIN_TAKE', adminId, { recoveryId, action,...(reason?{reason:reason.trim()}:{}),...(rec.cargo?{componentKeys:rec.cargo.pieces.filter(piece=>piece.phase!=='CLAIMED').map(piece=>piece.escrowSlotKey)}:{}) });
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to persist review intent: ${String(err)}`);
      }

      if(action==='APPROVE'&&rec.cargo)for(const piece of rec.cargo.pieces)if(piece.phase!=='CLAIMED')piece.phase='PENDING';
      rec.status = action === 'APPROVE' ? 'PENDING' : 'WRITTEN_OFF';
      rec.reason = `${rec.reason} [REVIEWED: ${action} by ${adminId}${reason?`: ${reason.trim()}`:''}]`;
      intent.status = 'COMMITTED';

      try {
        this.commit();
      } catch (err) {
        return fail('STORAGE_ERROR', `Failed to commit incident review: ${String(err)}`);
      }

      return ok(rec);
    });
  }); }

  // ==========================================
  // BACKED ADMIN GIVE / TAKE
  // ==========================================

  public adminGiveCoins(
    adminId: string,
    targetAccountId: string,
    amount: number,
    reason: string
  ): EconomyResult<AdminReceipt> { return this.withFinancialScope(() => {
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
  }); }

  public adminTakeCoins(
    adminId: string,
    targetAccountId: string,
    amount: number,
    reason: string
  ): EconomyResult<AdminReceipt> { return this.withFinancialScope(() => {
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
  }); }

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
