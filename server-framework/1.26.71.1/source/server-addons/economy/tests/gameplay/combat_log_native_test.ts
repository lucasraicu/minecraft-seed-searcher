import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,system} from '@minecraft/server';
import {EconomyEngine} from '../../src/core/engine.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {CombatServices} from '../../src/core/combat_services.js';
import {installCombatLogNative} from '../../src/gameplay/combat_log_native.js';
import type {Installed} from '../../src/gameplay/financial_gameplay.js';
import {MockStoragePort,MockInventoryPort,MockEscrowPort} from '../core/mock_ports.js';
class Signal {listeners:Array<(event:any)=>void>=[];subscribe(fn:(event:any)=>void){this.listeners.push(fn);}unsubscribe(fn:(event:any)=>void){this.listeners=this.listeners.filter(value=>value!==fn);}emit(event:any){for(const fn of [...this.listeners])fn(event);}}
function fixture(){
 const queue:Array<()=>void>=[],commands:string[]=[],saved={before:world.beforeEvents,after:world.afterEvents,systemBefore:(system as any).beforeEvents,systemAfter:system.afterEvents,
  run:system.run,timeout:system.runTimeout,interval:system.runInterval,clear:system.clearRun,all:world.getAllPlayers,dimension:world.getDimension};
 const before={playerLeave:new Signal()},after={playerLeave:new Signal(),playerSpawn:new Signal()},shutdown=new Signal(),events=new Signal();
 (world as any).beforeEvents=before;(world as any).afterEvents=after;(system as any).beforeEvents={shutdown};(system as any).afterEvents={scriptEventReceive:events};
 const intervals:Array<()=>void>=[];
 system.run=((fn:()=>void)=>{queue.push(fn);return 1;}) as any;system.runInterval=((fn:()=>void)=>{intervals.push(fn);return 1;}) as any;system.clearRun=(()=>{}) as any;
 system.runTimeout=(()=>2) as any;
 let player:any={id:'original',name:'Victim',typeId:'minecraft:player',isValid:true,location:{x:10,y:65,z:20},dimension:{id:'minecraft:overworld'},sendMessage:()=>{}};
 (world as any).getAllPlayers=()=>[player];(world as any).getDimension=()=>({runCommand:(command:string)=>commands.push(command)});
 const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort(),engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow'});assert.equal(engine.initialize().ok,true);
 for(const id of ['victim','hunter'])engine.getOrCreateAccount(id,id);engine.commit();const gateway=new FinancialGateway(engine),combat=new CombatServices(gateway);combat.beginLife('victim',false,Date.now());
 const state={platform:{engine,account:()=> 'victim'},gateway,combat,online:new Map([[player.id,{account:'victim',player}]]),stop:[],classify:()=> 'WILDERNESS'} as unknown as Installed;
 const flush=()=>{let count=0;while(queue.length){assert.ok(++count<20,'Unexpected unbounded callback loop');queue.shift()!();}};
 installCombatLogNative(state,()=>true);flush();
 return {state,before,after,shutdown,events,commands,flush,intervals,
  safety(safe=false,change:(packet:any)=>void=()=>{},trusted=true){
   const command=commands.find(value=>value.startsWith('scriptevent economy:departure_safety '));assert.ok(command);
   const request=JSON.parse(command.slice(command.indexOf('{'))),packet={...request,checkedAt:Date.now(),safe,...(safe?{claimId:'home_1'}:{})};change(packet);
   events.emit({id:'economy:departure_safety_ack',sourceType:trusted?'Server':'Entity',...(trusted?{}:{sourceEntity:{id:'foreign'}}),message:JSON.stringify(packet)});
  },
  leave(){state.combatLog!.coordinator.acceptedHit('hunter','victim');before.playerLeave.emit({player});after.playerLeave.emit({playerId:player.id});state.online.delete(player.id);},
  reconnect(){player={...player,id:'reconnected'};state.online.set(player.id,{account:'victim',player});after.playerSpawn.emit({player,initialSpawn:true});flush();},
  cleanup(){for(const stop of state.stop)stop();(world as any).beforeEvents=saved.before;(world as any).afterEvents=saved.after;(system as any).beforeEvents=saved.systemBefore;(system as any).afterEvents=saved.systemAfter;system.run=saved.run;system.runTimeout=saved.timeout;system.runInterval=saved.interval;system.clearRun=saved.clear;world.getAllPlayers=saved.all;world.getDimension=saved.dimension;}};
}
test('installed native subscriptions capture departure, rebind the new session and reject forged-source acknowledgements',()=>{
 const f=fixture();try{
  f.leave();f.flush();assert.equal(f.state.combatLog!.recovery.read('victim')!.phase,'READY');
  f.safety(false);
  f.reconnect();const command=f.commands.find(value=>value.includes('"action":"EXECUTE"'));assert.ok(command);
  const request=JSON.parse(command.slice(command.indexOf('{'))).request;assert.equal(request.entityId,'reconnected');assert.equal(request.location.x,10);
  const packet={version:1,request,phase:'GRAVE_READY',death:true,graveId:'verified-grave'};
  f.events.emit({id:'economy:combat_log_ack',sourceType:'Entity',sourceEntity:{id:'attacker'},message:JSON.stringify(packet)});
  assert.equal(f.state.combatLog!.recovery.read('victim')!.phase,'EXECUTING');
  f.events.emit({id:'economy:combat_log_ack',sourceType:'Server',message:JSON.stringify({...packet,request:{...request,sessionId:'wrong'}})});
  assert.equal(f.state.combatLog!.recovery.read('victim')!.phase,'EXECUTING');
  f.state.combat.pendingDeath({victim:'victim',lifeSequence:1,now:Date.now(),wilderness:true,serverVerified:true});f.state.combat.resolvePendingDeaths();
  f.events.emit({id:'economy:combat_log_ack',sourceType:'Server',message:JSON.stringify(packet)});
  assert.equal(f.state.combatLog!.recovery.read('victim')!.phase,'COMPLETE');assert.equal(f.state.gateway.engine.isAccountFenced('victim'),false);
  assert.ok(f.commands.some(value=>value.includes('"action":"COMPLETE"')));
 }finally{f.cleanup();}
});
test('installed shutdown callback cancels a queued writable departure confirmation',()=>{
 const f=fixture();try{f.leave();f.shutdown.emit({});f.flush();assert.equal(f.state.combatLog!.recovery.read('victim'),undefined);assert.equal(f.state.combatLog!.qualified(),false);assert.equal(f.state.combatLog!.ownsWilderness,true);}finally{f.cleanup();}
});
test('verified exact protected-base departure bypasses death without erasing life or minting a grave receipt',()=>{
 const f=fixture();try{
  f.leave();f.flush();assert.equal(f.state.combatLog!.recovery.read('victim')!.safety!.status,'PENDING');
  f.safety(true,()=>{},false);assert.equal(f.state.combatLog!.recovery.read('victim')!.phase,'READY');
  f.safety(true,packet=>{packet.location={...packet.location,x:11};});assert.equal(f.state.combatLog!.recovery.read('victim')!.phase,'READY');
  f.reconnect();assert.equal(f.commands.some(c=>c.includes('"action":"EXECUTE"')),false,'Reconnecting inside any location cannot bypass pending departure proof');
  f.safety(true);assert.equal(f.state.combatLog!.recovery.read('victim')!.phase,'EXEMPT');assert.equal(f.state.platform.engine.isAccountFenced('victim'),false);
  assert.equal(f.state.gateway.read<any>('combat:life:victim').dead,false);assert.equal(f.state.combatLog!.recovery.read('victim')!.deathAcknowledged,false);
  f.reconnect();assert.equal(f.commands.some(c=>c.includes('"action":"EXECUTE"')),false);
 }finally{f.cleanup();}
});
test('missing protected-base proof never authorizes reconnect execution',()=>{
 const f=fixture();try{f.leave();f.flush();f.reconnect();assert.equal(f.state.platform.engine.isAccountFenced('victim'),true);assert.equal(f.commands.some(c=>c.includes('"action":"EXECUTE"')),false);}finally{f.cleanup();}
});
test('an invalid player at spawn time registers nothing and schedules no reconnect',()=>{
 const f=fixture();try{
  const gone={id:'gone',typeId:'minecraft:player',isValid:false,get name():string{throw Error("Failed to get property 'name'");}};
  assert.doesNotThrow(()=>f.after.playerSpawn.emit({player:gone,initialSpawn:true}));f.flush();
  assert.equal(f.state.lastError,undefined);
 }finally{f.cleanup();}
});

