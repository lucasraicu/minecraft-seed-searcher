import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,ModalFormData,MessageFormData,MockPlayer,createMockPlatform} from './mock_minecraft.js';
import {openArenaSetup,verifyPlacedArena} from '../../src/gameplay/arena_setup_ui.js';
import {arenaPoint,arenaPlacementGeometry,type ArenaPlacement} from '../../src/runtime/arena_geometry.js';
import {ARENA_PROFILE} from '../../src/runtime/arena_profile.js';
const placement:ArenaPlacement={version:1,dimension:'minecraft:overworld',origin:{x:100,y:60,z:200},rotation:90,sourceSha256:ARENA_PROFILE.sourceSha256};
function fixture(){
 const blocks=new Map<string,any>(),key=(p:any)=>`${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`;
 for(const anchor of ARENA_PROFILE.anchors){const p=arenaPoint(placement.origin,placement.rotation,{x:anchor.x+.5,y:anchor.y,z:anchor.z+.5});blocks.set(key(p),{typeId:anchor.typeId});}
 const g=arenaPlacementGeometry(placement);
 for(const p of [g.safePlazaSpawn,...g.arenaTeamSpawns!.team_a,...g.arenaTeamSpawns!.team_b]){
  blocks.set(key(p),{isAir:true,typeId:'minecraft:air'});blocks.set(key({...p,y:p.y+1}),{isAir:true,typeId:'minecraft:air'});blocks.set(key({...p,y:p.y-1}),{isSolid:true,typeId:'minecraft:stone'});
 }
 return {blocks,key,dimension:{getBlock:(p:any)=>blocks.get(key(p))}};
}
test('arena commissioning validates rotated landmarks, entry and fighter space without block writes',()=>{
 const f=fixture(),get=(world as any).getDimension,players=world.getAllPlayers;
 try{
  (world as any).getDimension=()=>f.dimension;world.getAllPlayers=()=>[];
  verifyPlacedArena(placement);
  const anchor=ARENA_PROFILE.anchors[0],p=arenaPoint(placement.origin,placement.rotation,{x:anchor.x+.5,y:anchor.y,z:anchor.z+.5});f.blocks.delete(f.key(p));
  assert.throws(()=>verifyPlacedArena(placement),/does not match/);
 }finally{(world as any).getDimension=get;world.getAllPlayers=players;}
});
test('operator setup rechecks maintenance after confirmation and never saves on lost permission',async()=>{
 const f=fixture(),{platform}=createMockPlatform(),player=new MockPlayer('arena-op','ArenaOp',true);platform.bank.maintenance=true;
 const get=(world as any).getDimension,players=world.getAllPlayers,modal=ModalFormData.prototype.show,confirm=MessageFormData.prototype.show,set=(world as any).setDynamicProperty;
 let writes=0;
 try{
  (world as any).getDimension=()=>f.dimension;world.getAllPlayers=()=>[];(world as any).setDynamicProperty=()=>{writes++;};
  ModalFormData.prototype.show=async()=>({canceled:false,formValues:['100','60','200',1,...(()=>{const p=arenaPlacementGeometry(placement).safePlazaSpawn;return [String(Math.floor(p.x)),String(p.y-1),String(Math.floor(p.z))];})()]} as any);
  MessageFormData.prototype.show=async()=>{platform.bank.maintenance=false;return {canceled:false,selection:0} as any;};
  await openArenaSetup(player as any,platform);assert.equal(writes,0);
 }finally{(world as any).getDimension=get;world.getAllPlayers=players;ModalFormData.prototype.show=modal;MessageFormData.prototype.show=confirm;(world as any).setDynamicProperty=set;}
});
test('arena commissioning refuses occupied arena footprints',()=>{
 const f=fixture(),get=(world as any).getDimension,players=world.getAllPlayers;
 try{
  (world as any).getDimension=()=>f.dimension;world.getAllPlayers=()=>[{dimension:{id:placement.dimension},location:{x:110,y:66,z:210}}] as any;
  assert.throws(()=>verifyPlacedArena(placement),/Everyone must leave/);
 }finally{(world as any).getDimension=get;world.getAllPlayers=players;}
});
test('confirmed operator setup persists only reviewed geometry and keeps the native qualification gate separate',async()=>{
 const f=fixture(),{platform}=createMockPlatform(),player=new MockPlayer('arena-save-op','ArenaOp',true);platform.bank.maintenance=true;
 const get=(world as any).getDimension,players=world.getAllPlayers,modal=ModalFormData.prototype.show,confirm=MessageFormData.prototype.show,set=(world as any).setDynamicProperty,read=(world as any).getDynamicProperty;
 const properties=new Map<string,unknown>();
 try{
  (world as any).getDimension=()=>f.dimension;world.getAllPlayers=()=>[];
  (world as any).setDynamicProperty=(key:string,value:unknown)=>properties.set(key,value);(world as any).getDynamicProperty=(key:string)=>properties.get(key);
  ModalFormData.prototype.show=async()=>({canceled:false,formValues:['100','60','200',1,...(()=>{const p=arenaPlacementGeometry(placement).safePlazaSpawn;return [String(Math.floor(p.x)),String(p.y-1),String(Math.floor(p.z))];})()]} as any);
  MessageFormData.prototype.show=async()=>({canceled:false,selection:0} as any);
  await openArenaSetup(player as any,platform);
  const saved=JSON.parse(String(properties.get('bedrock_econ:combat_zone')));
  assert.equal(saved.arenaFloorSections.length,27);assert.equal(saved.arenaTeamSpawns.team_a.length,2);
  assert.deepEqual(saved.safePlazaSpawn,saved.arenaSpectatorSpawn);assert.equal(saved.nativeQualified,undefined);
  assert.ok(player.messagesSent.some(message=>message.includes('native qualification')));
 }finally{(world as any).getDimension=get;world.getAllPlayers=players;ModalFormData.prototype.show=modal;MessageFormData.prototype.show=confirm;(world as any).setDynamicProperty=set;(world as any).getDynamicProperty=read;}
});
