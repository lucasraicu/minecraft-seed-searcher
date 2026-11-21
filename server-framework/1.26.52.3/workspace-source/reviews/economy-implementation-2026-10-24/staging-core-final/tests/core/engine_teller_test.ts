import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyEngine } from '../../src/core/engine.js';
import { MockEscrowPort, MockInventoryPort, MockStoragePort, type MockItemStack } from './mock_ports.js';

describe('EconomyEngine - Teller (1:10 Ratio, Leftovers & Conservation)', () => {
  it('deposits diamonds at 1:10 ratio and preserves reserve invariant', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    // Give player 5 diamonds in inventory
    const playerInv = inventory.getOrCreateInventory('miner_1');
    playerInv.diamonds = 5;

    // Deposit 5 diamonds -> should get 50 coins
    const depRes = engine.deposit('miner_1', 5);
    assert.equal(depRes.ok, true);
    if (depRes.ok) {
      assert.equal(depRes.value.coinsCredited, 50);
      assert.equal(depRes.value.newBalanceCoins, 50);
      assert.equal(depRes.value.reserveDiamonds, 5);
      assert.equal(depRes.value.diamondCount, 5);
    }

    assert.equal(playerInv.diamonds, 0);

    const diag = engine.getDiagnostics();
    assert.equal(diag.invariantHolds, true);
    assert.equal(diag.totalCoins, 50);
    assert.equal(diag.reserveDiamonds, 5);
    assert.equal(diag.discrepancyCoins, 0);
  });

  it('rejects deposit if player lacks requested diamonds', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    const playerInv = inventory.getOrCreateInventory('miner_2');
    playerInv.diamonds = 2;

    const depRes = engine.deposit('miner_2', 3);
    assert.equal(depRes.ok, false);
    if (!depRes.ok) {
      assert.equal(depRes.error.code, 'INSUFFICIENT_ITEMS');
    }

    // Invariant holds, no balance added
    assert.equal(playerInv.diamonds, 2);
    assert.equal(engine.getAccount('miner_2')?.coins ?? 0, 0);
    assert.equal(engine.getDiagnostics().reserveDiamonds, 0);
  });

  it('withdraws diamonds with leftover remainder remaining in balance', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    // Player deposits 5 diamonds -> 50 coins
    const playerInv = inventory.getOrCreateInventory('player_leftover');
    playerInv.diamonds = 5;
    engine.deposit('player_leftover', 5);

    // Withdraw 25 coins:
    // 25 / 10 = 2 diamonds dispensed (20 coins debited)
    // 5 coins remainder stays in balance!
    const withRes = engine.withdraw('player_leftover', 25);
    assert.equal(withRes.ok, true);
    if (withRes.ok) {
      assert.equal(withRes.value.diamondCountDispensed, 2);
      assert.equal(withRes.value.coinsDebited, 20);
      assert.equal(withRes.value.remainderCoins, 5);
      assert.equal(withRes.value.newBalanceCoins, 30); // 50 - 20 = 30 coins left
      assert.equal(withRes.value.reserveDiamonds, 3); // 5 - 2 = 3 diamonds left
    }

    assert.equal(playerInv.diamonds, 2);

    const diag = engine.getDiagnostics();
    assert.equal(diag.invariantHolds, true);
    assert.equal(diag.totalCoins, 30);
    assert.equal(diag.reserveDiamonds, 3);
  });

  it('rejects withdrawal if inventory has no capacity BEFORE taking coins', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    const playerInv = inventory.getOrCreateInventory('full_inv_player');
    playerInv.diamonds = 10;
    engine.deposit('full_inv_player', 10); // now 100 coins, 10 reserve diamonds

    // Fill player inventory completely with 36 dummy items
    playerInv.capacitySlots = 36;
    playerInv.diamonds = 0;
    for (let i = 0; i < 36; i++) {
      playerInv.items.push({
        id: `junk_${i}`,
        typeId: 'minecraft:dirt',
        amount: 64,
      });
    }

    // Attempt to withdraw 30 coins (requires 3 diamonds space)
    const withRes = engine.withdraw('full_inv_player', 30);
    assert.equal(withRes.ok, false);
    if (!withRes.ok) {
      assert.equal(withRes.error.code, 'INSUFFICIENT_ITEM_SPACE');
    }

    // Invariant and balance must remain completely untouched!
    const acc = engine.getAccount('full_inv_player');
    assert.equal(acc?.coins, 100);
    assert.equal(engine.getDiagnostics().reserveDiamonds, 10);
  });

  it('handles backed admin give and take in multiples of 10 preserving invariants', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    // Non-multiple of 10 rejected
    const badGive = engine.adminGiveCoins('admin', 'user_1', 15, 'Testing non-multiple');
    assert.equal(badGive.ok, false);
    if (!badGive.ok) {
      assert.equal(badGive.error.code, 'INVALID_AMOUNT');
    }

    // Valid give: 100 coins (+10 reserve diamonds)
    const giveRes = engine.adminGiveCoins('admin', 'user_1', 100, 'Starting grant');
    assert.equal(giveRes.ok, true);
    if (giveRes.ok) {
      assert.equal(giveRes.value.amountCoins, 100);
      assert.equal(giveRes.value.reserveChangeDiamonds, 10);
      assert.equal(giveRes.value.newBalanceCoins, 100);
      assert.equal(giveRes.value.newReserveDiamonds, 10);
    }

    let diag = engine.getDiagnostics();
    assert.equal(diag.invariantHolds, true);
    assert.equal(diag.totalCoins, 100);
    assert.equal(diag.reserveDiamonds, 10);

    // Valid take: 40 coins (-4 reserve diamonds)
    const takeRes = engine.adminTakeCoins('admin', 'user_1', 40, 'Correction');
    assert.equal(takeRes.ok, true);
    if (takeRes.ok) {
      assert.equal(takeRes.value.amountCoins, 40);
      assert.equal(takeRes.value.reserveChangeDiamonds, -4);
      assert.equal(takeRes.value.newBalanceCoins, 60);
      assert.equal(takeRes.value.newReserveDiamonds, 6);
    }

    diag = engine.getDiagnostics();
    assert.equal(diag.invariantHolds, true);
    assert.equal(diag.totalCoins, 60);
    assert.equal(diag.reserveDiamonds, 6);

    // Take more than account has -> rejected
    const excessTake = engine.adminTakeCoins('admin', 'user_1', 200, 'Overdraw');
    assert.equal(excessTake.ok, false);
    if (!excessTake.ok) {
      assert.equal(excessTake.error.code, 'INSUFFICIENT_FUNDS');
    }
  });
});
