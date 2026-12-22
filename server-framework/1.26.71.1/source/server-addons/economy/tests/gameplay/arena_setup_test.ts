import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,ModalFormData,MessageFormData,MockPlayer,createMockPlatform} from './mock_minecraft.js';
import {openArenaSetup,verifyPlacedArena} from '../../src/gameplay/arena_setup_ui.js';
import {arenaPoint,arenaPlacementGeometry,type ArenaPlacement} from '../../src/runtime/arena_geometry.js';
import {ARENA_PROFILE} from '../../src/runtime/arena_profile.js';
const placement:ArenaPlacement={version:1,dimension:'minecraft:overworld',origin:{x:100,y:60,z:200},rotation:90,sourceSha256:ARENA_PROFILE.sourceSha256};
function fixture(placementOverride=placement){
 const placement=placementOverride;
 const blocks=new Map<string,any>(),key=(p:any)=>`${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`;
 for(const anchor of ARENA_PROFILE.anchors){const p=arenaPoint(placement.origin,placement.rotation,{x:anchor.x+.5,y:anchor.y,z:anchor.z+.5});blocks.set(key(p),{typeId:anchor.typeId});}
 const g=arenaPlacementGeometry(placement);
 for(const p of [g.safePlazaSpawn,...g.arenaTeamSpawns!.team_a,...g.arenaTeamSpawns!.team_b,...g.arenaFfaSpawns!]){
  blocks.set(key(p),{isAir:true,typeId:'minecraft:air'});blocks.set(key({...p,y:p.y+1}),{isAir:true,typeId:'minecraft:air'});blocks.set(key({...p,y:p.y-1}),{isSolid:true,typeId:'minecraft:stone'});
 }
 return {blocks,key,dimension:{getBlock:(p:any)=>blocks.get(key(p))}};
}
test('arena failures log attempted placement, stage and the missing checkpoint coordinates without saving',async()=>{
 const {platform}=createMockPlatform(),player=new MockPlayer('arena-failure-op','ArenaOp',true);platform.bank.maintenance=true;
 const get=(world as any).getDimension,modal=ModalFormData.prototype.show,warn=console.warn,set=(world as any).setDynamicProperty;
 const logs:string[]=[];let writes=0;
 try{
  (world as any).getDimension=()=>({getBlock:()=>undefined});(world as any).setDynamicProperty=()=>{writes++;};
  ModalFormData.prototype.show=async()=>({canceled:false,formValues:['-79','4','-179',0]} as any);
  console.warn=(message:string)=>logs.push(message);
  await openArenaSetup(player as any,platform);
  const data=JSON.parse(logs.find(message=>message.startsWith('[ARENA_SETUP]'))!.slice('[ARENA_SETUP] '.length));
  assert.equal(data.stage,'entrance checkpoint');assert.deepEqual(data.placement.origin,{x:-100,y:4,z:-200});assert.equal(data.placement.rotation,0);
  assert.match(data.error,/-65,6,-180.*unloaded/);assert.equal(writes,0);assert(player.messagesSent.some(message=>message.includes('-65,6,-180')));
 }finally{(world as any).getDimension=get;ModalFormData.prototype.show=modal;console.warn=warn;(world as any).setDynamicProperty=set;}
});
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
  ModalFormData.prototype.show=async()=>({canceled:false,formValues:['121','60','221',1]} as any);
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
  ModalFormData.prototype.show=async()=>({canceled:false,formValues:['121','60','221',1]} as any);
  MessageFormData.prototype.show=async()=>({canceled:false,selection:0} as any);
  await openArenaSetup(player as any,platform);
  const saved=JSON.parse(String(properties.get('bedrock_econ:combat_zone')));
  assert.equal(saved.arenaFloorSections.length,27);assert.equal(saved.arenaTeamSpawns.team_a.length,2);
  assert.deepEqual(saved.arenaCheckpoint,{x:Math.floor(saved.safePlazaSpawn.x),y:saved.safePlazaSpawn.y-1,z:Math.floor(saved.safePlazaSpawn.z)});
  assert.deepEqual(saved.safePlazaSpawn,saved.arenaSpectatorSpawn);assert.equal(saved.nativeQualified,undefined);
  assert.ok(player.messagesSent.some(message=>message.includes('native qualification')));
 }finally{(world as any).getDimension=get;world.getAllPlayers=players;ModalFormData.prototype.show=modal;MessageFormData.prototype.show=confirm;(world as any).setDynamicProperty=set;(world as any).getDynamicProperty=read;}
});

