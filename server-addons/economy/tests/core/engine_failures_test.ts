import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyEngine } from '../../src/core/engine.js';
import { MockEscrowPort, MockInventoryPort, MockStoragePort, type MockItemStack } from './mock_ports.js';

describe('EconomyEngine - Concurrency, Stale UI, Failure Injection & Recovery', () => {
  it('prevents double-purchase when two buyers race for the same lot', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    // Seller lists a golden apple
    engine.claimStall('seller_race', 'stall_race', 'Golden Stall', { dimension: 'overworld', x: 0, y: 0, z: 0 });
    const sInv = inventory.getOrCreateInventory('seller_race');
    sInv.items.push({ id: 'gapple_1', typeId: 'minecraft:golden_apple', amount: 1 });
    const listRes = engine.listLot('seller_race', 'stall_race', sInv.items[0], 50, 1);
    assert.equal(listRes.ok, true);
    const lotId = listRes.ok ? listRes.value.lotId : '';

    // Buyer 1 and Buyer 2 each deposit 10 diamonds (100 coins)
    inventory.getOrCreateInventory('buyer_1').diamonds = 10;
    engine.deposit('buyer_1', 10);
    inventory.getOrCreateInventory('buyer_2').diamonds = 10;
    engine.deposit('buyer_2', 10);

    // Buyer 1 purchases the lot
    const buy1 = engine.buyLot('buyer_1', lotId);
    assert.equal(buy1.ok, true);

    // Buyer 2 attempts to purchase the same lot
    const buy2 = engine.buyLot('buyer_2', lotId);
    assert.equal(buy2.ok, false);
    if (!buy2.ok) {
      assert.equal(buy2.error.code, 'LOT_NOT_ACTIVE');
    }

    // Buyer 2 was not charged!
    assert.equal(engine.getAccount('buyer_2')?.coins, 100);
    // Escrow is empty, no double item
    assert.equal(escrow.has(`esc_stall_race_${lotId}`), false);
  });

  it('detects and rejects stale prices and stale revisions', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    engine.claimStall('seller_p', 'stall_p', 'P Stall', { dimension: 'overworld', x: 0, y: 0, z: 0 });
    const sInv = inventory.getOrCreateInventory('seller_p');
    sInv.items.push({ id: 'totem_1', typeId: 'minecraft:totem_of_undying', amount: 1 });
    const listRes = engine.listLot('seller_p', 'stall_p', sInv.items[0], 100, 1);
    assert.equal(listRes.ok, true);
    const lotId = listRes.ok ? listRes.value.lotId : '';

    // Seller reprices lot from 100 to 180 coins
    const repriceRes = engine.repriceLot('seller_p', lotId, 180);
    assert.equal(repriceRes.ok, true);

    // Buyer deposits 200 coins
    inventory.getOrCreateInventory('buyer_stale').diamonds = 20;
    engine.deposit('buyer_stale', 20);

    // Buyer tries to buy expecting old price 100 -> rejected
    const badPriceBuy = engine.buyLot('buyer_stale', lotId, { expectedPrice: 100 });
    assert.equal(badPriceBuy.ok, false);
    if (!badPriceBuy.ok) {
      assert.equal(badPriceBuy.error.code, 'STALE_PRICE');
    }

    // Buyer tries to buy expecting revision 1 -> rejected (revision was bumped by reprice)
    const badRevBuy = engine.buyLot('buyer_stale', lotId, { expectedRevision: 1 });
    assert.equal(badRevBuy.ok, false);
    if (!badRevBuy.ok) {
      assert.equal(badRevBuy.error.code, 'STALE_REVISION');
    }

    // Buyer purchases with current revision (2) and current price (180) -> succeeds
    const okBuy = engine.buyLot('buyer_stale', lotId, { expectedRevision: 2, expectedPrice: 180 });
    assert.equal(okBuy.ok, true);
  });

  it('fails closed on external ambiguity and preserves items in quarantine queue', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    // Seller lists enchanted pickaxe
    engine.claimStall('seller_q', 'stall_q', 'Quarantine Shop', { dimension: 'overworld', x: 0, y: 0, z: 0 });
    const sInv = inventory.getOrCreateInventory('seller_q');
    sInv.items.push({
      id: 'pick_1',
      typeId: 'minecraft:netherite_pickaxe',
      amount: 1,
      enchantments: [{ id: 'efficiency', level: 5 }],
    });
    const listRes = engine.listLot('seller_q', 'stall_q', sInv.items[0], 60, 1);
    assert.equal(listRes.ok, true);
    const lotId = listRes.ok ? listRes.value.lotId : '';

    // Buyer deposits 100 coins
    inventory.getOrCreateInventory('buyer_q').diamonds = 10;
    engine.deposit('buyer_q', 10);

    // Inject failure: simulate player crash or disconnect during item addition
    inventory.throwOnAddItem = true;

    // Buyer executes buy
    const buyRes = engine.buyLot('buyer_q', lotId);
    assert.equal(buyRes.ok, true);
    if (buyRes.ok) {
      assert.equal(buyRes.value.quarantined, true);
      assert.notEqual(buyRes.value.recoveryId, undefined);
    }

    // Critical invariants:
    // 1. Seller is credited (seller earned it)
    assert.equal(engine.getAccount('seller_q')?.pendingCoins, 60);
    // 2. Buyer is debited (no free item or duplicate refund)
    assert.equal(engine.getAccount('buyer_q')?.coins, 40);
    // 3. Ambiguity incident is safely recorded as BLOCKED incident with NO physical recovery item
    // (whole-item re-escrow is completely removed because addItem may have already delivered)
    const recEntries = engine.getRecoveryEntries('buyer_q');
    assert.equal(recEntries.length, 1);
    assert.equal(recEntries[0].status, 'BLOCKED');
    assert.equal(recEntries[0].escrowSlotKey, '');
    assert.equal(escrow.has(recEntries[0].escrowSlotKey), false);
    assert.equal(recEntries[0].itemPreview.typeId, 'minecraft:netherite_pickaxe');

    // Ambiguous incident cannot be claimed automatically
    const blockedClaim = engine.claimRecoveryItem('buyer_q', recEntries[0].recoveryId);
    assert.equal(blockedClaim.ok, false);
    if (!blockedClaim.ok) {
      assert.equal(blockedClaim.error.code, 'READ_ONLY_MODE');
    }

    // Admin cannot blindly APPROVE without proven untouched existing escrow item:
    // Admin APPROVE alone is NOT proof of item not delivered!
    const reviewRes = engine.reviewRecoveryIncident('admin', recEntries[0].recoveryId, 'APPROVE');
    assert.equal(reviewRes.ok, false);
    if (!reviewRes.ok) {
      assert.equal(reviewRes.error.code, 'READ_ONLY_MODE');
    }

    // Admin reviews and REJECTS (writes off) ambiguous incident after investigation
    assert.ok(engine.reconcileFencedOperation('admin', recEntries[0].opId, 'RESOLVE', 'Test confirms failed delivery; audited write-off').ok);
    const rejectRes = engine.reviewRecoveryIncident('admin', recEntries[0].recoveryId, 'REJECT');
    assert.equal(rejectRes.ok, true);
    assert.equal(engine.getRecoveryEntries('buyer_q')[0].status, 'WRITTEN_OFF');

    // Restore inventory delivery
    inventory.throwOnAddItem = false;

    // Buyer claim must still fail (no dupe creation!)
    const claimRes = engine.claimRecoveryItem('buyer_q', recEntries[0].recoveryId);
    assert.equal(claimRes.ok, false);

    // No duplicate pickaxe created in the world: physical conservation holds!
    let totalPickaxes = 0;
    for (const inv of inventory.inventories.values()) {
      for (const it of inv.items) {
        if (it.typeId === 'minecraft:netherite_pickaxe') totalPickaxes += it.amount;
      }
    }
    assert.equal(totalPickaxes, 0); // throwOnAddItem simulated early throw before add
  });

  it('guarantees 100% clone fidelity across inventory and escrow boundaries', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    engine.claimStall('seller_f', 'stall_f', 'Fidelity Stall', { dimension: 'overworld', x: 0, y: 0, z: 0 });
    const sInv = inventory.getOrCreateInventory('seller_f');

    const complexItem: MockItemStack = {
      id: 'custom_sword_99',
      typeId: 'minecraft:diamond_sword',
      amount: 1,
      nameTag: '§bDragon Slayer',
      damage: 15,
      maxDamage: 1561,
      enchantments: [
        { id: 'sharpness', level: 5 },
        { id: 'unbreaking', level: 3 },
        { id: 'mending', level: 1 },
      ],
      lore: ['Forged in the end', 'Soulbound: True'],
      customTags: {
        creator: 'DragonMaster',
        killCount: 42,
        nested: { tier: 'mythic' },
      },
    };
    sInv.items.push(complexItem);

    const listRes = engine.listLot('seller_f', 'stall_f', complexItem, 300, 1);
    assert.equal(listRes.ok, true);
    const lotId = listRes.ok ? listRes.value.lotId : '';

    // Buyer purchases the item
    inventory.getOrCreateInventory('buyer_f').diamonds = 30;
    engine.deposit('buyer_f', 30);
    const buyRes = engine.buyLot('buyer_f', lotId);
    assert.equal(buyRes.ok, true);

    const bInv = inventory.getOrCreateInventory('buyer_f');
    assert.equal(bInv.items.length, 1);
    const delivered = bInv.items[0];

    // Verify 100% fidelity:
    assert.equal(delivered.typeId, 'minecraft:diamond_sword');
    assert.equal(delivered.nameTag, '§bDragon Slayer');
    assert.equal(delivered.damage, 15);
    assert.equal(delivered.maxDamage, 1561);
    assert.deepEqual(delivered.enchantments, [
      { id: 'sharpness', level: 5 },
      { id: 'unbreaking', level: 3 },
      { id: 'mending', level: 1 },
    ]);
    assert.deepEqual(delivered.lore, ['Forged in the end', 'Soulbound: True']);
    assert.deepEqual(delivered.customTags, {
      creator: 'DragonMaster',
      killCount: 42,
      nested: { tier: 'mythic' },
    });
  });

  it('admin forecloses stall and moves active lot items to owner quarantine queue', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    engine.claimStall('seller_delinquent', 'stall_delinquent', 'Abandoned Stall', {
      dimension: 'overworld',
      x: 0,
      y: 0,
      z: 0,
    });
    const sInv = inventory.getOrCreateInventory('seller_delinquent');
    sInv.items.push({ id: 'item_1', typeId: 'minecraft:diamond', amount: 5 });
    sInv.items.push({ id: 'item_2', typeId: 'minecraft:emerald', amount: 10 });

    engine.listLot('seller_delinquent', 'stall_delinquent', sInv.items[0], 50, 5);
    engine.listLot('seller_delinquent', 'stall_delinquent', sInv.items[0], 30, 10);

    // Admin forecloses stall
    const forecloseRes = engine.forecloseStall('admin_op', 'stall_delinquent', 'Inactivity for 30 days');
    assert.equal(forecloseRes.ok, true);
    if (forecloseRes.ok) {
      assert.equal(forecloseRes.value.lotsForeclosed, 2);
      assert.equal(forecloseRes.value.quarantinedItemCount, 15);
    }

    // Stall is now deleted / unclaimed
    assert.equal(engine.getLedger().stalls.get('stall_delinquent')?.status, 'DRAINING');

    // Items are in owner's recovery queue
    const recEntries = engine.getRecoveryEntries('seller_delinquent');
    assert.equal(recEntries.length, 2);
    assert.equal(recEntries[0].reason, 'STALL_FORECLOSED: Inactivity for 30 days');
  });

  it('bounds rolling audit log and tracks before/after revisions', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    // Bounded audit log of 5 entries
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, {
      maxAuditLogEntries: 5,
    });
    engine.initialize();

    inventory.getOrCreateInventory('audit_user').diamonds = 50;

    // Perform 8 deposits
    for (let i = 0; i < 8; i++) {
      engine.deposit('audit_user', 1);
    }

    const log = engine.getAuditLog();
    assert.equal(log.length, 5); // Capped at maxAuditLogEntries

    // Verify last operation tracked before/after revisions
    const lastOp = log[log.length - 1];
    assert.equal(lastOp.type, 'DEPOSIT');
    assert.notEqual(lastOp.beforeRevisions['audit_user'], undefined);
    assert.notEqual(lastOp.afterRevisions['audit_user'], undefined);
    assert.equal(lastOp.afterRevisions['audit_user'], lastOp.beforeRevisions['audit_user'] + 1);
  });

  it('detects concurrent lock contention under deterministic resource locking', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    engine.claimStall('merchant_lock', 'stall_lock', 'Lock Stall', {
      dimension: 'overworld',
      x: 0,
      y: 0,
      z: 0,
    });

    // Acquire lock directly on merchant account to simulate concurrent in-flight lock
    const locker = (engine as any).locker;
    const release = locker.acquire(['acc:merchant_lock']);

    // Attempting an operation on the locked account throws LOCK_CONTENTION
    assert.throws(
      () => {
        engine.renameStall('merchant_lock', 'stall_lock', 'New Name');
      },
      (err: any) => {
        assert.equal(err.code, 'LOCK_CONTENTION');
        return true;
      }
    );

    release();

    // After release, rename succeeds
    const res = engine.renameStall('merchant_lock', 'stall_lock', 'New Name');
    assert.equal(res.ok, true);
  });
});
