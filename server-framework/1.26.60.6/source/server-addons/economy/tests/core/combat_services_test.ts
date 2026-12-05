import { describe,it } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyEngine } from '../../src/core/engine.js';
import { FinancialGateway,ROYAL_FREE_HOLD } from '../../src/core/financial_gateway.js';
import { CombatServices } from '../../src/core/combat_services.js';
import { createMatch,startStaging,startCombat,recordKnockout,recordDisconnect,settleMatch,checkTimeout,cancelMatch } from '../../src/core/colosseum_engine.js';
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
describe('Shared-root arena, bounty, wilderness progress and rewards',()=>{
  it('an arena death reserves its life receipt so the next wilderness death can settle without a sequence gap',()=>{
    const f=fixture();f.service.joinArena('a','1v1',10,1,T,()=>true);f.service.joinArena('b','1v1',10,1,T,()=>true);
    const reserved=f.service.matches()[0];f.service.activateArenaAdmission(reserved.matchId,T+1);
    f.service.recordArenaDeath('b',T+2);f.service.recordArenaDeath('b',T+2);
    assert.equal(f.service.profile('a').streak.slayerKillsTotal,0);
    const result=recordKnockout(startCombat(startStaging(reserved,T+1),T+2),'b',T+3);f.service.settleArena(result,T+6003);
    assert.equal(f.service.beginLife('b',true,T+6004),2);
    f.service.postBounty('poster','b',10,1,T+6005);f.service.acceptHunt('a','b',1,T+6006);
    f.service.pendingDeath({victim:'b',killer:'a',lifeSequence:2,now:T+6007,wilderness:true,serverVerified:true});
    f.service.resolvePendingDeaths();assert.equal(f.service.profile('a').streak.slayerKillsTotal,1);
    assert.equal(f.gateway.read('combat:pending_death:b'),undefined);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('a saved arena winner survives a restart and pays exactly once rather than becoming a cancellation refund',()=>{
    const f=fixture();f.service.joinArena('a','1v1',10,1,T,()=>true);f.service.joinArena('b','1v1',10,1,T,()=>true);
    const reserved=f.service.matches()[0];
    const outcome=recordKnockout(startCombat(startStaging(reserved,T+1),T+2),'b',T+3);
    f.service.saveArenaOutcome(outcome,T+3);f.service.saveArenaOutcome(outcome,T+4);
    assert.equal(f.service.matches()[0].state,'GG');assert.equal(f.engine.getAccount('a')!.coins,990);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const restored=new CombatServices(new FinancialGateway(cold));
    assert.throws(()=>restored.settleArena(cancelMatch(reserved,'Restart',T+4),T+4),/cannot be replaced/);
    restored.settleSavedArenaOutcomes(T+6002);assert.equal(cold.getAccount('a')!.coins,990);
    restored.settleSavedArenaOutcomes(T+6003);assert.equal(cold.getAccount('a')!.coins,1008);assert.equal(cold.getAccount('b')!.coins,990);
    restored.settleSavedArenaOutcomes(T+6004);assert.equal(cold.getAccount('a')!.coins,1008);
    assert.equal(restored.profile('a').arenaWins,1);assert.equal(restored.profile('b').arenaLosses,1);
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('persists a four-player final result beyond the replay-body limit and pays each teammate once after restart',()=>{
    const f=fixture();for(const id of ['a','b','c','d'])f.service.joinArena(id,'2v2',10,1,T,()=>true);
    const reserved=f.service.matches()[0],active=startCombat(startStaging(reserved,T+1),T+2);
    const result=recordKnockout(recordKnockout(active,'a',T+3),'b',T+4);
    assert.ok(JSON.stringify({outcome:result}).length>512,'Regression fixture must exceed the replay limit');
    f.service.saveArenaOutcome(result,T+4);f.service.saveArenaOutcome(result,T+5);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const service=new CombatServices(new FinancialGateway(cold));
    assert.equal(service.matches()[0].outcome,'team_b');
    service.settleSavedArenaOutcomes(T+6004);service.settleSavedArenaOutcomes(T+6005);
    for(const id of ['a','b'])assert.equal(cold.getAccount(id)!.coins,990);
    for(const id of ['c','d']){assert.equal(cold.getAccount(id)!.coins,1008);assert.equal(service.profile(id).arenaWins,1);}
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('saved arena results reject roster changes and conflicting winners before publishing',()=>{
    const f=fixture();f.service.joinArena('a','1v1',10,1,T,()=>true);f.service.joinArena('b','1v1',10,1,T,()=>true);
    const active=startCombat(startStaging(f.service.matches()[0],T+1),T+2),result=recordKnockout(active,'b',T+3);
    assert.throws(()=>f.service.saveArenaOutcome({...result,participants:result.participants.map(p=>({...p,team:p.team==='team_a'?'team_b':'team_a'}))},T+3),/roster/);
    f.service.saveArenaOutcome(result,T+3);
    assert.throws(()=>f.service.saveArenaOutcome(recordKnockout(active,'a',T+3),T+3),/different arena result/);
    assert.equal(f.engine.getAccount('a')!.coins,990);
  });
  it('refunded preparation retains durable spawn cleanup across restart until an acknowledgement, without rated results',()=>{
    const f=fixture();f.service.joinArena('a','1v1',10,1,T,()=>true);f.service.joinArena('b','1v1',10,1,T,()=>true);
    const match=f.service.matches()[0];f.service.settleArena(cancelMatch(match,'Missing acceptance',T+180000),T+180000);
    const expected=['a','b'].map(accountId=>({matchId:match.matchId,accountId}));
    assert.deepEqual(f.service.pendingArenaSpawnCleanup(),expected);
    assert.equal(f.engine.getAccount('a')!.coins,1000);assert.equal(f.service.profile('a').arenaDraws,0);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const restored=new CombatServices(new FinancialGateway(cold));assert.deepEqual(restored.pendingArenaSpawnCleanup(),expected);
    restored.acknowledgeArenaSpawnCleanup(match.matchId,'a',T+180001);restored.acknowledgeArenaSpawnCleanup(match.matchId,'a',T+180002);
    assert.deepEqual(restored.pendingArenaSpawnCleanup(),expected.slice(1));assert.equal(cold.getAccount('a')!.coins,1000);
    assert.equal(cold.getDiagnostics().invariantHolds,true);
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
    f.service.activateArenaAdmission(f.service.matches()[0].matchId,T+2);
    f.service.recordArenaDeath('b',T+3);f.service.recordArenaDeath('b',T+3);
    let match=f.service.matches()[0];match=startCombat(startStaging(match,T+1),T+2);match=recordKnockout(match,'b',T+3);
    f.service.settleArena(settleMatch(match,T+6003),T+6003);
    assert.equal(f.service.isArenaAdmitted('a'),false);assert.equal(f.service.isArenaAdmitted('b'),true);
    assert.deepEqual(f.service.profile('b').streak,before);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const restored=new CombatServices(new FinancialGateway(cold));assert.equal(restored.isArenaAdmitted('b'),true);
    assert.equal(restored.beginLife('b',true,T+7000),2);assert.equal(restored.isArenaAdmitted('b'),false);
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
    let match=startCombat(startStaging(f.service.matches()[0],T+1),T+2);
    match=recordKnockout(match,'a',T+3);
    match=recordDisconnect(match,'a',T+3);
    match=recordKnockout(match,'c',T+4);
    match=settleMatch(recordKnockout(match,'d',T+5),T+6005);
    for(const now of [T+6005,T+7000]){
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
    match=startCombat(startStaging(match,T+1),T+2);match=recordDisconnect(match,'a',T+3);
    match=recordKnockout(match,'c',T+4);match=recordKnockout(match,'d',T+5);match=settleMatch(match,T+6005);
    f.service.settleArena(match,T+6005);
    assert.equal(f.engine.getAccount('a')!.coins,995);assert.equal(f.engine.getAccount('b')!.coins,1013);
    assert.equal(f.service.profile('a').elo,1000);assert.equal(f.service.profile('b').elo,1016);
    assert.equal(f.service.profile('c').elo,984);assert.equal(f.engine.getLedger().monetary.lotteryPotCoins,2);
    const before=f.engine.getAccount('b')!.coins;f.service.settleArena(match,T+7000);assert.equal(f.engine.getAccount('b')!.coins,before);
    assert.equal(f.service.profile('b').streak.currentStreak,0);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('arena settlement preserves both winner and loser wilderness streaks and Phoenix charges across restart',()=>{
    const f=fixture();
    f.gateway.transact({issuer:'arena_streak_fixture',sequence:1,body:{},now:T},draft=>{
      for(const owner of ['a','b']){const p=f.service.profile(owner);p.streak={...p.streak,currentStreak:7,killStreakBest:9,slayerKillsTotal:12,phoenixAvailable:true,phoenixConsumedThisStreak:false};draft.state(`combat:profile:${owner}`,p);}return {seeded:true};
    });
    const before=['a','b'].map(owner=>f.service.profile(owner).streak);
    f.service.joinArena('a','1v1',5,1,T,()=>true);f.service.joinArena('b','1v1',5,1,T,()=>true);
    let m=f.service.matches()[0];m=startCombat(startStaging(m,T+1),T+2);m=recordKnockout(m,'b',T+3);m=settleMatch(m,T+6003);f.service.settleArena(m,T+6003);
    for(const [i,owner] of ['a','b'].entries())assert.deepEqual(f.service.profile(owner).streak,before[i]);
    assert.equal([...f.engine.getLedger().publicHolds.keys()].some(key=>key.startsWith('combat:queued_effect:')),false);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);const service=new CombatServices(new FinancialGateway(cold));
    for(const [i,owner] of ['a','b'].entries())assert.deepEqual(service.profile(owner).streak,before[i]);
  });
  it('timeout refunds original stakes without a fee, preserves offline losing Elo rules and survives restart',()=>{
    const f=fixture();f.service.joinArena('a','1v1',25,1,T,()=>true);f.service.joinArena('b','1v1',25,1,T,()=>true);
    let match=f.service.matches()[0];match=startCombat(startStaging(match,T+1),T+2);match=checkTimeout(match,T+300003);
    f.service.settleArena(match,T+306003);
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
});
