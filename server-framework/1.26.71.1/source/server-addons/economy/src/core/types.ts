import type {RecoveryCargo} from './market_recovery.js';
import type {ListingCatalog} from './market_listing.js';
/**
 * Central Bank & Player Economy - Core Domain Types
 * Strict, independent domain types with zero external or Minecraft dependencies.
 */

export interface EconomyConfig {
  /** Development source selection; legacy remains available for migration/reference tests. */
  readonly storageBackend?: 'legacy' | 'cow';
  readonly maxBalanceCoins: number;
  readonly minPriceCoins: number;
  readonly maxPriceCoins: number;
  readonly maxLotsPerStall: number;
  readonly maxStallsPerAccount: number;
  readonly diamondToCoinRate: number;
  readonly maxShardBytes: number;
  readonly maxAuditLogEntries: number;
  readonly maxDisplayNameLength: number;
  readonly maxRecoveriesPerAccount: number;
  readonly maxTotalRecoveries: number;
}

export const DEFAULT_ECONOMY_CONFIG: EconomyConfig = {
  maxBalanceCoins: 2_000_000_000,
  minPriceCoins: 1,
  maxPriceCoins: 9999,
  maxLotsPerStall: 20,
  maxStallsPerAccount: 1,
  diamondToCoinRate: 10,
  maxShardBytes: 30_000,
  maxAuditLogEntries: 100,
  maxDisplayNameLength: 32,
  maxRecoveriesPerAccount: 50,
  maxTotalRecoveries: 1000,
};

