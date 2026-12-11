import {validateRecoveryCargo,cargoRemaining} from './market_recovery.js';
import {validateListingCatalog} from './market_listing.js';
/**
 * Central Bank & Player Economy - Synchronous Sharded Storage
 * Handles versioned persistence, byte-budget partition enforcement,
 * corruption detection, and schema validation.
 */

import type { StoragePort } from './ports.js';
import type {
  AccountRecord,
  BankCommissionRecord,
  EconomyConfig,
  LotRecord,
  OperationRecord,
  QuarantineRecord,
  StallRecord,
} from './types.js';
import { EconomyError } from './types.js';
import { CowLedgerStorage, type LedgerSnapshot, type PersistencePhase, type PersistedCategory } from './cow_storage.js';
import type { MonetaryState, PublicHoldRecord } from './financial_state.js';
import { validatedSalesFields } from './sale_receipts.js';
import type { AuctionCalendarConfig, CrownAuctionState, CrownAuctionClaim } from './auction_calendar.js';

export const CURRENT_SCHEMA_VERSION = 2;

export function computeChecksum(str: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ (code & 0xff), 0x01000193);
    h2 = Math.imul(h2 ^ ((code >> 8) & 0xff), 0x5bd1e995);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export function utf8ByteLength(str: string): number {
  let s = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 0x7f) s += 1;
    else if (code <= 0x7ff) s += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      s += 4;
      i++;
    } else s += 3;
  }
  return s;
}

export interface ShardDescriptor {
  readonly key: string;
  readonly byteLength: number;
  readonly checksum: string;
}

export interface MetaShardData {
  readonly schemaVersion: number;
  readonly generation: number;
  readonly reserveDiamonds: number;
  readonly bankCommission: BankCommissionRecord | null;
  readonly accountShardCount: number;
  readonly stallShardCount: number;
  readonly lotShardCount: number;
  readonly recoveryShardCount: number;
  readonly opShardCount: number;
  readonly shards?: ShardDescriptor[];
  readonly metaChecksum?: string;
}

export interface LoadedLedgerData {
  readonly auctionCalendar?: AuctionCalendarConfig | null;
  readonly auctions?: CrownAuctionState[];
  readonly auctionClaims?: CrownAuctionClaim[];
  readonly monetary?: MonetaryState;
  readonly publicHolds?: PublicHoldRecord[];
  readonly schemaVersion: number;
  readonly generation: number;
  readonly reserveDiamonds: number;
  readonly bankCommission: BankCommissionRecord | null;
  readonly accounts: AccountRecord[];
  readonly stalls: StallRecord[];
  readonly lots: LotRecord[];
  readonly recoveries: QuarantineRecord[];
  readonly operations: OperationRecord[];
  readonly shardBytesUsage: Record<string, number>;
}

export class LegacyStorageManager {
  constructor(
    private readonly storagePort: StoragePort,
    private readonly config: EconomyConfig
  ) {}

  public validateCowRecord(category: PersistedCategory, record: unknown): unknown {
    switch (category) {
      case 'econ_acc': return this.validateAccountRecord(record, 2);
      case 'econ_stl': return this.validateStallRecord(record, 2);
      case 'econ_lot': return this.validateLotRecord(record, 2);
      case 'econ_rec': return this.validateQuarantineRecord(record, 2);
      case 'econ_op': return this.validateOperationRecord(record, 2);
    }
  }

