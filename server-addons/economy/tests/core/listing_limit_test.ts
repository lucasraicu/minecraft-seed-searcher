import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyEngine } from '../../src/core/engine.js';
import { MockEscrowPort, MockInventoryPort, MockStoragePort, type MockItemStack } from './mock_ports.js';

describe('EconomyEngine - Authoritative Listing Limit & Quota Recheck', () => {
  it('enforces configured maxLotsPerStall authoritatively and counts only ACTIVE lots', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, {
      maxLotsPerStall: 3,
    });
    engine.initialize();

    const sellerId = 'seller_authoritative';
    const stallId = 'stall_auth_01';
    engine.claimStall(sellerId, stallId, 'Auth Shop', {
      dimension: 'overworld',
      x: 0,
      y: 64,
      z: 0,
    });

    const inv = inventory.getOrCreateInventory(sellerId);

    // List 3 items to fill capacity
    for (let i = 1; i <= 3; i++) {
      const item: MockItemStack = { id: `item_${i}`, typeId: 'minecraft:iron_ingot', amount: 5 };
      inv.items.push(item);
      const res = engine.listLot(sellerId, stallId, item, 10, 1);
      assert.equal(res.ok, true, `Lot ${i} listing should succeed`);
    }

    // 4th listing must be refused by engine under lock
    const overflowItem: MockItemStack = { id: 'overflow_item', typeId: 'minecraft:gold_ingot', amount: 5 };
    inv.items.push(overflowItem);
    const overflowRes = engine.listLot(sellerId, stallId, overflowItem, 20, 1);
    assert.equal(overflowRes.ok, false);
    if (!overflowRes.ok) {
      assert.equal(overflowRes.error.code, 'LOT_LIMIT_EXCEEDED');
      assert.equal(overflowRes.error.message, 'Stall reached maximum capacity of 3 lots');
    }
    // Item is preserved: not removed from seller inventory, no escrow slot created
    assert.equal(inv.items.some((it) => it.id === 'overflow_item' && it.amount === 5), true);

    // Delisting one lot frees active quota
    const ledger = engine.getLedger();
    const stall = ledger.stalls.get(stallId)!;
    const firstLotId = stall.lotIds[0];
    const firstLot = ledger.lots.get(firstLotId)!;
    const delistRes = engine.delistLot(sellerId, firstLotId, firstLot.revision);
    assert.equal(delistRes.ok, true);

    // Now active count is 2 < 3, so listing succeeds even though stall.lotIds has delisted lot
    assert.equal(stall.lotIds.length, 3); // lot-1 is DELISTED, lot-2 and lot-3 are ACTIVE
    const retryRes = engine.listLot(sellerId, stallId, overflowItem, 20, 1);
    assert.equal(retryRes.ok, true, 'Listing succeeds after slot freed by delist');
  });

  it('ignores missing/archived lot IDs when evaluating active capacity under lock', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, {
      maxLotsPerStall: 2,
    });
    engine.initialize();

    const sellerId = 'seller_archived_test';
    const stallId = 'stall_arch_01';
    engine.claimStall(sellerId, stallId, 'Archived Shop', {
      dimension: 'overworld',
      x: 0,
      y: 64,
      z: 0,
    });

    const ledger = engine.getLedger();
    const stall = ledger.stalls.get(stallId)!;
    // Inject archived/pruned lot IDs directly into stall.lotIds that do NOT exist in ledger.lots
    stall.lotIds.push('missing_archived_1', 'missing_archived_2', 'missing_archived_3');

    const inv = inventory.getOrCreateInventory(sellerId);
    const item1: MockItemStack = { id: 'it_1', typeId: 'minecraft:diamond', amount: 1 };
    inv.items.push(item1);

    // Despite 3 IDs in stall.lotIds, 0 are active, so listing succeeds
    const res1 = engine.listLot(sellerId, stallId, item1, 100, 1);
    assert.equal(res1.ok, true);

    const item2: MockItemStack = { id: 'it_2', typeId: 'minecraft:diamond', amount: 1 };
    inv.items.push(item2);
    const res2 = engine.listLot(sellerId, stallId, item2, 100, 1);
    assert.equal(res2.ok, true);

    // 3rd active lot exceeds cap of 2
    const item3: MockItemStack = { id: 'it_3', typeId: 'minecraft:diamond', amount: 1 };
    inv.items.push(item3);
    const res3 = engine.listLot(sellerId, stallId, item3, 100, 1);
    assert.equal(res3.ok, false);
    if (!res3.ok) {
      assert.equal(res3.error.code, 'LOT_LIMIT_EXCEEDED');
    }
    // Verify item 3 not removed from inventory
    assert.equal(inv.items.some((it) => it.id === 'it_3' && it.amount === 1), true);
  });
});
