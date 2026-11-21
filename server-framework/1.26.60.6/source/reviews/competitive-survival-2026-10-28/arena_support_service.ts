/** Shared disposable arena fixture. Uses the actual43x24x43 schematic geometry,
 * production checkpoint protocol and real timers. Scripted duel consent is
 * explicit; physical client taps and rendering remain separate acceptance. */
import {world,system,type Player} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {ARENA_PROFILE} from '../../server-addons/economy/src/runtime/arena_profile.js';
import {arenaPlacementGeometry,type ArenaPlacement} from '../../server-addons/economy/src/runtime/arena_geometry.js';
import {ArenaCheckpoint,type CheckpointTap} from '../../server-addons/economy/src/gameplay/arena_checkpoint.js';
import {verifyPlacedArena} from '../../server-addons/economy/src/gameplay/arena_setup_ui.js';
import {createBedrockCombatEnvironmentPort,productionCombatReadiness,type CombatSubsystemDependencies} from '../../server-addons/economy/src/gameplay/combat_integration.js';
import {financialServices} from '../../server-addons/economy/src/gameplay/financial_gameplay.js';
import {assert,wait} from './native_support.js';
const KEY='qualification:arena_scene';
export const ARENA_CASE_NAMES=['ranked1v1','ranked2v2','casual1v1','casual2v2','ffa'] as const;
export type NativeArenaCase=typeof ARENA_CASE_NAMES[number];
export async function prepareNativeArenaScene(platform:EconomyPlatform,players:readonly Player[],receipt:any){
 const dimension=world.getDimension('minecraft:overworld'),placement:ArenaPlacement={version:1,dimension:dimension.id,origin:{x:96,y:80,z:96},rotation:0,sourceSha256:ARENA_PROFILE.sourceSha256};
 await world.tickingAreaManager.createTickingArea('competitive_arena_native',{dimension,from:{x:96,y:64,z:96},to:{x:159,y:111,z:159}});await wait(3);
 const saved=world.getDynamicProperty(KEY);
 if(saved===undefined){world.structureManager.place('economy:arena_colosseum',dimension,placement.origin);await wait(3);world.setDynamicProperty(KEY,JSON.stringify(placement));}
 else assert(saved===JSON.stringify(placement),'Existing native arena fixture belongs to another source or placement; do not remodel it');
 // Exercise the actual operator survey while actors are still outside the
 // structure. The first fresh scene also proves a blocked FFA-only head cell
 // refuses setup, then restores that exact originally-air fixture cell.
 verifyPlacedArena(placement);receipt.nativeOperatorArenaSurveyPassed=true;
 if(saved===undefined){
  const point=arenaPlacementGeometry(placement).arenaFfaSpawns![7],head={x:Math.floor(point.x),y:point.y+1,z:Math.floor(point.z)},block=dimension.getBlock(head);assert(block?.isAir,'Native blocked-start fixture must begin with empty air');
  let refused=false;try{block.setType('minecraft:stone');try{verifyPlacedArena(placement);}catch(error){refused=String(error).includes('standing position');}}finally{block.setType('minecraft:air');}
  assert(refused&&block.isAir,'Actual operator survey accepted an obstructed FFA start or changed its original air');verifyPlacedArena(placement);receipt.nativeOperatorFfaObstructionRefused=true;
 }
 const zone=arenaPlacementGeometry(placement),entrance=zone.safePlazaSpawn,checkpointBlock={x:Math.floor(entrance.x),y:Math.floor(entrance.y)-1,z:Math.floor(entrance.z)};
 assert(dimension.getBlock(checkpointBlock)?.isSolid&&dimension.getBlock({...checkpointBlock,y:checkpointBlock.y+1})?.isAir&&dimension.getBlock({...checkpointBlock,y:checkpointBlock.y+2})?.isAir,'Actual schematic entryway is obstructed or unsupported');
 for(const point of zone.arenaFfaSpawns!){const feet={x:Math.floor(point.x),y:Math.floor(point.y),z:Math.floor(point.z)};assert(dimension.getBlock({...feet,y:feet.y-1})?.isSolid&&dimension.getBlock(feet)?.isAir&&dimension.getBlock({...feet,y:feet.y+1})?.isAir,'One of the eight actual native schematic starts is unavailable');}
 const accounts=players.map(player=>platform.account(player));
 for(const [index,player] of players.entries()){
  const home={x:150,y:83,z:110+index*2},below=dimension.getBlock({...home,y:home.y-1});assert(below&&(below.isAir||below.typeId==='minecraft:stone')&&!below.getComponent('minecraft:inventory'),'Native personal-home fixture would replace container custody');if(below.isAir)below.setType('minecraft:stone');
  assert(dimension.getBlock(home)?.isAir&&dimension.getBlock({...home,y:home.y+1})?.isAir,'Native personal-home fixture is obstructed');player.setSpawnPoint({dimension,...home});player.teleport(entrance,{dimension});
 }
 const resolver=(id:string)=>players.find((player,index)=>player.isValid&&(player.id===id||accounts[index]===id));
 let tap:((event:CheckpointTap)=>void)|undefined,nonce=0;
 const countdowns:Array<{player:string;seconds:number;tick:number;at:number}>=[];
 const checkpoint=new ArenaCheckpoint({
  subscribeTap(callback){tap=callback;return ()=>{tap=undefined;};},
  subscribeAck(callback){const listener=(event:any)=>{if(event.id!=='economy:arena_respawn_ack')return;try{callback(JSON.parse(event.message),event.sourceType==='Server'&&!event.sourceEntity&&!event.sourceBlock);}catch{}};system.afterEvents.scriptEventReceive.subscribe(listener);return ()=>system.afterEvents.scriptEventReceive.unsubscribe(listener);},
  send(packet){dimension.runCommand('scriptevent economy:arena_respawn '+JSON.stringify(packet));},
  schedule:(callback,ticks)=>system.runTimeout(callback,ticks),clear:handle=>system.clearRun(handle),defer:callback=>{system.run(callback);},nonce:()=>`qualification_arena_${Date.now()}_${++nonce}`,
  showCountdown(player,seconds){const native=resolver(player.id);assert(native?.isValid,'Native countdown participant disconnected');countdowns.push({player:player.id,seconds,tick:system.currentTick,at:Date.now()});native.onScreenDisplay.setTitle(seconds?`Fight in ${seconds}`:'Fight!',{fadeInDuration:0,fadeOutDuration:0,stayDuration:25});},
  finishAcknowledged(matchId,entityId){const finance=financialServices();assert(finance,'Native cleanup financial owner missing');for(const record of finance.combat.pendingArenaSpawnCleanup().filter(row=>row.matchId===matchId)){const player=resolver(record.accountId),bound=world.getDynamicProperty(`bedrock_econ:account_binding:${record.accountId}`);if(player?.id===entityId||bound===entityId)finance.combat.acknowledgeArenaSpawnCleanup(matchId,record.accountId,Date.now());}},
 },dimension.id,checkpointBlock,entrance);
 const native=createBedrockCombatEnvironmentPort(resolver);
 const checkpointService:NonNullable<CombatSubsystemDependencies['arenaCheckpointService']>={
  prepare(matchId,entries,valid){
   const pending=checkpoint.prepare(matchId,entries,valid);
   // This is the external input boundary of the production checkpoint class.
   // No direct transition to STAGING/ACTIVE or fabricated Grave ACK is used.
   system.run(()=>{for(const player of entries)tap?.({player,block:{dimension,location:checkpointBlock},cancel:false});});return pending;
  },
  activate:checkpoint.activate.bind(checkpoint),countdown:checkpoint.countdown.bind(checkpoint),finish:checkpoint.finish.bind(checkpoint),announceFight:checkpoint.announceFight.bind(checkpoint),
  atEntrance:checkpoint.atEntrance.bind(checkpoint),preparePractice:checkpoint.preparePractice.bind(checkpoint),activatePractice:checkpoint.activatePractice.bind(checkpoint),practiceCountdown:checkpoint.practiceCountdown.bind(checkpoint),withdraw:checkpoint.withdraw.bind(checkpoint),
 };
 platform.isNativePracticeQualified=()=>true;platform.isNativeCompetitivePolicyQualified=()=>true;receipt.arenaQualificationOverride=true;receipt.policyQualificationOverrideForArena=true;receipt.productionReadinessGetters=true;receipt.duelConsentInputScripted=true;receipt.actualSchematicPlacement=placement;receipt.automaticEntrance=entrance;
 const dependencies:CombatSubsystemDependencies={...productionCombatReadiness(platform),playerResolver:resolver,combatEnvPort:native,zoneConfig:zone,arenaCheckpointService:checkpointService};
 return {dimension,placement,zone,entrance,accounts,resolver,checkpoint,dependencies,countdowns,dispose:()=>checkpoint.dispose()};
}
