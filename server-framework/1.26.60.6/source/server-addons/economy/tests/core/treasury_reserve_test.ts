import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {StaffTreasuryReserve} from '../../src/core/treasury_reserve.js';
import {staffRefillPlan,TREASURY_ALERT_INTERVAL_MS} from '../../src/core/treasury_policy.js';
import type {RoyalDiamondSource} from '../../src/core/ports.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from './mock_ports.js';
const T=1793200000000,LOCATION={sourceId:'staff:chest:10:70:10',dimension:'minecraft:overworld',x:10,y:70,z:10};
function fixture(stock=1000,free=0){
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
  const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);engine.getOrCreateAccount('operator','Operator');
  if(free){inventory.getOrCreateInventory('operator').diamonds=free/10;assert.equal(engine.depositRoyalDiamonds('operator',free/10,1).ok,true);}
  const gateway=new FinancialGateway(engine);let diamonds=stock,writes=0,available=true,ambiguous=false,stale=false,partial:number|undefined;
  const manifest=()=>JSON.stringify({diamonds,ordinary:true,source:LOCATION.sourceId});
  const port:RoyalDiamondSource={sourceId:LOCATION.sourceId,inspect:()=>({diamonds,manifest:manifest()}),removeDiamonds:(count,expected)=>{
    writes++;if(stale||expected!==manifest())return {success:false,removedCount:0};
    const removed=Math.min(count,partial??count);diamonds-=removed;if(ambiguous)throw Error('Write completed but readback lost');
    return {success:removed===count,removedCount:removed};
  }};
  const resolve=()=>available?port:undefined,service=new StaffTreasuryReserve(gateway,resolve);
  const configure=()=>service.configure('operator',LOCATION,service.config()?.revision??0,T,()=>{});
  return {storage,inventory,escrow,engine,gateway,service,port,resolve,configure,stock:()=>diamonds,writes:()=>writes,
    restock:(value:number)=>{diamonds+=value;},unload:()=>{available=false;},load:()=>{available=true;},ambiguity:()=>{ambiguous=true;},stale:()=>{stale=true;},partial:(value:number)=>{partial=value;}};
}
test('whole diamond planning uses the 3000 trigger and 5000 target, caps500, and never counts reserved commitments',()=>{
  assert.deepEqual(staffRefillPlan(3000,1000),{diamonds:0,neededDiamonds:0,shortage:false,complete:true});
  assert.equal(staffRefillPlan(2999,1000).diamonds,201);assert.equal(2999+staffRefillPlan(2999,1000).diamonds*10,5009);
  assert.equal(staffRefillPlan(0,1000).diamonds,500);assert.equal(staffRefillPlan(0,2).shortage,true);
  assert.equal(staffRefillPlan(4000,1000).diamonds,0);assert.equal(staffRefillPlan(4000,1000,true).diamonds,100);
  assert.throws(()=>staffRefillPlan(0,-1));assert.throws(()=>staffRefillPlan(0,0.5));
});
test('registered chest backing uses the existing deposit intent,500realdiamonds and one offline operator audit identity',()=>{
  const f=fixture();f.configure();const balance=f.engine.getAccount('operator')!.coins,refill=f.service.tick(T+1);
  assert.equal(refill.status,'REFILLED');assert.equal(refill.diamonds,500);assert.equal(refill.freeCoins,5000);
  assert.equal(f.stock(),500);assert.equal(f.engine.getLedger().reserveDiamonds,500);assert.equal(f.engine.getAccount('operator')!.coins,balance);
  const operation=f.engine.getLedger().operations.find(o=>o.type==='ROYAL_DEPOSIT')!;
  assert.equal(operation.details.sourceId,LOCATION.sourceId);assert.ok(String(operation.details.sourceManifest).includes('ordinary'));
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const restored=new StaffTreasuryReserve(new FinancialGateway(cold),f.resolve);assert.equal(restored.tick(T+2).status,'READY');assert.equal(f.writes(),1);
  assert.equal(cold.getDiagnostics().invariantHolds,true);
});
test('a partial refill persists its target through restart, alerts immediately and every30minutes, then consumes only the missing diamonds',()=>{
  const f=fixture(400);f.configure();const first=f.service.tick(T+1);assert.equal(first.status,'SHORTAGE');assert.ok(first.notice);
  assert.equal(first.freeCoins,4000);assert.equal(f.service.tick(T+2).notice,undefined);
  assert.ok(f.service.tick(T+1+TREASURY_ALERT_INTERVAL_MS).notice);
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  const restored=new StaffTreasuryReserve(new FinancialGateway(cold),f.resolve);f.restock(200);
  const result=restored.tick(T+2+TREASURY_ALERT_INTERVAL_MS);assert.equal(result.diamonds,100);assert.equal(result.freeCoins,5000);
  assert.equal(f.stock(),100);assert.equal(result.notice,undefined);assert.equal(cold.getDiagnostics().invariantHolds,true);
});
test('reservations are not free funding and a later low-reserve episode has no invented daily quota',()=>{
  const f=fixture(1200);f.configure();f.service.tick(T+1);
  f.gateway.transact({issuer:'test_reserve_rewards',sequence:1,body:{},now:T+2},draft=>{draft.move('royal:free','test:reward_commitments','ROYAL_TREASURY',4500);return {};});
  const second=f.service.tick(T+3);assert.equal(second.diamonds,450);assert.equal(second.freeCoins,5000);
  assert.equal(f.engine.getLedger().publicHolds.get('test:reward_commitments')!.coins,4500);assert.equal(f.stock(),250);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('unloaded or changed sources grant no backing and fresh registration/revision/authorization are rechecked',()=>{
  const f=fixture();assert.equal(f.service.tick(T).status,'UNCONFIGURED');
  assert.throws(()=>f.service.configure('operator',LOCATION,0,T,()=>{throw Error('not OP');}),/not OP/);f.configure();
  assert.throws(()=>f.service.configure('operator',LOCATION,0,T+1,()=>{}),/changed/);
  f.unload();const held=f.service.tick(T+2);assert.equal(held.status,'HELD');assert.ok(held.notice);assert.equal(f.writes(),0);
  f.load();f.stale();assert.equal(f.service.tick(T+3).status,'HELD');assert.equal(f.stock(),1000);assert.equal(f.engine.getLedger().reserveDiamonds,0);
  assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('verified partial physical removal credits exactly that count; ambiguous removal stays fenced across restart and is never retried',()=>{
  const partial=fixture();partial.configure();partial.partial(7);const result=partial.service.tick(T+1);
  assert.equal(result.diamonds,7);assert.equal(result.freeCoins,70);assert.equal(partial.engine.getLedger().reserveDiamonds,7);
  assert.equal(partial.engine.getDiagnostics().invariantHolds,true);
  const f=fixture();f.configure();f.ambiguity();assert.equal(f.service.tick(T+1).status,'HELD');assert.equal(f.stock(),500);
  assert.equal(f.engine.getLedger().reserveDiamonds,0);f.service.tick(T+2);assert.equal(f.writes(),1);
  const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
  new StaffTreasuryReserve(new FinancialGateway(cold),f.resolve).tick(T+3);assert.equal(f.writes(),1);assert.equal(cold.getLedger().reserveDiamonds,0);
});

test('a personal combat-log fence on the configuring operator does not spend their diamonds or stop the registered chest',()=>{
 const f=fixture();f.configure();
 f.gateway.transact({issuer:'test_disconnect',sequence:1,body:{},now:T+1},draft=>{
  draft.state('combat:disconnect:operator',{version:1,phase:'PENDING',accountId:'operator'});return {};
 });
 assert.equal(f.engine.isAccountFenced('operator'),true);
 assert.equal(f.engine.depositRoyalDiamonds('operator',1,1).ok,false);
 const before=f.engine.getAccount('operator')?.lastRoyalDepositSequence;
 const topUp=f.service.tick(T+2);
 assert.equal(topUp.status,'REFILLED');assert.equal(topUp.freeCoins,5000);
 assert.equal(f.writes(),1);assert.equal(f.engine.isAccountFenced('operator'),true);
 assert.equal(f.engine.getAccount('operator')?.lastRoyalDepositSequence,before);
 assert.equal(f.engine.refillFromStaffChest('operator',1,f.port).ok,false);
 assert.equal(f.service.tick(T+3).status,'READY');assert.equal(f.writes(),1);
});

test('reserve registration is rechecked after evening settlement and before physical removal',()=>{
 const f=fixture();f.configure();
 f.engine.installFinancialCoordinator({
  beforeEntry:()=>{f.engine.getLedger().publicHolds.get('royal:staff_reserve_config')!.status='SETTLED';},
  beforeCommit:()=>{}
 },()=>T+1);
 const result=f.engine.refillFromStaffChest('operator',1,f.port);
 assert.equal(result.ok,false);
 assert.equal(f.writes(),0);assert.equal(f.stock(),1000);
 assert.equal(f.engine.getLedger().reserveDiamonds,0);
});
