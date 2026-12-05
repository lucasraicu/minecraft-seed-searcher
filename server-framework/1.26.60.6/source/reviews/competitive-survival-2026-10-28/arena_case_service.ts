/** Actual native match/death acceptance. Each format gets a bounded run with
 * its own real30second countdown; all-five qualification requires aggregation
 * and stopped return checks, never a single case's PASS. */
import {world,system,GameMode,ItemStack,EquipmentSlot,EntityDamageCause,BlockPermutation,Potions,type Player} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import type {ColosseumMatch} from '../../server-addons/economy/src/core/colosseum_engine.js';
import {installFinancialGameplay,financialServices,resetFinancialGameplayForTesting,authorizedCivicArenaAttack} from '../../server-addons/economy/src/gameplay/financial_gameplay.js';
import {installCivicGuard,resetCivicGuardForTesting} from '../../server-addons/economy/src/gameplay/civic_guard.js';
import {installCombatAndBountySubsystem,getCombatRuntime,resetCombatSubsystemForTesting} from '../../server-addons/economy/src/gameplay/combat_integration.js';
import {readPracticeEntry} from '../../server-addons/economy/src/gameplay/practice_return.js';
import {displaySampleIdentity} from '../../server-addons/economy/src/runtime/display_sample_identity.js';
import {prepareNativeArenaScene,ARENA_CASE_NAMES,type NativeArenaCase} from './arena_support_service.js';
import {landClaimArenaLease} from './arena_civic_service.js';
import {assert,wait} from './native_support.js';
export const ARENA_CASE_KEY='qualification:arena_cases';
export interface ArenaCaseRecord {name:NativeArenaCase;implementation:string;matchId:string;accounts:string[];coins:number[];ratings:number[];countdownMs:number;graves:Array<{id:string;owner:string;identity:string;xp:number;witness?:{dimension:string;x:number;y:number;z:number;slot:number}}>;safeExit?:unknown;damage?:{landClaimArena:string;landClaimTown:string;opponentMelee:boolean;opponentArrow:boolean;spectatorPotion:boolean;blocked:string[]};}
export interface ArenaCaseState {version:1;implementation:string;cases:ArenaCaseRecord[];preFightRefundMatch?:string;pendingReturn?:unknown;}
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
  // Production order (gameplay/index.ts): financial gameplay, the Economy civic
  // damage guard, then the combat subsystem. The civic guard is half of the gate.
  installFinancialGameplay(platform);installCivicGuard(authorizedCivicArenaAttack);receipt.productionCivicGuardInstalled=true;const installed=installCombatAndBountySubsystem(platform,scene.dependencies);assert(installed.operational,'Actual native arena subsystem is unavailable: '+JSON.stringify(installed.readiness));await wait(5);const finance=financialServices()!,runtime=getCombatRuntime();assert(finance.arena?.qualified&&(!ranked?finance.arena.practiceQualified:true),'Native arena fixture readiness changed');
  const ratings=accounts.map(id=>finance.combat.profile(id).elo),kind=ffa?'FFA':ranked?'RANKED':'CASUAL',mode=team?'2v2':'1v1';let matchId:string|undefined;
  if(name==='ranked1v1'){
   const balances=accounts.map(id=>platform.engine.getAccount(id)!.coins);
   const homes=fighters.map(player=>player.getSpawnPoint());
   let failedMatchId:string|undefined;
   for(const id of accounts){
    const reservation=finance.combat.joinArena(id,'1v1',10,finance.gateway.nextSequence(`arena:${id}`),Date.now(),candidate=>finance.arena!.eligible(candidate));
    if(reservation.matchId)failedMatchId=reservation.matchId;
   }
   assert(failedMatchId&&accounts.every((id,index)=>platform.engine.getAccount(id)!.coins===balances[index]-10),
    'Native pre-Fight refund did not reserve both actual stakes');
   const key=`arena:match:${failedMatchId}`,queued=finance.gateway.read<ColosseumMatch>(key)!;
   scene.dropActivateFor.add(fighters[1].id);
   const failed=finance.arena!.admit(queued).then(()=>undefined,error=>error as Error);
   await until(()=>runtime.getMatch(queued.matchId)?.state==='STAGING','Failed native group never staged');
   assert(fighters.every(player=>runtime.classifyZone(player.location,player.dimension.id)==='ARENA'),
    'Native pre-Fight failure did not follow actual group transport');
   const rejection=await failed;scene.dropActivateFor.clear();
   assert(rejection?.message.includes('protection acknowledgement timed out'),'Native match failed for a reason other than the suppressed ACTIVATE');
   const completed=finance.gateway.read<ColosseumMatch>(key)!;
   assert(completed.state==='CANCELLED'&&completed.settlement?.houseFee===0&&completed.settlement.totalRefunds===20&&
    completed.settlement.playerSettlements.every(row=>row.refund===10&&row.ratingDelta===0),
    'Native pre-Fight cancellation did not fully refund both fighters');
   finance.combat.settleArena(completed,Date.now());
   await until(()=>!finance.combat.arenaBusy(),'Native pre-Fight return or FINISH cleanup did not complete');
   assert(accounts.every((id,index)=>platform.engine.getAccount(id)!.coins===balances[index]&&finance.combat.profile(id).elo===ratings[index])&&
    fighters.every((player,index)=>{
     const home=player.getSpawnPoint(),point=player.location;
     return home?.x===homes[index]?.x&&home?.y===homes[index]?.y&&home?.z===homes[index]?.z&&
      Math.hypot(point.x-scene.entrance.x,point.y-scene.entrance.y,point.z-scene.entrance.z)<=.2;
    })&&!scene.countdowns.some(row=>row.seconds===0),'Native cancellation changed payout/Elo, return, spawn, or Fight');
   state.preFightRefundMatch=completed.matchId;
   receipt.nativePreFightRefund={matchId:completed.matchId,refunds:completed.settlement.playerSettlements.map(row=>row.refund),actualActivateSuppressed:true};
   scene.readyInputs.length=0;
  }
  if(ffa){
   const publicHoldCount=platform.engine.getLedger().publicHolds.size;
   receipt.nativeFfaAdmissionLedger={publicHoldCount};
   console.warn(`[ARENA_FFA_ADMISSION] Public holds before entries: ${publicHoldCount}`);
  }
  let startedAt=0,admission:Promise<void>|undefined,admissionError:unknown;
  for(const [index,player] of fighters.entries()){
   if(!ranked&&index===count-1)player.getComponent('minecraft:health')!.setCurrentValue(13);
   const owner=accounts[index],sequence=finance.gateway.nextSequence(`arena:${owner}`),now=Date.now(),joined=ffa?finance.combat.joinFfaPractice(owner,readPracticeEntry(player),sequence,now,id=>finance.arena!.practiceEligible!(id,false)):ranked?finance.combat.joinArena(owner,mode,10,sequence,now,id=>finance.arena!.eligible(id)):finance.combat.joinCasualArena(owner,mode,readPracticeEntry(player),sequence,now,id=>finance.arena!.practiceEligible!(id,false));
   if(joined.matchId){
    if(matchId)assert(joined.matchId===matchId,'Native entrants joined different matches');
    matchId=joined.matchId;
    if(!admission){
     // The full native roster opens one Ready window, including all eight in FFA.
     const queuedMatch=finance.combat.matches().find(row=>row.matchId===matchId)!;
     startedAt=Date.now();admission=Promise.resolve(finance.arena!.admit(queuedMatch));
     admission.catch(error=>{admissionError=error;});
    }
    if(ffa&&index<count-1)await wait(1);
   }
  }
  assert(matchId&&admission,'Native arena queue did not create its shared reservation');const current=()=>runtime.getMatch(matchId!),saved=()=>finance.gateway.read<ColosseumMatch>(`arena:match:${matchId}`)!;const match=finance.combat.matches().find(row=>row.matchId===matchId)!;
  assert(match.readyProtocol===1&&match.participants.length===count&&(match.kind??'RANKED')===kind,'Native Ready roster kind/count changed');
  await until(()=>!!admissionError||['STAGING','ACTIVE'].includes(current()?.state??''),'Native checkpoint/Grave staging did not complete');if(admissionError)throw admissionError;
  const before=health(fighters[1]),opponentBefore=health(fighters[count-1]),stagingState=current()?.state;fighters[1].applyDamage(2,{cause:EntityDamageCause.entityAttack,damagingEntity:fighters[0]});fighters[count-1].applyDamage(2,{cause:EntityDamageCause.entityAttack,damagingEntity:fighters[0]});await wait(2);
  receipt.nativeDamageProofs={staging:{state:stagingState,second:{before,after:health(fighters[1])},opponent:{before:opponentBefore,after:health(fighters[count-1])}}};
  assert(health(fighters[1])===before&&health(fighters[count-1])===opponentBefore,'Native staging countdown permitted combat');
  await admission;
  const active=current(),protectedAt=active?.protectedCountdownStartedAt;
  assert(active?.state==='ACTIVE'&&protectedAt!==undefined&&active.combatStartedAt!==undefined,'Native Ready match did not reach Fight');
  const countdownMs=active.combatStartedAt-protectedAt,ready=scene.readyInputs.slice();
  assert(ready.length===count&&new Set(ready.map(row=>row.player)).size===count&&
    new Set(ready.map(row=>row.deadline)).size===1&&ready.every(row=>row.stake===(ranked?10:0))&&
    ready[0].deadline>=startedAt+30000&&ready[0].deadline<=ready[0].at+30000,
    'Native Ready did not offer the same deadline and actual stake to the entire locked roster');
  assert(protectedAt>=Math.max(...ready.map(row=>row.at))&&countdownMs>=30000&&match.admissionClosesAt===undefined,
    'Native protected countdown did not run separately after Ready');
  receipt.nativeAdmissionObservation={state:active.state,countdownMs,ready,protectedAt,createdAt:match.createdAt,admitCalledAt:startedAt};
  prepared=true;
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
  const spectatorAccount=platform.account(spectator),spectatorRecordBefore=platform.engine.getAccount(spectatorAccount)!,spectatorBefore=spectatorRecordBefore.coins,
   spectatorPendingBefore=spectatorRecordBefore.pendingCoins,spectatorRevisionBefore=spectatorRecordBefore.revision,
   spectatorSequenceBefore=finance.gateway.nextSequence(`arena:${spectatorAccount}`),ledgerBefore=platform.engine.getLedger(),
   publicHeldBefore=ledgerBefore.monetary.publicHeldCoins,reservationBefore=finance.gateway.read<any>('arena:reservation'),
   queueBefore=finance.gateway.read<any>('arena:queue'),
   holdsBefore=[...ledgerBefore.publicHolds.entries()].map(([id,hold])=>[id,hold.kind,hold.coins,hold.status,hold.revision,hold.ownerAccountId]);
  assert(finance.combat.arenaBusy()&&!finance.combat.arenaLobby(Date.now())&&finance.gateway.read('arena:lobby')===undefined&&
   finance.combat.matches().length===1&&finance.combat.matches()[0].matchId===matchId&&
   finance.combat.matches().filter(row=>['ACTIVE','STAGING'].includes(row.state)).length<=1&&current()?.state==='ACTIVE'&&
   finance.combat.reservedArenaMatchId()===matchId&&reservationBefore?.matchId===matchId&&
   (queueBefore?.entries??[]).length===0&&!ledgerBefore.publicHolds.get(`arena:queue:${spectatorAccount}`),
   'Active native arena did not hold its single busy reservation before spectator queue attempt');
  const attemptSpectatorBusyJoin=(label:string,invoke:()=>unknown)=>{
   let reason:string|undefined,returned:unknown;
   try{returned=invoke();}catch(error){reason=error instanceof Error?error.message:String(error);}
   assert(reason==='Match in progress. Wait for the arena to be free.',`Spectator ${label} did not reject with the real busy reason: ${JSON.stringify({reason,returned})}`);
   return reason;
  };
  const spectatorAttempts:Array<{label:string;reason:string}>=[];
  if(ffa)spectatorAttempts.push({label:'ffa',reason:attemptSpectatorBusyJoin('ffa',()=>finance.combat.joinFfaPractice(spectatorAccount,readPracticeEntry(spectator),finance.gateway.nextSequence(`arena:${spectatorAccount}`),Date.now(),id=>finance.arena!.practiceEligible!(id,true)))});
  else if(ranked)spectatorAttempts.push({label:`ranked:${mode}`,reason:attemptSpectatorBusyJoin(`ranked:${mode}`,()=>finance.combat.joinArena(spectatorAccount,mode,5,finance.gateway.nextSequence(`arena:${spectatorAccount}`),Date.now(),id=>finance.arena!.eligible(id)))});
  else spectatorAttempts.push({label:`casual:${mode}`,reason:attemptSpectatorBusyJoin(`casual:${mode}`,()=>finance.combat.joinCasualArena(spectatorAccount,mode,readPracticeEntry(spectator),finance.gateway.nextSequence(`arena:${spectatorAccount}`),Date.now(),id=>finance.arena!.practiceEligible!(id,true)))});
  if(!ranked)spectatorAttempts.push({label:'ranked:1v1',reason:attemptSpectatorBusyJoin('ranked:1v1',()=>finance.combat.joinArena(spectatorAccount,'1v1',5,finance.gateway.nextSequence(`arena:${spectatorAccount}`),Date.now(),id=>finance.arena!.eligible(id)))});
  const ledgerAfter=platform.engine.getLedger(),spectatorRecordAfter=platform.engine.getAccount(spectatorAccount)!,
   reservationAfter=finance.gateway.read<any>('arena:reservation'),queueAfter=finance.gateway.read<any>('arena:queue'),
   holdsAfter=[...ledgerAfter.publicHolds.entries()].map(([id,hold])=>[id,hold.kind,hold.coins,hold.status,hold.revision,hold.ownerAccountId]);
  assert(finance.combat.arenaBusy()&&!finance.combat.arenaLobby(Date.now())&&finance.gateway.read('arena:lobby')===undefined&&
   finance.combat.matches().length===1&&finance.combat.matches()[0].matchId===matchId&&
   finance.combat.matches().filter(row=>['ACTIVE','STAGING'].includes(row.state)).length<=1&&current()?.state==='ACTIVE'&&
   finance.combat.reservedArenaMatchId()===matchId&&JSON.stringify(reservationAfter)===JSON.stringify(reservationBefore),
   'Rejected spectator queue changed the active match or shared-arena reservation');
  assert(spectatorRecordAfter.coins===spectatorBefore&&spectatorRecordAfter.pendingCoins===spectatorPendingBefore&&
   spectatorRecordAfter.revision===spectatorRevisionBefore&&
   finance.gateway.nextSequence(`arena:${spectatorAccount}`)===spectatorSequenceBefore&&
   finance.combat.profile(spectatorAccount).arenaMatch===undefined&&finance.gateway.read(`arena:respawn:${spectatorAccount}`)===undefined&&
   !finance.combat.isArenaAdmitted(spectatorAccount),
   'Rejected spectator queue mutated spectator balance, replay cursor or admission state');
  assert((queueAfter?.entries??[]).length===0&&JSON.stringify(queueAfter)===JSON.stringify(queueBefore)&&
   !ledgerAfter.publicHolds.get(`arena:queue:${spectatorAccount}`)&&!ledgerAfter.publicHolds.get('arena:lobby')&&
   ledgerAfter.monetary.publicHeldCoins===publicHeldBefore&&JSON.stringify(holdsAfter)===JSON.stringify(holdsBefore)&&
   platform.engine.getDiagnostics().invariantHolds,
   'Rejected spectator queue mutated holds, lobby, queue or monetary conservation');
  receipt.nativeSpectatorBusyProof={matchId,arenaBusy:finance.combat.arenaBusy(),reservedMatchId:finance.combat.reservedArenaMatchId(),
   activeMatchCount:finance.combat.matches().length,attempts:spectatorAttempts,
   spectatorCoins:{before:spectatorBefore,after:spectatorRecordAfter.coins},
   publicHeldCoins:{before:publicHeldBefore,after:ledgerAfter.monetary.publicHeldCoins},
   queueEntriesAfter:(queueAfter?.entries??[]).length,lobbyOpenAfter:!!finance.combat.arenaLobby(Date.now())};
  const target=fighters[count-1],attacker=fighters[0],teamOf=(player:Player)=>current()!.participants.find(row=>row.playerId===accounts[fighters.indexOf(player)])?.team;
  assert(teamOf(attacker)&&teamOf(target)&&teamOf(attacker)!==teamOf(target),'Native attacker and target are not opponents');
  const teammate=fighters.find(player=>player!==attacker&&teamOf(player)===teamOf(attacker));assert(!!teammate===team,'Native team format lacks exactly the expected teammate');
  const proofs:any=receipt.nativeDamageProofs={staging:receipt.nativeDamageProofs?.staging};
  // Allow the production deferred Fight-health mutation to finish (see
  // arena_return_service.ts) so it cannot mask or fake any observation below.
  await wait(25);
  proofs.leaseAtActive=await landClaimArenaLease(scene.dimension);
  target.getComponent('minecraft:health')!.setCurrentValue(20);spectator.teleport({...target.location,x:target.location.x+2},{dimension:scene.dimension});await wait(12);
  // ---- BLOCKED: every check below runs before any successful hit on its
  // victims, so post-hit invulnerability frames cannot fake an unchanged health.
  const targetBefore=health(target),outsideBefore=health(spectator);target.applyDamage(3,{cause:EntityDamageCause.entityAttack,damagingEntity:spectator});spectator.applyDamage(3,{cause:EntityDamageCause.entityAttack,damagingEntity:attacker});await wait(2);
  proofs.spectatorMeleeInPit={spectatorZone:runtime.classifyZone(spectator.location,spectator.dimension.id),intoFighter:{before:targetBefore,after:health(target)},fromFighter:{before:outsideBefore,after:health(spectator)}};
  assert(health(target)===targetBefore&&health(spectator)===outsideBefore,'Native spectator direct attacks were allowed');
  // Actual engine projectiles with native owner attribution. Spawning/shooting
  // is a disclosed fixture; impact, attribution and damage policy are real.
  const shootArrow=async(shooter:Player,victim:Player,expectDamage:boolean,label:string)=>{
   // Shoot across the players' common X row. Starting on the other fighter's
   // occupied X position can hit that fighter before reaching the spectator.
   const destination={x:victim.location.x,y:victim.location.y+1.2,z:victim.location.z},origin={...destination,z:destination.z+2};
   const arrow=scene.dimension.spawnEntity('minecraft:arrow',origin),projectile=arrow.getComponent('minecraft:projectile')!;projectile.owner=shooter;let hit=false,hurt=false;const damage:any[]=[];
   const listener=(event:any)=>{if(event.projectile.id===arrow.id&&event.getEntityHit()?.entity.id===victim.id)hit=true;},hurtListener=(event:any)=>{if(event.hurtEntity.id===victim.id&&event.damageSource.cause==='projectile'&&(event.damageSource.damagingProjectile?.id===arrow.id||event.damageSource.damagingEntity?.id===shooter.id))hurt=true;},
    afterHurt=(event:any)=>{if(event.hurtEntity.id===victim.id)damage.push({cause:event.damageSource.cause,damage:event.damage,attacker:event.damageSource.damagingEntity?.id,projectile:event.damageSource.damagingProjectile?.typeId});};
   world.afterEvents.projectileHitEntity.subscribe(listener);world.beforeEvents.entityHurt.subscribe(hurtListener);world.afterEvents.entityHurt.subscribe(afterHurt);
   const beforeArrow=health(victim);try{projectile.shoot({x:0,y:0,z:-1});await wait(10);const row={label,expectDamage,shooter:shooter.id,victim:victim.id,hit,hurt,before:beforeArrow,after:health(victim),damage,arrowValid:arrow.isValid,arrowLocation:arrow.isValid?arrow.location:undefined,victimLocation:victim.location};(receipt.nativeArrowObservations??=[]).push(row);
    if(expectDamage)assert((hit||hurt)&&row.after<beforeArrow,`Native opponent arrow (${label}) did not damage a live fighter: `+JSON.stringify({row,lease:await landClaimArenaLease(scene.dimension)}));
    else assert((hit||hurt)&&row.after===beforeArrow,`Native arrow impact (${label}) was missing or permitted damage`);return row;}
   finally{world.afterEvents.projectileHitEntity.unsubscribe(listener);world.beforeEvents.entityHurt.unsubscribe(hurtListener);world.afterEvents.entityHurt.unsubscribe(afterHurt);if(arrow.isValid)arrow.remove();}
  };
  for(const [shooter,victim] of [[spectator,target],[attacker,spectator]] as const)await shootArrow(shooter,victim,false,shooter===spectator?'spectator->fighter':'fighter->spectator');
  receipt.nativeOwnedArrowImpactBothDirections=true;
  verifyFfaFighters('spectator arrow checks',fighters);
  if(teammate){
   const teammateBefore=health(teammate),attackerBefore=health(attacker);teammate.applyDamage(3,{cause:EntityDamageCause.entityAttack,damagingEntity:attacker});attacker.applyDamage(3,{cause:EntityDamageCause.entityAttack,damagingEntity:teammate});await wait(2);
   proofs.teammateMelee={team:teamOf(attacker),intoTeammate:{before:teammateBefore,after:health(teammate)},fromTeammate:{before:attackerBefore,after:health(attacker)}};
   assert(health(teammate)===teammateBefore&&health(attacker)===attackerBefore,'Native teammate attack was allowed');
   proofs.teammateArrow=await shootArrow(attacker,teammate,false,'teammate arrow');
  }else proofs.teammateMelee='NOT_APPLICABLE_NO_TEAMMATES';
  // One player in the pit, one outside it in Central Town (the non-fighter;
  // a live fighter leaving the pit is withdrawn/returned by production).
  const outside=spectator.getSpawnPoint()!;spectator.teleport({x:outside.x+.5,y:outside.y,z:outside.z+.5},{dimension:scene.dimension});await wait(12);
  const outsideClaim=await landClaimArenaLease(scene.dimension,[{label:'outside',location:spectator.location}]),outsideZone=runtime.classifyZone(spectator.location,spectator.dimension.id);
  assert(outsideClaim.points[0]?.claimId==='civic:town'&&outsideZone!=='ARENA','Native outside-pit position is not in Central Town outside the arena: '+JSON.stringify({outsideClaim,outsideZone}));
  const insideBefore=health(target),townBefore=health(spectator);target.applyDamage(3,{cause:EntityDamageCause.entityAttack,damagingEntity:spectator});spectator.applyDamage(3,{cause:EntityDamageCause.entityAttack,damagingEntity:target});await wait(2);
  proofs.outsidePitMelee={outsideZone,outsideClaim:outsideClaim.points[0],fromOutside:{before:insideBefore,after:health(target)},intoOutside:{before:townBefore,after:health(spectator)}};
  assert(health(target)===insideBefore&&health(spectator)===townBefore,'Native attack from/into outside the pit was allowed');
  proofs.outsidePitArrow=await shootArrow(spectator,target,false,'outside->pit');
  spectator.teleport({...target.location,x:target.location.x+2},{dimension:scene.dimension});await wait(12);
  verifyFfaFighters('blocked checks',fighters);
  // ---- POSITIVE: live opponents actually lose health. Each victim gets a
  // fresh full-health window longer than native invulnerability frames.
  // (a) Opponent melee. @minecraft/server exposes no player-swing API; the
  // native applyDamage entityAttack with damagingEntity is the attack source the
  // engine's beforeEvents.entityHurt gates see for melee. SimulatedPlayer.attackEntity
  // exists in the GameTest module but its reach/aim makes the result non-deterministic.
  target.getComponent('minecraft:health')!.setCurrentValue(20);await wait(12);
  {const hurt:any[]=[],listener=(event:any)=>{if(event.hurtEntity.id===target.id)hurt.push({cause:event.damageSource.cause,damage:event.damage,attacker:event.damageSource.damagingEntity?.id});};world.afterEvents.entityHurt.subscribe(listener);
   const before=health(target);try{target.applyDamage(3,{cause:EntityDamageCause.entityAttack,damagingEntity:attacker});await wait(2);}finally{world.afterEvents.entityHurt.unsubscribe(listener);}
   proofs.opponentMelee={attacker:attacker.id,victim:target.id,before,after:health(target),hurt};
   assert(proofs.opponentMelee.after<before&&hurt.some(row=>row.attacker===attacker.id),'Native live opponent melee did not reduce health in commissioned Central Town: '+JSON.stringify({proof:proofs.opponentMelee,lease:await landClaimArenaLease(scene.dimension)}));}
  // (b) Opponent arrow with native owner attribution.
  target.getComponent('minecraft:health')!.setCurrentValue(20);await wait(12);
  proofs.opponentArrow=await shootArrow(attacker,target,true,'opponent arrow');
  // (c) Approved exception: a spectator's thrown harming splash potion affects
  // an active fighter. Thrown natively by the spectator (owner attribution).
  target.getComponent('minecraft:health')!.setCurrentValue(20);await wait(12);
  {const simulated=spectator as any;assert(typeof simulated.useItem==='function'&&typeof simulated.lookAtEntity==='function'&&typeof Potions?.resolve==='function','Native spectator potion throw needs SimulatedPlayer.useItem/lookAtEntity and Potions.resolve');
   const hurt:any[]=[],impacts:any[]=[],listener=(event:any)=>{if(event.hurtEntity.id===target.id)hurt.push({cause:event.damageSource.cause,damage:event.damage,attacker:event.damageSource.damagingEntity?.id,projectile:event.damageSource.damagingProjectile?.typeId});},
    impact=(event:any)=>{const type=event.projectile?.typeId;if(type==='minecraft:splash_potion'||type==='minecraft:lingering_potion')impacts.push({type,owner:event.source?.id,entity:event.getEntityHit?.()?.entity?.id,location:event.location});};
   world.afterEvents.entityHurt.subscribe(listener);world.afterEvents.projectileHitEntity.subscribe(impact);world.afterEvents.projectileHitBlock.subscribe(impact);
   const before=health(target);let thrown=false;
   try{simulated.lookAtEntity(target);await wait(2);thrown=simulated.useItem(Potions.resolve('minecraft:harming','ThrownSplash'))!==false;await until(()=>hurt.some(row=>row.cause==='magic')||!thrown,'Native spectator splash potion never affected the fighter',3000).catch(()=>undefined);await wait(2);}
   finally{world.afterEvents.entityHurt.unsubscribe(listener);world.afterEvents.projectileHitEntity.unsubscribe(impact);world.afterEvents.projectileHitBlock.unsubscribe(impact);}
   const observation={thrower:spectator.id,throwerZone:runtime.classifyZone(spectator.location,spectator.dimension.id),victim:target.id,thrown,before,after:health(target),hurt,impacts};
   proofs.spectatorPotion=receipt.spectatorPotionImpact=observation;
   assert(thrown&&observation.after<before&&hurt.some(row=>row.cause==='magic'),'Native spectator harming potion did not affect the active fighter: '+JSON.stringify({observation,lease:await landClaimArenaLease(scene.dimension)}));}
  receipt.checks.nativeColosseumPositiveDamageInCivicTown=true;
  for(const player of [...fighters,spectator])for(const effect of player.getEffects())player.removeEffect(effect.typeId);
  verifyFfaFighters('positive damage proofs',fighters);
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
  const record:ArenaCaseRecord={name,implementation,matchId:matchId!,accounts:[...accounts],coins,ratings:accounts.map(id=>finance.combat.profile(id).elo),countdownMs,graves,damage:{landClaimArena:receipt.landClaimCivicProof.arena.id,landClaimTown:receipt.landClaimCivicProof.town.id,
   opponentMelee:receipt.nativeDamageProofs.opponentMelee.after<receipt.nativeDamageProofs.opponentMelee.before,opponentArrow:receipt.nativeDamageProofs.opponentArrow.after<receipt.nativeDamageProofs.opponentArrow.before,spectatorPotion:receipt.nativeDamageProofs.spectatorPotion.after<receipt.nativeDamageProofs.spectatorPotion.before,
   blocked:['staging','spectatorMeleeInPit','spectatorArrows',...(team?['teammateMelee','teammateArrow']:[]),'outsidePitMelee','outsidePitArrow']}};
  if(!ranked){assert(verifyExit,'Native practice case requires its separate safe-exit assertions');record.safeExit=await verifyExit({platform,players,name,scene,receipt});}
  state.cases.push(record);world.setDynamicProperty(ARENA_CASE_KEY,JSON.stringify(state));assert(world.getDynamicProperty(ARENA_CASE_KEY)===JSON.stringify(state),'Native arena case checkpoint did not persist');receipt.arenaCase=record;receipt.checks.nativeArenaFormatCasePassed=true;return record;
 }finally{receipt.nativeAdmissionReachedCombat=prepared;system.afterEvents.scriptEventReceive.unsubscribe(graveListener);resetCombatSubsystemForTesting();resetCivicGuardForTesting();resetFinancialGameplayForTesting();scene.dispose();}
}
