import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {CombatServices} from '../../src/core/combat_services.js';
import {cancelMatch,startStaging,startCombat,recordKnockout} from '../../src/core/colosseum_engine.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from './mock_ports.js';
const T=1793500000000,VITALS={health:13,maxHealth:20,hunger:15,saturation:4};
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
test('an ineligible ranked entrant stays queued while eligible casual players match',()=>{
  const f=fixture();
  assert.equal(f.ranked('a').queued,true);
  const eligible=(id:string)=>id!=='a';
  const join=(id:string,now:number)=>f.service.joinCasualArena(id,'1v1',VITALS,f.seq(id),now,eligible);
  assert.equal(join('b',T+1).queued,true);
  assert.ok(join('c',T+2).matchId);
  assert.deepEqual(f.service.matches()[0].participants.map(p=>p.playerId),['b','c']);
  const queue=f.gateway.read<{entries:Array<{accountId:string}>}>('arena:queue')!;
  assert.deepEqual(queue.entries.map(entry=>entry.accountId),['a']);
  assert.equal(f.engine.getAccount('a')!.coins,990);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('one persisted pit reservation blocks a second ready group until every first-match cleanup is acknowledged',()=>{
  const f=fixture();f.ranked('a');const first=f.ranked('b').matchId!;f.casual('c',T+1);assert.equal(f.casual('d',T+2).queued,true);
  assert.equal(f.service.matches().length,1);assert.equal(f.service.advanceArenaQueue(T+3,()=>true),undefined);
  f.service.settleArena(cancelMatch(f.service.matches()[0],'Test interrupted staging',T+4),T+4);
  assert.equal(f.service.advanceArenaQueue(T+5,()=>true),undefined);f.service.acknowledgeArenaSpawnCleanup(first,'a',T+6);
  assert.equal(f.service.advanceArenaQueue(T+7,()=>true),undefined);f.service.acknowledgeArenaSpawnCleanup(first,'b',T+8);
  const next=f.service.advanceArenaQueue(T+9,()=>true)!;assert.ok(next);assert.equal(f.service.matches()[0].kind,'CASUAL');assert.equal(f.service.matches()[0].stakeTier,null);
  assert.equal(f.engine.getAccount('a')!.coins,1000);assert.equal(f.engine.getAccount('c')!.coins,1000);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('ready group order spans modes and a cold load retains the reserved pit, pending stakes and free-entry snapshots',()=>{
  const f=fixture();f.ranked('a');const first=f.ranked('b').matchId!;
  f.casual('c',T+1);f.casual('d',T+2);f.ranked('e',T+3);f.ranked('f',T+4);
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const gateway=new FinancialGateway(cold),restored=new CombatServices(gateway,2);assert.equal(gateway.read<any>('arena:reservation').matchId,first);assert.equal(restored.advanceArenaQueue(T+5,()=>true),undefined);
  restored.settleArena(cancelMatch(restored.matches()[0],'Restart cancellation',T+6),T+6);for(const id of ['a','b'])restored.acknowledgeArenaSpawnCleanup(first,id,T+7);
  const next=restored.advanceArenaQueue(T+8,()=>true)!;assert.deepEqual(restored.matches()[0].participants.map(p=>p.playerId),['c','d']);
  assert.equal(gateway.read<any>('arena:entry:c').health,13);assert.equal(cold.getAccount('e')!.coins,990);
  restored.preparePracticeTransport(next,['c','d'],T+9);
  restored.settleArena(cancelMatch(restored.matches()[0],'Next test',T+9),T+9);for(const id of ['c','d'])restored.acknowledgeArenaSpawnCleanup(next,id,T+10);
  assert.equal(restored.advanceArenaQueue(T+10,()=>true),undefined,'A free settlement still holds its safe-return obligations');
  for(const pending of restored.pendingPracticeReturns())restored.acknowledgePracticeReturn(pending.accountId,pending.matchId,pending.lifeSequence,T+10,()=>{});
  assert.ok(restored.advanceArenaQueue(T+11,()=>true));assert.deepEqual(restored.matches()[0].participants.map(p=>p.playerId),['e','f']);
});
test('FFA joins the reserved30second round up to8without any debit and locks out late or repeated participants',()=>{
  const f=fixture();assert.equal(f.ffa('a').queued,true);const matchId=f.ffa('b',T+1).matchId!;
  for(const [index,id] of ['c','d','e','f','g','h'].entries())assert.equal(f.ffa(id,T+2+index).matchId,matchId);
  const round=f.service.matches()[0];assert.equal(round.kind,'FFA');assert.equal(round.participants.length,8);assert.equal(f.gateway.engine.getLedger().publicHolds.get(`arena:match:${matchId}`)!.coins,0);
  assert.throws(()=>f.ffa('a',T+10),/already admitted/);assert.equal(f.ffa('i',T+11).queued,true);
  for(const id of ['a','b','c','d','e','f','g','h','i'])assert.equal(f.engine.getAccount(id)!.coins,1000);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('FFA additions retain the staging phase and activate only their own native-ready reservation',()=>{
  const f=fixture();f.ffa('a');const id=f.ffa('b',T+1).matchId!;
  f.service.savePracticeState(startStaging(f.service.matches()[0],T+2),T+2);
  f.service.activateArenaAdmission(id,T+3,['a']);assert.equal(f.service.isArenaAdmitted('a'),true);assert.equal(f.service.isArenaAdmitted('b'),false);
  assert.equal(f.ffa('c',T+4).matchId,id);const match=f.service.matches()[0];assert.equal(match.state,'STAGING');assert.equal(match.participants.length,3);
  f.service.refreshPracticeEntry('c',{...VITALS,health:9,hunger:12},T+5);assert.equal(f.gateway.read<any>('arena:entry:c').health,9);
  f.service.activateArenaAdmission(id,T+6,['c']);assert.equal(f.service.isArenaAdmitted('c'),true);assert.equal(f.service.isArenaAdmitted('b'),false);
  assert.throws(()=>f.service.refreshPracticeEntry('c',VITALS,T+7),/before native admission/);
  assert.throws(()=>f.service.activateArenaAdmission(id,T+7,['unknown']),/current FFA/);
  assert.equal(f.ffa('d',match.admissionClosesAt!).queued,true,'The exact deadline locks the original roster');
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('dead participant recovery keeps the pit reserved after result and cleanup, until its real next-life record exists',()=>{
  const f=fixture();f.ranked('a');const first=f.ranked('b').matchId!,match=f.service.matches()[0];f.service.activateArenaAdmission(first,T+1);
  f.service.recordArenaDeath('b',T+2);const result=recordKnockout(startCombat(startStaging(match,T+1),T+2),'b',T+3);
  f.service.settleArena(result,T+6003);f.cleanup(first,T+6004);f.casual('c',T+6005);f.casual('d',T+6006);
  assert.equal(f.service.advanceArenaQueue(T+6007,()=>true),undefined);assert.equal(f.gateway.read<any>('arena:reservation').matchId,first);
  f.service.beginLife('b',true,T+6008);assert.equal(f.gateway.read('arena:reservation'),undefined);assert.ok(f.service.advanceArenaQueue(T+6009,()=>true));
});
test('free casual settlement never changes rated stats or balances and capacity/life gates reject unsafe admission',()=>{
  const f=fixture();f.casual('a');const id=f.casual('b').matchId!,match=f.service.matches()[0];f.service.activateArenaAdmission(id,T+1);
  f.service.recordArenaDeath('b',T+2);f.service.settleArena(recordKnockout(startCombat(startStaging(match,T+1),T+2),'b',T+3),T+6003);
  for(const account of ['a','b']){assert.equal(f.engine.getAccount(account)!.coins,1000);assert.equal(f.service.profile(account).elo,1000);assert.equal(f.service.profile(account).arenaWins,0);assert.equal(f.service.profile(account).arenaLosses,0);}
  assert.throws(()=>f.service.joinCasualArena('c','1v1',{...VITALS,health:0},f.seq('c'),T+6004,()=>true),/valid native/);
  assert.throws(()=>f.service.joinFfaPractice('c',VITALS,f.seq('c'),T+6004,()=>false),/entrance consent/);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('an interrupted ACTIVE practice round cancels without a winner and preserves verified safe returns across cold load',()=>{
  const f=fixture();f.casual('a');const id=f.casual('b').matchId!,active=startCombat(startStaging(f.service.matches()[0],T+1),T+2);
  f.service.savePracticeState(active,T+2);f.service.activateArenaAdmission(id,T+2);
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const restored=new CombatServices(new FinancialGateway(cold),2);restored.settleArena(cancelMatch(restored.matches()[0],'Server restart before committed result',T+3),T+3);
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
  const match=f.service.matches()[0];f.service.activateArenaAdmission(match.matchId,T+1);
  const updated=f.service.withdrawPractice('a',1,T+2);assert.equal(updated.state,'QUEUED');assert.equal(updated.participants[0].isWithdrawn,true);assert.equal(updated.participants[1].isEliminated,false);
  assert.equal(f.service.isPracticeReturnPending('a'),true);assert.equal(f.service.isArenaAdmitted('a'),true,'Pending return must stay protected');
  assert.equal(f.gateway.read<any>('combat:life:a').dead,false);assert.equal(f.service.pendingPracticeReturns()[0].health,13);
  assert.throws(()=>f.service.acknowledgePracticeReturn('a',match.matchId,1,T+3,()=>{throw Error('teleport unverified');}),/unverified/);
  assert.equal(f.service.isPracticeReturnPending('a'),true);f.service.acknowledgePracticeReturn('a',match.matchId,1,T+4,()=>{});
  assert.equal(f.service.isArenaAdmitted('a'),false);assert.equal(f.service.isPracticeReturnPending('a'),false);
  assert.throws(()=>f.casual('a',T+5),/already admitted/);assert.throws(()=>f.service.withdrawPractice('a',2,T+5),/changed|inactive/);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
