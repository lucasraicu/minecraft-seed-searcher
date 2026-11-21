import type { StoragePort } from './ports.js';
import type { LoadedLedgerData } from './storage.js';
import { EconomyError } from './types.js';
import { createSelectedGateway, createSelectedGarbageCollector, type CowGateway } from './cow_runtime.mjs';
import { emptyMonetaryState, validateMonetaryState, validatePublicHold, checkedCoinSum } from './financial_state.js';
import { validateAuctionCalendar, validateCrownRecord } from './auction_calendar.js';

export type LedgerSnapshot = Omit<LoadedLedgerData, 'schemaVersion' | 'shardBytesUsage'>;
export type PersistencePhase = 'INTENT' | 'FINAL';
export type PersistedCategory = 'econ_acc' | 'econ_stl' | 'econ_lot' | 'econ_rec' | 'econ_op';
type RecordValidator = (category: PersistedCategory, record: unknown) => unknown;
const CATEGORIES = ['econ_acc', 'econ_stl', 'econ_lot', 'econ_rec', 'econ_op'] as const;
const ID_FIELDS = ['accountId', 'stallId', 'lotId', 'recoveryId', 'opId'] as const;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Development COW adapter. Engine intent and final map to ONE publication each. */
export class CowLedgerStorage {
  private gateway: CowGateway | null = null;
  private usage: Record<string, number> = {};
  private collector: ReturnType<typeof createSelectedGarbageCollector> | null = null;

  constructor(private readonly port: StoragePort, private readonly validate: RecordValidator) {}

  public collectGarbage(): { phase: string; swept: number } {
    if (!this.gateway || this.gateway.activeDraft) return { phase: 'HELD', swept: 0 };
    this.collector ??= createSelectedGarbageCollector(this.port, this.gateway);
    const result = this.collector();
    if (result.aborted) throw new EconomyError('CORRUPTED_DATA', `COW garbage collection fenced: ${result.reason}`);
    for (const key of result.sweptKeys) delete this.usage[key];
    return { phase: result.phase, swept: result.sweptKeys.length };
  }

  public loadAll(): LoadedLedgerData | null {
    const gateway = createSelectedGateway(this.port);
    const recovered = gateway.recover();
    if (!recovered) return null;
    gateway.assertConservation('development storage startup');
    const config = gateway.getRecord('econ_cfg', 'ledger_state') as {
      id?: unknown; logicalGeneration?: unknown; bankCommission?: unknown;
      auctionCalendar?: unknown;
    } | null;
    if (!config || config.id !== 'ledger_state' || !Number.isSafeInteger(config.logicalGeneration) ||
        (config.logicalGeneration as number) < 0 || !('bankCommission' in config)) {
      throw new EconomyError('CORRUPTED_DATA', 'COW ledger state configuration missing or invalid');
    }
    const categories = CATEGORIES.map(category => {
      const records: unknown[] = [];
      for (const key of gateway.cache.get(category)?.keys() ?? []) {
        const record = gateway.getRecord(category, key);
        records.push(this.validate(category, record));
      }
      return clone(records);
    });
    this.gateway = gateway;
    const loadedStallColumns = new Set<string>();
    for (const stall of categories[1] as LoadedLedgerData['stalls']) {
      if (stall.columnId) {
        if (loadedStallColumns.has(stall.columnId)) {
          throw new EconomyError('CORRUPTED_DATA', 'Duplicate stall column identity');
        }
        loadedStallColumns.add(stall.columnId);
      }
    }
    const crownRecords = Array.from(gateway.cache.get('econ_auction')?.keys() ?? [], key => validateCrownRecord(gateway.getRecord('econ_auction', key)));
    // This startup-only accounting includes retained old generations/migration bytes.
    this.usage = {};
    for (const key of this.port.listShardKeys('econ_')) {
      const raw = this.port.loadShard(key);
      if (raw !== null) this.usage[key] = this.bytes(raw);
    }
    return {
      schemaVersion: 3,
      generation: config.logicalGeneration as number,
      reserveDiamonds: gateway.getTotals().reserveDiamonds,
      monetary: validateMonetaryState(Object.fromEntries(Object.keys(emptyMonetaryState()).map(key => [key, gateway.getTotals()[key]]))),
      publicHolds: Array.from(gateway.cache.get('econ_hold')?.keys() ?? [], key => clone(validatePublicHold(gateway.getRecord('econ_hold', key)))),
      auctionCalendar: config.auctionCalendar ? validateAuctionCalendar(config.auctionCalendar) : null,
      auctions: crownRecords.filter((r): r is import('./auction_calendar.js').CrownAuctionState => r.recordType === 'AUCTION'),
      auctionClaims: crownRecords.filter((r): r is import('./auction_calendar.js').CrownAuctionClaim => r.recordType === 'AUCTION_CLAIM'),
      bankCommission: clone(config.bankCommission) as LoadedLedgerData['bankCommission'],
      accounts: categories[0] as LoadedLedgerData['accounts'],
      stalls: categories[1] as LoadedLedgerData['stalls'],
      lots: categories[2] as LoadedLedgerData['lots'],
      recoveries: categories[3] as LoadedLedgerData['recoveries'],
      operations: categories[4] as LoadedLedgerData['operations'],
      shardBytesUsage: { ...this.usage },
    };
  }

