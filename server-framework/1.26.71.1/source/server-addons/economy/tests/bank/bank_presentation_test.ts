import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,mockHost,BlockPermutation,system,PlayerPermissionLevel} from '@minecraft/server';
import {updateBankPresentation,PREVIOUS_BANK_PRESENTATION} from '../../src/runtime/bank_presentation.js';
import {createBankRuntime} from '../../src/runtime/bank.js';

function fixture(){
 mockHost.reset();const origin={x:90,y:4,z:-28},dim=world.getDimension('minecraft:overworld');
 const state:any={cx:106,cz:-10,dimension:dim.id,origin,structureHash:PREVIOUS_BANK_PRESENTATION,bounds:{min:{x:88,y:-2,z:-30},max:{x:124,y:37,z:10}}};
 const at=(x:number,y:number,z:number)=>({x:origin.x+x,y:origin.y+y,z:origin.z+z});
 const set=(x:number,y:number,z:number,type:string,states={})=>{mockHost.setBlock(dim.id,at(x,y,z),type);dim.getBlock(at(x,y,z))!.permutation=BlockPermutation.resolve(type,states);};
 for(const x of [11,15,19,23,27]){
  set(x,1,11,'minecraft:birch_stairs');set(x,0,12,'minecraft:quartz_block');set(x,1,12,'minecraft:air');set(x,2,12,'minecraft:air');
  for(const dx of [-1,0,1]){
   const z=x===15||x===23?17:16;
   set(x+dx,1,z,dx===0?'minecraft:birch_stairs':'minecraft:wall_sign',dx===0?{weirdo_direction:2}:{facing_direction:dx<0?4:5});
   if(z===16)set(x+dx,1,17,'minecraft:air');
  }
 }
 world.setDynamicProperty('bedrock_econ:bank_state',JSON.stringify(state));world.setDynamicProperty('bedrock_econ:maintenance_mode',true);
 world.setDynamicProperty('bedrock_econ:commissioned',true);world.setDynamicProperty('bank:money_sentinel','unchanged');
 return{state,dim,at,set};
}
test('presentation upgrade aligns customer chairs/signs, preserves other state and is idempotent',()=>{
 const f=fixture(),next=updateBankPresentation(f.state,'new-template',f.dim);
 for(const x of [11,15,19,23,27])for(const dx of [-1,0,1])assert.equal(f.dim.getBlock(f.at(x+dx,1,17))!.typeId,dx===0?'minecraft:birch_stairs':'minecraft:wall_sign');
 for(const x of [11,19,27])for(const dx of [-1,0,1])assert(f.dim.getBlock(f.at(x+dx,1,16))!.isAir);
 assert.equal(world.getDynamicProperty('bedrock_econ:commissioned'),true);assert.equal(world.getDynamicProperty('bank:money_sentinel'),'unchanged');
 const writes=mockHost.stats.setPermutationCalls;updateBankPresentation(next,'new-template',f.dim);assert.equal(mockHost.stats.setPermutationCalls,writes);
 assert.equal(next.origin.z+17,-11);
});
test('presentation preflight refuses occupied/unloaded destinations and unsupported templates without writes',()=>{
 for(const defect of ['occupied','unloaded','not maintenance','unsupported']){
  const f=fixture();
  if(defect==='occupied')f.set(28,1,17,'minecraft:diamond_block');
  if(defect==='unloaded')mockHost.deleteBlock(f.dim.id,f.at(28,1,17));
  if(defect==='not maintenance')world.setDynamicProperty('bedrock_econ:maintenance_mode',false);
  if(defect==='unsupported')f.state.structureHash='ancient-bank';
  assert.throws(()=>updateBankPresentation(f.state,'new-template',f.dim));assert.equal(mockHost.stats.setPermutationCalls,0,defect);
 }
});
test('bank break denial gives an ordinary member a red HUD message',()=>{
 const f=fixture(),messages:string[]=[];
 const player:any={id:'member',isValid:true,playerPermissionLevel:PlayerPermissionLevel.Member,onScreenDisplay:{setActionBar:(s:string)=>messages.push(s)}};
 const rt=createBankRuntime({layoutVersion:1,verified:true,name:'bank',dimensions:{width:33,height:32,length:37},centroidOffset:{x:16,y:0,z:18},shulkers:[],tellers:[],displays:[],terminals:[]});
 rt.installProtection();const ev={player,block:f.dim.getBlock(f.at(11,1,11))!,cancel:false};
 world.beforeEvents.playerBreakBlock.trigger(ev);assert.equal(ev.cancel,true);system._flushTimeouts();assert.match(messages[0],/^§c.*cannot destroy blocks/);
});

import {BANK_FACADE_CLEANUP} from '../../src/runtime/bank_screens_layout.js';
import {BANK_LAYOUT} from '../../src/runtime/layout.js';
function facadeFixture(){
 const f=fixture();f.state.structureHash='f422ba031a0e3ea617972f274add22061f24fbe19eb15af20da8fd71f5466253';
 for(const c of BANK_FACADE_CLEANUP)f.set(c.x,c.y,c.z,c.expected);
 return f;
}
test('exterior update removes only approved fixtures and replaces four full blocks with quartz',()=>{
 const f=facadeFixture();const next=updateBankPresentation(f.state,BANK_LAYOUT.structureHash!,f.dim);
 assert.equal(BANK_FACADE_CLEANUP.length,19);
 assert.equal(BANK_FACADE_CLEANUP.filter(c=>c.replacement==='minecraft:quartz_block').length,4);
 for(const c of BANK_FACADE_CLEANUP)assert.equal(f.dim.getBlock(f.at(c.x,c.y,c.z))!.typeId,c.replacement);
 assert.equal(world.getDynamicProperty('bank:money_sentinel'),'unchanged');
 assert.equal(next.structureHash,BANK_LAYOUT.structureHash);
});
test('exterior cleanup preflights all fixtures and maintenance before any writes',()=>{
 for(const defect of ['changed','unloaded','open']){
  const f=facadeFixture(),last=BANK_FACADE_CLEANUP.at(-1)!;
  if(defect==='changed')f.set(last.x,last.y,last.z,'minecraft:diamond_block');
  if(defect==='unloaded')mockHost.deleteBlock(f.dim.id,f.at(last.x,last.y,last.z));
  if(defect==='open')world.setDynamicProperty('bedrock_econ:maintenance_mode',false);
  assert.throws(()=>updateBankPresentation(f.state,BANK_LAYOUT.structureHash!,f.dim));
  assert.equal(mockHost.stats.setPermutationCalls,0);
 }
});
