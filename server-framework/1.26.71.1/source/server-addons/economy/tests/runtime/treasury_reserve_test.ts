import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Container,ItemStack} from '@minecraft/server';
import {NativeStaffDiamondSource} from '../../src/runtime/treasury_reserve.js';
import type {StaffReserveConfig} from '../../src/core/treasury_reserve.js';
function fixture(){
  const config:StaffReserveConfig={version:1,revision:1,configuredBy:'operator',configuredAt:1000,sourceId:'staff:10:70:10',dimension:'minecraft:overworld',x:10,y:70,z:10};
  let current:StaffReserveConfig|undefined={...config},available=true;
  const chest=new Container(27);
  for(let slot=0;slot<9;slot++)chest.setItem(slot,new ItemStack('minecraft:diamond',64));
  const source=new NativeStaffDiamondSource(config,{container:()=>{if(!available)throw Error('Chest unloaded');return chest;},registration:()=>current});
  return {config,chest,source,rebind:()=>{current={...config,revision:2};},unload:()=>{available=false;},double:()=>{(chest as any).size=54;}};
}
test('real staff chest custody preserves exact ordinary-diamond totals across fragmented slots and each readback',()=>{
  const f=fixture(),snapshot=f.source.inspect();assert.equal(snapshot.diamonds,576);
  assert.deepEqual(f.source.removeDiamonds(500,snapshot.manifest),{success:true,removedCount:500});
  assert.equal(f.source.inspect().diamonds,76);assert.equal(f.chest.getItem(7)!.amount,12);assert.equal(f.chest.getItem(8)!.amount,64);
  assert.equal(f.chest.getItem(0),undefined);
});
test('renamed or lore-bearing diamonds and other goods refuse before custody',()=>{
  const items=[new ItemStack('minecraft:emerald',1),new ItemStack('minecraft:diamond',1),new ItemStack('minecraft:diamond',1)];
  items[1].nameTag='Customer gem';items[2].setLore(['Keep this']);
  for(const item of items){const f=fixture();f.chest.setItem(9,item);assert.throws(()=>f.source.inspect(),/only ordinary/);assert.equal(f.chest.getItem(0)!.amount,64);}
});
test('a changed manifest or source registration cannot remove from stale previews',()=>{
  const f=fixture(),snapshot=f.source.inspect();f.chest.setItem(8,new ItemStack('minecraft:diamond',63));
  assert.deepEqual(f.source.removeDiamonds(500,snapshot.manifest),{success:false,removedCount:0});assert.equal(f.chest.getItem(0)!.amount,64);
  f.rebind();assert.throws(()=>f.source.removeDiamonds(500,f.source.inspect().manifest),/registration changed/);assert.equal(f.chest.getItem(0)!.amount,64);
});
test('unloaded, paired or unavailable chests refuse, and a write-before-throw propagates ambiguity for the engine fence',()=>{
  const unloaded=fixture();unloaded.unload();assert.throws(()=>unloaded.source.inspect(),/unloaded/);
  const paired=fixture();paired.double();assert.throws(()=>paired.source.inspect(),/single27/);
  const f=fixture(),snapshot=f.source.inspect(),write=f.chest.setItem.bind(f.chest);let writes=0;
  f.chest.setItem=(slot,item)=>{writes++;write(slot,item);throw Error('Native readback lost after write');};
  assert.throws(()=>f.source.removeDiamonds(500,snapshot.manifest),/after write/);assert.equal(writes,1);assert.equal(f.chest.getItem(0),undefined);
});
