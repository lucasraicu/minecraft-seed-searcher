import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyEngine } from '../../src/core/engine.js';
import { MockEscrowPort, MockInventoryPort, MockStoragePort, type MockItemStack } from './mock_ports.js';

function fixture() {
  const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort();
  const engine=new EconomyEngine<MockItemStack>(storage,escrow,inventory,{storageBackend:'cow',maxBalanceCoins:100});
  assert.equal(engine.initialize().ok,true);
  engine.getOrCreateAccount('alice','Alice');engine.getOrCreateAccount('bob','Bob');
  inventory.getOrCreateInventory('alice').diamonds=10;assert.equal(engine.deposit('alice',10).ok,true);
  return {engine,storage,escrow,inventory};
}

describe('Durable account-to-account transfers',()=>{
  it('moves available coins exactly once and replays the original receipt after restart',()=>{
    const f=fixture();const before=f.engine.getLedger().reserveDiamonds;
    const first=f.engine.transferCoins('alice','bob',25,'1');assert.equal(first.ok,true);
    assert.deepEqual(f.engine.transferCoins('alice','bob',25,'1'),first);
    assert.equal(f.engine.getAccount('alice')?.coins,75);assert.equal(f.engine.getAccount('bob')?.coins,25);
    assert.equal(f.engine.getLedger().reserveDiamonds,before);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
    const cold=new EconomyEngine<MockItemStack>(f.storage,f.escrow,f.inventory,{storageBackend:'cow',maxBalanceCoins:100});
    assert.equal(cold.initialize().ok,true);assert.deepEqual(cold.transferCoins('alice','bob',25,'1'),first);
    assert.equal(cold.getAccount('bob')?.coins,25);
  });
  it('rejects identity/amount/revision conflicts and never creates a guessed recipient',()=>{
    const {engine}=fixture();
    assert.equal(engine.transferCoins('alice','alice',1,'1').ok,false);
    assert.equal(engine.transferCoins('alice','Alice',1,'1').ok,false);
    assert.equal(engine.getAccount('Alice'),null);
    assert.equal(engine.transferCoins('alice','bob',1.2,'1').ok,false);
    assert.equal(engine.transferCoins('alice','bob',10,'1',{sender:999,recipient:1}).ok,false);
    assert.equal(engine.transferCoins('alice','bob',10,'1').ok,true);
    assert.equal(engine.transferCoins('alice','bob',11,'1').ok,false);
    assert.equal(engine.getAccount('bob')?.coins,10);
  });
  it('recipient pending earnings count toward its cap',()=>{
    const {engine}=fixture();
    const alice=engine.getAccount('alice')!,bob=engine.getAccount('bob')!;
    alice.coins=100;bob.pendingCoins=90;engine.getLedger().reserveDiamonds=19;engine.commit();
    const over=engine.transferCoins('alice','bob',11,'1');assert.equal(over.ok,false);
    if(!over.ok)assert.equal(over.error.code,'BALANCE_OVERFLOW');
    assert.equal(engine.transferCoins('alice','bob',10,'1').ok,true);
    assert.equal(engine.transferCoins('bob','alice',11,'1').ok,false);
  });
  it('consumed nonces reject replay even after detailed audit entries are gone',()=>{
    const {engine}=fixture();assert.equal(engine.transferCoins('alice','bob',10,'1').ok,true);
    engine.getLedger().operations=[];engine.commit();
    assert.equal(engine.transferCoins('alice','bob',10,'1').ok,false);
    assert.equal(engine.transferCoins('alice','bob',10,'2').ok,true);
    assert.equal(engine.getAccount('bob')?.coins,20);
  });
  it('failed final publication leaves both accounts fenced on restart without partial persisted payment',()=>{
    const f=fixture();const save=f.storage.saveShard.bind(f.storage);
    f.storage.saveShard=(key,raw)=>{if(key==='econ_meta'&&JSON.parse(raw).phase==='FINAL')throw new Error('blocked final');save(key,raw);};
    assert.equal(f.engine.transferCoins('alice','bob',25,'1').ok,false);
    assert.equal(f.engine.isFrozen(),true);f.storage.saveShard=save;
    const cold=new EconomyEngine<MockItemStack>(f.storage,f.escrow,f.inventory,{storageBackend:'cow',maxBalanceCoins:100});
    assert.equal(cold.initialize().ok,true);
    assert.equal(cold.getAccount('alice')?.coins,100);assert.equal(cold.getAccount('bob')?.coins,0);
    assert.equal(cold.isAccountFenced('alice'),true);assert.equal(cold.isAccountFenced('bob'),true);
    assert.equal(cold.transferCoins('alice','bob',25,'1').ok,false);
  });
});
