import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {EscrowCapacityError} from '../../src/core/ports.js';
import {MockStoragePort,MockEscrowPort,MockInventoryPort,type MockItemStack} from './mock_ports.js';
function fixture(tier:5|10|20=20){
 const storage=new MockStoragePort(),escrow=new MockEscrowPort(),inventory=new MockInventoryPort(),engine=new EconomyEngine<MockItemStack>(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
 assert.equal(engine.claimStall('seller','stall','Shop',{dimension:'minecraft:overworld',x:0,y:65,z:0},{tier,skipFee:true}).ok,true);
 let qualified=true;engine.installCatalogQualification(()=>qualified);
 const items:MockItemStack[]=[{id:'arrows',typeId:'minecraft:arrow',amount:64},{id:'shield',typeId:'minecraft:shield',amount:1,nameTag:'Original shield',damage:7,lore:['Kept'],customTags:{opaque:'preserved'}}];inventory.getOrCreateInventory('seller').items.push(...items);
 return {storage,escrow,inventory,engine,items,revoke:()=>{qualified=false;}};
}
test('one pack occupies one listing slot, keeps every actual component, and survives existing financial-root cold load',()=>{
 const f=fixture(),result=f.engine.listPack('seller','stall','Hunting Pack',f.items.map(item=>({item,count:item.amount})),20);assert.equal(result.ok,true,JSON.stringify(result));if(!result.ok)return;
 assert.equal(f.inventory.getOrCreateInventory('seller').items.length,0);assert.equal(f.escrow.storage.size,2);const pack=f.engine.getLedger().lots.get(result.value.lotId)!;
 assert.equal(f.engine.getLedger().stalls.get('stall')!.lotIds.length,1);assert.equal(pack.count,65);assert.equal(pack.catalog!.components.length,2);assert.deepEqual([...f.escrow.storage.values()].find(item=>item.typeId==='minecraft:shield')!.customTags,{opaque:'preserved'});assert.equal(f.engine.quoteLot(pack.lotId).ok,true);assert.equal(f.engine.getAccount('seller')!.coins,0);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);assert.deepEqual(cold.getLedger().lots.get(pack.lotId)!.catalog,pack.catalog);
 assert.equal(cold.buyLot('buyer',pack.lotId).ok,false,'Composite checkout stays closed until integrated');assert.equal(f.escrow.storage.size,2);
 const delisted=cold.delistLot('seller',pack.lotId);assert.equal(delisted.ok,true);if(!delisted.ok)return;assert.equal(delisted.value.queuedCount,65);const recoveryId=delisted.value.recoveryId!;
 const first=cold.claimRecoveryItem('seller',recoveryId);assert.equal(first.ok,true);if(!first.ok)return;assert.equal(first.value.count,64);assert.equal(first.value.moreRemaining,true);
 const resumed=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(resumed.initialize().ok,true);assert.equal(resumed.getRecoveryEntries('seller')[0].cargo!.pieces[0].phase,'CLAIMED');const second=resumed.claimRecoveryItem('seller',recoveryId);assert.equal(second.ok,true);if(!second.ok)return;assert.equal(second.value.count,1);assert.equal(second.value.moreRemaining,false);assert.equal(f.escrow.storage.size,0);assert.equal(f.inventory.getOrCreateInventory('seller').items.reduce((sum,item)=>sum+item.amount,0),65);assert.equal(resumed.claimRecoveryItem('seller',recoveryId).ok,false);
 const final=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(final.initialize().ok,true);assert.equal(final.getRecoveryEntries('seller')[0].count,0);assert.equal(final.getDiagnostics().invariantHolds,true);
});
test('wrong tier, revoked qualification, unsupported metadata quantities and stale components have no stock effects',()=>{
 for(const tier of [5,10] as const){const f=fixture(tier);assert.equal(f.engine.listPack('seller','stall','Pack',f.items.map(item=>({item,count:item.amount})),20).ok,false);assert.equal(f.escrow.domains.size,0);assert.equal(f.inventory.getOrCreateInventory('seller').items.length,2);}
 const f=fixture();f.revoke();assert.equal(f.engine.listPack('seller','stall','Pack',f.items.map(item=>({item,count:item.amount})),20).ok,false);assert.equal(f.escrow.domains.size,0);
 const g=fixture();assert.equal(g.engine.listPack('seller','stall','Pack',[{item:g.items[1],count:2}],20).ok,false);assert.equal(g.escrow.domains.size,0);
});
test('a later reservation rejection releases every earlier empty reservation before taking any pack component',()=>{
 const f=fixture(),reserve=f.escrow.reserve.bind(f.escrow);let calls=0;f.escrow.reserve=(key,stall)=>{if(++calls===2)throw new EscrowCapacityError();reserve(key,stall);};
 assert.equal(f.engine.listPack('seller','stall','Pack',f.items.map(item=>({item,count:item.amount})),20).ok,false);assert.equal(f.escrow.domains.size,0);assert.equal(f.escrow.storage.size,0);assert.equal(f.inventory.getOrCreateInventory('seller').items.length,2);assert.equal(f.engine.isFrozen(),false);assert.equal(f.engine.getLedger().lots.size,0);
});
test('a known no-effect on a later removal queues only actual earlier stored components for owner recovery',()=>{
 const f=fixture(),remove=f.inventory.removeItem.bind(f.inventory);let calls=0;f.inventory.removeItem=(holder,matcher,count)=>++calls===2?{success:false,errorReason:'Changed second component'}:remove(holder,matcher,count);
 assert.equal(f.engine.listPack('seller','stall','Pack',f.items.map(item=>({item,count:item.amount})),20).ok,false);const recoveries=f.engine.getRecoveryEntries('seller');assert.equal(recoveries.length,1);assert.equal(recoveries[0].count,64);assert.equal(f.escrow.storage.size,1);assert.equal(f.inventory.getOrCreateInventory('seller').items.length,1);assert.equal(f.inventory.getOrCreateInventory('seller').items[0].typeId,'minecraft:shield');assert.equal(f.engine.getLedger().lots.size,0);
 assert.equal(f.engine.claimRecoveryItem('seller',recoveries[0].recoveryId).ok,true);assert.equal(f.inventory.getOrCreateInventory('seller').items.reduce((sum,item)=>sum+item.amount,0),65);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('repricing a legacy discounted pack preserves stock and clears obsolete offers',()=>{
 const f=fixture(),result=f.engine.listPack('seller','stall','Pack',f.items.map(item=>({item,count:item.amount})),20);assert.equal(result.ok,true);if(!result.ok)return;const lot=f.engine.getLedger().lots.get(result.value.lotId)!;
 lot.catalog!.offers=[{minimumCopies:2,totalCoins:38}];
 const stock=JSON.stringify(lot.catalog!.stock);
 assert.equal(f.engine.repriceLot('seller',lot.lotId,10,lot.revision+1).ok,false);
 assert.equal(f.engine.repriceLot('seller',lot.lotId,10,lot.revision).ok,true);
 assert.equal(lot.priceCoins,10);assert.deepEqual(lot.catalog!.offers,[]);assert.equal(JSON.stringify(lot.catalog!.stock),stock);
});
test('a crash after one actual component deposit preserves its source slot and fences cold retry instead of minting a complete pack',()=>{
 const f=fixture(),save=f.storage.saveShard.bind(f.storage),deposit=f.escrow.deposit.bind(f.escrow);let written=false;
 f.escrow.deposit=(key,item)=>{deposit(key,item);written=true;};f.storage.saveShard=(key,raw)=>{if(written&&key==='econ_meta'&&JSON.parse(raw).phase==='FINAL')throw Error('Power loss before next native component');save(key,raw);};
 assert.equal(f.engine.listPack('seller','stall','Pack',f.items.map(item=>({item,count:item.amount})),20).ok,false);assert.equal(f.escrow.storage.size,1);assert.equal(f.inventory.getOrCreateInventory('seller').items.length,1);assert.equal([...f.escrow.storage.values()][0].amount,64);
 f.storage.saveShard=save;const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);cold.installCatalogQualification(()=>true);
 assert.equal(cold.getLedger().lots.size,0);assert.equal(cold.isAccountFenced('seller'),true);assert.equal(cold.listPack('seller','stall','Retry',f.inventory.getOrCreateInventory('seller').items.map(item=>({item,count:item.amount})),20).ok,false);assert.equal(f.escrow.storage.size,1);
});


test('composite recovery checks capacity for the whole remaining set before withdrawing even its first item',()=>{
 const f=fixture(),listed=f.engine.listPack('seller','stall','Pack',f.items.map(item=>({item,count:item.amount})),20);assert.equal(listed.ok,true);if(!listed.ok)return;const delisted=f.engine.delistLot('seller',listed.value.lotId);assert.equal(delisted.ok,true);if(!delisted.ok)return;
 f.inventory.getOrCreateInventory('seller').capacitySlots=1;assert.equal(f.engine.claimRecoveryItem('seller',delisted.value.recoveryId!).ok,false);assert.equal(f.escrow.storage.size,2);assert.equal(f.inventory.getOrCreateInventory('seller').items.length,0);assert.equal(f.engine.getRecoveryEntries('seller')[0].cargo!.pieces.every(piece=>piece.phase==='PENDING'),true);
});
test('partial component recovery keeps only the actual native remainder and never repeats a fully confirmed component',()=>{
 const f=fixture(),listed=f.engine.listPack('seller','stall','Pack',f.items.map(item=>({item,count:item.amount})),20);assert.equal(listed.ok,true);if(!listed.ok)return;const delisted=f.engine.delistLot('seller',listed.value.lotId);assert.equal(delisted.ok,true);if(!delisted.ok)return;const id=delisted.value.recoveryId!;
 f.inventory.partialAddCount=16;const partial=f.engine.claimRecoveryItem('seller',id);assert.equal(partial.ok,true);if(!partial.ok)return;assert.equal(partial.value.count,16);assert.equal(f.engine.getRecoveryEntries('seller')[0].count,49);assert.equal([...f.escrow.storage.values()].find(item=>item.typeId==='minecraft:arrow')!.amount,48);
 f.inventory.partialAddCount=undefined;assert.equal(f.engine.claimRecoveryItem('seller',id).ok,true);assert.equal(f.engine.claimRecoveryItem('seller',id).ok,true);assert.equal(f.engine.claimRecoveryItem('seller',id).ok,false);assert.equal(f.inventory.getOrCreateInventory('seller').items.reduce((sum,item)=>sum+item.amount,0),65);assert.equal(f.escrow.storage.size,0);
});
test('an ambiguous later component stays blocked across restart without replaying earlier delivery or recreating its goods',()=>{
 const f=fixture(),listed=f.engine.listPack('seller','stall','Pack',f.items.map(item=>({item,count:item.amount})),20);assert.equal(listed.ok,true);if(!listed.ok)return;const delisted=f.engine.delistLot('seller',listed.value.lotId);assert.equal(delisted.ok,true);if(!delisted.ok)return;const id=delisted.value.recoveryId!;
 assert.equal(f.engine.claimRecoveryItem('seller',id).ok,true);f.inventory.sideeffectThenThrow=true;assert.equal(f.engine.claimRecoveryItem('seller',id).ok,false);assert.equal(f.engine.getRecoveryEntries('seller')[0].cargo!.pieces[0].phase,'CLAIMED');assert.equal(f.engine.getRecoveryEntries('seller')[0].cargo!.pieces[1].phase,'BLOCKED');
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);assert.equal(cold.claimRecoveryItem('seller',id).ok,false);assert.equal(f.inventory.getOrCreateInventory('seller').items.reduce((sum,item)=>sum+item.amount,0),65);assert.equal(f.escrow.storage.size,0);
});