export interface AccountRecord {
  hasSoldRestockedStock?:true;
  readonly accountId: string;
  displayName: string;
  coins: number;
  pendingCoins: number;
  lifetimeSalesCoins: number;
  salesTrackedSince: number;
  revision: number;
  /** Monotonic internal transfer request nonce; prevents replay after audit pruning. */
  lastTransferSequence?: number;
  lastRoyalDepositSequence?:number;
  lastAuctionBidSequence?: number;
  lastUpgradeSequence?: number;
  bankCardActivated?: boolean;
  /** Durable500coin milestone eligibility; spending later cannot erase it. */
  centralBankerMilestoneEligible?: boolean;
  marketTaxRemainder?: number;
  recentSales?: DetailedSaleReceipt[];
  salesCompletionSequence?: number;
  salesAcknowledgedSequence?: number;
  unreadSaleCount?: number;
  unreadSaleGrossCoins?: number;
  unreadSaleTaxCoins?: number;
  unreadSaleNetCoins?: number;
  unreadSaleRebateCoins?: number;
  firstListingMilestonePending: boolean;
  hasListedBefore: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface StallLocation {
  readonly dimension: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface StallRecord {
  status: 'ACTIVE' | 'DRAINING';
  readonly stallId: string;
  readonly ownerAccountId: string;
  displayName: string;
  location: StallLocation;
  revision: number;
  lotIds: string[];
  tier?: 5 | 10 | 20;
  columnId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ItemPreview {
  readonly potion?:{readonly effectId:string;readonly deliveryId:string;readonly durationTicks?:number};
  readonly typeId: string;
  readonly nameTag?: string;
  readonly amount: number;
  readonly damage?: number;
  readonly maxDamage?: number;
  readonly enchantmentsSummary?: string[];
  readonly lore?: string[];
}

export type LotStatus = 'ACTIVE' | 'SOLD' | 'DELISTED' | 'FORECLOSED';

export interface LotRecord {
  /** Set at the first delivered sale. Counts completed purchases containing restocked stock. */
  deliveredRestockSales?:number;
  /** Optional bounded schema; absent records retain their original single-slot custody. */
  catalog?:ListingCatalog;
  readonly lotId: string;
  readonly stallId: string;
  readonly sellerAccountId: string;
  priceCoins: number;
  count: number;
  readonly escrowSlotKey: string;
  readonly itemPreview: ItemPreview;
  revision: number;
  status: LotStatus;
  createdAt: number;
  updatedAt: number;
}

export interface BlockCoord {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface BlockBounds {
  readonly min: BlockCoord;
  readonly max: BlockCoord;
}

export interface BankCommissionRecord {
  readonly commissioned: boolean;
  readonly origin: BlockCoord;
  readonly bounds: BlockBounds;
  readonly structureHash: string;
  readonly dimension: string;
  readonly commissionedAt: number;
  readonly commissionedBy: string;
}

export type OperationType =
  | 'ROYAL_DEPOSIT'
  | 'AUCTION_CONFIGURE' | 'AUCTION_OPEN' | 'AUCTION_BID' | 'AUCTION_SETTLE' | 'AUCTION_CLAIM'
  | 'ACTIVATE_CARD'
  | 'TRANSFER'
  | 'COLLECT_EARNINGS'
  | 'DEPOSIT'
  | 'WITHDRAW'
  | 'CLAIM_STALL'
  | 'UPGRADE_STALL'
  | 'RENAME_STALL'
  | 'ABANDON_STALL'
  | 'FORECLOSE_STALL'
  | 'LIST'
  | 'REPRICE'
  | 'DELIST'
  | 'BUY'
  | 'RECOVERY_CLAIM'
  | 'ADMIN_GIVE'
  | 'ADMIN_TAKE'
  | 'COMMISSION_BANK'
  | 'DECOMMISSION_BANK';

export type OperationStatus = 'COMMITTED' | 'FAILED' | 'QUARANTINED' | 'PENDING';

export interface OperationRecord {
  readonly opId: string;
  readonly type: OperationType;
  status: OperationStatus;
  readonly initiatorAccountId: string;
  readonly timestamp: number;
  readonly details: Record<string, unknown>;
  readonly affectedAccounts: string[];
  readonly beforeRevisions: Record<string, number>;
  readonly afterRevisions: Record<string, number>;
  readonly generation: number;
  failureReason?: string;
}

export type QuarantineStatus = 'PENDING' | 'CLAIMED' | 'WRITTEN_OFF' | 'BLOCKED';

export interface QuarantineRecord {
  cargo?:RecoveryCargo;
  readonly originStallId?: string;
  readonly recoveryId: string;
  readonly ownerAccountId: string;
  readonly opId: string;
  escrowSlotKey: string;
  readonly itemPreview: ItemPreview;
  count: number;
  reason: string;
  status: QuarantineStatus;
  readonly createdAt: number;
  claimedAt?: number;
}

export interface BalanceReport {
  readonly coins: number;
  readonly pendingCoins: number;
  readonly totalWealth: number;
  readonly lifetimeSalesCoins: number;
  readonly salesTrackedSince: number;
  readonly diamondEquivalent: number;
  readonly firstListingMilestonePending: boolean;
  readonly revision: number;
}

export interface LeaderboardEntry {
  readonly rank: number;
  readonly accountId: string;
  readonly displayName: string;
  readonly coins: number;
  readonly availableCoins: number;
  readonly pendingCoins: number;
  readonly diamondEquivalent: number;
}

export interface DiagnosticsReport {
  readonly healthy: boolean;
  readonly totalAccounts: number;
  readonly totalCoins: number;
  readonly reserveDiamonds: number;
  readonly invariantHolds: boolean;
  readonly discrepancyCoins: number;
  readonly activeStalls: number;
  readonly activeLots: number;
  readonly quarantineCount: number;
  readonly pendingQuarantineCount: number;
  readonly currentGeneration: number;
  readonly shardCount: number;
  readonly shardBytesUsage: Record<string, number>;
  readonly warnings: string[];
}

export interface DepositReceipt {
  readonly opId: string;
  readonly accountId: string;
  readonly diamondCount: number;
  readonly coinsCredited: number;
  readonly newBalanceCoins: number;
  readonly reserveDiamonds: number;
  readonly timestamp: number;
}

export interface DetailedSaleReceipt {
  readonly saleId: string;
  readonly completionSequence: number;
  readonly buyerDisplayName: string;
  readonly itemDisplayName: string;
  readonly bundleCount: number;
  readonly grossCoins: number;
  readonly taxCoins: number;
  readonly netCoins: number;
  /** Additional reserved Charter credit; ordinary gross/tax/net stay comparable. */
  readonly charterRebateCoins?:number;
  readonly timestamp: number;
}

export interface SaleNoticeSnapshot {
  readonly throughSequence: number;
  readonly count: number;
  readonly grossCoins: number;
  readonly taxCoins: number;
  readonly netCoins: number;
  readonly charterRebateCoins?:number;
}

export interface SaleAnnouncement {
  readonly opId: string;
  readonly buyerDisplayName: string;
  readonly sellerDisplayName: string;
  readonly itemDisplayName: string;
  readonly count: number;
  readonly priceCoins: number;
}

export interface TransferReceipt {
  readonly opId: string;
  readonly requestId: string;
  readonly senderAccountId: string;
  readonly recipientAccountId: string;
  readonly amountCoins: number;
  readonly senderAvailableCoins: number;
  readonly recipientAvailableCoins: number;
  readonly timestamp: number;
}

export interface WithdrawReceipt {
  readonly feeCoins?: number;
  readonly opId: string;
  readonly accountId: string;
  readonly coinsDebited: number;
  readonly diamondCountDispensed: number;
  readonly remainderCoins: number;
  readonly newBalanceCoins: number;
  readonly reserveDiamonds: number;
  readonly timestamp: number;
}

export interface UpgradeReceipt {
  readonly opId: string;
  readonly stallId: string;
  readonly accountId: string;
  readonly previousTier: number;
  readonly newTier: number;
  readonly cost: number;
  readonly requestId?: string;
  readonly timestamp: number;
}

export interface UpgradeStallOptions {
  expectedTier?: number;
  expectedRevision?: number;
  expectedCost?: number;
  requestId?: string | number;
  requestNonce?: string | number;
}

export interface ColumnAllocationPort {
  allocateColumn(stallId: string, ownerAccountId: string): string | null;
  releaseColumn(columnId: string, stallId: string): void;
  isRegisteredColumn(columnId: string): boolean;
}

export interface ListReceipt {
  readonly opId: string;
  readonly stallId: string;
  readonly lotId: string;
  readonly sellerAccountId: string;
  readonly priceCoins: number;
  readonly count: number;
  readonly escrowSlotKey: string;
  readonly itemPreview: ItemPreview;
  readonly firstListingMilestonePending: boolean;
  readonly timestamp: number;
}

export interface DelistReceipt {
  readonly recoveryId?:string;
  readonly queuedCount?:number;
  readonly opId: string;
  readonly stallId: string;
  readonly lotId: string;
  readonly sellerAccountId: string;
  readonly returnedCount: number;
  readonly timestamp: number;
}

export interface BuyReceipt {
  readonly copies?:number;
  readonly deliveryPending?:boolean;
  readonly opId: string;
  readonly stallId: string;
  readonly lotId: string;
  readonly buyerAccountId: string;
  readonly sellerAccountId: string;
  readonly priceCoins: number;
  readonly count: number;
  readonly quarantined: boolean;
  readonly recoveryId?: string;
  readonly timestamp: number;
}

export interface ForecloseReceipt {
  readonly opId: string;
  readonly stallId: string;
  readonly ownerAccountId: string;
  readonly lotsForeclosed: number;
  readonly quarantinedItemCount: number;
  readonly timestamp: number;
}

export interface ClaimRecoveryReceipt {
  readonly moreRemaining?:boolean;
  readonly blockedRemainder?:boolean;
  readonly opId: string;
  readonly recoveryId: string;
  readonly accountId: string;
  readonly count: number;
  readonly timestamp: number;
}

export interface AdminReceipt {
  readonly opId: string;
  readonly targetAccountId: string;
  readonly amountCoins: number;
  readonly reserveChangeDiamonds: number;
  readonly newBalanceCoins: number;
  readonly newReserveDiamonds: number;
  readonly timestamp: number;
}

export type EconomyErrorCode =
  | 'INVALID_AMOUNT'
  | 'INVALID_PRICE'
  | 'INVALID_DISPLAY_NAME'
  | 'BALANCE_OVERFLOW'
  | 'INSUFFICIENT_FUNDS'
  | 'INSUFFICIENT_RESERVE'
  | 'ACCOUNT_NOT_FOUND'
  | 'ACCOUNT_ALREADY_EXISTS'
  | 'STALL_NOT_FOUND'
  | 'STALL_ALREADY_EXISTS'
  | 'STALL_LIMIT_EXCEEDED'
  | 'STALL_NOT_OWNED'
  | 'STALL_HAS_ACTIVE_LOTS'
  | 'LOT_NOT_FOUND'
  | 'LOT_LIMIT_EXCEEDED'
  | 'LOT_NOT_ACTIVE'
  | 'LOT_NOT_OWNED'
  | 'CANNOT_BUY_OWN_LOT'
  | 'STALE_REVISION'
  | 'STALE_PRICE'
  | 'ITEM_TYPE_UNSUPPORTED'
  | 'INSUFFICIENT_ITEM_SPACE'
  | 'INSUFFICIENT_ITEMS'
  | 'ESCROW_ERROR'
  | 'STORAGE_ERROR'
  | 'CORRUPTED_DATA'
  | 'QUARANTINE_ERROR'
  | 'RECOVERY_NOT_FOUND'
  | 'RECOVERY_ALREADY_CLAIMED'
  | 'RECOVERY_BLOCKED'
  | 'RECOVERY_LIMIT_EXCEEDED'
  | 'GATEWAY_FROZEN'
  | 'LOCK_CONTENTION'
  | 'READ_ONLY_MODE';

export class EconomyError extends Error {
  constructor(
    public readonly code: EconomyErrorCode,
    message: string,
    public readonly context?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'EconomyError';
  }
}

export type EconomyResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: EconomyError };

export function ok<T>(value: T): EconomyResult<T> {
  return { ok: true, value };
}

export function fail<T>(
  code: EconomyErrorCode,
  message: string,
  context?: Record<string, unknown>
): EconomyResult<T> {
  return { ok: false, error: new EconomyError(code, message, context) };
}
