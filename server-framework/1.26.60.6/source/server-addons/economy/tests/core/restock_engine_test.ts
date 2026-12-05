import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {jsonBytes} from '../../src/core/financial_state.js';
import {AutomaticRestock,type RestockCustodyPort} from '../../src/core/restock_engine.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort,type MockItemStack} from './mock_ports.js';
function fixture(ordinary=true,identity='exact-item'){
 const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort();
 const engine=new EconomyEngine<MockItemStack>(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
 for(const id of ['seller','buyer']){inventory.getOrCreateInventory(id).diamonds=100;assert.equal(engine.deposit(id,100).ok,true);}
 assert.equal(engine.claimStall('seller','stall','Shop',{dimension:'minecraft:overworld',x:0,y:64,z:0}).ok,true);
 const item:MockItemStack={id:'original',typeId:ordinary?'minecraft:carrot':'minecraft:diamond_sword',amount:ordinary?16:1};inventory.getOrCreateInventory('seller').items.push(item);
 const listed=engine.listLot('seller','stall',item,40,item.amount);assert.equal(listed.ok,true);if(!listed.ok)throw Error(listed.error.message);
 const counts=new Map<string,number>();let mode:'COMPLETE'|'NO_EFFECT'|'AMBIGUOUS'='COMPLETE',writes=0;
 const custody:RestockCustodyPort<MockItemStack>={
  describeListing:()=>({identity,ordinary}),
  prepareBuffer:(owner,key,_item,count,template)=>({buffer:{key,owner,stallId:template.stallId,identity,fingerprint:'buffer-evidence',ordinary,count},plan:{manifest:'known-buffer',execute:()=>{writes++;counts.set(key,count);return mode;}}}),
  prepareReturn:()=>({manifest:'known-return',execute:()=>mode}),
  prepareRestock:(template,buffers,destinationKey)=>{
   let needed=template.count;const remaining=buffers.map(b=>{const take=Math.min(needed,b.count);needed-=take;return {key:b.key,count:b.count-take,fingerprint:'remaining-evidence'};});
   return {remaining,plan:{manifest:JSON.stringify({destinationKey,buffers:remaining}),execute:()=>{
    writes++;if(mode!=='COMPLETE')return mode;
    escrow.reserve(destinationKey,template.stallId);escrow.deposit(destinationKey,{id:destinationKey,typeId:item.typeId,amount:template.count});
    remaining.forEach(b=>counts.set(b.key,b.count));return 'COMPLETE';
   }}};
  }
 };
 const restock=new AutomaticRestock(new FinancialGateway(engine),custody),template=restock.create('seller',listed.value.lotId,1,1000);
 const buffer=(count:number,sequence=1,approved=false)=>restock.addBuffer('seller',template.id,{...item,amount:count},count,sequence,1001,approved);
 return {storage,escrow,inventory,engine,custody,restock,template,item,buffer,writes:()=>writes,setMode:(next:typeof mode)=>{mode=next;}};
}
test('a real-sized exact metadata template persists once without duplicating its payload into the bounded service receipt',()=>{
 const identity=JSON.stringify({type:'minecraft:diamond_sword',lore:Array.from({length:20},(_,line)=>`Original native item line ${line}: `+'x'.repeat(100)),dynamic:[['economy:original','preserved']]}),f=fixture(false,identity);
 assert.ok(jsonBytes(JSON.stringify(f.template))>1600);assert.equal(f.template.identity,identity);
 const cursor=f.restock.gateway.read<any>('service:cursor:restock_create:seller');assert.ok(jsonBytes(JSON.stringify(cursor))<1600);
 assert.equal(f.restock.templates().length,1);const again=f.restock.create('seller',f.template.currentLotId,1,1000);assert.equal(again.id,f.template.id);assert.equal(again.identity,identity);assert.equal(f.restock.templates().length,1);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);assert.equal(new AutomaticRestock(new FinancialGateway(cold),f.custody).templates()[0].identity,identity);assert.equal(cold.getDiagnostics().invariantHolds,true);
});
test('whole SOLD bundles restock at exact seller quantity and price using only registered buffer references',()=>{
 const f=fixture();f.buffer(20);assert.equal(f.restock.refill(f.template.id,1002),false);
 assert.equal(f.engine.buyLot('buyer',f.template.currentLotId).ok,true);assert.equal(f.restock.refill(f.template.id,1003),true);
 const template=f.restock.templates()[0],lot=f.engine.getLedger().lots.get(template.currentLotId)!;
 assert.equal(lot.count,16);assert.equal(lot.priceCoins,40);assert.equal(lot.status,'ACTIVE');assert.equal(f.restock.buffers()[0].count,4);
 assert.equal(f.restock.refill(template.id,1004),false);assert.equal(f.writes(),2);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 const resumed=new AutomaticRestock(new FinancialGateway(cold),f.custody);assert.equal(resumed.templates()[0].currentLotId,lot.lotId);assert.equal(resumed.buffers()[0].count,4);
 assert.equal(resumed.refill(template.id,1005),false);
});
test('short buffer supply leaves the seller bundle unchanged without taking stock or creating a smaller listing',()=>{
 const f=fixture();f.buffer(15);assert.equal(f.engine.buyLot('buyer',f.template.currentLotId).ok,true);
 assert.equal(f.restock.refill(f.template.id,1003),false);assert.equal(f.restock.buffers()[0].count,15);assert.equal(f.writes(),1);
 assert.equal(f.engine.getLedger().lots.size,1);
});
test('special queue requires individual approval and never admits a multi-item special buffer',()=>{
 const f=fixture(false);assert.throws(()=>f.buffer(1),/Explicitly approve/);assert.equal(f.writes(),0);
 assert.throws(()=>f.buffer(2,1,true),/one individual/);assert.equal(f.writes(),0);
 f.buffer(1,1,true);assert.equal(f.restock.buffers()[0].approvedTemplate,f.template.id);
 assert.equal(f.engine.buyLot('buyer',f.template.currentLotId).ok,true);assert.equal(f.restock.refill(f.template.id,1003),true);
 assert.equal(f.restock.buffers()[0].status,'CONSUMED');
});
test('ambiguous refill remains held across restart with no replacement listing or repeated native writes',()=>{
 const f=fixture();f.buffer(32);assert.equal(f.engine.buyLot('buyer',f.template.currentLotId).ok,true);f.setMode('AMBIGUOUS');
 assert.throws(()=>f.restock.refill(f.template.id,1003),/held for inspection/);const writes=f.writes();
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 const resumed=new AutomaticRestock(new FinancialGateway(cold),f.custody);assert.equal(resumed.templates()[0].status,'HELD');assert.equal(resumed.refill(f.template.id,1004),false);
 assert.equal(f.writes(),writes);assert.equal(cold.getLedger().lots.size,1);
});
test('unresolved partial purchases never trigger restock before completed-sale evidence exists',()=>{
 const f=fixture();f.buffer(32);f.inventory.addItem=()=>{throw Error('unproven native delivery');};
 const result=f.engine.buyLot('buyer',f.template.currentLotId);assert.equal(result.ok,true);if(result.ok)assert.equal(result.value.quarantined,true);
 assert.equal(f.restock.refill(f.template.id,1003),false);assert.equal(f.writes(),1);
});
test('repeated buffer submissions cannot write or duplicate previously deposited stock',()=>{
 const f=fixture();f.buffer(32);assert.throws(()=>f.buffer(32),/already submitted/);assert.equal(f.writes(),1);
});
test('uncertain restock reserves its buffer against every other matching template after restart',()=>{
 const f=fixture();f.buffer(32);assert.equal(f.engine.buyLot('buyer',f.template.currentLotId).ok,true);f.setMode('AMBIGUOUS');
 assert.throws(()=>f.restock.refill(f.template.id,1003));assert.equal(f.restock.buffers()[0].status,'HELD');
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 const resumed=new AutomaticRestock(new FinancialGateway(cold),f.custody);assert.equal(resumed.buffers()[0].status,'HELD');
});
test('Back in Stock eligibility records the delivered restocked sale even when buffer runs out',()=>{
 const f=fixture();f.buffer(16);assert.equal(f.engine.buyLot('buyer',f.template.currentLotId).ok,true);assert.equal(f.restock.refill(f.template.id,1003),true);
 const replacement=f.restock.templates()[0];assert.equal(f.engine.buyLot('buyer',replacement.currentLotId).ok,true);
 f.restock.recordCompletedSales(1004);assert.equal(f.restock.templates()[0].completedRestockedSales,1);
 f.restock.recordCompletedSales(1005);assert.equal(f.restock.templates()[0].completedRestockedSales,1);assert.equal(f.restock.refill(f.template.id,1006),false);
});

