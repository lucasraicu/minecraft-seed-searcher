import {streakKillRewards} from '../../src/core/streak_powers.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {CombatEffects,queueCombatEffect,type CombatEffectPort} from '../../src/core/combat_effects.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from './mock_ports.js';
function fixture(){
 const store=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort(),engine=new EconomyEngine(store,escrow,inventory,{storageBackend:'cow'});
 assert.equal(engine.initialize().ok,true);engine.getOrCreateAccount('owner','Owner');engine.commit();const gateway=new FinancialGateway(engine);
 gateway.transact({issuer:'fixture_life',sequence:1,body:{},now:1000},draft=>{draft.state('combat:life:owner',{sequence:1,dead:false});return {life:1};});
 let sequence=0;
 const queue=(id:string)=>gateway.transact({issuer:'fixture_effect',sequence:++sequence,body:{id},now:1000},draft=>{queueCombatEffect(draft,'owner',{id,kind:'COUNTER_HEAL',healHp:6,createdAt:1000});return {queued:true};});
 return {store,inventory,escrow,engine,gateway,queue};
}
test('distinct confirmed effects queue without overwriting and apply once',()=>{
 const f=fixture();f.queue('first');f.queue('second');let writes=0;
 const effects=new CombatEffects(f.gateway,{prepare:record=>({manifest:record.id,execute:()=>{writes++;return 'APPLIED';}})});
 effects.pump('owner',1001);assert.equal(writes,2);assert.deepEqual(effects.records('owner').map(r=>r.status),['APPLIED','APPLIED']);
 effects.pump('owner',1002);assert.equal(writes,2);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('offline or unsupported native preparation retains pending effect without pretending it applied',()=>{
 const f=fixture();f.queue('pending');const effects=new CombatEffects(f.gateway,{prepare:()=>undefined});effects.pump('owner',1001);
 assert.equal(effects.records('owner')[0].status,'PENDING');
});
test('an offline five-second Adrenaline benefit expires instead of granting fresh speed on reconnect',()=>{
 const f=fixture();f.gateway.transact({issuer:'adrenaline_fixture',sequence:1,body:{},now:1000},draft=>{
  queueCombatEffect(draft,'owner',{id:'dash',kind:'ADRENALINE',createdAt:1000});return {queued:true};
 });
 let preparations=0;
 const effects=new CombatEffects(f.gateway,{prepare:()=>{preparations++;return {manifest:'must not execute',execute:()=>{throw Error('expired activation');}};}});
 effects.pump('owner',6000);assert.equal(preparations,0);assert.equal(effects.records('owner')[0].status,'EXPIRED');
});
test('changed life expires old heal without healing a respawned player',()=>{
 const f=fixture();f.queue('old-life');let writes=0;
 f.gateway.transact({issuer:'fixture_life',sequence:2,body:{respawn:true},now:1001},draft=>{draft.state('combat:life:owner',{sequence:2,dead:false});return {life:2};});
 const effects=new CombatEffects(f.gateway,{prepare:()=>({manifest:'heal',execute:()=>{writes++;return 'APPLIED';}})});effects.pump('owner',1002);
 assert.equal(writes,0);assert.equal(effects.records('owner')[0].status,'EXPIRED');
});
test('write-before-throw stays held after cold load and is never automatically repeated',()=>{
 const f=fixture();f.queue('uncertain');let writes=0;
 const port:CombatEffectPort={prepare:()=>({manifest:'heal intent',execute:()=>{writes++;throw Error('write then exception');}})};
 const effects=new CombatEffects(f.gateway,port);effects.pump('owner',1001);assert.equal(effects.records('owner')[0].status,'HELD');
 const cold=new EconomyEngine(f.store,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 const resumed=new CombatEffects(new FinancialGateway(cold),port);resumed.pump('owner',1002);assert.equal(writes,1);assert.equal(resumed.records('owner')[0].status,'HELD');
});

test('a queued kill effect cannot apply after the same life retires its streak',()=>{
 const f=fixture();
 f.gateway.transact({issuer:'retired_streak_fixture',sequence:1,body:{},now:1000},draft=>{
  draft.state('combat:profile:owner',{streak:{currentStreak:0}});
  queueCombatEffect(draft,'owner',{id:'retired',kind:'KILL_REWARDS',rewards:streakKillRewards(7)!,streak:7,createdAt:1000});
  return {};
 });
 const effects=new CombatEffects(f.gateway,{prepare:()=>{throw Error('Retired effects must not reach native preparation');}});
 effects.pump('owner',1001);
 assert.equal(effects.records('owner')[0].status,'EXPIRED');
});