for(const rotation of [0,90,180,270] as const) {
 test(`arena survey refuses blocked, unloaded and unsupported FFA starts at rotation ${rotation}`,()=>{
  const placed={...placement,rotation},f=fixture(placed),geometry=arenaPlacementGeometry(placed),get=(world as any).getDimension,players=world.getAllPlayers;
  try{
   (world as any).getDimension=()=>f.dimension;world.getAllPlayers=()=>[];
   verifyPlacedArena(placed);
   for(const point of geometry.arenaFfaSpawns!){
    assert(![...geometry.arenaTeamSpawns!.team_a,...geometry.arenaTeamSpawns!.team_b].some(duel=>f.key(duel)===f.key(point)),'This regression must exercise space beyond the four duel starts');
    for(const [location,replacement] of [[{...point,y:point.y+1},{isAir:false,typeId:'minecraft:stone'}],[point,undefined],[{...point,y:point.y-1},{isAir:true,typeId:'minecraft:air'}]] as const){
     const key=f.key(location),original=f.blocks.get(key);
     if(replacement)f.blocks.set(key,replacement);else f.blocks.delete(key);
     assert.throws(()=>verifyPlacedArena(placed),/standing position/);
     f.blocks.set(key,original);verifyPlacedArena(placed);
    }
   }
  }finally{(world as any).getDimension=get;world.getAllPlayers=players;}
 });
 test(`arena automatically saves supported entrance checkpoint for rotation ${rotation} with four inputs`,async()=>{
  const placed={...placement,origin:{x:-100,y:4,z:-200},rotation},f=fixture(placed);
  const {platform}=createMockPlatform(),player=new MockPlayer(`rotation-${rotation}`,'ArenaOp',true);platform.bank.maintenance=true;
  const get=(world as any).getDimension,players=world.getAllPlayers,modal=ModalFormData.prototype.show,confirm=MessageFormData.prototype.show,set=(world as any).setDynamicProperty,read=(world as any).getDynamicProperty;
  const properties=new Map<string,unknown>();
  try {
   (world as any).getDimension=()=>f.dimension;world.getAllPlayers=()=>[];
   (world as any).setDynamicProperty=(k:string,v:unknown)=>properties.set(k,v);(world as any).getDynamicProperty=(k:string)=>properties.get(k);
   ModalFormData.prototype.show=async function(){assert.equal(this.controls.length,4);return {canceled:false,formValues:['-79','4','-179',[0,90,180,270].indexOf(rotation)]} as any;};
   MessageFormData.prototype.show=async()=>({canceled:false,selection:0} as any);
   await openArenaSetup(player as any,platform);
   const saved=JSON.parse(String(properties.get('bedrock_econ:combat_zone')));
   const expected={0:{x:-65,y:6,z:-180},90:{x:-78,y:6,z:-165},180:{x:-93,y:6,z:-178},270:{x:-80,y:6,z:-193}}[rotation];
   assert.deepEqual(saved.arenaCheckpoint,expected);
   assert.equal(saved.nativeQualified,undefined);
  } finally {(world as any).getDimension=get;world.getAllPlayers=players;ModalFormData.prototype.show=modal;MessageFormData.prototype.show=confirm;(world as any).setDynamicProperty=set;(world as any).getDynamicProperty=read;}
 });
}

test('setup rechecks all eight FFA starts after confirmation and saves nothing if one becomes blocked',async()=>{
 const f=fixture(),{platform}=createMockPlatform(),player=new MockPlayer('arena-ffa-stale-op','ArenaOp',true);platform.bank.maintenance=true;
 const get=(world as any).getDimension,players=world.getAllPlayers,modal=ModalFormData.prototype.show,confirm=MessageFormData.prototype.show,set=(world as any).setDynamicProperty,warn=console.warn;let writes=0;
 try{
  (world as any).getDimension=()=>f.dimension;world.getAllPlayers=()=>[];(world as any).setDynamicProperty=()=>{writes++;};console.warn=()=>{};
  ModalFormData.prototype.show=async()=>({canceled:false,formValues:['121','60','221',1]} as any);
  MessageFormData.prototype.show=async()=>{const point=arenaPlacementGeometry(placement).arenaFfaSpawns![7];f.blocks.set(f.key({...point,y:point.y+1}),{isAir:false,typeId:'minecraft:stone'});return {canceled:false,selection:0} as any;};
  await openArenaSetup(player as any,platform);assert.equal(writes,0);assert(player.messagesSent.some(message=>message.includes('standing position')));
 }finally{(world as any).getDimension=get;world.getAllPlayers=players;ModalFormData.prototype.show=modal;MessageFormData.prototype.show=confirm;(world as any).setDynamicProperty=set;console.warn=warn;}
});
