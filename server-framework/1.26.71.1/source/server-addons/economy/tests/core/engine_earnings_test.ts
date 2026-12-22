import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyEngine } from '../../src/core/engine.js';
import { computeChecksum, utf8ByteLength } from '../../src/core/storage.js';
import { MockStoragePort, MockEscrowPort, MockInventoryPort, type MockItemStack } from './mock_ports.js';

function setup() {
  const storage = new MockStoragePort(), escrow = new MockEscrowPort(), inventory = new MockInventoryPort();
  const engine = new EconomyEngine(storage, escrow, inventory);
  assert.ok(engine.initialize().ok);
  engine.getOrCreateAccount('seller', 'Seller');
  engine.getOrCreateAccount('buyer', 'Buyer');
  assert.ok(engine.adminGiveCoins('op', 'buyer', 100, 'test reserve').ok);
  assert.ok(engine.claimStall('seller', 'stall', 'Shop', {dimension:'overworld',x:0,y:64,z:0}).ok);
  const item: MockItemStack = {id:'stock',typeId:'minecraft:iron_ingot',amount:3};
  inventory.getOrCreateInventory('seller').items.push(item);
  const listing = engine.listLot('seller', 'stall', item, 70, 3);
  assert.ok(listing.ok);
  return {storage, escrow, inventory, engine, listing: listing.value};
}
function rewriteAccounts(storage: MockStoragePort, schema: number, edit: (a: any) => void) {
  const meta = JSON.parse(storage.shards.get('econ_meta')!);
  meta.schemaVersion = schema;
  for (const desc of meta.shards) {
    if (!desc.key.startsWith('econ_acc_')) continue;
    const accounts = JSON.parse(storage.shards.get(desc.key)!);
    accounts.forEach(edit);
    const raw = JSON.stringify(accounts);
    storage.shards.set(desc.key, raw);
    desc.checksum = computeChecksum(raw); desc.byteLength = utf8ByteLength(raw);
  }
  meta.metaChecksum = computeChecksum(JSON.stringify(meta.shards));
  storage.shards.set('econ_meta', JSON.stringify(meta));
}

