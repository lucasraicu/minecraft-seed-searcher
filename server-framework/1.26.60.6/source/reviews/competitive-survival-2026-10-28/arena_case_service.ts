/** Actual native match/death acceptance. Each format gets a bounded run with
 * its own real30second countdown; all-five qualification requires aggregation
 * and stopped return checks, never a single case's PASS. */
import {world,system,GameMode,ItemStack,EquipmentSlot,EntityDamageCause,BlockPermutation,type Player} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import type {ColosseumMatch} from '../../server-addons/economy/src/core/colosseum_engine.js';
import {installFinancialGameplay,financialServices,resetFinancialGameplayForTesting} from '../../server-addons/economy/src/gameplay/financial_gameplay.js';
import {installCombatAndBountySubsystem,getCombatRuntime,resetCombatSubsystemForTesting} from '../../server-addons/economy/src/gameplay/combat_integration.js';
import {readPracticeEntry} from '../../server-addons/economy/src/gameplay/practice_return.js';
import {displaySampleIdentity} from '../../server-addons/economy/src/runtime/display_sample_identity.js';
import {prepareNativeArenaScene,ARENA_CASE_NAMES,type NativeArenaCase} from './arena_support_service.js';
import {assert,wait} from './native_support.js';
export const ARENA_CASE_KEY='qualification:arena_cases';
export interface ArenaCaseRecord {name:NativeArenaCase;implementation:string;matchId:string;accounts:string[];coins:number[];ratings:number[];countdownMs:number;graves:Array<{id:string;owner:string;identity:string;xp:number;witness?:{dimension:string;x:number;y:number;z:number;slot:number}}>;safeExit?:unknown;}
export interface ArenaCaseState {version:1;implementation:string;cases:ArenaCaseRecord[];pendingReturn?:unknown;}
const health=(player:Player)=>player.getComponent('minecraft:health')!.currentValue;
export async function until(condition:()=>boolean,message:string,milliseconds=10000):Promise<void>{const end=Date.now()+milliseconds;while(!condition()){assert(Date.now()<end,message);await wait(1);}}
export async function runNativeArenaCase(platform:EconomyPlatform,players:readonly Player[],name:NativeArenaCase,implementation:string,receipt:any,
 verifyExit?:(context:{platform:EconomyPlatform;players:readonly Player[];name:NativeArenaCase;scene:Awaited<ReturnType<typeof prepareNativeArenaScene>>;receipt:any})=>Promise<unknown>):Promise<ArenaCaseRecord>{
 assert(ARENA_CASE_NAMES.includes(name)&&/^[a-f0-9]{64}$/.test(implementation),'Native arena case/source fingerprint is invalid');const raw=world.getDynamicProperty(ARENA_CASE_KEY),state:ArenaCaseState=raw===undefined?{version:1,implementation,cases:[]}:JSON.parse(String(raw));
 assert(state.version===1&&state.implementation===implementation&&!state.cases.some(record=>record.name===name),'Native arena seed has a different implementation or already completed this case');
 const ffa=name==='ffa',team=name.endsWith('2v2'),ranked=name.startsWith('ranked'),count=ffa?8:team?4:2;assert(players.length===count+1,'Native arena case must include its exact fighters and one spectator');
 const scene=await prepareNativeArenaScene(platform,players,receipt),fighters=players.slice(0,count),spectator=players[count],accounts=scene.accounts.slice(0,count);let prepared=false,graveSequence=0;
 const graveAcknowledgements=new Map<string,any>(),graveListener=(event:any)=>{if(event.id==='qualification:arena_grave_retrieved'&&event.sourceType==='Server'&&!event.sourceEntity&&!event.sourceBlock)try{const packet=JSON.parse(event.message);graveAcknowledgements.set(packet.requestId,packet);}catch{}};system.afterEvents.scriptEventReceive.subscribe(graveListener);
 const witnessPoint={x:146+ARENA_CASE_NAMES.indexOf(name)*3,y:83,z:140},witnessBlock=scene.dimension.getBlock(witnessPoint);assert(witnessBlock?.isAir,'Native grave-original witness would overwrite a block');witnessBlock.setPermutation(BlockPermutation.resolve('minecraft:chest' as string,{facing_direction:2}));const graveWitness=witnessBlock.getComponent('minecraft:inventory')!.container!;assert(graveWitness.size===27&&graveWitness.emptySlotsCount===27,'Native grave-original witness must be empty');
 const retrieve=async(player:Player,graveId:string)=>{const requestId=`qualification_arena_grave_${name}_${++graveSequence}_${Date.now()}`;scene.dimension.runCommand('scriptevent qualification:arena_grave_retrieve '+JSON.stringify({version:1,requestId,playerId:player.id,graveId}));await until(()=>graveAcknowledgements.has(requestId),'Native owner grave recovery did not acknowledge',3000);return graveAcknowledgements.get(requestId);};
 try{
  for(const player of players){const container=player.getComponent('minecraft:inventory')!.container!;assert(container.emptySlotsCount===container.size,'Native arena funding would replace originals');container.setItem(35,new ItemStack('minecraft:diamond',10));assert(platform.engine.deposit(platform.account(player),10).ok,'Native arena fixture did not consume real personal backing');player.setGameMode(GameMode.Survival);}
  installFinancialGameplay(platform);const installed=installCombatAndBountySubsystem(platform,scene.dependencies);assert(installed.operational,'Actual native arena subsystem is unavailable: '+JSON.stringify(installed.readiness));await wait(5);const finance=financialServices()!,runtime=getCombatRuntime();assert(finance.arena?.qualified&&(!ranked?finance.arena.practiceQualified:true),'Native arena fixture readiness changed');
  const ratings=accounts.map(id=>finance.combat.profile(id).elo),kind=ffa?'FFA':ranked?'RANKED':'CASUAL',mode=team?'2v2':'1v1';let matchId:string|undefined;
  let startedAt=0,admission:Promise<void>|undefined,admissionError:unknown;
  for(const [index,player] of fighters.entries()){
   if(!ranked&&index===count-1)player.getComponent('minecraft:health')!.setCurrentValue(13);
   const owner=accounts[index],sequence=finance.gateway.nextSequence(`arena:${owner}`),now=Date.now(),joined=ffa?finance.combat.joinFfaPractice(owner,readPracticeEntry(player),sequence,now,id=>finance.arena!.practiceEligible!(id,true)):ranked?finance.combat.joinArena(owner,mode,10,sequence,now,id=>finance.arena!.eligible(id)):finance.combat.joinCasualArena(owner,mode,readPracticeEntry(player),sequence,now,id=>finance.arena!.practiceEligible!(id,true));
   if(joined.matchId){
    if(matchId)assert(joined.matchId===matchId,'Native entrants joined different matches');
    matchId=joined.matchId;
    if(!admission){
     // The player-facing join starts admission as soon as the first group forms.
     // In FFA, the remaining entrants join during that same 30-second countdown.
     const queuedMatch=finance.combat.matches().find(row=>row.matchId===matchId)!;
     startedAt=Date.now();admission=Promise.resolve(finance.arena!.admit(queuedMatch));
     admission.catch(error=>{admissionError=error;});
    }
    if(ffa&&index<count-1)await wait(1);
   }
  }
  assert(matchId&&admission,'Native arena queue did not create its shared reservation');const current=()=>runtime.getMatch(matchId!),saved=()=>finance.gateway.read<ColosseumMatch>(`arena:match:${matchId}`)!;const match=finance.combat.matches().find(row=>row.matchId===matchId)!;
  assert(match.participants.length===count&&(match.kind??'RANKED')===kind,'Native roster kind/count changed');
  await until(()=>!!admissionError||['STAGING','ACTIVE'].includes(current()?.state??''),'Native checkpoint/Grave staging did not complete');if(admissionError)throw admissionError;
  const before=health(fighters[1]);fighters[1].applyDamage(2,{cause:EntityDamageCause.entityAttack,damagingEntity:fighters[0]});await wait(2);assert(health(fighters[1])===before,'Native staging countdown permitted combat');
  // FFA's deadline starts when the second player joins, before later entrants
  // and admit(). Measuring only admit() would incorrectly reject the unchanged
  // original deadline. Duels start their countdown after group preparation.
  await admission;const countdownMs=Date.now()-(ffa?match.createdAt:startedAt);receipt.nativeAdmissionObservation={state:current()?.state,countdownMs,createdAt:match.createdAt,admitCalledAt:startedAt,admissionClosesAt:match.admissionClosesAt};assert(current()?.state==='ACTIVE'&&countdownMs>=30000&&(!ffa||match.admissionClosesAt===match.createdAt+30000),'Native format did not use its full thirty-second admission countdown');prepared=true;
  const verifyFfaFighters=(stage:string,expected:readonly Player[])=>{
   if(!ffa)return;
   const active=current();
   const observations=expected.map(player=>{
    const account=accounts[fighters.indexOf(player)],participant=active?.participants.find(row=>row.playerId===account);
    return {account,location:player.location,zone:runtime.classifyZone(player.location,player.dimension.id),
     health:health(player),fightAnnounced:scene.countdowns.some(event=>event.player===player.id&&event.seconds===0),
     eliminated:participant?.isEliminated,withdrawn:participant?.isWithdrawn,disconnected:participant?.isDisconnected,
     live:runtime.isLiveArenaFighter(player.id)};
   });
   const outside=observations.filter(row=>!row.live||row.zone!=='ARENA'||row.withdrawn);
   receipt.ffaFighterCheck={stage,tick:system.currentTick,state:active?.state,expected:expected.length,outside};
   assert(active?.state==='ACTIVE'&&outside.length===0,'Native FFA fighter left combat during '+stage+': '+JSON.stringify(outside));
  };
  verifyFfaFighters('admission',fighters);
  receipt.spectatorPotionImpact='PENDING_DEVICE_VERIFICATION';
  const spectatorAccount=platform.account(spectator),spectatorBefore=platform.engine.getAccount(spectatorAccount)!.coins;
  finance.combat.joinArena(spectatorAccount,'1v1',5,finance.gateway.nextSequence(`arena:${spectatorAccount}`),Date.now(),id=>finance.arena!.eligible(id));assert(finance.combat.matches().filter(row=>['ACTIVE','STAGING'].includes(row.state)).length<=1&&finance.gateway.read<any>('arena:reservation')?.matchId===matchId,'Native queues created a second shared-arena reservation');finance.combat.cancelQueue(spectatorAccount,Date.now());assert(platform.engine.getAccount(spectatorAccount)!.coins===spectatorBefore,'Cancelling the waiting native queue lost collateral');
  const target=fighters[count-1],attacker=fighters[0];target.getComponent('minecraft:health')!.setCurrentValue(20);spectator.teleport({...target.location,x:target.location.x+2},{dimension:scene.dimension});await wait(12);
  const targetBefore=health(target),outsideBefore=health(spectator);target.applyDamage(3,{cause:EntityDamageCause.entityAttack,damagingEntity:spectator});spectator.applyDamage(3,{cause:EntityDamageCause.entityAttack,damagingEntity:attacker});await wait(2);assert(health(target)===targetBefore&&health(spectator)===outsideBefore,'Native spectator direct attacks were allowed');
  // Actual engine projectiles with native owner attribution, both directions.
  // Spawning/shooting is a disclosed fixture; impact and damage policy are real.
  for(const [shooter,victim] of [[spectator,target],[attacker,spectator]]){
   // Shoot across the players' common X row. Starting on the other fighter's
   // occupied X position can hit that fighter before reaching the spectator.
   const destination={x:victim.location.x,y:victim.location.y+1.2,z:victim.location.z},origin={...destination,z:destination.z+2};
   const arrow=scene.dimension.spawnEntity('minecraft:arrow',origin),projectile=arrow.getComponent('minecraft:projectile')!;projectile.owner=shooter;let hit=false,hurt=false;
   const listener=(event:any)=>{if(event.projectile.id===arrow.id&&event.getEntityHit()?.entity.id===victim.id)hit=true;},hurtListener=(event:any)=>{if(event.hurtEntity.id===victim.id&&event.damageSource.cause==='projectile'&&(event.damageSource.damagingProjectile?.id===arrow.id||event.damageSource.damagingEntity?.id===shooter.id))hurt=true;};world.afterEvents.projectileHitEntity.subscribe(listener);world.beforeEvents.entityHurt.subscribe(hurtListener);
   const beforeArrow=health(victim);try{projectile.shoot({x:0,y:0,z:-1});await wait(10);(receipt.nativeArrowObservations??=[]).push({shooter:shooter.id,victim:victim.id,hit,hurt,before:beforeArrow,after:health(victim),arrowValid:arrow.isValid,arrowLocation:arrow.isValid?arrow.location:undefined,victimLocation:victim.location});assert((hit||hurt)&&health(victim)===beforeArrow,'Native spectator arrow impact was missing or permitted damage');}finally{world.afterEvents.projectileHitEntity.unsubscribe(listener);world.beforeEvents.entityHurt.unsubscribe(hurtListener);if(arrow.isValid)arrow.remove();}
  }
  receipt.nativeOwnedArrowImpactBothDirections=true;
  verifyFfaFighters('spectator arrow checks',fighters);
  target.getComponent('minecraft:health')!.setCurrentValue(20);target.addEffect('absorption',200,{amplifier:1,showParticles:false});await wait(12);target.applyDamage(25,{cause:EntityDamageCause.entityAttack,damagingEntity:attacker});await wait(4);assert(health(target)>0&&current()?.state==='ACTIVE'&&!current()!.participants.find(row=>row.playerId===accounts[count-1])!.isEliminated,'Native golden-heart survival became elimination');
  target.removeEffect('absorption');target.getComponent('minecraft:health')!.setCurrentValue(20);target.getComponent('minecraft:equippable')!.setEquipment(EquipmentSlot.Offhand,new ItemStack('minecraft:totem_of_undying',1));await wait(12);target.applyDamage(1000,{cause:EntityDamageCause.entityAttack,damagingEntity:attacker});await wait(4);assert(health(target)>0&&current()?.state==='ACTIVE'&&!target.getComponent('minecraft:equippable')!.getEquipment(EquipmentSlot.Offhand),'Native Totem survival became elimination or the consumed Totem was restored');
  for(const player of fighters){for(const effect of player.getEffects())player.removeEffect(effect.typeId);player.getComponent('minecraft:health')!.setCurrentValue(20);}
  const defeated=ffa?fighters.slice(1):team?fighters.slice(2):fighters.slice(1),graves:ArenaCaseRecord['graves']=[];
  for(const [index,loser] of defeated.entries()){
   verifyFfaFighters('before elimination '+(index+1),[attacker,...defeated.slice(index)]);
   const original=new ItemStack('minecraft:shield',1);original.nameTag=`Native ${name} original ${index}`;original.setLore(['Actual native arena death custody']);original.getComponent('minecraft:durability')!.damage=17;original.setDynamicProperty('economy:arena_original',`${name}:${index}`);loser.getComponent('minecraft:inventory')!.container!.setItem(10,original);loser.addExperience(137);const xp=loser.getTotalXp(),identity=displaySampleIdentity(original);await wait(12);
   loser.applyDamage(1000,{cause:EntityDamageCause.entityAttack,damagingEntity:attacker});await wait(5);assert(health(loser)<=0,'Native lethal arena hit did not cause an actual death');
   const grave=scene.dimension.getEntities({type:'entity:grave_inventory'}).find(entity=>entity.hasTag(loser.id)&&(()=>{const container=entity.getComponent('minecraft:inventory')?.container;return !!container&&Array.from({length:container.size},(_,slot)=>container.getItem(slot)).some(item=>item&&displaySampleIdentity(item)===identity);})());assert(grave,'Native arena death lost its owned original grave payload');graves.push({id:grave.id,owner:loser.id,identity,xp});
   if(index<defeated.length-1)assert(current()?.state==='ACTIVE','One elimination ended a team/FFA round before its last opponent');assert((loser as any).respawn()!==false,'Native arena loser did not respawn');await wait(7);assert(loser.getTotalXp()===xp&&Math.hypot(loser.location.x-scene.entrance.x,loser.location.y-scene.entrance.y,loser.location.z-scene.entrance.z)<.3&&loser.getSpawnPoint()?.x===150,'Native arena respawn lost XP, automatic entryway return or personal home spawn');
   if(!ranked)assert(health(loser)===20,'Actual casual/FFA death incorrectly restored the old injured entry health');
   if(current()?.state==='ACTIVE'){
    loser.teleport(scene.zone.arenaTeamSpawns!.team_b[0],{dimension:scene.dimension});await wait(12);const aliveBefore=health(attacker),eliminatedBefore=health(loser);attacker.applyDamage(2,{cause:EntityDamageCause.entityAttack,damagingEntity:loser});loser.applyDamage(2,{cause:EntityDamageCause.entityAttack,damagingEntity:attacker});await wait(2);assert(health(attacker)===aliveBefore&&health(loser)===eliminatedBefore,'Native eliminated respawn re-entered combat');
    let refused=false;try{finance.combat.joinArena(platform.account(loser),'1v1',5,finance.gateway.nextSequence(`arena:${platform.account(loser)}`),Date.now(),()=>true);}catch{refused=true;}assert(refused,'Native eliminated entrant rejoined an ongoing round');loser.teleport(scene.entrance,{dimension:scene.dimension});
   }
   const denied=await retrieve(spectator,grave.id);assert(denied.ready===false&&grave.isValid,'A native nonowner retrieved the grave');const recovered=await retrieve(loser,grave.id);assert(recovered.ready===true&&recovered.transferred>=1,'The actual Grave authority did not recover the owner originals');
   const owned=loser.getComponent('minecraft:inventory')!.container!,originalSlot=Array.from({length:owned.size},(_,slot)=>slot).find(slot=>{const item=owned.getItem(slot);return item&&displaySampleIdentity(item)===identity;});assert(originalSlot!==undefined,'Owner recovery lost native original metadata');owned.moveItem(originalSlot,index,graveWitness);assert(!owned.getItem(originalSlot)&&displaySampleIdentity(graveWitness.getItem(index)!)===identity,'Owner recovery witness changed or duplicated a native original');graves.at(-1)!.witness={dimension:scene.dimension.id,...witnessPoint,slot:index};receipt.ownerGraveChoiceScripted=true;
  }
  await until(()=>saved().state==='SETTLED'&&finance.combat.pendingArenaSpawnCleanup().every(row=>row.matchId!==matchId),'Native result or personal-spawn cleanup did not settle',12000);
  const coins=accounts.map(id=>platform.engine.getAccount(id)!.coins);assert(coins.every((value,index)=>value===(ranked?(index<(team?2:1)?108:90):100)),'Native ranked purse or fee-free practice balance was wrong');assert(!ranked?accounts.every((id,index)=>finance.combat.profile(id).elo===ratings[index]):true,'Native practice changed Elo');assert(accounts.every(id=>finance.combat.profile(id).streak.currentStreak===0&&finance.combat.profile(id).streak.slayerKillsTotal===0),'Native arena results earned wilderness credit');assert(fighters.every(player=>player.getSpawnPoint()?.x===150)&&platform.engine.getDiagnostics().invariantHolds,'Native settled format lost home spawn or monetary conservation');
  const record:ArenaCaseRecord={name,implementation,matchId:matchId!,accounts:[...accounts],coins,ratings:accounts.map(id=>finance.combat.profile(id).elo),countdownMs,graves};
  if(!ranked){assert(verifyExit,'Native practice case requires its separate safe-exit assertions');record.safeExit=await verifyExit({platform,players,name,scene,receipt});}
  state.cases.push(record);world.setDynamicProperty(ARENA_CASE_KEY,JSON.stringify(state));assert(world.getDynamicProperty(ARENA_CASE_KEY)===JSON.stringify(state),'Native arena case checkpoint did not persist');receipt.arenaCase=record;receipt.checks.nativeArenaFormatCasePassed=true;return record;
 }finally{receipt.nativeAdmissionReachedCombat=prepared;system.afterEvents.scriptEventReceive.unsubscribe(graveListener);resetCombatSubsystemForTesting();resetFinancialGameplayForTesting();scene.dispose();}
}