  public loadAll(): LoadedLedgerData | null {
    // 1. Inspect any unversioned or stray shards in storage for corrupted JSON (e.g. corruption fault tests)
    const allKeys = this.storagePort.listShardKeys('econ_');
    for (const key of allKeys) {
      if (key === 'econ_meta') continue;
      const raw = this.storagePort.loadShard(key);
      if (raw !== null) {
        try {
          JSON.parse(raw);
        } catch (err) {
          throw new EconomyError(
            'CORRUPTED_DATA',
            `Shard '${key}' contains malformed JSON: ${String(err)}`
          );
        }
      }
    }

    const metaRaw = this.storagePort.loadShard('econ_meta');
    if (metaRaw === null) {
      return null;
    }

    let meta: MetaShardData;
    try {
      meta = JSON.parse(metaRaw) as MetaShardData;
    } catch (err) {
      throw new EconomyError(
        'CORRUPTED_DATA',
        `Meta shard 'econ_meta' is malformed JSON: ${String(err)}`
      );
    }

    if (typeof meta !== 'object' || meta === null) {
      throw new EconomyError('CORRUPTED_DATA', "Meta shard 'econ_meta' is not an object");
    }

    if (meta.schemaVersion !== 1 && meta.schemaVersion !== CURRENT_SCHEMA_VERSION) {
      throw new EconomyError(
        'CORRUPTED_DATA',
        `Unsupported schema version ${meta.schemaVersion}; expected ${CURRENT_SCHEMA_VERSION}`
      );
    }

    if (!Number.isSafeInteger(meta.generation) || meta.generation < 0) {
      throw new EconomyError('CORRUPTED_DATA', `Invalid generation in meta: ${meta.generation}`);
    }

    if (!Number.isSafeInteger(meta.reserveDiamonds) || meta.reserveDiamonds < 0) {
      throw new EconomyError(
        'CORRUPTED_DATA',
        `Invalid reserveDiamonds in meta: ${meta.reserveDiamonds}`
      );
    }

    const shardBytesUsage: Record<string, number> = {
      econ_meta: utf8ByteLength(metaRaw),
    };

    const categories: Array<[string, number]> = [
      ['econ_acc', meta.accountShardCount], ['econ_stl', meta.stallShardCount],
      ['econ_lot', meta.lotShardCount], ['econ_rec', meta.recoveryShardCount], ['econ_op', meta.opShardCount],
    ];
    for (const [prefix, count] of categories) {
      if (!Number.isSafeInteger(count) || count < 0 || count > allKeys.length) {
        throw new EconomyError('CORRUPTED_DATA', `Invalid shard count for ${prefix}`);
      }
    }
    if (meta.shards !== undefined && !Array.isArray(meta.shards)) throw new EconomyError('CORRUPTED_DATA', 'Invalid shard descriptors');
    if (meta.schemaVersion === 2 && (!Array.isArray(meta.shards) || !meta.metaChecksum)) {
      throw new EconomyError('CORRUPTED_DATA', 'Version 2 requires checksummed shard descriptors');
    }
    if (meta.metaChecksum !== undefined && (!Array.isArray(meta.shards) || meta.metaChecksum !== computeChecksum(JSON.stringify(meta.shards)))) {
      throw new EconomyError('CORRUPTED_DATA', 'Shard descriptor checksum mismatch');
    }
    if (Array.isArray(meta.shards)) {
      const expected = new Set<string>();
      for (const [prefix, count] of categories) for (let i = 0; i < count; i++) expected.add(`${prefix}_g${meta.generation}_${i}`);
      // No fallback may load bytes outside the verified descriptor set.
      if (meta.shards.length !== expected.size) throw new EconomyError('CORRUPTED_DATA', 'Shard descriptor count mismatch');
      for (const desc of meta.shards) {
        if (!desc || !expected.delete(desc.key) || !Number.isSafeInteger(desc.byteLength) || desc.byteLength < 0 || typeof desc.checksum !== 'string') {
          throw new EconomyError('CORRUPTED_DATA', 'Invalid or duplicate shard descriptor');
        }
        const raw = this.storagePort.loadShard(desc.key);
        if (raw === null) throw new EconomyError('CORRUPTED_DATA', `Missing expected referenced shard '${desc.key}' for generation ${meta.generation}`);
        if (utf8ByteLength(raw) !== desc.byteLength || computeChecksum(raw) !== desc.checksum) {
          throw new EconomyError('CORRUPTED_DATA', `Checksum or byte length mismatch on shard '${desc.key}'`);
        }
      }
    }
    const accounts = this.loadCategoryShards<AccountRecord>(
      'econ_acc',
      meta.generation,
      meta.accountShardCount,
      shardBytesUsage,
      item => this.validateAccountRecord(item, meta.schemaVersion),
      meta.shards
    );

    const stalls = this.loadCategoryShards<StallRecord>(
      'econ_stl',
      meta.generation,
      meta.stallShardCount,
      shardBytesUsage,
      item => this.validateStallRecord(item, meta.schemaVersion),
      meta.shards
    );

    const lots = this.loadCategoryShards<LotRecord>(
      'econ_lot',
      meta.generation,
      meta.lotShardCount,
      shardBytesUsage,
      item => this.validateLotRecord(item, meta.schemaVersion),
      meta.shards
    );

    const recoveries = this.loadCategoryShards<QuarantineRecord>(
      'econ_rec',
      meta.generation,
      meta.recoveryShardCount,
      shardBytesUsage,
      item => this.validateQuarantineRecord(item, meta.schemaVersion),
      meta.shards
    );

    const operations = this.loadCategoryShards<OperationRecord>(
      'econ_op',
      meta.generation,
      meta.opShardCount,
      shardBytesUsage,
      item => this.validateOperationRecord(item, meta.schemaVersion),
      meta.shards
    );

    for (const ids of [accounts.map(r => r.accountId), stalls.map(r => r.stallId), lots.map(r => r.lotId),
      recoveries.map(r => r.recoveryId), operations.map(r => r.opId)]) {
      if (new Set(ids).size !== ids.length) throw new EconomyError('CORRUPTED_DATA', 'Duplicate persisted record identity');
    }
    const definedColumns = stalls.map(r => r.columnId).filter((c): c is string => typeof c === 'string' && c.length > 0);
    if (new Set(definedColumns).size !== definedColumns.length) {
      throw new EconomyError('CORRUPTED_DATA', 'Duplicate persisted stall column identity');
    }
    return {
      schemaVersion: meta.schemaVersion,
      generation: meta.generation,
      reserveDiamonds: meta.reserveDiamonds,
      bankCommission: meta.bankCommission,
      accounts,
      stalls,
      lots,
      recoveries,
      operations,
      shardBytesUsage,
    };
  }