  private bytes(value: string): number {
    // Diagnostic only, exact Unicode count (including lone surrogates).
    let bytes = 0;
    for (const char of value) {
      const code = char.codePointAt(0)!;
      bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
    }
    return bytes;
  }

  private categories(data: LedgerSnapshot): Record<PersistedCategory, unknown[]> {
    return { econ_acc: data.accounts, econ_stl: data.stalls, econ_lot: data.lots,
      econ_rec: data.recoveries, econ_op: data.operations };
  }

  private validateSnapshot(data: LedgerSnapshot): void {
    if (!Number.isSafeInteger(data.generation) || data.generation < 0 ||
        !Number.isSafeInteger(data.reserveDiamonds) || data.reserveDiamonds < 0) {
      throw new EconomyError('CORRUPTED_DATA', 'Invalid COW snapshot generation/reserve');
    }
    let liabilities = 0;
    for (const account of data.accounts) {
      liabilities += account.coins + account.pendingCoins;
      if (!Number.isSafeInteger(liabilities)) throw new EconomyError('CORRUPTED_DATA', 'Coin total overflow');
    }
    const monetary = validateMonetaryState(data.monetary ?? emptyMonetaryState());
    const holds = (data.publicHolds ?? []).map(validatePublicHold);
    if(data.auctionCalendar)validateAuctionCalendar(data.auctionCalendar);
    for(const record of [...(data.auctions ?? []),...(data.auctionClaims ?? [])])validateCrownRecord(record);
    if (new Set(holds.map(hold => hold.holdId)).size !== holds.length) throw new EconomyError('CORRUPTED_DATA', 'Duplicate public hold');
    if (checkedCoinSum(holds.map(hold => hold.status === 'HELD' ? hold.coins : 0), 'public hold sum') !== monetary.publicHeldCoins) {
      throw new EconomyError('CORRUPTED_DATA', 'Public hold/root mismatch');
    }
    liabilities = checkedCoinSum([liabilities, ...Object.values(monetary)], 'snapshot liabilities');
    if (!Number.isSafeInteger(10 * data.reserveDiamonds) || liabilities !== 10 * data.reserveDiamonds) {
      throw new EconomyError('CORRUPTED_DATA', 'Legacy account reserve invariant failed before COW publication');
    }
    const categories = this.categories(data);
    const stallColumnIds = new Set<string>();
    for (const stall of data.stalls) {
      if (stall.columnId) {
        if (stallColumnIds.has(stall.columnId)) {
          throw new EconomyError('CORRUPTED_DATA', 'Duplicate stall column identity');
        }
        stallColumnIds.add(stall.columnId);
      }
    }
    CATEGORIES.forEach((category, index) => {
      const identities = new Set<string>();
      for (const record of categories[category]) {
        this.validate(category, record);
        const key = (record as Record<string, unknown>)[ID_FIELDS[index]];
        if (typeof key !== 'string' || !key || identities.has(key)) {
          throw new EconomyError('CORRUPTED_DATA', `Duplicate/invalid ${category} record identity`);
        }
        identities.add(key);
      }
    });
  }

