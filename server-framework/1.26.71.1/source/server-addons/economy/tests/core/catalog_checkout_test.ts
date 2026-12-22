import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {MockStoragePort,MockEscrowPort,MockInventoryPort,type MockItemStack} from './mock_ports.js';
function fixture(){
 const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort(),engine=new EconomyEngine<MockItemStack>(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);engine.installCatalogQualification(()=>true);
 assert.equal(engine.claimStall('seller','stall','Trail Supplies',{dimension:'minecraft:overworld',x:0,y:65,z:0},{tier:20,skipFee:true}).ok,true);
 const items:MockItemStack[]=[{id:'arrows',typeId:'minecraft:arrow',amount:64},{id:'shield',typeId:'minecraft:shield',amount:1,nameTag:'Original shield',damage:7,lore:['Keep original'],customTags:{native:'opaque'}}];inventory.getOrCreateInventory('seller').items.push(...items);
 const listed=engine.listPack('seller','stall','Hunting Pack',items.map(item=>({item,count:item.amount})),20);assert.equal(listed.ok,true,JSON.stringify(listed));if(!listed.ok)throw Error('Fixture listing failed');
 inventory.getOrCreateInventory('buyer').diamonds=10;assert.equal(engine.deposit('buyer',10).ok,true);
 return {engine,storage,escrow,inventory,items,lot:engine.getLedger().lots.get(listed.value.lotId)!};
}
function extraCopies(f:ReturnType<typeof fixture>,copies:number){
 for(let i=1;i<copies;i++){const keys=f.items.map((item,index)=>{const key=`esc_extra_${i}_${index}`;f.escrow.reserve(key,'stall');f.escrow.deposit(key,{...item,id:`copy_${i}_${index}`});return key;});f.lot.catalog!.stock.push({copyId:`extra_${i}`,escrowSlotKeys:keys});}f.engine.commit();
}
function collect(engine:EconomyEngine<MockItemStack>,id:string){let count=0;for(let i=0;i<96;i++){const result=engine.claimRecoveryItem('buyer',id);assert.equal(result.ok,true,JSON.stringify(result));if(!result.ok)throw Error('Collection failed');count+=result.value.count;if(!result.value.moreRemaining)return count;}throw Error('Collection did not finish');}
test('one BUY reserves complete exact stock and real payment before delivery; seller tax and history settle only after the last component',()=>{
 const f=fixture(),buy=f.engine.buyLot('buyer',f.lot.lotId,{expectedRevision:1,expectedPrice:20,expectedTotal:20,copies:1});assert.equal(buy.ok,true,JSON.stringify(buy));if(!buy.ok)return;
 assert.equal(buy.value.deliveryPending,true);assert.equal(f.engine.getAccount('buyer')!.coins,80);assert.equal(f.engine.getAccount('seller')!.pendingCoins,0);assert.equal(f.engine.getLedger().publicHolds.get(`sale:${buy.value.opId}`)!.coins,20);assert.equal(f.escrow.storage.size,2);assert.equal(f.inventory.getOrCreateInventory('buyer').items.length,0);
 const first=f.engine.claimRecoveryItem('buyer',buy.value.recoveryId!);assert.equal(first.ok,true);assert.equal(f.engine.getAccount('seller')!.pendingCoins,0);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);assert.equal(collect(cold,buy.value.recoveryId!),1);assert.equal(cold.isSaleCompleted(buy.value.opId),true);assert.equal(cold.getAccount('seller')!.pendingCoins,19);assert.equal(cold.getAccount('seller')!.lifetimeSalesCoins,20);assert.equal(cold.getLedger().publicHolds.has(`sale:${buy.value.opId}`),false);assert.equal(cold.getDiagnostics().invariantHolds,true);
 const op=cold.getLedger().operations.find(op=>op.opId===buy.value.opId)!;assert.equal((op.details.saleReceipt as any).bundleCount,1);assert.equal((op.details.saleReceipt as any).taxCoins,1);assert.equal(f.inventory.getOrCreateInventory('buyer').items.reduce((sum,item)=>sum+item.amount,0),65);assert.equal(cold.claimRecoveryItem('buyer',buy.value.recoveryId!).ok,false);
});
test('three identical packs charge the 60-coin base total on a legacy discounted listing and multiply every real component; ordinary tax carry uses actual payment',()=>{
 const f=fixture();extraCopies(f,3);f.lot.catalog!.offers=[{minimumCopies:2,totalCoins:38},{minimumCopies:3,totalCoins:54}];f.engine.commit();
 assert.equal(f.engine.buyLot('buyer',f.lot.lotId,{copies:3,expectedRevision:1,expectedTotal:54}).ok,false);
 assert.equal(f.engine.getAccount('buyer')!.coins,100);assert.equal(f.lot.catalog!.stock.length,3);
 const quote=f.engine.quoteLot(f.lot.lotId,3);assert.equal(quote.ok,true);if(!quote.ok)return;assert.equal(quote.value.priceCoins,60);assert.deepEqual(quote.value.components.map(component=>component.quantity),[192,3]);
 const buy=f.engine.buyLot('buyer',f.lot.lotId,{copies:3,expectedRevision:1,expectedPrice:20,expectedTotal:60});assert.equal(buy.ok,true,JSON.stringify(buy));if(!buy.ok)return;assert.equal(collect(f.engine,buy.value.recoveryId!),195);assert.equal(f.engine.getAccount('buyer')!.coins,40);assert.equal(f.engine.getAccount('seller')!.pendingCoins,57);assert.equal(f.engine.getAccount('seller')!.marketTaxRemainder,0);assert.equal(f.engine.getAccount('seller')!.lifetimeSalesCoins,60);assert.equal(f.engine.getDiagnostics().invariantHolds,true);assert.equal(f.escrow.storage.size,0);
});
test('insufficient complete capacity, stale totals and stale revisions never debit money or consume stock',()=>{
 const f=fixture();f.inventory.getOrCreateInventory('buyer').capacitySlots=1;assert.equal(f.engine.buyLot('buyer',f.lot.lotId).ok,false);f.inventory.getOrCreateInventory('buyer').capacitySlots=36;
 assert.equal(f.engine.buyLot('buyer',f.lot.lotId,{expectedTotal:19}).ok,false);assert.equal(f.engine.buyLot('buyer',f.lot.lotId,{expectedRevision:999}).ok,false);assert.equal(f.engine.getAccount('buyer')!.coins,100);assert.equal(f.escrow.storage.size,2);assert.equal(f.engine.getRecoveryEntries('buyer').length,0);assert.equal(f.engine.getLedger().lots.get(f.lot.lotId)!.status,'ACTIVE');
});
test('a second buyer cannot buy the same reserved copy and closure retains every buyers source until delivery',()=>{
 const f=fixture();extraCopies(f,3);const buy=f.engine.buyLot('buyer',f.lot.lotId,{copies:2,expectedTotal:40});assert.equal(buy.ok,true);if(!buy.ok)return;
 f.inventory.getOrCreateInventory('other').diamonds=10;assert.equal(f.engine.deposit('other',10).ok,true);assert.equal(f.engine.buyLot('other',f.lot.lotId,{copies:2}).ok,false);assert.equal(f.engine.getAccount('other')!.coins,100);
 assert.equal(f.engine.abandonStall('seller','stall').ok,true);assert.equal(f.engine.getLedger().stalls.get('stall')!.status,'DRAINING');const ownerRecovery=f.engine.getRecoveryEntries('seller')[0];assert.equal(f.engine.claimRecoveryItem('seller',ownerRecovery.recoveryId).ok,true);assert.equal(f.engine.claimRecoveryItem('seller',ownerRecovery.recoveryId).ok,true);assert.equal(f.engine.getLedger().stalls.get('stall')!.status,'DRAINING');assert.equal(collect(f.engine,buy.value.recoveryId!),130);assert.equal(f.engine.getLedger().stalls.has('stall'),false);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('an ambiguous native component holds original payment without a refund, duplicate delivery or premature seller award after restart',()=>{
 const f=fixture(),buy=f.engine.buyLot('buyer',f.lot.lotId);assert.equal(buy.ok,true);if(!buy.ok)return;assert.equal(f.engine.claimRecoveryItem('buyer',buy.value.recoveryId!).ok,true);f.inventory.sideeffectThenThrow=true;assert.equal(f.engine.claimRecoveryItem('buyer',buy.value.recoveryId!).ok,false);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);assert.equal(cold.claimRecoveryItem('buyer',buy.value.recoveryId!).ok,false);assert.equal(cold.getAccount('buyer')!.coins,80);assert.equal(cold.getAccount('seller')!.pendingCoins,0);assert.equal(cold.getLedger().publicHolds.get(`sale:${buy.value.opId}`)!.coins,20);assert.equal(cold.isSaleCompleted(buy.value.opId),false);assert.equal(f.inventory.getOrCreateInventory('buyer').items.reduce((sum,item)=>sum+item.amount,0),65);assert.equal(cold.getDiagnostics().invariantHolds,true);
});
test('a failed funding publication cannot begin native delivery and cold retry remains fenced against a second charge',()=>{
 const f=fixture(),save=f.storage.saveShard.bind(f.storage);f.storage.saveShard=(key,raw)=>{if(key==='econ_meta'&&JSON.parse(raw).phase==='FINAL')throw Error('Final publication unavailable');save(key,raw);};assert.equal(f.engine.buyLot('buyer',f.lot.lotId).ok,false);assert.equal(f.escrow.storage.size,2);assert.equal(f.inventory.getOrCreateInventory('buyer').items.length,0);
 f.storage.saveShard=save;const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);assert.equal(cold.getAccount('buyer')!.coins,100);assert.equal(cold.isAccountFenced('buyer'),true);assert.equal(cold.getAccount('seller')!.pendingCoins,0);assert.equal(cold.getDiagnostics().invariantHolds,true);
});
test('the qualified path also buys untouched legacy ordinary lots without moving their stock during normalization',()=>{
 const f=fixture();assert.equal(f.engine.abandonStall('seller','stall').ok,true);const ownerRecovery=f.engine.getRecoveryEntries('seller')[0];f.engine.claimRecoveryItem('seller',ownerRecovery.recoveryId);f.engine.claimRecoveryItem('seller',ownerRecovery.recoveryId);
 assert.equal(f.engine.claimStall('seller','ordinary','Ordinary',{dimension:'minecraft:overworld',x:0,y:65,z:0},{tier:5,skipFee:true}).ok,true);const item=f.inventory.getOrCreateInventory('seller').items.find(item=>item.typeId==='minecraft:arrow')!;const listed=f.engine.listLot('seller','ordinary',item,20,64);assert.equal(listed.ok,true);if(!listed.ok)return;const original=f.engine.getLedger().lots.get(listed.value.lotId)!;assert.equal(original.catalog,undefined);const key=original.escrowSlotKey;
 const buy=f.engine.buyLot('buyer',original.lotId,{expectedPrice:20});assert.equal(buy.ok,true,JSON.stringify(buy));if(!buy.ok)return;assert.equal(f.engine.getRecoveryEntries('buyer')[0].cargo!.pieces[0].escrowSlotKey,key);assert.equal(f.escrow.storage.get(key)!.amount,64);assert.equal(collect(f.engine,buy.value.recoveryId!),64);assert.equal(f.engine.getAccount('seller')!.pendingCoins,19);assert.equal((f.engine.getLedger().operations.find(op=>op.opId===buy.value.opId)!.details.saleReceipt as any).bundleCount,64);
});
