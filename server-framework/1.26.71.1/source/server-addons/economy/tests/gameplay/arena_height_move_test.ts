import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,system,ScriptEventSource,createMockPlatform} from './mock_minecraft.js';
import {assertArenaMoveIdle,installArenaHeightBackupBridge,permutation} from '../../src/runtime/arena_height_move.js';
import {arenaRelocationBlocksRuntime,ARENA_MOVE_KEY,ARENA_PROCESS_NONCE} from '../../src/runtime/arena_relocation_state.js';
test('arena relocation idle gate blocks every pending obligation and permits only resolved state',()=>{
 const {platform}=createMockPlatform(),get=world.getDynamicProperty;world.getDynamicProperty=()=>undefined;platform.bank.maintenance=true;
 try{
  const ledger=platform.engine.getLedger();assert.doesNotThrow(()=>assertArenaMoveIdle(platform));
  for(const id of ['arena:reservation','arena:spawn_cleanup:one','arena:practice_return:one','arena:respawn:one']){
   ledger.publicHolds.set(id,{holdId:id,kind:'SERVICE_STATE',coins:0,status:'HELD',revision:1,createdAt:1} as any);assert.throws(()=>assertArenaMoveIdle(platform),/Resolve all/);ledger.publicHolds.delete(id);
  }
  ledger.publicHolds.set('arena:queue',{holdId:'arena:queue',kind:'SERVICE_STATE',coins:0,status:'HELD',revision:1,createdAt:1,payload:JSON.stringify({version:1,data:{entries:[{accountId:'waiting'}]}})} as any);assert.throws(()=>assertArenaMoveIdle(platform),/queue must be empty/);ledger.publicHolds.clear();
  ledger.publicHolds.set('arena:match:free',{holdId:'arena:match:free',kind:'ARENA_ESCROW',coins:0,status:'HELD',revision:1,createdAt:1} as any);assert.throws(()=>assertArenaMoveIdle(platform),/Resolve all/);ledger.publicHolds.clear();
  platform.bank.maintenance=false;assert.throws(()=>assertArenaMoveIdle(platform),/maintenance/);
 }finally{world.getDynamicProperty=get;}
});
test('changed geometry, partial movement and same-process completion keep arena runtime closed',()=>{
 const get=world.getDynamicProperty,props=new Map<string,unknown>();world.getDynamicProperty=(key:string)=>props.get(key) as any;
 try{
  assert.equal(arenaRelocationBlocksRuntime(),false);props.set(ARENA_MOVE_KEY,JSON.stringify({version:1,phase:'HELD',bootNonce:'previous-runtime'}));assert.equal(arenaRelocationBlocksRuntime(),true);
  props.set(ARENA_MOVE_KEY,JSON.stringify({version:1,phase:'RESTART_REQUIRED',bootNonce:ARENA_PROCESS_NONCE,targetConfigurationSignature:'new geometry'}));props.set('bedrock_econ:combat_zone','new geometry');assert.equal(arenaRelocationBlocksRuntime(),true);
  props.set(ARENA_MOVE_KEY,JSON.stringify({version:1,phase:'RESTART_REQUIRED',bootNonce:'previous-runtime',targetConfigurationSignature:'new geometry'}));assert.equal(arenaRelocationBlocksRuntime(),false);props.set('bedrock_econ:combat_zone','different geometry');assert.equal(arenaRelocationBlocksRuntime(),true);
 }finally{world.getDynamicProperty=get;}
});
test('paired backup proof accepts only current request acknowledgement from trusted server source',()=>{
 const get=world.getDynamicProperty,set=(world as any).setDynamicProperty,props=new Map<string,unknown>(),key='bedrock_econ:arena_move_paired_backup_v1',request={version:1,requestId:'arena_backup_current',previewSignature:'reviewed preview',expiresAt:Date.now()+60000};
 world.getDynamicProperty=(key:string)=>props.get(key) as any;(world as any).setDynamicProperty=(key:string,value:unknown)=>props.set(key,value);props.set('bedrock_econ:arena_move_backup_request_v1',JSON.stringify(request));
 installArenaHeightBackupBridge();const emit=(extra:any={},body:any={})=>{for(const listener of (system.afterEvents.scriptEventReceive as any).listeners)listener({id:'economy:arena_move_backup_ack',sourceType:ScriptEventSource.Server,message:JSON.stringify({requestId:request.requestId,previewSignature:request.previewSignature,id:'real stopped paired backup',manifestSha256:'a'.repeat(64),verified:true,...body}),...extra});};
 try{
  emit({sourceType:ScriptEventSource.Entity});emit({sourceEntity:{}});emit({sourceBlock:{}});assert.equal(props.has(key),false);
  emit({}, {requestId:'different-request'});emit({}, {verified:false});assert.equal(props.has(key),false);
  emit();assert.equal(JSON.parse(String(props.get(key))).verified,true);
  props.set(ARENA_MOVE_KEY,JSON.stringify({version:1,phase:'CLEANUP',bootNonce:ARENA_PROCESS_NONCE,preview:{from:{origin:{x:100,y:4,z:200}},to:{origin:{x:100,y:1,z:200}}}}));
  const inside:any={block:{dimension:{id:'minecraft:overworld'},location:{x:120,y:3,z:220}},cancel:false},outside:any={block:{dimension:{id:'minecraft:overworld'},location:{x:20,y:3,z:20}},cancel:false};
  for(const listener of (world.beforeEvents.playerPlaceBlock as any).listeners){listener(inside);listener(outside);}assert.equal(inside.cancel,true);assert.equal(outside.cancel,false);

 }finally{world.getDynamicProperty=get;(world as any).setDynamicProperty=set;}
});

test('arena comparison allows only native derived wire suspension while retaining every functional state',()=>{
 const base={suspended_bit:false,powered_bit:false,disarmed_bit:false,attached_bit:false,'minecraft:connection_east':true};
 const value=(states:any,type='minecraft:trip_wire')=>({type:{id:type},getAllStates:()=>states,getState:(key:string)=>states[key]}) as any;
 assert.equal(permutation(value(base)),permutation(value({...base,suspended_bit:true})));
 for(const key of ['powered_bit','disarmed_bit','attached_bit','minecraft:connection_east'])assert.notEqual(permutation(value(base)),permutation(value({...base,[key]:!base[key as keyof typeof base]})));
 assert.notEqual(permutation(value(base,'minecraft:stone')),permutation(value({...base,suspended_bit:true},'minecraft:stone')));
});
