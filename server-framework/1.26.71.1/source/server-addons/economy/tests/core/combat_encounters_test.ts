import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CombatEncounters,validateEncounter} from '../../src/core/combat_encounters.js';
test('retaliation refreshes the same encounter without replacing the first attacker',()=>{
 const tracker=new CombatEncounters();tracker.hit('hunter','outlaw',1,2,1000);tracker.hit('outlaw','hunter',2,1,2000);
 assert.deepEqual(tracker.evidence('outlaw','hunter',2001),{initiator:'hunter',defender:'outlaw',initiatorLife:1,defenderLife:2,startedAt:1000,lastHitAt:2000});
});
test('expiry and respawn start a new encounter rather than inheriting a prior role',()=>{
 const tracker=new CombatEncounters();tracker.hit('hunter','outlaw',1,1,1000);assert.equal(tracker.evidence('hunter','outlaw',11000),undefined);
 tracker.hit('outlaw','hunter',1,1,11000);assert.equal(tracker.evidence('hunter','outlaw',11001)!.initiator,'outlaw');
 tracker.hit('hunter','outlaw',2,1,12000);assert.equal(tracker.evidence('hunter','outlaw',12001)!.initiator,'hunter');
});
test('pair identity is unambiguous and returned evidence cannot mutate the tracker',()=>{
 const tracker=new CombatEncounters();tracker.hit('a:b','c',1,1,1000);tracker.hit('a','b:c',1,1,1000);
 const evidence=tracker.evidence('a:b','c',1001)!;evidence.initiator='forged';assert.equal(tracker.evidence('a:b','c',1002)!.initiator,'a:b');assert.equal(tracker.evidence('a','b:c',1002)!.initiator,'a');
 assert.throws(()=>validateEncounter({...evidence,initiator:'c',defender:'c'}),/Invalid/);
});
test('clock regression cannot reverse the initiating role',()=>{
 const tracker=new CombatEncounters();tracker.hit('hunter','outlaw',1,1,2000);assert.throws(()=>tracker.hit('outlaw','hunter',1,1,1999),/clock regressed/);assert.equal(tracker.evidence('hunter','outlaw',2001)!.initiator,'hunter');
});

test('competitive counter expires one minute from the latest hunter hit; target hits never refresh it',()=>{
 const tracker=new CombatEncounters();
 tracker.hit('hunter','target',1,2,1000,3);tracker.hit('target','hunter',2,1,55000);
 assert.equal(tracker.evidence('hunter','target',60999)?.lastHitAt,1000);
 tracker.hit('hunter','target',1,2,60000,3);
 assert.equal(tracker.evidence('hunter','target',119999)?.huntEpisode,3);
 assert.equal(tracker.evidence('hunter','target',120000),undefined);
 tracker.hit('hunter','target',1,2,130000,3);
 assert.equal(tracker.counters(131000,()=>false).length,0);
 assert.equal(tracker.evidence('hunter','target',131100),undefined);
});