describe('Pending earnings, wealth and schema migration', () => {
  it('credits offline sellers, ranks pending immediately, and collects once without changing wealth/reserve', () => {
    const {engine, storage, escrow, inventory, listing} = setup();
    assert.ok(engine.buyLot('buyer', listing.lotId, {expectedRevision:1,expectedPrice:70}).ok);
    const before = engine.getBalance('seller'); assert.ok(before.ok);
    assert.equal(before.value.coins, 0); assert.equal(before.value.pendingCoins, 70);
    assert.equal(before.value.lifetimeSalesCoins, 70);
    const ranks = engine.getLeaderboard();
    assert.equal(ranks[0].accountId, 'seller'); assert.equal(ranks[0].coins, 70);
    assert.equal(engine.withdraw('seller', 10).ok, false);
    const reload = new EconomyEngine(storage, escrow, inventory);
    assert.ok(reload.initialize().ok);
    assert.equal(reload.getAccount('seller')?.pendingCoins, 70);
    assert.ok(reload.collectEarnings('seller', before.value.revision).ok);
    assert.equal(reload.getAccount('seller')?.coins, 70);
    assert.equal(reload.getAccount('seller')?.pendingCoins, 0);
    assert.deepEqual(reload.getLeaderboard().map(e=>[e.accountId,e.rank,e.coins]), ranks.map(e=>[e.accountId,e.rank,e.coins]));
    assert.equal(reload.getDiagnostics().reserveDiamonds, 10);
    assert.equal(reload.getDiagnostics().invariantHolds, true);
    assert.equal(reload.collectEarnings('seller', before.value.revision).ok, false);
    const noop = reload.collectEarnings('seller'); assert.ok(noop.ok); assert.equal(noop.value.collectedCoins, 0);
  });
  it('rejects combined wealth overflow and takes available before pending', () => {
    const {engine, listing} = setup();
    assert.ok(engine.buyLot('buyer', listing.lotId, {expectedRevision:1,expectedPrice:70}).ok);
    assert.ok(engine.adminGiveCoins('op','seller', 30, 'test reserve').ok);
    assert.ok(engine.adminTakeCoins('op','seller', 50, 'test correction').ok);
    assert.equal(engine.getAccount('seller')?.coins, 0);
    assert.equal(engine.getAccount('seller')?.pendingCoins, 50);
    assert.equal(engine.adminGiveCoins('op','seller', 2_000_000_000, 'cap test').ok, false);
    assert.equal(engine.getDiagnostics().invariantHolds, true);
  });
  it('preserves competition ranks through collection with deterministic account tie ordering', () => {
    const {engine} = setup();
    const seller = engine.getAccount('seller')!, buyer = engine.getAccount('buyer')!;
    seller.pendingCoins = 50; buyer.coins = 50; engine.commit();
    assert.deepEqual(engine.getLeaderboard().map(e=>[e.accountId,e.rank]), [['buyer',1],['seller',1]]);
    assert.ok(engine.collectEarnings('seller').ok);
    assert.deepEqual(engine.getLeaderboard().map(e=>[e.accountId,e.rank]), [['buyer',1],['seller',1]]);
  });
  it('migrates checksummed version 1 balances without retroactive pending or rewriting IDs', () => {
    const {engine, storage, escrow, inventory} = setup();
    rewriteAccounts(storage, 1, a=>{delete a.pendingCoins;delete a.lifetimeSalesCoins;delete a.salesTrackedSince;});
    const generation = engine.getLedger().generation;
    const migrated = new EconomyEngine(storage, escrow, inventory);
    assert.ok(migrated.initialize().ok);
    assert.equal(migrated.getAccount('buyer')?.coins,100);
    assert.equal(migrated.getAccount('buyer')?.pendingCoins,0);
    assert.equal(migrated.getAccount('buyer')?.lifetimeSalesCoins,0);
    assert.ok(migrated.getAccount('buyer')!.salesTrackedSince > 0);
    assert.ok(migrated.getLedger().generation > generation);
    assert.equal(JSON.parse(storage.shards.get('econ_meta')!).schemaVersion,2);
    assert.equal(migrated.getDiagnostics().invariantHolds,true);
  });
  it('refuses malformed version 2 fields and bad version 1 reserve before any persistence', () => {
    for (const kind of ['missing','negative','fractional','overflow','legacy-reserve']) {
      const {storage, escrow, inventory} = setup();
      rewriteAccounts(storage, kind==='legacy-reserve'?1:2, a=>{
        if(kind==='missing') delete a.pendingCoins;
        if(kind==='negative') a.pendingCoins=-1;
        if(kind==='fractional') a.pendingCoins=0.5;
        if(kind==='overflow') a.pendingCoins=2_000_000_001;
        if(kind==='legacy-reserve') {a.coins+=10;delete a.pendingCoins;delete a.lifetimeSalesCoins;delete a.salesTrackedSince;}
      });
      const before = Array.from(storage.shards);
      const reload = new EconomyEngine(storage, escrow, inventory);
      assert.equal(reload.initialize().ok,false,kind);
      assert.deepEqual(Array.from(storage.shards),before,kind);
    }
  });
  it('fences failed collection final commits across restart without duplicating proceeds', () => {
    const {engine, storage, escrow, inventory, listing} = setup();
    assert.ok(engine.buyLot('buyer', listing.lotId, {expectedRevision:1,expectedPrice:70}).ok);
    const originalSave = storage.saveShard.bind(storage);
    let metaWrites=0;
    storage.saveShard=(key, data)=>{if(key==='econ_meta' && ++metaWrites===2) throw new Error('final commit interrupted');originalSave(key,data);};
    assert.equal(engine.collectEarnings('seller').ok,false);
    assert.equal(engine.isFrozen(),true);
    storage.saveShard=originalSave;
    const reload=new EconomyEngine(storage,escrow,inventory);
    assert.ok(reload.initialize().ok);
    assert.equal(reload.getAccount('seller')?.pendingCoins,70);
    assert.equal(reload.getAccount('seller')?.coins,0);
    assert.equal(reload.collectEarnings('seller').ok,false);
    assert.equal(reload.getDiagnostics().invariantHolds,true);
  });
});
