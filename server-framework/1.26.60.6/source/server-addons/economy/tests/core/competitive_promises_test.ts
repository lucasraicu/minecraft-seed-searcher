import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {CombatServices} from '../../src/core/combat_services.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from './mock_ports.js';
import {chicagoCivilToUtcEpoch} from '../../src/core/lottery_schedule.js';
const T=chicagoCivilToUtcEpoch(2026,10,28,12,0).epochMs;
function fixture(){
 const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
 const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
 for(const id of ['old_poster','new_poster','target']){inventory.getOrCreateInventory(id).diamonds=100;assert.equal(engine.deposit(id,100).ok,true);}
 const gateway=new FinancialGateway(engine);return {storage,inventory,escrow,engine,gateway};
}
test('legacy and new contributions coexist with their original deadline/fee/refund promises through cold load',()=>{
 const f=fixture(),legacy=new CombatServices(f.gateway),next=new CombatServices(f.gateway,2);
 const old=legacy.postBounty('old_poster','target',20,1,T),before=legacy.bounties()[0].contributions[0];
 const added=next.postBounty('new_poster','target',20,1,T+1);
 assert.equal(old.expires,chicagoCivilToUtcEpoch(2026,10,29,21,30).epochMs);assert.equal(added.expires,chicagoCivilToUtcEpoch(2026,10,29,22,0).epochMs);
 assert.deepEqual(next.bounties()[0].contributions[0],before);assert.equal(next.bounties()[0].contributions[1].termsVersion,2);
 assert.deepEqual(next.postBounty('old_poster','target',20,1,T+2),old,'Replayed legacy request retains its actual disclosed deadline');
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 const restored=new CombatServices(new FinancialGateway(cold),2);assert.deepEqual(restored.bounties()[0].contributions[0],before);
 restored.settleExpired(old.expires);assert.equal(cold.getAccount('target')!.coins,1010);assert.equal(cold.getAccount('old_poster')!.coins,988);
 assert.equal(restored.bounties()[0].contributions.length,1);assert.equal(cold.getLedger().publicHolds.get('combat:bounty:target')!.coins,20);
 restored.settleExpired(added.expires);assert.equal(cold.getAccount('target')!.coins,1020);assert.equal(cold.getAccount('new_poster')!.coins,988);
 restored.settleExpired(added.expires+1);assert.equal(cold.getAccount('target')!.coins,1020);assert.equal(cold.getDiagnostics().invariantHolds,true);
});
test('unknown nested promise versions remain held rather than being reinterpreted as current terms',()=>{
 const f=fixture(),service=new CombatServices(f.gateway,2);service.postBounty('new_poster','target',20,1,T);
 f.gateway.transact({issuer:'test_corrupt_terms',sequence:1,body:{},now:T+1},draft=>{
  const data=draft.data<any>('combat:bounty:target');data.contributions[0].termsVersion=4;
  draft.put('combat:bounty:target','BOUNTY_ESCROW',20,data,'target');return {injected:true};
 });
 assert.throws(()=>service.bounties(),/Unknown combat promise/);
 assert.equal(f.engine.getLedger().publicHolds.get('combat:bounty:target')!.coins,20);assert.equal(f.engine.getAccount('new_poster')!.coins,978);
 assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
