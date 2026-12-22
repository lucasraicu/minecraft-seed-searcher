import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ItemStack} from '@minecraft/server';
import {displaySampleIdentity} from '../../src/runtime/display_sample_identity.js';
import {shelfFixture as fixture} from './shelf_fixture.js';
test('the production shelf service deposits nine real samples, rotates in six existing buffers and returns every original once',async()=>{
 const f=fixture();try{
  const originals:string[]=[];for(let i=0;i<9;i++){const item=new ItemStack(i<6?'minecraft:diamond':'minecraft:shield',1);if(i===6){item.nameTag='Original shield';item.getComponent('minecraft:durability')!.damage=7;}if(i===7)item.setLore(Array.from({length:20},(_,n)=>`Original ${n}`));originals.push(displaySampleIdentity(item));f.inventory.setItem(i,item);}
  for(let i=0;i<9;i++)await f.service.deposit('s1',f.player,i);
  assert.equal(f.surfaceWrites(),0,'No hopper or other machinery may be placed above the public shelf');assert.equal(f.service.snapshot('s1').samples.length,9);assert.equal(f.shelfItems.emptySlotsCount,0);assert.equal(f.physical.slice(0,3).reduce((sum,c)=>sum+c.size-c.emptySlotsCount,0),6);assert.equal(f.count(),9);
  for(let i=0;i<4;i++){f.advance();await f.service.rotate('s1');assert.equal(f.count(),9);assert.equal(f.shelfItems.emptySlotsCount,0);assert.equal(f.entities.filter(e=>e.isValid).length,0);assert.equal(f.top.typeId,'minecraft:air');}
  assert.equal(f.service.canRelink('s1'),false);await f.service.returnAll('s1',f.player);assert.equal(f.service.canRelink('s1'),true);assert.equal(f.service.snapshot('s1').samples.length,0);assert.equal(f.count(),9);
  const returned=Array.from({length:36},(_,slot)=>f.inventory.getItem(slot)).filter(Boolean).map(item=>displaySampleIdentity(item));assert.deepEqual(returned.sort(),originals.sort());assert.equal(f.top.typeId,'minecraft:air');assert.equal(f.entities.filter(e=>e.isValid).length,0);
 }finally{f.cleanup();}
});
test('an uncertain native move stays held across cold load and recovery returns the one surviving actual item without replay',async()=>{
 const f=fixture();try{const item=new ItemStack('minecraft:diamond',1),identity=displaySampleIdentity(item);f.inventory.setItem(0,item);f.loseMoveReply();await assert.rejects(f.service.deposit('s1',f.player,0),/NATIVE_MOVE_REPLY_LOST/);
  assert.equal(f.service.snapshot('s1').status,'HELD');assert.equal(f.count(),1);const cold=f.cold();await cold.returnAll('s1',f.player);assert.equal(cold.snapshot('s1').status,'READY');assert.equal(displaySampleIdentity(f.inventory.getItem(0)),identity);assert.equal(f.count(),1);
 }finally{f.cleanup();}
});
test('a lost empty-cart removal reply is safely acknowledged after restart without replacing an extraction entity or its contents',async()=>{
 const f=fixture();try{f.inventory.setItem(0,new ItemStack('minecraft:diamond',1));f.loseRemoveReply();await assert.rejects(f.service.deposit('s1',f.player,0),/NATIVE_REMOVE_REPLY_LOST/);
  const created=f.entities.length;await f.cold().returnAll('s1',f.player);assert.equal(f.count(),1);assert.equal(f.inventory.getItem(0)!.typeId,'minecraft:diamond');assert.equal(f.entities.length,created);
 }finally{f.cleanup();}
});
test('unqualified custody, another owner and a changed fixture cannot move or take real items',async()=>{
 const f=fixture();try{f.inventory.setItem(0,new ItemStack('minecraft:diamond',1));f.qualify(false);await assert.rejects(f.service.deposit('s1',f.player,0),/awaiting qualification/);assert.equal(f.count(),1);f.qualify(true);
  await assert.rejects(f.service.deposit('s1',{...f.player,id:'foreign'},0),/own storefront/);await f.service.deposit('s1',f.player,0);f.context.binding.revision++;
  await assert.rejects(f.service.returnAll('s1',f.player),/fixture changed/);assert.equal(f.count(),1);assert.equal(f.service.canRelink('s1'),false);
 }finally{f.cleanup();}
});
test('a missing physical sample is held and never reconstructed from its journal evidence',async()=>{
 const f=fixture();try{f.inventory.setItem(0,new ItemStack('minecraft:diamond',1));f.loseMoveReply();await assert.rejects(f.service.deposit('s1',f.player,0));f.top.container.setItem(0,undefined);
  const cold=f.cold();await assert.rejects(cold.returnAll('s1',f.player),/contents differ/);assert.equal(cold.snapshot('s1').status,'HELD');assert.equal(f.count(),0);assert.equal(f.inventory.emptySlotsCount,36);
 }finally{f.cleanup();}
});
test('the five-slot tier permits only three manual samples, retains no hidden buffers and cannot start rotation',async()=>{
 const f=fixture();try{f.context.tier=5;for(let i=0;i<4;i++)f.inventory.setItem(i,new ItemStack('minecraft:diamond',1));for(let i=0;i<3;i++)await f.service.deposit('s1',f.player,i);
  assert.equal(f.service.snapshot('s1').samples.length,3);assert.equal(f.escrow.owns('display:s1:buffer:0','s1'),false);assert.equal(f.physical.slice(0,3).reduce((sum,c)=>sum+c.size-c.emptySlotsCount,0),0);
  await assert.rejects(f.service.deposit('s1',f.player,3),/permits 3/);f.advance();await f.service.rotate('s1');assert.equal(f.escrow.owns('display:s1:buffer:0','s1'),false);
  await f.service.returnAll('s1',f.player);assert.equal(f.count(),4);assert.equal(f.service.snapshot('s1').samples.length,0);
 }finally{f.cleanup();}
});

