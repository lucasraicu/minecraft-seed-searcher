import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyEngine } from '../../src/core/engine.js';
import { MockEscrowPort, MockInventoryPort, MockStoragePort, type MockItemStack } from './mock_ports.js';

describe('EconomyEngine - Accounts and Identities', () => {
  it('creates and retrieves accounts with sanitized display names', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);

    const initRes = engine.initialize();
    assert.equal(initRes.ok, true);

    // Create account with color codes and extra whitespace
    const account = engine.getOrCreateAccount('player_uuid_1', '  §a§lMiner§rSteve  ');
    assert.equal(account.accountId, 'player_uuid_1');
    assert.equal(account.displayName, 'MinerSteve');
    assert.equal(account.coins, 0);
    assert.equal(account.revision, 1);
    assert.equal(account.firstListingMilestonePending, false);
    assert.equal(account.hasListedBefore, false);

    // Fetch existing account
    const fetched = engine.getAccount('player_uuid_1');
    assert.notEqual(fetched, null);
    assert.equal(fetched?.displayName, 'MinerSteve');

    // Update display name
    const updateRes = engine.updateDisplayName('player_uuid_1', '§cRed§6Steve');
    assert.equal(updateRes.ok, true);
    if (updateRes.ok) {
      assert.equal(updateRes.value.displayName, 'RedSteve');
      assert.equal(updateRes.value.revision, 2);
    }
  });

  it('queries account balances and derived diamond equivalent', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    const account = engine.getOrCreateAccount('player_uuid_2', 'Alex');
    account.coins = 57; // 57 coins = 5 diamonds + 7 coins remainder

    const balRes = engine.getBalance('player_uuid_2');
    assert.equal(balRes.ok, true);
    if (balRes.ok) {
      assert.equal(balRes.value.coins, 57);
      assert.equal(balRes.value.diamondEquivalent, 5);
      assert.equal(balRes.value.firstListingMilestonePending, false);
    }
  });

  it('credits offline accounts and persists changes across reconnects', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    // Setup an offline seller who is not currently online in inventory
    const sellerAccount = engine.getOrCreateAccount('offline_seller_1', 'Hermit');
    sellerAccount.coins = 100;
    engine.getLedger().reserveDiamonds = 10;
    engine.commit();

    // Query balance directly from world ledger
    const bal1 = engine.getBalance('offline_seller_1');
    assert.equal(bal1.ok, true);
    if (bal1.ok) {
      assert.equal(bal1.value.coins, 100);
    }

    // Simulate reload from persistent storage
    const engineFresh = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engineFresh.initialize();
    const reloaded = engineFresh.getAccount('offline_seller_1');
    assert.notEqual(reloaded, null);
    assert.equal(reloaded?.coins, 100);
    assert.equal(reloaded?.displayName, 'Hermit');
  });

  it('computes accurate leaderboard rankings and top summaries', () => {
    const storage = new MockStoragePort();
    const escrow = new MockEscrowPort();
    const inventory = new MockInventoryPort();
    const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    engine.initialize();

    const p1 = engine.getOrCreateAccount('p1', 'Alice');
    p1.coins = 500;
    const p2 = engine.getOrCreateAccount('p2', 'Bob');
    p2.coins = 1200;
    const p3 = engine.getOrCreateAccount('p3', 'Charlie');
    p3.coins = 350;
    const p4 = engine.getOrCreateAccount('p4', 'Dave');
    p4.coins = 80;
    const p5 = engine.getOrCreateAccount('p5', 'Eve');
    p5.coins = 900;
    const p6 = engine.getOrCreateAccount('p6', 'Frank');
    p6.coins = 20;
    engine.commit();

    const topHolo = engine.getHologramTopAccounts();
    assert.equal(topHolo.length, 3);
    assert.equal(topHolo[0].displayName, 'Bob');
    assert.equal(topHolo[0].coins, 1200);
    assert.equal(topHolo[0].diamondEquivalent, 120);
    assert.equal(topHolo[1].displayName, 'Eve');
    assert.equal(topHolo[1].coins, 900);
    assert.equal(topHolo[2].displayName, 'Alice');
    assert.equal(topHolo[2].coins, 500);

    const topChat = engine.getChatTopAccounts();
    assert.equal(topChat.length, 5);
    assert.equal(topChat[3].displayName, 'Charlie');
    assert.equal(topChat[4].displayName, 'Dave');
  });
});
