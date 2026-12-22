import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyEngine } from '../../src/core/engine.js';
import { MockEscrowPort, MockInventoryPort, MockStoragePort, type MockItemStack } from './mock_ports.js';

describe('EconomyEngine - Stalls and Shop Listings', () => {
  it('manages bank commissioning and decommission status', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    assert.equal(engine.getBankCommission(), null);

    const commRes = engine.commissionBank(
      'admin_op',
      { x: 100, y: 64, z: 200 },
      { min: { x: 84, y: 64, z: 184 }, max: { x: 116, y: 96, z: 216 } },
      'sha256_mock_hash_12345',
      'overworld'
    );
    assert.equal(commRes.ok, true);
    if (commRes.ok) {
      assert.equal(commRes.value.commissioned, true);
      assert.equal(commRes.value.dimension, 'overworld');
      assert.equal(commRes.value.structureHash, 'sha256_mock_hash_12345');
    }

    const currentComm = engine.getBankCommission();
    assert.notEqual(currentComm, null);
    assert.equal(currentComm?.commissioned, true);

    const decommRes = engine.decommissionBank('admin_op');
    assert.equal(decommRes.ok, true);
    assert.equal(engine.getBankCommission(), null);
  });

  it('enforces 1 stall per account and stall claiming/renaming/abandoning', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    const claim1 = engine.claimStall('merchant_bob', 'stall_01', 'Bob Breads', {
      dimension: 'overworld',
      x: 10,
      y: 65,
      z: 20,
    });
    assert.equal(claim1.ok, true);
    if (claim1.ok) {
      assert.equal(claim1.value.stallId, 'stall_01');
      assert.equal(claim1.value.displayName, 'Bob Breads');
    }

    // Second stall claim by same merchant should fail (1 stall/account)
    const claim2 = engine.claimStall('merchant_bob', 'stall_02', 'Bob Second', {
      dimension: 'overworld',
      x: 15,
      y: 65,
      z: 25,
    });
    assert.equal(claim2.ok, false);
    if (!claim2.ok) {
      assert.equal(claim2.error.code, 'STALL_LIMIT_EXCEEDED');
    }

    // Rename stall
    const renameRes = engine.renameStall('merchant_bob', 'stall_01', '§6Bob Bakery');
    assert.equal(renameRes.ok, true);
    if (renameRes.ok) {
      assert.equal(renameRes.value.displayName, 'Bob Bakery');
    }

    // Non-owner rename fails
    const badRename = engine.renameStall('imposter', 'stall_01', 'Hacked');
    assert.equal(badRename.ok, false);
    if (!badRename.ok) {
      assert.equal(badRename.error.code, 'STALL_NOT_OWNED');
    }

    // Abandon stall
    const abandonRes = engine.abandonStall('merchant_bob', 'stall_01');
    assert.equal(abandonRes.ok, true);

    // Can claim again after abandon
    const reClaim = engine.claimStall('merchant_bob', 'stall_03', 'Bob Fresh', {
      dimension: 'overworld',
      x: 30,
      y: 65,
      z: 30,
    });
    assert.equal(reClaim.ok, true);
  });

  it('handles item listing, 20 lots limit, and partial-stack transfer semantics', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    engine.claimStall('merchant_alice', 'stall_al', 'Alice Armory', {
      dimension: 'overworld',
      x: 0,
      y: 64,
      z: 0,
    }, { tier: 20 });

    const inv = inventory.getOrCreateInventory('merchant_alice');
    // Add a full stack of 64 iron ingots
    const ironStack: MockItemStack = {
      id: 'iron_64',
      typeId: 'minecraft:iron_ingot',
      amount: 64,
    };
    inv.items.push(ironStack);

    // List 16 of the 64 iron ingots
    const listRes = engine.listLot('merchant_alice', 'stall_al', ironStack, 25, 16);
    assert.equal(listRes.ok, true);
    if (listRes.ok) {
      assert.equal(listRes.value.priceCoins, 25);
      assert.equal(listRes.value.count, 16);
      assert.equal(listRes.value.firstListingMilestonePending, true); // Milestone #8!
    }

    // Partial stack verification: inventory has 48 remaining
    assert.equal(inv.items.length, 1);
    assert.equal(inv.items[0].amount, 48);

    // Escrow verification: escrow holds 16
    if (listRes.ok) {
      assert.equal(escrow.has(listRes.value.escrowSlotKey), true);
      assert.equal(escrow.peek(listRes.value.escrowSlotKey)?.amount, 16);
    }

    // Second listing does not set firstListingMilestonePending again
    const secondStack: MockItemStack = {
      id: 'bow_1',
      typeId: 'minecraft:bow',
      amount: 1,
    };
    inv.items.push(secondStack);
    const listRes2 = engine.listLot('merchant_alice', 'stall_al', secondStack, 50, 1);
    assert.equal(listRes2.ok, true);
    if (listRes2.ok) {
      assert.equal(listRes2.value.firstListingMilestonePending, false);
    }

    // Test 20-lots capacity limit: list 18 more lots to reach 20
    for (let i = 3; i <= 20; i++) {
      const it: MockItemStack = { id: `item_${i}`, typeId: 'minecraft:apple', amount: 1 };
      inv.items.push(it);
      const res = engine.listLot('merchant_alice', 'stall_al', it, 10, 1);
      assert.equal(res.ok, true);
    }

    // 21st listing should fail (max 20 lots per stall)
    const extraItem: MockItemStack = { id: 'extra', typeId: 'minecraft:apple', amount: 1 };
    inv.items.push(extraItem);
    const overflowList = engine.listLot('merchant_alice', 'stall_al', extraItem, 10, 1);
    assert.equal(overflowList.ok, false);
    if (!overflowList.ok) {
      assert.equal(overflowList.error.code, 'LOT_LIMIT_EXCEEDED');
    }
  });

  it('rejects unsupported item types BEFORE removal from seller inventory', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    engine.claimStall('seller_bad', 'stall_bad', 'Illegal Items', {
      dimension: 'overworld',
      x: 0,
      y: 64,
      z: 0,
    });

    const inv = inventory.getOrCreateInventory('seller_bad');
    const bedrockItem: MockItemStack = {
      id: 'bedrock_item',
      typeId: 'minecraft:bedrock', // unsupported!
      amount: 1,
    };
    inv.items.push(bedrockItem);

    const listRes = engine.listLot('seller_bad', 'stall_bad', bedrockItem, 500, 1);
    assert.equal(listRes.ok, false);
    if (!listRes.ok) {
      assert.equal(listRes.error.code, 'ITEM_TYPE_UNSUPPORTED');
    }

    // Crucial: item must NOT have been removed from player inventory
    assert.equal(inv.items.length, 1);
    assert.equal(inv.items[0].typeId, 'minecraft:bedrock');
  });

  it('delists lots and restores items to seller inventory with capacity verification', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    engine.claimStall('seller_d', 'stall_d', 'Delist Store', {
      dimension: 'overworld',
      x: 0,
      y: 64,
      z: 0,
    });

    const inv = inventory.getOrCreateInventory('seller_d');
    const sword: MockItemStack = {
      id: 'diamond_sword_1',
      typeId: 'minecraft:diamond_sword',
      amount: 1,
      nameTag: 'Excalibur',
    };
    inv.items.push(sword);

    const listRes = engine.listLot('seller_d', 'stall_d', sword, 150, 1);
    assert.equal(listRes.ok, true);
    assert.equal(inv.items.length, 0);

    const lotId = listRes.ok ? listRes.value.lotId : '';

    // If inventory is full, delist fails BEFORE withdrawing from escrow
    inv.capacitySlots = 36;
    for (let i = 0; i < 36; i++) {
      inv.items.push({ id: `junk_${i}`, typeId: 'minecraft:dirt', amount: 64 });
    }

    const fullDelist = engine.delistLot('seller_d', lotId);
    assert.equal(fullDelist.ok, false);
    if (!fullDelist.ok) {
      assert.equal(fullDelist.error.code, 'INSUFFICIENT_ITEM_SPACE');
    }

    // Clear one slot so space is available
    inv.items.pop();

    const okDelist = engine.delistLot('seller_d', lotId);
    assert.equal(okDelist.ok, true);

    // Verify sword returned to inventory
    const restored = inv.items.find((i) => i.id === 'diamond_sword_1');
    assert.notEqual(restored, undefined);
    assert.equal(restored?.nameTag, 'Excalibur');
  });

  it('buys lot, transfers coins to offline seller, conserves total money', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    // Seller sets up stall and lists shield
    engine.claimStall('seller_off', 'stall_off', 'Offline Depot', {
      dimension: 'overworld',
      x: 10,
      y: 64,
      z: 10,
    });
    const sellerInv = inventory.getOrCreateInventory('seller_off');
    const shield: MockItemStack = { id: 'shield_1', typeId: 'minecraft:shield', amount: 1 };
    sellerInv.items.push(shield);

    const listRes = engine.listLot('seller_off', 'stall_off', shield, 75, 1);
    assert.equal(listRes.ok, true);
    const lotId = listRes.ok ? listRes.value.lotId : '';

    // Buyer deposits 10 diamonds -> 100 coins
    const buyerInv = inventory.getOrCreateInventory('buyer_rich');
    buyerInv.diamonds = 10;
    engine.deposit('buyer_rich', 10);
    assert.equal(engine.getAccount('buyer_rich')?.coins, 100);

    // Anti-self-purchase check
    const selfBuy = engine.buyLot('seller_off', lotId);
    assert.equal(selfBuy.ok, false);
    if (!selfBuy.ok) {
      assert.equal(selfBuy.error.code, 'CANNOT_BUY_OWN_LOT');
    }

    // Buyer purchases the lot for 75 coins
    const buyRes = engine.buyLot('buyer_rich', lotId);
    assert.equal(buyRes.ok, true);

    // Buyer: 100 - 75 = 25 coins
    assert.equal(engine.getAccount('buyer_rich')?.coins, 25);
    // Seller (offline!): 0 + 75 = 75 coins credited
    assert.equal(engine.getAccount('seller_off')?.pendingCoins, 75);

    // Invariant holds: total coins = 25 + 75 = 100 coins = 10 diamonds * 10
    const diag = engine.getDiagnostics();
    assert.equal(diag.invariantHolds, true);
    assert.equal(diag.totalCoins, 100);
    assert.equal(diag.reserveDiamonds, 10);

    // Buyer received the shield
    assert.equal(buyerInv.items.length, 1);
    assert.equal(buyerInv.items[0].typeId, 'minecraft:shield');
  });
});
