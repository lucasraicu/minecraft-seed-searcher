import { describe,it } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyEngine } from '../../src/core/engine.js';
import { FinancialGateway,ROYAL_FREE_HOLD } from '../../src/core/financial_gateway.js';
import { CombatServices,ARENA_LOBBY } from '../../src/core/combat_services.js';
import { createMatch,startStaging,startCombat,beginProtectedCountdown,PROTECTED_COUNTDOWN_MS,recordKnockout,recordDisconnect,settleMatch,checkTimeout,cancelMatch,type ColosseumMatch } from '../../src/core/colosseum_engine.js';
import { chicagoCivilToUtcEpoch } from '../../src/core/lottery_schedule.js';
import {CombatEffects} from '../../src/core/combat_effects.js';
import {CombatTrophies} from '../../src/core/combat_trophies.js';
import { MockStoragePort,MockInventoryPort,MockEscrowPort } from './mock_ports.js';
const T=chicagoCivilToUtcEpoch(2026,10,26,12,0).epochMs;
function fixture() {
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
  const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  for(const name of ['a','b','c','d','poster','treasurer']){inventory.getOrCreateInventory(name).diamonds=100;assert.equal(engine.deposit(name,100).ok,true);}
  const gateway=new FinancialGateway(engine),service=new CombatServices(gateway);
  gateway.transact({issuer:'test_seed',sequence:1,body:{coins:1000},now:T},draft=>{
    draft.debit('treasurer',1000);draft.put(ROYAL_FREE_HOLD,'ROYAL_TREASURY',1000);return {funded:1000};
  });
  return {storage,inventory,escrow,engine,gateway,service};
}

function fightAfterStaging(match:ColosseumMatch,stagingAt:number,fightAt:number):ColosseumMatch {
  return startCombat(beginProtectedCountdown(startStaging(match,stagingAt),fightAt-PROTECTED_COUNTDOWN_MS),fightAt);
}

/** Write the old match shape through the ledger while keeping the escrow and reservation. */
function persistLegacyMatch<T>(gateway:FinancialGateway<T>,match:ColosseumMatch,now:number):ColosseumMatch {
  const {readyProtocol,...previous}=match;
  assert.equal(readyProtocol,1);
  const legacy=match.kind==='FFA'?{...previous,admissionClosesAt:match.createdAt+PROTECTED_COUNTDOWN_MS}:previous;
  const key=`arena:match:${match.matchId}`;
  gateway.transact({issuer:`legacy_fixture:${match.matchId}`,sequence:1,body:{},now},draft=>{
    const saved=draft.hold(key)!;
    draft.put(key,'ARENA_ESCROW',saved.coins,legacy,saved.ownerAccountId,saved.status);
    return {saved:true};
  });
  return gateway.read<ColosseumMatch>(key)!;
}

