import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {CombatServices} from '../../src/core/combat_services.js';
import {cancelMatch,startStaging,startCombat,beginProtectedCountdown,recordKnockout,PROTECTED_COUNTDOWN_MS,type ColosseumMatch} from '../../src/core/colosseum_engine.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from './mock_ports.js';
const T=1793500000000,VITALS={health:13,maxHealth:20,hunger:15,saturation:4};
function beginActive<T>(service:CombatServices<T>,match:ColosseumMatch,stagingAt:number):ColosseumMatch {
  const roster=match.participants.map(p=>p.playerId);
  for(const account of roster)service.markReadyArenaArmAttempt(match.matchId,account,stagingAt);
  if(match.kind==='CASUAL'||match.kind==='FFA')service.preparePracticeTransport(match.matchId,roster,stagingAt);
  service.activateArenaAdmission(match.matchId,stagingAt);
  const staged=beginProtectedCountdown(startStaging(match,stagingAt),stagingAt);
  const active=startCombat(staged,stagingAt+PROTECTED_COUNTDOWN_MS);
  if(match.kind==='CASUAL'||match.kind==='FFA')service.savePracticeState(active,active.combatStartedAt!);
  return active;
}
function fixture(){
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort(),engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
  for(const id of ['a','b','c','d','e','f','g','h','i','j']){inventory.getOrCreateInventory(id).diamonds=100;assert.equal(engine.deposit(id,100).ok,true);}
  const gateway=new FinancialGateway(engine),service=new CombatServices(gateway,2),seq=(id:string)=>gateway.nextSequence(`arena:${id}`);
  const ranked=(id:string,now=T)=>service.joinArena(id,'1v1',10,seq(id),now,()=>true);
  const casual=(id:string,now=T)=>service.joinCasualArena(id,'1v1',VITALS,seq(id),now,()=>true);
  const ffa=(id:string,now=T)=>service.joinFfaPractice(id,VITALS,seq(id),now,()=>true);
  const cleanup=(id:string,now=T+100)=>{const match=gateway.read<any>(`arena:match:${id}`);for(const p of match.participants)service.acknowledgeArenaSpawnCleanup(id,p.playerId,now);};
  return {storage,inventory,escrow,engine,gateway,service,ranked,casual,ffa,cleanup,seq};
}
test('an ineligible entrant never starts a full lobby; its timer end refunds every stake exactly',()=>{
  const f=fixture(),eligible=(id:string)=>id!=='a';
  assert.equal(f.service.joinArena('a','1v1',10,f.seq('a'),T,()=>true).queued,true);
  assert.throws(()=>f.service.joinCasualArena('b','1v1',VITALS,f.seq('b'),T+1,()=>true),/Another match is open/);
  assert.equal(f.service.joinArena('c','1v1',10,f.seq('c'),T+2,eligible).queued,true,'a full lobby with an ineligible entrant waits');
  assert.equal(f.service.matches().length,0);assert.equal(f.service.advanceArenaQueue(T+3,eligible),undefined);
  assert.equal(f.engine.getAccount('a')!.coins,990);assert.equal(f.engine.getAccount('c')!.coins,990);
  assert.equal(f.service.advanceArenaQueue(T+60000,eligible),undefined);
  assert.equal(f.engine.getAccount('a')!.coins,1000);assert.equal(f.engine.getAccount('c')!.coins,1000);
  assert.equal(f.service.arenaLobby(T+60000),undefined);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('a busy arena blocks hosting until every first-match cleanup is acknowledged, then anyone can host',()=>{
  const f=fixture();f.ranked('a');const first=f.ranked('b').matchId!;
  assert.equal(f.service.arenaBusy(),true);assert.throws(()=>f.casual('c',T+1),/Match in progress/);
  for(const account of ['a','b'])f.service.markReadyArenaArmAttempt(first,account,T+2);
  f.service.settleArena(cancelMatch(f.service.matches()[0],'Test interrupted staging',T+4),T+4);
  assert.throws(()=>f.casual('c',T+5),/Match in progress/);f.service.acknowledgeArenaSpawnCleanup(first,'a',T+6);
  assert.throws(()=>f.casual('c',T+7),/Match in progress/);f.service.acknowledgeArenaSpawnCleanup(first,'b',T+8);
  assert.equal(f.service.arenaBusy(),false);assert.equal(f.casual('c',T+9).queued,true);const next=f.casual('d',T+10).matchId!;assert.ok(next);
  assert.equal(f.service.matches()[0].kind,'CASUAL');assert.equal(f.service.matches()[0].stakeTier,null);
  assert.equal(f.engine.getAccount('a')!.coins,1000);assert.equal(f.engine.getAccount('c')!.coins,1000);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('restart mid-lobby resumes the saved wall-clock timer; expiry during downtime refunds on the first tick',()=>{
  for(const resumeBeforeExpiry of [true,false]){
    const f=fixture();f.ranked('a');
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const gateway=new FinancialGateway(cold),restored=new CombatServices(gateway,2);
    const lobby=restored.arenaLobby(T+20000)!;assert.deepEqual([lobby.mode,lobby.stake,lobby.host,lobby.joined,lobby.secondsLeft],['1v1',10,'a',['a'],40]);
    assert.equal(cold.getAccount('a')!.coins,990,'the stake stays escrowed across the restart');
    if(resumeBeforeExpiry){
      const id=restored.joinArena('b','1v1',10,gateway.nextSequence('arena:b'),T+30000,()=>true).matchId!;assert.ok(id);
      assert.equal(restored.matches()[0].participants.length,2);assert.equal(restored.arenaLobby(T+30000),undefined);
    }else{
      assert.equal(restored.advanceArenaQueue(T+90000,()=>true),undefined);
      assert.equal(cold.getAccount('a')!.coins,1000);assert.equal(restored.arenaLobby(T+90000),undefined);
      assert.equal(restored.joinCasualArena('a','2v2',VITALS,gateway.nextSequence('arena:a'),T+90001,()=>true).queued,true,'the same host can host again');
    }
    assert.equal(cold.getDiagnostics().invariantHolds,true);
  }
});
test('FFA lobby starts immediately at eight; a ninth entrant sees the match in progress; nobody is charged',()=>{
  const f=fixture();assert.equal(f.ffa('a').queued,true);
  for(const [index,id] of ['b','c','d','e','f','g'].entries())assert.equal(f.ffa(id,T+1+index).queued,true);
  assert.equal(f.service.matches().length,0,'seven entrants do not start before the timer');
  const matchId=f.ffa('h',T+10).matchId!;assert.ok(matchId);
  const round=f.service.matches()[0];assert.equal(round.kind,'FFA');assert.equal(round.participants.length,8);assert.equal(f.gateway.engine.getLedger().publicHolds.get(`arena:match:${matchId}`)!.coins,0);
  assert.throws(()=>f.ffa('a',T+11),/already admitted/);assert.throws(()=>f.ffa('i',T+11),/Match in progress/);
  for(const id of ['a','b','c','d','e','f','g','h','i'])assert.equal(f.engine.getAccount(id)!.coins,1000);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('FFA timer end starts with two or more and cancels a lone host; the started round keeps native staging and activation',()=>{
  const alone=fixture();alone.ffa('a');assert.equal(alone.service.advanceArenaQueue(T+59999,()=>true),undefined);assert.ok(alone.service.arenaLobby(T+59999));
  assert.equal(alone.service.advanceArenaQueue(T+60000,()=>true),undefined);assert.equal(alone.service.arenaLobby(T+60000),undefined);assert.equal(alone.service.matches().length,0);
  assert.equal(alone.ffa('a',T+60001).queued,true,'the lone host can host again');
  const f=fixture();f.ffa('a');f.ffa('b',T+1);f.ffa('c',T+2);
  const id=f.service.advanceArenaQueue(T+60000,()=>true)!;assert.ok(id);
  const match=f.service.matches()[0];
  const roster=match.participants.map(p=>p.playerId);
  assert.deepEqual(roster,['a','b','c']);assert.equal(match.readyProtocol,1);assert.equal(match.admissionClosesAt,undefined);
  for(const account of roster)assert.equal(f.service.isArenaAdmitted(account),false);
  f.service.refreshPracticeEntry('c',{...VITALS,health:9,hunger:12},T+60001);
  assert.equal(f.gateway.read<any>('arena:entry:c').health,9);
  f.service.preparePracticeTransport(id,roster,T+60002);
  const staged=startStaging(match,T+60002);
  f.service.savePracticeState(staged,T+60002);
  f.service.activateArenaAdmission(id,T+60003);
  for(const account of roster)assert.equal(f.service.isArenaAdmitted(account),true);
  const countdown=beginProtectedCountdown(staged,T+60003);
  assert.throws(()=>startCombat(countdown,T+90002),/full protected countdown/);
  const active=startCombat(countdown,T+90003);
  f.service.savePracticeState(active,T+90003);
  assert.equal(f.service.matches()[0].combatStartedAt,T+90003);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('dead participant recovery keeps the arena busy after result and cleanup, until its real next-life record exists',()=>{
  const f=fixture();f.ranked('a');const first=f.ranked('b').matchId!,match=beginActive(f.service,f.service.matches()[0],T+1);
  const defeatedAt=match.combatStartedAt!+1;
  f.service.recordArenaDeath('b',defeatedAt);const result=recordKnockout(match,'b',defeatedAt);
  f.service.settleArena(result,defeatedAt+6000);f.cleanup(first,defeatedAt+6001);
  assert.throws(()=>f.casual('c',defeatedAt+6002),/Match in progress/);
  assert.equal(f.gateway.read<any>('arena:reservation').matchId,first);
  f.service.beginLife('b',true,defeatedAt+6003);assert.equal(f.gateway.read('arena:reservation'),undefined);
  f.casual('c',defeatedAt+6004);assert.ok(f.casual('d',defeatedAt+6005).matchId);
});
test('1v1 and 2v2 lobbies that do not fill refund the host and every joiner exactly; ranked stakes must match',()=>{
  const f=fixture();
  f.service.joinArena('a','2v2',25,f.seq('a'),T,()=>true);f.service.joinArena('b','2v2',25,f.seq('b'),T+1,()=>true);
  assert.throws(()=>f.service.joinArena('c','2v2',10,f.seq('c'),T+2,()=>true),/Another match is open/,'a different stake cannot join');
  assert.throws(()=>f.service.joinArena('c','1v1',25,f.seq('c'),T+2,()=>true),/Another match is open/,'a different format cannot join');
  f.service.joinArena('c','2v2',25,f.seq('c'),T+3,()=>true);
  const view=f.service.arenaLobby(T+30000)!;assert.deepEqual([view.kind,view.mode,view.stake,view.host,view.joined.length,view.needed,view.secondsLeft],['RANKED','2v2',25,'a',3,4,30]);
  for(const id of ['a','b','c'])assert.equal(f.engine.getAccount(id)!.coins,975);
  assert.equal(f.service.advanceArenaQueue(T+60000,()=>true),undefined);
  for(const id of ['a','b','c'])assert.equal(f.engine.getAccount(id)!.coins,1000);
  assert.equal(f.gateway.engine.getLedger().publicHolds.has('arena:queue:a'),false);assert.equal(f.service.arenaLobby(T+60000),undefined);
  assert.equal(f.service.joinArena('a','1v1',5,f.seq('a'),T+60001,()=>true).queued,true,'the host may open a different lobby at once');
  assert.ok(f.service.joinArena('d','1v1',5,f.seq('d'),T+60002,()=>true).matchId,'a full 1v1 starts immediately');
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('the last entrant leaving closes the lobby with a full refund; a disconnect or death does the same',()=>{
  const g=fixture();g.service.joinArena('a','2v2',10,g.seq('a'),T,()=>true);g.service.joinArena('b','2v2',10,g.seq('b'),T+1,()=>true);
  g.service.cancelQueue('b',T+2);assert.equal(g.engine.getAccount('b')!.coins,1000);assert.ok(g.service.arenaLobby(T+2),'the host keeps the lobby open');
  g.service.cancelQueue('a',T+3);assert.equal(g.engine.getAccount('a')!.coins,1000);assert.equal(g.service.arenaLobby(T+3),undefined);
  assert.equal(g.casual('c',T+4).queued,true,'anyone can host again');
  assert.equal(g.engine.getDiagnostics().invariantHolds,true);
});
test('free casual settlement never changes rated stats or balances and capacity/life gates reject unsafe admission',()=>{
  const f=fixture();f.casual('a');assert.ok(f.casual('b').matchId);
  const match=beginActive(f.service,f.service.matches()[0],T+1),defeatedAt=match.combatStartedAt!+1;
  f.service.recordArenaDeath('b',defeatedAt);f.service.settleArena(recordKnockout(match,'b',defeatedAt),defeatedAt+6000);
  for(const account of ['a','b']){assert.equal(f.engine.getAccount(account)!.coins,1000);assert.equal(f.service.profile(account).elo,1000);assert.equal(f.service.profile(account).arenaWins,0);assert.equal(f.service.profile(account).arenaLosses,0);}
  assert.throws(()=>f.service.joinCasualArena('c','1v1',{...VITALS,health:0},f.seq('c'),defeatedAt+6001,()=>true),/valid native/);
  assert.throws(()=>f.service.joinFfaPractice('c',VITALS,f.seq('c'),defeatedAt+6001,()=>false),/current arena or combat obligations are unresolved/);
  assert.equal(f.service.arenaLobby(defeatedAt+6001),undefined);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('an interrupted ACTIVE practice round cancels without a winner and preserves verified safe returns across cold load',()=>{
  const f=fixture();f.casual('a');assert.ok(f.casual('b').matchId);
  const active=beginActive(f.service,f.service.matches()[0],T+1),cancelledAt=active.combatStartedAt!+1;
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const restored=new CombatServices(new FinancialGateway(cold),2);
  restored.settleArena(cancelMatch(restored.matches()[0],'Server restart before committed result',cancelledAt),cancelledAt);
  assert.equal(restored.matches().length,0);assert.equal(restored.pendingPracticeReturns().length,2);assert.equal(restored.pendingArenaSpawnCleanup().length,2);
  for(const account of ['a','b']){assert.equal(cold.getAccount(account)!.coins,1000);assert.equal(restored.profile(account).arenaDraws,0);assert.equal(restored.gateway.read<any>(`combat:life:${account}`).dead,false);}
  assert.equal(cold.getDiagnostics().invariantHolds,true);
});
test('a cancelled queue reservation never teleports or heals a waiting player; only a durable native transport intent owns a return',()=>{
  for(const transported of [false,true]){
    const f=fixture();f.casual('a');const id=f.casual('b').matchId!;
    if(transported){f.service.refreshPracticeEntry('a',{...VITALS,health:7},T+1);f.service.preparePracticeTransport(id,['a'],T+1);}
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const service=new CombatServices(new FinancialGateway(cold),2);service.settleArena(cancelMatch(service.matches()[0],'Interrupted before native admission',T+2),T+2);
    const returns=service.pendingPracticeReturns();assert.equal(returns.length,transported?1:0);
    if(transported){assert.equal(returns[0].accountId,'a');assert.equal(returns[0].health,7);}
    assert.equal(service.isArenaAdmitted('b'),false);assert.equal(cold.getAccount('a')!.coins,1000);assert.equal(cold.getDiagnostics().invariantHolds,true);
  }
});
test('an actual death while waiting cancels the old consent, refunds its stake after capture and requires a fresh queue request',()=>{
  const f=fixture();f.service.beginLife('a',false,T);f.ranked('a');assert.equal(f.engine.getAccount('a')!.coins,990);
  f.service.pendingDeath({victim:'a',lifeSequence:1,now:T+1,wilderness:true,serverVerified:true});
  assert.equal(f.engine.getAccount('a')!.coins,990,'A native capture cannot pay a queued refund before the cutoff barrier');
  f.service.resolvePendingDeaths();assert.equal(f.engine.getAccount('a')!.coins,1000);assert.equal(f.ranked('b',T+2).queued,true);
  f.service.beginLife('a',true,T+3);assert.ok(f.ranked('a',T+4).matchId);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('voluntary casual exit publishes inactive participation and a protected saved return without issuing death or forfeiting a teammate',()=>{
  const f=fixture();for(const account of ['a','b','c','d'])f.service.joinCasualArena(account,'2v2',VITALS,f.seq(account),T,()=>true);
  const match=beginActive(f.service,f.service.matches()[0],T+1),exitedAt=match.combatStartedAt!+1;
  const updated=f.service.withdrawPractice('a',1,exitedAt);assert.equal(updated.state,'ACTIVE');assert.equal(updated.participants[0].isWithdrawn,true);assert.equal(updated.participants[1].isEliminated,false);
  assert.equal(f.service.isPracticeReturnPending('a'),true);assert.equal(f.service.isArenaAdmitted('a'),true,'Pending return must stay protected');
  assert.equal(f.gateway.read<any>('combat:life:a').dead,false);assert.equal(f.service.pendingPracticeReturns()[0].health,13);
  assert.throws(()=>f.service.acknowledgePracticeReturn('a',match.matchId,1,exitedAt+1,()=>{throw Error('teleport unverified');}),/unverified/);
  assert.equal(f.service.isPracticeReturnPending('a'),true);f.service.acknowledgePracticeReturn('a',match.matchId,1,exitedAt+2,()=>{});
  assert.equal(f.service.isArenaAdmitted('a'),false);assert.equal(f.service.isPracticeReturnPending('a'),false);
  assert.throws(()=>f.casual('a',exitedAt+3),/already admitted/);assert.throws(()=>f.service.withdrawPractice('a',2,exitedAt+3),/changed|inactive/);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
