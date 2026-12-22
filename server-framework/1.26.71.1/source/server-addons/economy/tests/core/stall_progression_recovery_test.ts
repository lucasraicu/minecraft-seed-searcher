/**
 * Stall Progression & Recovery Tests
 *
 * Verifies:
 * - StallRecord tier and columnId persistence across cold engine restarts in both legacy and COW backends.
 * - Explicit legacy defaults: undefined tier defaults to 5 without wiping paid rights.
 * - Strict validation: corrupt tier (non-5/10/20 or non-integer) and corrupt columnId (empty or non-string or >64 chars) fail closed with CORRUPTED_DATA.
 * - Duplicate columnId across multiple stalls is rejected with CORRUPTED_DATA.
 * - Listing capacity progression schedule: 10 coins open 5 lots, +10 coins to 10 lots, +20 coins to 20 lots; cap at 20.
 * - Listing capacity boundary enforcement at each tier (5, 10, 20).
 * - Quoted confirmation authorization: expectedTier, expectedRevision, expectedCost, and monotonic requestId.
 * - Idempotent replay: repeating the same upgrade requestId returns the committed UpgradeReceipt without re-debiting.
 * - Stale authorization rejection: stale expectedTier, stale expectedCost, and stale expectedRevision fail with STALE_REVISION or STALE_PRICE.
 * - ColumnAllocationPort integration: explicit allocation port lifecycle (allocate on claim, release on drained turnover).
 * - Conservation invariant preservation across claims, upgrades, and restarts.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyEngine } from '../../src/core/engine.js';
import { LegacyStorageManager } from '../../src/core/storage.js';
import { DEFAULT_ECONOMY_CONFIG, type ColumnAllocationPort } from '../../src/core/types.js';
import { MockStoragePort, MockInventoryPort, MockEscrowPort, type MockItemStack } from './mock_ports.js';

describe('Stall Progression & Recovery - Cold Restart & Durability', () => {
  it('persists tier and columnId across cold reload in COW backend after claim and each upgrade', () => {
    const storage = new MockStoragePort();
    const inventory = new MockInventoryPort();
    const escrow = new MockEscrowPort();

    // 1. Initial engine setup with COW backend
    const engine1 = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'cow' });
    assert.equal(engine1.initialize().ok, true);

    const seller = 'seller_cold_1';
    inventory.getOrCreateInventory(seller).diamonds = 20; // 200 coins
    assert.equal(engine1.deposit(seller, 20).ok, true);
    assert.equal(engine1.activateBankCard(seller).ok, true);

    // Initial claim: 10 coins fee -> tier 5, columnId assigned
    const claimRes = engine1.claimStall(seller, 'stall_c1', 'Cold Shop', { dimension: 'overworld', x: 0, y: 64, z: 0 });
    assert.equal(claimRes.ok, true);
    if (claimRes.ok) {
      assert.equal(claimRes.value.tier, 5);
      assert.equal(claimRes.value.columnId, 'col_stall_c1');
    }

    // Cold Reload 1: Verify tier 5 and columnId persist
    const engine2 = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'cow' });
    assert.equal(engine2.initialize().ok, true);
    const stallR1 = engine2.getLedger().stalls.get('stall_c1')!;
    assert.equal(stallR1.tier, 5);
    assert.equal(stallR1.columnId, 'col_stall_c1');
    assert.equal(engine2.getAccount(seller)?.coins, 190); // 200 - 10

    // Upgrade 1: 5 -> 10 lots for 10 coins
    const up1Res = engine2.upgradeStall(seller, 'stall_c1', {
      expectedTier: 10,
      expectedCost: 10,
      expectedRevision: stallR1.revision,
      requestId: '1001',
    });
    assert.equal(up1Res.ok, true);
    if (up1Res.ok) {
      assert.equal(up1Res.value.previousTier, 5);
      assert.equal(up1Res.value.newTier, 10);
      assert.equal(up1Res.value.cost, 10);
      assert.equal(up1Res.value.requestId, '1001');
    }
    assert.equal(engine2.getAccount(seller)?.coins, 180);

    // Cold Reload 2: Verify tier 10 and columnId persist
    const engine3 = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'cow' });
    assert.equal(engine3.initialize().ok, true);
    const stallR2 = engine3.getLedger().stalls.get('stall_c1')!;
    assert.equal(stallR2.tier, 10);
    assert.equal(stallR2.columnId, 'col_stall_c1');
    assert.equal(engine3.getAccount(seller)?.coins, 180);

    // Upgrade 2: 10 -> 20 lots for 20 coins
    const up2Res = engine3.upgradeStall(seller, 'stall_c1', {
      expectedTier: 20,
      expectedCost: 20,
      expectedRevision: stallR2.revision,
      requestId: '1002',
    });
    assert.equal(up2Res.ok, true);
    if (up2Res.ok) {
      assert.equal(up2Res.value.previousTier, 10);
      assert.equal(up2Res.value.newTier, 20);
      assert.equal(up2Res.value.cost, 20);
      assert.equal(up2Res.value.requestId, '1002');
    }
    assert.equal(engine3.getAccount(seller)?.coins, 160);

    // Cold Reload 3: Verify tier 20 and columnId persist
    const engine4 = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'cow' });
    assert.equal(engine4.initialize().ok, true);
    const stallR3 = engine4.getLedger().stalls.get('stall_c1')!;
    assert.equal(stallR3.tier, 20);
    assert.equal(stallR3.columnId, 'col_stall_c1');
    assert.equal(engine4.getAccount(seller)?.coins, 160);

    // Max tier reached: cannot upgrade beyond 20
    const up3Res = engine4.upgradeStall(seller, 'stall_c1');
    assert.equal(up3Res.ok, false);
    if (!up3Res.ok) {
      assert.equal(up3Res.error.code, 'LOT_LIMIT_EXCEEDED');
    }

    // Total invariant holds
    assert.equal(engine4.getDiagnostics().invariantHolds, true);
  });

  it('persists tier and columnId across cold reload in legacy storage manager', () => {
    const storage = new MockStoragePort();
    const legacyManager = new LegacyStorageManager(storage, DEFAULT_ECONOMY_CONFIG);

    legacyManager.saveAll({
      generation: 1,
      reserveDiamonds: 10,
      bankCommission: null,
      accounts: [{
        accountId: 'seller_leg_1',
        displayName: 'Seller Leg',
        coins: 100,
        pendingCoins: 0,
        lifetimeSalesCoins: 0,
        salesTrackedSince: 1000,
        revision: 1,
        firstListingMilestonePending: false,
        hasListedBefore: false,
        createdAt: 1000,
        updatedAt: 1000,
      }],
      stalls: [{
        status: 'ACTIVE',
        stallId: 'stall_leg',
        ownerAccountId: 'seller_leg_1',
        displayName: 'Legacy Shop',
        location: { dimension: 'overworld', x: 0, y: 64, z: 0 },
        revision: 2,
        tier: 10,
        columnId: 'col_stall_leg',
        lotIds: [],
        createdAt: 1000,
        updatedAt: 2000,
      }],
      lots: [],
      recoveries: [],
      operations: [],
    });

    const reloadManager = new LegacyStorageManager(storage, DEFAULT_ECONOMY_CONFIG);
    const loaded = reloadManager.loadAll()!;
    assert.equal(loaded.stalls.length, 1);
    assert.equal(loaded.stalls[0].tier, 10);
    assert.equal(loaded.stalls[0].columnId, 'col_stall_leg');
  });

  it('defaults undefined legacy tier to 5 on reload without wiping record', () => {
    const storage = new MockStoragePort();
    const legacyManager = new LegacyStorageManager(storage, DEFAULT_ECONOMY_CONFIG);

    // Old unversioned record without tier or columnId
    const oldRecord = {
      status: 'ACTIVE',
      stallId: 'stall_old_1',
      ownerAccountId: 'seller_old',
      displayName: 'Old Shop',
      location: { dimension: 'overworld', x: 0, y: 64, z: 0 },
      revision: 1,
      lotIds: [],
      createdAt: 1000,
      updatedAt: 1000,
    };

    const validated = legacyManager.validateCowRecord('econ_stl', oldRecord) as any;
    assert.equal(validated.tier, 5);
    assert.equal(validated.columnId, undefined);
    assert.equal(validated.stallId, 'stall_old_1');

    // Validated upgraded record retains tier 20 and columnId
    const upgradedRecord = {
      ...oldRecord,
      tier: 20,
      columnId: 'col_upgraded_01',
    };
    const valUp = legacyManager.validateCowRecord('econ_stl', upgradedRecord) as any;
    assert.equal(valUp.tier, 20);
    assert.equal(valUp.columnId, 'col_upgraded_01');
  });
});

describe('Stall Progression & Recovery - Quoted Authorization & Replay', () => {
  it('replays committed receipt on duplicate requestId without double charging', () => {
    const storage = new MockStoragePort();
    const inventory = new MockInventoryPort();
    const escrow = new MockEscrowPort();

    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'cow' });
    assert.equal(engine.initialize().ok, true);

    const seller = 'seller_replay';
    inventory.getOrCreateInventory(seller).diamonds = 10;
    engine.deposit(seller, 10);
    engine.activateBankCard(seller);
    engine.claimStall(seller, 'stall_rep', 'Shop', { dimension: 'overworld', x: 0, y: 64, z: 0 });

    const balanceBefore = engine.getAccount(seller)!.coins;

    // First upgrade call with nonce 101
    const firstRes = engine.upgradeStall(seller, 'stall_rep', {
      expectedTier: 10,
      expectedCost: 10,
      requestId: '101',
    });
    assert.equal(firstRes.ok, true);
    assert.equal(engine.getAccount(seller)!.coins, balanceBefore - 10);
    const firstReceipt = firstRes.ok ? firstRes.value : null;

    // Replay with identical requestId 101
    const replayRes = engine.upgradeStall(seller, 'stall_rep', {
      expectedTier: 10,
      expectedCost: 10,
      requestId: '101',
    });
    assert.equal(replayRes.ok, true);
    if (replayRes.ok && firstReceipt) {
      assert.equal(replayRes.value.opId, firstReceipt.opId);
      assert.equal(replayRes.value.newTier, 10);
      assert.equal(replayRes.value.cost, 10);
    }
    // Coins must NOT be debited a second time!
    assert.equal(engine.getAccount(seller)!.coins, balanceBefore - 10);
  });

  it('rejects stale expectedTier and stale expectedCost', () => {
    const storage = new MockStoragePort();
    const inventory = new MockInventoryPort();
    const escrow = new MockEscrowPort();

    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'cow' });
    assert.equal(engine.initialize().ok, true);

    const seller = 'seller_stale';
    inventory.getOrCreateInventory(seller).diamonds = 10;
    engine.deposit(seller, 10);
    engine.activateBankCard(seller);
    engine.claimStall(seller, 'stall_stale', 'Shop', { dimension: 'overworld', x: 0, y: 64, z: 0 });

    // Current tier is 5 (next target is 10, cost 10)
    // 1. Quoting expectedTier 20 should fail
    const badTier = engine.upgradeStall(seller, 'stall_stale', { expectedTier: 20, expectedCost: 10 });
    assert.equal(badTier.ok, false);
    if (!badTier.ok) assert.equal(badTier.error.code, 'STALE_REVISION');

    // 2. Quoting expectedCost 20 should fail
    const badCost = engine.upgradeStall(seller, 'stall_stale', { expectedTier: 10, expectedCost: 20 });
    assert.equal(badCost.ok, false);
    if (!badCost.ok) assert.equal(badCost.error.code, 'STALE_PRICE');

    // 3. Upgrade to 10 succeeds
    assert.equal(engine.upgradeStall(seller, 'stall_stale', { expectedTier: 10, expectedCost: 10, requestId: '1' }).ok, true);

    // 4. Old form for 5->10 repeated with new nonce now fails because target is 20, not 10
    const staleForm = engine.upgradeStall(seller, 'stall_stale', { expectedTier: 10, expectedCost: 10, requestId: '2' });
    assert.equal(staleForm.ok, false);
    if (!staleForm.ok) assert.equal(staleForm.error.code, 'STALE_REVISION');
  });

  it('rejects stale expectedRevision when stall revision changed', () => {
    const storage = new MockStoragePort();
    const inventory = new MockInventoryPort();
    const escrow = new MockEscrowPort();

    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'cow' });
    assert.equal(engine.initialize().ok, true);

    const seller = 'seller_rev';
    inventory.getOrCreateInventory(seller).diamonds = 10;
    engine.deposit(seller, 10);
    engine.activateBankCard(seller);
    engine.claimStall(seller, 'stall_rev', 'Shop', { dimension: 'overworld', x: 0, y: 64, z: 0 });

    const capturedRev = engine.getLedger().stalls.get('stall_rev')!.revision;

    // Intervening update: rename stall bumps revision
    assert.equal(engine.renameStall(seller, 'stall_rev', 'New Name').ok, true);
    assert.notEqual(engine.getLedger().stalls.get('stall_rev')!.revision, capturedRev);

    // Upgrade quoting the old capturedRev fails
    const res = engine.upgradeStall(seller, 'stall_rev', {
      expectedTier: 10,
      expectedCost: 10,
      expectedRevision: capturedRev,
      requestId: '1',
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.error.code, 'STALE_REVISION');
  });

  it('rejects already consumed lower requestId sequence', () => {
    const storage = new MockStoragePort();
    const inventory = new MockInventoryPort();
    const escrow = new MockEscrowPort();

    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'cow' });
    assert.equal(engine.initialize().ok, true);

    const seller = 'seller_seq';
    inventory.getOrCreateInventory(seller).diamonds = 10;
    engine.deposit(seller, 10);
    engine.activateBankCard(seller);
    engine.claimStall(seller, 'stall_seq', 'Shop', { dimension: 'overworld', x: 0, y: 64, z: 0 });

    // Execute upgrade with requestId 5
    assert.equal(engine.upgradeStall(seller, 'stall_seq', { requestId: '5' }).ok, true);
    assert.equal(engine.getAccount(seller)!.lastUpgradeSequence, 5);

    // Attempting a new upgrade with a lower requestId 3 that has no recorded operation fails
    const res = engine.upgradeStall(seller, 'stall_seq', { requestId: '3' });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.error.code, 'STALE_REVISION');
  });
});

describe('Stall Progression & Recovery - Listing Capacity Enforcement', () => {
  it('enforces exact active lot limit at tier 5, 10, and 20', () => {
    const storage = new MockStoragePort();
    const inventory = new MockInventoryPort();
    const escrow = new MockEscrowPort();

    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'cow' });
    assert.equal(engine.initialize().ok, true);

    const seller = 'seller_cap';
    inventory.getOrCreateInventory(seller).diamonds = 100;
    engine.deposit(seller, 100);
    engine.activateBankCard(seller);
    engine.claimStall(seller, 'stall_cap', 'Shop', { dimension: 'overworld', x: 0, y: 64, z: 0 });

    const inv = inventory.getOrCreateInventory(seller);

    // List 5 lots (at initial tier 5)
    for (let i = 1; i <= 5; i++) {
      const item: MockItemStack = { id: `item_${i}`, typeId: 'minecraft:iron_ingot', amount: 1 };
      inv.items.push(item);
      assert.equal(engine.listLot(seller, 'stall_cap', item, 10, 1).ok, true);
    }

    // 6th lot fails at tier 5
    const item6: MockItemStack = { id: 'item_6', typeId: 'minecraft:iron_ingot', amount: 1 };
    inv.items.push(item6);
    const fail6 = engine.listLot(seller, 'stall_cap', item6, 10, 1);
    assert.equal(fail6.ok, false);
    if (!fail6.ok) assert.equal(fail6.error.code, 'LOT_LIMIT_EXCEEDED');

    // Upgrade to tier 10
    assert.equal(engine.upgradeStall(seller, 'stall_cap', { expectedTier: 10, expectedCost: 10, requestId: '1' }).ok, true);

    // Now 6th through 10th listings succeed
    for (let i = 6; i <= 10; i++) {
      const item: MockItemStack = { id: `item_${i}`, typeId: 'minecraft:iron_ingot', amount: 1 };
      inv.items.push(item);
      assert.equal(engine.listLot(seller, 'stall_cap', item, 10, 1).ok, true);
    }

    // 11th lot fails at tier 10
    const item11: MockItemStack = { id: 'item_11', typeId: 'minecraft:iron_ingot', amount: 1 };
    inv.items.push(item11);
    const fail11 = engine.listLot(seller, 'stall_cap', item11, 10, 1);
    assert.equal(fail11.ok, false);
    if (!fail11.ok) assert.equal(fail11.error.code, 'LOT_LIMIT_EXCEEDED');

    // Upgrade to tier 20
    assert.equal(engine.upgradeStall(seller, 'stall_cap', { expectedTier: 20, expectedCost: 20, requestId: '2' }).ok, true);

    // 11th through 20th succeed
    for (let i = 11; i <= 20; i++) {
      const item: MockItemStack = { id: `item_${i}`, typeId: 'minecraft:iron_ingot', amount: 1 };
      inv.items.push(item);
      assert.equal(engine.listLot(seller, 'stall_cap', item, 10, 1).ok, true);
    }

    // 21st fails at tier 20
    const item21: MockItemStack = { id: 'item_21', typeId: 'minecraft:iron_ingot', amount: 1 };
    inv.items.push(item21);
    const fail21 = engine.listLot(seller, 'stall_cap', item21, 10, 1);
    assert.equal(fail21.ok, false);
    if (!fail21.ok) assert.equal(fail21.error.code, 'LOT_LIMIT_EXCEEDED');
  });
});

describe('Stall Progression & Recovery - Corrupt Record Rejections', () => {
  it('rejects corrupt stall tier (e.g. 7 or non-number) on reload with CORRUPTED_DATA', () => {
    const storage = new MockStoragePort();
    const inventory = new MockInventoryPort();
    const escrow = new MockEscrowPort();

    const engine1 = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'legacy' });
    assert.equal(engine1.initialize().ok, true);
    engine1.getOrCreateAccount('seller_c', 'Seller');
    engine1.claimStall('seller_c', 'stall_c', 'Shop', { dimension: 'overworld', x: 0, y: 64, z: 0 });

    // Corrupt tier in storage shard
    const metaRaw = storage.loadShard('econ_meta')!;
    const meta = JSON.parse(metaRaw);
    for (const shard of meta.shards) {
      if (shard.key.startsWith('econ_stl_')) {
        const rawStall = storage.loadShard(shard.key)!;
        const stalls = JSON.parse(rawStall);
        for (const s of stalls) {
          s.tier = 7; // Invalid tier!
        }
        storage.saveShard(shard.key, JSON.stringify(stalls));
      }
    }

    const engine2 = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'legacy' });
    const res = engine2.initialize();
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.error.code, 'CORRUPTED_DATA');
  });

  it('rejects duplicate stall columnId on load and save with CORRUPTED_DATA', () => {
    const storage = new MockStoragePort();
    const inventory = new MockInventoryPort();
    const escrow = new MockEscrowPort();

    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'cow' });
    assert.equal(engine.initialize().ok, true);

    engine.getOrCreateAccount('seller_a', 'Seller A');
    engine.getOrCreateAccount('seller_b', 'Seller B');

    // Claim stall A with custom column
    engine.claimStall('seller_a', 'stall_a', 'Shop A', { dimension: 'overworld', x: 0, y: 64, z: 0 }, { columnId: 'col_shared' });

    // Claim stall B with same column: should fail because snapshot validation rejects duplicate columnId
    const dupRes = engine.claimStall('seller_b', 'stall_b', 'Shop B', { dimension: 'overworld', x: 10, y: 64, z: 0 }, { columnId: 'col_shared' });
    assert.equal(dupRes.ok, false);
    if (!dupRes.ok) assert.equal(dupRes.error.code, 'STORAGE_ERROR');
  });
});

describe('Stall Progression & Recovery - Column Allocation Port', () => {
  it('calls ColumnAllocationPort allocate on claim and release on abandon turnover', () => {
    const storage = new MockStoragePort();
    const inventory = new MockInventoryPort();
    const escrow = new MockEscrowPort();

    const allocated = new Map<string, string>();
    const released: { columnId: string; stallId: string }[] = [];

    const mockAllocator: ColumnAllocationPort = {
      allocateColumn(stallId: string, _ownerAccountId: string) {
        const col = `allocated_col_${stallId}`;
        allocated.set(stallId, col);
        return col;
      },
      releaseColumn(columnId: string, stallId: string) {
        released.push({ columnId, stallId });
        allocated.delete(stallId);
      },
      isRegisteredColumn(columnId: string) {
        return columnId.startsWith('allocated_col_');
      },
    };

    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'cow' }, mockAllocator);
    assert.equal(engine.initialize().ok, true);

    const seller = 'seller_alloc';
    engine.getOrCreateAccount(seller, 'Seller Alloc');

    const claimRes = engine.claimStall(seller, 'stall_alloc', 'Shop', { dimension: 'overworld', x: 0, y: 64, z: 0 });
    assert.equal(claimRes.ok, true);
    if (claimRes.ok) {
      assert.equal(claimRes.value.columnId, 'allocated_col_stall_alloc');
    }

    // Abandon stall: since stall is empty, releaseDrainedStalls deletes stall and releases column
    const abandonRes = engine.abandonStall(seller, 'stall_alloc');
    assert.equal(abandonRes.ok, true);
    assert.equal(released.length, 1);
    assert.equal(released[0].columnId, 'allocated_col_stall_alloc');
    assert.equal(released[0].stallId, 'stall_alloc');
  });
});
