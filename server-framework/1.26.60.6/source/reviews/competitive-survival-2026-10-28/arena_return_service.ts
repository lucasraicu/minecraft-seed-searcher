/** Immediate native withdrawal and saved-return acceptance. The final FFA case
 * deliberately holds one native return before effects for a stopped restore. */
import {world,ItemStack,BlockPermutation,EntityDamageCause,type Player} from '@minecraft/server';
import {LOBBY_MS,type PracticeReturn} from '../../server-addons/economy/src/core/combat_services.js';
import {financialServices} from '../../server-addons/economy/src/gameplay/financial_gameplay.js';
import {getCombatRuntime} from '../../server-addons/economy/src/gameplay/combat_integration.js';
import {readPracticeEntry} from '../../server-addons/economy/src/gameplay/practice_return.js';
import {displaySampleIdentity} from '../../server-addons/economy/src/runtime/display_sample_identity.js';
import {until,type runNativeArenaCase} from './arena_case_service.js';
import {assert,wait} from './native_support.js';
export const ARENA_RETURN_KEY='qualification:arena_pending_return';
export interface NativePendingReturn {version:1;account:string;record:PracticeReturn;gear:string;foodCount:number;witness:{dimension:string;x:number;y:number;z:number};items:Array<{slot:number;identity:string}>;home:{x:number;y:number;z:number};}
type Context=Parameters<NonNullable<Parameters<typeof runNativeArenaCase>[5]>>[0];
export async function verifyNativePracticeExit({platform,players,name,scene,receipt}:Context):Promise<unknown>{
 assert(!name.startsWith('ranked'),'Ranked matches cannot use safe practice withdrawal');const finance=financialServices()!,runtime=getCombatRuntime(),ffa=name==='ffa',team=name==='casual2v2',entries=players.slice(0,team?4:2),owner=entries[0],account=platform.account(owner),inventory=owner.getComponent('minecraft:inventory')!.container!;
 await until(()=>{
  const observations=entries.map(player=>{const id=platform.account(player);return {account:id,eligible:finance.arena!.practiceEligible!(id,false),
   match:finance.combat.profile(id).arenaMatch??null,respawn:!!finance.gateway.read(`arena:respawn:${id}`),
   practiceReturn:finance.combat.isPracticeReturnPending(id),cleanup:finance.combat.pendingArenaSpawnCleanup().some(record=>record.accountId===id),
   queued:(finance.gateway.read<any>('arena:queue')?.entries??[]).some((entry:any)=>entry.accountId===id)};});
  receipt.nativeSecondaryAdmissionRecovery=observations;
  return observations.every(row=>row.eligible&&!row.match&&!row.respawn&&!row.practiceReturn&&!row.cleanup&&!row.queued);
 },'Previous round did not release admission, native return or outside combat obligations',12000);
 for(const player of entries)player.teleport(scene.entrance,{dimension:scene.dimension});
 owner.getComponent('minecraft:health')!.setCurrentValue(13);owner.getComponent('minecraft:player.hunger')!.setCurrentValue(12);owner.getComponent('minecraft:player.saturation')!.setCurrentValue(1);
 assert(!inventory.getItem(1)&&!inventory.getItem(2),'Native withdrawal fixture would overwrite an original');inventory.setItem(1,new ItemStack('minecraft:cooked_beef',2));const original=new ItemStack('minecraft:shield',1);original.nameTag=`Original ${name} safe-exit shield`;original.getComponent('minecraft:durability')!.damage=7;original.setDynamicProperty('economy:safe_exit_original',name);inventory.setItem(2,original);
 const snapshot=readPracticeEntry(owner),balances=entries.map(player=>platform.engine.getAccount(platform.account(player))!.coins);let matchId:string|undefined;
 const eligible=(candidate:string)=>finance.arena!.practiceEligible!(candidate,true);
 // Seed the secondary FFA lobby's opening time so the fixture exercises its
 // real expiry without spending another 60 seconds of the native probe cap.
 const openedAt=Date.now()-LOBBY_MS;
 for(const player of entries){
  const id=platform.account(player),sequence=finance.gateway.nextSequence(`arena:${id}`);
  const joined=ffa
   ?finance.combat.joinFfaPractice(id,readPracticeEntry(player),sequence,openedAt,eligible)
   :finance.combat.joinCasualArena(id,team?'2v2':'1v1',readPracticeEntry(player),sequence,Date.now(),eligible);
  if(joined.matchId)matchId=joined.matchId;
 }
 if(ffa){
  const expiresAt=openedAt+LOBBY_MS,lobby=finance.combat.arenaLobby(expiresAt-1);
  assert(!matchId&&lobby?.mode==='ffa'&&lobby.joined.length===2&&lobby.expiresAt===expiresAt,
   'Two FFA entrants should wait in the open lobby');
  assert(finance.combat.advanceArenaQueue(expiresAt-1,eligible)===undefined,'FFA lobby reserved before its expiry');
  matchId=finance.combat.advanceArenaQueue(Date.now(),eligible);
  receipt.nativeSecondaryFfaLobby={openedAt,expiresAt,entrants:lobby.joined.length,matchId};
 }
 assert(matchId,'Secondary native practice group did not reserve a round');const match=finance.combat.matches().find(row=>row.matchId===matchId)!;let admissionEnded=false,admissionError:unknown;
 const admission=Promise.resolve(finance.arena!.admit(match));admission.then(()=>{admissionEnded=true;},error=>{admissionEnded=true;admissionError=error;});
 await until(()=>admissionEnded||runtime.getMatch(matchId!)?.state==='STAGING','Native practice transport did not reach staged protection');assert(runtime.getMatch(matchId!)?.state==='STAGING','Native practice failed before transport: '+String(admissionError));
 assert((owner as any).useItemInSlot(1),'Native practice food consumption did not start');await wait(42);(owner as any).stopUsingItem();assert(inventory.getItem(1)?.amount===1,'Native practice did not consume exactly one real food item');
 const worn=inventory.getItem(2)!;worn.getComponent('minecraft:durability')!.damage=19;inventory.setItem(2,worn);const gear=displaySampleIdentity(inventory.getItem(2)!);receipt.safeExitWearMutationFixture=true;
 await admission;assert(runtime.getMatch(matchId!)?.state==='ACTIVE','Native safe-exit test must exercise actual active combat');
 // Allow the production deferred Fight-health mutation to finish before the
 // independent real hit; otherwise that scheduled restoration masks damage.
 await wait(25);const enemy=entries[team?2:1],beforeHit=owner.getComponent('minecraft:health')!.currentValue,opponent=platform.account(enemy);
 const observation:any={state:runtime.getMatch(matchId!)?.state,canFight:runtime.canArenaPlayersFight(enemy.id,owner.id),before:beforeHit,financialError:finance.lastError,admitted:[account,opponent].map(id=>finance.combat.isArenaAdmitted(id)),transportProtected:[account,opponent].map(id=>finance.combat.practiceTransportProtected(id)),assignedMatches:[account,opponent].map(id=>finance.combat.profile(id).arenaMatch),logoutBlocked:[account,opponent].map(id=>finance.combatLog?.recovery.blocksGameplay(id)),hurt:[]};receipt.nativeSafeExitCombatObservation=observation;assert(observation.canFight,'Native safe-exit opponents are not authorized');
 const hurtListener=(event:any)=>{if(event.hurtEntity.id===owner.id)observation.hurt.push({cancelled:event.cancel,cause:event.damageSource.cause,attacker:event.damageSource.damagingEntity?.id,damage:event.damage,health:owner.getComponent('minecraft:health')!.currentValue});};world.beforeEvents.entityHurt.subscribe(hurtListener);
 try{observation.nativeApplied=owner.applyDamage(8,{cause:EntityDamageCause.entityAttack,damagingEntity:enemy});await wait(2);observation.after=owner.getComponent('minecraft:health')!.currentValue;assert(observation.after<beforeHit,'Native safe-exit fixture never entered legal combat');}finally{world.beforeEvents.entityHurt.unsubscribe(hurtListener);}
 const returnPort=finance.arena!.returnPractice!.bind(finance.arena),hold=ffa,boundary=name==='casual1v1';
 if(hold||boundary){finance.arena!.returnPractice=record=>{if(record.accountId===account)throw Error('EXPECTED_RETURN_BEFORE_NATIVE_EFFECT');returnPort(record);};receipt.nativeReturnEffectHeldForStoppedFixture=hold;receipt.boundaryReturnEffectHeldForObservation=boundary;}
 const healthBefore=owner.getComponent('minecraft:health')!.currentValue;
 if(boundary){owner.teleport(scene.entrance,{dimension:scene.dimension});await until(()=>finance.combat.isPracticeReturnPending(account),'Actual native boundary poll did not withdraw the fighter');}else finance.arena!.withdrawPractice!(account);
 const pending=finance.combat.pendingPracticeReturns().find(record=>record.accountId===account);assert(pending&&pending.health===snapshot.health&&pending.hunger===snapshot.hunger&&pending.saturation===snapshot.saturation,'Native withdrawal did not persist its exact entry values before effects');
 assert(owner.getComponent('minecraft:health')!.currentValue>0,'Voluntary native withdrawal deliberately killed the player');
 if(boundary){assert(runtime.getMatch(matchId!)?.participants.find(row=>row.playerId===account)?.isWithdrawn,'Native boundary exit retained participation');let refused=false;try{finance.combat.joinCasualArena(account,'1v1',readPracticeEntry(owner),finance.gateway.nextSequence(`arena:${account}`),Date.now(),()=>true);}catch{refused=true;}assert(refused,'Native withdrawn fighter rejoined before its pending return');finance.arena!.returnPractice=returnPort;returnPort(pending);}
 if(team)assert(runtime.getMatch(matchId!)!.participants.some(row=>row.playerId===platform.account(entries[1])&&!row.isWithdrawn&&!row.isEliminated),'Casual teammate stopped participating when the partner withdrew');
 for(const player of entries.slice(1)){const id=platform.account(player),participant=runtime.getMatch(matchId!)?.participants.find(row=>row.playerId===id);if(participant&&!participant.isWithdrawn&&!participant.isEliminated&&!participant.isDisconnected)try{finance.arena!.withdrawPractice!(id);}catch(error){if(!['GG','CANCELLED','SETTLED'].includes(runtime.getMatch(matchId!)?.state??''))throw error;}}
 if(hold){
  await wait(3);assert(finance.combat.isPracticeReturnPending(account),'Held native return was prematurely acknowledged');const before=owner.getComponent('minecraft:health')!.currentValue;owner.applyDamage(2,{cause:EntityDamageCause.entityAttack,damagingEntity:players.at(-1)!});await wait(2);assert(owner.getComponent('minecraft:health')!.currentValue===before,'Pending native practice return lost damage protection');
  const point={x:154,y:83,z:150},block=scene.dimension.getBlock(point);assert(block?.isAir,'Stopped return witness would replace an existing block');block.setPermutation(BlockPermutation.resolve('minecraft:chest' as string,{facing_direction:2}));await wait(2);const witness=block.getComponent('minecraft:inventory')!.container!;assert(witness.size===27&&witness.emptySlotsCount===27,'Stopped return native witness must be empty');
  const items:NativePendingReturn['items']=[];for(let slot=0;slot<inventory.size;slot++){const item=inventory.getItem(slot);if(!item)continue;const destination=items.length,identity=displaySampleIdentity(item);inventory.moveItem(slot,destination,witness);assert(!inventory.getItem(slot)&&displaySampleIdentity(witness.getItem(destination)!)===identity,'Stopped return witness changed or duplicated an original');items.push({slot:destination,identity});}
  const home=owner.getSpawnPoint();assert(home?.x===150,'Native withdrawal did not restore its personal home checkpoint');const saved:NativePendingReturn={version:1,account,record:pending,gear,foodCount:1,witness:{dimension:scene.dimension.id,...point},items,home:{x:home!.x,y:home!.y,z:home!.z}};world.setDynamicProperty(ARENA_RETURN_KEY,JSON.stringify(saved));assert(world.getDynamicProperty(ARENA_RETURN_KEY)===JSON.stringify(saved),'Native pending return checkpoint did not persist');
  assert(entries.every((player,index)=>platform.engine.getAccount(platform.account(player))!.coins===balances[index])&&platform.engine.getDiagnostics().invariantHolds,'Held native voluntary exit changed coins');return {passed:true,pending:true,activeCombat:true,account,snapshot,gear,consumedFood:1,healthBefore};
 }
 await until(()=>!finance.combat.isPracticeReturnPending(account),'Native voluntary return did not finish');const actual=readPracticeEntry(owner);assert(actual.health===snapshot.health&&actual.hunger===snapshot.hunger&&actual.saturation===snapshot.saturation&&inventory.getItem(1)?.amount===1&&displaySampleIdentity(inventory.getItem(2)!)===gear,'Native safe return restored consumed food or changed original worn gear/vitals');assert(Math.hypot(owner.location.x-scene.entrance.x,owner.location.y-scene.entrance.y,owner.location.z-scene.entrance.z)<.3,'Native safe exit did not return to the automatic schematic entryway');
 // Finish the other participants' genuine result/return/FINISH acknowledgements
 // before disconnecting this simulated group. Otherwise a later case would
 // inherit an offline partner's unresolved return instead of an available arena.
 await until(()=>finance.gateway.read<any>(`arena:match:${matchId}`)?.state==='SETTLED'&&entries.every(player=>!finance.combat.isPracticeReturnPending(platform.account(player)))&&finance.combat.pendingArenaSpawnCleanup().every(record=>record.matchId!==matchId),'Native secondary group did not settle every participant return',12000);
 assert(entries.every((player,index)=>platform.engine.getAccount(platform.account(player))!.coins===balances[index])&&platform.engine.getDiagnostics().invariantHolds,'Native casual withdrawal charged stakes or broke backing');return {passed:true,pending:false,activeCombat:true,reason:boundary?'BOUNDARY':'VOLUNTARY',account,snapshot,gear,consumedFood:1,healthBefore};
}