test('forty loaded displays are checked in the same due pass with serial moves and no overlapping timer pass',async()=>{
 const f=fixture();try{
  const ids=Array.from({length:40},(_,i)=>`s${i+1}`),seen:string[]=[],deadlines=new Map(ids.map(id=>[id,60000]));let now=60000,active=0,maxActive=0,release!:()=>void;
  f.service.rotate=async id=>{
   if(now<deadlines.get(id)!)return;
   active++;maxActive=Math.max(maxActive,active);seen.push(id);
   if(seen.length===1)await new Promise<void>(resolve=>{release=resolve;});
   now+=100;deadlines.set(id,now+60000);active--;
  };
  const first=f.service.rotateLoaded(ids,()=>true);assert.deepEqual(seen,['s1']);
  await f.service.rotateLoaded(ids,()=>true);assert.deepEqual(seen,['s1'],'A second timer must not compete for the native workspace');release();await first;
  assert.deepEqual(seen,ids);assert.equal(maxActive,1);assert.equal(now,64000,'The forty-stall poll must not add forty seconds to due work');
  now=120100;await f.service.rotateLoaded(ids,()=>true);assert.deepEqual(seen,[...ids,...ids]);assert.equal(maxActive,1);
 }finally{f.cleanup();}
});

test('rotation skips unloaded displays, stops on qualification loss and defers an owned workspace without holding other shelves',async()=>{
 const f=fixture(),warn=console.warn;try{
  const seen:string[]=[];f.service.rotate=async id=>{seen.push(id);if(id==='s2')f.qualify(false);};
  await f.service.rotateLoaded(['s1','s2','s3'],id=>id!=='s1');assert.deepEqual(seen,['s2']);
  f.qualify(true);const workKey=`shelf_workspace_${f.context.bankId}`;
  f.store.saveShard(workKey,'owned manual transfer');
  await f.service.rotateLoaded(['s1','s2'],()=>true);assert.deepEqual(seen,['s2']);assert.equal(f.service.snapshot('s1').status,'READY');
  f.store.deleteShard(workKey);console.warn=()=>{};
  f.service.rotate=async id=>{if(id==='s1')throw Error('Invalid fixture');seen.push(id);};
  await f.service.rotateLoaded(['s1','s2'],()=>true);assert.deepEqual(seen,['s2','s2'],'One invalid shelf must not prevent later healthy due shelves');
  await assert.rejects(f.service.rotateLoaded(Array.from({length:41},(_,i)=>`s${i}`),()=>true),/forty-stall capacity/);
 }finally{console.warn=warn;f.cleanup();}
});

