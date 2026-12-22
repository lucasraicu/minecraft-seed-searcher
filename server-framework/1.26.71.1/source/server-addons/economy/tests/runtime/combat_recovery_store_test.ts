/**
 * Combat Recovery Transport Store Test Suite
 *
 * Verifies the durable recovery transport implementation against all failure modes:
 * 1. Fresh Process Cold-Start Recovery via File-Backed Fake World Storage Port (no globals)
 * 2. Two-Slot Alternation ('0' and '1') & Monotonic Sequencing
 * 3. Unpublished Slot Failure (preserves last known valid snapshot)
 * 4. Readback Mismatch on Unpublished Slot (preserves last known valid snapshot)
 * 5. Ambiguous Root Publication & Readback Fencing (fail closed, no rollback to spent acks)
 * 6. Corrupt Root Fails Closed (no rollback to older slots)
 * 7. Corrupt Active Slot Fails Closed (payload and envelope checksum verification)
 * 8. Version Enforcement (rootVersion, envelopeVersion, schemaVersion)
 * 9. Bounded Size & Oversize Protection (enforces max envelope byte size)
 * 10. Explicit Domain Codec Validation (rejects permissive identity defaults; fatal on unknown errors)
 * 11. Stale Concurrency & Optimistic Storage Concurrency Conflict Detection
 * 12. Non-Monetary Storage Boundary (rejects financial namespaces and arbitrary financial keys)
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import type { StoragePort } from '../../src/core/ports.js';
import {
  CombatRecoveryStore,
  CombatRecoveryStoreError,
  RecoveryDomainCodec,
  createStrictDomainCodec,
  computeRecoveryChecksum,
  utf8ByteLength,
  validateRecoveryNamespace,
  deepFreeze,
  deepEqual,
  CURRENT_ENVELOPE_VERSION,
  CURRENT_ROOT_VERSION,
  DEFAULT_RECOVERY_NAMESPACE,
  DEFAULT_MAX_ENVELOPE_BYTES,
  MAX_ROOT_BYTES,
  DISALLOWED_FINANCIAL_KEYWORDS,
} from '../../src/runtime/combat_recovery_store.js';

// ============================================================================
// File-Backed Fake World Storage Port
// Synchronously persists shards in a JSON file on disk, faithfully simulating
// Minecraft BDS WorldStoragePort dynamic properties across independent processes.
// ============================================================================

export class FileBackedWorldStoragePort implements StoragePort {
  public failOnSaveKeys = new Set<string>();
  public failOnLoadKeys = new Set<string>();
  public corruptOnSaveKeys = new Map<string, string>();
  public throwOnSaveKeys = new Map<string, string>();
  public throwOnLoadKeys = new Map<string, string>();

  constructor(public readonly filePath: string) {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, JSON.stringify({ shards: {} }), 'utf8');
    }
  }

  private readDisk(): Record<string, string> {
    if (!fs.existsSync(this.filePath)) return {};
    try {
      const content = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(content);
      return (parsed && typeof parsed.shards === 'object' && parsed.shards !== null)
        ? parsed.shards
        : {};
    } catch {
      return {};
    }
  }

  private writeDisk(shards: Record<string, string>): void {
    fs.writeFileSync(this.filePath, JSON.stringify({ shards }, null, 2), 'utf8');
  }

  public loadShard(key: string): string | null {
    if (this.throwOnLoadKeys.has(key)) {
      throw new Error(this.throwOnLoadKeys.get(key)!);
    }
    if (this.failOnLoadKeys.has(key)) {
      return null;
    }
    const shards = this.readDisk();
    const val = shards[key];
    return val !== undefined ? val : null;
  }

  public saveShard(key: string, data: string): void {
    if (this.throwOnSaveKeys.has(key)) {
      throw new Error(this.throwOnSaveKeys.get(key)!);
    }
    if (this.failOnSaveKeys.has(key)) {
      // Drop write silently without updating disk
      return;
    }
    const shards = this.readDisk();
    if (this.corruptOnSaveKeys.has(key)) {
      shards[key] = this.corruptOnSaveKeys.get(key)!;
    } else {
      shards[key] = data;
    }
    this.writeDisk(shards);
  }

  public deleteShard(key: string): void {
    const shards = this.readDisk();
    delete shards[key];
    this.writeDisk(shards);
  }

  public listShardKeys(prefix?: string): string[] {
    const shards = this.readDisk();
    const keys = Object.keys(shards);
    if (!prefix) return keys;
    return keys.filter(k => k.startsWith(prefix));
  }
}

// ============================================================================
// Test Domain Model & Codec
// Bounded non-monetary recovery snapshot containing plaza recovery markers
// and pending combat-log consequence records.
// ============================================================================

export interface TestCombatConsequenceRecord {
  readonly victimId: string;
  readonly settlementId: string;
  readonly pendingGrave: boolean;
  readonly pendingSettlement: boolean;
  readonly recordedAt: number;
}

export interface TestCombatRecoverySnapshot {
  readonly plazaRestorations: readonly string[];
  readonly pendingConsequences: readonly TestCombatConsequenceRecord[];
}

export function createTestRecoveryCodec(schemaVersion = 1): RecoveryDomainCodec<TestCombatRecoverySnapshot> {
  return createStrictDomainCodec<TestCombatRecoverySnapshot>({
    schemaVersion,
    encode: (data: TestCombatRecoverySnapshot) => JSON.stringify(data),
    decode: (raw: string, _version: number) => {
      const parsed = JSON.parse(raw);
      return parsed as TestCombatRecoverySnapshot;
    },
    validate: (data: unknown): data is TestCombatRecoverySnapshot => {
      if (!data || typeof data !== 'object') return false;
      const candidate = data as Record<string, unknown>;
      if (!Array.isArray(candidate.plazaRestorations)) return false;
      if (!candidate.plazaRestorations.every(item => typeof item === 'string')) return false;
      if (!Array.isArray(candidate.pendingConsequences)) return false;
      for (const item of candidate.pendingConsequences) {
        if (!item || typeof item !== 'object') return false;
        const c = item as Record<string, unknown>;
        if (typeof c.victimId !== 'string' || typeof c.settlementId !== 'string') return false;
        if (typeof c.pendingGrave !== 'boolean' || typeof c.pendingSettlement !== 'boolean') return false;
        if (typeof c.recordedAt !== 'number') return false;
      }
      return true;
    },
  });
}

// ============================================================================
// Child Process Routine for Cold-Start Test
// Executed when this module is spawned directly by Node with RECOVERY_CHILD_MODE.
// ============================================================================

const childMode = process.env.RECOVERY_CHILD_MODE;
const childStoragePath = process.env.RECOVERY_TEST_STORAGE_PATH;

if (childMode && childStoragePath) {
  try {
    const storagePort = new FileBackedWorldStoragePort(childStoragePath);
    const codec = createTestRecoveryCodec(1);
    const store = new CombatRecoveryStore(storagePort, codec, { namespace: 'combat_recovery' });

    if (childMode === 'WRITE_INITIAL') {
      const initialSnapshot: TestCombatRecoverySnapshot = {
        plazaRestorations: ['gladiator_alpha', 'gladiator_beta'],
        pendingConsequences: [
          {
            victimId: 'gladiator_charlie',
            settlementId: 'settle_alpha_99',
            pendingGrave: true,
            pendingSettlement: true,
            recordedAt: 1729900000000,
          },
        ],
      };
      store.save(initialSnapshot);
      process.exit(0);
    } else if (childMode === 'READ_AND_VERIFY') {
      const result = store.load();
      if (!result.state) {
        console.error('Child read failed: state is null');
        process.exit(1);
      }
      if (result.sequenceNumber !== 1) {
        console.error(`Child read failed: sequenceNumber ${result.sequenceNumber} !== 1`);
        process.exit(2);
      }
      if (result.activeSlot !== '0') {
        console.error(`Child read failed: activeSlot ${result.activeSlot} !== '0'`);
        process.exit(3);
      }
      if (result.state.plazaRestorations.length !== 2 || result.state.plazaRestorations[0] !== 'gladiator_alpha') {
        console.error('Child read failed: plazaRestorations mismatch');
        process.exit(4);
      }
      if (result.state.pendingConsequences[0].victimId !== 'gladiator_charlie') {
        console.error('Child read failed: victimId mismatch');
        process.exit(5);
      }
      process.exit(0);
    } else if (childMode === 'APPEND_SECOND') {
      const result = store.load();
      const updatedSnapshot: TestCombatRecoverySnapshot = {
        plazaRestorations: [...(result.state?.plazaRestorations ?? []), 'gladiator_delta'],
        pendingConsequences: result.state?.pendingConsequences ?? [],
      };
      store.save(updatedSnapshot, result.sequenceNumber);
      process.exit(0);
    }
  } catch (err) {
    console.error('Child process uncaught error:', err);
    process.exit(99);
  }
}

// ============================================================================
// Main Node.js Test Suite
// ============================================================================

describe('CombatRecoveryStore: Durable Transport & Two-Slot Protocol', () => {
  let tempDir: string;
  let storageFilePath: string;
  let storage: FileBackedWorldStoragePort;
  let codec: RecoveryDomainCodec<TestCombatRecoverySnapshot>;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'combat_recovery_test_'));
    storageFilePath = path.join(tempDir, 'world_storage_shards.json');
    storage = new FileBackedWorldStoragePort(storageFilePath);
    codec = createTestRecoveryCodec(1);
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors in test temp
    }
  });

  // --------------------------------------------------------------------------
  // Suite 1: Fresh Process Cold-Start Recovery via File-Backed Storage
  // --------------------------------------------------------------------------
  describe('Suite 1: Fresh Process Cold-Start Recovery (Zero Volatile Globals)', () => {
    it('persists recovery state across independent child processes without shared globals', () => {
      const currentFilePath = fileURLToPath(import.meta.url);

      // 1. Process A writes initial snapshot and terminates completely
      const procA = spawnSync(process.execPath, [currentFilePath], {
        env: {
          ...process.env,
          RECOVERY_CHILD_MODE: 'WRITE_INITIAL',
          RECOVERY_TEST_STORAGE_PATH: storageFilePath,
        },
      });
      assert.equal(
        procA.status,
        0,
        `Process A (write) failed: ${procA.stderr?.toString()}`
      );

      // 2. Process B (completely fresh process) loads and verifies the snapshot
      const procB = spawnSync(process.execPath, [currentFilePath], {
        env: {
          ...process.env,
          RECOVERY_CHILD_MODE: 'READ_AND_VERIFY',
          RECOVERY_TEST_STORAGE_PATH: storageFilePath,
        },
      });
      assert.equal(
        procB.status,
        0,
        `Process B (read) failed: ${procB.stderr?.toString()}`
      );

      // 3. Process C appends new consequence and writes sequence 2 to alternating slot '1'
      const procC = spawnSync(process.execPath, [currentFilePath], {
        env: {
          ...process.env,
          RECOVERY_CHILD_MODE: 'APPEND_SECOND',
          RECOVERY_TEST_STORAGE_PATH: storageFilePath,
        },
      });
      assert.equal(
        procC.status,
        0,
        `Process C (append) failed: ${procC.stderr?.toString()}`
      );

      // 4. Verify in test runner that disk storage contains seq 2 in slot 1 and root points to slot 1
      const store = new CombatRecoveryStore(storage, codec);
      const loaded = store.load();
      assert.equal(loaded.sequenceNumber, 2);
      assert.equal(loaded.activeSlot, '1');
      assert.equal(loaded.state?.plazaRestorations.length, 3);
      assert.deepEqual(loaded.state?.plazaRestorations, [
        'gladiator_alpha',
        'gladiator_beta',
        'gladiator_delta',
      ]);
    });
  });

  // --------------------------------------------------------------------------
  // Suite 2: Two-Slot Publication Protocol & Monotonic Sequencing
  // --------------------------------------------------------------------------
  describe('Suite 2: Two-Slot Publication & Alternating Slot Protocol', () => {
    it('returns empty result on clean storage without shards', () => {
      const store = new CombatRecoveryStore(storage, codec);
      const res = store.load();
      assert.equal(res.state, null);
      assert.equal(res.sequenceNumber, 0);
      assert.equal(res.activeSlot, null);
      assert.equal(res.publishedAt, null);
      assert.equal(store.getSequenceNumber(), 0);
      assert.equal(store.getActiveSlot(), null);
    });

    it('alternates between slot 0 and slot 1 with monotonic sequence numbers', () => {
      const store = new CombatRecoveryStore(storage, codec);

      // Save 1 -> Slot '0', Sequence 1
      const meta1 = store.save({ plazaRestorations: ['p1'], pendingConsequences: [] });
      assert.equal(meta1.activeSlot, '0');
      assert.equal(meta1.sequenceNumber, 1);
      assert.equal(store.getSequenceNumber(), 1);
      assert.equal(store.getActiveSlot(), '0');

      // Save 2 -> Slot '1', Sequence 2
      const meta2 = store.save({ plazaRestorations: ['p1', 'p2'], pendingConsequences: [] });
      assert.equal(meta2.activeSlot, '1');
      assert.equal(meta2.sequenceNumber, 2);
      assert.equal(store.getSequenceNumber(), 2);
      assert.equal(store.getActiveSlot(), '1');

      // Save 3 -> Slot '0', Sequence 3
      const meta3 = store.save({ plazaRestorations: ['p1', 'p2', 'p3'], pendingConsequences: [] });
      assert.equal(meta3.activeSlot, '0');
      assert.equal(meta3.sequenceNumber, 3);
      assert.equal(store.getSequenceNumber(), 3);
      assert.equal(store.getActiveSlot(), '0');

      // Verify root shard contents on disk
      const rootShard = storage.loadShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`);
      assert.ok(rootShard);
      const rootObj = JSON.parse(rootShard);
      assert.equal(rootObj.rootVersion, CURRENT_ROOT_VERSION);
      assert.equal(rootObj.activeSlot, '0');
      assert.equal(rootObj.sequenceNumber, 3);
      assert.ok(rootObj.slotChecksum);
      assert.ok(rootObj.checksum);
    });
  });

  // --------------------------------------------------------------------------
  // Suite 3: Unpublished Slot Failure (Preserves Last Known Valid Snapshot)
  // --------------------------------------------------------------------------
  describe('Suite 3: Unpublished Slot Failure (Preserves Last Known Valid Snapshot)', () => {
    it('preserves active slot 0 when write to unpublished slot 1 throws error', () => {
      const store = new CombatRecoveryStore(storage, codec);

      // Save initial state to slot '0' (seq 1)
      store.save({ plazaRestorations: ['fighter_1'], pendingConsequences: [] });
      assert.equal(store.getActiveSlot(), '0');
      assert.equal(store.getSequenceNumber(), 1);

      // Inject throw on next slot write ('combat_recovery:slot_1')
      storage.throwOnSaveKeys.set(`${DEFAULT_RECOVERY_NAMESPACE}:slot_1`, 'Simulated disk full fault on slot 1');

      assert.throws(
        () => {
          store.save({ plazaRestorations: ['fighter_1', 'fighter_2'], pendingConsequences: [] });
        },
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'SLOT_WRITE_FAILED');
          return true;
        }
      );

      // Store must NOT be fenced because root was never updated!
      assert.equal(store.isFenced(), false);

      // Storage root must still point cleanly to slot '0' at sequence 1
      const reloaded = store.load();
      assert.equal(reloaded.activeSlot, '0');
      assert.equal(reloaded.sequenceNumber, 1);
      assert.deepEqual(reloaded.state?.plazaRestorations, ['fighter_1']);
    });

    it('preserves active slot when readback verification of unpublished slot mismatches', () => {
      const store = new CombatRecoveryStore(storage, codec);

      store.save({ plazaRestorations: ['fighter_a'], pendingConsequences: [] });

      // Corrupt slot 1 during save so readback fails
      storage.corruptOnSaveKeys.set(`${DEFAULT_RECOVERY_NAMESPACE}:slot_1`, '{"tampered":"corrupt_payload"}');

      assert.throws(
        () => {
          store.save({ plazaRestorations: ['fighter_a', 'fighter_b'], pendingConsequences: [] });
        },
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'SLOT_WRITE_FAILED');
          assert(err.message.includes('Readback mismatch'));
          return true;
        }
      );

      // Store is NOT fenced, root is unmodified, last known valid is preserved
      assert.equal(store.isFenced(), false);
      const reloaded = store.load();
      assert.equal(reloaded.activeSlot, '0');
      assert.equal(reloaded.sequenceNumber, 1);
      assert.deepEqual(reloaded.state?.plazaRestorations, ['fighter_a']);
    });
  });

  // --------------------------------------------------------------------------
  // Suite 4: Ambiguous Root Publication & Readback Fencing
  // --------------------------------------------------------------------------
  describe('Suite 4: Ambiguous Root Publication Fencing (Prevents Rollback to Spent Acks)', () => {
    it('fences store when root write throws error to prevent rollback to spent acks', () => {
      const store = new CombatRecoveryStore(storage, codec);

      // Initial save to slot 0
      store.save({
        plazaRestorations: ['alice'],
        pendingConsequences: [
          {
            victimId: 'bob',
            settlementId: 'ack_1',
            pendingGrave: true,
            pendingSettlement: true,
            recordedAt: Date.now(),
          },
        ],
      });

      // Prepare state where consequence ack_1 is spent (pendingGrave: false, pendingSettlement: false)
      const ackedSnapshot: TestCombatRecoverySnapshot = {
        plazaRestorations: ['alice'],
        pendingConsequences: [
          {
            victimId: 'bob',
            settlementId: 'ack_1',
            pendingGrave: false,
            pendingSettlement: false,
            recordedAt: Date.now(),
          },
        ],
      };

      // Inject error during root shard save
      storage.throwOnSaveKeys.set(`${DEFAULT_RECOVERY_NAMESPACE}:root`, 'Storage root I/O fault');

      assert.throws(
        () => {
          store.save(ackedSnapshot);
        },
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'ROOT_WRITE_FAILED');
          assert(err.message.includes('FENCED'));
          return true;
        }
      );

      // Store is strictly FENCED
      assert.equal(store.isFenced(), true);
      assert.ok(store.getFenceReason());

      // Subsequent save operations must FAIL CLOSED
      assert.throws(
        () => {
          store.save(ackedSnapshot);
        },
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'STORE_FENCED');
          return true;
        }
      );

      // Subsequent load operations on this fenced instance must FAIL CLOSED
      assert.throws(
        () => {
          store.load();
        },
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'STORE_FENCED');
          return true;
        }
      );
    });

    it('fences store when root readback verification mismatches', () => {
      const store = new CombatRecoveryStore(storage, codec);
      store.save({ plazaRestorations: ['p1'], pendingConsequences: [] });

      // Corrupt root upon save so readback mismatches
      storage.corruptOnSaveKeys.set(`${DEFAULT_RECOVERY_NAMESPACE}:root`, '{"corrupted":"root"}');

      assert.throws(
        () => {
          store.save({ plazaRestorations: ['p1', 'p2'], pendingConsequences: [] });
        },
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'ROOT_WRITE_FAILED');
          assert(err.message.includes('FENCED'));
          return true;
        }
      );

      assert.equal(store.isFenced(), true);
      assert.throws(() => store.load(), /STORE_FENCED/);
    });
  });

  // --------------------------------------------------------------------------
  // Suite 5: Corrupt Root Fails Closed (No Silent Rollback)
  // --------------------------------------------------------------------------
  describe('Suite 5: Corrupt Root Fails Closed (No Silent Rollback)', () => {
    it('fails closed on corrupt non-JSON root shard', () => {
      storage.saveShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`, 'MALFORMED_NON_JSON_DATA');
      const store = new CombatRecoveryStore(storage, codec);

      assert.throws(
        () => store.load(),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'CORRUPT_ROOT');
          return true;
        }
      );
    });

    it('fails closed when root descriptor checksum is tampered', () => {
      const store = new CombatRecoveryStore(storage, codec);
      store.save({ plazaRestorations: ['valid_player'], pendingConsequences: [] });

      // Tamper root sequence number without recalculating checksum
      const rawRoot = storage.loadShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`)!;
      const rootObj = JSON.parse(rawRoot);
      rootObj.sequenceNumber = 999; // tampered!
      storage.saveShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`, JSON.stringify(rootObj));

      const freshStore = new CombatRecoveryStore(storage, codec);
      assert.throws(
        () => freshStore.load(),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'CHECKSUM_MISMATCH');
          return true;
        }
      );
    });

    it('fails closed when root points to non-existent active slot', () => {
      const store = new CombatRecoveryStore(storage, codec);
      store.save({ plazaRestorations: ['valid_player'], pendingConsequences: [] });

      // Delete active slot shard from storage
      storage.deleteShard(`${DEFAULT_RECOVERY_NAMESPACE}:slot_0`);

      const freshStore = new CombatRecoveryStore(storage, codec);
      assert.throws(
        () => freshStore.load(),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'CORRUPT_SLOT');
          return true;
        }
      );
    });
  });

  // --------------------------------------------------------------------------
  // Suite 6: Corrupt Slot Envelope & Checksum Integrity
  // --------------------------------------------------------------------------
  describe('Suite 6: Corrupt Slot Envelope & Integrity Verification', () => {
    it('fails closed when slot checksum does not match root slotChecksum', () => {
      const store = new CombatRecoveryStore(storage, codec);
      store.save({ plazaRestorations: ['player_one'], pendingConsequences: [] });

      // Tamper slot 0 raw data on disk
      const rawSlot = storage.loadShard(`${DEFAULT_RECOVERY_NAMESPACE}:slot_0`)!;
      storage.saveShard(`${DEFAULT_RECOVERY_NAMESPACE}:slot_0`, rawSlot + ' ');

      const freshStore = new CombatRecoveryStore(storage, codec);
      assert.throws(
        () => freshStore.load(),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'CHECKSUM_MISMATCH');
          return true;
        }
      );
    });

    it('fails closed when envelope payload checksum is mismatched', () => {
      const store = new CombatRecoveryStore(storage, codec);
      store.save({ plazaRestorations: ['player_one'], pendingConsequences: [] });

      // Tamper envelope payload inside slot 0 and update slotChecksum in root to match outer shard
      const rawSlot = storage.loadShard(`${DEFAULT_RECOVERY_NAMESPACE}:slot_0`)!;
      const envelope = JSON.parse(rawSlot);
      envelope.payload = JSON.stringify({ plazaRestorations: ['tampered_player'], pendingConsequences: [] });
      const newRawSlot = JSON.stringify(envelope);
      storage.saveShard(`${DEFAULT_RECOVERY_NAMESPACE}:slot_0`, newRawSlot);

      // Update root slotChecksum to match tampered outer slot, but inner envelope.checksum is still old
      const rawRoot = storage.loadShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`)!;
      const rootObj = JSON.parse(rawRoot);
      rootObj.slotChecksum = computeRecoveryChecksum(newRawSlot);
      const rootBody = {
        rootVersion: rootObj.rootVersion,
        activeSlot: rootObj.activeSlot,
        sequenceNumber: rootObj.sequenceNumber,
        slotChecksum: rootObj.slotChecksum,
        publishedAt: rootObj.publishedAt,
      };
      rootObj.checksum = computeRecoveryChecksum(JSON.stringify(rootBody));
      storage.saveShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`, JSON.stringify(rootObj));

      const freshStore = new CombatRecoveryStore(storage, codec);
      assert.throws(
        () => freshStore.load(),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'CHECKSUM_MISMATCH');
          assert(err.message.includes('Envelope payload checksum mismatch'));
          return true;
        }
      );
    });
  });

  // --------------------------------------------------------------------------
  // Suite 7: Version Enforcement
  // --------------------------------------------------------------------------
  describe('Suite 7: Explicit Versioning (Root, Envelope, Codec Schema)', () => {
    it('fails closed on unsupported rootVersion', () => {
      const store = new CombatRecoveryStore(storage, codec);
      store.save({ plazaRestorations: ['p1'], pendingConsequences: [] });

      const rawRoot = storage.loadShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`)!;
      const rootObj = JSON.parse(rawRoot);
      rootObj.rootVersion = 999;
      const rootBody = {
        rootVersion: 999,
        activeSlot: rootObj.activeSlot,
        sequenceNumber: rootObj.sequenceNumber,
        slotChecksum: rootObj.slotChecksum,
        publishedAt: rootObj.publishedAt,
      };
      rootObj.checksum = computeRecoveryChecksum(JSON.stringify(rootBody));
      storage.saveShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`, JSON.stringify(rootObj));

      const freshStore = new CombatRecoveryStore(storage, codec);
      assert.throws(
        () => freshStore.load(),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'UNSUPPORTED_VERSION');
          assert(err.message.includes('Unsupported rootVersion 999'));
          return true;
        }
      );
    });

    it('fails closed on codec schemaVersion mismatch', () => {
      const storeV1 = new CombatRecoveryStore(storage, createTestRecoveryCodec(1));
      storeV1.save({ plazaRestorations: ['p1'], pendingConsequences: [] });

      // Attempt to load with a store expecting schemaVersion 2
      const storeV2 = new CombatRecoveryStore(storage, createTestRecoveryCodec(2));
      assert.throws(
        () => storeV2.load(),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'UNSUPPORTED_VERSION');
          assert(err.message.includes('Envelope schemaVersion 1 does not match codec schemaVersion 2'));
          return true;
        }
      );
    });
  });

  // --------------------------------------------------------------------------
  // Suite 8: Bounded Size & Oversize Protection
  // --------------------------------------------------------------------------
  describe('Suite 8: Bounded Size & Oversize Envelope Enforcement', () => {
    it('rejects payload exceeding maxEnvelopeBytes and preserves previous state', () => {
      const smallStore = new CombatRecoveryStore(storage, codec, { maxEnvelopeBytes: 250 });
      smallStore.save({ plazaRestorations: ['small'], pendingConsequences: [] });
      assert.equal(smallStore.getSequenceNumber(), 1);

      // Create an oversized list of restorations
      const oversizedRestorations = new Array(50).fill('excessively_long_player_identifier_exceeding_byte_limit');

      assert.throws(
        () => {
          smallStore.save({ plazaRestorations: oversizedRestorations, pendingConsequences: [] });
        },
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'OVERSIZE_ENVELOPE');
          return true;
        }
      );

      // State is preserved at sequence 1
      const reloaded = smallStore.load();
      assert.equal(reloaded.sequenceNumber, 1);
      assert.deepEqual(reloaded.state?.plazaRestorations, ['small']);
    });
  });

  // --------------------------------------------------------------------------
  // Suite 9: Explicit Domain Codec Validation & Fatal Unknown Errors
  // --------------------------------------------------------------------------
  describe('Suite 9: Domain Codec Validation & Anti-Permissive Defaults', () => {
    it('rejects identity dummy codecs that bypass domain validation', () => {
      const identityFn = (x: unknown) => x as string;
      const dummyCodec = {
        schemaVersion: 1,
        encode: identityFn,
        decode: identityFn,
        validate: (_x: unknown): _x is any => true,
      };

      assert.throws(
        () => new CombatRecoveryStore(storage, dummyCodec as any),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'INVALID_CONFIG');
          return true;
        }
      );
    });

    it('rejects codecs that accept null or undefined in validate()', () => {
      const permissiveCodec: RecoveryDomainCodec<any> = {
        schemaVersion: 1,
        encode: JSON.stringify,
        decode: JSON.parse,
        validate: (data: unknown): data is any => data === null || typeof data === 'object',
      };

      assert.throws(
        () => new CombatRecoveryStore(storage, permissiveCodec),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'INVALID_CONFIG');
          assert(err.message.includes('Codec validate must not accept null or undefined'));
          return true;
        }
      );
    });

    it('fails closed when domain data fails validate() before save', () => {
      const store = new CombatRecoveryStore(storage, codec);

      const invalidData = {
        plazaRestorations: [12345], // invalid: numbers instead of strings
        pendingConsequences: [],
      } as unknown as TestCombatRecoverySnapshot;

      assert.throws(
        () => store.save(invalidData),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'VALIDATION_FAILED');
          return true;
        }
      );
    });

    it('fails closed with fatal error when codec.validate() throws an exception', () => {
      const throwingCodec: RecoveryDomainCodec<TestCombatRecoverySnapshot> = {
        schemaVersion: 1,
        encode: JSON.stringify,
        decode: JSON.parse,
        validate: (data: unknown): data is TestCombatRecoverySnapshot => {
          if (data === null || data === undefined) return false;
          throw new Error('Unknown validation engine crash');
        },
      };

      const store = new CombatRecoveryStore(storage, throwingCodec);
      assert.throws(
        () => store.save({ plazaRestorations: ['alice'], pendingConsequences: [] }),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'VALIDATION_FAILED');
          assert(err.message.includes('fatal error'));
          return true;
        }
      );
    });
  });

  // --------------------------------------------------------------------------
  // Suite 10: Stale Concurrency & Replay Protection
  // --------------------------------------------------------------------------
  describe('Suite 10: Stale Concurrency & Optimistic Concurrency Conflicts', () => {
    it('fails closed when save() is called with mismatched expectedSequence', () => {
      const store = new CombatRecoveryStore(storage, codec);
      store.save({ plazaRestorations: ['alice'], pendingConsequences: [] });
      assert.equal(store.getSequenceNumber(), 1);

      assert.throws(
        () => {
          store.save({ plazaRestorations: ['alice', 'bob'], pendingConsequences: [] }, 0); // expects 0 but current is 1
        },
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'CONCURRENCY_CONFLICT');
          assert(err.message.includes('Stale concurrency detected'));
          return true;
        }
      );
    });

    it('fails closed when storage root sequence was updated by another process', () => {
      const storeA = new CombatRecoveryStore(storage, codec);
      const storeB = new CombatRecoveryStore(storage, codec);

      // Store A saves sequence 1
      storeA.save({ plazaRestorations: ['from_A_1'], pendingConsequences: [] });

      // Store B loads sequence 1
      storeB.load();
      assert.equal(storeB.getSequenceNumber(), 1);

      // Store A advances to sequence 2
      storeA.save({ plazaRestorations: ['from_A_1', 'from_A_2'], pendingConsequences: [] });
      assert.equal(storeA.getSequenceNumber(), 2);

      // Store B tries to save using stale in-memory state
      assert.throws(
        () => {
          storeB.save({ plazaRestorations: ['from_B'], pendingConsequences: [] });
        },
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'CONCURRENCY_CONFLICT');
          assert(err.message.includes('Concurrent modification detected in storage root'));
          return true;
        }
      );
    });
  });

  // --------------------------------------------------------------------------
  // Suite 11: Non-Monetary Storage Boundary Enforcement
  // --------------------------------------------------------------------------
  describe('Suite 11: Strictly Non-Monetary Storage Boundary', () => {
    it('strictly forbids financial keywords in recovery namespace configuration', () => {
      for (const forbidden of DISALLOWED_FINANCIAL_KEYWORDS) {
        assert.throws(
          () => {
            new CombatRecoveryStore(storage, codec, { namespace: `arena_${forbidden}` });
          },
          (err: unknown) => {
            assert(err instanceof CombatRecoveryStoreError);
            assert.equal(err.code, 'FINANCIAL_KEY_DISALLOWED');
            assert(err.message.includes(forbidden));
            return true;
          },
          `Expected namespace containing '${forbidden}' to be rejected`
        );
      }
    });

    it('rejects invalid, empty, or excessively long namespaces', () => {
      assert.throws(() => new CombatRecoveryStore(storage, codec, { namespace: '' }), /INVALID_CONFIG/);
      assert.throws(() => new CombatRecoveryStore(storage, codec, { namespace: 'a'.repeat(33) }), /INVALID_CONFIG/);
      assert.throws(() => new CombatRecoveryStore(storage, codec, { namespace: 'invalid namespace spaces!' }), /INVALID_CONFIG/);
    });

    it('accepts valid bounded non-monetary namespaces', () => {
      const validNamespaces = ['combat_recovery', 'colosseum_markers', 'pvp_session:v1', 'zone-restorations'];
      for (const ns of validNamespaces) {
        const store = new CombatRecoveryStore(storage, codec, { namespace: ns });
        assert.equal(store.namespace, ns);
      }
    });
  });

  // --------------------------------------------------------------------------
  // Suite 12: Pure Helpers Unit Tests
  // --------------------------------------------------------------------------
  describe('Suite 12: Pure Helpers (Checksum & UTF-8 Byte Measurement)', () => {
    it('produces deterministic 16-character hex checksums', () => {
      const cs1 = computeRecoveryChecksum('hello colosseum');
      const cs2 = computeRecoveryChecksum('hello colosseum');
      const cs3 = computeRecoveryChecksum('hello colosseum!');

      assert.equal(cs1, cs2);
      assert.notEqual(cs1, cs3);
      assert.equal(cs1.length, 16);
      assert(/^[0-9a-f]{16}$/.test(cs1));
    });

    it('accurately computes UTF-8 byte length across ASCII and multi-byte characters', () => {
      assert.equal(utf8ByteLength('abc'), 3);
      assert.equal(utf8ByteLength('§c'), 3); // '§' is 2 bytes (0xC2 0xA7) + 'c' 1 byte = 3 bytes
      assert.equal(utf8ByteLength('⚔'), 3);  // crossed swords: 3 bytes
      assert.equal(utf8ByteLength('🗡️'), 7);  // dagger emoji + selector
    });
  });

  // --------------------------------------------------------------------------
  // Suite 13: Tampered Root with Same Sequence Fails Closed Before Writes
  // --------------------------------------------------------------------------
  describe('Suite 13: Tampered Root with Same Sequence Fails Closed Before Writes', () => {
    it('fails closed when root is tampered with same sequence number and does not write unpublished slot', () => {
      const store = new CombatRecoveryStore(storage, codec);
      store.save({ plazaRestorations: ['p1'], pendingConsequences: [] });
      assert.equal(store.getSequenceNumber(), 1);
      assert.equal(store.getActiveSlot(), '0');

      // Tamper root on disk: keep sequenceNumber 1, but alter slotChecksum and recompute root checksum
      const rawRoot = storage.loadShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`)!;
      const rootObj = JSON.parse(rawRoot);
      rootObj.slotChecksum = '0123456789abcdef'; // tampered!
      const rootBody = {
        rootVersion: rootObj.rootVersion,
        activeSlot: rootObj.activeSlot,
        sequenceNumber: rootObj.sequenceNumber,
        slotChecksum: rootObj.slotChecksum,
        publishedAt: rootObj.publishedAt,
      };
      rootObj.checksum = computeRecoveryChecksum(JSON.stringify(rootBody));
      storage.saveShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`, JSON.stringify(rootObj));

      // Attempt save next state: must fail closed before any writes
      assert.throws(
        () => {
          store.save({ plazaRestorations: ['p1', 'p2'], pendingConsequences: [] });
        },
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'CONCURRENCY_CONFLICT');
          assert(err.message.includes('identity/checksum mismatch'));
          return true;
        }
      );

      // Verify slot 1 was NOT written to disk
      assert.equal(storage.loadShard(`${DEFAULT_RECOVERY_NAMESPACE}:slot_1`), null);
      // Verify root on disk was not overwritten
      assert.equal(storage.loadShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`), JSON.stringify(rootObj));
    });
  });

  // --------------------------------------------------------------------------
  // Suite 14: Deleted Root Fails Closed and Fences After Known Publication
  // --------------------------------------------------------------------------
  describe('Suite 14: Deleted Root Fails Closed and Fences After Known Publication', () => {
    it('fences and fails closed when root is deleted during load() after previous publication', () => {
      const store = new CombatRecoveryStore(storage, codec);
      store.save({ plazaRestorations: ['p1'], pendingConsequences: [] });
      assert.equal(store.getSequenceNumber(), 1);

      // Delete root shard from disk
      storage.deleteShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`);

      // load() must fail closed with CORRUPT_ROOT and must NOT reset sequence to 0
      assert.throws(
        () => store.load(),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'CORRUPT_ROOT');
          assert(err.message.includes('deleted after previous validated published state'));
          return true;
        }
      );

      assert.equal(store.isFenced(), true);
      assert.equal(store.getSequenceNumber(), 1); // cachedSeq was NOT reset to 0!

      // Subsequent load and save must fail closed with STORE_FENCED
      assert.throws(() => store.load(), /STORE_FENCED/);
      assert.throws(() => store.save({ plazaRestorations: ['p1'], pendingConsequences: [] }), /STORE_FENCED/);
    });

    it('fences and fails closed when root is deleted before save() after previous publication', () => {
      const store = new CombatRecoveryStore(storage, codec);
      store.save({ plazaRestorations: ['p1'], pendingConsequences: [] });
      assert.equal(store.getSequenceNumber(), 1);

      // Delete root shard from disk
      storage.deleteShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`);

      // save() must fail closed with CORRUPT_ROOT and fence
      assert.throws(
        () => store.save({ plazaRestorations: ['p1', 'p2'], pendingConsequences: [] }),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'CORRUPT_ROOT');
          assert(err.message.includes('deleted after previous validated publication'));
          return true;
        }
      );

      assert.equal(store.isFenced(), true);
      // Ensure unpublished slot 1 was NOT written
      assert.equal(storage.loadShard(`${DEFAULT_RECOVERY_NAMESPACE}:slot_1`), null);
    });
  });

  // --------------------------------------------------------------------------
  // Suite 15: Codec Decode Failure & Roundtrip Verification Rejects Before Any Writes
  // --------------------------------------------------------------------------
  describe('Suite 15: Codec Decode Failure & Roundtrip Verification Rejects Before Any Writes', () => {
    it('rejects save when codec.decode throws during roundtrip verification before write', () => {
      const throwingDecodeCodec: RecoveryDomainCodec<TestCombatRecoverySnapshot> = {
        schemaVersion: 1,
        encode: (d) => JSON.stringify(d),
        decode: () => {
          throw new Error('Simulated codec decode deserialization failure');
        },
        validate: (d): d is TestCombatRecoverySnapshot => d !== null && typeof d === 'object',
      };

      const store = new CombatRecoveryStore(storage, throwingDecodeCodec);
      assert.throws(
        () => store.save({ plazaRestorations: ['alpha'], pendingConsequences: [] }),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'VALIDATION_FAILED');
          assert(err.message.includes('Domain codec decode failed on roundtrip verification before write'));
          return true;
        }
      );

      // Verify absolutely zero shards were written to storage
      assert.equal(storage.listShardKeys().length, 0);
    });

    it('rejects save when roundtrip decoded data fails domain validation before write', () => {
      const invalidRoundtripCodec: RecoveryDomainCodec<TestCombatRecoverySnapshot> = {
        schemaVersion: 1,
        encode: (d) => JSON.stringify(d),
        decode: () => ({ invalidField: true } as unknown as TestCombatRecoverySnapshot),
        validate: (d): d is TestCombatRecoverySnapshot => {
          if (!d || typeof d !== 'object') return false;
          return Array.isArray((d as Record<string, unknown>).plazaRestorations);
        },
      };

      const store = new CombatRecoveryStore(storage, invalidRoundtripCodec);
      assert.throws(
        () => store.save({ plazaRestorations: ['alpha'], pendingConsequences: [] }),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'VALIDATION_FAILED');
          assert(err.message.includes('Decoded roundtrip domain data failed validation before write'));
          return true;
        }
      );

      assert.equal(storage.listShardKeys().length, 0);
    });

    it('rejects save when roundtrip decoded data is unequal to input domain data', () => {
      const mutatingDecodeCodec: RecoveryDomainCodec<TestCombatRecoverySnapshot> = {
        schemaVersion: 1,
        encode: (d) => JSON.stringify(d),
        decode: (raw) => {
          const parsed = JSON.parse(raw);
          return {
            ...parsed,
            plazaRestorations: [...parsed.plazaRestorations, 'unexpected_injected_player'],
          };
        },
        validate: (d): d is TestCombatRecoverySnapshot => {
          if (!d || typeof d !== 'object') return false;
          return Array.isArray((d as Record<string, unknown>).plazaRestorations);
        },
      };

      const store = new CombatRecoveryStore(storage, mutatingDecodeCodec);
      assert.throws(
        () => store.save({ plazaRestorations: ['alpha'], pendingConsequences: [] }),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'VALIDATION_FAILED');
          assert(err.message.includes('unequal to input domain data'));
          return true;
        }
      );

      assert.equal(storage.listShardKeys().length, 0);
    });

    it('rejects save when roundtrip re-encoding is non-canonical', () => {
      let encodeCallCount = 0;
      const nonCanonicalCodec: RecoveryDomainCodec<TestCombatRecoverySnapshot> = {
        schemaVersion: 1,
        encode: (d) => {
          encodeCallCount++;
          // First encode returns compact JSON, second re-encode returns pretty-printed JSON
          return encodeCallCount === 1 ? JSON.stringify(d) : JSON.stringify(d, null, 2);
        },
        decode: (raw) => JSON.parse(raw) as TestCombatRecoverySnapshot,
        validate: (d): d is TestCombatRecoverySnapshot => {
          if (!d || typeof d !== 'object') return false;
          return Array.isArray((d as Record<string, unknown>).plazaRestorations);
        },
      };

      const store = new CombatRecoveryStore(storage, nonCanonicalCodec);
      assert.throws(
        () => store.save({ plazaRestorations: ['alpha'], pendingConsequences: [] }),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'VALIDATION_FAILED');
          assert(err.message.includes('non-canonical'));
          return true;
        }
      );

      assert.equal(storage.listShardKeys().length, 0);
    });
  });

  // --------------------------------------------------------------------------
  // Suite 16: SafeInteger and NaN / Finite Field Enforcement
  // --------------------------------------------------------------------------
  describe('Suite 16: SafeInteger and NaN / Finite Field Enforcement', () => {
    it('rejects non-safe-integer or NaN maxEnvelopeBytes in constructor', () => {
      const invalidValues = [NaN, Infinity, -Infinity, -100, 0, 1.5, 30001, '28000' as unknown as number];
      for (const val of invalidValues) {
        assert.throws(
          () => new CombatRecoveryStore(storage, codec, { maxEnvelopeBytes: val }),
          (err: unknown) => {
            assert(err instanceof CombatRecoveryStoreError);
            assert.equal(err.code, 'INVALID_CONFIG');
            assert(err.message.includes('safe integer'));
            return true;
          },
          `Expected maxEnvelopeBytes ${val} to be rejected`
        );
      }
    });

    it('rejects non-safe-integer schemaVersion in createStrictDomainCodec', () => {
      const invalidVersions = [NaN, Infinity, -1, 0, 1.5];
      for (const ver of invalidVersions) {
        assert.throws(
          () =>
            createStrictDomainCodec({
              schemaVersion: ver,
              encode: JSON.stringify,
              decode: JSON.parse,
              validate: (d): d is any => d !== null,
            }),
          /INVALID_CONFIG/,
          `Expected schemaVersion ${ver} to be rejected`
        );
      }
    });

    it('rejects non-safe-integer or NaN expectedSequence in save()', () => {
      const store = new CombatRecoveryStore(storage, codec);
      const invalidSeqValues = [NaN, Infinity, -1, 1.5];
      for (const val of invalidSeqValues) {
        assert.throws(
          () => store.save({ plazaRestorations: ['alpha'], pendingConsequences: [] }, val),
          (err: unknown) => {
            assert(err instanceof CombatRecoveryStoreError);
            assert.equal(err.code, 'CONCURRENCY_CONFLICT');
            return true;
          },
          `Expected expectedSequence ${val} to be rejected`
        );
      }
    });

    it('fails closed when root record contains non-safe-integer sequenceNumber on load()', () => {
      const store = new CombatRecoveryStore(storage, codec);
      store.save({ plazaRestorations: ['alpha'], pendingConsequences: [] });

      const rawRoot = storage.loadShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`)!;
      const rootObj = JSON.parse(rawRoot);
      rootObj.sequenceNumber = 1.5; // invalid non-integer
      const rootBody = {
        rootVersion: rootObj.rootVersion,
        activeSlot: rootObj.activeSlot,
        sequenceNumber: rootObj.sequenceNumber,
        slotChecksum: rootObj.slotChecksum,
        publishedAt: rootObj.publishedAt,
      };
      rootObj.checksum = computeRecoveryChecksum(JSON.stringify(rootBody));
      storage.saveShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`, JSON.stringify(rootObj));

      const freshStore = new CombatRecoveryStore(storage, codec);
      assert.throws(
        () => freshStore.load(),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'CORRUPT_ROOT');
          assert(err.message.includes('Invalid sequenceNumber in root record'));
          return true;
        }
      );
    });
  });

  // --------------------------------------------------------------------------
  // Suite 17: Load Limits & Oversize Shard Enforcement (Root & Slot)
  // --------------------------------------------------------------------------
  describe('Suite 17: Load Limits & Oversize Shard Enforcement (Root & Slot)', () => {
    it('fails closed when raw root shard exceeds MAX_ROOT_BYTES on load()', () => {
      // Create root record padded with extra whitespace to exceed MAX_ROOT_BYTES (2048)
      const hugePadding = ' '.repeat(MAX_ROOT_BYTES + 10);
      storage.saveShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`, '{"rootVersion":1}' + hugePadding);

      const store = new CombatRecoveryStore(storage, codec);
      assert.throws(
        () => store.load(),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'CORRUPT_ROOT');
          assert(err.message.includes('exceeds maximum allowed'));
          return true;
        }
      );
    });

    it('fails closed when active slot shard exceeds maxEnvelopeBytes on load()', () => {
      const store = new CombatRecoveryStore(storage, codec, { maxEnvelopeBytes: 500 });
      store.save({ plazaRestorations: ['tiny'], pendingConsequences: [] });

      // Pad slot 0 raw data on disk beyond 500 bytes and adjust root slotChecksum
      const hugeData = 'a'.repeat(600);
      storage.saveShard(`${DEFAULT_RECOVERY_NAMESPACE}:slot_0`, hugeData);

      const rawRoot = storage.loadShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`)!;
      const rootObj = JSON.parse(rawRoot);
      rootObj.slotChecksum = computeRecoveryChecksum(hugeData);
      const rootBody = {
        rootVersion: rootObj.rootVersion,
        activeSlot: rootObj.activeSlot,
        sequenceNumber: rootObj.sequenceNumber,
        slotChecksum: rootObj.slotChecksum,
        publishedAt: rootObj.publishedAt,
      };
      rootObj.checksum = computeRecoveryChecksum(JSON.stringify(rootBody));
      storage.saveShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`, JSON.stringify(rootObj));

      const freshStore = new CombatRecoveryStore(storage, codec, { maxEnvelopeBytes: 500 });
      assert.throws(
        () => freshStore.load(),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'OVERSIZE_ENVELOPE');
          assert(err.message.includes('exceeds maximum envelope limit'));
          return true;
        }
      );
    });
  });

  // --------------------------------------------------------------------------
  // Suite 18: Immutability of Returned Snapshots and Metadata (Deep Freeze)
  // --------------------------------------------------------------------------
  describe('Suite 18: Immutability of Returned Snapshots and Metadata (Deep Freeze)', () => {
    it('deeply freezes loaded state and protects against external mutation', () => {
      const store = new CombatRecoveryStore(storage, codec);
      store.save({ plazaRestorations: ['original_fighter'], pendingConsequences: [] });

      const loaded = store.load();
      assert.ok(loaded.state);
      assert.ok(Object.isFrozen(loaded));
      assert.ok(Object.isFrozen(loaded.state));
      assert.ok(Object.isFrozen(loaded.state.plazaRestorations));

      // In strict mode, modifying a frozen object throws TypeError
      assert.throws(() => {
        (loaded.state!.plazaRestorations as string[]).push('tampered_fighter');
      }, TypeError);

      assert.throws(() => {
        (loaded.state!.plazaRestorations as string[])[0] = 'tampered_fighter';
      }, TypeError);

      // Reloading from fresh store proves disk state was not corrupted
      const freshLoaded = store.load();
      assert.deepEqual(freshLoaded.state?.plazaRestorations, ['original_fighter']);
    });

    it('freezes returned metadata objects from save() and getMetadata()', () => {
      const store = new CombatRecoveryStore(storage, codec);
      const savedMeta = store.save({ plazaRestorations: ['fighter_1'], pendingConsequences: [] });
      assert.ok(Object.isFrozen(savedMeta));

      const getMeta = store.getMetadata();
      assert.ok(Object.isFrozen(getMeta));

      assert.throws(() => {
        (savedMeta as any).sequenceNumber = 999;
      }, TypeError);
    });
  });

  // --------------------------------------------------------------------------
  // Suite 19: Fatal Codec Validation Probe in Constructor (No Silent Catch)
  // --------------------------------------------------------------------------
  describe('Suite 19: Fatal Codec Validation Probe in Constructor (No Silent Catch)', () => {
    it('throws INVALID_CONFIG with cause when codec.validate(null) throws an error', () => {
      const throwingNullCodec: RecoveryDomainCodec<TestCombatRecoverySnapshot> = {
        schemaVersion: 1,
        encode: (d) => JSON.stringify(d),
        decode: (r) => JSON.parse(r) as TestCombatRecoverySnapshot,
        validate: (data: unknown): data is TestCombatRecoverySnapshot => {
          if (data === null) {
            throw new Error('Explosive null probe error');
          }
          return typeof data === 'object';
        },
      };

      assert.throws(
        () => new CombatRecoveryStore(storage, throwingNullCodec),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'INVALID_CONFIG');
          assert(err.message.includes('Codec validate probe threw fatal error on null'));
          return true;
        }
      );
    });

    it('throws INVALID_CONFIG with cause when codec.validate(undefined) throws an error', () => {
      const throwingUndefinedCodec: RecoveryDomainCodec<TestCombatRecoverySnapshot> = {
        schemaVersion: 1,
        encode: (d) => JSON.stringify(d),
        decode: (r) => JSON.parse(r) as TestCombatRecoverySnapshot,
        validate: (data: unknown): data is TestCombatRecoverySnapshot => {
          if (data === null) return false;
          if (data === undefined) {
            throw new Error('Explosive undefined probe error');
          }
          return typeof data === 'object';
        },
      };

      assert.throws(
        () => new CombatRecoveryStore(storage, throwingUndefinedCodec),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'INVALID_CONFIG');
          assert(err.message.includes('Codec validate probe threw fatal error on undefined'));
          return true;
        }
      );
    });
  });

  // --------------------------------------------------------------------------
  // Suite 20: Pre-Publication Root Identity Recheck Prevents Overwriting External Change
  // --------------------------------------------------------------------------
  describe('Suite 20: Pre-Publication Root Identity Recheck Prevents Overwriting External Change', () => {
    it('fails closed and avoids overwriting root when root identity changes during slot write', () => {
      const store = new CombatRecoveryStore(storage, codec);
      store.save({ plazaRestorations: ['fighter_1'], pendingConsequences: [] });
      assert.equal(store.getSequenceNumber(), 1);

      // Hook saveShard on slot 1: when slot 1 is saved, mutate root shard externally
      const originalSaveShard = storage.saveShard.bind(storage);
      storage.saveShard = (key: string, data: string) => {
        originalSaveShard(key, data);
        if (key.includes('slot_1')) {
          // Simulate concurrent process advancing root
          const concurrentRoot = {
            rootVersion: CURRENT_ROOT_VERSION,
            activeSlot: '1',
            sequenceNumber: 2,
            slotChecksum: computeRecoveryChecksum('external_concurrent_data'),
            publishedAt: Date.now(),
          };
          const checksum = computeRecoveryChecksum(JSON.stringify(concurrentRoot));
          originalSaveShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`, JSON.stringify({ ...concurrentRoot, checksum }));
        }
      };

      assert.throws(
        () => store.save({ plazaRestorations: ['fighter_1', 'fighter_2'], pendingConsequences: [] }),
        (err: unknown) => {
          assert(err instanceof CombatRecoveryStoreError);
          assert.equal(err.code, 'CONCURRENCY_CONFLICT');
          assert(err.message.includes('Storage root was modified externally'));
          return true;
        }
      );

      // The store is NOT fenced because it aborted before touching the root!
      assert.equal(store.isFenced(), false);

      // Verify the external root was NOT overwritten
      const rootAfter = JSON.parse(storage.loadShard(`${DEFAULT_RECOVERY_NAMESPACE}:root`)!);
      assert.equal(rootAfter.sequenceNumber, 2);
      assert.equal(rootAfter.slotChecksum, computeRecoveryChecksum('external_concurrent_data'));
    });
  });
});
