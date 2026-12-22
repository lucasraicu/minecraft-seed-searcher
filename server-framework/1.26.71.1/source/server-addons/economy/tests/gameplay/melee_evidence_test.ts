import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MeleeEvidence,qualifiedFallingCritical,type CriticalState} from '../../src/runtime/melee_evidence.js';
const falling:CriticalState={onGround:false,falling:true,climbing:false,inWater:false,flying:false,gliding:false,sprinting:false,blindness:false,riding:false,velocityY:-.0784};
test('observed falling state qualifies; grounded, blinded and unknown states do not',()=>{
 assert.equal(qualifiedFallingCritical(falling),true);assert.equal(qualifiedFallingCritical({...falling,sprinting:true}),true);assert.equal(qualifiedFallingCritical({...falling,onGround:true,falling:false,velocityY:0}),false);assert.equal(qualifiedFallingCritical({...falling,blindness:true}),false);
 for(const key of ['onGround','falling','climbing','inWater','flying','gliding','sprinting','blindness','riding','velocityY'] as const)assert.equal(qualifiedFallingCritical({...falling,[key]:undefined}),false);
 for(const key of ['climbing','inWater','flying','gliding','riding'] as const)assert.equal(qualifiedFallingCritical({...falling,[key]:true}),false);
});
test('critical observation must match a confirmed damaging hit once within the tick window',()=>{
 const evidence=new MeleeEvidence();evidence.capture('a','b',10.5,100,falling);assert.equal(evidence.consume('a','b',7,100),false);assert.equal(evidence.consume('a','b',10.5,101),true);assert.equal(evidence.consume('a','b',10.5,101),false);
 evidence.capture('a','b',10.5,100,falling);assert.equal(evidence.consume('a','b',10.5,103),false);
});
test('ambiguous equal-damage samples cannot manufacture a critical hit',()=>{
 const evidence=new MeleeEvidence();evidence.capture('a','b',7,100,falling);evidence.capture('a','b',7,100,{...falling,onGround:true});assert.equal(evidence.consume('a','b',7,100),false);assert.equal(evidence.consume('a','b',7,100),false);
});
