import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway,ROYAL_FREE_HOLD} from '../../src/core/financial_gateway.js';
import {CombatServices,type DeathEvidence,type FundedBounty} from '../../src/core/combat_services.js';
import {WeeklyCompetition} from '../../src/core/weekly_competition.js';
import {TeamService} from '../../src/core/teams.js';
import {CombatLogRecovery} from '../../src/core/combat_log_recovery.js';
import {competitionWeek,CURRENT_COMPETITIVE_TERMS} from '../../src/core/competitive_policy.js';
import {chicagoCivilToUtcEpoch} from '../../src/core/lottery_schedule.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from './mock_ports.js';
const LAUNCH=chicagoCivilToUtcEpoch(2026,10,28,12,0).epochMs,HOUR=3600000;
function fixture(free=1000,terms:2|3=2){
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
  const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  for(const id of ['a','b','poster','oldposter','admin',...Array.from({length:11},(_,i)=>`v${i+1}`)]){
    inventory.getOrCreateInventory(id).diamonds=100;assert.equal(engine.deposit(id,100).ok,true);
  }
  const gateway=new FinancialGateway(engine),combat=new CombatServices(gateway,terms),weekly=new WeeklyCompetition(gateway);
  const T=weekly.activate('admin',LAUNCH,()=>{}).firstWeekStartAt+12*HOUR;
  gateway.transact({issuer:'test_royal_seed',sequence:1,body:{free},now:T},draft=>{
    draft.debit('admin',free);draft.put(ROYAL_FREE_HOLD,'ROYAL_TREASURY',free);return {free};
  });
  combat.beginLife('a',false,T);combat.beginLife('b',false,T);
  const kill=(victim:string,killer:string|undefined='a',now=T,extra:Partial<DeathEvidence>={})=>{
    const lifeSequence=combat.beginLife(victim,true,now);
    const event:DeathEvidence={victim,killer,lifeSequence,now,wilderness:true,serverVerified:true,...extra};
    combat.pendingDeath(event);return event;
  };
  const coins=(hold:string)=>engine.getLedger().publicHolds.get(hold)?.coins??0;
  return {storage,inventory,escrow,engine,gateway,combat,weekly,T,kill,coins};
}
test('acceptance buys its own entitlement; first credited kill captures150 and a delayed bounty obligation atomically',()=>{
  const f=fixture();f.combat.postBounty('poster','b',20,1,f.T);f.combat.acceptHunt('a','b',1,f.T);
  assert.equal(f.coins('royal:streak:a'),0);const before=f.engine.getAccount('a')!.coins;
  const event=f.kill('b');f.combat.pendingDeath(event);
  assert.equal(f.combat.profile('a').streak.currentStreak,1);assert.equal(f.coins('royal:streak:a'),150);
  assert.equal(f.weekly.playerScore(competitionWeek(f.T).weekKey,'a').kills,1);
  assert.equal(f.engine.getAccount('a')!.coins,before,'Capture fixes score/funding before money reaches the wallet');
  assert.equal(f.gateway.retryClaims('a',f.T).paidCoins,0,'Unsettled death liabilities cannot be swept by account claims');
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const restored=new CombatServices(new FinancialGateway(cold),2);restored.resolvePendingDeaths();restored.resolvePendingDeaths();
  assert.equal(cold.getAccount('a')!.coins,before+20);assert.equal(restored.profile('a').streak.currentStreak,1);
  assert.equal(cold.getDiagnostics().invariantHolds,true);
});
test('a declined first-cycle reserve stays noncash after restocking, later kills, acceptance and cold load',()=>{
  const f=fixture(149);f.kill('v1');assert.equal(f.combat.profile('a').cycle!.funded,false);
  f.gateway.transact({issuer:'test_restock',sequence:1,body:{},now:f.T+1},draft=>{draft.debit('admin',500);draft.move(ROYAL_FREE_HOLD,'test:old_free','ROYAL_TREASURY',149);draft.put(ROYAL_FREE_HOLD,'ROYAL_TREASURY',500);return {};});
  f.combat.postBounty('poster','b',10,1,f.T+1);f.combat.acceptHunt('a','b',1,f.T+1);
  for(let i=2;i<=5;i++)f.kill(`v${i}`,'a',f.T+i);
  assert.equal(f.combat.profile('a').streak.currentStreak,5);assert.equal(f.combat.profile('a').cycle!.funded,false);
  assert.equal(f.coins('royal:streak:a'),0);assert.equal(f.coins('combat:bounty:a'),0);
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const restored=new CombatServices(new FinancialGateway(cold),2);assert.equal(restored.profile('a').cycle!.funded,false);
  for(let i=6;i<=10;i++)f.kill(`v${i}`,'a',f.T+i);
  assert.equal(f.combat.profile('a').streak.currentStreak,0);assert.equal(f.combat.profile('a').streak.totalAscensions,1);
  assert.equal(f.gateway.read<any>('combat:hall:a').treasuryRewardCoins,0);assert.equal(f.coins('royal:streak:a'),0);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('funded Rampage exposes25 while preserving the second25; survival pays50 and leaves100 for later Ascension',()=>{
  const f=fixture();for(let i=1;i<=5;i++)f.kill(`v${i}`,'a',f.T+i);
  const bounty=f.gateway.read<FundedBounty>('combat:bounty:a')!;
  assert.equal(bounty.civic,25);assert.equal(f.coins('royal:streak:a'),125);assert.equal(f.combat.profile('a').cycle!.civicTopupCoins,25);
  const before=f.engine.getAccount('a')!.coins;f.combat.settleExpired(bounty.civicExpiry);
  assert.equal(f.engine.getAccount('a')!.coins,before+50);assert.equal(f.coins('royal:streak:a'),100);
  assert.equal(f.combat.profile('a').cycle!.civicTopupCoins,0);assert.equal(f.coins('combat:bounty:a'),0);
  f.combat.settleExpired(bounty.civicExpiry+1);assert.equal(f.engine.getAccount('a')!.coins,before+50);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('early Ascension reserves only100base+25visible civic, releases unused25, and pays once after capture',()=>{
  const f=fixture(),before=f.engine.getAccount('a')!.coins;
  for(let i=1;i<=10;i++)f.kill(`v${i}`,'a',f.T+i);
  assert.equal(f.combat.profile('a').streak.totalAscensions,1);assert.equal(f.combat.profile('a').cycle,undefined);
  assert.equal(f.coins('royal:streak:a'),0);assert.equal(f.coins(ROYAL_FREE_HOLD),875);
  assert.equal(f.gateway.read<any>('combat:hall:a').totalCoinsAwarded,125);assert.equal(f.engine.getAccount('a')!.coins,before);
  f.combat.resolvePendingDeaths();f.combat.resolvePendingDeaths();assert.equal(f.engine.getAccount('a')!.coins,before+125);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('preexisting250backing retains50civic+200Ascension promises when ordinary kills use the new policy',()=>{
  const f=fixture(),legacy=new CombatServices(f.gateway);
  legacy.postBounty('poster','b',10,1,f.T);legacy.acceptHunt('a','b',1,f.T);
  assert.equal(f.coins('royal:streak:a'),250);
  for(let i=1;i<=5;i++)f.kill(`v${i}`,'a',f.T+i);
  assert.equal(f.combat.profile('a').cycle!.termsVersion,1);assert.equal(f.coins('combat:bounty:a'),50);assert.equal(f.coins('royal:streak:a'),200);
  for(let i=6;i<=10;i++)f.kill(`v${i}`,'a',f.T+i);
  assert.equal(f.gateway.read<any>('combat:hall:a').totalCoinsAwarded,250);f.combat.resolvePendingDeaths();
  assert.equal(f.coins('royal:streak:a'),0);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('unaccepted death resets the victim, preserves private principal/deadline and old terms, and forfeits only new survival shares',()=>{
  const f=fixture();const old=new CombatServices(f.gateway).postBounty('oldposter','b',20,1,f.T);
  const next=f.combat.postBounty('poster','b',20,1,f.T);
  f.kill('v1','b',f.T+1);assert.equal(f.combat.profile('b').streak.currentStreak,1);
  f.kill('b','a',f.T+2);assert.equal(f.combat.profile('b').streak.currentStreak,0);assert.equal(f.coins('royal:streak:b'),0);
  const state=f.gateway.read<FundedBounty>('combat:bounty:b')!;
  assert.equal(state.contributions[0].survivalForfeited,undefined);assert.equal(state.contributions[1].survivalForfeited,true);
  assert.equal(state.contributions[0].expires,old.expires);assert.equal(state.contributions[1].expires,next.expires);
  f.combat.resolvePendingDeaths();const before=f.engine.getAccount('b')!.coins;
  f.combat.settleExpired(next.expires);assert.equal(f.engine.getAccount('b')!.coins,before+10);
  assert.equal(f.engine.getAccount('poster')!.coins,998);assert.equal(f.engine.getAccount('oldposter')!.coins,988);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('a new funded episode pays exactly once across cold replay of a death without repeat credit',()=>{
  const f=fixture();
  f.combat.postBounty('poster','b',10,1,f.T);f.combat.acceptHunt('a','b',1,f.T);
  f.kill('b');f.combat.resolvePendingDeaths();
  f.combat.beginLife('b',true,f.T+1);f.combat.postBounty('poster','b',20,2,f.T+1);f.combat.acceptHunt('a','b',2,f.T+1);
  const before=f.engine.getAccount('a')!.coins;
  f.kill('b','a',f.T+2);
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.ok(cold.initialize().ok);
  const gateway=new FinancialGateway(cold),combat=new CombatServices(gateway,2),weekly=new WeeklyCompetition(gateway);
  const reasons:string[]=[];
  const report=(_e:DeathEvidence,credit:{reason?:string})=>reasons.push(credit.reason!);
  combat.resolvePendingDeaths(undefined,report);combat.resolvePendingDeaths(undefined,report);
  assert.deepEqual(reasons,['RECENT_VICTIM']);
  assert.equal(combat.profile('a').streak.currentStreak,1);
  assert.equal(weekly.playerScore(competitionWeek(f.T).weekKey,'a').kills,1);
  assert.equal(cold.getAccount('a')!.coins,before+20);assert.equal(cold.getDiagnostics().invariantHolds,true);
});
test('a funded accepted hunt belongs only to the accepting hunter and current team rules still apply before launch',()=>{
  const f=fixture(),teams=new TeamService(f.gateway,()=>true);
  f.combat.postBounty('poster','b',20,1,f.T);f.combat.acceptHunt('a','b',1,f.T);
  const before=f.engine.getAccount('v1')!.coins;f.kill('b','v1');f.combat.resolvePendingDeaths();
  assert.equal(f.engine.getAccount('v1')!.coins,before);
  const team=teams.create('a','Alpha','ALP',1,f.T+1).teamId;
  teams.invite('a','b',2,f.T+1);teams.join('b',team,1,f.T+1);
  f.gateway.transact({issuer:'test_before_season_launch',sequence:1,body:{},now:f.T+1},draft=>{draft.removeEmpty('competition:launch');return {};});
  const hunterBefore=f.engine.getAccount('a')!.coins;f.kill('b','a',f.T+2);f.combat.resolvePendingDeaths();
  assert.equal(f.engine.getAccount('a')!.coins,hunterBefore);
  assert.equal(f.coins('combat:bounty:b'),20);
});
test('hunt-warning deaths still score ordinary progress but do not pay paused claims; native death never grants the former counter bonus',()=>{
  const f=fixture(),warning=chicagoCivilToUtcEpoch(2026,11,1,21,45).epochMs;
  f.combat.postBounty('poster','b',10,1,warning-1);f.combat.acceptHunt('a','b',1,warning-1);
  const before=f.engine.getAccount('a')!.coins;f.kill('b','a',warning);f.combat.resolvePendingDeaths();
  assert.equal(f.combat.profile('a').streak.currentStreak,1);assert.equal(f.engine.getAccount('a')!.coins,before);
  assert.equal(f.coins('combat:bounty:b'),10);assert.equal(f.combat.acceptedHunts('a',warning).length,1);
});
test('posthumous credit records career/week points without opening a cycle for a dead or replaced attacker life',()=>{
  const f=fixture();f.kill('a',undefined,f.T);f.combat.resolvePendingDeaths();
  f.kill('b','a',f.T+1,{killerLifeSequence:1});assert.equal(f.combat.profile('a').streak.slayerKillsTotal,1);
  assert.equal(f.combat.profile('a').streak.currentStreak,0);assert.equal(f.combat.profile('a').cycle,undefined);
  assert.equal(f.coins('royal:streak:a'),0);assert.equal(f.weekly.playerScore(competitionWeek(f.T).weekKey,'a').kills,1);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('team score and personal credit remain attributed to the captured roster through later departure and delayed payment',()=>{
  const f=fixture(),teams=new TeamService(f.gateway,()=>true),seq=()=>f.gateway.nextSequence('teams:a');
  const team=teams.create('a','Alpha','ALP',seq(),f.T).teamId;
  f.kill('b');teams.leave('a',teams.team(team)!.revision,true,seq(),f.T+1);
  f.combat.resolvePendingDeaths();assert.equal(f.weekly.teamScore(competitionWeek(f.T).weekKey,team).kills,1);
  assert.equal(f.weekly.playerScore(competitionWeek(f.T).weekKey,'a').kills,1);assert.equal(f.combat.profile('a').streak.currentStreak,1);
});
test('settled captured receipts retain replay behavior after acknowledgement without another score, cycle or payout',()=>{
  const f=fixture();f.combat.postBounty('poster','b',10,1,f.T);f.combat.acceptHunt('a','b',1,f.T);
  const event=f.kill('b');f.combat.resolvePendingDeaths();const before=f.engine.getAccount('a')!.coins;
  assert.equal(f.combat.wildernessDeath(event).payout,10);assert.equal(f.engine.getAccount('a')!.coins,before);
  assert.equal(f.combat.profile('a').streak.currentStreak,1);assert.equal(f.coins('royal:streak:a'),150);
  assert.throws(()=>f.combat.wildernessDeath({...event,killer:'poster'}),/different arguments/);
});
test('actual respawn grants30seconds; reconnect/menu-like repeats do not extend it, and an authorized attack removes it for that life',()=>{
  const f=fixture();assert.equal(f.combat.respawnShieldUntil('a',f.T),undefined,'Initial join is not a respawn');
  f.kill('a',undefined,f.T);f.combat.resolvePendingDeaths();assert.equal(f.combat.beginLife('a',true,f.T+1),2);
  assert.equal(f.combat.respawnShieldUntil('a',f.T+2),f.T+30001);
  f.combat.beginLife('a',false,f.T+5000);f.combat.beginLife('a',true,f.T+6000);
  assert.equal(f.combat.respawnShieldUntil('a',f.T+7000),f.T+30001);
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const restored=new CombatServices(new FinancialGateway(cold),2);assert.equal(restored.respawnShieldUntil('a',f.T+29999),f.T+30001);
  assert.equal(restored.respawnShieldUntil('a',f.T+30001),undefined);
  assert.throws(()=>f.combat.breakRespawnShield('a',1,f.T+7000),/different incarnation/);
  f.combat.breakRespawnShield('a',2,f.T+7001);assert.equal(f.combat.respawnShieldUntil('a',f.T+7002),undefined);
  f.combat.beginLife('a',false,f.T+7003);assert.equal(f.combat.respawnShieldUntil('a',f.T+7003),undefined);
});
test('new-policy defensive kills neither transfer5coins, heal6HP nor revoke accepted hunter rights',()=>{
  const f=fixture();f.combat.postBounty('poster','a',10,1,f.T);f.combat.acceptHunt('b','a',1,f.T);
  const aBefore=f.engine.getAccount('a')!.coins,bBefore=f.engine.getAccount('b')!.coins;
  f.kill('b','a',f.T+2,{encounter:{initiator:'b',defender:'a',initiatorLife:1,defenderLife:1,startedAt:f.T+1,lastHitAt:f.T+1}});
  f.combat.resolvePendingDeaths();
  assert.equal(f.engine.getAccount('a')!.coins,aBefore);assert.equal(f.engine.getAccount('b')!.coins,bBefore);
  assert.equal(f.combat.acceptedHunts('b',f.T+3).length,1);
  assert.equal([...f.engine.getLedger().publicHolds.values()].some(h=>h.payload?.includes('COUNTER_HEAL')),false);
  assert.equal(f.combat.profile('a').streak.currentStreak,1);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('a verified combat-logout death can close the fenced victim cycle without opening general account spending',()=>{
  const f=fixture();f.kill('v1','b',f.T+1);assert.equal(f.coins('royal:streak:b'),150);
  const recovery=new CombatLogRecovery(f.gateway),record=recovery.confirmDeparture({accountId:'b',lifeSequence:1,opponentAccountId:'a',
    sessionId:'test_session',departedAt:f.T+11,lastAcceptedHitAt:f.T+10,location:{dimension:'minecraft:overworld',x:100,y:70,z:100}},f.T+11);
  recovery.beginExecution('b',record.consequenceId,1,'test_boot',f.T+12,{entityId:'native_b',sessionId:'return_session'});
  assert.equal(f.engine.isAccountFenced('b'),true);
  assert.throws(()=>f.gateway.transact({issuer:'test_forbidden_spend',sequence:1,body:{},now:f.T+12},draft=>{draft.debit('b',1);return {};}),/fenced/);
  const balance=f.engine.getAccount('b')!.coins;f.kill('b','a',f.T+13);f.combat.resolvePendingDeaths();
  assert.equal(f.combat.profile('b').streak.currentStreak,0);assert.equal(f.coins('royal:streak:b'),0);
  assert.equal(f.engine.getAccount('b')!.coins,balance);assert.equal(f.engine.isAccountFenced('b'),true,'Death settlement cannot erase the remaining grave/death acknowledgements');
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});

test('queue refund and death acknowledgement use the same injected settlement time',()=>{
  const f=fixture(),settledAt=f.T+1234;
  const balance=f.engine.getAccount('b')!.coins;
  assert.equal(f.combat.joinArena('b','1v1',5,1,f.T,()=>true).queued,true);
  f.kill('b','a',f.T+1);
  f.engine.installFinancialCoordinator({beforeEntry:()=>{},beforeCommit:()=>{}},()=>settledAt);
  f.combat.resolvePendingDeaths();
  for(const issuer of ['arena_queue_cancel:b','death_ack:b']){
    assert.equal(f.engine.getLedger().publicHolds.get('service:cursor:'+issuer)?.createdAt,settledAt);
  }
  assert.equal(f.engine.getAccount('b')!.coins,balance);
});

for(const age of [59000,60000])test('counter at '+age+'ms enforces the deadline, keeps unrelated licences and settles once',()=>{
 const f=fixture();f.combat.postBounty('poster','b',20,1,f.T);f.combat.postBounty('poster','v1',20,2,f.T);
 const hunt=f.combat.acceptHunt('a','b',1,f.T);f.combat.acceptHunt('a','v1',2,f.T);
 const balance=f.engine.getAccount('b')!.coins;
 const encounter={initiator:'a',defender:'b',initiatorLife:1,defenderLife:1,startedAt:f.T,lastHitAt:f.T,huntEpisode:1};
 f.kill('a','b',f.T+age,{killerLifeSequence:1,encounter});f.combat.resolvePendingDeaths();f.combat.resolvePendingDeaths();
 assert.equal(f.engine.getAccount('b')!.coins,balance+(age<60000?5:0));
 assert.equal(f.combat.isAcceptedHunter('a','v1',f.T+age),true);
 assert.equal(f.combat.isAcceptedHunter('a','b',f.T+age),age===60000);
 assert.equal(f.weekly.playerScore(competitionWeek(f.T).weekKey,'b').kills,1);
 if(age<60000){
  assert.equal(f.gateway.read<any>('combat:queued_effect:b:counter_a_1')?.healHp,6);
  const renewed=f.combat.acceptHunt('a','b',3,f.T+age+2);assert.equal(renewed.cost,2);assert.notEqual(renewed.licenseId,hunt.licenseId);
 }
});
for(const safe of [true,false])test('hunter departure at 30 seconds checks protected land before any charge or credit, safe='+safe,()=>{
 const f=fixture();f.combat.postBounty('poster','b',20,1,f.T);f.combat.acceptHunt('a','b',1,f.T);
 f.gateway.transact({issuer:'small_wallet',sequence:1,body:{},now:f.T},draft=>{const spend=draft.account('a').coins-3;draft.debit('a',spend);draft.account('poster').coins+=spend;return {};});
 const r=new CombatLogRecovery(f.gateway),now=f.T+30000,record=r.confirmDeparture({
  accountId:'a',opponentAccountId:'b',lifeSequence:1,sessionId:'test',lastAcceptedHitAt:f.T,departedAt:now,
  counter:{initiator:'a',defender:'b',initiatorLife:1,defenderLife:1,startedAt:f.T,lastHitAt:f.T,huntEpisode:1},
  location:{dimension:'minecraft:overworld',x:11,y:70,z:12}
 },now,'proof');
 assert.equal(f.engine.getAccount('a')!.coins,3);
 const saved=r.acknowledgeDepartureSafety('a',record.consequenceId,'proof',{safe,claimId:safe?'home':undefined,checkedAt:now},now,
  (draft,value)=>f.combat.settleCounterDeparture(draft,value,false));
 assert.equal(f.engine.getAccount('a')!.coins,safe?3:0);assert.equal(f.engine.getAccount('b')!.coins,safe?1000:1003);
 assert.equal(f.weekly.playerScore(competitionWeek(f.T).weekKey,'b').kills,safe?0:1);
 assert.equal(f.gateway.read('combat:queued_effect:b:counter_a_1'),undefined);
 if(!safe){
  assert.equal(saved.counterResult?.amount,3);
  r.beginExecution('a',record.consequenceId,1,'boot',now+10,{entityId:'player-a',sessionId:'return'});
  f.combat.pendingDeath({victim:'a',killer:'b',lifeSequence:1,killerLifeSequence:1,wilderness:true,serverVerified:true,now:now+30});
  f.combat.resolvePendingDeaths();assert.equal(f.weekly.playerScore(competitionWeek(f.T).weekKey,'b').kills,1);
  assert.equal(f.engine.getAccount('b')!.coins,1003);
 }
 assert.ok(f.engine.getDiagnostics().invariantHolds);
});

test('the current funded tenth kill pays the 200 jackpot and the saved bounty sweep once and retires the powers',()=>{
 const f=fixture(1000,CURRENT_COMPETITIVE_TERMS);
 f.combat.postBounty('poster','a',20,1,f.T);
 for(let i=1;i<=10;i++)f.kill(`v${i}`,'a',f.T+i);
 const hall=f.gateway.read<{treasuryRewardCoins:number;totalCoinsAwarded:number}>('combat:hall:a');
 assert.equal(hall?.treasuryRewardCoins,200);
 assert.equal(hall?.totalCoinsAwarded,245);
 assert.equal(f.combat.profile('a').streak.currentStreak,0);
 assert.equal(f.combat.profile('a').streak.killStreakBest,10);
 assert.equal(f.combat.profile('a').streak.phoenixAvailable,false);
 assert.equal(f.coins('combat:bounty:a'),0);
 const before=f.engine.getAccount('a')!.coins;
 f.combat.resolvePendingDeaths();f.combat.resolvePendingDeaths();
 assert.equal(f.engine.getAccount('a')!.coins,before+245);
});
test('a test-tier death preserves real streaks, bounty holds and both wallets',()=>{
 const f=fixture();f.kill('v1','b');f.combat.resolvePendingDeaths();
 f.combat.postBounty('poster','b',20,1,f.T+1);f.combat.acceptHunt('a','b',1,f.T+1);
 const before=[f.engine.getAccount('a')!.coins,f.engine.getAccount('b')!.coins];
 f.kill('b','a',f.T+2,{testDeath:true});f.combat.resolvePendingDeaths();
 assert.deepEqual([f.engine.getAccount('a')!.coins,f.engine.getAccount('b')!.coins],before);
 assert.equal(f.coins('combat:bounty:b'),20);
 assert.equal(f.combat.profile('b').streak.currentStreak,1);
 assert.equal(f.combat.profile('a').streak.currentStreak,0);
 assert.equal(f.weekly.playerScore(competitionWeek(f.T).weekKey,'a').kills,0);
});

test('production capture before the season reports NOT_LAUNCHED while a valid separate bounty pays',()=>{
 const f=fixture();f.gateway.transact({issuer:'unlaunched_fixture',sequence:1,body:{},now:f.T},draft=>{
  draft.removeEmpty('competition:launch');return {};
 });
 const combat=new CombatServices(f.gateway,1,true);
 combat.postBounty('poster','b',20,1,f.T);combat.acceptHunt('a','b',1,f.T);
 const before=f.engine.getAccount('a')!.coins;
 const lifeSequence=combat.beginLife('b',true,f.T);
 combat.pendingDeath({victim:'b',killer:'a',now:f.T,lifeSequence,serverVerified:true,wilderness:true});
 const outcomes:string[]=[];combat.resolvePendingDeaths(undefined,(_event,credit)=>outcomes.push(credit.reason!));
 assert.deepEqual(outcomes,['NOT_LAUNCHED']);
 assert.equal(f.engine.getAccount('a')!.coins,before+20);
 assert.equal(combat.profile('a').streak.currentStreak,0);
});
