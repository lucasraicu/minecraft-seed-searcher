/** Aggregate only actual completed native format records from the paired world,
 * then perform the held return with its original native goods after restart. */
import {world,type Player} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {CombatServices} from '../../server-addons/economy/src/core/combat_services.js';
import {FinancialGateway} from '../../server-addons/economy/src/core/financial_gateway.js';
import {readPracticeEntry} from '../../server-addons/economy/src/gameplay/practice_return.js';
import {installFinancialGameplay,financialServices,resetFinancialGameplayForTesting} from '../../server-addons/economy/src/gameplay/financial_gameplay.js';
import {installCombatAndBountySubsystem,resetCombatSubsystemForTesting} from '../../server-addons/economy/src/gameplay/combat_integration.js';
import {displaySampleIdentity} from '../../server-addons/economy/src/runtime/display_sample_identity.js';
import {arenaPlacementGeometry,type ArenaPlacement} from '../../server-addons/economy/src/runtime/arena_geometry.js';
import {ARENA_PROFILE} from '../../server-addons/economy/src/runtime/arena_profile.js';
import {ARENA_CASE_KEY,type ArenaCaseState} from './arena_case_service.js';
import {ARENA_RETURN_KEY,type NativePendingReturn} from './arena_return_service.js';
import {ARENA_CASE_NAMES,prepareNativeArenaScene} from './arena_support_service.js';
import {until} from './arena_case_service.js';
import {assert} from './native_support.js';
export async function verifyStoppedNativeArenaCases(platform:EconomyPlatform,owner:Player,implementation:string,receipt:any):Promise<void> {
 const raw=world.getDynamicProperty(ARENA_CASE_KEY),pendingRaw=world.getDynamicProperty(ARENA_RETURN_KEY);assert(typeof raw==='string'&&typeof pendingRaw==='string','Stopped arena cases/return checkpoints missing');const state=JSON.parse(raw) as ArenaCaseState,pending=JSON.parse(pendingRaw) as NativePendingReturn;
 assert(state.version===1&&state.implementation===implementation&&state.cases.length===5&&new Set(state.cases.map(record=>record.name)).size===5&&ARENA_CASE_NAMES.every(name=>state.cases.some(record=>record.name===name)),'Stopped arena evidence does not cover all five formats on this implementation');
 const refund=state.preFightRefundMatch?new FinancialGateway(platform.engine).read<import('../../server-addons/economy/src/core/colosseum_engine.js').ColosseumMatch>(`arena:match:${state.preFightRefundMatch}`):undefined;
 assert(refund?.state==='CANCELLED'&&refund.settlement?.houseFee===0&&refund.settlement.totalRefunds===20&&
  refund.settlement.playerSettlements.length===2&&refund.settlement.playerSettlements.every(row=>row.refund===10&&row.ratingDelta===0),
  'Stopped ranked pre-Fight refund changed or could not be read back');
 receipt.nativeStoppedReadyRefund={matchId:refund.matchId,totalRefunds:refund.settlement.totalRefunds};
 for(const record of state.cases){
  assert(record.implementation===implementation&&record.countdownMs>=30000&&record.accounts.length===(record.name==='ffa'?8:record.name.endsWith('2v2')?4:2),'Stopped arena case source/countdown/roster changed');
  assert(record.accounts.every((id,index)=>platform.engine.getAccount(id)?.coins===record.coins[index]),'Stopped arena replay changed a saved purse');
  const combat=new CombatServices(new FinancialGateway(platform.engine));assert(record.accounts.every((id,index)=>combat.profile(id).elo===record.ratings[index]&&combat.profile(id).streak.currentStreak===0&&combat.profile(id).streak.slayerKillsTotal===0),'Stopped arena changed Elo or wilderness credit');
  for(const original of record.graves){assert(original.witness,'Stopped arena original lacks its owner-retrieval witness');const container=world.getDimension(original.witness.dimension).getBlock(original.witness)!.getComponent('minecraft:inventory')!.container!,item=container.getItem(original.witness.slot),grave=world.getEntity(original.id);assert(item&&displaySampleIdentity(item)===original.identity&&(!grave||!grave.isValid),'Stopped native owner retrieval lost an original or retained duplicate grave custody');}
  if(!record.name.startsWith('ranked'))assert((record.safeExit as any)?.passed===true&&(record.safeExit as any)?.activeCombat===true&&(record.safeExit as any)?.consumedFood===1,'Stopped arena case did not prove its native active-combat safe exit');
  if(record.name==='casual1v1')assert((record.safeExit as any)?.reason==='BOUNDARY','Stopped arena lacks actual native boundary withdrawal');
  assert(record.damage?.landClaimArena==='civic:arena'&&record.damage.landClaimTown==='civic:town'&&record.damage.opponentMelee===true&&record.damage.opponentArrow===true&&record.damage.spectatorPotion===true&&record.damage.blocked.includes('outsidePitMelee')&&(!record.name.endsWith('2v2')||record.damage.blocked.includes('teammateMelee')),'Stopped arena case lacks positive Colosseum damage proofs inside Land Claim civic:arena/civic:town');
 }
 assert(pending.version===1&&platform.account(owner)===pending.account&&pending.foodCount===1,'Stopped native return owner authentication changed');
 const combat=new CombatServices(new FinancialGateway(platform.engine)),saved=combat.pendingPracticeReturns().find(record=>record.accountId===pending.account);assert(JSON.stringify(saved)===JSON.stringify(pending.record),'Stopped native return lost its exact entry snapshot/incarnation');
 const witness=world.getDimension(pending.witness.dimension).getBlock(pending.witness)!.getComponent('minecraft:inventory')!.container!,target=owner.getComponent('minecraft:inventory')!.container!;assert(target.emptySlotsCount===target.size,'Restored native return fixture actor must start empty');
 for(const original of pending.items){const item=witness.getItem(original.slot);assert(item&&displaySampleIdentity(item)===original.identity,'Stopped practice witness changed original goods');witness.moveItem(original.slot,original.slot,target);assert(!witness.getItem(original.slot)&&displaySampleIdentity(target.getItem(original.slot)!)===original.identity,'Stopped practice original handover duplicated or changed goods');}
 owner.getComponent('minecraft:health')!.setCurrentValue(5);owner.getComponent('minecraft:player.hunger')!.setCurrentValue(6);owner.getComponent('minecraft:player.saturation')!.setCurrentValue(0);owner.setSpawnPoint({dimension:world.getDimension('minecraft:overworld'),...pending.home});
 const placement:ArenaPlacement={version:1,dimension:'minecraft:overworld',origin:{x:96,y:80,z:96},rotation:0,sourceSha256:ARENA_PROFILE.sourceSha256},entrance={dimension:placement.dimension,...arenaPlacementGeometry(placement).safePlazaSpawn};
 const scene=await prepareNativeArenaScene(platform,[owner],receipt);
 try{
 owner.teleport(scene.zone.arenaTeamSpawns!.team_a[0],{dimension:scene.dimension});installFinancialGameplay(platform);const installed=installCombatAndBountySubsystem(platform,scene.dependencies);assert(installed.operational,'Stopped native arena recovery did not reinstall its production owner');const finance=financialServices()!;
 const current=finance.combat.pendingPracticeReturns().find(record=>record.accountId===pending.account);if(current)finance.arena!.returnPractice!(current);
 await until(()=>!finance.combat.isPracticeReturnPending(pending.account)&&finance.combat.pendingArenaSpawnCleanup().length===0,'Stopped native return/spawn cleanup did not complete',10000);
 const actual=readPracticeEntry(owner),items=Array.from({length:target.size},(_,slot)=>target.getItem(slot)).filter(item=>item);
 assert(!combat.isPracticeReturnPending(pending.account)&&actual.health===pending.record.health&&actual.hunger===pending.record.hunger&&actual.saturation===pending.record.saturation&&items.some(item=>displaySampleIdentity(item!)===pending.gear)&&items.filter(item=>item?.typeId==='minecraft:cooked_beef').reduce((sum,item)=>sum+item!.amount,0)===1,'Stopped native safe return changed vitals, worn originals or consumed food');
 assert(Math.hypot(owner.location.x-entrance.x,owner.location.y-entrance.y,owner.location.z-entrance.z)<.3&&owner.getSpawnPoint()?.x===pending.home.x&&platform.engine.getDiagnostics().invariantHolds,'Stopped native return lost automatic entryway/home or backing');
 receipt.checks.nativeAllFiveArenaFormats=true;receipt.checks.nativeArenaPositiveDamageAllFormats=true;receipt.checks.nativeArenaAbsorptionAndTotem=true;receipt.checks.nativeArenaGraveXpEntranceAndPersonalSpawn=true;receipt.checks.nativePracticeSafeExitVitalsAndGear=true;receipt.checks.nativeArenaRosterBoundaryAndSharedReservation=true;receipt.checks.nativePracticeStoppedReturnRecovery=true;receipt.nativeCaseNames=state.cases.map(record=>record.name);receipt.simulatedPlayerReauthenticated=true;
 }finally{resetCombatSubsystemForTesting();resetFinancialGameplayForTesting();scene.dispose();}
}
