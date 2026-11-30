import { describe,it } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyEngine } from '../../src/core/engine.js';
import { MockStoragePort,MockInventoryPort,MockEscrowPort,type MockItemStack } from './mock_ports.js';

function fixture(){
  const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort();
  const engine=new EconomyEngine<MockItemStack>(storage,escrow,inventory,{storageBackend:'cow'});
  assert.equal(engine.initialize().ok,true);
  engine.getOrCreateAccount('seller','Seller');engine.getOrCreateAccount('buyer','Buyer');
  inventory.getOrCreateInventory('buyer').diamonds=100;assert.equal(engine.deposit('buyer',100).ok,true);
  inventory.getOrCreateInventory('seller').diamonds=1;assert.equal(engine.deposit('seller',1).ok,true);
  assert.equal(engine.claimStall('seller','stall','Seller',{dimension:'minecraft:overworld',x:0,y:64,z:0}).ok,true);
  function list(price=5,count=1){const item:MockItemStack={id:`stock_${engine.getLedger().lots.size}`,typeId:'minecraft:carrot',amount:count};
    inventory.getOrCreateInventory('seller').items.push(item);const result=engine.listLot('seller','stall',item,price,count);
    assert.equal(result.ok,true);if(!result.ok)throw new Error(result.error.message);return result.value.lotId;}
  return {engine,storage,escrow,inventory,list};
}
describe('Verified sale settlement, tax carry and receipts',()=>{
  it('four 5-coin sales charge one coin total tax, persist carry and keep exact gross/net totals',t => {
    t.mock.method(Date,'now',()=>Date.UTC(2026,10,30,14)); // Regular draw funding day.
    const f=fixture();const initialFund=f.engine.getLedger().monetary.lotteryPotCoins;
    for(let i=0;i<4;i++)assert.equal(f.engine.buyLot('buyer',f.list()).ok,true);
    const seller=f.engine.getAccount('seller')!;
    assert.equal(seller.pendingCoins,19);assert.equal(seller.lifetimeSalesCoins,20);assert.equal(seller.marketTaxRemainder,0);
    assert.deepEqual(seller.recentSales!.map(r=>r.taxCoins),[0,0,0,1]);
    assert.equal(seller.unreadSaleCount,4);assert.equal(seller.unreadSaleGrossCoins,20);assert.equal(seller.unreadSaleNetCoins,19);
    assert.equal(f.engine.getLedger().monetary.lotteryPotCoins,initialFund+1);assert.equal(f.engine.getLedger().monetary.publicHeldCoins,0);
    const cold=new EconomyEngine<MockItemStack>(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
    assert.equal(cold.initialize().ok,true);assert.deepEqual(cold.getAccount('seller')?.recentSales,seller.recentSales);
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('keeps only 20 detailed receipts while preserving unread totals beyond the receipt window',()=>{
    const f=fixture();
    for(let i=0;i<25;i++)assert.equal(f.engine.buyLot('buyer',f.list(1)).ok,true);
    const seller=f.engine.getAccount('seller')!;
    assert.equal(seller.recentSales!.length,20);assert.equal(seller.recentSales![0].completionSequence,6);
    assert.equal(seller.salesCompletionSequence,25);assert.equal(seller.unreadSaleCount,25);
    assert.equal(seller.unreadSaleGrossCoins,25);assert.equal(seller.marketTaxRemainder,5);
  });
  it('uncertain delivery holds buyer funds and never awards verified sales or a completed receipt',()=>{
    const f=fixture();const lot=f.list(20);const add=f.inventory.addItem.bind(f.inventory);
    f.inventory.addItem=()=>{throw new Error('unproven delivery');};
    const result=f.engine.buyLot('buyer',lot);assert.equal(result.ok,true);if(result.ok)assert.equal(result.value.quarantined,true);
    f.inventory.addItem=add;
    assert.equal(f.engine.getAccount('seller')?.pendingCoins,0);assert.equal(f.engine.getAccount('seller')?.lifetimeSalesCoins,0);
    assert.equal(f.engine.getAccount('seller')?.recentSales?.length??0,0);assert.equal(f.engine.getLedger().monetary.publicHeldCoins,20);
    const cold=new EconomyEngine<MockItemStack>(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
    assert.equal(cold.initialize().ok,true);assert.equal(cold.getLedger().monetary.publicHeldCoins,20);
    assert.equal(cold.getAccount('seller')?.lifetimeSalesCoins,0);assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('partial delivery settles earnings and tax once only after the final proven remainder is collected',t => {
    t.mock.method(Date,'now',()=>Date.UTC(2026,10,30,14)); // Regular draw funding day.
    const f=fixture(),lot=f.list(20,3);const add=f.inventory.addItem.bind(f.inventory);
    f.inventory.addItem=(owner,item)=>{
      add(owner,{...item,amount:1});
      return {success:false,overflowCount:2,deliveredCount:1,remainderCount:2,remainderItem:{...item,amount:2}};
    };
    const bought=f.engine.buyLot('buyer',lot);assert.equal(bought.ok,true);if(!bought.ok)throw new Error(bought.error.message);
    assert.equal(bought.value.quarantined,true);assert.equal(f.engine.getAccount('seller')?.pendingCoins,0);
    f.inventory.addItem=add;
    const claimed=f.engine.claimRecoveryItem('buyer',bought.value.recoveryId!);assert.equal(claimed.ok,true,JSON.stringify(claimed));
    assert.equal(f.engine.getAccount('seller')?.pendingCoins,19);assert.equal(f.engine.getAccount('seller')?.recentSales?.length,1);
    assert.equal(f.engine.getLedger().monetary.publicHeldCoins,0);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
    assert.equal(f.engine.claimRecoveryItem('buyer',bought.value.recoveryId!).ok,false);
    assert.equal(f.engine.getAccount('seller')?.pendingCoins,19);
  });
  it('acknowledges only the captured unread range while newer sales remain unread',()=>{
    const f=fixture();assert.equal(f.engine.buyLot('buyer',f.list()).ok,true);
    const captured=f.engine.captureSaleNotice('seller')!;
    assert.equal(f.engine.buyLot('buyer',f.list()).ok,true);
    assert.equal(f.engine.acknowledgeSaleNotice('seller',captured).ok,true);
    assert.equal(f.engine.getAccount('seller')?.unreadSaleCount,1);
    assert.equal(f.engine.getAccount('seller')?.unreadSaleGrossCoins,5);
    assert.equal(f.engine.acknowledgeSaleNotice('seller',captured).ok,false);
    assert.equal(f.engine.acknowledgeSaleNotice('seller',{...f.engine.captureSaleNotice('seller')!}).ok,false);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    assert.equal(cold.getAccount('seller')?.unreadSaleCount,1);
  });
  it('public send attempt is saved once and cannot repeat after restart or lost chat delivery',()=>{
    const f=fixture();assert.equal(f.engine.buyLot('buyer',f.list()).ok,true);
    const claim=f.engine.claimNextSaleAnnouncement();assert.equal(claim.ok,true);
    if(!claim.ok||!claim.value)throw new Error('Missing announcement');
    assert.equal(claim.value.priceCoins,5);assert.equal(claim.value.buyerDisplayName,'Buyer');
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    assert.deepEqual(cold.claimNextSaleAnnouncement(),{ok:true,value:null});
    assert.equal(cold.getAccount('seller')?.recentSales?.length,1);
  });
});
