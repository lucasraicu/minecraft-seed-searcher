import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyEngine } from '../../src/core/engine.js';
import { utf8ByteLength } from '../../src/core/storage.js';
import { MockEscrowPort, MockInventoryPort, MockStoragePort, type MockItemStack } from './mock_ports.js';

describe('Storage & Sharding - Byte Budgets, Generation, Corruption & Durability', () => {
  it('splits accounts across multiple shards when exceeding byte budget', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();

    // Use a small maxShardBytes (e.g. 500 bytes) to force multi-shard partitioning
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, {
      maxShardBytes: 500,
    });
    engine.initialize();

    // Create 20 accounts with descriptive names
    for (let i = 0; i < 20; i++) {
      const acc = engine.getOrCreateAccount(`player_id_${i}`, `Player Number ${i} With Long Name`);
      acc.coins = i * 10;
      engine.getLedger().reserveDiamonds += i;
    }
    engine.commit();

    // Verify multiple account shards were created
    const shardKeys = storage.listShardKeys('econ_acc_');
    assert.ok(shardKeys.length > 1, `Expected > 1 shards, got ${shardKeys.length}`);

    // Verify each individual shard is <= 500 bytes
    for (const key of shardKeys) {
      const raw = storage.loadShard(key);
      assert.notEqual(raw, null);
      if (raw) {
        const bytes = utf8ByteLength(raw);
        assert.ok(
          bytes <= 500,
          `Shard ${key} size ${bytes} exceeds maxShardBytes 500`
        );
      }
    }

    // Verify all 20 accounts reload faithfully in a fresh engine
    const reloadEngine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, {
      maxShardBytes: 500,
    });
    const initRes = reloadEngine.initialize();
    assert.equal(initRes.ok, true);

    for (let i = 0; i < 20; i++) {
      const acc = reloadEngine.getAccount(`player_id_${i}`);
      assert.notEqual(acc, null);
      assert.equal(acc?.coins, i * 10);
    }
  });

  it('rejects corrupted JSON and enters read-only mode without wiping data', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    engine.getOrCreateAccount('saved_user', 'SavedUser');
    engine.commit();

    // Inject corruption into an account shard
    storage.saveShard('econ_acc_0', '{ broken json: [');

    const freshEngine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    const initRes = freshEngine.initialize();
    assert.equal(initRes.ok, false);
    if (!initRes.ok) {
      assert.equal(initRes.error.code, 'CORRUPTED_DATA');
    }

    const diag = freshEngine.getDiagnostics();
    assert.equal(diag.healthy, false);
    assert.ok(diag.warnings.some((w) => w.includes('DATA_CORRUPTION')));

    // Mutations must be refused in read-only / corrupted state
    const depRes = freshEngine.deposit('saved_user', 1);
    assert.equal(depRes.ok, false);
    if (!depRes.ok) {
      assert.equal(depRes.error.code, 'READ_ONLY_MODE');
    }

    // Crucial: storage shard is NOT wiped or overwritten
    assert.equal(storage.loadShard('econ_acc_0'), '{ broken json: [');
  });

  it('rejects unsupported future schema versions', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    // Overwrite meta shard with unsupported schemaVersion: 99
    const metaRaw = JSON.stringify({
      schemaVersion: 99,
      generation: 1,
      reserveDiamonds: 0,
      bankCommission: null,
      accountShardCount: 0,
      stallShardCount: 0,
      lotShardCount: 0,
      recoveryShardCount: 0,
      opShardCount: 0,
    });
    storage.saveShard('econ_meta', metaRaw);

    const freshEngine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    const initRes = freshEngine.initialize();
    assert.equal(initRes.ok, false);
    if (!initRes.ok) {
      assert.equal(initRes.error.code, 'CORRUPTED_DATA');
      assert.ok(initRes.error.message.includes('schema version 99'));
    }
  });

  it('tracks monotonic logical generation counter on commits', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    const gen0 = engine.getDiagnostics().currentGeneration;

    inventory.getOrCreateInventory('gen_user').diamonds = 5;
    engine.deposit('gen_user', 5);

    const gen1 = engine.getDiagnostics().currentGeneration;
    assert.ok(gen1 > gen0, `Expected gen1 (${gen1}) > gen0 (${gen0})`);

    engine.adminGiveCoins('admin', 'gen_user', 50, 'Bonus');
    const gen2 = engine.getDiagnostics().currentGeneration;
    assert.ok(gen2 > gen1, `Expected gen2 (${gen2}) > gen1 (${gen1})`);
  });
});