test('listing-backed shelf borrows exact original units, fences source sale, and recalls the complete mixed stock without owner inventory',async()=>{
 const f=fixture();try{
  const originals=[new ItemStack('minecraft:diamond',64),new ItemStack('minecraft:shield',1),new ItemStack('minecraft:potion',1)];originals[1].nameTag='Original shield';originals[1].getComponent('minecraft:durability')!.damage=7;
  for(let i=0;i<originals.length;i++){f.escrow.reserve(`esc_sale_${i}`,'s1');f.escrow.deposit(`esc_sale_${i}`,originals[i]);}
  const before=f.count();await f.service.showListingStock('s1',['esc_sale_0','esc_sale_1','esc_sale_2']);
  assert.equal(f.count(),before);assert.equal(f.shelfItems.emptySlotsCount,0);assert.equal(f.escrow.stockLoans('s1').length,3);assert.throws(()=>f.escrow.peek('esc_sale_1'),/loaned/);assert.equal(f.inventory.emptySlotsCount,36);
  await f.service.recallListingStock('s1');assert.equal(f.count(),before);assert.equal(f.escrow.stockLoans('s1').length,0);assert.equal(f.service.snapshot('s1').samples.length,0);assert.equal(f.shelfItems.emptySlotsCount,3);
  for(let i=0;i<originals.length;i++)assert.equal(displaySampleIdentity(f.escrow.peek(`esc_sale_${i}`)),displaySampleIdentity(originals[i]));
  await f.service.recallListingStock('s1');assert.equal(f.count(),before);
 }finally{f.cleanup();}
});
test('lost native transfer reply during stock display is recovered from original loan and cold shelf evidence',async()=>{
 const f=fixture();try{
  const original=new ItemStack('minecraft:diamond',1);original.nameTag='Last listing unit';f.escrow.reserve('esc_last','s1');f.escrow.deposit('esc_last',original);f.loseMoveReply();
  await assert.rejects(f.service.showListingStock('s1',['esc_last']),/NATIVE_MOVE_REPLY_LOST/);assert.equal(f.count(),1);assert.equal(f.service.snapshot('s1').status,'HELD');
  const cold=f.cold();await cold.recallListingStock('s1');assert.equal(f.count(),1);assert.equal(f.escrow.stockLoans('s1').length,0);assert.equal(displaySampleIdentity(f.escrow.peek('esc_last')),displaySampleIdentity(original));assert.equal(f.inventory.emptySlotsCount,36);
 }finally{f.cleanup();}
});
test('independent legacy samples are never silently treated as sale stock',async()=>{
 const f=fixture();try{
  f.inventory.setItem(0,new ItemStack('minecraft:diamond',1));await f.service.deposit('s1',f.player,0);
  f.escrow.reserve('esc_sale','s1');f.escrow.deposit('esc_sale',new ItemStack('minecraft:diamond',16));
  await assert.rejects(f.service.showListingStock('s1',['esc_sale']),/legacy/);await assert.rejects(f.service.recallListingStock('s1'),/Legacy/);assert.equal(f.count(),17);
  await f.service.returnAll('s1',f.player);await f.service.showListingStock('s1',['esc_sale']);await f.service.recallListingStock('s1');assert.equal(f.count(),17);assert.equal(f.inventory.getItem(0)!.amount,1);assert.equal(f.escrow.peek('esc_sale')!.amount,16);
 }finally{f.cleanup();}
});

test('legacy full inventory preflight keeps originals on shelf without taking a native workspace lease',async()=>{
 const f=fixture();try{
  f.inventory.setItem(0,new ItemStack('minecraft:diamond',1));await f.service.deposit('s1',f.player,0);
  for(let slot=0;slot<36;slot++)f.inventory.setItem(slot,new ItemStack('minecraft:stone',64));
  const before=f.count();await assert.rejects(f.service.returnAll('s1',f.player),/slots empty before/);assert.equal(f.service.snapshot('s1').status,'READY');assert.equal(f.shelfItems.emptySlotsCount,2);assert.equal(f.count(),before);assert.equal(f.store.loadShard('shelf_workspace_bank'),null);
  f.inventory.setItem(0,undefined);await f.service.returnAll('s1',f.player);assert.equal(f.inventory.getItem(0)!.typeId,'minecraft:diamond');await f.service.returnAll('s1',f.player);assert.equal(f.service.snapshot('s1').samples.length,0);
 }finally{f.cleanup();}
});