test('buffer return consumes ownership once and ambiguous returns remain held',()=>{
 const f=fixture();f.buffer(32);const key=f.restock.buffers()[0].key;
 f.restock.returnBuffer('seller',key,1,1002);assert.equal(f.restock.buffers()[0].status,'CONSUMED');assert.equal(f.restock.buffers()[0].count,0);
 assert.throws(()=>f.restock.returnBuffer('seller',key,2,1003),/unavailable/);
 f.buffer(16,2);const second=f.restock.buffers()[1].key;f.setMode('AMBIGUOUS');
 assert.throws(()=>f.restock.returnBuffer('seller',second,2,1004),/held/);assert.equal(f.restock.buffers()[1].status,'HELD');
});
test('repricing updates both the current lot and future exact restock bundles and rejects stale quotes',()=>{
 const f=fixture();f.restock.reprice('seller',f.template.id,1,1,55,1,1001);
 assert.equal(f.engine.getLedger().lots.get(f.template.currentLotId)!.priceCoins,55);assert.equal(f.restock.templates()[0].priceCoins,55);
 assert.throws(()=>f.restock.reprice('seller',f.template.id,1,1,99,2,1002),/changed/);
 f.buffer(16);assert.equal(f.engine.buyLot('buyer',f.template.currentLotId).ok,true);assert.equal(f.restock.refill(f.template.id,1003),true);
 const latest=f.restock.templates()[0];assert.equal(f.engine.getLedger().lots.get(latest.currentLotId)!.priceCoins,55);
});

