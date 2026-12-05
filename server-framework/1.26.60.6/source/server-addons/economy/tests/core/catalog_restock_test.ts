import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {AutomaticRestock,type RestockCustodyPort} from '../../src/core/restock_engine.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort,type MockItemStack} from './mock_ports.js';
const now=Date.UTC(2026,9,29);
function fixture(){
 const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort(),engine=new EconomyEngine<MockItemStack>(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);engine.installCatalogQualification(()=>true);
 assert.equal(engine.claimStall('seller','stall','Supplies',{dimension:'minecraft:overworld',x:0,y:64,z:0},{tier:20,skipFee:true}).ok,true);
 const items:MockItemStack[]=[{id:'arrows',typeId:'minecraft:arrow',amount:64},{id:'shield',typeId:'minecraft:shield',amount:1,nameTag:'Original',damage:7,customTags:{opaque:'native'}}];inventory.getOrCreateInventory('seller').items.push(...items);
 const listed=engine.listPack('seller','stall','Trail Pack',items.map(item=>({item,count:item.amount})),20);assert.equal(listed.ok,true);if(!listed.ok)throw Error('Listing failed');const lotId=listed.value.lotId;
 let mode:'COMPLETE'|'NO_EFFECT'|'AMBIGUOUS'='COMPLETE',writes=0;
 const identity=(item:MockItemStack)=>inventory.describeExactItem(item).identity;
 const custody:RestockCustodyPort<MockItemStack>={
  describeListing:lot=>({identity:'whole_pack',ordinary:false,catalog:{...lot.catalog!,stock:[]},componentOrdinary:[true,false]}),
  prepareBuffer:(owner,key,item,count,template)=>({buffer:{key,owner,stallId:template.stallId,identity:identity(item),count,ordinary:item.typeId!=='minecraft:shield',fingerprint:JSON.stringify({...item,amount:count})},plan:{manifest:JSON.stringify({key,count}),execute:()=>{writes++;escrow.reserve(key,template.stallId);const removed=inventory.removeItem(owner,candidate=>candidate===item,count);if(!removed.item)return 'NO_EFFECT';escrow.deposit(key,removed.item);return 'COMPLETE';}}}),
  prepareRestock:()=>{throw Error('Composite path must not call one-item restock');},
  prepareCatalogRestock:(template,buffers,copyId)=>{
   const chosen=template.catalog!.components.map(c=>buffers.find(b=>b.identity===c.identity&&b.count>=c.quantity)!);assert.equal(chosen.every(Boolean),true);
   const keys=chosen.map((_,i)=>`esc_${copyId}_${i}`),remaining=chosen.map((b,i)=>({key:b.key,count:b.count-template.catalog!.components[i].quantity,fingerprint:b.fingerprint}));
   return {copy:{copyId,escrowSlotKeys:keys},remaining,plan:{manifest:JSON.stringify({keys,buffers:remaining}),execute:()=>{writes++;if(mode!=='COMPLETE')return mode;
    for(const [i,b] of chosen.entries()){const item=escrow.withdraw(b.key);escrow.reserve(keys[i],template.stallId);escrow.deposit(keys[i],{...item,amount:template.catalog!.components[i].quantity});if(remaining[i].count)escrow.deposit(b.key,{...item,amount:remaining[i].count});else escrow.release(b.key);}return 'COMPLETE';
   }}};
  }
 };
 const restock=new AutomaticRestock(new FinancialGateway(engine),custody,()=>true),template=restock.create('seller',lotId,1,now);
 let sequence=0;const buffer=(index:number,count=items[index].amount)=>{const item={...items[index],id:`buffer_${sequence}`,amount:count};inventory.getOrCreateInventory('seller').items.push(item);restock.addBuffer('seller',template.id,item,count,++sequence,now+1,index===1);};
 return {engine,inventory,escrow,storage,restock,custody,template,lotId,buffer,writes:()=>writes,mode:(value:typeof mode)=>{mode=value;}};
}
function buyAndCollect(f:ReturnType<typeof fixture>,copies:number){const buy=f.engine.buyLot('buyer',f.lotId,{copies});assert.equal(buy.ok,true,JSON.stringify(buy));if(!buy.ok)throw Error('Buy failed');for(let i=0;i<96;i++){const claim=f.engine.claimRecoveryItem('buyer',buy.value.recoveryId!);assert.equal(claim.ok,true,JSON.stringify(claim));if(!claim.ok)throw Error('Claim failed');if(!claim.value.moreRemaining)break;}return buy.value;}
test('only complete pack buffers add stock to the same listing position and preserve base price, owner and component metadata across reload',()=>{
 const f=fixture(),before=JSON.stringify(f.engine.getLedger().lots.get(f.lotId)!.catalog!.components);f.buffer(0);assert.equal(f.restock.refill(f.template.id,now+2),false);assert.equal(f.writes(),1);
 f.buffer(1);f.engine.getLedger().lots.get(f.lotId)!.catalog!.offers=[{minimumCopies:2,totalCoins:38}];assert.equal(f.restock.refill(f.template.id,now+3),true);
 const lot=f.engine.getLedger().lots.get(f.lotId)!;assert.equal(f.engine.getLedger().lots.size,1);assert.deepEqual(f.engine.getLedger().stalls.get('stall')!.lotIds,[f.lotId]);assert.equal(lot.catalog!.stock.length,2);assert.equal(JSON.stringify(lot.catalog!.components),before);assert.equal(lot.priceCoins,20);assert.deepEqual(lot.catalog!.offers,[{minimumCopies:2,totalCoins:38}]);assert.equal(f.restock.buffers().every(b=>b.status==='CONSUMED'),true);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);const restored=new AutomaticRestock(new FinancialGateway(cold),f.custody,()=>true);assert.equal(restored.templates()[0].generation,1);assert.equal(cold.getLedger().lots.get(f.lotId)!.catalog!.stock.length,2);assert.equal(cold.getDiagnostics().invariantHolds,true);
});
test('active restock is capped at16complete copies and a delivered restocked purchase counts once after restart',()=>{
 const f=fixture();for(let i=0;i<15;i++){f.buffer(0);f.buffer(1);assert.equal(f.restock.refill(f.template.id,now+2+i),true);}assert.equal(f.engine.getLedger().lots.get(f.lotId)!.catalog!.stock.length,16);
 f.buffer(0);f.buffer(1);const writes=f.writes();assert.equal(f.restock.refill(f.template.id,now+30),false);assert.equal(f.writes(),writes);
 f.inventory.getOrCreateInventory('buyer').diamonds=100;assert.equal(f.engine.deposit('buyer',100).ok,true);buyAndCollect(f,2);
 assert.equal(f.engine.claimNextSaleAnnouncement().ok,true);
 const shop=f.engine.getLedger().lots.get(f.lotId)!.stallId;
 for(let n=0;n<=f.engine.getConfig().maxAuditLogEntries;n++)assert.equal(f.engine.renameStall('seller',shop,'Busy '+n).ok,true);
 assert.equal(f.engine.getLedger().operations.some(op=>op.type==='BUY'),false);
 f.restock.recordCompletedSales(now+31);assert.equal(f.restock.templates()[0].completedRestockedSales,1);f.restock.recordCompletedSales(now+32);assert.equal(f.restock.templates()[0].completedRestockedSales,1);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);const restored=new AutomaticRestock(new FinancialGateway(cold),f.custody,()=>true);restored.recordCompletedSales(now+33);assert.equal(restored.templates()[0].completedRestockedSales,1);assert.equal(cold.getDiagnostics().invariantHolds,true);
});
test('an unfinished purchase blocks refill until all its original components are delivered',()=>{
 const f=fixture();f.buffer(0);f.buffer(1);f.inventory.getOrCreateInventory('buyer').diamonds=10;assert.equal(f.engine.deposit('buyer',10).ok,true);const buy=f.engine.buyLot('buyer',f.lotId);assert.equal(buy.ok,true);if(!buy.ok)return;
 assert.equal(f.restock.refill(f.template.id,now+2),false);assert.equal(f.engine.claimRecoveryItem('buyer',buy.value.recoveryId!).ok,true);assert.equal(f.restock.refill(f.template.id,now+3),false);assert.equal(f.engine.claimRecoveryItem('buyer',buy.value.recoveryId!).ok,true);assert.equal(f.restock.refill(f.template.id,now+4),true);assert.equal(f.engine.getLedger().lots.size,1);assert.equal(f.engine.getLedger().lots.get(f.lotId)!.status,'ACTIVE');
});
test('ambiguous complete-pack restock keeps every chosen buffer held after cold load without publishing a partial pack or replaying native effects',()=>{
 const f=fixture();f.buffer(0);f.buffer(1);f.mode('AMBIGUOUS');assert.throws(()=>f.restock.refill(f.template.id,now+2),/held for inspection/);assert.equal(f.engine.getLedger().lots.get(f.lotId)!.catalog!.stock.length,1);assert.equal(f.restock.buffers().every(b=>b.status==='HELD'),true);const writes=f.writes();
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);const restored=new AutomaticRestock(new FinancialGateway(cold),f.custody,()=>true);assert.equal(restored.refill(f.template.id,now+3),false);assert.equal(f.writes(),writes);assert.equal(cold.getLedger().lots.get(f.lotId)!.catalog!.stock.length,1);
});
test('wrong tier or revoked composite qualification prevents restock or buffer deposit without native writes',()=>{
 const f=fixture();f.buffer(0);f.buffer(1);f.engine.getLedger().stalls.get('stall')!.tier=10;assert.equal(f.restock.refill(f.template.id,now+2),false);
 f.engine.getLedger().stalls.get('stall')!.tier=20;const closed=new AutomaticRestock(new FinancialGateway(f.engine),f.custody,()=>false),writes=f.writes();assert.equal(closed.refill(f.template.id,now+3),false);assert.throws(()=>closed.addBuffer('seller',f.template.id,{id:'extra',typeId:'minecraft:arrow',amount:64},64,9,now+4),/awaiting qualification/);assert.equal(f.writes(),writes);
});

