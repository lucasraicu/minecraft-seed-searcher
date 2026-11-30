import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {ROYAL_FREE_HOLD} from '../../src/core/financial_gateway.js';
import { EconomyEngine } from '../../src/core/engine.js';
import { MockEscrowPort, MockInventoryPort, MockStoragePort, type MockItemStack } from './mock_ports.js';

function fixture() {
  const storage = new MockStoragePort(), escrow = new MockEscrowPort(), inventory = new MockInventoryPort();
  const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'cow' });
  assert.equal(engine.initialize().ok, true);
  return { storage, escrow, inventory, engine };
}

describe('Selected COW engine development integration', () => {
  it('free card activation is idempotent, durable and assigns no stall/storage', () => {
    const f = fixture();f.engine.getOrCreateAccount('newcomer', 'Newcomer');
    assert.equal(f.engine.activateBankCard('newcomer').ok, true);
    const generation = f.engine.getLedger().generation;
    assert.equal(f.engine.activateBankCard('newcomer').ok, true);
    assert.equal(f.engine.getLedger().generation, generation);
    assert.equal(f.engine.getAccount('newcomer')?.coins, 0);
    assert.equal(f.engine.getLedger().stalls.size, 0);
    const cold = new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
    assert.equal(cold.initialize().ok, true);
    assert.equal(cold.getAccount('newcomer')?.bankCardActivated, true);
    assert.equal(cold.getLedger().stalls.size, 0);
  });
  it('uses two actual metadata publications for a financial operation and reloads mutable balances', t => {
    t.mock.method(Date,'now',()=>Date.UTC(2026,10,30,14)); // Regular draw funding day.
    const f = fixture();
    f.engine.getOrCreateAccount('miner', 'Miner');
    const phases: string[] = [];
    const save = f.storage.saveShard.bind(f.storage);
    f.storage.saveShard = (key, raw) => { if (key === 'econ_meta') phases.push(JSON.parse(raw).phase); save(key, raw); };
    f.inventory.getOrCreateInventory('miner').diamonds = 5;
    const result = f.engine.deposit('miner', 5);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(phases, ['INTENT', 'FINAL']);
    assert.equal(f.inventory.getOrCreateInventory('miner').diamonds, 0);
    const cold = new EconomyEngine<MockItemStack>(f.storage, f.escrow, f.inventory, { storageBackend: 'cow' });
    const restarted = cold.initialize();
    assert.equal(restarted.ok, true, JSON.stringify(restarted));
    assert.equal(cold.getAccount('miner')?.coins, 50);
    assert.equal(cold.withdrawDiamonds('miner', 2).ok, true);
    assert.equal(cold.getAccount('miner')?.coins, 28);
    assert.equal(cold.getLedger().monetary.lotteryPotCoins, 2);
    assert.equal(cold.getDiagnostics().invariantHolds, true);
  });

  it('migrates validated schema2 balances and preserves legacy metadata without erasing old shards', () => {
    const storage = new MockStoragePort(), escrow = new MockEscrowPort(), inventory = new MockInventoryPort();
    const old = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    assert.equal(old.initialize().ok, true);
    inventory.getOrCreateInventory('legacy').diamonds = 4;
    assert.equal(old.deposit('legacy', 4).ok, true);
    const oldMeta = storage.loadShard('econ_meta');
    const oldKeys = storage.listShardKeys('econ_acc_');
    const next = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'cow' });
    assert.equal(next.initialize().ok, true);
    assert.equal(next.getAccount('legacy')?.coins, 40);
    assert.equal(storage.loadShard('econ_migration_legacy_meta'), oldMeta);
    for (const key of oldKeys) assert.notEqual(storage.loadShard(key), null);
    assert.equal(JSON.parse(storage.loadShard('econ_meta')!).schemaVersion, 3);
    const cold = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'cow' });
    assert.equal(cold.initialize().ok, true);
    assert.equal(cold.getAccount('legacy')?.coins, 40);
  });

  it('fences intent publication failure before removing diamonds', () => {
    const f = fixture();f.engine.getOrCreateAccount('miner', 'Miner');
    f.inventory.getOrCreateInventory('miner').diamonds = 3;
    const save = f.storage.saveShard.bind(f.storage);
    f.storage.saveShard = (key, raw) => { if (key === 'econ_meta') throw new Error('intent unavailable'); save(key, raw); };
    assert.equal(f.engine.deposit('miner', 3).ok, false);
    assert.equal(f.inventory.getOrCreateInventory('miner').diamonds, 3);
    assert.equal(f.engine.isFrozen(), true);
  });

  it('restart after final publication failure retains intent fencing instead of inventing a refund', () => {
    const f = fixture();f.engine.getOrCreateAccount('miner', 'Miner');
    f.inventory.getOrCreateInventory('miner').diamonds = 3;
    const save = f.storage.saveShard.bind(f.storage);
    f.storage.saveShard = (key, raw) => {
      if (key === 'econ_meta' && JSON.parse(raw).phase === 'FINAL') throw new Error('final unavailable');
      save(key, raw);
    };
    assert.equal(f.engine.deposit('miner', 3).ok, false);
    assert.equal(f.inventory.getOrCreateInventory('miner').diamonds, 0);
    f.storage.saveShard = save;
    const cold = new EconomyEngine<MockItemStack>(f.storage, f.escrow, f.inventory, { storageBackend: 'cow' });
    assert.equal(cold.initialize().ok, true);
    assert.equal(cold.getAccount('miner')?.coins, 0);
    assert.equal(cold.isAccountFenced('miner'), true);
    assert.equal(cold.deposit('miner', 1).ok, false);
  });

  it('rejects a corrupt legacy reserve without publishing COW metadata', () => {
    const storage = new MockStoragePort(), inventory = new MockInventoryPort(), escrow = new MockEscrowPort();
    const old = new EconomyEngine(storage, escrow, inventory);old.initialize();
    const raw = JSON.parse(storage.loadShard('econ_meta')!);raw.reserveDiamonds = 10;
    storage.saveShard('econ_meta', JSON.stringify(raw));
    const corrupt = storage.loadShard('econ_meta');
    const next = new EconomyEngine(storage, escrow, inventory, { storageBackend: 'cow' });
    assert.equal(next.initialize().ok, false);
    assert.equal(storage.loadShard('econ_meta'), corrupt);
    assert.equal(storage.loadShard('econ_migration_legacy_meta'), null);
  });

  it('child-page write loss fails before custody without advancing authoritative metadata', () => {
    const f = fixture();f.engine.getOrCreateAccount('miner', 'Miner');
    f.inventory.getOrCreateInventory('miner').diamonds = 2;
    const before = f.storage.loadShard('econ_meta');
    const save = f.storage.saveShard.bind(f.storage);
    f.storage.saveShard = (key, raw) => { if (key.startsWith('econ_p_')) return; save(key, raw); };
    assert.equal(f.engine.deposit('miner', 2).ok, false);
    assert.equal(f.inventory.getOrCreateInventory('miner').diamonds, 2);
    assert.equal(f.storage.loadShard('econ_meta'), before);
    assert.equal(f.engine.isFrozen(), true);
  });

  it('restart never trusts corrupted balances; verified previous intent stays account-fenced', () => {
    const f = fixture();f.engine.getOrCreateAccount('miner', 'Miner');
    f.inventory.getOrCreateInventory('miner').diamonds = 2;
    assert.equal(f.engine.deposit('miner', 2).ok, true);
    const meta = JSON.parse(f.storage.loadShard('econ_meta')!);
    const root = JSON.parse(f.storage.loadShard(meta.currentRootKey)!);
    const accountPage = root.categoryRoots.econ_acc.pageKey;
    f.storage.saveShard(accountPage, f.storage.loadShard(accountPage)!.replace('20', '30'));
    const cold = new EconomyEngine(f.storage, f.escrow, f.inventory, { storageBackend: 'cow' });
    const recovered = cold.initialize();
    if (recovered.ok) {
      // Recovery is allowed to fall back to a verified previous INTENT root.
      // Its uncertain inventory operation must remain fenced, not replayed/refunded.
      assert.equal(cold.isAccountFenced('miner'), true);
      assert.equal(cold.getAccount('miner')?.coins, 0);
      assert.ok(cold.getLedger().operations.some(op => op.status === 'QUARANTINED'));
      assert.equal(cold.deposit('miner', 1).ok, false);
    } else assert.equal(cold.getLedger().corrupted, true);
  });

  it('a stored COW root remains readable when a caller omits the backend option on restart', () => {
    const f = fixture();f.engine.getOrCreateAccount('miner', 'Miner');
    f.inventory.getOrCreateInventory('miner').diamonds = 2;
    assert.equal(f.engine.deposit('miner', 2).ok, true);
    const cold = new EconomyEngine(f.storage, f.escrow, f.inventory);
    assert.equal(cold.initialize().ok, true);
    assert.equal(cold.getAccount('miner')?.coins, 20);
    assert.equal(cold.withdrawDiamonds('miner', 1).ok, true);
    assert.equal(JSON.parse(f.storage.loadShard('econ_meta')!).schemaVersion, 3);
  });

  it('bounded garbage collection removes stale pages while retaining both committed roots across interleaved commits', () => {
    const f = fixture();f.engine.getOrCreateAccount('miner', 'Miner');
    f.inventory.getOrCreateInventory('miner').diamonds = 2;
    assert.equal(f.engine.deposit('miner', 2).ok, true);
    for (let i=0;i<12;i++) { f.engine.getAccount('miner')!.displayName=`Miner ${i}`;f.engine.commit(); }
    let swept=0;
    for(let i=0;i<100;i++) {
      if(i===5) { f.engine.getAccount('miner')!.displayName='Latest';f.engine.commit(); }
      const step=f.engine.collectStorageGarbage();assert.ok(step.swept<=20);swept+=step.swept;
      if(step.phase==='IDLE'&&i>5)break;
    }
    assert.ok(swept>0);
    const meta=JSON.parse(f.storage.loadShard('econ_meta')!);
    assert.notEqual(f.storage.loadShard(meta.currentRootKey),null);assert.notEqual(f.storage.loadShard(meta.previousRootKey),null);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
    assert.equal(cold.initialize().ok,true);assert.equal(cold.getAccount('miner')?.coins,20);
    assert.equal(cold.getAccount('miner')?.displayName,'Latest');
  });
});


it('routes a Saturday withdrawal fee to the Treasury and restores the backed balances', t=>{
 t.mock.method(Date,'now',()=>Date.UTC(2026,10,21,14));
 const f=fixture();f.engine.getOrCreateAccount('miner','Miner');f.inventory.getOrCreateInventory('miner').diamonds=5;
 assert.equal(f.engine.deposit('miner',5).ok,true);
 assert.equal(f.engine.withdrawDiamonds('miner',2).ok,true);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
 assert.equal(cold.initialize().ok,true);
 assert.equal(cold.getAccount('miner')?.coins,28);
 assert.equal(cold.getLedger().monetary.lotteryPotCoins,0);
 assert.equal(cold.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins,2);
 assert.equal(cold.getDiagnostics().invariantHolds,true);
});