  public saveAll(data: {
    generation: number;
    reserveDiamonds: number;
    bankCommission: BankCommissionRecord | null;
    accounts: AccountRecord[];
    stalls: StallRecord[];
    lots: LotRecord[];
    recoveries: QuarantineRecord[];
    operations: OperationRecord[];
  }): Record<string, number> {
    const shardBytesUsage: Record<string, number> = {};
    const shardDescriptors: ShardDescriptor[] = [];
    const generation = data.generation;

    const saveStallColumns = data.stalls.map(r => r.columnId).filter((c): c is string => typeof c === 'string' && c.length > 0);
    if (new Set(saveStallColumns).size !== saveStallColumns.length) {
      throw new EconomyError('CORRUPTED_DATA', 'Duplicate stall column identity');
    }

    // Save all category shards under generation-scoped keys
    const accountShardCount = this.saveCategoryShards(
      'econ_acc',
      generation,
      data.accounts,
      shardBytesUsage,
      shardDescriptors
    );
    const stallShardCount = this.saveCategoryShards(
      'econ_stl',
      generation,
      data.stalls,
      shardBytesUsage,
      shardDescriptors
    );
    const lotShardCount = this.saveCategoryShards(
      'econ_lot',
      generation,
      data.lots,
      shardBytesUsage,
      shardDescriptors
    );
    const recoveryShardCount = this.saveCategoryShards(
      'econ_rec',
      generation,
      data.recoveries,
      shardBytesUsage,
      shardDescriptors
    );
    const opShardCount = this.saveCategoryShards(
      'econ_op',
      generation,
      data.operations,
      shardBytesUsage,
      shardDescriptors
    );

    const meta: MetaShardData = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      generation,
      reserveDiamonds: data.reserveDiamonds,
      bankCommission: data.bankCommission,
      accountShardCount,
      stallShardCount,
      lotShardCount,
      recoveryShardCount,
      opShardCount,
      shards: shardDescriptors,
      metaChecksum: computeChecksum(JSON.stringify(shardDescriptors)),
    };

    const metaRaw = JSON.stringify(meta);
    this.storagePort.saveShard('econ_meta', metaRaw);
    if (this.storagePort.loadShard('econ_meta') !== metaRaw) throw new EconomyError('STORAGE_ERROR', 'Meta write read-back mismatch');
    shardBytesUsage['econ_meta'] = utf8ByteLength(metaRaw);

    // Retain previous generation (generation - 1) intact until reconciled!
    // Only prune shards strictly older than generation - 1 (i.e. <= generation - 2)
    this.cleanupOldGenerations(generation - 2);

