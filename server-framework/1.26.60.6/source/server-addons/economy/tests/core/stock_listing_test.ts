import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {MockStoragePort,MockEscrowPort,MockInventoryPort,type MockItemStack} from './mock_ports.js';
function fixture(tier:5|10|20=5){const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort(),engine=new EconomyEngine<MockItemStack>(storage,escrow,inventory,{storageBackend:'cow'});assert.ok(engine.initialize().ok);engine.installCatalogQualification(()=>true);assert.ok(engine.claimStall('seller','stock','Builder',{dimension:'minecraft:overworld',x:0,y:65,z:0},{tier,skipFee:true}).ok);const item={id:'group-abstraction',typeId:'minecraft:cobblestone',amount:128,customTags:{exact:'retained'}};inventory.getOrCreateInventory('seller').items.push(item);return {storage,escrow,inventory,engine,item};}
for(const tier of [5,10,20] as const)test(`stock tier${tier}: eight16unit purchases use one listing slot and survive restart`,()=>{
 const f=fixture(tier),result=f.engine.listStock('seller','stock',f.item,16,5,128,'Cobblestone');assert.equal(result.ok,true,JSON.stringify(result));if(!result.ok)return;
 const lot=f.engine.getLedger().lots.get(result.value.lotId)!;assert.equal(lot.count,16);assert.equal(lot.catalog!.kind,'LOT');assert.equal(lot.catalog!.components.length,1);assert.equal(lot.catalog!.stock.length,8);assert.equal(f.engine.getLedger().stalls.get('stock')!.lotIds.length,1);assert.equal(f.escrow.storage.size,8);assert.equal([...f.escrow.storage.values()].reduce((sum,item)=>sum+item.amount,0),128);assert.equal(f.inventory.getOrCreateInventory('seller').items.length,0);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.ok(cold.initialize().ok);cold.installCatalogQualification(()=>true);assert.equal(cold.getLedger().lots.get(lot.lotId)!.catalog!.stock.length,8);
 f.inventory.getOrCreateInventory('buyer').diamonds=10;assert.ok(cold.deposit('buyer',10).ok);const bought=cold.buyLot('buyer',lot.lotId,{copies:2,expectedPrice:5,expectedTotal:10,expectedRevision:1});assert.equal(bought.ok,true,JSON.stringify(bought));assert.equal(cold.getLedger().lots.get(lot.lotId)!.catalog!.stock.length,6);assert.equal(cold.getAccount('buyer')!.coins,90);
});
test('stock remainders, more than16purchases, oversized purchase and insufficient aggregate stock have no item effects',()=>{
 for(const [units,total] of [[16,127],[1,17],[65,65],[16,144]]){const f=fixture();assert.equal(f.engine.listStock('seller','stock',f.item,units,5,total,'Cobblestone').ok,false);assert.equal(f.item.amount,128);assert.equal(f.escrow.storage.size,0);assert.equal(f.engine.getLedger().lots.size,0);}
});
test('capacity failure reserves all complete purchases before any native removal',()=>{
 const f=fixture(),reserve=f.escrow.reserve.bind(f.escrow);let reservations=0;f.escrow.reserve=(key,stall)=>{if(++reservations===4)throw new Error('Injected capacity uncertainty');reserve(key,stall);};
 assert.equal(f.engine.listStock('seller','stock',f.item,16,5,128,'Cobblestone').ok,false);assert.equal(f.item.amount,128);assert.equal(f.escrow.storage.size,0);
});

test('engine custody guard blocks direct sale/delist/reprice/foreclosure/close/new stock while originals are displayed',()=>{
 const f=fixture(20),listed=f.engine.listStock('seller','stock',f.item,16,5,128,'Cobblestone');assert.equal(listed.ok,true);if(!listed.ok)return;
 f.inventory.getOrCreateInventory('buyer').diamonds=10;assert.equal(f.engine.deposit('buyer',10).ok,true);
 let ready=false;f.engine.installStallCustodyGuard(()=>ready);const before=f.engine.getLedger().operations.length,lot=f.engine.getLedger().lots.get(listed.value.lotId)!;
 assert.equal(f.engine.buyLot('buyer',lot.lotId).ok,false);assert.equal(f.engine.delistLot('seller',lot.lotId).ok,false);assert.equal(f.engine.repriceLot('seller',lot.lotId,10).ok,false);assert.equal(f.engine.forecloseStall('operator','stock','test').ok,false);assert.equal(f.engine.abandonStall('seller','stock').ok,false);assert.equal(f.engine.listStock('seller','stock',f.item,16,5,16,'More stock').ok,false);
 assert.equal(f.engine.getLedger().operations.length,before);assert.equal(f.engine.getAccount('buyer')!.coins,100);assert.equal(lot.catalog!.stock.length,8);
 ready=true;assert.equal(f.engine.buyLot('buyer',lot.lotId).ok,true);
});
