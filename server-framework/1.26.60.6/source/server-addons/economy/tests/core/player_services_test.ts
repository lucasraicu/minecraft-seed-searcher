import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {MockStoragePort,MockEscrowPort,MockInventoryPort} from './mock_ports.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {PlayerServices} from '../../src/core/player_services.js';
import type {ColumnRegistry,ColumnUnitRole} from '../../src/core/player_storage_columns.js';
import {SpecialRequests,type RequestCustodyPort} from '../../src/core/special_requests_engine.js';
export function serviceFixture(maxBalanceCoins?:number){
 const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
 const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow',...(maxBalanceCoins!==undefined?{maxBalanceCoins}:{})});assert.equal(engine.initialize().ok,true);
 for(const id of ['admin','alice','bob']){inventory.getOrCreateInventory(id).diamonds=10;assert.equal(engine.deposit(id,10).ok,true);assert.equal(engine.activateBankCard(id).ok,true);}
 const registry:ColumnRegistry={version:1,bankId:'bank',dimension:'minecraft:overworld',revision:1,phase:'READY',columns:Array.from({length:20},(_,i)=>({
  columnId:`column_${i}`,stallId:`stall_${i}`,units:(['market1','market2','market3','job'] as ColumnUnitRole[]).map((role,j)=>({unitId:`unit_${i}_${j}`,role,
   a:{x:i*3,y:80,z:j*3},b:{x:i*3+1,y:80,z:j*3},facing:2 as const}))}))};
 const witness={queryUnitWitness:(_dimension:string,unit:{unitId:string})=>({unitId:unit.unitId,loaded:true,size:54,halvesMatched:true,emptySlotsCount:54})};
 const gateway=new FinancialGateway(engine),services=new PlayerServices(gateway,witness);
 services.register(registry,'admin',1,Date.UTC(2026,9,26));
 return {storage,inventory,escrow,engine,gateway,services,registry,witness};
}
test('one registered column is reserved on first service and reused for market, with one10coin charge',()=>{
 const f=serviceFixture(),now=Date.UTC(2026,9,26);
 const first=f.services.enable('alice','REQUESTS',1,now);assert.equal(first.requestTier,1);assert.equal(first.marketTier,0);
 assert.equal(f.engine.getAccount('alice')!.coins,100);
 const second=f.services.enable('alice','MARKET',2,now,{stallId:first.stallId,displayName:'Alice',location:{dimension:'minecraft:overworld',x:0,y:65,z:0}});
 assert.equal(second.columnId,first.columnId);assert.equal(f.engine.getAccount('alice')!.coins,90);
 assert.equal(f.engine.getLedger().stalls.get(first.stallId)!.columnId,first.columnId);
 f.services.enable('alice','MARKET',2,now,{stallId:first.stallId,displayName:'Alice',location:{dimension:'minecraft:overworld',x:0,y:65,z:0}});
 assert.equal(f.engine.getAccount('alice')!.coins,90);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 assert.equal(new PlayerServices(new FinancialGateway(cold),f.witness).binding('alice')!.columnId,first.columnId);
});
test('an explicit40-column extension preserves the first20assigned columns, balances and nonempty native witnesses through a cold load',()=>{
 const f=serviceFixture(),now=Date.UTC(2026,9,26),old=f.services.enable('alice','REQUESTS',1,now),balance=f.engine.getAccount('alice')!.coins;
 const extra=Array.from({length:20},(_,n)=>{const i=n+20;return {columnId:`column_${i}`,stallId:`stall_${i}`,units:f.registry.columns[n].units.map((unit,j)=>({...unit,unitId:`unit_${i}_${j}`,a:{...unit.a,x:unit.a.x+20000000},b:{...unit.b,x:unit.b.x+20000000}}))};});
 const expanded:ColumnRegistry={...f.registry,revision:2,capacity:40,columns:[...f.registry.columns,...extra]};
 f.witness.queryUnitWitness=(_dimension,unit)=>({unitId:unit.unitId,loaded:true,size:54,halvesMatched:true,emptySlotsCount:unit.unitId.startsWith('unit_0_')?53:54});
 f.services.register(expanded,'admin',2,now+1);assert.equal(f.services.registry()!.columns.length,40);assert.deepEqual(f.services.binding('alice'),old);assert.equal(f.engine.getAccount('alice')!.coins,balance);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);const service=new PlayerServices(new FinancialGateway(cold),f.witness);
 assert.equal(service.registry()!.capacity,40);assert.equal(service.registry()!.columns.length,40);assert.equal(service.binding('alice')!.columnId,old.columnId);assert.equal(cold.getDiagnostics().invariantHolds,true);
 const changed={...expanded,revision:3,columns:expanded.columns.map((column,i)=>i===0?{...column,stallId:'moved_old_owner'}:column)};
 assert.throws(()=>service.register(changed,'admin',3,now+2),/without moving/);assert.equal(service.registry()!.columns[0].stallId,'stall_0');
});
test('Special Requests preserve reward backing, pay pending once and require complete collection',()=>{
 const f=serviceFixture(),now=Date.UTC(2026,9,26);f.services.enable('alice','REQUESTS',1,now);
 let effects=0;
 const port:RequestCustodyPort={prepareFulfillment:()=>({manifest:'verified slots',execute:()=>{effects++;return 'COMPLETE';}}),prepareCollection:()=>({manifest:'whole delivery',execute:()=>{effects++;return 'COMPLETE';}})};
 const jobs=new SpecialRequests(f.gateway,f.services,port);
 const job=jobs.post('alice',{typeId:'minecraft:carrot',count:128},20,1,now);
 assert.equal(f.engine.getAccount('alice')!.coins,80);assert.equal(f.engine.getLedger().monetary.jobHeldCoins,20);
 assert.equal(jobs.heldRewards('alice'),20);
 assert.throws(()=>jobs.post('alice',{typeId:'minecraft:carrot',count:1},1,2,now));
 jobs.fulfill('bob',job.id,job.revision,now+1);
 assert.equal(f.engine.getAccount('bob')!.pendingCoins,20);assert.equal(f.engine.getAccount('bob')!.coins,100);
 assert.equal(f.engine.getLedger().monetary.jobHeldCoins,0);assert.equal(jobs.heldRewards('alice'),0);
 assert.throws(()=>jobs.fulfill('bob',job.id,job.revision,now+2));assert.equal(effects,1);
 const completed=jobs.get(job.id);jobs.collect('alice',job.id,completed.revision,now+3);
 assert.equal(jobs.get(job.id).status,'COLLECTED');assert.equal(effects,2);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('ambiguous delivery remains funded and cannot be cancelled, paid or retried after restart',()=>{
 const f=serviceFixture(),now=Date.UTC(2026,9,26);f.services.enable('alice','REQUESTS',1,now);
 const custody:RequestCustodyPort={prepareFulfillment:()=>({manifest:'ambiguous slots',execute:()=>{throw Error('write then failure');}}),prepareCollection:()=>{throw Error('not ready');}};
 const jobs=new SpecialRequests(f.gateway,f.services,custody),job=jobs.post('alice',{typeId:'minecraft:carrot',count:64},20,1,now);
 assert.throws(()=>jobs.fulfill('bob',job.id,job.revision,now+1));
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 const gateway=new FinancialGateway(cold),reloaded=new SpecialRequests(gateway,new PlayerServices(gateway,f.witness),custody);
 assert.equal(reloaded.get(job.id).status,'HELD');assert.equal(cold.getAccount('bob')!.pendingCoins,0);assert.equal(cold.getLedger().monetary.jobHeldCoins,20);
 assert.throws(()=>reloaded.cancel('alice',job.id,1,reloaded.get(job.id).revision,now+259200001));
 assert.throws(()=>reloaded.fulfill('bob',job.id,reloaded.get(job.id).revision,now+259200001));
});
test('three-day expiry refunds in full and request capacity upgrade costs10coins once',()=>{
 const f=serviceFixture(),now=Date.UTC(2026,9,26);const binding=f.services.enable('alice','REQUESTS',1,now);
 const upgraded=f.services.upgradeRequests('alice',1,binding.revision,now);assert.equal(upgraded.requestTier,5);assert.equal(f.engine.getAccount('alice')!.coins,90);
 f.services.upgradeRequests('alice',1,binding.revision,now);assert.equal(f.engine.getAccount('alice')!.coins,90);
 const custody:RequestCustodyPort={prepareFulfillment:()=>{throw Error('no native');},prepareCollection:()=>{throw Error('no native');}};
 const jobs=new SpecialRequests(f.gateway,f.services,custody),job=jobs.post('alice',{typeId:'minecraft:carrot',count:1},20,1,now);
 jobs.expire(now+259199999);assert.equal(jobs.get(job.id).status,'OPEN');
 jobs.expire(now+259200000);assert.equal(jobs.get(job.id).status,'EXPIRED');assert.equal(f.engine.getAccount('alice')!.coins,90);
 assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('request expiry preserves a full refund when the poster has reached the balance cap',()=>{
 const f=serviceFixture(200),now=Date.UTC(2026,9,26);f.services.enable('alice','REQUESTS',1,now);
 const custody:RequestCustodyPort={prepareFulfillment:()=>{throw Error('no native');},prepareCollection:()=>{throw Error('no native');}};
 const jobs=new SpecialRequests(f.gateway,f.services,custody),job=jobs.post('alice',{typeId:'minecraft:carrot',count:1},20,1,now);
 const room=f.engine.getConfig().maxBalanceCoins-f.engine.getAccount('alice')!.coins;
 // Fund capacity through an actual backed deposit, not a ledger mutation.
 f.inventory.getOrCreateInventory('alice').diamonds=room/10;
 assert.equal(f.engine.deposit('alice',room/10).ok,true);
 jobs.expire(now+259200000);
 assert.equal(jobs.get(job.id).status,'EXPIRED');assert.equal(f.engine.getLedger().monetary.jobHeldCoins,0);
 assert.equal(f.engine.getLedger().publicHolds.get(`refund:${job.id}`)!.coins,20);
 assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('Central Banker eligibility is committed at500coins and survives spending and cold restart',()=>{
 const f=serviceFixture(),now=Date.UTC(2026,9,26);
 f.inventory.getOrCreateInventory('alice').diamonds=40;assert.equal(f.engine.deposit('alice',40).ok,true);
 assert.equal(f.engine.getAccount('alice')!.coins,500);assert.equal(f.engine.getAccount('alice')!.centralBankerMilestoneEligible,true);
 f.services.enable('alice','REQUESTS',1,now);
 const jobs=new SpecialRequests(f.gateway,f.services,{prepareFulfillment:()=>{throw Error('not used');},prepareCollection:()=>{throw Error('not used');}});
 jobs.post('alice',{typeId:'minecraft:carrot',count:1},499,1,now);
 assert.equal(f.engine.getAccount('alice')!.coins,1);assert.equal(f.engine.getAccount('alice')!.centralBankerMilestoneEligible,true);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 assert.equal(cold.getAccount('alice')!.centralBankerMilestoneEligible,true);assert.equal(cold.getDiagnostics().invariantHolds,true);
});
test('closing an empty upgraded stall retains paid tier and request-column ownership on reopen',()=>{
 const f=serviceFixture(),now=Date.UTC(2026,9,26),location={dimension:'minecraft:overworld',x:0,y:65,z:0};
 const binding=f.services.enable('alice','MARKET',1,now,{stallId:'stall_0',displayName:'Alice',location});
 f.services.enable('alice','REQUESTS',2,now);
 assert.equal(f.engine.upgradeStall('alice',binding.stallId,{expectedTier:10,expectedCost:10,expectedRevision:1,requestId:1}).ok,true);
 const coins=f.engine.getAccount('alice')!.coins;
 assert.equal(f.engine.forecloseStall('admin',binding.stallId,'closed for test').ok,true);
 assert.equal(f.engine.getLedger().stalls.has(binding.stallId),false);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 const services=new PlayerServices(new FinancialGateway(cold),f.witness);assert.equal(services.binding('alice')!.marketTier,10);
 services.enable('alice','MARKET',3,now,{stallId:binding.stallId,displayName:'Alice',location});
 assert.equal(cold.getAccount('alice')!.coins,coins);assert.equal(cold.getLedger().stalls.get(binding.stallId)!.tier,10);
 assert.equal(services.binding('alice')!.columnId,binding.columnId);assert.equal(services.binding('alice')!.requestTier,1);
});

test('more than 1000 settled request lifecycles retire safely across reload without replay or lost funds',()=>{
 let f=serviceFixture();const now=Date.UTC(2026,9,28);f.services.enable('alice','REQUESTS',1,now);
 const custody:RequestCustodyPort={prepareFulfillment:()=>{throw Error('not used');},prepareCollection:()=>{throw Error('not used');}};
 let jobs=new SpecialRequests(f.gateway,f.services,custody),first='';
 for(let sequence=1;sequence<=1005;sequence++){
  const job=jobs.post('alice',{typeId:'minecraft:carrot',count:1},1,sequence,now+sequence);if(sequence===1)first=job.id;
  jobs.cancel('alice',job.id,sequence,job.revision,now+sequence);
  if(sequence===501){const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.ok(cold.initialize().ok);const gateway=new FinancialGateway(cold),services=new PlayerServices(gateway,f.witness);f={...f,engine:cold,gateway,services};jobs=new SpecialRequests(gateway,services,custody);}
 }
 assert.ok(jobs.all().length<=200);assert.equal(f.engine.getAccount('alice')!.coins,100);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
 assert.throws(()=>jobs.get(first),/unavailable/);assert.throws(()=>jobs.post('alice',{typeId:'minecraft:carrot',count:1},1,1,now+2000),/retired/);
});