    return shardBytesUsage;
  }

  private loadCategoryShards<T>(
    prefix: string,
    generation: number,
    shardCount: number,
    shardBytesUsage: Record<string, number>,
    validator: (item: unknown) => T,
    explicitDescriptors?: ShardDescriptor[]
  ): T[] {
    const items: T[] = [];

    // Determine keys to load
    let keys: string[] = [];
    if (explicitDescriptors && explicitDescriptors.length > 0) {
      keys = explicitDescriptors
        .filter((d) => d.key.startsWith(`${prefix}_g${generation}_`))
        .map((d) => d.key);
    }

    if (keys.length === 0) {
      // Fallback: check generation-scoped keys or legacy un-versioned keys
      for (let i = 0; i < shardCount; i++) {
        const genKey = `${prefix}_g${generation}_${i}`;
        const legacyKey = `${prefix}_${i}`;
        if (this.storagePort.loadShard(genKey) !== null) {
          keys.push(genKey);
        } else {
          keys.push(legacyKey);
        }
      }
    }

    for (const key of keys) {
      const raw = this.storagePort.loadShard(key);
      if (raw === null) {
        throw new EconomyError(
          'CORRUPTED_DATA',
          `Missing expected shard '${key}' (declared count: ${shardCount})`
        );
      }
      shardBytesUsage[key] = utf8ByteLength(raw);

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        throw new EconomyError(
          'CORRUPTED_DATA',
          `Shard '${key}' contains malformed JSON: ${String(err)}`
        );
      }

      if (!Array.isArray(parsed)) {
        throw new EconomyError('CORRUPTED_DATA', `Shard '${key}' is not an array`);
      }

      for (const item of parsed) {
        items.push(validator(item));
      }
    }
    return items;
  }

  private saveCategoryShards<T>(
    prefix: string,
    generation: number,
    items: T[],
    shardBytesUsage: Record<string, number>,
    shardDescriptors: ShardDescriptor[]
  ): number {
    const chunks: T[][] = [];
    let currentChunk: T[] = [];

    for (const item of items) {
      if (utf8ByteLength(JSON.stringify([item])) > this.config.maxShardBytes) {
        throw new EconomyError('STORAGE_ERROR', `Single item in category '${prefix}' exceeds maxShardBytes`);
      }
      currentChunk.push(item);
      const testJson = JSON.stringify(currentChunk);
      const bytes = utf8ByteLength(testJson);

      if (bytes > this.config.maxShardBytes) {
        currentChunk.pop();
        if (currentChunk.length === 0) {
          throw new EconomyError(
            'STORAGE_ERROR',
            `Single item in category '${prefix}' exceeds maxShardBytes (${bytes} > ${this.config.maxShardBytes})`
          );
        }
        chunks.push(currentChunk);
        currentChunk = [item];
      }
    }

    if (currentChunk.length > 0 || chunks.length === 0) {
      chunks.push(currentChunk);
    }

    for (let i = 0; i < chunks.length; i++) {
      const key = `${prefix}_g${generation}_${i}`;
      const raw = JSON.stringify(chunks[i]);
      this.storagePort.saveShard(key, raw);
      if (this.storagePort.loadShard(key) !== raw) throw new EconomyError('STORAGE_ERROR', `Shard '${key}' write read-back mismatch`);
      const byteLen = utf8ByteLength(raw);
      const chk = computeChecksum(raw);
      shardBytesUsage[key] = byteLen;
      shardDescriptors.push({ key, byteLength: byteLen, checksum: chk });
    }

    return chunks.length;
  }

  private cleanupOldGenerations(maxRetainedOldGen: number): void {
    if (maxRetainedOldGen < 1) return;
    const allKeys = this.storagePort.listShardKeys('econ_');
    const genRegex = /^econ_[a-z]+_g(\d+)_\d+$/;

    for (const key of allKeys) {
      const match = genRegex.exec(key);
      if (match) {
        const gen = parseInt(match[1], 10);
        if (gen <= maxRetainedOldGen) {
          this.storagePort.deleteShard(key);
        }
      }
    }
  }

  private validateAccountRecord(val: unknown, schemaVersion: number): AccountRecord {
    if (typeof val !== 'object' || val === null) {
      throw new EconomyError('CORRUPTED_DATA', 'Invalid account record: not an object');
    }
    const rec = val as Partial<AccountRecord>;
    if (typeof rec.accountId !== 'string' || rec.accountId.length === 0) {
      throw new EconomyError('CORRUPTED_DATA', 'Account record missing accountId');
    }
    if (
      typeof rec.coins !== 'number' ||
      !Number.isSafeInteger(rec.coins) ||
      rec.coins < 0 ||
      rec.coins > 2_000_000_000
    ) {
      throw new EconomyError('CORRUPTED_DATA', `Account ${rec.accountId} has invalid coins: ${rec.coins}`);
    }
    if (typeof rec.revision !== 'number' || !Number.isSafeInteger(rec.revision) || rec.revision < 0) {
      throw new EconomyError('CORRUPTED_DATA', `Account ${rec.accountId} has invalid revision`);
    }
    const pendingCoins = schemaVersion === 1 ? 0 : rec.pendingCoins;
    const lifetimeSalesCoins = schemaVersion === 1 ? 0 : rec.lifetimeSalesCoins;
    const salesTrackedSince = schemaVersion === 1 ? Date.now() : rec.salesTrackedSince;
    for (const [name, value] of Object.entries({pendingCoins, lifetimeSalesCoins, salesTrackedSince})) {
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new EconomyError('CORRUPTED_DATA', `Account ${rec.accountId} has invalid ${name}`);
    }
    if (rec.coins + pendingCoins! > this.config.maxBalanceCoins) throw new EconomyError('CORRUPTED_DATA', 'Combined account balance exceeds cap');
    if (rec.lastTransferSequence !== undefined && (!Number.isSafeInteger(rec.lastTransferSequence) || rec.lastTransferSequence < 0)) {
      throw new EconomyError('CORRUPTED_DATA', 'Invalid persisted transfer sequence');
    }
    if(rec.lastRoyalDepositSequence!==undefined&&(!Number.isSafeInteger(rec.lastRoyalDepositSequence)||rec.lastRoyalDepositSequence<0))throw new EconomyError('CORRUPTED_DATA','Invalid Royal deposit sequence');
    if(rec.lastAuctionBidSequence!==undefined&&(!Number.isSafeInteger(rec.lastAuctionBidSequence)||rec.lastAuctionBidSequence<0))throw new EconomyError('CORRUPTED_DATA','Invalid auction bid sequence');
    if(rec.lastUpgradeSequence!==undefined&&(!Number.isSafeInteger(rec.lastUpgradeSequence)||rec.lastUpgradeSequence<0))throw new EconomyError('CORRUPTED_DATA','Invalid persisted upgrade sequence');
    if(rec.centralBankerMilestoneEligible!==undefined&&typeof rec.centralBankerMilestoneEligible!=='boolean')throw new EconomyError('CORRUPTED_DATA','Invalid Central Banker eligibility');
    return {
      ...(rec.centralBankerMilestoneEligible!==undefined?{centralBankerMilestoneEligible:rec.centralBankerMilestoneEligible}:{}),
      accountId: rec.accountId,
      lastRoyalDepositSequence:rec.lastRoyalDepositSequence,
      pendingCoins: pendingCoins!,
      lifetimeSalesCoins: lifetimeSalesCoins!,
      ...(rec.hasSoldRestockedStock === true ? {hasSoldRestockedStock:true as const} : {}),
      salesTrackedSince: salesTrackedSince!,
      displayName: typeof rec.displayName === 'string' ? rec.displayName : rec.accountId,
      coins: rec.coins,
      revision: rec.revision,
      lastTransferSequence: rec.lastTransferSequence ?? 0,
      lastAuctionBidSequence: rec.lastAuctionBidSequence ?? 0,
      lastUpgradeSequence: rec.lastUpgradeSequence ?? 0,
      bankCardActivated: rec.bankCardActivated === true,
      ...validatedSalesFields(rec),
      firstListingMilestonePending: Boolean(rec.firstListingMilestonePending),
      hasListedBefore: Boolean(rec.hasListedBefore),
      createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : Date.now(),
      updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : Date.now(),
    };
  }

  private validateStallRecord(val: unknown, schemaVersion: number): StallRecord {
    if (typeof val !== 'object' || val === null) {
      throw new EconomyError('CORRUPTED_DATA', 'Invalid stall record');
    }
    const rec = val as Partial<StallRecord>;
    if (typeof rec.stallId !== 'string' || typeof rec.ownerAccountId !== 'string') {
      throw new EconomyError('CORRUPTED_DATA', 'Stall record missing stallId or ownerAccountId');
    }
    if (!Array.isArray(rec.lotIds)) {
      throw new EconomyError('CORRUPTED_DATA', `Stall ${rec.stallId} lotIds must be an array`);
    }
    if (rec.tier !== undefined && (typeof rec.tier !== 'number' || !Number.isSafeInteger(rec.tier) || (rec.tier !== 5 && rec.tier !== 10 && rec.tier !== 20))) {
      throw new EconomyError('CORRUPTED_DATA', `Stall ${rec.stallId} has invalid tier: ${rec.tier}`);
    }
    if (rec.columnId !== undefined && (typeof rec.columnId !== 'string' || rec.columnId.length === 0 || rec.columnId.length > 64)) {
      throw new EconomyError('CORRUPTED_DATA', `Stall ${rec.stallId} has invalid columnId: ${rec.columnId}`);
    }
    if (schemaVersion === 2 && (
      !['ACTIVE', 'DRAINING'].includes(rec.status as string) ||
      !Number.isSafeInteger(rec.revision) || rec.revision! < 0 ||
      rec.stallId.length === 0 || rec.ownerAccountId.length === 0 ||
      rec.lotIds.some(id => typeof id !== 'string' || id.length === 0) ||
      new Set(rec.lotIds).size !== rec.lotIds.length
    )) throw new EconomyError('CORRUPTED_DATA', `Invalid version 2 stall ${rec.stallId}`);
    const tier: 5 | 10 | 20 = rec.tier !== undefined ? (rec.tier as 5 | 10 | 20) : 5;
    return {
      status: rec.status === 'DRAINING' ? 'DRAINING' : 'ACTIVE',
      stallId: rec.stallId,
      ownerAccountId: rec.ownerAccountId,
      displayName: typeof rec.displayName === 'string' ? rec.displayName : rec.stallId,
      location: rec.location ?? { dimension: 'overworld', x: 0, y: 0, z: 0 },
      revision: typeof rec.revision === 'number' ? rec.revision : 1,
      tier,
      ...(rec.columnId !== undefined ? { columnId: rec.columnId } : {}),
      lotIds: rec.lotIds,
      createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : Date.now(),
      updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : Date.now(),
    };
  }

  private validateLotRecord(val: unknown, schemaVersion: number): LotRecord {
    if (typeof val !== 'object' || val === null) {
      throw new EconomyError('CORRUPTED_DATA', 'Invalid lot record');
    }
    const rec = val as Partial<LotRecord>;
    if (
      typeof rec.lotId !== 'string' ||
      typeof rec.stallId !== 'string' ||
      typeof rec.sellerAccountId !== 'string'
    ) {
      throw new EconomyError('CORRUPTED_DATA', 'Lot record missing IDs');
    }
    if (
      typeof rec.priceCoins !== 'number' ||
      !Number.isSafeInteger(rec.priceCoins) ||
      rec.priceCoins < 1 ||
      rec.priceCoins > 9999
    ) {
      throw new EconomyError('CORRUPTED_DATA', `Lot ${rec.lotId} has invalid price: ${rec.priceCoins}`);
    }
    if (typeof rec.count !== 'number' || !Number.isSafeInteger(rec.count) || rec.count < 1) {
      throw new EconomyError('CORRUPTED_DATA', `Lot ${rec.lotId} has invalid count: ${rec.count}`);
    }
    if (schemaVersion === 2 && (
      !['ACTIVE', 'SOLD', 'DELISTED', 'FORECLOSED'].includes(rec.status as string) ||
      !Number.isSafeInteger(rec.revision) || rec.revision! < 0 ||
      !rec.lotId || !rec.stallId || !rec.sellerAccountId ||
      typeof rec.escrowSlotKey !== 'string' || !rec.escrowSlotKey
    )) throw new EconomyError('CORRUPTED_DATA', `Invalid version 2 lot ${rec.lotId}`);
    if(rec.catalog!==undefined){
      try{
        validateListingCatalog(rec.catalog,rec.priceCoins);
        if(rec.catalog.components.reduce((sum,c)=>sum+c.quantity,0)!==rec.count||rec.status==='ACTIVE'&&(!rec.catalog.stock.length||rec.escrowSlotKey!==rec.catalog.stock[0].escrowSlotKeys[0]))throw Error('Catalog quantities or primary custody address changed');
      }catch(error){throw new EconomyError('CORRUPTED_DATA',`Invalid catalog for lot ${rec.lotId}: ${String(error)}`);}
    }
    if (rec.deliveredRestockSales !== undefined && (!Number.isSafeInteger(rec.deliveredRestockSales) || rec.deliveredRestockSales < 0))
      throw new EconomyError('CORRUPTED_DATA', 'Invalid delivered restock sale count');
    return {
      ...(rec.deliveredRestockSales !== undefined ? {deliveredRestockSales:rec.deliveredRestockSales} : {}),
      ...(rec.catalog!==undefined?{catalog:JSON.parse(JSON.stringify(rec.catalog))}:{}),
      lotId: rec.lotId,
      stallId: rec.stallId,
      sellerAccountId: rec.sellerAccountId,
      priceCoins: rec.priceCoins,
      count: rec.count,
      escrowSlotKey: typeof rec.escrowSlotKey === 'string' ? rec.escrowSlotKey : `esc_${rec.lotId}`,
      itemPreview: rec.itemPreview ?? { typeId: 'unknown', amount: rec.count },
      revision: typeof rec.revision === 'number' ? rec.revision : 1,
      status: (rec.status as any) ?? 'ACTIVE',
      createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : Date.now(),
      updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : Date.now(),
    };
  }

  private validateQuarantineRecord(val: unknown, schemaVersion: number): QuarantineRecord {
    if (typeof val !== 'object' || val === null) {
      throw new EconomyError('CORRUPTED_DATA', 'Invalid quarantine record');
    }
    const rec = val as Partial<QuarantineRecord>;
    if (typeof rec.recoveryId !== 'string' || typeof rec.ownerAccountId !== 'string') {
      throw new EconomyError('CORRUPTED_DATA', 'Quarantine record missing recoveryId or ownerAccountId');
    }
    const validStatuses = ['PENDING', 'CLAIMED', 'WRITTEN_OFF', 'BLOCKED'];
    if (schemaVersion === 2 && (
      !validStatuses.includes(rec.status as string) || !rec.recoveryId || !rec.ownerAccountId ||
      !Number.isSafeInteger(rec.count) || rec.count! < (rec.cargo&&rec.status==='CLAIMED'?0:1) ||
      (rec.originStallId !== undefined && (typeof rec.originStallId !== 'string' || !rec.originStallId))
    )) throw new EconomyError('CORRUPTED_DATA', `Invalid version 2 recovery ${rec.recoveryId}`);
    if(rec.cargo!==undefined){try{validateRecoveryCargo(rec.cargo);const remaining=cargoRemaining(rec.cargo);if(rec.count!==remaining||(rec.status==='CLAIMED')!==(remaining===0))throw Error('Composite recovery total changed');}catch(error){throw new EconomyError('CORRUPTED_DATA',String(error));}}
    const status = validStatuses.includes(rec.status as string)
      ? (rec.status as any)
      : 'PENDING';

    return {
      ...(rec.cargo?{cargo:JSON.parse(JSON.stringify(rec.cargo))}:{}),
      recoveryId: rec.recoveryId,
      originStallId: rec.originStallId,
      ownerAccountId: rec.ownerAccountId,
      opId: typeof rec.opId === 'string' ? rec.opId : '',
      escrowSlotKey: typeof rec.escrowSlotKey === 'string' ? rec.escrowSlotKey : '',
      itemPreview: rec.itemPreview ?? { typeId: 'unknown', amount: 1 },
      count: typeof rec.count === 'number' ? rec.count : 1,
      reason: typeof rec.reason === 'string' ? rec.reason : 'unknown',
      status,
      createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : Date.now(),
      claimedAt: rec.claimedAt,
    };
  }

  private validateOperationRecord(val: unknown, schemaVersion: number): OperationRecord {
    if (typeof val !== 'object' || val === null) {
      throw new EconomyError('CORRUPTED_DATA', 'Invalid operation record');
    }
    const rec = val as Partial<OperationRecord>;
    if (typeof rec.opId !== 'string' || typeof rec.type !== 'string') {
      throw new EconomyError('CORRUPTED_DATA', 'Operation record missing opId or type');
    }
    const validStatuses = ['COMMITTED', 'FAILED', 'QUARANTINED', 'PENDING'];
    const validTypes = ['ROYAL_DEPOSIT','AUCTION_CONFIGURE','AUCTION_OPEN','AUCTION_BID','AUCTION_SETTLE','AUCTION_CLAIM','ACTIVATE_CARD', 'TRANSFER', 'COLLECT_EARNINGS', 'DEPOSIT', 'WITHDRAW', 'CLAIM_STALL', 'UPGRADE_STALL', 'RENAME_STALL', 'ABANDON_STALL',
      'FORECLOSE_STALL', 'LIST', 'REPRICE', 'DELIST', 'BUY', 'RECOVERY_CLAIM', 'ADMIN_GIVE', 'ADMIN_TAKE', 'COMMISSION_BANK', 'DECOMMISSION_BANK'];
    if (schemaVersion === 2 && (!validStatuses.includes(rec.status as string) || !validTypes.includes(rec.type) ||
      !rec.opId || !Number.isSafeInteger(rec.generation) || rec.generation! < 0 ||
      !Array.isArray(rec.affectedAccounts) || rec.affectedAccounts.some(id => typeof id !== 'string' || !id)
    )) throw new EconomyError('CORRUPTED_DATA', `Invalid version 2 operation ${rec.opId}`);
    const status = validStatuses.includes(rec.status as string)
      ? (rec.status as any)
      : 'COMMITTED';

    if (rec.type === 'TRANSFER') {
      const details = rec.details;
      if (!details || typeof details.requestId !== 'string' || !/^[1-9][0-9]{0,14}$/.test(details.requestId) ||
          typeof details.recipientId !== 'string' || !details.recipientId || details.recipientId === rec.initiatorAccountId ||
          !Number.isSafeInteger(details.amountCoins) || (details.amountCoins as number) < 1 ||
          !Array.isArray(rec.affectedAccounts) || !rec.affectedAccounts.includes(rec.initiatorAccountId!) ||
          !rec.affectedAccounts.includes(details.recipientId)) {
        throw new EconomyError('CORRUPTED_DATA', `Invalid transfer journal ${rec.opId}`);
      }
      if (details.receipt !== undefined) {
        const receipt = details.receipt as Partial<import('./types.js').TransferReceipt>;
        if (!receipt || typeof receipt !== 'object' || receipt.opId !== rec.opId || receipt.requestId !== details.requestId ||
            receipt.senderAccountId !== rec.initiatorAccountId || receipt.recipientAccountId !== details.recipientId ||
            receipt.amountCoins !== details.amountCoins || receipt.timestamp !== rec.timestamp ||
            !Number.isSafeInteger(receipt.senderAvailableCoins) || receipt.senderAvailableCoins! < 0 ||
            !Number.isSafeInteger(receipt.recipientAvailableCoins) || receipt.recipientAvailableCoins! < 0) {
          throw new EconomyError('CORRUPTED_DATA', `Invalid transfer receipt ${rec.opId}`);
        }
      }
    }

    if (rec.type === 'UPGRADE_STALL') {
      const details = rec.details;
      if (details && details.receipt !== undefined) {
        const receipt = details.receipt as Partial<import('./types.js').UpgradeReceipt>;
        if (!receipt || typeof receipt !== 'object' || receipt.opId !== rec.opId ||
            receipt.accountId !== rec.initiatorAccountId ||
            !Number.isSafeInteger(receipt.previousTier) || !Number.isSafeInteger(receipt.newTier) ||
            !Number.isSafeInteger(receipt.cost)) {
          throw new EconomyError('CORRUPTED_DATA', `Invalid upgrade receipt ${rec.opId}`);
        }
      }
    }

    return {
      opId: rec.opId,
      type: rec.type as any,
      status,
      initiatorAccountId: typeof rec.initiatorAccountId === 'string' ? rec.initiatorAccountId : 'system',
      timestamp: typeof rec.timestamp === 'number' ? rec.timestamp : Date.now(),
      details: typeof rec.details === 'object' && rec.details !== null ? rec.details : {},
      affectedAccounts: Array.isArray(rec.affectedAccounts) ? rec.affectedAccounts : [],
      beforeRevisions: typeof rec.beforeRevisions === 'object' && rec.beforeRevisions !== null ? rec.beforeRevisions : {},
      afterRevisions: typeof rec.afterRevisions === 'object' && rec.afterRevisions !== null ? rec.afterRevisions : {},
      generation: typeof rec.generation === 'number' ? rec.generation : 0,
      failureReason: rec.failureReason,
    };
  }
}