test('abandonment and foreclosure retain the owner until every original component has been collected',()=>{
 for(const action of ['abandon','foreclose']){
  const f=fixture(),listed=f.engine.listPack('seller','stall','Pack',f.items.map(item=>({item,count:item.amount})),20);assert.equal(listed.ok,true);if(!listed.ok)continue;
  const closed=action==='abandon'?f.engine.abandonStall('seller','stall'):f.engine.forecloseStall('operator','stall','Reviewed closure');assert.equal(closed.ok,true,JSON.stringify(closed));assert.equal(f.engine.getLedger().stalls.get('stall')!.status,'DRAINING');assert.equal(f.engine.getRecoveryEntries('seller').length,1);const id=f.engine.getRecoveryEntries('seller')[0].recoveryId;
  assert.equal(f.engine.claimRecoveryItem('seller',id).ok,true);assert.equal(f.engine.getLedger().stalls.get('stall')!.status,'DRAINING');assert.equal(f.engine.claimRecoveryItem('seller',id).ok,true);assert.equal(f.engine.getLedger().stalls.has('stall'),false);assert.equal(f.inventory.getOrCreateInventory('seller').items.reduce((sum,item)=>sum+item.amount,0),65);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
 }
});

test('review can release only original untouched component custody after an operator separately reconciles its fenced withdrawal',()=>{
 const f=fixture(),listed=f.engine.listPack('seller','stall','Pack',f.items.map(item=>({item,count:item.amount})),20);assert.equal(listed.ok,true);if(!listed.ok)return;const delisted=f.engine.delistLot('seller',listed.value.lotId);assert.equal(delisted.ok,true);if(!delisted.ok)return;const id=delisted.value.recoveryId!;
 assert.equal(f.engine.claimRecoveryItem('seller',id).ok,true);f.escrow.failWithdraw=true;assert.equal(f.engine.claimRecoveryItem('seller',id).ok,false);f.escrow.failWithdraw=false;
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);const rec=cold.getRecoveryEntries('seller')[0];assert.equal(rec.cargo!.pieces[0].phase,'CLAIMED');assert.equal(rec.cargo!.pieces[1].phase,'BLOCKED');assert.equal(cold.reviewRecoveryIncident('operator',id,'APPROVE','Verified untouched original owned shield slot').ok,false,'Unresolved operation fence still blocks review');
 const fenced=cold.getFencedOpIds();assert.equal(fenced.length,1);assert.equal(cold.reconcileFencedOperation('operator',fenced[0],'DISMISS','Verified native withdrawal had no effect').ok,true);
 const snapshot=JSON.stringify(rec);assert.equal(cold.reviewRecoveryIncident('operator',id,'APPROVE','short',snapshot).ok,false);assert.equal(cold.reviewRecoveryIncident('operator',id,'APPROVE','Verified untouched original owned shield slot','stale snapshot').ok,false);
 assert.equal(cold.reviewRecoveryIncident('operator',id,'APPROVE','Verified untouched original owned shield slot',snapshot).ok,true);assert.equal(rec.cargo!.pieces[0].phase,'CLAIMED');assert.equal(rec.cargo!.pieces[1].phase,'PENDING');assert.equal(cold.claimRecoveryItem('seller',id).ok,true);
 assert.equal(f.inventory.getOrCreateInventory('seller').items.reduce((sum,item)=>sum+item.amount,0),65);assert.equal(f.escrow.storage.size,0);assert.equal(cold.getDiagnostics().invariantHolds,true);
});
test('manual composite approval cannot invent absent stock, approve changed metadata or repeat already delivered components',()=>{
 for(const change of ['missing','changed','foreign']){
  const f=fixture(),listed=f.engine.listPack('seller','stall','Pack',f.items.map(item=>({item,count:item.amount})),20);assert.equal(listed.ok,true);if(!listed.ok)continue;const delisted=f.engine.delistLot('seller',listed.value.lotId);assert.equal(delisted.ok,true);if(!delisted.ok)continue;const id=delisted.value.recoveryId!;assert.equal(f.engine.claimRecoveryItem('seller',id).ok,true);
  const rec=f.engine.getRecoveryEntries('seller')[0],piece=rec.cargo!.pieces[1];piece.phase='BLOCKED';rec.status='BLOCKED';if(change==='missing')f.escrow.storage.delete(piece.escrowSlotKey);else if(change==='changed')f.escrow.storage.get(piece.escrowSlotKey)!.nameTag='Different shield';else f.escrow.domains.set(piece.escrowSlotKey,'other_stall');
  assert.equal(f.engine.reviewRecoveryIncident('operator',id,'APPROVE','External verification alone cannot create physical proof',JSON.stringify(rec)).ok,false);assert.equal(piece.phase,'BLOCKED');assert.equal(rec.cargo!.pieces[0].phase,'CLAIMED');assert.equal(f.inventory.getOrCreateInventory('seller').items.reduce((sum,item)=>sum+item.amount,0),64);
 }
});
