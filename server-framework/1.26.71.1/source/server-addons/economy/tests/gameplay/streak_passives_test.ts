import {test} from 'node:test';
import assert from 'node:assert/strict';
import {system} from '@minecraft/server';
import {StreakPassives} from '../../src/runtime/streak_passives.js';
import {combatEffectsFor,type EffectPlayer} from '../../src/runtime/owned_combat_effects.js';
function fixture(){
 (system as any).currentTick=0;const properties=new Map<string,unknown>(),effects=new Map<string,{amplifier:number;expires:number}>(),writes:string[]=[];
 const player:EffectPlayer={isValid:true,getEffect:id=>{const e=effects.get(id);return e&&e.expires>system.currentTick?{amplifier:e.amplifier,duration:e.expires-system.currentTick}:undefined;},
  addEffect:(id,duration,options)=>{writes.push('add:'+id);effects.set(id,{amplifier:options.amplifier,expires:system.currentTick+duration});},removeEffect:id=>{writes.push('remove:'+id);effects.delete(id);},getDynamicProperty:id=>properties.get(id),setDynamicProperty:(id,value)=>{value===undefined?properties.delete(id):properties.set(id,value);}};
 return {player,effects,writes,service:new StreakPassives()};
}
test('financial streak5 grants both passives, preserves stronger potions and renews near expiry',()=>{
 const f=fixture();f.player.addEffect('speed',400,{amplifier:1});f.service.update(f.player,5,false,true);
 assert.equal(f.player.getEffect('speed')!.amplifier,1);assert.equal(f.player.getEffect('night_vision')!.duration,200);
 const count=f.writes.length;(system as any).currentTick=20;f.service.update(f.player,5,false,true);assert.equal(f.writes.length,count);
 (system as any).currentTick=180;f.service.update(f.player,5,false,true);assert.equal(f.player.getEffect('night_vision')!.duration,200);
});
test('arena suppresses our passive grants, keeps ordinary potions, and returning restores eligibility',()=>{
 const f=fixture();f.player.addEffect('speed',400,{amplifier:1});f.service.update(f.player,7,false,true);f.service.update(f.player,7,true,true);
 assert.equal(f.player.getEffect('night_vision'),undefined);assert.equal(f.player.getEffect('speed')!.amplifier,1);
 f.service.update(f.player,7,false,true);assert.ok(f.player.getEffect('night_vision'));
});
test('streak reset removes passive grants without manufacturing eligibility or stripping outside effects',()=>{
 const f=fixture();f.service.update(f.player,5,false,true);f.service.update(f.player,0,false,true);assert.equal(f.player.getEffect('speed'),undefined);assert.equal(f.player.getEffect('night_vision'),undefined);
 f.player.addEffect('speed',100,{amplifier:0});f.service.update(f.player,3,false,true);assert.equal(f.player.getEffect('speed')!.duration,100);
});

test('streak cosmetics follow movement and tiers, suppress arena including admission, and recover without a stale trail',()=>{
 const f=fixture(),particles:string[]=[];
 const player=Object.assign(f.player,{location:{x:0,y:64,z:0},dimension:{id:'minecraft:overworld',spawnParticle:(id:string)=>{particles.push(id);}}});
 f.service.update(player,2,false,true);player.location.x=1;f.service.update(player,2,false,true);assert.deepEqual(particles,[]);
 player.location.x=2;f.service.update(player,3,false,true);assert.deepEqual(particles,['economy:white_wind_trail']);
 particles.length=0;f.service.update(player,3,false,true);assert.deepEqual(particles,[],'stationary wind is not a trail');
 player.location.x=3;f.service.update(player,5,false,true);assert.deepEqual(particles,['economy:white_wind_trail'],'the Rampage fiery aura was removed');
 particles.length=0;player.location.x=4;f.service.update(player,7,true,true);assert.deepEqual(particles,[],'no wilderness cosmetics for arena-admitted fighters');
 player.location.x=100;f.service.update(player,7,false,true);assert.deepEqual(particles,[],'arena exit establishes a new trail origin');
 player.location.x=101;f.service.update(player,7,false,true);assert.deepEqual(particles,['economy:white_wind_trail']);particles.length=0;
 player.location.x=102;f.service.update(player,7,false,false);assert.deepEqual(particles,[],'unknown zone cannot authorize effects');
 f.service.update(player,0,false,true);assert.deepEqual(particles,[],'reset stops both cosmetics');
});
test('particle rendering failure cannot block passive entitlement or turn a cosmetic into a financial failure',()=>{
 const f=fixture();const player=Object.assign(f.player,{location:{x:0,y:64,z:0},dimension:{id:'minecraft:overworld',spawnParticle:()=>{throw Error('unavailable render context');}}});
 assert.doesNotThrow(()=>f.service.update(player,5,false,true));assert.ok(player.getEffect('night_vision'));assert.ok(player.getEffect('speed'));
});

