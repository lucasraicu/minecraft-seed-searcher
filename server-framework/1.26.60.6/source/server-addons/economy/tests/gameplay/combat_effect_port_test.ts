import {streakKillRewards,createInitialStreakState} from '../../src/core/streak_powers.js';
import {PlayerPermissionLevel,world} from '@minecraft/server';
import {configureTestStreak,testStreakTier,testPhoenixState,consumeTestPhoenix,clearTestStreak} from '../../src/gameplay/streak_test_mode.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {NativeCombatEffects,type RewardPlayer} from '../../src/runtime/combat_effects.js';
import type {CombatEffectRecord} from '../../src/core/combat_effects.js';
function fixture(){
 const attributes=new Map(['minecraft:health','minecraft:player.hunger','minecraft:player.saturation'].map(id=>[id,{currentValue:8,effectiveMax:20,setCurrentValue(value:number){this.currentValue=value;}}]));
 const effects=new Map<string,{amplifier:number;duration:number}>(),writes:string[]=[];
 const properties=new Map<string,unknown>();
 const player:RewardPlayer={getDynamicProperty:id=>properties.get(id),setDynamicProperty:(id,value)=>{if(value===undefined)properties.delete(id);else properties.set(id,value);},removeEffect:id=>effects.delete(id),id:'native-owner',isValid:true,getComponent:id=>attributes.get(id),getEffect:id=>effects.get(id),addEffect:(id,duration,options)=>{writes.push(id);effects.set(id,{duration,amplifier:options.amplifier});}};
 let online=true;const port=new NativeCombatEffects(()=>online?player:undefined);
 const record:CombatEffectRecord={key:'effect',id:'kill',owner:'owner',lifeSequence:1,status:'PENDING',kind:'KILL_REWARDS',createdAt:1000,rewards:{speedGranted:true,speedLevel:1,speedDurationSeconds:5,hungerRefilled:true,saturationRefilled:true,absorptionGranted:true,absorptionHearts:2,absorptionHp:4,absorptionDurationSeconds:30,absorptionRefreshOnly:false}};
 return {attributes,effects,writes,player,port,record,offline:()=>{online=false;}};
}
test('native queued reward preflights hunger and saturation, respects deadlines and preserves stronger potion effects',()=>{
 const f=fixture();f.effects.set('speed',{amplifier:1,duration:200});
 const plan=f.port.prepare(f.record,2000)!;assert.equal(f.writes.length,0);assert.equal(plan.execute(),'APPLIED');
 assert.equal(f.attributes.get('minecraft:player.hunger')!.currentValue,20);assert.equal(f.attributes.get('minecraft:player.saturation')!.currentValue,20);
 assert.deepEqual(f.effects.get('speed'),{amplifier:1,duration:200});assert.deepEqual(f.effects.get('absorption'),{amplifier:0,duration:580});
});
test('disconnect between prepared intent and execution produces no native writes',()=>{
 const f=fixture(),plan=f.port.prepare(f.record,1001)!;f.offline();assert.equal(plan.execute(),'NO_EFFECT');assert.equal(f.writes.length,0);assert.equal(f.attributes.get('minecraft:player.hunger')!.currentValue,8);
});
test('missing saturation preflight prevents a partial hunger refill',()=>{
 const f=fixture();f.attributes.delete('minecraft:player.saturation');assert.equal(f.port.prepare(f.record,1001),undefined);assert.equal(f.attributes.get('minecraft:player.hunger')!.currentValue,8);
});
test('counter heal clamps to actual effective maximum and refuses a dead player',()=>{
 const f=fixture();const record={...f.record,kind:'COUNTER_HEAL',healHp:6} as CombatEffectRecord;
 f.attributes.get('minecraft:health')!.currentValue=18;assert.equal(f.port.prepare(record,1001)!.execute(),'APPLIED');assert.equal(f.attributes.get('minecraft:health')!.currentValue,20);
 f.attributes.get('minecraft:health')!.currentValue=0;assert.equal(f.port.prepare(record,1002),undefined);
});
test('stale prepared health is rejected before any native mutation',()=>{
 const f=fixture();const record={...f.record,kind:'COUNTER_HEAL',healHp:6} as CombatEffectRecord,plan=f.port.prepare(record,1001)!;
 f.attributes.get('minecraft:health')!.currentValue=3;assert.equal(plan.execute(),'NO_EFFECT');assert.equal(f.attributes.get('minecraft:health')!.currentValue,3);
});
test('same-level absorption refresh refills shield while retaining the longer remaining duration',()=>{
 const f=fixture();f.effects.set('absorption',{amplifier:0,duration:1000});
 assert.equal(f.port.prepare(f.record,1001)!.execute(),'APPLIED');assert.equal(f.writes.filter(id=>id==='absorption').length,1);assert.deepEqual(f.effects.get('absorption'),{amplifier:0,duration:1000});
});
test('Adrenaline overlays a longer SpeedI potion with only five seconds of SpeedII and does not heal',()=>{
 const f=fixture();f.effects.set('speed',{amplifier:0,duration:400});
 const record:CombatEffectRecord={key:'dash',id:'dash',owner:'owner',lifeSequence:1,status:'PENDING',kind:'ADRENALINE',createdAt:1000};
 assert.equal(f.port.prepare(record,1000)!.execute(),'APPLIED');
 assert.deepEqual(f.effects.get('speed'),{amplifier:1,duration:100});
 assert.equal(f.attributes.get('minecraft:health')!.currentValue,8);
 assert.equal(f.attributes.get('minecraft:player.hunger')!.currentValue,8);
 assert.deepEqual(f.writes,['speed']);
});
test('Adrenaline preserves stronger ordinary speed and refuses a dead target',()=>{
 const f=fixture();f.effects.set('speed',{amplifier:2,duration:400});
 const record:CombatEffectRecord={key:'dash',id:'dash',owner:'owner',lifeSequence:1,status:'PENDING',kind:'ADRENALINE',createdAt:1000};
 assert.equal(f.port.prepare(record,1000)!.execute(),'APPLIED');assert.deepEqual(f.effects.get('speed'),{amplifier:2,duration:400});assert.equal(f.writes.length,0);
 f.attributes.get('minecraft:health')!.currentValue=0;assert.equal(f.port.prepare(record,1000),undefined);
});
test('clock rollback cannot extend a five-second activation into a longer grant',()=>{
 const f=fixture(),record:CombatEffectRecord={key:'dash',id:'dash',owner:'owner',lifeSequence:1,status:'PENDING',kind:'ADRENALINE',createdAt:1000};
 assert.equal(f.port.prepare(record,999),undefined);assert.equal(f.writes.length,0);
 assert.equal(f.port.prepare(record,2000)!.execute(),'APPLIED');assert.deepEqual(f.effects.get('speed'),{amplifier:1,duration:80});
});

