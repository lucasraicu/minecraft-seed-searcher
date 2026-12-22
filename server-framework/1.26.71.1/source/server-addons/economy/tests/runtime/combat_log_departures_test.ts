import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CombatLogDepartures} from '../../src/runtime/combat_log_departures.js';
const observation={accountId:'victim',sessionId:'native-session',lifeSequence:1,location:{dimension:'minecraft:overworld',x:10,y:65,z:20},inArena:false};
test('only accepted damage tags both participants; exact ten-second expiry and arena exclusion',()=>{
 for(const [at,inArena,expected] of [[9999,false,1],[10000,false,0],[9999,true,0]] as const){
  const capture=new CombatLogDepartures(),saved:unknown[]=[],queued:Array<()=>void>=[];
  capture.acceptedHit('hunter','victim',0);capture.beforeLeave('entity', {...observation,inArena},at);
  capture.afterLeave('entity',fn=>queued.push(fn),d=>saved.push(d));assert.equal(saved.length,0);
  queued.forEach(fn=>fn());assert.equal(saved.length,expected);
 }
});
test('before-leave only snapshots; missing before-leave does not infer a penalty from an absent player',()=>{
 const capture=new CombatLogDepartures(),saved:unknown[]=[];capture.acceptedHit('hunter','victim',0);
 capture.afterLeave('entity',fn=>fn(),d=>saved.push(d));assert.equal(saved.length,0);
 capture.beforeLeave('entity',observation,1);assert.equal(saved.length,0);
});
test('shutdown before writable confirmation cancels departed candidates and scheduled work',()=>{
 for(const beforeAfter of [true,false]){
  const capture=new CombatLogDepartures(),queued:Array<()=>void>=[],saved:unknown[]=[];
  capture.acceptedHit('hunter','victim',0);capture.beforeLeave('entity',observation,1);
  if(beforeAfter)capture.shutdown();capture.afterLeave('entity',fn=>queued.push(fn),d=>saved.push(d));
  capture.shutdown();queued.forEach(fn=>fn());assert.equal(saved.length,0);
 }
});
test('one actual departure confirms once with its original dimension/location/session even when observations mutate',()=>{
 const capture=new CombatLogDepartures(),queued:Array<()=>void>=[],saved:any[]=[],copy=structuredClone(observation);
 capture.acceptedHit('hunter','victim',1000);capture.beforeLeave('entity',copy,1001);copy.location.x=100;
 capture.afterLeave('entity',fn=>queued.push(fn),d=>saved.push(d));capture.afterLeave('entity',fn=>queued.push(fn),d=>saved.push(d));queued.forEach(fn=>fn());
 assert.equal(saved.length,1);assert.equal(saved[0].location.x,10);assert.equal(saved[0].sessionId,'native-session');
 capture.beforeLeave('new-entity',copy,1002);capture.afterLeave('new-entity',fn=>fn(),d=>saved.push(d));assert.equal(saved.length,1);
});
test('new accepted hits refresh both players; clock regression and excessive live tag capacity reject',()=>{
 const capture=new CombatLogDepartures(2),saved:any[]=[];capture.acceptedHit('hunter','victim',0);capture.acceptedHit('victim','hunter',9000);
 assert.throws(()=>capture.acceptedHit('hunter','victim',8999),/regressed/);assert.throws(()=>capture.acceptedHit('third','victim',9001),/capacity/);
 capture.beforeLeave('hunter-entity',{...observation,accountId:'hunter'},10000);capture.afterLeave('hunter-entity',fn=>fn(),d=>saved.push(d));
 assert.equal(saved.length,1);assert.equal(saved[0].opponentAccountId,'victim');assert.equal(saved[0].lastAcceptedHitAt,9000);
});
test('actual death clears stale tags and before-leave candidates',()=>{
 const capture=new CombatLogDepartures(),saved:unknown[]=[];capture.acceptedHit('hunter','victim',0);capture.beforeLeave('entity',observation,1);
 capture.clearAfterDeath('victim');capture.afterLeave('entity',fn=>fn(),d=>saved.push(d));assert.equal(saved.length,0);
});
test('actual death arriving after playerLeave but before its writable confirmation cancels the pending penalty',()=>{
 const capture=new CombatLogDepartures(),saved:unknown[]=[],queued:Array<()=>void>=[];
 capture.acceptedHit('hunter','victim',0);capture.beforeLeave('entity',observation,1);
 capture.afterLeave('entity',fn=>queued.push(fn),d=>saved.push(d));capture.clearAfterDeath('victim');
 queued.forEach(fn=>fn());assert.equal(saved.length,0);
});
