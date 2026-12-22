import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {CombatServices} from '../../src/core/combat_services.js';
import {CombatLogRecovery} from '../../src/core/combat_log_recovery.js';
import {CombatLogCoordinator,type CombatLogCoordinatorPort,type CombatLogNativeRequest} from '../../src/gameplay/combat_log_coordinator.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from '../core/mock_ports.js';
function fixture(qualified=true){
 const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort(),engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});
 assert.equal(engine.initialize().ok,true);for(const id of ['victim','hunter'])engine.getOrCreateAccount(id,id);engine.commit();
 const gateway=new FinancialGateway(engine);new CombatServices(gateway).beginLife('victim',false,1000);
 const recovery=new CombatLogRecovery(gateway),queue:Array<()=>void>=[],requests:CombatLogNativeRequest[]=[],messages:string[]=[];
 let now=1000,current={entityId:'entity1',accountId:'victim',sessionId:'session1',lifeSequence:1,inArena:false,location:{dimension:'minecraft:overworld',x:10,y:65,z:20}};
 const port:CombatLogCoordinatorPort={qualified,observe:id=>id===current.entityId?current:undefined,writable:fn=>queue.push(fn),requestExecution:req=>requests.push(req),notifyPending:(_id,message)=>messages.push(message),now:()=>now};
 const coordinator=new CombatLogCoordinator(recovery,port,'boot1');
 const leave=()=>{coordinator.acceptedHit('hunter','victim');now++;coordinator.beforeLeave('entity1');coordinator.afterLeave('entity1');queue.splice(0).forEach(fn=>fn());};
 return {recovery,coordinator,requests,messages,queue,port,leave,changeSession:()=>{current={...current,entityId:'entity2',sessionId:'session2'};},advance:()=>{now++;}};
}
test('qualified reconnect requests execution only after its durable intent and uses original logout coordinates',()=>{
 const f=fixture();f.leave();f.changeSession();f.coordinator.reconnect('entity2');assert.equal(f.requests.length,0);
 f.queue.splice(0).forEach(fn=>fn());assert.equal(f.requests.length,1);const request=f.requests[0];
 assert.equal(f.recovery.read('victim')!.phase,'EXECUTING');assert.equal(request.entityId,'entity2');assert.equal(request.sessionId,'session2');assert.equal(request.location.x,10);
 f.coordinator.reconnect('entity2');f.queue.splice(0).forEach(fn=>fn());assert.equal(f.requests.length,1);
 f.coordinator.acknowledge(request,{death:true,graveId:'grave1'});assert.equal(f.recovery.blocksGameplay('victim'),true);
 assert.throws(()=>f.coordinator.acknowledge({...request,sessionId:'foreign'},{financial:true}),/identity mismatch/);
 assert.equal(f.coordinator.acknowledge(request,{financial:true}).phase,'COMPLETE');
});
test('replacement session before writable execution cannot receive the prior queued request',()=>{
 const f=fixture();f.leave();f.coordinator.reconnect('entity1');f.changeSession();f.queue.splice(0).forEach(fn=>fn());
 assert.equal(f.requests.length,0);assert.equal(f.recovery.read('victim')!.phase,'READY');
});
test('shutdown between accepted hit, departure and confirmation produces no saved penalty',()=>{
 const f=fixture();f.coordinator.acceptedHit('hunter','victim');f.advance();f.coordinator.beforeLeave('entity1');f.coordinator.afterLeave('entity1');f.coordinator.shutdown();f.queue.splice(0).forEach(fn=>fn());
 assert.equal(f.recovery.read('victim'),undefined);assert.equal(f.requests.length,0);
});
test('unqualified adapter cannot infer new penalties or execute an existing one',()=>{
 const f=fixture(false);f.leave();assert.equal(f.recovery.read('victim'),undefined);f.coordinator.reconnect('entity1');assert.equal(f.requests.length,0);
});
test('a native request that throws after receipt remains executing and is never repeated',()=>{
 const f=fixture();f.leave();let writes=0;f.port.requestExecution=()=>{writes++;throw Error('Native request might have arrived');};
 f.coordinator.reconnect('entity1');assert.throws(()=>f.queue.shift()!(),/might have arrived/);
 assert.equal(f.recovery.read('victim')!.phase,'EXECUTING');f.coordinator.reconnect('entity1');f.queue.splice(0).forEach(fn=>fn());assert.equal(writes,1);
 const next=new CombatLogCoordinator(f.recovery,f.port,'boot2');next.reconnect('entity1');assert.equal(f.recovery.read('victim')!.phase,'HELD');assert.equal(writes,1);
});
