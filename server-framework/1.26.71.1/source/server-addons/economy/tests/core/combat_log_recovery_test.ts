import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {CombatServices} from '../../src/core/combat_services.js';
import {CombatLogRecovery,type CombatLogDeparture} from '../../src/core/combat_log_recovery.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from './mock_ports.js';
const T=Date.parse('2026-10-26T17:00:00Z');
function fixture(){
 const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
 const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
 for(const id of ['victim','hunter'])engine.getOrCreateAccount(id,id);engine.commit();
 const gateway=new FinancialGateway(engine);new CombatServices(gateway).beginLife('victim',false,T);
 const recovery=new CombatLogRecovery(gateway);
 const departure:CombatLogDeparture={accountId:'victim',opponentAccountId:'hunter',lifeSequence:1,sessionId:'session1',departedAt:T+9999,lastAcceptedHitAt:T,
  location:{dimension:'minecraft:overworld',x:180.5,y:65,z:480.5}};
 const cold=()=>{const next=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(next.initialize().ok,true);return new CombatLogRecovery(new FinancialGateway(next));};
 return {storage,engine,gateway,recovery,departure,cold};
}
test('only a live exact-ten-second tag with a verified original life can be recorded',()=>{
 const f=fixture();
 for(const invalid of [
  {...f.departure,departedAt:T+10000}, {...f.departure,departedAt:T-1},
  {...f.departure,lifeSequence:2},{...f.departure,opponentAccountId:'victim'},
  {...f.departure,location:{...f.departure.location,x:NaN}},
 ])assert.throws(()=>f.recovery.confirmDeparture(invalid,T+11000));
 const saved=f.recovery.confirmDeparture(f.departure,T+11000);assert.equal(saved.phase,'READY');
 assert.deepEqual(saved.location,f.departure.location);assert.equal(f.recovery.blocksGameplay('victim'),true);
 assert.equal(f.recovery.blocksGameplay('hunter'),false);assert.equal(f.engine.isAccountFenced('victim'),true);
 assert.equal(f.engine.deposit('victim',1).ok,false);assert.equal(f.engine.transferCoins('victim','hunter',1,'1').ok,false);
 assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('a fresh correlated protected-base acknowledgement exempts only the unexecuted departure and survives cold load',()=>{
 const f=fixture(),record=f.recovery.confirmDeparture(f.departure,T+10000,'safety_1');assert.equal(record.safety!.status,'PENDING');
 assert.throws(()=>f.recovery.beginExecution('victim',record.consequenceId,1,'boot',T+10001),/unverified departure/);
 assert.throws(()=>f.recovery.acknowledgeDepartureSafety('victim',record.consequenceId,'foreign',{safe:true,claimId:'home',checkedAt:T+10001},T+10002),/request changed/);
 assert.throws(()=>f.recovery.acknowledgeDepartureSafety('victim',record.consequenceId,'safety_1',{safe:true,claimId:'home',checkedAt:T+15000},T+15001),/stale/);
 f.recovery.acknowledgeDepartureSafety('victim',record.consequenceId,'safety_1',{safe:true,claimId:'home',checkedAt:T+10001},T+10002);
 const cold=f.cold();assert.equal(cold.read('victim')!.phase,'EXEMPT');assert.equal(cold.blocksGameplay('victim'),false);assert.equal(cold.gateway.engine.isAccountFenced('victim'),false);
 assert.equal(cold.read('victim')!.deathAcknowledged,false);assert.equal(cold.gateway.read<any>('combat:life:victim').dead,false);
 assert.throws(()=>cold.beginExecution('victim',record.consequenceId,1,'boot',T+10003),/not ready/);
 const later={...f.departure,sessionId:'new_session',departedAt:T+20000,lastAcceptedHitAt:T+19999};assert.equal(cold.confirmDeparture(later,T+20001,'safety_2').phase,'READY','A fresh combat departure in the same undamaged life still requires verification');
});
test('a negative safety reply permits the ordinary consequence, and later arrival cannot erase its execution or custody',()=>{
 const f=fixture(),record=f.recovery.confirmDeparture(f.departure,T+10000,'safety_1'),id=record.consequenceId;
 f.recovery.acknowledgeDepartureSafety('victim',id,'safety_1',{safe:false,checkedAt:T+10001},T+10002);f.recovery.beginExecution('victim',id,1,'boot',T+10003);
 assert.throws(()=>f.recovery.acknowledgeDepartureSafety('victim',id,'safety_1',{safe:true,claimId:'home',checkedAt:T+10004},T+10004),/already exists/);
 assert.equal(f.recovery.blocksGameplay('victim'),true);assert.equal(f.recovery.read('victim')!.phase,'EXECUTING');
});
test('duplicate leave retains one original consequence; changed evidence or an unresolved second departure rejects',()=>{
 const f=fixture(),record=f.recovery.confirmDeparture(f.departure,T+11000);
 assert.equal(f.recovery.confirmDeparture(f.departure,T+11001).consequenceId,record.consequenceId);
 for(const changed of [{...f.departure,sessionId:'other'},{...f.departure,location:{...f.departure.location,x:181}},
  {...f.departure,lastAcceptedHitAt:T+1},{...f.departure,departedAt:T+9998}])assert.throws(()=>f.recovery.confirmDeparture(changed,T+11002),/unresolved/);
});
test('only one execution is permitted; cold uncertain execution is held rather than authorizing another native death',()=>{
 const f=fixture(),record=f.recovery.confirmDeparture(f.departure,T+11000);
 assert.throws(()=>f.recovery.beginExecution('hunter',record.consequenceId,1,'boot1',T+12000),/identity/);
 assert.throws(()=>f.recovery.beginExecution('victim',record.consequenceId,2,'boot1',T+12000),/life/);
 assert.equal(f.recovery.beginExecution('victim',record.consequenceId,1,'boot1',T+12000).phase,'EXECUTING');
 assert.throws(()=>f.recovery.beginExecution('victim',record.consequenceId,1,'boot1',T+12001),/never repeat/);
 const cold=f.cold();assert.equal(cold.holdUncertainExecution('victim','boot2',T+12002)!.phase,'HELD');
 assert.throws(()=>cold.beginExecution('victim',record.consequenceId,1,'boot2',T+12003),/never repeat/);
 assert.equal(cold.blocksGameplay('victim'),true);
});
test('death, exact custody and financial acknowledgements must all be verified before releasing the account',()=>{
 for(const graveFirst of [true,false]){
  const f=fixture(),record=f.recovery.confirmDeparture(f.departure,T+11000),id=record.consequenceId;
  assert.throws(()=>f.recovery.acknowledgeGrave('victim',id,{graveId:'grave1'},T+11001),/execution/);
  f.recovery.beginExecution('victim',id,1,'boot1',T+12000);
  assert.throws(()=>f.recovery.acknowledgeFinancial('victim',id,1,T+12001),/verified death/);
  assert.throws(()=>f.recovery.acknowledgeDeath('victim',id,2,T+12001),/match/);
  if(graveFirst)f.recovery.acknowledgeGrave('victim',id,{graveId:'grave1'},T+12001);
  f.recovery.acknowledgeDeath('victim',id,1,T+12002);f.recovery.acknowledgeFinancial('victim',id,1,T+12003);
  if(!graveFirst){assert.equal(f.recovery.blocksGameplay('victim'),true);f.recovery.acknowledgeGrave('victim',id,{graveId:'grave1'},T+12004);}
  assert.equal(f.recovery.read('victim')!.phase,'COMPLETE');assert.equal(f.recovery.blocksGameplay('victim'),false);
  const cold=f.cold();cold.acknowledgeDeath('victim',id,1,T+12005);cold.acknowledgeFinancial('victim',id,1,T+12006);cold.acknowledgeGrave('victim',id,{graveId:'grave1'},T+12007);
  assert.equal(cold.read('victim')!.phase,'COMPLETE');
  assert.throws(()=>cold.acknowledgeGrave('victim',id,{graveId:'grave2'},T+12008),/changed/);
  assert.throws(()=>cold.confirmDeparture(f.departure,T+12009),/consumed/);
 }
});
test('empty verified custody is explicit and cannot replace an existing physical grave',()=>{
 const f=fixture(),id=f.recovery.confirmDeparture(f.departure,T+11000).consequenceId;
 f.recovery.beginExecution('victim',id,1,'boot1',T+12000);
 assert.throws(()=>f.recovery.acknowledgeGrave('victim',id,{},T+12001),/Exactly one/);
 assert.throws(()=>f.recovery.acknowledgeGrave('victim',id,{graveId:'g',emptyCustody:true},T+12001),/Exactly one/);
 f.recovery.acknowledgeGrave('victim',id,{emptyCustody:true},T+12002);
 assert.throws(()=>f.recovery.acknowledgeGrave('victim',id,{graveId:'g'},T+12003),/changed/);
 f.recovery.acknowledgeDeath('victim',id,1,T+12004);f.recovery.acknowledgeFinancial('victim',id,1,T+12005);
 assert.equal(f.recovery.read('victim')!.phase,'COMPLETE');
});
test('arena membership and changed/dead incarnation cannot be turned into wilderness execution',()=>{
 const f=fixture();f.gateway.transact({issuer:'arena_marker_fixture',sequence:1,body:{},now:T+1},draft=>{draft.state('arena:respawn:victim',{phase:'ADMITTED'});return {};});
 assert.throws(()=>f.recovery.confirmDeparture(f.departure,T+11000),/arena/);
 f.gateway.transact({issuer:'arena_marker_fixture',sequence:2,body:{},now:T+2},draft=>{draft.removeEmpty('arena:respawn:victim');return {};});
 const id=f.recovery.confirmDeparture(f.departure,T+11000).consequenceId;
 f.gateway.transact({issuer:'life_changed_fixture',sequence:1,body:{},now:T+11001},draft=>{draft.state('combat:life:victim',{sequence:1,dead:true});return {};});
 assert.throws(()=>f.recovery.beginExecution('victim',id,1,'boot1',T+12000),/life/);
});
test('a failed execution-intent commit never publishes permission to execute or silently retries after a fence',()=>{
 const f=fixture(),id=f.recovery.confirmDeparture(f.departure,T+11000).consequenceId;
 f.storage.failSaves=true;
 assert.throws(()=>f.recovery.beginExecution('victim',id,1,'boot1',T+12000));
 f.storage.failSaves=false;
 const cold=f.cold();assert.equal(cold.read('victim')!.phase,'READY');
 assert.equal(cold.read('victim')!.bootId,undefined);
});
test('only the verified matching pending death may settle through the recovery account fence',()=>{
 const f=fixture(),record=f.recovery.confirmDeparture(f.departure,T+11000),id=record.consequenceId;
 f.recovery.beginExecution('victim',id,1,'boot1',T+12000,{entityId:'entity1',sessionId:'session2'});
 const authorization={accountId:'victim',consequenceId:id,lifeSequence:1};let called=false;
 assert.throws(()=>f.gateway.transact({issuer:'death:victim',sequence:1,body:{victim:'victim'},now:T+12001,combatLogRecovery:authorization},()=>{called=true;return {};}),/verified pending death/);
 assert.equal(called,false);
 const combat=new CombatServices(f.gateway);combat.pendingDeath({victim:'victim',lifeSequence:1,now:T+12002,wilderness:true,serverVerified:true});
 assert.throws(()=>f.gateway.transact({issuer:'shop',sequence:1,body:{},now:T+12003,combatLogRecovery:authorization},()=>{called=true;return {};}),/verified pending death/);
 assert.equal(called,false);combat.resolvePendingDeaths();assert.equal(f.gateway.read('combat:pending_death:victim'),undefined);
 assert.equal(f.engine.isAccountFenced('victim'),true);
 f.recovery.acknowledgeDeath('victim',id,1,T+12004);f.recovery.acknowledgeFinancial('victim',id,1,T+12005);
 assert.equal(f.engine.isAccountFenced('victim'),true);f.recovery.acknowledgeGrave('victim',id,{graveId:'grave1'},T+12006);
 assert.equal(f.engine.isAccountFenced('victim'),false);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