// Patch 10: the 40-tick reconciliation skips the full ledger audit unless an online player has a pending record.
function countAudits(f:ReturnType<typeof fixture>){
 let audits=0;const engine=f.state.gateway.engine,original=engine.getDiagnostics.bind(engine);
 engine.getDiagnostics=(()=>{audits++;return original();}) as typeof engine.getDiagnostics;
 return ()=>audits;
}
test('the 40-tick reconciliation runs no ledger audit when no online player has a pending combat-log record',()=>{
 const f=fixture();try{
  assert.equal(f.intervals.length,1);
  const audits=countAudits(f);
  f.intervals[0]();f.intervals[0]();
  assert.equal(audits(),0);
  assert.equal(f.commands.some(c=>c.includes('"action":"STATUS"')||c.includes('"action":"EXECUTE"')),false);
 }finally{f.cleanup();}
});
test('a pending record for an online player still gets the audited reconciliation and its reconnect',()=>{
 const f=fixture();try{
  f.leave();f.flush();f.safety(false);
  assert.equal(f.state.combatLog!.recovery.read('victim')!.phase,'READY');
  // Rebind without the spawn event so only the interval can drive the reconnect.
  const player={id:'reconnected',name:'Victim',typeId:'minecraft:player',isValid:true,location:{x:10,y:65,z:20},dimension:{id:'minecraft:overworld'},sendMessage:()=>{}};
  (world as any).getAllPlayers=()=>[player];f.state.online.set(player.id,{account:'victim',player} as any);
  const audits=countAudits(f),coordinator=f.state.combatLog!.coordinator,reconnects:string[]=[];
  const reconnect=coordinator.reconnect.bind(coordinator);
  coordinator.reconnect=((id:string)=>{reconnects.push(id);return reconnect(id);}) as typeof coordinator.reconnect;
  f.intervals[0]();f.flush();
  assert.ok(audits()>=1,'pending record: readiness is audited');
  assert.deepEqual(reconnects,['reconnected'],'the interval drives the reconnect for the READY record');
 }finally{f.cleanup();}
});
