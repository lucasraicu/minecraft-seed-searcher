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
    assert.equal(engine.getAccount('seller_side')?.pendingCoins, 50);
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
      assert.equal(claimRes.error.code, 'READ_ONLY_MODE');
    }

    // Still only 10 items in inventory (no dupes created)
    assert.equal(bInv.items[0].amount, 10);

    // Admin reviews incident, finds player already has items, and REJECTS (writes off)
    assert.ok(engine.reconcileFencedOperation('admin', recEntries[0].opId, 'RESOLVE', 'Test inventory inspection confirms delivery; no recreation').ok);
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
    assert.equal(engine.getLedger().stalls.get('stall_bob')?.status, 'DRAINING');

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

    assert.equal(engine.getLedger().stalls.has('stall_bob'), false);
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

  it('regression: partialwithnoremainder blocks incident without whole-item clone', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    engine.claimStall('seller_pwnr', 'stall_pwnr', 'PWNR Stall', { dimension: 'overworld', x: 0, y: 0, z: 0 });
    const sInv = inventory.getOrCreateInventory('seller_pwnr');
    sInv.items.push({ id: 'item_10', typeId: 'minecraft:iron_ingot', amount: 10 });
    const listRes = engine.listLot('seller_pwnr', 'stall_pwnr', sInv.items[0], 50, 10);
    assert.equal(listRes.ok, true);
    const lotId = listRes.ok ? listRes.value.lotId : '';

    inventory.getOrCreateInventory('buyer_pwnr').diamonds = 10;
    engine.deposit('buyer_pwnr', 10);

    // Partial delivery: 4 delivered, 6 remainder, but remainderItem omitted!
    inventory.partialAddCount = 4;
    inventory.omitRemainderItem = true;

    const buyRes = engine.buyLot('buyer_pwnr', lotId);
    assert.equal(buyRes.ok, true);
    if (buyRes.ok) {
      assert.equal(buyRes.value.quarantined, true);
    }

    // Buyer received the 4 delivered items
    const bInv = inventory.getOrCreateInventory('buyer_pwnr');
    assert.equal(bInv.items.length, 1);
    assert.equal(bInv.items[0].amount, 4);

    // Incident is BLOCKED with NO physical item in escrow
    const recEntries = engine.getRecoveryEntries('buyer_pwnr');
    assert.equal(recEntries.length, 1);
    assert.equal(recEntries[0].status, 'BLOCKED');
    assert.equal(recEntries[0].escrowSlotKey, '');
    assert.equal(recEntries[0].count, 6);
    assert.ok(recEntries[0].reason.includes('absent'));

    // Escrow has 0 items (no whole item fallback clone!)
    assert.equal(escrow.storage.size, 0);

    // Admin cannot blindly APPROVE without proven untouched existing escrow item
    const adminApprove = engine.reviewRecoveryIncident('admin', recEntries[0].recoveryId, 'APPROVE');
    assert.equal(adminApprove.ok, false);
    if (!adminApprove.ok) {
      assert.equal(adminApprove.error.code, 'READ_ONLY_MODE');
    }

    // Player cannot claim
    const claimRes = engine.claimRecoveryItem('buyer_pwnr', recEntries[0].recoveryId);
    assert.equal(claimRes.ok, false);

    // Total physical iron ingots across world is strictly conserved at 4 (0 in escrow, 4 in player)
    let totalIron = 0;
    for (const inv of inventory.inventories.values()) {
      for (const it of inv.items) {
        if (it.typeId === 'minecraft:iron_ingot') totalIron += it.amount;
      }
    }
    assert.equal(totalIron, 4);
  });

  it('regression: sideeffectthrowtotalphysicalquantity (nonclaimable duplicate counts)', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    engine.claimStall('seller_se', 'stall_se', 'SE Stall', { dimension: 'overworld', x: 0, y: 0, z: 0 });
    const sInv = inventory.getOrCreateInventory('seller_se');
    sInv.items.push({ id: 'pearl_16', typeId: 'minecraft:ender_pearl', amount: 16 });
    const listRes = engine.listLot('seller_se', 'stall_se', sInv.items[0], 80, 16);
    assert.equal(listRes.ok, true);
    const lotId = listRes.ok ? listRes.value.lotId : '';

    inventory.getOrCreateInventory('buyer_se').diamonds = 10;
    engine.deposit('buyer_se', 10);

    inventory.sideeffectThenThrow = true;

    const buyRes = engine.buyLot('buyer_se', lotId);
    assert.equal(buyRes.ok, true);
    if (buyRes.ok) {
      assert.equal(buyRes.value.quarantined, true);
    }

    // Buyer has 16 items in inventory from the side effect
    const bInv = inventory.getOrCreateInventory('buyer_se');
    assert.equal(bInv.items.length, 1);
    assert.equal(bInv.items[0].amount, 16);

    // Escrow MUST NOT contain duplicate items
    assert.equal(escrow.storage.size, 0);

    // Recovery is BLOCKED and has NO escrow slot key
    const recEntries = engine.getRecoveryEntries('buyer_se');
    assert.equal(recEntries.length, 1);
    assert.equal(recEntries[0].status, 'BLOCKED');
    assert.equal(recEntries[0].escrowSlotKey, '');

    // Duplicate count is non-claimable
    inventory.sideeffectThenThrow = false;
    const claimRes = engine.claimRecoveryItem('buyer_se', recEntries[0].recoveryId);
    assert.equal(claimRes.ok, false);

    // Admin approve must fail
    const approveRes = engine.reviewRecoveryIncident('admin', recEntries[0].recoveryId, 'APPROVE');
    assert.equal(approveRes.ok, false);

    // Admin rejects / writes off incident
    assert.ok(engine.reconcileFencedOperation('admin', recEntries[0].opId, 'RESOLVE', 'Test inventory inspection confirms delivery; no recreation').ok);
    const rejectRes = engine.reviewRecoveryIncident('admin', recEntries[0].recoveryId, 'REJECT');
    assert.equal(rejectRes.ok, true);
    assert.equal(engine.getRecoveryEntries('buyer_se')[0].status, 'WRITTEN_OFF');

    // Total pearls in world is strictly conserved at 16 (0 in escrow, 16 in inventory)
    let totalPearls = 0;
    for (const inv of inventory.inventories.values()) {
      for (const it of inv.items) {
        if (it.typeId === 'minecraft:ender_pearl') totalPearls += it.amount;
      }
    }
    assert.equal(totalPearls, 16);
  });

  it('regression: restarttwice+tryallmutators persists fences and blocks unsafe mutations', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    engine.getOrCreateAccount('fenced_acc', 'Fenced User');

    // Inject in-flight pending operation in storage
    const metaRaw = storage.loadShard('econ_meta');
    assert.notEqual(metaRaw, null);
    const meta = JSON.parse(metaRaw!);
    const opKey = meta.shards.find((s: any) => s.key.startsWith('econ_op_'))?.key;
    assert.notEqual(opKey, undefined);

    const pendingOp = {
      opId: 'op_interrupted_restart_test',
      type: 'BUY',
      status: 'PENDING',
      initiatorAccountId: 'fenced_acc',
      timestamp: Date.now(),
      details: { lotId: 'lot_fake' },
      affectedAccounts: ['fenced_acc'],
      beforeRevisions: { fenced_acc: 1 },
      afterRevisions: { fenced_acc: 2 },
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

    // Restart 1:
    const engine1 = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    assert.equal(engine1.initialize().ok, true);
    assert.equal(engine1.isAccountFenced('fenced_acc'), true);
    assert.ok(engine1.getFencedOpIds().includes('op_interrupted_restart_test'));

    // Restart 2 (crucial: must NOT forget fences over repeated restarts!):
    const engine2 = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    assert.equal(engine2.initialize().ok, true);
    assert.equal(engine2.isAccountFenced('fenced_acc'), true);
    assert.ok(engine2.getFencedOpIds().includes('op_interrupted_restart_test'));

    // Try ALL mutators on engine2 for the fenced account - ALL must be denied with READ_ONLY_MODE!
    // 1. deposit
    const depRes = engine2.deposit('fenced_acc', 1);
    assert.equal(depRes.ok, false);
    if (!depRes.ok) assert.equal(depRes.error.code, 'READ_ONLY_MODE');

    // 2. withdraw
    const withRes = engine2.withdraw('fenced_acc', 10);
    assert.equal(withRes.ok, false);
    if (!withRes.ok) assert.equal(withRes.error.code, 'READ_ONLY_MODE');

    // 3. claimStall
    const claimStallRes = engine2.claimStall('fenced_acc', 'stall_f', 'Stall', { dimension: 'overworld', x: 0, y: 0, z: 0 });
    assert.equal(claimStallRes.ok, false);
    if (!claimStallRes.ok) assert.equal(claimStallRes.error.code, 'READ_ONLY_MODE');

    // 4. renameStall
    const renameStallRes = engine2.renameStall('fenced_acc', 'stall_f', 'New Name');
    assert.equal(renameStallRes.ok, false);
    if (!renameStallRes.ok) assert.equal(renameStallRes.error.code, 'READ_ONLY_MODE');

    // 5. abandonStall
    const abandonRes = engine2.abandonStall('fenced_acc', 'stall_f');
    assert.equal(abandonRes.ok, false);
    if (!abandonRes.ok) assert.equal(abandonRes.error.code, 'READ_ONLY_MODE');

    // 6. listLot
    const listRes = engine2.listLot('fenced_acc', 'stall_f', { id: 'it_1', typeId: 'minecraft:apple', amount: 1 }, 10, 1);
    assert.equal(listRes.ok, false);
    if (!listRes.ok) assert.equal(listRes.error.code, 'READ_ONLY_MODE');

    // 7. repriceLot
    const repriceRes = engine2.repriceLot('fenced_acc', 'lot_dummy', 50);
    assert.equal(repriceRes.ok, false);
    if (!repriceRes.ok) assert.equal(repriceRes.error.code, 'READ_ONLY_MODE');

    // 8. delistLot
    const delistRes = engine2.delistLot('fenced_acc', 'lot_dummy');
    assert.equal(delistRes.ok, false);
    if (!delistRes.ok) assert.equal(delistRes.error.code, 'READ_ONLY_MODE');

    // 9. buyLot
    const buyRes = engine2.buyLot('fenced_acc', 'lot_dummy');
    assert.equal(buyRes.ok, false);
    if (!buyRes.ok) assert.equal(buyRes.error.code, 'READ_ONLY_MODE');

    // 10. claimRecoveryItem
    const claimRecRes = engine2.claimRecoveryItem('fenced_acc', 'rec_dummy');
    assert.equal(claimRecRes.ok, false);
    if (!claimRecRes.ok) assert.equal(claimRecRes.error.code, 'READ_ONLY_MODE');

    // 11. updateDisplayName
    const updateNameRes = engine2.updateDisplayName('fenced_acc', 'New Display');
    assert.equal(updateNameRes.ok, false);
    if (!updateNameRes.ok) assert.equal(updateNameRes.error.code, 'READ_ONLY_MODE');

    // 12. clearMilestonePending
    const clearMilestoneRes = engine2.clearMilestonePending('fenced_acc');
    assert.equal(clearMilestoneRes.ok, false);
    if (!clearMilestoneRes.ok) assert.equal(clearMilestoneRes.error.code, 'READ_ONLY_MODE');

    // 13. adminGiveCoins
    const giveRes = engine2.adminGiveCoins('admin', 'fenced_acc', 10, 'Grant');
    assert.equal(giveRes.ok, false);
    if (!giveRes.ok) assert.equal(giveRes.error.code, 'READ_ONLY_MODE');

    // 14. adminTakeCoins
    const takeRes = engine2.adminTakeCoins('admin', 'fenced_acc', 10, 'Take');
    assert.equal(takeRes.ok, false);
    if (!takeRes.ok) assert.equal(takeRes.error.code, 'READ_ONLY_MODE');

    // Explicit reconciliation by admin
    const reconcileRes = engine2.reconcileFencedOperation('admin', 'op_interrupted_restart_test', 'DISMISS');
    assert.equal(reconcileRes.ok, true);
    assert.equal(engine2.isAccountFenced('fenced_acc'), false);

    // After reconciliation, mutations succeed!
    inventory.getOrCreateInventory('fenced_acc').diamonds = 5;
    const okDeposit = engine2.deposit('fenced_acc', 5);
    assert.equal(okDeposit.ok, true);

    // Restart 3: fence stays cleared!
    const engine3 = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    assert.equal(engine3.initialize().ok, true);
    assert.equal(engine3.isAccountFenced('fenced_acc'), false);
  });

  it('regression: escrowthrow freezes gateway safely without uncaught escape', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    engine.claimStall('seller_escthrow', 'stall_escthrow', 'Escrow Throw Stall', { dimension: 'overworld', x: 0, y: 0, z: 0 });
    const sInv = inventory.getOrCreateInventory('seller_escthrow');
    sInv.items.push({ id: 'item_bow', typeId: 'minecraft:bow', amount: 1 });
    const listRes = engine.listLot('seller_escthrow', 'stall_escthrow', sInv.items[0], 20, 1);
    assert.equal(listRes.ok, true);
    const lotId = listRes.ok ? listRes.value.lotId : '';

    // Inject escrow withdrawal failure
    escrow.failWithdraw = true;

    // Delist lot calls escrowPort.withdraw: must catch, freeze gateway, and return error
    const delistRes = engine.delistLot('seller_escthrow', lotId);
    assert.equal(delistRes.ok, false);
    assert.equal(engine.isFrozen(), true);
    assert.ok(engine.getFrozenReason()?.includes('Escrow withdraw threw'));

    // Subsequent mutations are frozen
    const nextRes = engine.updateDisplayName('seller_escthrow', 'Frozen Seller');
    assert.equal(nextRes.ok, false);
    if (!nextRes.ok) {
      assert.equal(nextRes.error.code, 'READ_ONLY_MODE');
    }
  });

  it('regression: capacityfull noeffects verifies capacity BEFORE modifying balances or escrow', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();

    // Engine with maxRecoveriesPerAccount of 1
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { maxRecoveriesPerAccount: 1 });
    engine.initialize();

    // Give buyer 1 pending recovery to max out capacity
    engine.getLedger().recoveries.set('existing_rec', {
      recoveryId: 'existing_rec',
      ownerAccountId: 'cap_buyer',
      opId: 'op_prev',
      escrowSlotKey: '',
      itemPreview: { typeId: 'minecraft:stone', amount: 1 },
      count: 1,
      reason: 'PREVIOUS_PENDING',
      status: 'PENDING',
      createdAt: Date.now(),
    });

    // Seller lists lot
    engine.claimStall('cap_seller', 'stall_cap', 'Cap Stall', { dimension: 'overworld', x: 0, y: 0, z: 0 });
    const sInv = inventory.getOrCreateInventory('cap_seller');
    sInv.items.push({ id: 'helm_1', typeId: 'minecraft:iron_helmet', amount: 1 });
    const listRes = engine.listLot('cap_seller', 'stall_cap', sInv.items[0], 100, 1);
    assert.equal(listRes.ok, true);
    const lotId = listRes.ok ? listRes.value.lotId : '';

    // Buyer has 100 coins
    inventory.getOrCreateInventory('cap_buyer').diamonds = 10;
    engine.deposit('cap_buyer', 10);
    assert.equal(engine.getAccount('cap_buyer')?.coins, 100);

    // Attempt buy: buyer recovery capacity is already at limit (1/1)
    const buyRes = engine.buyLot('cap_buyer', lotId);
    assert.equal(buyRes.ok, false);
    if (!buyRes.ok) {
      assert.equal(buyRes.error.code, 'QUARANTINE_ERROR');
      assert.ok(buyRes.error.message.includes('recovery capacity'));
    }

    // Crucial: NO EFFECTS OCCURRED!
    // 1. Buyer coins NOT taken
    assert.equal(engine.getAccount('cap_buyer')?.coins, 100);
    // 2. Seller coins NOT credited
    assert.equal(engine.getAccount('cap_seller')?.coins, 0);
    // 3. Item is STILL active in escrow
    assert.equal(escrow.has(listRes.ok ? listRes.value.escrowSlotKey : ''), true);
    assert.equal(engine.getLedger().lots.get(lotId)?.status, 'ACTIVE');

    // Attempt withdraw when capacity is full
    const withRes = engine.withdraw('cap_buyer', 50);
    assert.equal(withRes.ok, false);
    if (!withRes.ok) {
      assert.equal(withRes.error.code, 'QUARANTINE_ERROR');
      assert.ok(withRes.error.message.includes('recovery capacity'));
    }
    // Buyer balance NOT debited
    assert.equal(engine.getAccount('cap_buyer')?.coins, 100);
    assert.equal(engine.getDiagnostics().reserveDiamonds, 10);
  });

  it('regression: opaqueitempayloadsurvives verifies deep custom data preserves fidelity', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    engine.claimStall('seller_payload', 'stall_payload', 'Opaque Shop', { dimension: 'overworld', x: 0, y: 0, z: 0 });
    const sInv = inventory.getOrCreateInventory('seller_payload');

    const complexItem: MockItemStack = {
      id: 'custom_sword_999',
      typeId: 'minecraft:diamond_sword',
      amount: 1,
      nameTag: '§6Excalibur',
      damage: 12,
      maxDamage: 1561,
      enchantments: [
        { id: 'sharpness', level: 5 },
        { id: 'unbreaking', level: 3 },
      ],
      lore: ['Forged in dragon breath', 'Soulbound Level IV'],
      customTags: {
        nbtPayload: 'opaque_binary_blob_0xDEADBEEF',
        killCount: 1337,
        customAttributes: { speedBonus: 1.25, criticalRate: 0.35 },
      },
    };
    sInv.items.push(complexItem);

    // List the complex item
    const listRes = engine.listLot('seller_payload', 'stall_payload', sInv.items[0], 250, 1);
    assert.equal(listRes.ok, true);
    const lotId = listRes.ok ? listRes.value.lotId : '';

    // Buyer deposits and purchases
    inventory.getOrCreateInventory('buyer_payload').diamonds = 30;
    engine.deposit('buyer_payload', 30);
    const buyRes = engine.buyLot('buyer_payload', lotId);
    assert.equal(buyRes.ok, true);

    // Verify buyer inventory has the item with 100% payload survival
    const bInv = inventory.getOrCreateInventory('buyer_payload');
    assert.equal(bInv.items.length, 1);
    const received = bInv.items[0];

    assert.equal(received.id, 'custom_sword_999');
    assert.equal(received.typeId, 'minecraft:diamond_sword');
    assert.equal(received.amount, 1);
    assert.equal(received.nameTag, '§6Excalibur');
    assert.equal(received.damage, 12);
    assert.equal(received.maxDamage, 1561);
    assert.deepEqual(received.enchantments, [
      { id: 'sharpness', level: 5 },
      { id: 'unbreaking', level: 3 },
    ]);
    assert.deepEqual(received.lore, ['Forged in dragon breath', 'Soulbound Level IV']);
    assert.deepEqual(received.customTags, {
      nbtPayload: 'opaque_binary_blob_0xDEADBEEF',
      killCount: 1337,
      customAttributes: { speedBonus: 1.25, criticalRate: 0.35 },
    });
  });

  it('regression: actualsideeffectthenportthrow +2restarts/mutations persists restrictions and conserves coins/items', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    // Seller lists 10 diamonds for 50 coins
    engine.claimStall('seller_t1', 'stall_t1', 'T1 Shop', { dimension: 'overworld', x: 0, y: 0, z: 0 });
    const sInv = inventory.getOrCreateInventory('seller_t1');
    sInv.items.push({ id: 'gem_t1', typeId: 'minecraft:diamond', amount: 10 });
    const listRes = engine.listLot('seller_t1', 'stall_t1', sInv.items[0], 50, 10);
    assert.equal(listRes.ok, true);
    const lotId = listRes.ok ? listRes.value.lotId : '';

    // Buyer deposits 10 diamonds (100 coins)
    inventory.getOrCreateInventory('buyer_t1').diamonds = 10;
    assert.equal(engine.deposit('buyer_t1', 10).ok, true);

    // Unrelated user deposits 5 diamonds (50 coins)
    inventory.getOrCreateInventory('unrelated_t1').diamonds = 5;
    assert.equal(engine.deposit('unrelated_t1', 5).ok, true);

    // Initial state verification
    assert.equal(engine.getAccount('buyer_t1')?.coins, 100);
    assert.equal(engine.getAccount('seller_t1')?.coins, 0);
    assert.equal(engine.getAccount('unrelated_t1')?.coins, 50);
    assert.equal(engine.getDiagnostics().reserveDiamonds, 15);
    assert.equal(engine.getDiagnostics().totalCoins, 150);

    // Inject fault: escrow withdraw throws during buy AFTER coins are changed!
    escrow.failWithdraw = true;

    const buyRes = engine.buyLot('buyer_t1', lotId);
    assert.equal(buyRes.ok, false);
    assert.equal(engine.isFrozen(), true);
    assert.ok(engine.getFrozenReason()?.includes('Escrow withdraw threw'));

    // Coins were transferred before escrow throw
    assert.equal(engine.getAccount('buyer_t1')?.coins, 50);
    assert.equal(engine.getAccount('seller_t1')?.pendingCoins, 50);
    assert.equal(engine.getAccount('unrelated_t1')?.coins, 50);

    // Physical items: 10 diamonds in escrow, 0 in buyer inventory
    assert.equal(escrow.has(listRes.ok ? listRes.value.escrowSlotKey : ''), true);
    const bInv = inventory.getOrCreateInventory('buyer_t1');
    assert.equal(bInv.items.length, 0);

    // Restart 1: simulate reboot after in-memory freeze
    const engine1 = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    const init1 = engine1.initialize();
    assert.equal(init1.ok, true);
    assert.equal(engine1.isFrozen(), false);
    assert.equal(engine1.isAccountFenced('buyer_t1'), true);
    assert.equal(engine1.isAccountFenced('seller_t1'), true);
    assert.equal(engine1.isAccountFenced('unrelated_t1'), false);

    // Buyer cannot retry buyLot and cannot be charged again
    const retryBuy = engine1.buyLot('buyer_t1', lotId);
    assert.equal(retryBuy.ok, false);
    if (!retryBuy.ok) assert.equal(retryBuy.error.code, 'READ_ONLY_MODE');

    // Buyer mutations are denied
    assert.equal(engine1.deposit('buyer_t1', 1).ok, false);
    assert.equal(engine1.withdraw('buyer_t1', 10).ok, false);

    // Coins NOT debited again
    assert.equal(engine1.getAccount('buyer_t1')?.coins, 50);
    assert.equal(engine1.getAccount('seller_t1')?.pendingCoins, 50);

    // Unrelated user mutations SUCCEED
    inventory.getOrCreateInventory('unrelated_t1').diamonds = 5;
    const unretDep = engine1.deposit('unrelated_t1', 5);
    assert.equal(unretDep.ok, true);
    assert.equal(engine1.getAccount('unrelated_t1')?.coins, 100);

    // Restart 2: fence persists across repeated reboots!
    const engine2 = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    const init2 = engine2.initialize();
    assert.equal(init2.ok, true);
    assert.equal(engine2.isAccountFenced('buyer_t1'), true);
    assert.equal(engine2.isAccountFenced('seller_t1'), true);
    assert.equal(engine2.isAccountFenced('unrelated_t1'), false);

    // Buyer still blocked
    assert.equal(engine2.buyLot('buyer_t1', lotId).ok, false);
    assert.equal(engine2.deposit('buyer_t1', 1).ok, false);

    // Physical item and coin conservation assertions across restart 2
    assert.equal(bInv.items.length, 0);
    const escrowItem = escrow.peek(listRes.ok ? listRes.value.escrowSlotKey : '');
    assert.notEqual(escrowItem, undefined);
    assert.equal(escrowItem?.amount, 10);
    assert.equal(engine2.getDiagnostics().totalCoins, 200); // buyer 50 + seller 50 + unrelated 100
    assert.equal(engine2.getDiagnostics().reserveDiamonds, 20);
    assert.equal(engine2.getDiagnostics().invariantHolds, true);

    // Explicit reconciliation with audit evidence reason
    const fencedOpId = engine2.getFencedOpIds()[0];
    const recRes = engine2.reconcileFencedOperation(
      'admin',
      fencedOpId,
      'DISMISS',
      'audit: confirmed escrow withdraw threw before item clearing; dismissing intent'
    );
    assert.equal(recRes.ok, true);
    assert.equal(engine2.isAccountFenced('buyer_t1'), false);
    assert.equal(engine2.isAccountFenced('seller_t1'), false);

    // Restart 3: fence stays cleared!
    const engine3 = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    assert.equal(engine3.initialize().ok, true);
    assert.equal(engine3.isAccountFenced('buyer_t1'), false);
    assert.equal(engine3.isAccountFenced('seller_t1'), false);

    // Buyer can now mutate
    escrow.failWithdraw = false;
    inventory.getOrCreateInventory('buyer_t1').diamonds = 5;
    assert.equal(engine3.deposit('buyer_t1', 5).ok, true);
    assert.equal(engine3.getAccount('buyer_t1')?.coins, 100);

    // Final physical quantity and coin conservation assertions
    assert.equal(engine3.getDiagnostics().totalCoins, 250);
    assert.equal(engine3.getDiagnostics().reserveDiamonds, 25);
    assert.equal(engine3.getDiagnostics().invariantHolds, true);
  });

  it('regression: beforeeffectthrow +2restarts/mutations preserves clean state without leaks', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    // Seller lists 5 emeralds for 50 coins
    engine.claimStall('seller_be', 'stall_be', 'BE Stall', { dimension: 'overworld', x: 0, y: 0, z: 0 });
    const sInv = inventory.getOrCreateInventory('seller_be');
    sInv.items.push({ id: 'em_5', typeId: 'minecraft:emerald', amount: 5 });
    const listRes = engine.listLot('seller_be', 'stall_be', sInv.items[0], 50, 5);
    assert.equal(listRes.ok, true);
    const lotId = listRes.ok ? listRes.value.lotId : '';

    // Buyer deposits 10 diamonds (100 coins)
    inventory.getOrCreateInventory('buyer_be').diamonds = 10;
    assert.equal(engine.deposit('buyer_be', 10).ok, true);

    // Unrelated user deposits 5 diamonds (50 coins)
    inventory.getOrCreateInventory('unrelated_be').diamonds = 5;
    assert.equal(engine.deposit('unrelated_be', 5).ok, true);

    // Inject throw BEFORE side effects: storage saveShard throws during intent persistence
    const originalSave = storage.saveShard.bind(storage);
    storage.saveShard = () => {
      throw new Error('Injected storage failure before effect');
    };

    const buyRes = engine.buyLot('buyer_be', lotId);
    assert.equal(buyRes.ok, false);

    // Restore storage
    storage.saveShard = originalSave;

    // Coins UNCHANGED: NO debit occurred, NO credit occurred!
    assert.equal(engine.getAccount('buyer_be')?.coins, 100);
    assert.equal(engine.getAccount('seller_be')?.coins, 0);

    // Items UNCHANGED: 5 emeralds still in escrow, 0 in buyer inventory
    assert.equal(escrow.has(listRes.ok ? listRes.value.escrowSlotKey : ''), true);
    assert.equal(inventory.getOrCreateInventory('buyer_be').items.length, 0);

    // Restart 1: verify clean reload without fence
    const engine1 = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    assert.equal(engine1.initialize().ok, true);
    assert.equal(engine1.isAccountFenced('buyer_be'), false);
    assert.equal(engine1.isAccountFenced('seller_be'), false);
    assert.equal(engine1.isAccountFenced('unrelated_be'), false);

    // Buyer deposits 2 diamonds: succeeds!
    inventory.getOrCreateInventory('buyer_be').diamonds = 2;
    assert.equal(engine1.deposit('buyer_be', 2).ok, true);
    assert.equal(engine1.getAccount('buyer_be')?.coins, 120);

    // Restart 2: verify state remains consistent
    const engine2 = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    assert.equal(engine2.initialize().ok, true);
    assert.equal(engine2.getAccount('buyer_be')?.coins, 120);
    assert.equal(engine2.getAccount('seller_be')?.coins, 0);
    assert.equal(engine2.getDiagnostics().invariantHolds, true);
    assert.equal(engine2.getDiagnostics().reserveDiamonds, 17); // 10 + 5 + 2 = 17

    // Physical emerald count strictly conserved at 5
    const escrowEmeralds = escrow.peek(listRes.ok ? listRes.value.escrowSlotKey : '');
    assert.equal(escrowEmeralds?.amount, 5);
  });

  it('regression: oldfenceafter>maxAuditLogEntries unrelatedoperations+2restarts preserves fence and never prunes unresolved', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    // maxAuditLogEntries of 5
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { maxAuditLogEntries: 5 });
    engine.initialize();

    // Setup seller and lot
    engine.claimStall('seller_roll', 'stall_roll', 'Roll Stall', { dimension: 'overworld', x: 0, y: 0, z: 0 });
    const sInv = inventory.getOrCreateInventory('seller_roll');
    sInv.items.push({ id: 'sword_r', typeId: 'minecraft:iron_sword', amount: 1 });
    const listRes = engine.listLot('seller_roll', 'stall_roll', sInv.items[0], 20, 1);
    assert.equal(listRes.ok, true);
    const lotId = listRes.ok ? listRes.value.lotId : '';

    // Buyer 'fenced_old' deposits 5 diamonds (50 coins)
    inventory.getOrCreateInventory('fenced_old').diamonds = 5;
    assert.equal(engine.deposit('fenced_old', 5).ok, true);

    // Inject escrow withdraw throw to quarantine an operation for 'fenced_old'
    escrow.failWithdraw = true;
    const badBuy = engine.buyLot('fenced_old', lotId);
    assert.equal(badBuy.ok, false);

    // Restart 1: engine loads quarantined operation and fences 'fenced_old'
    const engine1 = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { maxAuditLogEntries: 5 });
    assert.equal(engine1.initialize().ok, true);
    assert.equal(engine1.isAccountFenced('fenced_old'), true);
    assert.equal(engine1.isAccountFenced('unrelated_worker'), false);

    // Unrelated worker performs 12 operations (> maxAuditLogEntries of 5)
    inventory.getOrCreateInventory('unrelated_worker').diamonds = 50;
    for (let i = 0; i < 12; i++) {
      const depRes = engine1.deposit('unrelated_worker', 1);
      assert.equal(depRes.ok, true);
    }
    assert.equal(engine1.getAccount('unrelated_worker')?.coins, 120);

    // Verify unresolved operation was NOT pruned even after 12 committed operations rolled over audit log!
    const log = engine1.getAuditLog(50);
    const oldFencedOp = log.find((o) => o.affectedAccounts.includes('fenced_old') && o.status === 'QUARANTINED');
    assert.notEqual(oldFencedOp, undefined);

    // Restart 2: crucial test — fence on 'fenced_old' STILL PERSISTS despite audit log rollover!
    const engine2 = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { maxAuditLogEntries: 5 });
    assert.equal(engine2.initialize().ok, true);
    assert.equal(engine2.isAccountFenced('fenced_old'), true);
    assert.equal(engine2.isAccountFenced('unrelated_worker'), false);

    // Mutation on 'fenced_old' must be rejected with READ_ONLY_MODE
    const failDep = engine2.deposit('fenced_old', 1);
    assert.equal(failDep.ok, false);
    if (!failDep.ok) assert.equal(failDep.error.code, 'READ_ONLY_MODE');

    // Unrelated worker can still mutate
    assert.equal(engine2.deposit('unrelated_worker', 1).ok, true);

    // Explicit reconcile by admin with audit evidence reason
    const opIdToReconcile = engine2.getFencedOpIds().find((id) => {
      const op = engine2.getAuditLog(50).find((o) => o.opId === id);
      return op?.affectedAccounts.includes('fenced_old');
    })!;
    assert.notEqual(opIdToReconcile, undefined);

    const recRes = engine2.reconcileFencedOperation(
      'admin',
      opIdToReconcile,
      'DISMISS',
      'audit: verified manual audit of old fence after audit rollover'
    );
    assert.equal(recRes.ok, true);
    assert.equal(engine2.isAccountFenced('fenced_old'), false);

    // Restart 3: fence stays cleared across reboots
    const engine3 = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { maxAuditLogEntries: 5 });
    assert.equal(engine3.initialize().ok, true);
    assert.equal(engine3.isAccountFenced('fenced_old'), false);

    // 'fenced_old' can now mutate successfully
    inventory.getOrCreateInventory('fenced_old').diamonds = 5;
    assert.equal(engine3.deposit('fenced_old', 5).ok, true);
  });
});