test('tiers 3, 5 and 7 apply their actual kill-effect recipe and read back hunger and duration',()=>{
 for(const streak of [3,5,7]){
  const f=fixture();
  assert.equal(f.port.prepare({...f.record,streak,rewards:streakKillRewards(streak)!},1000)!.execute(),'APPLIED');
  assert.equal(f.attributes.get('minecraft:player.hunger')!.currentValue,20);
  assert.equal(f.attributes.get('minecraft:player.saturation')!.currentValue,20);
  // Tiers 5 and 7 refill hunger and saturation only; the on-kill absorption shield was removed.
  assert.deepEqual([...f.effects.entries()],streak===3?[['speed',{amplifier:0,duration:100}]]:[]);
 }
});
test('default-off operator test overlay does not write a saved streak and spends its own test Phoenix once',()=>{
 const f=fixture(),target=Object.assign(f.player,{name:'Tester'}),saved=createInitialStreakState('account');
 const operator={id:'operator',name:'Op',isValid:true,playerPermissionLevel:PlayerPermissionLevel.Member};
 try{
  assert.throws(()=>configureTestStreak(operator as any,target as any,'enable',false),/operator/);
  operator.playerPermissionLevel=PlayerPermissionLevel.Operator;
  assert.throws(()=>configureTestStreak(operator as any,target as any,'7',true),/Enable/);
  configureTestStreak(operator as any,target as any,'enable',false);
  assert.throws(()=>configureTestStreak(operator as any,target as any,'7',false),/wilderness/);
  configureTestStreak(operator as any,target as any,'7',true);
  assert.equal(testPhoenixState(target as any,saved)?.phoenixAvailable,true);
  consumeTestPhoenix(target as any);
  assert.equal(testPhoenixState(target as any,saved)?.phoenixAvailable,false);
  assert.throws(()=>consumeTestPhoenix(target as any),/unavailable/);
  assert.equal(saved.currentStreak,0);
  assert.equal(saved.slayerKillsTotal,0);
  assert.equal(saved.phoenixAvailable,false);
  configureTestStreak(operator as any,target as any,'0',true);
  assert.equal(testStreakTier(target),undefined);
  assert.equal(f.effects.get('absorption'),undefined);
  configureTestStreak(operator as any,target as any,'disable',false);
 }finally{clearTestStreak(target.id);world.setDynamicProperty('economy:streak_test_world',undefined);}
});