test('a completed sale still triggers exactly one refill after announcement, audit pruning and restart',()=>{
 const f=fixture();f.buffer(32);
 const sale=f.engine.buyLot('buyer',f.template.currentLotId);assert.equal(sale.ok,true);
 assert.equal(f.engine.claimNextSaleAnnouncement().ok,true);
 for(let n=0;n<=f.engine.getConfig().maxAuditLogEntries;n++){
  assert.equal(f.engine.renameStall('seller','stall','Busy shop '+n).ok,true);
 }
 assert.equal(f.engine.getLedger().operations.some(op=>op.type==='BUY'),false);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 const restock=new AutomaticRestock(new FinancialGateway(cold),f.custody);
 assert.equal(restock.refill(f.template.id,5000),true);
 assert.equal(restock.refill(f.template.id,5001),false);
 assert.equal(restock.buffers()[0].count,16);
});

test('deleting a template preserves the active listing and its exact returnable buffer across restart',()=>{
 const f=fixture(false);f.buffer(1,1,true);const t=f.restock.templates()[0];
 assert.throws(()=>f.restock.deleteTemplate('buyer',t.id,t.revision,1,2001),/changed/);
 f.restock.deleteTemplate('seller',t.id,t.revision,1,2002);
 f.restock.deleteTemplate('seller',t.id,t.revision,1,2002);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 const service=new AutomaticRestock(new FinancialGateway(cold),f.custody);
 assert.equal(service.templates().length,0);assert.equal(cold.getLedger().lots.get(t.currentLotId)?.status,'ACTIVE');
 const buffer=service.buffers()[0];assert.equal(buffer.status,'STORED');assert.equal(buffer.count,1);
 assert.equal(service.refill(t.id,2003),false);service.returnBuffer('seller',buffer.key,1,2004);
 assert.equal(service.buffers()[0].status,'CONSUMED');
});