/** Selects the development COW backend explicitly; can always read a COW restart. */
export class StorageManager {
  private readonly legacy: LegacyStorageManager;
  private readonly cow: CowLedgerStorage;
  private useCow: boolean;
  constructor(private readonly port: StoragePort, config: EconomyConfig) {
    this.legacy = new LegacyStorageManager(port, config);
    this.cow = new CowLedgerStorage(port, (category, record) => this.legacy.validateCowRecord(category, record));
    this.useCow = config.storageBackend === 'cow';
  }
  public loadAll(): LoadedLedgerData | null {
    const raw = this.port.loadShard('econ_meta');
    if (raw !== null) {
      const meta: unknown = JSON.parse(raw);
      if (meta && typeof meta === 'object' && 'schemaVersion' in meta && meta.schemaVersion === 3) {
        this.useCow = true;
        return this.cow.loadAll();
      }
    }
    return this.legacy.loadAll();
  }
  public saveAll(data: LedgerSnapshot, phase: PersistencePhase = 'FINAL'): Record<string, number> {
    if (!this.useCow && (Object.values(data.monetary ?? {}).some(value => value !== 0) || data.publicHolds?.length)) {
      throw new EconomyError('STORAGE_ERROR', 'Extended financial liabilities require the COW backend');
    }
    if (!this.useCow && (data.auctionCalendar || data.auctions?.length || data.auctionClaims?.length)) {
      throw new EconomyError('STORAGE_ERROR', 'Auction records require the COW backend');
    }
    return this.useCow ? this.cow.saveAll(data, phase) : this.legacy.saveAll(data);
  }
  public collectGarbage(): { phase: string; swept: number } {
    return this.useCow ? this.cow.collectGarbage() : { phase: 'LEGACY', swept: 0 };
  }
  public isCowEnabled(): boolean { return this.useCow; }
}