  public saveAll(data: LedgerSnapshot, phase: PersistencePhase): Record<string, number> {
    this.validateSnapshot(data);
    const categories = this.categories(data);
    const monetary = validateMonetaryState(data.monetary ?? emptyMonetaryState());
    const state = { id: 'ledger_state', logicalGeneration: data.generation, bankCommission: data.bankCommission, auctionCalendar: data.auctionCalendar ?? null };
    const crownRecords=[...(data.auctions ?? []),...(data.auctionClaims ?? [])];
    if(new Set(crownRecords.map(r=>r.id)).size!==crownRecords.length)throw new EconomyError('CORRUPTED_DATA','Duplicate crown record identity');
    if (!this.gateway) {
      if (phase === 'INTENT') throw new EconomyError('STORAGE_ERROR', 'COW must bootstrap before first operation intent');
      // Preserve the old authoritative metadata before any migration publication.
      const oldMeta = this.port.loadShard('econ_meta');
      if (oldMeta !== null) {
        const backup = this.port.loadShard('econ_migration_legacy_meta');
        if (backup !== null && backup !== oldMeta) throw new EconomyError('STORAGE_ERROR', 'Conflicting legacy migration backup');
        this.port.saveShard('econ_migration_legacy_meta', oldMeta);
        if (this.port.loadShard('econ_migration_legacy_meta') !== oldMeta) throw new EconomyError('STORAGE_ERROR', 'Legacy metadata backup readback failed');
      }
      const gateway = createSelectedGateway(this.port);
      gateway.initFresh(1, { ...categories, econ_cfg: [state], econ_hold: data.publicHolds ?? [], econ_auction:crownRecords }, { reserveDiamonds: data.reserveDiamonds, ...monetary });
      gateway.assertConservation('development bootstrap');
      this.gateway = gateway;
      for (const key of this.port.listShardKeys('econ_')) {
        const raw = this.port.loadShard(key);
        if (raw !== null) this.usage[key] = this.bytes(raw);
      }
      return { ...this.usage };
    }
    const gateway = this.gateway;
    if (phase === 'INTENT' && gateway.activeDraft) throw new EconomyError('STORAGE_ERROR', 'Second intent while COW draft active');
    if (!gateway.activeDraft) {
      const gen = gateway.getActiveMasterRoot()!.generation;
      gateway.beginTransactionDraft(gen + 1, gen + 2);
    }
    const stage = phase === 'INTENT'
      ? gateway.stageIntentRecord.bind(gateway) : gateway.stageRecord.bind(gateway);
    CATEGORIES.forEach((category, index) => {
      const present = new Set<string>();
      for (const record of categories[category]) {
        const key = (record as Record<string, unknown>)[ID_FIELDS[index]] as string;
        present.add(key);
        if (JSON.stringify(gateway.getRecord(category, key)) !== JSON.stringify(record)) stage(category, key, record);
      }
      for (const key of gateway.cache.get(category)?.keys() ?? []) {
        if (!present.has(key)) stage(category, key, null);
      }
    });
    stage('econ_cfg', 'ledger_state', state);
    const holdIds = new Set<string>();
    for (const hold of data.publicHolds ?? []) {
      holdIds.add(hold.holdId);
      if (JSON.stringify(gateway.getRecord('econ_hold', hold.holdId)) !== JSON.stringify(hold)) stage('econ_hold', hold.holdId, hold);
    }
    for (const id of gateway.cache.get('econ_hold')?.keys() ?? []) if (!holdIds.has(id)) stage('econ_hold', id, null);
    const crownIds=new Set<string>();
    for(const record of crownRecords){crownIds.add(record.id);if(JSON.stringify(gateway.getRecord('econ_auction',record.id))!==JSON.stringify(record))stage('econ_auction',record.id,record);}
    for(const id of gateway.cache.get('econ_auction')?.keys() ?? [])if(!crownIds.has(id))stage('econ_auction',id,null);
    const written: string[] = [];
    if (phase === 'INTENT') {
      // No available/pending/reserve movement is permitted in an intent.
      if (data.reserveDiamonds !== gateway.getTotals().reserveDiamonds) throw new EconomyError('STORAGE_ERROR', 'Intent changed diamond reserve');
      for (const key of Object.keys(monetary)) {
        if (monetary[key as keyof typeof monetary] !== gateway.getTotals()[key]) {
          throw new EconomyError('STORAGE_ERROR', `Intent changed monetary obligation ${key}`);
        }
      }
      const savedHolds = gateway.cache.get('econ_hold') ?? new Map<string, unknown>();
      if (savedHolds.size !== holdIds.size || (data.publicHolds ?? []).some(hold =>
        JSON.stringify(gateway.getRecord('econ_hold', hold.holdId)) !== JSON.stringify(hold))) {
        throw new EconomyError('STORAGE_ERROR', 'Intent changed public liabilities before final settlement');
      }
      for (const account of data.accounts) {
        const old = gateway.getRecord('econ_acc', account.accountId) as typeof account | null;
        if (!old || account.coins !== old.coins || account.pendingCoins !== old.pendingCoins) {
          throw new EconomyError('STORAGE_ERROR', 'Intent changed account balances');
        }
      }
      const intent = gateway.commitIntent({ detailedTiming: false });
      if (intent.outcome !== 'COMMITTED') throw new EconomyError('STORAGE_ERROR', 'COW intent not proven committed');
      written.push(...intent.writtenKeys);
      gateway.assertConservation('development post-intent');
    } else {
      if (!gateway.activeDraft!.intentCommitted) {
        const intent = gateway.commitIntent({ detailedTiming: false });
        if (intent.outcome !== 'COMMITTED') throw new EconomyError('STORAGE_ERROR', 'COW standalone intent not proven committed');
        written.push(...intent.writtenKeys);
      }
      gateway.stageTotals({ reserveDiamonds: data.reserveDiamonds, ...monetary });
      gateway.assertConservation('development pre-final');
      const final = gateway.commitFinal({ detailedTiming: false });
      if (final.outcome !== 'COMMITTED') throw new EconomyError('STORAGE_ERROR', 'COW final not proven committed');
      written.push(...final.writtenKeys);
      gateway.assertConservation('development post-final');
    }
    for (const key of [...written, 'econ_meta']) {
      const raw = this.port.loadShard(key);
      if (raw !== null) this.usage[key] = this.bytes(raw);
    }
    return { ...this.usage };
  }
}
