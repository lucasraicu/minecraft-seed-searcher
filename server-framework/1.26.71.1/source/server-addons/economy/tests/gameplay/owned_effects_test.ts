import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OwnedCombatEffects,type EffectPlayer} from '../../src/runtime/owned_combat_effects.js';
function fixture(){
 let tick=100;const props=new Map<string,unknown>(),effects=new Map<string,{amplifier:number;expires:number}>(),writes:string[]=[];
 const player:EffectPlayer={isValid:true,getDynamicProperty:id=>props.get(id),setDynamicProperty:(id,value)=>{value===undefined?props.delete(id):props.set(id,value);},
  getEffect:id=>{const e=effects.get(id);return e&&e.expires>tick?{amplifier:e.amplifier,duration:e.expires-tick}:undefined;},
  addEffect:(id,ticks,options)=>{writes.push(`add:${id}`);effects.set(id,{amplifier:options.amplifier,expires:tick+ticks});},removeEffect:id=>{writes.push(`remove:${id}`);effects.delete(id);}};
 const controller=new OwnedCombatEffects(player,'boot1',()=>tick);return {player,controller,effects,props,writes,advance:(ticks:number)=>{tick+=ticks;},clock:()=>tick};
}
test('arena suppression leaves unrelated potion effects intact and removes only leased power effects',()=>{
 const f=fixture();f.player.addEffect('speed',400,{amplifier:2});f.controller.suppress('speed');assert.equal(f.player.getEffect('speed')!.amplifier,2);
 f.controller.apply('night_vision',600,0);f.controller.suppress('night_vision');assert.equal(f.player.getEffect('night_vision'),undefined);assert.equal(f.player.getEffect('speed')!.duration,400);
});
test('short stronger owned overlay restores the original weaker potion for its remaining duration',()=>{
 const f=fixture();f.player.addEffect('speed',400,{amplifier:0});f.controller.apply('speed',80,1);f.advance(81);f.controller.maintain();
 assert.deepEqual(f.player.getEffect('speed'),{amplifier:0,duration:319});
});
test('arena suppression restores an overwritten external potion without resetting its duration',()=>{
 const f=fixture();f.player.addEffect('speed',400,{amplifier:0});f.controller.apply('speed',80,1);f.advance(20);f.controller.suppress('speed');
 assert.deepEqual(f.player.getEffect('speed'),{amplifier:0,duration:380});
});
test('a stronger external replacement is never stripped by an old lease',()=>{
 const f=fixture();f.controller.apply('speed',80,0);f.advance(10);f.player.addEffect('speed',200,{amplifier:2});f.controller.suppress('speed');
 assert.deepEqual(f.player.getEffect('speed'),{amplifier:2,duration:200});assert.equal(f.writes.filter(v=>v.startsWith('remove')).length,0);
});
test('interrupted native write stays ambiguous and cannot authorize cleanup',()=>{
 const f=fixture(),native=f.player.addEffect;f.player.addEffect=(...args)=>{native(...args);throw Error('write then throw');};
 assert.throws(()=>f.controller.apply('speed',80,0),/write then throw/);assert.throws(()=>f.controller.suppress('speed'),/ownership needs recovery/);assert.ok(f.player.getEffect('speed'));
});
test('cold-session ownership remains protected rather than treating an external effect as ours',()=>{
 const f=fixture();f.controller.apply('speed',80,0);const cold=new OwnedCombatEffects(f.player,'boot2',()=>1);
 assert.throws(()=>cold.suppress('speed'),/recovery before arena admission/);assert.ok(f.player.getEffect('speed'));
 f.advance(81);cold.suppress('speed');assert.equal(f.props.size,0);
});
test('failed ownership intent prevents native writes',()=>{
 const f=fixture();f.player.setDynamicProperty=()=>{throw Error('storage unavailable');};assert.throws(()=>f.controller.apply('speed',80,0),/storage unavailable/);assert.equal(f.writes.length,0);
});

test('ambiguous same-amplifier timer drift cannot authorize cleanup or a fresh power write',()=>{
 const f=fixture();f.controller.apply('speed',80,0);f.advance(10);f.player.addEffect('speed',200,{amplifier:0});
 assert.throws(()=>f.controller.suppress('speed'),/ownership needs recovery/);assert.deepEqual(f.player.getEffect('speed'),{amplifier:0,duration:200});
 assert.throws(()=>f.controller.apply('speed',300,0),/ownership needs recovery/);
});
test('confirmed respawn discards prior-life baselines without touching new external effects',()=>{
 const f=fixture();f.player.addEffect('speed',400,{amplifier:0});f.controller.apply('speed',80,1);f.effects.clear();f.controller.forgetAfterDeath();
 f.player.addEffect('speed',200,{amplifier:2});f.advance(100);f.controller.maintain();assert.deepEqual(f.player.getEffect('speed'),{amplifier:2,duration:100});assert.equal(f.props.size,0);
});

test('absorption refresh removes the old shield before adding the fixed replacement',()=>{
 const f=fixture();f.controller.apply('absorption',600,0,true);f.advance(10);f.controller.apply('absorption',600,0,true);
 assert.deepEqual(f.writes,['add:absorption','remove:absorption','add:absorption']);assert.deepEqual(f.player.getEffect('absorption'),{amplifier:0,duration:600});
});

test('old boot with an overwritten baseline recovers only after native expiry',()=>{
 const f=fixture();f.player.addEffect('speed',400,{amplifier:0});f.controller.apply('speed',80,1);
 const cold=new OwnedCombatEffects(f.player,'boot2',f.clock);
 f.player.addEffect('speed',90,{amplifier:2});
 const writes=f.writes.length;cold.maintain();
 assert.throws(()=>cold.suppress('speed'),/recovery/);
 f.advance(91);cold.maintain();assert.equal(f.props.size,0);assert.equal(f.writes.length,writes);
 cold.apply('speed',60,1);assert.equal(f.player.getEffect('speed')!.amplifier,1);
});