describe('Shared-root arena, bounty, wilderness progress and rewards',()=>{
  it('an arena death reserves its life receipt so the next wilderness death can settle without a sequence gap',()=>{
    const f=fixture();f.service.joinArena('a','1v1',10,1,T,()=>true);f.service.joinArena('b','1v1',10,1,T,()=>true);
    const reserved=f.service.matches()[0];f.service.activateArenaAdmission(reserved.matchId,T+1);
    f.service.recordArenaDeath('b',T+30002);f.service.recordArenaDeath('b',T+30002);
    assert.equal(f.service.profile('a').streak.slayerKillsTotal,0);
    const result=recordKnockout(fightAfterStaging(reserved,T+1,T+30002),'b',T+30003);f.service.settleArena(result,T+36003);
    assert.equal(f.service.beginLife('b',true,T+36004),2);
    f.service.postBounty('poster','b',10,1,T+36005);f.service.acceptHunt('a','b',1,T+36006);
    f.service.pendingDeath({victim:'b',killer:'a',lifeSequence:2,now:T+36007,wilderness:true,serverVerified:true});
    f.service.resolvePendingDeaths();assert.equal(f.service.profile('a').streak.slayerKillsTotal,1);
    assert.equal(f.gateway.read('combat:pending_death:b'),undefined);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('a saved arena winner survives a restart and pays exactly once rather than becoming a cancellation refund',()=>{
    const f=fixture();f.service.joinArena('a','1v1',10,1,T,()=>true);f.service.joinArena('b','1v1',10,1,T,()=>true);
    const reserved=f.service.matches()[0];
    const outcome=recordKnockout(fightAfterStaging(reserved,T+1,T+30002),'b',T+30003);
    f.service.saveArenaOutcome(outcome,T+30003);f.service.saveArenaOutcome(outcome,T+30004);
    assert.equal(f.service.matches()[0].state,'GG');assert.equal(f.engine.getAccount('a')!.coins,990);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const restored=new CombatServices(new FinancialGateway(cold));
    assert.throws(()=>restored.settleArena(cancelMatch(reserved,'Restart',T+30004),T+30004),/cannot be replaced/);
    restored.settleSavedArenaOutcomes(T+36002);assert.equal(cold.getAccount('a')!.coins,990);
    restored.settleSavedArenaOutcomes(T+36003);assert.equal(cold.getAccount('a')!.coins,1008);assert.equal(cold.getAccount('b')!.coins,990);
    restored.settleSavedArenaOutcomes(T+36004);assert.equal(cold.getAccount('a')!.coins,1008);
    assert.equal(restored.profile('a').arenaWins,1);assert.equal(restored.profile('b').arenaLosses,1);
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('persists a four-player final result beyond the replay-body limit and pays each teammate once after restart',()=>{
    const f=fixture();for(const id of ['a','b','c','d'])f.service.joinArena(id,'2v2',10,1,T,()=>true);
    const reserved=f.service.matches()[0],active=fightAfterStaging(reserved,T+1,T+30002);
    const result=recordKnockout(recordKnockout(active,'a',T+30003),'b',T+30004);
    assert.ok(JSON.stringify({outcome:result}).length>512,'Regression fixture must exceed the replay limit');
    f.service.saveArenaOutcome(result,T+30004);f.service.saveArenaOutcome(result,T+30005);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const service=new CombatServices(new FinancialGateway(cold));
    assert.equal(service.matches()[0].outcome,'team_b');
    service.settleSavedArenaOutcomes(T+36004);service.settleSavedArenaOutcomes(T+36005);
    for(const id of ['a','b'])assert.equal(cold.getAccount(id)!.coins,990);
    for(const id of ['c','d']){assert.equal(cold.getAccount(id)!.coins,1008);assert.equal(service.profile(id).arenaWins,1);}
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('saved arena results reject roster changes and conflicting winners before publishing',()=>{
    const f=fixture();f.service.joinArena('a','1v1',10,1,T,()=>true);f.service.joinArena('b','1v1',10,1,T,()=>true);
    const active=fightAfterStaging(f.service.matches()[0],T+1,T+30002),result=recordKnockout(active,'b',T+30003);
    assert.throws(()=>f.service.saveArenaOutcome({...result,participants:result.participants.map(p=>({...p,team:p.team==='team_a'?'team_b':'team_a'}))},T+30003),/roster/);
    f.service.saveArenaOutcome(result,T+30003);
    assert.throws(()=>f.service.saveArenaOutcome(recordKnockout(active,'a',T+30003),T+30003),/different arena result/);
    assert.equal(f.engine.getAccount('a')!.coins,990);
  });
  it('refunded preparation retains durable spawn cleanup across restart until an acknowledgement, without rated results',()=>{
    const f=fixture();f.service.joinArena('a','1v1',10,1,T,()=>true);f.service.joinArena('b','1v1',10,1,T,()=>true);
    const match=f.service.matches()[0];
    for(const account of ['a','b'])f.service.markReadyArenaArmAttempt(match.matchId,account,T+1);
    f.service.settleArena(cancelMatch(match,'Lost an ARM acknowledgement',T+180000),T+180000);
    const expected=['a','b'].map(accountId=>({matchId:match.matchId,accountId}));
    assert.deepEqual(f.service.pendingArenaSpawnCleanup(),expected);
    assert.equal(f.engine.getAccount('a')!.coins,1000);assert.equal(f.service.profile('a').arenaDraws,0);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const restored=new CombatServices(new FinancialGateway(cold));assert.deepEqual(restored.pendingArenaSpawnCleanup(),expected);
    restored.acknowledgeArenaSpawnCleanup(match.matchId,'a',T+180001);restored.acknowledgeArenaSpawnCleanup(match.matchId,'a',T+180002);
    assert.deepEqual(restored.pendingArenaSpawnCleanup(),expected.slice(1));assert.equal(cold.getAccount('a')!.coins,1000);
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('ranked pre-fight restart refunds each held stake once and gates cleanup on only the prepared return',()=>{
    const f=fixture();
    const accounts=['a','b','c','d'];
    for(const account of accounts)f.service.joinArena(account,'2v2',25,1,T,()=>true);
    const match=f.service.matches()[0];
    assert.equal(f.service.readyArenaStake(match.matchId),25);
    assert.equal(f.engine.getLedger().publicHolds.get(`arena:match:${match.matchId}`)!.coins,100);
    for(const account of accounts)assert.equal(f.engine.getAccount(account)!.coins,975);
    for(const account of ['a','b'])f.service.markReadyArenaArmAttempt(match.matchId,account,T+1);
    f.service.prepareRankedTransport(match.matchId,'a',T+2);

    const interrupted=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
    assert.equal(interrupted.initialize().ok,true);
    const restored=new CombatServices(new FinancialGateway(interrupted));
    const cancelled=cancelMatch(restored.matches()[0],'Interrupted before Fight',T+2);
    restored.settleArena(cancelled,T+2);
    const paid=restored.gateway.read<ColosseumMatch>(`arena:match:${match.matchId}`)!;
    assert.equal(paid.state,'CANCELLED');
    assert.equal(paid.settlement!.totalRefunds,100);
    assert.equal(paid.settlement!.houseFee,0);

    const afterRefund=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
    assert.equal(afterRefund.initialize().ok,true);
    const replay=new CombatServices(new FinancialGateway(afterRefund));
    replay.settleArena(cancelled,T+3);
    for(const account of accounts){
      assert.equal(afterRefund.getAccount(account)!.coins,1000);
      const profile=replay.profile(account);
      assert.deepEqual([profile.elo,profile.arenaWins,profile.arenaLosses,profile.arenaDraws],[1000,0,0,0]);
    }
    const cleanup=replay.pendingArenaSpawnCleanup();
    assert.deepEqual(cleanup.map(entry=>entry.accountId),['a','b'],'untouched participants need no native cleanup');
    const [returned,armedOnly]=cleanup;
    assert.equal(returned.returnLifeSequence,1);
    assert.equal(armedOnly.returnLifeSequence,undefined);
    assert.throws(()=>replay.acknowledgeArenaSpawnCleanup(match.matchId,'a',T+4),/verified entrance return/);
    assert.throws(()=>replay.acknowledgeRankedPreFightReturn(returned,T+4,()=>{throw Error('Unsafe return');}),/Unsafe return/);
    assert.equal(replay.pendingArenaSpawnCleanup().find(entry=>entry.accountId==='a')!.returnLifeSequence,1);
    let returnedOnce=0;
    replay.acknowledgeRankedPreFightReturn(returned,T+5,()=>{returnedOnce++;});
    assert.equal(returnedOnce,1);
    assert.throws(()=>replay.acknowledgeRankedPreFightReturn(returned,T+6,()=>{returnedOnce++;}),/reservation changed/);
    assert.equal(returnedOnce,1);
    for(const account of accounts)replay.acknowledgeArenaSpawnCleanup(match.matchId,account,T+7);
    assert.equal(replay.arenaBusy(),false);
    assert.equal(afterRefund.getDiagnostics().invariantHolds,true);
  });
  it('a group invitation keeps wilderness hunting and its death consequences active until staging',()=>{
    const f=fixture();f.service.beginLife('b',false,T);
    f.service.postBounty('poster','b',20,1,T);f.service.acceptHunt('a','b',1,T);
    f.service.joinArena('b','1v1',5,1,T,()=>true);f.service.joinArena('c','1v1',5,1,T,()=>true);
    const match=f.service.matches()[0];assert.equal(f.service.isArenaAdmitted('b'),false);
    assert.equal(f.service.isCurrentArenaReservation('b',match.matchId),true);
    const before=f.engine.getAccount('a')!.coins;
    f.service.pendingDeath({victim:'b',killer:'a',lifeSequence:1,now:T+2,wilderness:true,serverVerified:true});f.service.resolvePendingDeaths();
    assert.equal(f.engine.getAccount('a')!.coins,before+20);
    assert.equal(f.service.isCurrentArenaReservation('b',match.matchId),false);
    assert.throws(()=>f.service.activateArenaAdmission(match.matchId,T+3),/life changed/);
    assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('arena death markers survive settlement and restart until respawn without changing wilderness stats',()=>{
    const f=fixture();f.service.beginLife('a',false,T);f.service.beginLife('b',false,T);
    const before=f.service.profile('b').streak;
    f.service.joinArena('a','1v1',10,1,T,()=>true);f.service.joinArena('b','1v1',10,1,T,()=>true);
    f.service.activateArenaAdmission(f.service.matches()[0].matchId,T+30002);
    f.service.recordArenaDeath('b',T+30003);f.service.recordArenaDeath('b',T+30003);
    let match=f.service.matches()[0];match=fightAfterStaging(match,T+1,T+30002);match=recordKnockout(match,'b',T+30003);
    f.service.settleArena(settleMatch(match,T+36003),T+36003);
    assert.equal(f.service.isArenaAdmitted('a'),false);assert.equal(f.service.isArenaAdmitted('b'),true);
    assert.deepEqual(f.service.profile('b').streak,before);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const restored=new CombatServices(new FinancialGateway(cold));assert.equal(restored.isArenaAdmitted('b'),true);
    assert.equal(restored.beginLife('b',true,T+37000),2);assert.equal(restored.isArenaAdmitted('b'),false);
    assert.deepEqual(restored.profile('b').streak,before);assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('Adrenaline queues once for confirmed licensed wilderness damage and persists its120second cooldown across reload',()=>{
    const f=fixture();f.service.beginLife('b',false,T);
    f.service.postBounty('poster','b',20,1,T);f.service.acceptHunt('a','b',1,T);
    const before=f.engine.getAccount('b')!.coins;
    assert.equal(f.service.recordHunterHit('b','a',0,T,true),false);
    assert.equal(f.service.recordHunterHit('b','c',3,T,true),false);
    assert.equal(f.service.recordHunterHit('b','a',3,T,false),false);
    assert.equal(f.service.recordHunterHit('b','a',3,T,true),true);
    assert.equal(f.service.recordHunterHit('b','a',4,T+1,true),false);
    const effects=new CombatEffects(f.gateway,{prepare:()=>undefined});
    assert.equal(effects.records('b').length,1);assert.equal(effects.records('b')[0].kind,'ADRENALINE');
    assert.equal(f.engine.getAccount('b')!.coins,before);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const resumed=new CombatServices(new FinancialGateway(cold));
    assert.equal(resumed.recordHunterHit('b','a',3,T+119999,true),false);
    assert.equal(resumed.recordHunterHit('b','a',3,T+120000,true),true);
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });

  it('arena ownership prevents Adrenaline even when a caller incorrectly labels the hit wilderness',()=>{
    const f=fixture();f.service.beginLife('b',false,T);f.service.postBounty('poster','b',20,1,T);f.service.acceptHunt('a','b',1,T);
    f.service.joinArena('b','1v1',5,1,T,()=>true);
    f.service.joinArena('c','1v1',5,1,T,()=>true);
    f.service.activateArenaAdmission(f.service.matches()[0].matchId,T+1);
    assert.ok(f.service.profile('b').arenaMatch);
    assert.equal(f.service.recordHunterHit('b','a',3,T,true),false);
    assert.equal(new CombatEffects(f.gateway,{prepare:()=>undefined}).records('b').length,0);
    assert.equal(f.gateway.read('combat:adrenaline:b'),undefined);
  });

  it('pays the knocked-out disconnected winner half once through the financial gateway',()=>{
    const f=fixture();
    for(const id of ['a','b','c','d'])f.service.joinArena(id,'2v2',5,1,T,()=>true);
    let match=fightAfterStaging(f.service.matches()[0],T+1,T+30002);
    match=recordKnockout(match,'a',T+30003);
    match=recordDisconnect(match,'a',T+30003);
    match=recordKnockout(match,'c',T+30004);
    match=settleMatch(recordKnockout(match,'d',T+30005),T+36005);
    for(const now of [T+36005,T+37000]){
      f.service.settleArena(match,now);
      assert.deepEqual(['a','b','c','d'].map(id=>f.engine.getAccount(id)!.coins),[1004,1004,995,995]);
      assert.equal(f.engine.getLedger().monetary.lotteryPotCoins,2);
      assert.equal(f.engine.getDiagnostics().invariantHolds,true);
    }
  });
  it('reserves all stakes before a match; solo 2v2 clutcher gets whole purse and disconnected winner gains no Elo',()=>{
    const f=fixture();for(const name of ['a','b','c','d'])f.service.joinArena(name,'2v2',5,1,T,()=>true);
    let match=f.service.matches()[0];assert.equal(match.state,'QUEUED');
    for(const name of ['a','b','c','d'])assert.equal(f.engine.getAccount(name)!.coins,995);
    match=fightAfterStaging(match,T+1,T+30002);match=recordDisconnect(match,'a',T+30003);
    match=recordKnockout(match,'c',T+30004);match=recordKnockout(match,'d',T+30005);match=settleMatch(match,T+36005);
    f.service.settleArena(match,T+36005);
    assert.equal(f.engine.getAccount('a')!.coins,995);assert.equal(f.engine.getAccount('b')!.coins,1013);
    assert.equal(f.service.profile('a').elo,1000);assert.equal(f.service.profile('b').elo,1016);
    assert.equal(f.service.profile('c').elo,984);assert.equal(f.engine.getLedger().monetary.lotteryPotCoins,2);
    const before=f.engine.getAccount('b')!.coins;f.service.settleArena(match,T+37000);assert.equal(f.engine.getAccount('b')!.coins,before);
    assert.equal(f.service.profile('b').streak.currentStreak,0);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('arena settlement preserves both winner and loser wilderness streaks and Phoenix charges across restart',()=>{
    const f=fixture();
    f.gateway.transact({issuer:'arena_streak_fixture',sequence:1,body:{},now:T},draft=>{
      for(const owner of ['a','b']){const p=f.service.profile(owner);p.streak={...p.streak,currentStreak:7,killStreakBest:9,slayerKillsTotal:12,phoenixAvailable:true,phoenixConsumedThisStreak:false};draft.state(`combat:profile:${owner}`,p);}return {seeded:true};
    });
    const before=['a','b'].map(owner=>f.service.profile(owner).streak);
    f.service.joinArena('a','1v1',5,1,T,()=>true);f.service.joinArena('b','1v1',5,1,T,()=>true);
    let m=f.service.matches()[0];m=fightAfterStaging(m,T+1,T+30002);m=recordKnockout(m,'b',T+30003);m=settleMatch(m,T+36003);f.service.settleArena(m,T+36003);
    for(const [i,owner] of ['a','b'].entries())assert.deepEqual(f.service.profile(owner).streak,before[i]);
    assert.equal([...f.engine.getLedger().publicHolds.keys()].some(key=>key.startsWith('combat:queued_effect:')),false);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);const service=new CombatServices(new FinancialGateway(cold));
    for(const [i,owner] of ['a','b'].entries())assert.deepEqual(service.profile(owner).streak,before[i]);
  });
  it('timeout refunds original stakes without a fee, preserves offline losing Elo rules and survives restart',()=>{
    const f=fixture();f.service.joinArena('a','1v1',25,1,T,()=>true);f.service.joinArena('b','1v1',25,1,T,()=>true);
    let match=f.service.matches()[0];match=fightAfterStaging(match,T+1,T+30002);match=checkTimeout(match,T+330003);
    f.service.settleArena(match,T+336003);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const service=new CombatServices(new FinancialGateway(cold));
    assert.equal(cold.getAccount('a')!.coins,1000);assert.equal(cold.getAccount('b')!.coins,1000);
    assert.equal(service.profile('a').elo,1000);assert.equal(cold.getLedger().monetary.lotteryPotCoins,0);
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('integer posting fee and separate contribution deadlines commit with debits; invalid cancellations cannot steal principal',()=>{
    const f=fixture();const post=f.service.postBounty('poster','b',20,1,T);
    assert.equal(f.engine.getAccount('poster')!.coins,978);assert.equal(f.engine.getLedger().monetary.lotteryPotCoins,2);
    assert.equal(f.service.bounties()[0].contributions[0].amount,20);
    assert.throws(()=>f.service.cancelBounty('poster','b',post.contributionId,2,T+1000),/locked/);
    assert.throws(()=>f.service.cancelBounty('a','b',post.contributionId,1,T+14400000),/owned/);
    f.service.cancelBounty('poster','b',post.contributionId,2,T+14400000);
    assert.equal(f.engine.getAccount('poster')!.coins,998);assert.equal(f.service.bounties().length,0);
    assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('expiry pays half each player principal to target, returns half to posters and cannot repeat',()=>{
    const f=fixture();const post=f.service.postBounty('poster','b',20,1,T);
    f.service.settleExpired(post.expires);
    assert.equal(f.engine.getAccount('poster')!.coins,988);assert.equal(f.engine.getAccount('b')!.coins,1010);
    const generation=f.engine.getLedger().generation;f.service.settleExpired(post.expires+1);assert.equal(f.engine.getLedger().generation,generation);
  });
  it('verified bounty kill credits once, persists Slayer/streak independently from arena Elo and retains a poster trophy claim',()=>{
    const f=fixture();f.service.postBounty('poster','b',20,1,T);
    f.service.acceptHunt('a','b',1,T+1);
    const evidence={victim:'b',killer:'a',lifeSequence:1,now:T+1,wilderness:true,serverVerified:true};
    assert.equal(f.service.wildernessDeath(evidence).payout,20);
    assert.equal(f.engine.getAccount('a')!.coins,1018);assert.equal(f.service.profile('a').streak.currentStreak,1);
    assert.equal(f.service.profile('a').streak.slayerKillsTotal,1);assert.equal(f.service.profile('a').elo,1000);
    f.service.wildernessDeath(evidence);assert.equal(f.engine.getAccount('a')!.coins,1018);
    assert.ok([...f.engine.getLedger().publicHolds.keys()].some(k=>k.startsWith('trophy:poster:')));
    assert.throws(()=>f.service.wildernessDeath({...evidence,wilderness:false}),/verified/);
    assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('one verified bounty death produces one collectable trophy per poster across multiple contributions and cold replay',()=>{
    const f=fixture();f.service.postBounty('poster','b',10,1,T);f.service.postBounty('poster','b',20,2,T);f.service.postBounty('c','b',10,1,T);
    f.service.acceptHunt('a','b',1,T+1);
    f.gateway.transact({issuer:'victim_streak_fixture',sequence:1,body:{streak:7},now:T},draft=>{
      const p=f.service.profile('b');p.streak={...p.streak,currentStreak:7,killStreakBest:7,slayerKillsTotal:7};draft.state('combat:profile:b',p);return {seeded:true};
    });
    const event={victim:'b',killer:'a',lifeSequence:1,now:T+2,wilderness:true,serverVerified:true};
    assert.equal(f.service.wildernessDeath(event).payout,40);
    const trophies=new CombatTrophies(f.gateway),poster=trophies.records('poster'),second=trophies.records('c');
    assert.equal(poster.length,1);assert.equal(second.length,1);assert.equal(trophies.records('a').length,0);
    for(const record of [...poster,...second]){assert.equal(record.target,'b');assert.equal(record.hunter,'a');assert.equal(record.streak,7);assert.equal(record.status,'PENDING');}
    assert.notEqual(poster[0].receiptId,second[0].receiptId);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const gateway=new FinancialGateway(cold),service=new CombatServices(gateway),claims=new CombatTrophies(gateway);
    service.wildernessDeath(event);assert.equal(claims.records('poster').length,1);assert.equal(claims.records('c').length,1);
    let writes=0;const plan={manifest:'exact independently observed native head',hasCapacity:false,deliver:()=>{writes++;return 'DELIVERED' as const;}};
    assert.equal(claims.claim('poster',poster[0].key,plan,T+3),'PENDING');assert.equal(writes,0);plan.hasCapacity=true;
    assert.equal(claims.claim('poster',poster[0].key,plan,T+4),'DELIVERED');assert.equal(claims.claim('poster',poster[0].key,plan,T+5),'DELIVERED');assert.equal(writes,1);
    assert.equal(cold.getAccount('a')!.coins,1038);assert.equal(service.profile('a').streak.slayerKillsTotal,1);assert.equal(service.profile('b').streak.currentStreak,0);
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('mutually accepted hunts use first-strike evidence rather than misclassifying the initiating outlaw as a defender',()=>{
    const f=fixture();f.service.beginLife('a',false,T);f.service.beginLife('b',false,T);
    f.service.postBounty('poster','a',10,1,T);f.service.postBounty('poster','b',10,2,T);
    f.service.acceptHunt('a','b',1,T+1);f.service.acceptHunt('b','a',1,T+1);
    const result=f.service.wildernessDeath({victim:'b',killer:'a',lifeSequence:1,now:T+100,wilderness:true,serverVerified:true,encounter:{initiator:'a',defender:'b',initiatorLife:1,defenderLife:1,startedAt:T+10,lastHitAt:T+99}});
    assert.equal(result.eligible,true);assert.equal(result.payout,10);assert.equal(f.service.profile('a').streak.currentStreak,1);
  });
  it('a verified defending outlaw gets the counterkill reward once without gaining a wilderness streak',()=>{
    const f=fixture();f.service.beginLife('a',false,T);f.service.beginLife('b',false,T);
    f.service.postBounty('poster','a',10,1,T);f.service.acceptHunt('b','a',1,T+1);
    const evidence={victim:'b',killer:'a',lifeSequence:1,now:T+100,wilderness:true,serverVerified:true,encounter:{initiator:'b',defender:'a',initiatorLife:1,defenderLife:1,startedAt:T+10,lastHitAt:T+99}};
    const result=f.service.wildernessDeath(evidence);assert.equal(result.eligible,false);assert.equal(result.payout,5);assert.equal(f.service.profile('a').streak.currentStreak,0);
    const coins=f.engine.getAccount('a')!.coins;f.service.wildernessDeath(evidence);assert.equal(f.engine.getAccount('a')!.coins,coins);
    assert.equal([...f.engine.getLedger().publicHolds.keys()].filter(k=>k.startsWith('combat:queued_effect:a:counter_')).length,1);
    assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('fifth eligible kill funds civic50; tenth wilderness bounty kill pays own escrow plus Treasury200 and retires powers',()=>{
    const f=fixture();let postSequence=0;
    for(let life=1;life<=10;life++) {
      f.service.postBounty('poster','b',10,++postSequence,T+life*1000);
      f.service.acceptHunt('a','b',life,T+life*1000);
      f.service.wildernessDeath({victim:'b',killer:'a',lifeSequence:life,now:T+life*1000+1,wilderness:true,serverVerified:true});
      if(life===5){assert.equal(f.service.bounties().find(b=>b.target==='a')!.civic,50);assert.equal(f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,750);}
    }
    assert.equal(f.service.profile('a').streak.currentStreak,0);assert.equal(f.service.profile('a').streak.killStreakBest,10);
    assert.equal(f.service.profile('a').streak.totalAscensions,1);assert.equal(f.service.profile('a').streak.slayerKillsTotal,10);
    assert.equal(f.engine.getAccount('a')!.coins,1330);assert.equal(f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,750);
    assert.equal(f.service.bounties().length,0);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('rejects a substituted arena entrant/outcome instead of paying from another match escrow',()=>{
    const f=fixture();f.service.joinArena('a','1v1',5,1,T,()=>true);f.service.joinArena('b','1v1',5,1,T,()=>true);
    const reserved=f.service.matches()[0];let substitute=createMatch({matchId:reserved.matchId,mode:'1v1',stakeTier:5,createdAt:T,participants:[
      {playerId:'c',team:'team_a',initialRating:1000},{playerId:'d',team:'team_b',initialRating:1000}]});
    substitute=startCombat(startStaging(substitute,T+1),T+2);substitute=recordKnockout(substitute,'c',T+3);
    assert.throws(()=>f.service.settleArena(substitute,T+6003),/reserved entrants/);
    assert.equal(f.engine.getAccount('d')!.coins,1000);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('keeps first-cutoff funds, pauses grace payouts, resumes at midnight and settles only after the second session',()=>{
    const f=fixture(),post=f.service.postBounty('poster','b',20,1,T);
    const first=chicagoCivilToUtcEpoch(2026,10,26,21,30).epochMs;
    f.service.settleExpired(first);assert.equal(f.engine.getAccount('b')!.coins,1000);assert.equal(f.service.bounties().length,1);
    const result=f.service.wildernessDeath({victim:'b',killer:'a',lifeSequence:1,now:first+1,wilderness:true,serverVerified:true});
    assert.equal(result.payout,0);assert.equal(f.engine.getAccount('a')!.coins,1000);assert.equal(f.service.bounties().length,1);
    const midnight=chicagoCivilToUtcEpoch(2026,10,27,0,0).epochMs;
    f.service.acceptHunt('a','b',1,midnight);
    assert.equal(f.service.wildernessDeath({victim:'b',killer:'a',lifeSequence:2,now:midnight,wilderness:true,serverVerified:true}).payout,20);
    assert.equal(f.engine.getAccount('a')!.coins,1018);
    assert.equal(post.expires,chicagoCivilToUtcEpoch(2026,10,27,21,30).epochMs);assert.equal(f.service.profile('a').streak.currentStreak,1);
  });
  it('unattributed natural death preserves player principal through respawn and forfeits target survival share',()=>{
    const f=fixture(),post=f.service.postBounty('poster','b',20,1,T);
    f.service.wildernessDeath({victim:'b',lifeSequence:1,now:T+1000,wilderness:true,serverVerified:true});
    assert.equal(f.engine.getAccount('poster')!.coins,978);assert.equal(f.service.bounties().length,1);
    f.service.settleExpired(post.expires);assert.equal(f.engine.getAccount('poster')!.coins,998);
    assert.equal(f.engine.getAccount('b')!.coins,1000);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('native death capture disables further attacks while the captured accepted-hunt receipt still settles exactly once',()=>{
    const f=fixture();f.service.postBounty('poster','b',10,1,T);f.service.acceptHunt('a','b',1,T);
    const life=f.service.beginLife('b',false,T);
    f.service.pendingDeath({victim:'b',killer:'a',lifeSequence:life,now:T+1,wilderness:true,serverVerified:true});
    assert.equal(f.service.isWanted('b',T+2),false);
    f.service.resolvePendingDeaths();assert.equal(f.engine.getAccount('a')!.coins,1008);
    f.service.resolvePendingDeaths();assert.equal(f.engine.getAccount('a')!.coins,1008);
    assert.equal(f.service.profile('a').streak.currentStreak,1);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('supports multiple simultaneous paid target hunts, undroppable compass license, and revokes on kill/death',()=>{
    const f=fixture();
    f.service.postBounty('poster','b',10,1,T);
    f.service.postBounty('poster','c',10,2,T);
    assert.equal(f.service.isWanted('b',T),true);
    assert.equal(f.service.isWanted('c',T),true);

    // Accept b (costs 2 coins)
    const h1=f.service.acceptHunt('a','b',1,T);
    assert.equal(h1.accepted,true);
    assert.equal(h1.cost,2);
    assert.equal(f.engine.getAccount('a')!.coins,998);

    // Accept c (costs 2 coins, tracks simultaneously)
    const h2=f.service.acceptHunt('a','c',2,T);
    assert.equal(h2.accepted,true);
    assert.equal(h2.cost,2);
    assert.equal(f.engine.getAccount('a')!.coins,996);

    // Both hunts are actively accepted
    assert.equal(f.service.isAcceptedHunter('a','b',T),true);
    assert.equal(f.service.isAcceptedHunter('a','b',T,Number.MAX_SAFE_INTEGER),false);
    assert.equal(f.service.isAcceptedHunter('a','c',T),true);
    assert.equal(f.service.acceptedHunts('a',T).length,2);

    // Idempotent re-acceptance does not charge again
    const h1Repeat=f.service.acceptHunt('a','b',3,T);
    assert.equal(h1Repeat.cost,0);
    assert.equal(f.engine.getAccount('a')!.coins,996);

    // Second hunter accepts b
    const h3=f.service.acceptHunt('d','b',1,T);
    assert.equal(h3.cost,2);
    assert.equal(f.service.isAcceptedHunter('d','b',T),true);

    // Kill target b: hunter a claims payout, revoking b across all hunters (a and d)
    f.service.wildernessDeath({victim:'b',killer:'a',lifeSequence:1,now:T+10,wilderness:true,serverVerified:true});
    assert.equal(f.service.isAcceptedHunter('a','b',T+11),false);
    assert.equal(f.service.isAcceptedHunter('d','b',T+11),false);
    // Hunter a still tracks c!
    assert.equal(f.service.isAcceptedHunter('a','c',T+11),true);

    // Hunter death revokes all remaining licenses held by hunter
    f.service.wildernessDeath({victim:'a',lifeSequence:1,now:T+20,wilderness:true,serverVerified:true});
    assert.equal(f.service.isAcceptedHunter('a','c',T+21),false);
    assert.equal(f.service.acceptedHunts('a',T+21).length,0);
    assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });

  it('rankedHistory reads settled ranked facts across restart without side effects, excluding draws/casual/cancelled/partial/unrelated rows cleanly',()=>{
    const f=fixture();
    const next=(id:string)=>f.gateway.nextSequence(`arena:${id}`);
    const vitals={health:20,maxHealth:20,hunger:20,saturation:20};

    // 1. Settled 1v1 10c ranked win for 'a' over 'b'
    f.service.joinArena('a','1v1',10,next('a'),T+100,()=>true);
    f.service.joinArena('b','1v1',10,next('b'),T+101,()=>true);
    let m1=f.service.matches()[0];
    m1=fightAfterStaging(m1,T+102,T+30103);
    m1=recordKnockout(m1,'b',T+30104);
    f.service.settleArena(m1,T+37000);
    for(const id of ['a','b'])f.service.acknowledgeArenaSpawnCleanup(m1.matchId,id,T+37001);

    // 2. Settled CASUAL 1v1 (must be excluded)
    f.service.joinCasualArena('a','1v1',vitals,next('a'),T+38000,()=>true);
    f.service.joinCasualArena('b','1v1',vitals,next('b'),T+38001,()=>true);
    let mCas=f.service.matches()[0];
    mCas=fightAfterStaging(mCas,T+38002,T+68003);
    mCas=recordKnockout(mCas,'b',T+68004);
    f.service.settleArena(mCas,T+74004);
    for(const id of ['a','b']){
      if(f.service.isPracticeReturnPending(id))f.service.acknowledgePracticeReturn(id,mCas.matchId,1,T+74005,()=>{});
      f.service.acknowledgeArenaSpawnCleanup(mCas.matchId,id,T+74006);
    }

    // 3. Settled FFA Practice (must be excluded)
    f.service.joinFfaPractice('a',vitals,next('a'),T+75000,()=>true);
    f.service.joinFfaPractice('b',vitals,next('b'),T+75001,()=>true);
    f.service.advanceArenaQueue(T+135001,()=>true);
    let mFfa=f.service.matches()[0];
    mFfa=fightAfterStaging(mFfa,T+135002,T+165003);
    mFfa=recordKnockout(mFfa,'b',T+165004);
    f.service.settleArena(mFfa,T+171004);
    for(const id of ['a','b']){
      if(f.service.isPracticeReturnPending(id))f.service.acknowledgePracticeReturn(id,mFfa.matchId,1,T+171005,()=>{});
      f.service.acknowledgeArenaSpawnCleanup(mFfa.matchId,id,T+171006);
    }

    // 4. Cancelled ranked 1v1 match (must be excluded)
    f.service.joinArena('a','1v1',5,next('a'),T+172002,()=>true);
    f.service.joinArena('b','1v1',5,next('b'),T+172003,()=>true);
    const mCan=f.service.matches()[0];
    f.service.settleArena(cancelMatch(mCan,'No staging acceptance',T+173002),T+173002);
    for(const id of ['a','b'])f.service.acknowledgeArenaSpawnCleanup(mCan.matchId,id,T+173003);

    // 5. Settled 2v2 5c ranked match with disconnect ('a' disconnects alive, 'b' solo clutches vs 'c','d')
    for(const id of ['a','b','c','d'])f.service.joinArena(id,'2v2',5,next(id),T+174002,()=>true);
    let m2=f.service.matches()[0];
    m2=fightAfterStaging(m2,T+174003,T+204004);
    m2=recordDisconnect(m2,'a',T+204005);
    m2=recordKnockout(m2,'c',T+204006);
    m2=recordKnockout(m2,'d',T+204007);
    f.service.settleArena(m2,T+210007);
    for(const id of ['a','b','c','d'])f.service.acknowledgeArenaSpawnCleanup(m2.matchId,id,T+210008);

    // 6. Settled 1v1 25c ranked timeout DRAW ('a' vs 'b')
    f.service.joinArena('a','1v1',25,next('a'),T+211002,()=>true);
    f.service.joinArena('b','1v1',25,next('b'),T+211003,()=>true);
    let m3=f.service.matches()[0];
    m3=fightAfterStaging(m3,T+211004,T+241005);
    m3=checkTimeout(m3,T+541006);
    f.service.settleArena(m3,T+547006);
    for(const id of ['a','b'])f.service.acknowledgeArenaSpawnCleanup(m3.matchId,id,T+547007);

    // 7. Settled unrelated match ('c' vs 'd') and one active in-flight match ('c' vs 'd')
    f.service.joinArena('c','1v1',5,next('c'),T+550002,()=>true);
    f.service.joinArena('d','1v1',5,next('d'),T+550003,()=>true);
    let m4=f.service.matches()[0];
    m4=fightAfterStaging(m4,T+550004,T+580005);
    m4=recordKnockout(m4,'d',T+580006);
    f.service.settleArena(m4,T+586006);
    for(const id of ['c','d'])f.service.acknowledgeArenaSpawnCleanup(m4.matchId,id,T+586007);

    f.service.joinArena('c','1v1',10,next('c'),T+590002,()=>true);
    f.service.joinArena('d','1v1',10,next('d'),T+590003,()=>true);
    const activeInFlight=f.service.matches()[0];
    assert.equal(f.service.matches().length,1);

    // 8. Inject partial / corrupt / non-zero ARENA_ESCROW rows directly
    f.gateway.transact({issuer:'test_partial_rows',sequence:1,body:{},now:T+590004},draft=>{
      draft.state('arena:match:wrong_kind',{matchId:'wrong_kind',state:'SETTLED'});
      draft.put('arena:match:partial_no_settlement','ARENA_ESCROW',0,{
        matchId:'partial_no_settlement',state:'SETTLED',mode:'1v1',stakeTier:10,outcome:'team_a',
        participants:[{playerId:'a',team:'team_a',initialRating:1000,isEliminated:false,isDisconnected:false},
          {playerId:'b',team:'team_b',initialRating:1000,isEliminated:true,isDisconnected:false}],
        createdAt:T+650002,settledAt:T+650003,
      });
      draft.put('arena:match:bad_settlement','ARENA_ESCROW',0,{
        matchId:'bad_settlement',state:'SETTLED',mode:'1v1',stakeTier:10,outcome:'team_a',
        participants:[{playerId:'a',team:'team_a',initialRating:1000,isEliminated:false,isDisconnected:false},
          {playerId:'b',team:'team_b',initialRating:1000,isEliminated:true,isDisconnected:false}],
        createdAt:T+650002,settledAt:T+650003,
        settlement:{matchId:'bad_settlement',mode:'1v1',stakeTier:10,outcome:'team_a',totalPot:20,houseFee:2,totalPayouts:18,totalRefunds:0,settledAt:T+650003,
          playerSettlements:[{playerId:'a',team:'team_a',initialStake:10,payout:999,refund:0,netCoinChange:8}]}
      });
      draft.debit('poster',5);
      const settledM1=f.gateway.read<typeof m1>(`arena:match:${m1.matchId}`)!;
      draft.put('arena:match:nonzero_settled','ARENA_ESCROW',5,{
        ...settledM1,matchId:'nonzero_settled',settlement:{...settledM1.settlement!,matchId:'nonzero_settled'}
      });
      return {seeded:true};
    });

    const genBefore=f.engine.getLedger().generation;
    const histA=f.service.rankedHistory('a');
    const histB=f.service.rankedHistory('b');
    const histC=f.service.rankedHistory('c');
    const histPoster=f.service.rankedHistory('poster');

    // Read-only: zero generation/ledger/matches() changes
    assert.equal(f.engine.getLedger().generation,genBefore);
    assert.deepEqual(f.service.matches().map(m=>m.matchId),[activeInFlight.matchId]);

    // Unavailable payload hold is also safely skipped without throwing (both live and after restart)
    f.gateway.transact({issuer:'test_unavailable_row',sequence:1,body:{},now:T+590005},draft=>{
      draft.put('arena:match:empty_payload','ARENA_ESCROW',0);
      return {seeded:true};
    });
    assert.deepEqual(f.service.rankedHistory('a'),histA);

    // Owner isolation & exclusions
    assert.equal(histPoster.length,0);
    assert.deepEqual(histA.map(h=>h.matchId),[m3.matchId,m2.matchId,m1.matchId]);
    assert.deepEqual(histB.map(h=>h.matchId),[m3.matchId,m2.matchId,m1.matchId]);
    assert.deepEqual(histC.map(h=>h.matchId),[m4.matchId,m2.matchId]);

    // Exact draw/refund facts on m3 (newest)
    assert.equal(histA[0].outcome,'DRAW');
    assert.equal(histA[0].stake,25);
    assert.equal(histA[0].payout,0);
    assert.equal(histA[0].refund,25);
    assert.equal(histA[0].netCoinChange,0);
    assert.equal(histA[0].eloDelta,0);
    assert.deepEqual(histA[0].opponents,['b']);
    assert.deepEqual(histA[0].teammates,[]);
    assert.equal(histA[0].outcomeText,'Draw (25c refund)');

    // Exact 2v2 disconnect forfeit vs solo clutch facts on m2
    assert.equal(histA[1].mode,'2v2');
    assert.equal(histA[1].stake,5);
    assert.equal(histA[1].payout,0);
    assert.equal(histA[1].refund,0);
    assert.equal(histA[1].netCoinChange,-5);
    assert.equal(histA[1].eloDelta,0);
    assert.equal(histA[1].isDisconnected,true);
    assert.deepEqual(histA[1].opponents,['c','d']);
    assert.deepEqual(histA[1].teammates,['b']);

    assert.equal(histB[1].payout,18);
    assert.equal(histB[1].netCoinChange,13);
    assert.equal(histB[1].eloDelta,16);
    assert.deepEqual(histB[1].opponents,['c','d']);
    assert.deepEqual(histB[1].teammates,['a']);

    assert.equal(histC[1].payout,0);
    assert.equal(histC[1].netCoinChange,-5);
    assert.equal(histC[1].eloDelta,-16);
    assert.deepEqual(histC[1].opponents,['a','b']);
    assert.deepEqual(histC[1].teammates,['d']);

    // Exact 1v1 win/loss facts on m1
    assert.equal(histA[2].label,'Ranked 1v1');
    assert.equal(histA[2].payout,18);
    assert.equal(histA[2].netCoinChange,8);
    assert.equal(histA[2].eloDelta,16);
    assert.deepEqual(histA[2].participants,['a','b']);
    assert.deepEqual(histB[2].opponents,['a']);
    assert.equal(histB[2].netCoinChange,-10);
    assert.equal(histB[2].eloDelta,-16);

    // Cold engine restart: history survives and remains identical and read-only
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const restored=new CombatServices(new FinancialGateway(cold));
    const genColdBefore=cold.getLedger().generation;
    assert.deepEqual(restored.rankedHistory('a'),histA);
    assert.deepEqual(restored.rankedHistory('b'),histB);
    assert.deepEqual(restored.rankedHistory('c'),histC);
    assert.deepEqual(restored.rankedHistory('poster'),[]);
    assert.equal(cold.getLedger().generation,genColdBefore);
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });

  it('rankedHistory enforces bounded newest-first ordering and stable tie-breaking across restart',()=>{
    const f=fixture();
    const baseTime=T+10_000;
    const settledIds:string[]=[];
    for(let i=1;i<=10;i++){
      const createdAt=baseTime+i*40_000;
      f.service.joinArena('a','1v1',5,i,createdAt,()=>true);
      f.service.joinArena('b','1v1',5,i,createdAt+1,()=>true);
      const active=fightAfterStaging(f.service.matches()[0],createdAt+2,createdAt+30_003);
      const m=recordKnockout(active,i%2===0?'a':'b',createdAt+30_004);
      // Fixtures 9 and 10 share their saved settlement time to test historical tie ordering.
      const settleAt=i>=9?baseTime+450_000:createdAt+36_004;
      f.service.settleArena(m,settleAt);
      for(const id of ['a','b'])f.service.acknowledgeArenaSpawnCleanup(m.matchId,id,settleAt+1);
      settledIds.push(m.matchId);
    }
    const defaultHist=f.service.rankedHistory('a');
    assert.equal(defaultHist.length,8);
    assert.deepEqual(defaultHist.map(h=>h.matchId),[
      settledIds[9],settledIds[8],settledIds[7],settledIds[6],
      settledIds[5],settledIds[4],settledIds[3],settledIds[2],
    ]);
    assert.deepEqual(f.service.rankedHistory('a',3).map(h=>h.matchId),[settledIds[9],settledIds[8],settledIds[7]]);
    assert.equal(f.service.rankedHistory('a',20).length,10);
    assert.equal(f.service.rankedHistory('a',0).length,0);
    assert.equal(f.service.rankedHistory('a',-2).length,0);
    assert.equal(f.service.rankedHistory('a',Number.NaN).length,0);

    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const restored=new CombatServices(new FinancialGateway(cold));
    assert.deepEqual(restored.rankedHistory('a').map(h=>h.matchId),defaultHist.map(h=>h.matchId));
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });

  it('cancelQueue atomically promotes the first remaining entrant when the lobby host leaves, keeps non-host/empty closure and guards against double refunds',()=>{
    const f=fixture();
    f.service.joinArena('a','2v2',10,1,T,()=>true);
    f.service.joinArena('b','2v2',10,1,T+1,()=>true);
    f.service.joinArena('c','2v2',10,1,T+2,()=>true);
    assert.equal(f.service.arenaLobby(T+2)?.host,'a');
    assert.deepEqual(f.service.arenaLobby(T+2)?.joined,['a','b','c']);
    const lobbyRevBefore=f.engine.getLedger().publicHolds.get(ARENA_LOBBY)!.revision;

    // Non-host cancels: single refund, lobby host and revision untouched.
    f.service.cancelQueue('c',T+3);
    assert.equal(f.engine.getAccount('c')!.coins,1000);
    assert.equal(f.service.arenaLobby(T+3)?.host,'a');
    assert.deepEqual(f.service.arenaLobby(T+3)?.joined,['a','b']);
    assert.equal(f.engine.getLedger().publicHolds.get(ARENA_LOBBY)!.revision,lobbyRevBefore);

    f.service.joinArena('d','2v2',10,1,T+4,()=>true);
    assert.deepEqual(f.service.arenaLobby(T+4)?.joined,['a','b','d']);

    // Host cancels: single refund, atomic promotion of first remaining entrant ('b'), stale repeat is a no-op.
    f.service.cancelQueue('a',T+5);
    f.service.cancelQueue('a',T+6);
    assert.equal(f.engine.getAccount('a')!.coins,1000);
    assert.equal(f.service.arenaLobby(T+6)?.host,'b');
    assert.deepEqual(f.service.arenaLobby(T+6)?.joined,['b','d']);

    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const restored=new CombatServices(new FinancialGateway(cold));
    assert.equal(restored.arenaLobby(T+6)?.host,'b');
    assert.deepEqual(restored.arenaLobby(T+6)?.joined,['b','d']);

    // Remaining entrants leave: empty lobby closes cleanly.
    restored.cancelQueue('b',T+7);
    assert.equal(restored.arenaLobby(T+7)?.host,'d');
    restored.cancelQueue('d',T+8);
    assert.equal(restored.arenaLobby(T+8),undefined);
    for(const id of ['a','b','c','d'])assert.equal(cold.getAccount(id)!.coins,1000);
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });

  it('startArenaLobby starts eligible 2..8 FFA on host command, locks Ready before protection and rejects non-host, underfilled, stale, expired, ineligible and replay calls',()=>{
    const f=fixture();
    const next=(id:string)=>f.gateway.nextSequence(`arena:${id}`);
    const vitals={health:20,maxHealth:20,hunger:20,saturation:20};
    for(const id of ['a','b','c','d'])f.service.beginLife(id,false,T);

    // 1. Ranked 1v1 with 1 entrant cannot start early; funding and lobby remain untouched
    f.service.joinArena('a','1v1',10,next('a'),T,()=>true);
    const rLobby=f.service.arenaLobby(T)!;
    assert.equal(rLobby.generation,1);
    assert.throws(()=>f.service.startArenaLobby('a',{generation:rLobby.generation,kind:'RANKED',mode:'1v1',stake:10,host:'a',roster:['a']},1,T+1,()=>true),/Invalid lobby start|enough entrants/);
    assert.equal(f.engine.getAccount('a')!.coins,990);
    assert.equal(f.service.matches().length,0);
    f.service.cancelQueue('a',T+2);
    assert.equal(f.engine.getAccount('a')!.coins,1000);

    // 2. FFA lobby with 2 entrants -> generation 2
    f.service.joinFfaPractice('a',vitals,next('a'),T+10,()=>true);
    const ffaGen1=f.service.arenaLobby(T+10)!;
    assert.equal(ffaGen1.generation,2);
    f.service.joinFfaPractice('b',vitals,next('b'),T+11,()=>true);
    const snap=f.service.arenaLobby(T+11)!;
    assert.deepEqual(snap.joined,['a','b']);
    const expected={generation:snap.generation,kind:'FFA' as const,mode:'ffa' as const,stake:null,host:'a',roster:['a','b']};

    // Non-host rejected without changing lobby or funding
    assert.throws(()=>f.service.startArenaLobby('b',{...expected,host:'b'},1,T+12,()=>true),/host/);
    assert.equal(f.service.arenaLobby(T+12)?.joined.length,2);

    // Simultaneous expiry rejected without starting
    assert.throws(()=>f.service.startArenaLobby('a',expected,f.gateway.nextSequence('arena_start:a'),snap.expiresAt,()=>true),/expired/);
    assert.equal(f.service.matches().length,0);

    // Ineligible entrant rejected without starting
    assert.throws(()=>f.service.startArenaLobby('a',expected,f.gateway.nextSequence('arena_start:a'),T+13,id=>id==='a'),/eligible/);
    assert.equal(f.service.matches().length,0);

    // Changed roster rejected (e.g. c joined after host rendered menu)
    f.service.joinFfaPractice('c',vitals,next('c'),T+14,()=>true);
    assert.throws(()=>f.service.startArenaLobby('a',expected,f.gateway.nextSequence('arena_start:a'),T+15,()=>true),/roster changed/);
    assert.equal(f.service.matches().length,0);

    // Stale generation rejected (close lobby, open new lobby with same roster)
    f.service.cancelQueue('a',T+16);
    f.service.cancelQueue('b',T+17);
    f.service.cancelQueue('c',T+18);
    f.service.joinFfaPractice('a',vitals,next('a'),T+20,()=>true);
    f.service.joinFfaPractice('b',vitals,next('b'),T+21,()=>true);
    const freshSnap=f.service.arenaLobby(T+21)!;
    assert.ok(freshSnap.generation>snap.generation);
    assert.throws(()=>f.service.startArenaLobby('a',expected,f.gateway.nextSequence('arena_start:a'),T+22,()=>true),/changed/);
    assert.equal(f.service.matches().length,0);

    // Valid host Start now locks the Ready roster once without starting the protected countdown.
    const freshExpected={generation:freshSnap.generation,kind:'FFA' as const,mode:'ffa' as const,stake:null,host:'a',roster:['a','b']};
    const startSeq=f.gateway.nextSequence('arena_start:a');
    const started=f.service.startArenaLobby('a',freshExpected,startSeq,T+25,()=>true);
    assert.equal(started.started,true);
    assert.equal(f.service.arenaLobby(T+25),undefined);
    const match=f.service.matches()[0];
    assert.equal(match.matchId,started.matchId);
    assert.equal(match.kind,'FFA');
    assert.equal(match.readyProtocol,1);
    assert.equal(match.admissionClosesAt,undefined);
    assert.equal(match.protectedCountdownStartedAt,undefined);
    assert.deepEqual(match.participants.map(p=>p.playerId),['a','b']);

    // Same-sequence replay returns exact same receipt without starting a second match; new sequence fails closed
    const replayed=f.service.startArenaLobby('a',freshExpected,startSeq,T+26,()=>true);
    assert.equal(replayed.matchId,started.matchId);
    assert.equal(f.service.matches().length,1);
    assert.throws(()=>f.service.startArenaLobby('a',freshExpected,startSeq+1,T+27,()=>true),/closed/);
    assert.equal(f.service.matches().length,1);
    for(const id of ['a','b','c','d'])assert.equal(f.engine.getAccount(id)!.coins,1000);
    assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });

  it('idle scanning makes zero completed-match reads in both upgraded and legacy saves while GG settles once with receipts across restart and marker release',()=>{
    const f=fixture();
    const next=(id:string)=>f.gateway.nextSequence(`arena:${id}`);
    const vitals={health:20,maxHealth:20,hunger:20,saturation:20};
    for(const id of ['a','b','c','d'])f.service.beginLife(id,false,T);

    // 1. Seed multiple completed matches (ranked SETTLED, ranked CANCELLED, casual SETTLED, FFA SETTLED)
    f.service.joinArena('a','1v1',10,next('a'),T+10,()=>true);
    f.service.joinArena('b','1v1',10,next('b'),T+11,()=>true);
    let m1=fightAfterStaging(f.service.matches()[0],T+12,T+30013);
    m1=recordKnockout(m1,'b',T+30014);
    f.service.saveArenaOutcome(m1,T+30014);
    f.service.settleSavedArenaOutcomes(T+36014);
    for(const id of ['a','b'])f.service.acknowledgeArenaSpawnCleanup(m1.matchId,id,T+36015);

    f.service.joinArena('a','1v1',5,next('a'),T+37000,()=>true);
    f.service.joinArena('b','1v1',5,next('b'),T+37001,()=>true);
    const m2=f.service.matches()[0];
    f.service.settleArena(cancelMatch(m2,'Cancelled before start',T+37002),T+37002);
    for(const id of ['a','b'])f.service.acknowledgeArenaSpawnCleanup(m2.matchId,id,T+37003);

    f.service.joinCasualArena('a','1v1',vitals,next('a'),T+38000,()=>true);
    f.service.joinCasualArena('b','1v1',vitals,next('b'),T+38001,()=>true);
    let m3=fightAfterStaging(f.service.matches()[0],T+38002,T+68003);
    m3=recordKnockout(m3,'b',T+68004);
    f.service.saveArenaOutcome(m3,T+68004);
    f.service.settleSavedArenaOutcomes(T+74004);
    for(const id of ['a','b']){
      if(f.service.isPracticeReturnPending(id))f.service.acknowledgePracticeReturn(id,m3.matchId,1,T+74005,()=>{});
      f.service.acknowledgeArenaSpawnCleanup(m3.matchId,id,T+74006);
    }

    f.service.joinFfaPractice('a',vitals,next('a'),T+75000,()=>true);
    f.service.joinFfaPractice('b',vitals,next('b'),T+75001,()=>true);
    f.service.advanceArenaQueue(T+135001,()=>true);
    let m4=fightAfterStaging(f.service.matches()[0],T+135002,T+165003);
    m4=recordKnockout(m4,'b',T+165004);
    f.service.saveArenaOutcome(m4,T+165004);
    f.service.settleSavedArenaOutcomes(T+171004);
    for(const id of ['a','b']){
      if(f.service.isPracticeReturnPending(id))f.service.acknowledgePracticeReturn(id,m4.matchId,1,T+171005,()=>{});
      f.service.acknowledgeArenaSpawnCleanup(m4.matchId,id,T+171006);
    }

    const completedIds=[m1.matchId,m2.matchId,m3.matchId,m4.matchId];
    for(const id of completedIds){
      assert.equal(f.engine.getLedger().publicHolds.get(`arena:match:${id}`)!.status,'SETTLED');
      assert.equal(f.engine.getLedger().publicHolds.get(`arena:pending_result:${id}`),undefined);
    }
    assert.equal(f.service.arenaBusy(),false);

    // 2. Upgraded save idle scanning: 0 completed-match reads
    const spyCompletedReads=(svc:CombatServices)=>{
      const reads:string[]=[];
      const origRead=svc.gateway.read.bind(svc.gateway);
      svc.gateway.read=(<T>(holdId:string)=>{
        if(holdId.startsWith('arena:match:'))reads.push(holdId);
        return origRead<T>(holdId);
      }) as typeof svc.gateway.read;
      return {reads,restore:()=>{svc.gateway.read=origRead;}};
    };
    {
      const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
      const restored=new CombatServices(new FinancialGateway(cold));
      const spy=spyCompletedReads(restored);
      const holds=cold.getLedger().publicHolds;
      const originalValues=holds.values, originalKeys=holds.keys;
      const rejectScan=()=>{throw Error('Idle Arena must not scan the full hold map');};
      holds.values=rejectScan;
      holds.keys=rejectScan;
      try{
        restored.settleSavedArenaOutcomes(T+172002);
        restored.advanceArenaQueue(T+172002,()=>true);
        assert.equal(restored.arenaBusy(),false);
        assert.equal(restored.matches().length,0);
      }finally{
        holds.values=originalValues;
        holds.keys=originalKeys;
        spy.restore();
      }
      assert.deepEqual(spy.reads,[]);
      assert.deepEqual(restored.rankedHistory('a').map(h=>h.matchId),[m1.matchId]);
    }

    // 3. Saved GG result across restart with remaining markers (DEAD + practice_return + spawn_cleanup)
    f.service.joinFfaPractice('a',vitals,next('a'),T+180002,()=>true);
    f.service.joinFfaPractice('b',vitals,next('b'),T+180003,()=>true);
    f.service.advanceArenaQueue(T+240003,()=>true);
    const m5=f.service.matches()[0];
    f.service.activateArenaAdmission(m5.matchId,T+240004);
    f.service.recordArenaDeath('b',T+270005);
    const gg5=recordKnockout(fightAfterStaging(m5,T+240004,T+270004),'b',T+270005);
    f.service.saveArenaOutcome(gg5,T+270005);
    assert.ok(f.engine.getLedger().publicHolds.has(`arena:pending_result:${m5.matchId}`));

    {
      const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
      const restored=new CombatServices(new FinancialGateway(cold));
      // Before 6s GG window: zero match reads
      const spyEarly=spyCompletedReads(restored);
      restored.settleSavedArenaOutcomes(T+276004);
      spyEarly.restore();
      assert.deepEqual(spyEarly.reads,[]);
      assert.equal(restored.matches().length,1);

      // At 6s GG window: settles ONCE with receipts; pending_result removed; reservation stays while markers remain
      restored.settleSavedArenaOutcomes(T+276005);
      assert.equal(cold.getLedger().publicHolds.get(`arena:match:${m5.matchId}`)!.status,'SETTLED');
      assert.equal(cold.getLedger().publicHolds.has(`arena:pending_result:${m5.matchId}`),false);
      assert.ok(restored.gateway.read(`service:cursor:arena_result:${m5.matchId}`));
      assert.equal(restored.arenaBusy(),true);
      assert.equal(restored.matches().length,0);

      // While markers remain in upgraded save, idle scan makes 0 match reads and 0 transactions
      const genAfterSettle=cold.getLedger().generation;
      const spyWhileMarkers=spyCompletedReads(restored);
      restored.settleSavedArenaOutcomes(T+276006);
      restored.advanceArenaQueue(T+276006,()=>true);
      assert.equal(restored.arenaBusy(),true);
      assert.equal(restored.matches().length,0);
      spyWhileMarkers.restore();
      assert.deepEqual(spyWhileMarkers.reads,[]);
      assert.equal(cold.getLedger().generation,genAfterSettle);

      // Clear spawn_cleanup + practice_return: DEAD respawn marker on b still holds reservation!
      restored.acknowledgeArenaSpawnCleanup(m5.matchId,'a',T+276007);
      restored.acknowledgeArenaSpawnCleanup(m5.matchId,'b',T+276008);
      restored.acknowledgePracticeReturn('a',m5.matchId,1,T+276009,()=>{});
      assert.ok(restored.reservedArenaMatchId());
      assert.equal(restored.arenaBusy(),true);

      // Respawn b -> clears DEAD marker -> releases arena reservation
      assert.equal(restored.beginLife('b',true,T+276010),2);
      assert.equal(restored.reservedArenaMatchId(),undefined);
      assert.equal(restored.arenaBusy(),false);

      const spyAfterRelease=spyCompletedReads(restored);
      restored.settleSavedArenaOutcomes(T+276011);
      restored.advanceArenaQueue(T+276011,()=>true);
      assert.equal(restored.matches().length,0);
      spyAfterRelease.restore();
      assert.deepEqual(spyAfterRelease.reads,[]);
    }

    // 4. Legacy save verification: all old completed holds have status='HELD', coins=0, no pending_result
    const legacyStorage=new MockStoragePort(),legacyEscrow=new MockEscrowPort(),legacyInv=new MockInventoryPort();
    const legacyEngine=new EconomyEngine(legacyStorage,legacyEscrow,legacyInv,{storageBackend:'cow'});assert.equal(legacyEngine.initialize().ok,true);
    for(const name of ['a','b','treasurer']){legacyInv.getOrCreateInventory(name).diamonds=100;assert.equal(legacyEngine.deposit(name,100).ok,true);}
    const legacyGw=new FinancialGateway(legacyEngine),legacySvc=new CombatServices(legacyGw);
    legacySvc.joinArena('a','1v1',10,1,T,()=>true);legacySvc.joinArena('b','1v1',10,1,T+1,()=>true);
    const legacyMatch1=persistLegacyMatch(legacyGw,legacySvc.matches()[0],T+2);
    const lm1=recordKnockout(startCombat(startStaging(legacyMatch1,T+2),T+3),'b',T+4);
    legacySvc.settleArena(lm1,T+6004);
    for(const id of ['a','b'])legacySvc.acknowledgeArenaSpawnCleanup(lm1.matchId,id,T+6005);
    // Simulate legacy save state on disk: settled hold had status='HELD'
    const lm1Hold=legacyEngine.getLedger().publicHolds.get(`arena:match:${lm1.matchId}`)!;
    lm1Hold.status='HELD';
    legacyEngine.commit();

    // Legacy idle scan after cold reload: 0 completed-match reads!
    {
      const coldLegacy=new EconomyEngine(legacyStorage,legacyEscrow,legacyInv,{storageBackend:'cow'});assert.equal(coldLegacy.initialize().ok,true);
      const restoredLegacy=new CombatServices(new FinancialGateway(coldLegacy));
      const spyLegacyIdle=spyCompletedReads(restoredLegacy);
      restoredLegacy.settleSavedArenaOutcomes(T+7000);
      restoredLegacy.advanceArenaQueue(T+7000,()=>true);
      assert.equal(restoredLegacy.arenaBusy(),false);
      assert.equal(restoredLegacy.matches().length,0);
      spyLegacyIdle.restore();
      assert.deepEqual(spyLegacyIdle.reads,[]);
      assert.deepEqual(restoredLegacy.rankedHistory('a').map(h=>h.matchId),[lm1.matchId]);

      // Legacy GG match (saved without arena:pending_result, status='HELD') settles once after restart
      restoredLegacy.joinArena('a','1v1',10,2,T+8000,()=>true);restoredLegacy.joinArena('b','1v1',10,2,T+8001,()=>true);
      const legacyMatch2=persistLegacyMatch(restoredLegacy.gateway,restoredLegacy.matches()[0],T+8002);
      const lm2=recordKnockout(startCombat(startStaging(legacyMatch2,T+8002),T+8003),'b',T+8004);
      restoredLegacy.saveArenaOutcome(lm2,T+8004);
      coldLegacy.getLedger().publicHolds.delete(`arena:pending_result:${lm2.matchId}`);
      coldLegacy.commit();

      const coldLegacy2=new EconomyEngine(legacyStorage,legacyEscrow,legacyInv,{storageBackend:'cow'});assert.equal(coldLegacy2.initialize().ok,true);
      const restoredLegacy2=new CombatServices(new FinancialGateway(coldLegacy2));
      const spyLegacyGg=spyCompletedReads(restoredLegacy2);
      restoredLegacy2.settleSavedArenaOutcomes(T+14004);
      spyLegacyGg.restore();
      // Only the live reserved GG match lm2 was read, never old completed lm1!
      assert.equal(spyLegacyGg.reads.includes(`arena:match:${lm1.matchId}`),false);
      assert.equal(coldLegacy2.getLedger().publicHolds.get(`arena:match:${lm2.matchId}`)!.status,'SETTLED');
      assert.equal(coldLegacy2.getAccount('a')!.coins,1016);
      assert.equal(coldLegacy2.getDiagnostics().invariantHolds,true);
    }
  });

  it('eight-player FFA joinFfaPractice and host startArenaLobby bound per-entrant eligible checks and keep replay once-only',()=>{
    const f=fixture();
    const vitals={health:20,maxHealth:20,hunger:20,saturation:20};
    const ids=['p1','p2','p3','p4','p5','p6','p7','p8'];
    for(const id of ids){f.inventory.getOrCreateInventory(id).diamonds=10;assert.equal(f.engine.deposit(id,10).ok,true);f.service.beginLife(id,false,T);}
    let eligibleCalls=0;
    const eligible=()=>{eligibleCalls++;return true;};
    for(let i=0;i<7;i++){
      eligibleCalls=0;
      const res=f.service.joinFfaPractice(ids[i],vitals,1,T+i,eligible);
      assert.equal(res.queued,true);
      // 1 pre-tx + 1 in-tx; reserveReadyArena makes 0 eligible calls before 8 entrants!
      assert.equal(eligibleCalls,2);
    }
    eligibleCalls=0;
    const eighth=f.service.joinFfaPractice('p8',vitals,1,T+10,eligible);
    assert.equal(eighth.queued,false);
    assert.ok(eighth.matchId);
    // 1 pre-tx + 1 in-tx + 7 queued entrants in reserveReadyArena = 9
    assert.equal(eligibleCalls,9);

    // Finish match and test host startArenaLobby with 7 FFA players + once-only replay
    const m=f.service.matches()[0];
    f.service.settleArena(cancelMatch(m,'Done',T+11),T+11);
    for(const id of ids){
      if(f.service.isPracticeReturnPending(id))f.service.acknowledgePracticeReturn(id,m.matchId,1,T+12,()=>{});
      f.service.acknowledgeArenaSpawnCleanup(m.matchId,id,T+13);
    }

    for(let i=0;i<7;i++)f.service.joinFfaPractice(ids[i],vitals,2,T+40+i,()=>true);
    const lobby=f.service.arenaLobby(T+50)!;
    assert.equal(lobby.joined.length,7);
    const expected={generation:lobby.generation,kind:'FFA' as const,mode:'ffa' as const,stake:null,host:'p1',roster:ids.slice(0,7)};
    const seq=f.gateway.nextSequence('arena_start:p1');
    eligibleCalls=0;
    const started=f.service.startArenaLobby('p1',expected,seq,T+51,eligible);
    assert.equal(started.started,true);
    assert.equal(eligibleCalls,7);
    eligibleCalls=0;
    const replayed=f.service.startArenaLobby('p1',expected,seq,T+52,eligible);
    assert.equal(replayed.matchId,started.matchId);
    assert.equal(eligibleCalls,0);
    assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
});

describe('legacy arena result fallback', () => {
  for (const kind of ['casual','ffa','ranked'] as const) {
    it(`waits six seconds and settles legacy ${kind} GG exactly once after a cold restart`, () => {
      const f = fixture();
      const ready = () => true;
      const vitals = {health:20,maxHealth:20,hunger:20,saturation:20};
      let start = T + 100;
      if (kind === 'casual') {
        f.service.joinCasualArena('a','1v1',vitals,1,start,ready);
        f.service.joinCasualArena('b','1v1',vitals,1,start+1,ready);
      } else if (kind === 'ffa') {
        f.service.joinFfaPractice('a',vitals,1,start,ready);
        f.service.joinFfaPractice('b',vitals,1,start+1,ready);
        start += 60100;
        f.service.advanceArenaQueue(start,ready);
      } else {
        f.service.joinArena('a','1v1',10,1,start,ready);
        f.service.joinArena('b','1v1',10,1,start+1,ready);
      }
      const legacyMatch = persistLegacyMatch(f.gateway,f.service.matches()[0],start+1);
      const active = startCombat(startStaging(legacyMatch,start+1),start+30001);
      const finishedAt = start + 30002;
      const match = recordKnockout(active,'b',finishedAt);
      f.service.saveArenaOutcome(match,finishedAt);
      const holds = f.engine.getLedger().publicHolds;
      holds.delete(`arena:pending_result:${match.matchId}`);
      // The ranked fallback can use held stakes even in a save without a reservation.
      if (kind === 'ranked') holds.delete('arena:reservation');
      f.engine.commit();

      const cold = new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
      assert.equal(cold.initialize().ok,true);
      const restored = new CombatServices(new FinancialGateway(cold));
      const holdKey = `arena:match:${match.matchId}`;
      assert.equal(restored.matches().length,1);
      restored.settleSavedArenaOutcomes(finishedAt+5999);
      assert.equal(cold.getLedger().publicHolds.get(holdKey)?.status,'HELD');
      restored.settleSavedArenaOutcomes(finishedAt+6000);
      assert.equal(cold.getLedger().publicHolds.get(holdKey)?.status,'SETTLED');
      const generation = cold.getLedger().generation;
      restored.settleSavedArenaOutcomes(finishedAt+6001);
      assert.equal(cold.getLedger().generation,generation);
      assert.equal(cold.getDiagnostics().invariantHolds,true);
    });
  }
});
