import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,mockHost,BlockPermutation,MockEntity,PlayerPermissionLevel} from '@minecraft/server';
import {createBankRuntime} from '../../src/runtime/bank.js';
import {BANK_LAYOUT} from '../../src/runtime/layout.js';
const dimension='minecraft:overworld',origin={x:-209,y:4,z:139};
const absolute=(p:{x:number;y:number;z:number})=>({x:origin.x+p.x,y:origin.y+p.y,z:origin.z+p.z});
const state={cx:origin.x+16,cz:origin.z+18,origin,dimension,structureHash:BANK_LAYOUT.structureHash,bounds:{min:absolute({x:-2,y:-6,z:-2}),max:absolute({x:34,y:33,z:38})}};
function fixture(){
 mockHost.reset();world.setDynamicProperty('bedrock_econ:bank_state',JSON.stringify(state));
 const dim=world.getDimension(dimension);
 for(const p of BANK_LAYOUT.tellers)mockHost.setBlock(dimension,absolute({x:Math.floor(p.x),y:p.y,z:Math.floor(p.z)}));
 for(const p of BANK_LAYOUT.terminals)mockHost.setBlock(dimension,absolute(p),p.typeId);
 return {dim,rt:createBankRuntime(BANK_LAYOUT)};
}
test('actual five teller stations and wall services survive refresh and runtime recreation without duplicates',()=>{
 const {dim,rt}=fixture();assert.equal(BANK_LAYOUT.tellers.length,5);assert.equal(BANK_LAYOUT.displays.length,0);
 rt.refreshDisplays();rt.refreshDisplays();const reloaded=createBankRuntime(BANK_LAYOUT);reloaded.refreshDisplays();
 const tellers=dim.getEntities({type:'economy:teller'});assert.equal(tellers.length,5);
 for(const spec of BANK_LAYOUT.tellers){const matches=tellers.filter(e=>e.location.x===origin.x+spec.x&&e.location.z===origin.z+spec.z);assert.equal(matches.length,1);assert.equal(reloaded.isTeller(matches[0]),true);}
 const first=tellers[0];first.teleport({...first.location,x:first.location.x+6});reloaded.refreshDisplays();assert.equal(dim.getEntities({type:'economy:teller'}).length,5);assert.equal(first.location.x,origin.x+BANK_LAYOUT.tellers[0].x);
 for(const spec of BANK_LAYOUT.terminals){assert.equal(reloaded.isTerminal(dim.getBlock(absolute(spec))!),true);const rogue=mockHost.setBlock(dimension,absolute({...spec,x:spec.x+40}),spec.typeId);assert.equal(reloaded.isTerminal(rogue),false);}
});
test('updating packs does not rebuild or add new teller entities to an older registered bank',()=>{
 const {rt,dim}=fixture();world.setDynamicProperty('bedrock_econ:bank_state',JSON.stringify({...state,structureHash:'older-template'}));
 const before=mockHost.stats.setPermutationCalls;rt.refreshDisplays();assert.equal(dim.getEntities({type:'economy:teller'}).length,0);assert.equal(mockHost.stats.setPermutationCalls,before);
 assert.equal(rt.isMaintenance(),true);
});
test('operators can inspect and edit blocks in an open bank; members and destructive-item interactions remain restricted',()=>{
 const {rt,dim}=fixture();world.setDynamicProperty('bedrock_econ:commissioned',true);world.setDynamicProperty('bedrock_econ:maintenance_mode',false);rt.installProtection();
 const op:any=new MockEntity('minecraft:player',absolute({x:16,y:1,z:18}),dim);op.playerPermissionLevel=PlayerPermissionLevel.Operator;
 const member:any=new MockEntity('minecraft:player',absolute({x:16,y:1,z:18}),dim);member.playerPermissionLevel=PlayerPermissionLevel.Member;
 const block=mockHost.setBlock(dimension,absolute({x:16,y:8,z:18}),'minecraft:chest');
 for(const player of [op,member]){
  const interact={player,block,cancel:false};world.beforeEvents.playerInteractWithBlock.trigger(interact);assert.equal(interact.cancel,player===member);
  const destroy={player,block,cancel:false};world.beforeEvents.playerBreakBlock.trigger(destroy);assert.equal(destroy.cancel,player===member);
  const place={player,block,face:'Up',cancel:false,permutationToPlace:BlockPermutation.resolve('minecraft:stone')};world.beforeEvents.playerPlaceBlock.trigger(place);assert.equal(place.cancel,player===member);
  const flint={player,block,cancel:false,itemStack:{typeId:'minecraft:flint_and_steel'}};world.beforeEvents.playerInteractWithBlock.trigger(flint);assert.equal(flint.cancel,true);
 }
});
