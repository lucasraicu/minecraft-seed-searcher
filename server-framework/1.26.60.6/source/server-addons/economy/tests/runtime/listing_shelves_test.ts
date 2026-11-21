import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ItemStack} from '@minecraft/server';
import {ListingShelves} from '../../src/runtime/listing_shelves.js';
import {shelfFixture} from './shelf_fixture.js';
function fixture(count=4){
 const f=shelfFixture(),lots=new Map<string,any>(),shop:any={stallId:'s1',ownerAccountId:'a',status:'ACTIVE',tier:10,lotIds:[]};
 for(let i=0;i<count;i++){const id=`lot${i}`,key=`esc_${id}`;shop.lotIds.push(id);lots.set(id,{lotId:id,sellerAccountId:'a',status:'ACTIVE',escrowSlotKey:key,itemPreview:{typeId:i?'minecraft:diamond':'minecraft:shield'}});f.escrow.reserve(key,'s1');const item=new ItemStack(i?'minecraft:diamond':'minecraft:shield',1);item.nameTag=`Original ${i}`;f.escrow.deposit(key,item);}
 const engine:any={getLedger:()=>({stalls:new Map([['s1',shop]]),lots})};const coordinator=new ListingShelves(f.store,engine,f.service,f.escrow,()=>true);
 return {...f,coordinator,engine,lots,shop};
}
test('last displayed original is recalled, purchased once, and next available listing appears without owner inventory',async()=>{
 const f=fixture();try{
  await f.coordinator.refresh('s1');assert.equal(f.shelfItems.emptySlotsCount,0);assert.equal(f.count(),4);assert.equal(f.coordinator.ready('s1'),false);
  let bought:any;await f.coordinator.withStockReady('s1',()=>{},()=>{assert.equal(f.coordinator.ready('s1'),true);bought=f.escrow.withdraw('esc_lot0');f.escrow.release('esc_lot0');f.lots.get('lot0').status='SOLD';});
  assert.equal(bought.nameTag,'Original 0');assert.equal(f.count(),3);assert.equal(f.inventory.emptySlotsCount,36);assert.equal(f.shelfItems.emptySlotsCount,0);
  const shown=Array.from({length:3},(_,slot)=>f.shelfItems.getItem(slot)?.nameTag);assert(!shown.includes('Original 0'));assert(shown.includes('Original 3'));
 }finally{f.cleanup();}
});
test('all sold out empties shelf; subsequent real restock becomes eligible again',async()=>{
 const f=fixture(1);try{
  await f.coordinator.refresh('s1');await f.coordinator.withStockReady('s1',()=>{},()=>{f.escrow.withdraw('esc_lot0');f.escrow.release('esc_lot0');f.lots.get('lot0').status='SOLD';});assert.equal(f.shelfItems.emptySlotsCount,3);assert.equal(f.coordinator.choices('s1').length,0);
  await f.coordinator.withStockReady('s1',()=>{},()=>{f.escrow.reserve('esc_restock','s1');f.escrow.deposit('esc_restock',new ItemStack('minecraft:shield',1));const lot=f.lots.get('lot0');lot.status='ACTIVE';lot.escrowSlotKey='esc_restock';});assert.equal(f.shelfItems.emptySlotsCount,2);assert.equal(f.count(),1);
 }finally{f.cleanup();}
});
test('shared recall prevents concurrent buyers and stale guards stop financial effects after native awaits',async()=>{
 const f=fixture();try{
  await f.coordinator.refresh('s1');let allowed=true,actions=0;
  const first=f.coordinator.withStockReady('s1',()=>{if(!allowed)throw Error('Stale client');},()=>{actions++;});allowed=false;
  await assert.rejects(f.coordinator.withStockReady('s1',()=>{},()=>{actions++;}),/Another shelf/);await assert.rejects(first,/Stale client/);assert.equal(actions,0);assert.equal(f.count(),4);assert.equal(f.escrow.stockLoans('s1').length,0);
 }finally{f.cleanup();}
});
test('rotation preserves every original, while tier5 has a fixed three-reference selection',async()=>{
 const f=fixture(5);try{
  await f.coordinator.refresh('s1');const original=Array.from({length:3},(_,slot)=>f.shelfItems.getItem(slot)!.nameTag);f.advance();await f.coordinator.refresh('s1');assert.equal(f.count(),5);assert.notDeepEqual(Array.from({length:3},(_,slot)=>f.shelfItems.getItem(slot)!.nameTag),original);
  f.shop.tier=5;f.context.tier=5;await assert.rejects(f.coordinator.select('s1',f.coordinator.choices('s1').slice(0,4),()=>{}),/up to 3/);
 }finally{f.cleanup();}
});
test('legacy originals return once before the selection draws from ledger stock',async()=>{
 const f=fixture(1);try{
  f.inventory.setItem(0,new ItemStack('minecraft:diamond',1));await f.service.deposit('s1',f.player,0);await f.coordinator.refresh('s1');assert.equal(f.escrow.stockLoans('s1').length,0);
  await f.coordinator.migrateLegacy('s1',f.player,()=>{});assert.equal(f.inventory.getItem(0)!.typeId,'minecraft:diamond');assert.equal(f.escrow.stockLoans('s1').length,1);const count=f.count();await f.coordinator.migrateLegacy('s1',f.player,()=>{});assert.equal(f.count(),count);
 }finally{f.cleanup();}
});