test('retirement removes lingering owned kill Speed and Absorption while leaving unrelated potions',()=>{
 const three=fixture();
 three.service.update(three.player,3,false,true);
 combatEffectsFor(three.player).apply('speed',100,0);
 three.service.update(three.player,0,false,true);
 assert.equal(three.player.getEffect('speed'),undefined);

 const seven=fixture();
 seven.player.addEffect('speed',500,{amplifier:1});
 seven.service.update(seven.player,7,false,true);
 combatEffectsFor(seven.player).apply('absorption',600,0,true);
 seven.service.update(seven.player,0,false,true);
 assert.equal(seven.player.getEffect('absorption'),undefined);
 assert.equal(seven.player.getEffect('night_vision'),undefined);
 assert.equal(seven.player.getEffect('speed')?.amplifier,1);
});

test('Rampage holds Speed II and Night Vision; Thunderclap adds Strength I, which leaves when the streak drops below 7',()=>{
 const f=fixture();f.service.update(f.player,5,false,true);
 assert.equal(f.player.getEffect('speed')!.amplifier,1);assert.ok(f.player.getEffect('night_vision'));assert.equal(f.player.getEffect('strength'),undefined);
 f.service.update(f.player,7,false,true);assert.equal(f.player.getEffect('strength')!.amplifier,0);assert.equal(f.player.getEffect('strength')!.duration,200);
 f.service.update(f.player,6,false,true);assert.equal(f.player.getEffect('strength'),undefined);assert.equal(f.player.getEffect('speed')!.amplifier,1);
 f.service.update(f.player,7,false,true);f.service.update(f.player,7,true,true);assert.equal(f.player.getEffect('strength'),undefined,'Colosseum removes Strength');
 f.service.update(f.player,7,false,true);f.service.update(f.player,0,false,true);
 for(const id of ['speed','night_vision','strength'])assert.equal(f.player.getEffect(id),undefined);
});
test('an outside Strength potion is never stripped by the streak passive',()=>{
 const f=fixture();f.player.addEffect('strength',1200,{amplifier:1});
 f.service.update(f.player,7,false,true);f.service.update(f.player,0,false,true);
 assert.equal(f.player.getEffect('strength')!.amplifier,1);
});
test('the Strength lease lives in its own property so older builds still read the base lease record',()=>{
 const f=fixture(),props=new Map<string,unknown>();
 f.player.getDynamicProperty=id=>props.get(id);f.player.setDynamicProperty=(id,value)=>{value===undefined?props.delete(id):props.set(id,value);};
 f.service.update(f.player,7,false,true);
 const base=String(props.get('economy:combat_effect_leases')??''),strength=String(props.get('economy:combat_effect_leases_strength')??'');
 assert.ok(!base.includes('strength'),'the base record never names Strength');
 assert.ok(strength.includes('strength'));
 assert.ok(base.includes('speed')&&base.includes('night_vision'));
});
