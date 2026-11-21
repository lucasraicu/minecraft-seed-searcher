import {world,system,GameMode,ItemStack,EntityDamageCause} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {ArenaCheckpoint} from '../../src/gameplay/arena_checkpoint.js';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
const assert=(value,message)=>{if(!value)throw Error(message);};
const scripted=typeof __SCRIPTED_READY__!=='undefined'&&__SCRIPTED_READY__===true;
system.run(async()=>{
 const receipt={probe:scripted?'native-arena-checkpoint-protocol-v1':'native-arena-checkpoint-v1',status:'FAIL',checks:{},errors:[],interactions:[],liveWorldModified:false,
  scriptedPortInput:scripted,physicalCheckpointInputQualified:false,
  financialMatchIntegrationQualified:false,fullSpectatorProtectionQualified:false,clientRenderingQualified:false};
 const players=[];let checkpoint;
 try{
  const dimension=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('arena_checkpoint',{dimension,from:{x:96,y:64,z:96},to:{x:143,y:110,z:143}});await wait(3);
  for(let x=118;x<=138;x++)for(let z=118;z<=123;z++)dimension.getBlock({x,y:79,z}).setType('minecraft:stone');
  for(let i=0;i<2;i++){
   const p=gameTest.spawnSimulatedPlayer({dimension,x:121+i*2,y:80,z:120},`Checkpoint${i}`,GameMode.Survival);
   players.push(p);p.setSpawnPoint({dimension,x:136,y:80,z:120});
  }
  await wait(4);let nonce=0,phase='WAITING',tapHandler;const titles=[];
  const valid=()=>players.every(p=>p.isValid);
  checkpoint=new ArenaCheckpoint({
   subscribeTap(callback){const handler=event=>{receipt.interactions.push({player:event.player?.id,sameObject:players.includes(event.player),injected:scripted});callback(event);};tapHandler=handler;world.beforeEvents.playerInteractWithBlock.subscribe(handler);return ()=>world.beforeEvents.playerInteractWithBlock.unsubscribe(handler);},
   subscribeAck(callback){const handler=event=>{if(event.id==='economy:arena_respawn_ack')try{callback(JSON.parse(event.message),event.sourceType==='Server'&&!event.sourceEntity&&!event.sourceBlock);}catch{}};system.afterEvents.scriptEventReceive.subscribe(handler);return ()=>system.afterEvents.scriptEventReceive.unsubscribe(handler);},
   send:packet=>dimension.runCommand('scriptevent economy:arena_respawn '+JSON.stringify(packet)),
   schedule:(callback,ticks)=>system.runTimeout(callback,ticks),clear:id=>system.clearRun(id),defer:callback=>system.run(callback),nonce:()=>`native_checkpoint_${++nonce}`,
   showCountdown(player,seconds){titles.push({player:player.id,seconds,tick:system.currentTick});player.onScreenDisplay.setTitle(seconds?`Fight in ${seconds}`:'Fight!',{stayDuration:25,fadeInDuration:0,fadeOutDuration:0});},
  },dimension.id,{x:120,y:79,z:120},{x:120.5,y:80,z:120.5});
  const prepared=checkpoint.prepare('native_checkpoint',players,valid);
  for(const player of players){
   if(scripted)tapHandler({player,block:dimension.getBlock({x:120,y:79,z:120}),cancel:false});
   else player.interactWithBlock({x:120,y:79,z:120});
   await wait(2);
  }
  await Promise.race([prepared,wait(100).then(()=>{throw Error('Actual checkpoint interactions did not complete readiness');})]);
  assert(receipt.interactions.length>=2&&players.every(p=>p.getSpawnPoint()?.x===120),'Native physical checkpoint or saved spawn failed');
  if(scripted)receipt.checks.nativeCheckpointServerProtocolAndAcknowledgement=true;
  else {receipt.checks.nativeCheckpointInteractionAndAcknowledgement=true;receipt.physicalCheckpointInputQualified=true;}
  for(let i=0;i<players.length;i++)players[i].teleport({x:126.5+i*5,y:80,z:120.5},{dimension});
  phase='STAGING';await checkpoint.activate('native_checkpoint',players,()=>valid()&&phase==='STAGING');
  receipt.checks.nativeStagedActivationAcknowledged=true;
  const start=system.currentTick;await checkpoint.countdown(players,()=>valid()&&phase==='STAGING');
  assert(system.currentTick-start>=600,'Native countdown was shorter than thirty server seconds');
  phase='ACTIVE';checkpoint.announceFight(players);
  assert(titles.filter(t=>t.seconds===30).length===2&&titles.filter(t=>t.seconds===0).length===2&&titles.length===62,'Native countdown titles did not cover every second and fighter');
  receipt.countdown={elapsedTicks:system.currentTick-start,titleCount:titles.length};receipt.checks.nativeFullThirtySecondCountdown=true;
  players[1].addExperience(137);const xp=players[1].getTotalXp();players[1].getComponent('minecraft:inventory').container.setItem(0,new ItemStack('minecraft:diamond',7));
  players[1].applyDamage(1000,{cause:EntityDamageCause.entityAttack,damagingEntity:players[0]});await wait(6);
  const grave=dimension.getEntities({type:'entity:grave_inventory'}).find(value=>value.hasTag(players[1].id));
  assert(grave?.getComponent('minecraft:inventory').container.getItem(0)?.amount===7,'Activated arena death did not preserve the real grave contents');
  assert(players[1].respawn()!==false,'Native arena player did not respawn');await wait(6);
  assert(players[1].getTotalXp()===xp&&players[1].getSpawnPoint()?.x===136&&Math.abs(players[1].location.x-120.5)<.1,'Activated arena respawn did not preserve XP/entrance/home');
  checkpoint.finish('native_checkpoint',players.map(p=>p.id));await wait(6);assert(players[0].getSpawnPoint()?.x===136,'Surviving fighter home spawn not restored');
  receipt.checks.nativeActivatedDeathAndHomeRestore=true;receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{checkpoint?.dispose();for(const player of players)try{player.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