test('deleting an upgraded template preserves a previously delivered pack sale before the first maintenance tick',()=>{
 const f=fixture();
 f.buffer(0);f.buffer(1);assert.equal(f.restock.refill(f.template.id,now+1),true);
 f.inventory.getOrCreateInventory('buyer').diamonds=10;assert.equal(f.engine.deposit('buyer',10).ok,true);
 buyAndCollect(f,2);
 // Serialize the fields that existed before per-lot and per-account delivery counters.
 const ledger=f.engine.getLedger();
 delete ledger.accounts.get('seller')!.hasSoldRestockedStock;
 delete ledger.lots.get(f.lotId)!.deliveredRestockSales;
 delete ledger.operations.find(op=>op.type==='BUY')!.details.lotSaleRecorded;
 f.engine.commit();
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 const service=new AutomaticRestock(new FinancialGateway(cold),f.custody,()=>true),t=service.templates()[0];
 assert.equal(t.completedRestockedSales,0);
 service.deleteTemplate('seller',t.id,t.revision,1,now+3);
 assert.equal(cold.getAccount('seller')?.hasSoldRestockedStock,true);
 assert.equal(service.templates().length,0);
});

test('two pack templates competing over the last shared component buffer cannot place twice even on lost reply',()=>{
 const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort();
 const engine=new EconomyEngine<MockItemStack>(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);engine.installCatalogQualification(()=>true);
 assert.equal(engine.claimStall('seller','stall','Supplies',{dimension:'minecraft:overworld',x:0,y:64,z:0},{tier:20,skipFee:true}).ok,true);
 const arrow1:MockItemStack={id:'arrows_1',typeId:'minecraft:arrow',amount:64},arrow2:MockItemStack={id:'arrows_2',typeId:'minecraft:arrow',amount:64};
 const shield1:MockItemStack={id:'shield_1',typeId:'minecraft:shield',amount:1,nameTag:'Pack1',damage:7,customTags:{opaque:'n1'}};
 const shield2:MockItemStack={id:'shield_2',typeId:'minecraft:shield',amount:1,nameTag:'Pack2',damage:7,customTags:{opaque:'n2'}};
 inventory.getOrCreateInventory('seller').items.push(arrow1,shield1,arrow2,shield2);
 const lot1=engine.listPack('seller','stall','Pack One',[{item:arrow1,count:64},{item:shield1,count:1}],20);
 const lot2=engine.listPack('seller','stall','Pack Two',[{item:arrow2,count:64},{item:shield2,count:1}],20);
 assert.equal(lot1.ok,true);assert.equal(lot2.ok,true);if(!lot1.ok||!lot2.ok)throw Error('Listing failed');
 let mode:'COMPLETE'|'AMBIGUOUS'='COMPLETE',writes=0;
 const identity=(item:MockItemStack)=>inventory.describeExactItem(item).identity;
 const custody:RestockCustodyPort<MockItemStack>={
  describeListing:lot=>({identity:'whole_pack',ordinary:false,catalog:{...lot.catalog!,stock:[]},componentOrdinary:[true,false]}),
  prepareBuffer:(owner,key,item,count,template)=>({buffer:{key,owner,stallId:template.stallId,identity:identity(item),count,ordinary:item.typeId!=='minecraft:shield',fingerprint:JSON.stringify({...item,amount:count})},plan:{manifest:JSON.stringify({key,count}),execute:()=>{writes++;escrow.reserve(key,template.stallId);const removed=inventory.removeItem(owner,c=>c===item,count);if(!removed.item)return 'NO_EFFECT';escrow.deposit(key,removed.item);return 'COMPLETE';}}}),
  prepareRestock:()=>{throw Error('Composite path must not call one-item restock');},
  prepareCatalogRestock:(template,buffers,copyId)=>{
   const chosen=template.catalog!.components.map(c=>buffers.find(b=>b.identity===c.identity&&b.count>=c.quantity&&(b.ordinary||b.approvedTemplate===template.id))!);
   assert.equal(chosen.every(Boolean),true);
   const keys=chosen.map((_,i)=>`esc_${copyId}_${i}`),remaining=chosen.map((b,i)=>({key:b.key,count:b.count-template.catalog!.components[i].quantity,fingerprint:b.fingerprint}));
   return {copy:{copyId,escrowSlotKeys:keys},remaining,plan:{manifest:JSON.stringify({keys,buffers:remaining}),execute:()=>{writes++;if(mode!=='COMPLETE')return mode;
    for(const [i,b] of chosen.entries()){const item=escrow.withdraw(b.key);escrow.reserve(keys[i],template.stallId);escrow.deposit(keys[i],{...item,amount:template.catalog!.components[i].quantity});if(remaining[i].count)escrow.deposit(b.key,{...item,amount:remaining[i].count});else escrow.release(b.key);}return 'COMPLETE';
   }}};
  }
 };
 const restock=new AutomaticRestock(new FinancialGateway(engine),custody,()=>true);
 const t1=restock.create('seller',lot1.value.lotId,1,now),t2=restock.create('seller',lot2.value.lotId,2,now);
 const bufArrow:MockItemStack={id:'buf_arrow',typeId:'minecraft:arrow',amount:64};
 const bufShield1:MockItemStack={...shield1,id:'buf_s1'},bufShield2:MockItemStack={...shield2,id:'buf_s2'};
 inventory.getOrCreateInventory('seller').items.push(bufArrow,bufShield1,bufShield2);
 restock.addBuffer('seller',t1.id,bufArrow,64,1,now+1);
 restock.addBuffer('seller',t1.id,bufShield1,1,2,now+1,true);
 restock.addBuffer('seller',t2.id,bufShield2,1,3,now+1,true);
 // Both pack templates observe the shortlist before refill.
 assert.equal(restock.shortlistedBuffers().hasStoredFor('seller','stall'),true);
 assert.equal(restock.refill(t1.id,now+2),true);
 assert.equal(restock.refill(t2.id,now+3),false);
 assert.equal(engine.getLedger().lots.get(lot1.value.lotId)!.catalog!.stock.length,2);
 assert.equal(engine.getLedger().lots.get(lot2.value.lotId)!.catalog!.stock.length,1);
});
