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

export const CURRENT_SCHEMA_VERSION = 1;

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

export class StorageManager {
  constructor(
    private readonly storagePort: StoragePort,
    private readonly config: EconomyConfig
  ) {}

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

    if (meta.schemaVersion !== CURRENT_SCHEMA_VERSION) {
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

    // If explicit shard descriptors exist, verify each shard's checksum and referenced integrity
    if (Array.isArray(meta.shards)) {
      for (const desc of meta.shards) {
        const raw = this.storagePort.loadShard(desc.key);
        if (raw === null) {
          throw new EconomyError(
            'CORRUPTED_DATA',
            `Missing expected referenced shard '${desc.key}' for generation ${meta.generation}`
          );
        }
        const actualChecksum = computeChecksum(raw);
        if (actualChecksum !== desc.checksum) {
          throw new EconomyError(
            'CORRUPTED_DATA',
            `Checksum mismatch on shard '${desc.key}': expected ${desc.checksum}, got ${actualChecksum}`
          );
        }
      }
    }

    const accounts = this.loadCategoryShards<AccountRecord>(
      'econ_acc',
      meta.generation,
      meta.accountShardCount,
      shardBytesUsage,
      this.validateAccountRecord,
      meta.shards
    );

    const stalls = this.loadCategoryShards<StallRecord>(
      'econ_stl',
      meta.generation,
      meta.stallShardCount,
      shardBytesUsage,
      this.validateStallRecord,
      meta.shards
    );

    const lots = this.loadCategoryShards<LotRecord>(
      'econ_lot',
      meta.generation,
      meta.lotShardCount,
      shardBytesUsage,
      this.validateLotRecord,
      meta.shards
    );

    const recoveries = this.loadCategoryShards<QuarantineRecord>(
      'econ_rec',
      meta.generation,
      meta.recoveryShardCount,
      shardBytesUsage,
      this.validateQuarantineRecord,
      meta.shards
    );

    const operations = this.loadCategoryShards<OperationRecord>(
      'econ_op',
      meta.generation,
      meta.opShardCount,
      shardBytesUsage,
      this.validateOperationRecord,
      meta.shards
    );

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

  private validateAccountRecord(val: unknown): AccountRecord {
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
    return {
      accountId: rec.accountId,
      displayName: typeof rec.displayName === 'string' ? rec.displayName : rec.accountId,
      coins: rec.coins,
      revision: rec.revision,
      firstListingMilestonePending: Boolean(rec.firstListingMilestonePending),
      hasListedBefore: Boolean(rec.hasListedBefore),
      createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : Date.now(),
      updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : Date.now(),
    };
  }

  private validateStallRecord(val: unknown): StallRecord {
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
    return {
      stallId: rec.stallId,
      ownerAccountId: rec.ownerAccountId,
      displayName: typeof rec.displayName === 'string' ? rec.displayName : rec.stallId,
      location: rec.location ?? { dimension: 'overworld', x: 0, y: 0, z: 0 },
      revision: typeof rec.revision === 'number' ? rec.revision : 1,
      lotIds: rec.lotIds,
      createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : Date.now(),
      updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : Date.now(),
    };
  }

  private validateLotRecord(val: unknown): LotRecord {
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
    return {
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

  private validateQuarantineRecord(val: unknown): QuarantineRecord {
    if (typeof val !== 'object' || val === null) {
      throw new EconomyError('CORRUPTED_DATA', 'Invalid quarantine record');
    }
    const rec = val as Partial<QuarantineRecord>;
    if (typeof rec.recoveryId !== 'string' || typeof rec.ownerAccountId !== 'string') {
      throw new EconomyError('CORRUPTED_DATA', 'Quarantine record missing recoveryId or ownerAccountId');
    }
    const validStatuses = ['PENDING', 'CLAIMED', 'WRITTEN_OFF', 'BLOCKED'];
    const status = validStatuses.includes(rec.status as string)
      ? (rec.status as any)
      : 'PENDING';

    return {
      recoveryId: rec.recoveryId,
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

  private validateOperationRecord(val: unknown): OperationRecord {
    if (typeof val !== 'object' || val === null) {
      throw new EconomyError('CORRUPTED_DATA', 'Invalid operation record');
    }
    const rec = val as Partial<OperationRecord>;
    if (typeof rec.opId !== 'string' || typeof rec.type !== 'string') {
      throw new EconomyError('CORRUPTED_DATA', 'Operation record missing opId or type');
    }
    const validStatuses = ['COMMITTED', 'FAILED', 'QUARANTINED', 'PENDING'];
    const status = validStatuses.includes(rec.status as string)
      ? (rec.status as any)
      : 'COMMITTED';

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
