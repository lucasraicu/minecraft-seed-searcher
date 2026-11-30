import { describe,it } from 'node:test';
import assert from 'node:assert/strict';
import { checkedCoinSum,emptyMonetaryState,validateMonetaryState,validatePublicHold } from '../../src/core/financial_state.js';
import { EconomyEngine } from '../../src/core/engine.js';
import { MockStoragePort,MockInventoryPort,MockEscrowPort } from './mock_ports.js';

describe('Persisted financial liabilities and burns',()=>{
  it('rejects offsetting negative/fractional fields and total overflow',()=>{
    for(const bad of [-1,0.1,NaN,Infinity,'1'])assert.throws(()=>validateMonetaryState({...emptyMonetaryState(),ticketBurnCoins:bad}));
    assert.throws(()=>checkedCoinSum([Number.MAX_SAFE_INTEGER,1],'overflow'));
    assert.throws(()=>validatePublicHold({holdId:'h',kind:'AUCTION_ESCROW',coins:10,status:'SETTLED',revision:1,createdAt:1}));
  });
  it('COW restart retains a backed auction hold and burned coins without minting available balance',()=>{
    const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
    const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});
    assert.equal(engine.initialize().ok,true);engine.getOrCreateAccount('bidder','Bidder');
    inventory.getOrCreateInventory('bidder').diamonds=10;assert.equal(engine.deposit('bidder',10).ok,true);
    const ledger=engine.getLedger();ledger.accounts.get('bidder')!.coins=75;
    ledger.monetary.ticketBurnCoins=5;ledger.monetary.publicHeldCoins=20;
    ledger.publicHolds.set('auction:1',{holdId:'auction:1',kind:'AUCTION_ESCROW',ownerAccountId:'bidder',coins:20,status:'HELD',revision:1,createdAt:1});
    engine.commit();assert.equal(engine.getDiagnostics().invariantHolds,true);
    const cold=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});
    assert.equal(cold.initialize().ok,true);assert.equal(cold.getAccount('bidder')?.coins,75);
    assert.equal(cold.getLedger().monetary.ticketBurnCoins,5);assert.equal(cold.getLedger().publicHolds.get('auction:1')?.coins,20);
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('declared holds cannot exceed or cancel against actual saved obligations',()=>{
    const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
    const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});engine.initialize();
    engine.getLedger().monetary.publicHeldCoins=10;
    assert.equal(engine.getLedger().checkInvariant().holds,false);
    assert.throws(()=>engine.commit());assert.equal(engine.isFrozen(),true);
  });
  it('diamond-unit withdrawal charges 11 coins, fills the 100 coin fund, then replenishes Treasury with overflow across restart',t => {
    t.mock.method(Date,'now',()=>Date.UTC(2026,10,30,14)); // Regular draw funding day.
    const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
    const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});engine.initialize();
    inventory.getOrCreateInventory('miner').diamonds=200;assert.equal(engine.deposit('miner',200).ok,true);
    const first=engine.withdrawDiamonds('miner',100);assert.equal(first.ok,true,JSON.stringify(first));
    if(first.ok){assert.equal(first.value.coinsDebited,1100);assert.equal(first.value.feeCoins,100);}
    assert.equal(engine.getLedger().monetary.lotteryPotCoins,100);assert.equal(engine.getLedger().monetary.withdrawalBurnCoins,0);
    assert.equal(engine.withdrawDiamonds('miner',1).ok,true);
    assert.equal(engine.getLedger().monetary.lotteryPotCoins,100);assert.equal(engine.getLedger().monetary.withdrawalBurnCoins,0);
    const cold=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    assert.equal(cold.getLedger().monetary.withdrawalBurnCoins,0);assert.equal(cold.getLedger().publicHolds.get('royal:free')?.coins,1);assert.equal(cold.getDiagnostics().invariantHolds,true);
    assert.equal(cold.withdrawDiamonds('miner',0.5).ok,false);
  });
});
