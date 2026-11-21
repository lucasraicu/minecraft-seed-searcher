import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyEngine } from '../../src/core/engine.js';
import { computeChecksum, utf8ByteLength } from '../../src/core/storage.js';
import { MockEscrowPort, MockInventoryPort, MockStoragePort, type MockItemStack } from './mock_ports.js';

describe('EconomyEngine - Durability Repairs, Immutability & Fault Conservation', () => {
  it('sideeffect-then-throw: uncertain error yields blocked incident without whole-item duping', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    // Seller lists 10 golden apples
    engine.claimStall('seller_side', 'stall_side', 'SideEffect Shop', { dimension: 'overworld', x: 0, y: 0, z: 0 });
    const sInv = inventory.getOrCreateInventory('seller_side');
    sInv.items.push({ id: 'gapple_10', typeId: 'minecraft:golden_apple', amount: 10 });
    const listRes = engine.listLot('seller_side', 'stall_side', sInv.items[0], 50, 10);
    assert.equal(listRes.ok, true);
    const lotId = listRes.ok ? listRes.value.lotId : '';

    // Buyer deposits 10 diamonds (100 coins)
    inventory.getOrCreateInventory('buyer_side').diamonds = 10;
    engine.deposit('buyer_side', 10);

    // Inject sideeffect-then-throw: inventory adds items to player, then throws!
    inventory.sideeffectThenThrow = true;

    // Buyer attempts buy
    const buyRes = engine.buyLot('buyer_side', lotId);
    assert.equal(buyRes.ok, true);
    if (buyRes.ok) {
      assert.equal(buyRes.value.quarantined, true);
      assert.notEqual(buyRes.value.recoveryId, undefined);
    }

    // 1. Seller received coins
    assert.equal(engine.getAccount('seller_side')?.coins, 50);
    // 2. Buyer was debited
    assert.equal(engine.getAccount('buyer_side')?.coins, 50);

    // 3. Buyer has the items that were placed by the side effect
    const bInv = inventory.getOrCreateInventory('buyer_side');
    assert.equal(bInv.items.length, 1);
    assert.equal(bInv.items[0].amount, 10);

    // 4. Critical: recovery entry is BLOCKED!
    const recEntries = engine.getRecoveryEntries('buyer_side');
    assert.equal(recEntries.length, 1);
    assert.equal(recEntries[0].status, 'BLOCKED');

    // 5. Automatic claim MUST FAIL (cannot dupe the already delivered items!)
    inventory.sideeffectThenThrow = false;
    const claimRes = engine.claimRecoveryItem('buyer_side', recEntries[0].recoveryId);
    assert.equal(claimRes.ok, false);
    if (!claimRes.ok) {
      assert.equal(claimRes.error.code, 'QUARANTINE_ERROR');
    }

    // Still only 10 items in inventory (no dupes created)
    assert.equal(bInv.items[0].amount, 10);

    // Admin reviews incident, finds player already has items, and REJECTS (writes off)
    const reviewRes = engine.reviewRecoveryIncident('admin', recEntries[0].recoveryId, 'REJECT');
    assert.equal(reviewRes.ok, true);
    assert.equal(engine.getRecoveryEntries('buyer_side')[0].status, 'WRITTEN_OFF');

    // Total golden apples in world is strictly conserved at 10!
    let totalApples = 0;
    for (const inv of inventory.inventories.values()) {
      for (const it of inv.items) {
        if (it.typeId === 'minecraft:golden_apple') totalApples += it.amount;
      }
    }
    assert.equal(totalApples, 10);
  });

  it('partial add: escrows ONLY proven untouched remainder and conserves total quantity', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    // Seller lists 10 diamonds
    engine.claimStall('seller_part', 'stall_part', 'Partial Shop', { dimension: 'overworld', x: 0, y: 0, z: 0 });
    const sInv = inventory.getOrCreateInventory('seller_part');
    sInv.items.push({ id: 'gem_10', typeId: 'minecraft:diamond_block', amount: 10 });
    const listRes = engine.listLot('seller_part', 'stall_part', sInv.items[0], 200, 10);
    assert.equal(listRes.ok, true);
    const lotId = listRes.ok ? listRes.value.lotId : '';

    // Buyer deposits 20 diamonds (200 coins)
    inventory.getOrCreateInventory('buyer_part').diamonds = 20;
    engine.deposit('buyer_part', 20);

    // Limit buyer delivery to only 6 items (partial add)
    inventory.partialAddCount = 6;

    const buyRes = engine.buyLot('buyer_part', lotId);
    assert.equal(buyRes.ok, true);
    if (buyRes.ok) {
      assert.equal(buyRes.value.quarantined, true);
      assert.notEqual(buyRes.value.recoveryId, undefined);
    }

    // Buyer received 6 items in inventory
    const bInv = inventory.getOrCreateInventory('buyer_part');
    assert.equal(bInv.items.length, 1);
    assert.equal(bInv.items[0].amount, 6);

    // Recovery entry contains ONLY the 4 remainder items (NOT the entire 10!)
    const recEntries = engine.getRecoveryEntries('buyer_part');
    assert.equal(recEntries.length, 1);
    assert.equal(recEntries[0].status, 'PENDING');
    assert.equal(recEntries[0].count, 4);

    // Total count conserved: 6 delivered + 4 remainder = 10
    const escrowItem = escrow.peek(recEntries[0].escrowSlotKey);
    assert.notEqual(escrowItem, undefined);
    assert.equal(escrowItem?.amount, 4);

    // Now clear partial limit and claim the remainder
    inventory.partialAddCount = undefined;
    const claimRes = engine.claimRecoveryItem('buyer_part', recEntries[0].recoveryId);
    assert.equal(claimRes.ok, true);

    // Buyer now has all 10 items (6 + 4)
    assert.equal(bInv.items.length, 2);
    assert.equal(bInv.items[0].amount + bInv.items[1].amount, 10);
  });

  it('fails storage at EACH generation boundary and reloads safely with complete referenced integrity', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();

    // Baseline setup: initial engine with state
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { maxShardBytes: 300 });
    engine.initialize();

    engine.getOrCreateAccount('user_a', 'User A');
    engine.getOrCreateAccount('user_b', 'User B');
    inventory.getOrCreateInventory('user_a').diamonds = 10;
    engine.deposit('user_a', 10);

    const baselineGen = engine.getDiagnostics().currentGeneration;
    const baselineDiag = engine.getDiagnostics();
    assert.equal(baselineDiag.healthy, true);
    assert.equal(baselineDiag.totalCoins, 100);
    assert.equal(baselineDiag.reserveDiamonds, 10);

    // Count how many saveShard calls occur during a mutation commit
    let saveCount = 0;
    const countingStorage = new MockStoragePort();
    for (const [k, v] of storage.shards.entries()) {
      countingStorage.saveShard(k, v);
    }
    countingStorage.saveShard = function (k, v) {
      saveCount++;
      storage.shards.set(k, v);
    };

    // Now test failing storage at EACH boundary: 1st save, 2nd save, ..., final meta save
    // Each failure must leave the previous generation snapshot intact!
    for (let failBoundary = 1; failBoundary <= 8; failBoundary++) {
      const boundaryStorage = new MockStoragePort();
      for (const [k, v] of storage.shards.entries()) {
        boundaryStorage.saveShard(k, v);
      }

      let currentSave = 0;
      const originalSave = boundaryStorage.saveShard.bind(boundaryStorage);
      boundaryStorage.saveShard = function (k, v) {
        currentSave++;
        if (currentSave === failBoundary) {
          throw new Error(`Injected boundary failure at save #${failBoundary} for key ${k}`);
        }
        originalSave(k, v);
      };

      const faultEngine = new EconomyEngine<MockItemStack>(boundaryStorage, escrow, inventory, { maxShardBytes: 300 });
      const initRes = faultEngine.initialize();
      assert.equal(initRes.ok, true);

      // Attempt deposit that triggers storage write
      inventory.getOrCreateInventory('user_b').diamonds = 5;
      const depRes = faultEngine.deposit('user_b', 5);

      // Mutation must fail because storage failed at generation boundary
      assert.equal(depRes.ok, false);
      assert.equal(faultEngine.isFrozen(), true);

      // Reload fresh engine from storage
      boundaryStorage.saveShard = originalSave; // restore storage
      const reloadEngine = new EconomyEngine<MockItemStack>(boundaryStorage, escrow, inventory, { maxShardBytes: 300 });
      const reloadInit = reloadEngine.initialize();

      // Fresh reload must succeed and recover the exact prior generation snapshot cleanly!
      assert.equal(reloadInit.ok, true);
      const reloadedDiag = reloadEngine.getDiagnostics();
      assert.equal(reloadedDiag.healthy, true);
      assert.equal(reloadedDiag.invariantHolds, true);
      assert.equal(reloadedDiag.currentGeneration, baselineGen);
      assert.equal(reloadedDiag.totalCoins, 100);
      assert.equal(reloadedDiag.reserveDiamonds, 10);
      assert.equal(reloadEngine.getAccount('user_a')?.coins, 100);
    }
  });

  it('interrupted intent prevents reissue and startup fences unresolved operations', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    engine.getOrCreateAccount('crash_user', 'Crash User');

    // Simulate an interrupted operation intent left in storage with status PENDING
    const metaRaw = storage.loadShard('econ_meta');
    assert.notEqual(metaRaw, null);
    const meta = JSON.parse(metaRaw!);

    const opKey = meta.shards.find((s: any) => s.key.startsWith('econ_op_'))?.key;
    assert.notEqual(opKey, undefined);

    const pendingOp = {
      opId: 'op_interrupted_9999',
      type: 'BUY',
      status: 'PENDING',
      initiatorAccountId: 'crash_user',
      timestamp: Date.now(),
      details: { lotId: 'lot_interrupted' },
      affectedAccounts: ['crash_user'],
      beforeRevisions: { crash_user: 1 },
      afterRevisions: { crash_user: 2 },
      generation: meta.generation,
    };

    const existingOps = JSON.parse(storage.loadShard(opKey!) || '[]');
    existingOps.push(pendingOp);
    const updatedRaw = JSON.stringify(existingOps);
    storage.saveShard(opKey!, updatedRaw);
    const opDescriptor = meta.shards.find((s: any) => s.key === opKey);
    opDescriptor.checksum = computeChecksum(updatedRaw);
    opDescriptor.byteLength = utf8ByteLength(updatedRaw);
    meta.metaChecksum = computeChecksum(JSON.stringify(meta.shards));
    storage.saveShard('econ_meta', JSON.stringify(meta));

    // Reload with a fresh engine (simulating server reboot after crash)
    const freshEngine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    const initRes = freshEngine.initialize();
    assert.equal(initRes.ok, true);

    // Startup must detect and fence the interrupted operation
    const audit = freshEngine.getAuditLog(10);
    const fenced = audit.find((o) => o.opId === 'op_interrupted_9999');
    assert.notEqual(fenced, undefined);
    assert.equal(fenced?.status, 'QUARANTINED');
    assert.ok(fenced?.failureReason?.includes('INTERRUPTED_AT_STARTUP'));

    // Diagnostics reports the fenced operation
    const diag = freshEngine.getDiagnostics();
    assert.ok(diag.warnings.some((w) => w.includes('INTERRUPTED_OPERATIONS_FENCED')));
  });

  it('stock-full abandon/recovery safely assigns unsold lots to owner recovery and serializes with buy', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    // Merchant Bob claims a stall
    engine.claimStall('bob', 'stall_bob', 'Bob Emporium', { dimension: 'overworld', x: 50, y: 64, z: 50 });

    // Bob lists 3 distinct lots with different items
    const bobInv = inventory.getOrCreateInventory('bob');
    bobInv.items.push(
      { id: 'sword_1', typeId: 'minecraft:diamond_sword', amount: 1 },
      { id: 'shield_1', typeId: 'minecraft:shield', amount: 1 },
      { id: 'arrow_64', typeId: 'minecraft:arrow', amount: 64 }
    );

    const list1 = engine.listLot('bob', 'stall_bob', bobInv.items[0], 100, 1);
    const list2 = engine.listLot('bob', 'stall_bob', bobInv.items[0], 50, 1);
    const list3 = engine.listLot('bob', 'stall_bob', bobInv.items[0], 10, 64);

    assert.equal(list1.ok, true);
    assert.equal(list2.ok, true);
    assert.equal(list3.ok, true);

    // Bob abandons the stall with all 3 active lots
    const abandonRes = engine.abandonStall('bob', 'stall_bob');
    assert.equal(abandonRes.ok, true);

    // Stall is cleanly removed from world
    assert.equal(engine.getLedger().stalls.has('stall_bob'), false);

    // All 3 lots safely moved to owner recovery
    const bobRecoveries = engine.getRecoveryEntries('bob');
    assert.equal(bobRecoveries.length, 3);
    for (const rec of bobRecoveries) {
      assert.equal(rec.status, 'PENDING');
      assert.equal(rec.ownerAccountId, 'bob');
      assert.equal(rec.reason, 'STALL_ABANDONED');
    }

    // Bob can safely claim all items back into inventory
    for (const rec of bobRecoveries) {
      const claimRes = engine.claimRecoveryItem('bob', rec.recoveryId);
      assert.equal(claimRes.ok, true);
    }

    // Bob now has all 3 items back with full fidelity!
    assert.equal(bobInv.items.length, 3);
    assert.ok(bobInv.items.some((i) => i.typeId === 'minecraft:diamond_sword'));
    assert.ok(bobInv.items.some((i) => i.typeId === 'minecraft:shield'));
    assert.ok(bobInv.items.some((i) => i.typeId === 'minecraft:arrow' && i.amount === 64));

    // A buyer attempting to buy an abandoned lot gets LOT_NOT_ACTIVE
    inventory.getOrCreateInventory('buyer_late').diamonds = 20;
    engine.deposit('buyer_late', 20);
    const lateBuy = engine.buyLot('buyer_late', list1.ok ? list1.value.lotId : '');
    assert.equal(lateBuy.ok, false);
    if (!lateBuy.ok) {
      assert.equal(lateBuy.error.code, 'LOT_NOT_ACTIVE');
    }
  });

  it('enforces bounded recovery capacity guards', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();

    // Engine with tight per-account recovery cap of 2
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, {
      maxRecoveriesPerAccount: 2,
    });
    engine.initialize();

    engine.claimStall('trader_cap', 'stall_cap', 'Cap Stall', { dimension: 'overworld', x: 0, y: 0, z: 0 });
    const inv = inventory.getOrCreateInventory('trader_cap');
    inv.items.push(
      { id: 'item_1', typeId: 'minecraft:apple', amount: 1 },
      { id: 'item_2', typeId: 'minecraft:bread', amount: 1 },
      { id: 'item_3', typeId: 'minecraft:cookie', amount: 1 }
    );

    engine.listLot('trader_cap', 'stall_cap', inv.items[0], 10, 1);
    engine.listLot('trader_cap', 'stall_cap', inv.items[0], 10, 1);
    engine.listLot('trader_cap', 'stall_cap', inv.items[0], 10, 1);

    // Stall has 3 active lots, but maxRecoveriesPerAccount is 2 -> abandon must be rejected
    const badAbandon = engine.abandonStall('trader_cap', 'stall_cap');
    assert.equal(badAbandon.ok, false);
    if (!badAbandon.ok) {
      assert.equal(badAbandon.error.code, 'QUARANTINE_ERROR');
      assert.ok(badAbandon.error.message.includes('recovery capacity'));
    }
  });
});
