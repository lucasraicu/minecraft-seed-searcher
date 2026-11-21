import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore shared runner fixture
import {world,mockControl,ItemStack} from '@minecraft/server';
import {fixture} from './bank_setup_fixture.js';
import {finishBankSetup} from '../../src/runtime/bank_setup.js';
import {readColumnSetup} from '../../src/runtime/player_columns.js';
import {storefrontSlots,storefrontBindings,storefrontRevision,inspectStorefrontSlot,bindStorefront,boundStorefrontAt} from '../../src/runtime/storefronts.js';
beforeEach(()=>mockControl.reset());
function place(f:ReturnType<typeof fixture>,slotIndex:number){
 const slot=storefrontSlots(f.state)[slotIndex];
 for(const p of [slot.counter,slot.approach])f.at({...p,y:p.y-1}).typeId='minecraft:stone';
 f.at(slot.counter).typeId='economy:market_stall';f.at(slot.shelf).typeId='minecraft:birch_shelf';
 f.at(slot.shelf).permutation={getState:()=>slot.facing};return slot;
}
test('one counter and shelf route to the same verified bay and copied/unlinked blocks have no rights',async()=>{
 const f=fixture();await finishBankSetup(f.state,f.port);const slot=place(f,0);
 assert.equal(boundStorefrontAt(f.state,f.at(slot.counter)),undefined);assert.equal(boundStorefrontAt(f.state,f.at(slot.shelf)),undefined);
 const linked=bindStorefront(f.state,{bayNumber:1,slotId:slot.slotId,expectedRevision:1,operatorId:'op',now:1000},()=>{},()=>false);
 assert.equal(boundStorefrontAt(f.state,f.at(slot.counter))!.binding.stallId,linked.stallId);
 assert.equal(boundStorefrontAt(f.state,f.at(slot.shelf))!.binding.stallId,linked.stallId);
 const rogue=f.at({...slot.counter,x:slot.counter.x+2});rogue.typeId='economy:market_stall';assert.equal(boundStorefrontAt(f.state,rogue),undefined);
 const before=String(world.getDynamicProperty('economy:storefront_registry'));const read=storefrontBindings(f.state);(read[0] as any).bayNumber=20;
 assert.equal(String(world.getDynamicProperty('economy:storefront_registry')),before);assert.equal(storefrontBindings(f.state)[0].bayNumber,1);
});
test('permission, stale confirmations and duplicate slot ownership refuse without changing the accepted binding',async()=>{
 const f=fixture();await finishBankSetup(f.state,f.port);const first=place(f,0),second=place(f,1);
 const input={bayNumber:1,slotId:first.slotId,expectedRevision:1,operatorId:'op',now:1000};
 assert.throws(()=>bindStorefront(f.state,input,()=>{throw Error('permission revoked');},()=>true),/permission/);
 assert.equal(world.getDynamicProperty('economy:storefront_registry'),undefined);
 bindStorefront(f.state,input,()=>{},()=>true);const before=String(world.getDynamicProperty('economy:storefront_registry'));
 assert.throws(()=>bindStorefront(f.state,{...input,bayNumber:2,slotId:second.slotId},()=>{},()=>true),/mapping changed/);
 assert.throws(()=>bindStorefront(f.state,{...input,bayNumber:2,expectedRevision:2},()=>{},()=>true),/another numbered bay/);
 assert.equal(String(world.getDynamicProperty('economy:storefront_registry')),before);
});
test('relocation keeps existing shop/column/goods; unresolved samples block it and stale old counter stops routing',async()=>{
 const f=fixture();await finishBankSetup(f.state,f.port);const first=place(f,0),second=place(f,19);
 const columnBefore=JSON.stringify(readColumnSetup(f.state)),unit=readColumnSetup(f.state).columns[0].units[0];f.at(unit.a).container.setItem(0,new ItemStack('minecraft:diamond',7));
 const generation=f.engine.getLedger().generation;
 const input={bayNumber:1,slotId:first.slotId,expectedRevision:1,operatorId:'op',now:1000};bindStorefront(f.state,input,()=>{},()=>true);
 assert.throws(()=>bindStorefront(f.state,{...input,slotId:second.slotId,expectedRevision:2},()=>{},()=>false),/display samples/);
 bindStorefront(f.state,{...input,slotId:second.slotId,expectedRevision:2},()=>{},()=>true);
 assert.equal(boundStorefrontAt(f.state,f.at(first.counter)),undefined);assert.equal(boundStorefrontAt(f.state,f.at(second.shelf))!.binding.bayNumber,1);
 assert.equal(JSON.stringify(readColumnSetup(f.state)),columnBefore);assert.equal(f.at(unit.a).container.getItem(0).amount,7);
 assert.equal(f.engine.getLedger().generation,generation);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
 assert.equal(storefrontRevision(f.state),3);
});
test('ordinary barrel, wrong-facing shelf, blocked aisle and unregistered upstairs bay cannot link',async()=>{
 const f=fixture(),slot=place(f,0),input={bayNumber:1,slotId:slot.slotId,expectedRevision:1,operatorId:'op',now:1000};
 assert.throws(()=>bindStorefront(f.state,input,()=>{},()=>true),/upstairs bay/);await finishBankSetup(f.state,f.port);
 f.at(slot.counter).typeId='minecraft:barrel';assert.throws(()=>bindStorefront(f.state,input,()=>{},()=>true),/economy:market_stall/);
 f.at(slot.counter).typeId='economy:market_stall';f.at(slot.shelf).permutation={getState:()=>slot.facing==='east'?'west':'east'};
 assert.throws(()=>bindStorefront(f.state,input,()=>{},()=>true),/middle aisle/);f.at(slot.shelf).permutation={getState:()=>slot.facing};
 f.at(slot.approach).typeId='minecraft:stone';assert.throws(()=>inspectStorefrontSlot(f.state,slot.slotId,true),/aisle/);
 assert.equal(world.getDynamicProperty('economy:storefront_registry'),undefined);
});
