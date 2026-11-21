import {world,system,GameMode,StructureSaveMode,type Player} from '@minecraft/server';
// @ts-ignore actual native fixture module
import * as gameTest from '@minecraft/server-gametest';
import {createPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {configureBankLayout} from '../../server-addons/economy/src/runtime/bank.js';
import {BANK_LAYOUT} from '../../server-addons/economy/src/runtime/layout.js';
import {ARENA_PROFILE} from '../../server-addons/economy/src/runtime/arena_profile.js';
import {previewArenaHeight,requestArenaHeightBackup,createArenaHeightMovePort,executeArenaHeightMove,arenaHeightMoveRecord,installArenaHeightBackupBridge,savedArenaPlacement} from '../../server-addons/economy/src/runtime/arena_height_move.js';
import {ARENA_MOVE_KEY,arenaRelocationBlocksRuntime} from '../../server-addons/economy/src/runtime/arena_relocation_state.js';
import {persistArenaPlacement} from '../../server-addons/economy/src/gameplay/arena_setup_ui.js';
import {civicPlacementZone,verifyCivicPlacement} from '../../server-addons/economy/src/runtime/civic_structures.js';
import {saveCivicZone,waitForCivicRegistration} from '../../server-addons/economy/src/runtime/civic_zones.js';
import {relocateArenaHeight,type ArenaMoveRecord} from '../../server-addons/economy/src/core/arena_relocation.js';
import {assert,wait} from './native_support.js';
const key='qualification:arena_height_scene';
export function runHeight(stage:'prepare'|'capture'|'restore'|'inspect'|'fault'|'faultrestore',ack?:any):void{system.run(async()=>{
 const phase=stage==='prepare'||stage==='inspect'||stage==='fault'?`competitive_height_${stage}_capture`:stage==='faultrestore'?'competitive_height_fault_restore':`competitive_height_${stage}`,receipt:any={probe:'competitive-integrated-v1',phase,status:'FAIL',checks:{},errors:[],fixtureOnly:true,clientTested:false};let player:Player|undefined;
 try{
  const dimension=world.getDimension('minecraft:overworld');await world.tickingAreaManager.createTickingArea(`height_${stage}_bank`,{dimension,from:{x:-32,y:60,z:-32},to:{x:79,y:127,z:79}});await world.tickingAreaManager.createTickingArea(`height_${stage}`,{dimension,from:{x:80,y:64,z:80},to:{x:159,y:127,z:159}});await wait(3);
  configureBankLayout(BANK_LAYOUT);const platform=createPlatform();assert(platform.bank.getState()&&platform.engine.getBankCommission()?.commissioned,'Verified bank seed missing');player=gameTest.spawnSimulatedPlayer({dimension,x:82,y:82,z:82},`Height_${stage}`,GameMode.Creative) as Player;await wait(3);platform.bank.setMaintenance(player!,true);installArenaHeightBackupBridge();
  if(stage==='inspect'){
   const asset=world.structureManager.get('economy:arena_colosseum')!,original=world.structureManager.get('economy:arena_move_native_fault')!,union=world.structureManager.get('economy:arena_move_native_fault_union')!;
   receipt.entities=dimension.getEntities({location:{x:96,y:77,z:96},volume:{x:43,y:27,z:43}}).map(entity=>({id:entity.id,type:entity.typeId,location:entity.location,item:(entity.getComponent('minecraft:item') as any)?.itemStack?.typeId}));receipt.missingCarpets=[];const held=arenaHeightMoveRecord(),moving=held?.nativeBackup?world.structureManager.get(held.nativeBackup+'_placement'):undefined;
   if(moving&&held){for(let y=13;y<=14;y++)for(let x=0;x<43;x++)for(let z=0;z<43;z++){const expected=moving.getBlockPermutation({x,y,z});if(expected?.type.id!=='minecraft:light_blue_carpet')continue;const point={x:96+x,y:77+y,z:96+z},actual=dimension.getBlock(point),below=dimension.getBlock({...point,y:point.y-1});if(actual?.typeId!==expected.type.id)receipt.missingCarpets.push({local:{x,y,z},point,actual:actual?.typeId,below:below?.typeId,belowStates:below?.permutation.getAllStates(),assetBelow:world.structureManager.get('economy:arena_colosseum')?.getBlockPermutation({x,y:y-1,z})?.type.id,originalBelow:world.structureManager.get(held.nativeBackup!)?.getBlockPermutation({x,y:y-1,z})?.type.id,expectedBelow:moving.getBlockPermutation({x,y:y-1,z})?.type.id,bodyBelow:world.structureManager.get(held.nativeBackup!+'_body')?.getBlockPermutation({x,y:y-1,z})?.type.id});}}
   receipt.tripwireStates=[];if(moving){for(const [x,y,z] of [[4,13,13],[4,13,14],[5,13,11],[33,12,34]]){const expected=moving.getBlockPermutation({x,y,z}),actual=dimension.getBlock({x:96+x,y:77+y,z:96+z});receipt.tripwireStates.push({local:{x,y,z},expected:expected?.type.id,expectedStates:expected?.getAllStates(),actual:actual?.typeId,actualStates:actual?.permutation.getAllStates()});}}
   receipt.bodyMismatches=[];if(moving&&held){const body=world.structureManager.get(held.nativeBackup!+'_body');for(let y=0;y<24;y++){for(let x=0;x<43;x++)for(let z=0;z<43;z++){const expected=moving.getBlockPermutation({x,y,z}),actual=dimension.getBlock({x:96+x,y:77+y,z:96+z});if(expected&&actual?.typeId!==expected.type.id)receipt.bodyMismatches.push({local:{x,y,z},expected:expected.type.id,actual:actual?.typeId,body:body?.getBlockPermutation({x,y,z})?.type.id});}await wait();}}
   receipt.comparison=[];
   for(const [x,y,z] of [[7,3,11],[8,3,11],[7,6,11],[8,6,11],[21,2,21]]){
    const point={x:96+x,y:80+y,z:96+z},actual=dimension.getBlock(point),a=asset.getBlockPermutation({x,y,z}),b=original.getBlockPermutation({x,y,z}),c=union.getBlockPermutation({x,y:y+3,z});
    receipt.comparison.push({point,actual:actual?.typeId,actualStates:actual?.permutation.getAllStates(),asset:a?.type.id,assetStates:a?.getAllStates(),original:b?.type.id,originalStates:b?.getAllStates(),union:c?.type.id,unionStates:c?.getAllStates()});
   }
   receipt.checks.nativeArenaHeightInspection=true;
  }else if(stage==='prepare'){
   receipt.stage='ground';for(let x=95;x<=139;x++)for(let z=95;z<=139;z++){for(let y=77;y<=79;y++)dimension.getBlock({x,y,z})!.setType('minecraft:stone');if((z-95)%16===15)await wait();}
   const original={version:1 as const,dimension:dimension.id,origin:{x:96,y:80,z:96},rotation:0 as const,sourceSha256:ARENA_PROFILE.sourceSha256};world.structureManager.place('economy:arena_colosseum',dimension,original.origin,{includeBlocks:true,includeEntities:false,integrity:1});await wait(2);
   verifyCivicPlacement({kind:'arena',origin:original.origin,rotation:0});persistArenaPlacement(original);const zone=civicPlacementZone({kind:'arena',origin:original.origin,rotation:0});saveCivicZone(zone);await waitForCivicRegistration(zone);
   receipt.stage='preview';const preview=await previewArenaHeight(player!,platform,80);assert(preview.from.origin.y===80&&preview.to.origin.y===77,'Grounded arena origin mismatch');const request=requestArenaHeightBackup(player!,platform,preview);world.setDynamicProperty(key,JSON.stringify({version:1,preview,request}));receipt.checks.nativeArenaHeightBackupPrepared=true;
  }else if(stage==='capture'||stage==='fault'){
   const previousRandomTickSpeed=world.gameRules.randomTickSpeed;if(stage==='fault')world.gameRules.randomTickSpeed=0;receipt.qualificationRandomTickFreeze=stage==='fault';
   const raw=world.getDynamicProperty(key);assert(typeof raw==='string'&&ack?.verified,'Actual stopped preview and host-verified backup ACK missing');const scene=JSON.parse(raw);system.sendScriptEvent('economy:arena_move_backup_ack',JSON.stringify(ack));await wait(2);
   // Fixture-only per-feature readiness override permits this exact native test;
   // product gates remain false until current-source paired proof is accepted.
   platform.isNativeArenaHeightMoveQualified=()=>true;receipt.nativeMoveReadinessOverride=true;
   if(stage==='fault'){
    receipt.stage='actual-native-lost-reply';
    const faultPort=createArenaHeightMovePort(player!,platform,scene.preview),placeOriginal=faultPort.placeOriginal;let writes=0,held=false;
    faultPort.placeOriginal=async record=>{await placeOriginal(record);writes++;throw Error('EXPECTED_NATIVE_MOVE_REPLY_LOST');};
    try{await relocateArenaHeight(scene.preview,faultPort,'arena_move_native_fault');}catch(error){held=String(error).includes('EXPECTED_NATIVE_MOVE_REPLY_LOST');receipt.interruption=String(error);}
    const fault=arenaHeightMoveRecord();assert(held&&fault?.phase==='HELD'&&writes===1&&arenaRelocationBlocksRuntime(),`Actual full-arena native lost-reply write was not fenced: ${receipt.interruption??'no exception'}`);
    let replayBlocked=false;try{await executeArenaHeightMove(player!,platform,scene.preview);}catch(error){replayBlocked=String(error).includes('already has saved state');}assert(replayBlocked,'Held native placement was automatically repeated');
    assert(fault!.detachCursor===scene.preview.detachCount&&scene.preview.detachCount>0,'Actual source detachment incomplete');await faultPort.verifyTarget(fault!);world.setDynamicProperty('qualification:height_fault_record',JSON.stringify(fault));receipt.checks.nativeArenaMovePartialRecoveryFence=true;
    world.gameRules.randomTickSpeed=previousRandomTickSpeed;receipt.randomTickRuleRestored=world.gameRules.randomTickSpeed===previousRandomTickSpeed;
   }else{
   receipt.stage='verified-real-move';const moved=await executeArenaHeightMove(player!,platform,scene.preview);
   receipt.detachedOriginals=moved.detachCursor;assert(moved.detachCursor===scene.preview.detachCount&&scene.preview.detachCount>0,'Actual source detachment incomplete');assert(moved.phase==='RESTART_REQUIRED'&&arenaHeightMoveRecord()?.phase==='RESTART_REQUIRED'&&arenaRelocationBlocksRuntime(),'Actual move must remain blocked until a new process');assert(savedArenaPlacement().origin.y===77,'New persisted checkpoint/geometry is not grounded');verifyCivicPlacement({kind:'arena',origin:{x:96,y:77,z:96},rotation:0});receipt.checks.nativeBackedArenaHeightMove=true;world.gameRules.randomTickSpeed=previousRandomTickSpeed;receipt.randomTickRuleRestored=world.gameRules.randomTickSpeed===previousRandomTickSpeed;
   }
  }else if(stage==='faultrestore'){
   const fault=arenaHeightMoveRecord();assert(fault?.phase==='HELD'&&arenaRelocationBlocksRuntime(),'Real restart lost the held native placement fence');platform.isNativeArenaHeightMoveQualified=()=>true;
   const port=createArenaHeightMovePort(player!,platform,fault!.preview);await port.verifyTarget(fault!);let blocked=false;try{await executeArenaHeightMove(player!,platform,fault!.preview);}catch(error){blocked=String(error).includes('already has saved state');}assert(blocked,'Restart replayed a held arena placement');receipt.checks.nativeArenaMoveHeldStoppedRecovery=true;
  }else{
   receipt.stage='restart-verification';const moved=arenaHeightMoveRecord();assert(moved?.phase==='RESTART_REQUIRED'&&!arenaRelocationBlocksRuntime(),'New native process did not acknowledge the exact new geometry');const saved=savedArenaPlacement();assert(saved.origin.y===77,'Restart lost grounded arena origin');verifyCivicPlacement({kind:'arena',origin:saved.origin,rotation:saved.rotation});assert(world.structureManager.get(moved!.nativeBackup!)&&world.structureManager.get(moved!.nativeBackup!+'_union'),'Restart lost original and terrain-union backups');
   const moving=world.structureManager.get(moved!.nativeBackup!+'_placement');assert(moving,'Restart lost exact moving copy');let inspected=0;
   const normalized=(value:any)=>JSON.stringify([value.type.id,Object.entries(value.getAllStates()).filter(([key])=>!(value.type.id.endsWith('_leaves')&&key==='update_bit'||value.type.id==='minecraft:trip_wire'&&key==='suspended_bit')).sort(([a],[b])=>String(a).localeCompare(String(b)))]);
   for(let x=0;x<43;x++)for(let y=0;y<24;y++)for(let z=0;z<43;z++){const expected=moving!.getBlockPermutation({x,y,z}),actual=dimension.getBlock({x:96+x,y:77+y,z:96+z});assert(actual&&(expected?normalized(actual.permutation)===normalized(expected):actual.isAir),'Restart changed a moved original block');if(++inspected%256===0)await wait();}
   receipt.restartComparedBlocks=inspected;

   receipt.checks.nativeArenaMoveRestartGeometry=true;
  }
  assert(platform.engine.getDiagnostics().invariantHolds,'Arena move changed monetary conservation');receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));receipt.errorStack=(error as Error)?.stack;try{receipt.remainingActors=world.getDimension('minecraft:overworld').getEntities({location:{x:96,y:77,z:96},volume:{x:43,y:27,z:43}}).map(entity=>({id:entity.id,type:entity.typeId,location:entity.location,item:(entity.getComponent('minecraft:item') as any)?.itemStack?.typeId}));}catch{}}
 finally{try{(player as any)?.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});}
