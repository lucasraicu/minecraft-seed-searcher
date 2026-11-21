import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {CombatTrophies,queueTrophy} from '../../src/core/combat_trophies.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from './mock_ports.js';
function fixture(){
 const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort(),engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});
 assert.equal(engine.initialize().ok,true);engine.getOrCreateAccount('poster','Poster');engine.commit();const gateway=new FinancialGateway(engine);
 gateway.transact({issuer:'test_trophy',sequence:1,body:{},now:1000},draft=>{queueTrophy(draft,{key:'trophy:poster:target:1',poster:'poster',target:'target',hunter:'hunter',streak:7,timestamp:1000});return {queued:true};});
 return {storage,inventory,escrow,engine,gateway,service:new CombatTrophies(gateway),key:'trophy:poster:target:1'};
}
test('trophy full inventory stays pending; successful claim delivers once across cold restart',()=>{
 const f=fixture();let writes=0;const plan={manifest:'exact named head',hasCapacity:false,deliver:()=>{writes++;return 'DELIVERED' as const;}};
 assert.equal(f.service.claim('poster',f.key,plan,1001),'PENDING');assert.equal(writes,0);plan.hasCapacity=true;
 assert.equal(f.service.claim('poster',f.key,plan,1002),'DELIVERED');assert.equal(writes,1);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 assert.equal(new CombatTrophies(new FinancialGateway(cold)).claim('poster',f.key,plan,1003),'DELIVERED');assert.equal(writes,1);
});
test('write-before-throw holds trophy without duplication or foreign-owner access',()=>{
 const f=fixture();let writes=0;const plan={manifest:'exact head',hasCapacity:true,deliver:()=>{writes++;throw Error('native wrote before exception');}};
 assert.throws(()=>f.service.claim('foreign',f.key,plan,1001),/entitlement/);assert.equal(writes,0);
 assert.equal(f.service.claim('poster',f.key,plan,1002),'HELD');assert.equal(f.service.claim('poster',f.key,plan,1003),'HELD');assert.equal(writes,1);
 assert.equal(f.engine.getDiagnostics().invariantHolds,true);
});
test('receipt numbers remain unique after cold reload and malformed counters cannot reseed existing entitlements',()=>{
 const f=fixture(),first=f.service.records('poster')[0].receiptId;
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 const gateway=new FinancialGateway(cold),service=new CombatTrophies(gateway);
 gateway.transact({issuer:'next_trophy',sequence:1,body:{},now:1001},draft=>{
  queueTrophy(draft,{key:'trophy:poster:target:2',poster:'poster',target:'target',hunter:'hunter',streak:7,timestamp:1001});return {queued:true};
 });
 assert.notEqual(service.records('poster')[1].receiptId,first);
 gateway.transact({issuer:'invalid_counter_fixture',sequence:1,body:{},now:1002},draft=>{draft.state('combat:trophy_receipts',{next:null});return {fixture:true};});
 assert.throws(()=>gateway.transact({issuer:'next_trophy',sequence:2,body:{},now:1003},draft=>{
  queueTrophy(draft,{key:'trophy:poster:target:3',poster:'poster',target:'target',hunter:'hunter',streak:7,timestamp:1003});return {queued:true};
 }),/counter needs review/);
 assert.equal(service.records('poster').length,2);
});

test('observed native-size trophy manifests acknowledge once without exceeding replay limits or accepting a different item',()=>{
 const f=fixture(),manifest=JSON.stringify({type:'minecraft:player_head',name:'N'.repeat(48),lore:Array.from({length:6},()=> 'L'.repeat(80))});
 assert.ok(JSON.stringify({owner:'poster',manifest}).length>512);
 let writes=0;
 assert.equal(f.service.claim('poster',f.key,{manifest,hasCapacity:true,deliver:()=>{writes++;return 'AMBIGUOUS';}},1001),'HELD');
 f.service.acknowledgeObservedDelivery('poster',f.key,manifest,1002);
 assert.equal(f.service.records('poster')[0].status,'DELIVERED');
 f.service.acknowledgeObservedDelivery('poster',f.key,manifest,1003);
 assert.throws(()=>f.service.acknowledgeObservedDelivery('poster',f.key,manifest+'different',1004),/does not match/);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
 const restored=new CombatTrophies(new FinancialGateway(cold));restored.acknowledgeObservedDelivery('poster',f.key,manifest,1005);
 assert.equal(restored.records('poster')[0].status,'DELIVERED');assert.equal(writes,1);
});
