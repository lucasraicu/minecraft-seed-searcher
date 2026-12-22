// Native critical-hit observations, not an invented SDK critical flag.
import {world,system,GameMode,ItemStack,EquipmentSlot} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {MeleeEvidence} from '../../src/runtime/melee_evidence.js';
import {CombatRuntime} from '../../src/runtime/combat_runtime.js';
import {createInitialStreakState} from '../../src/core/streak_powers.js';
import {combatEffectsFor} from '../../src/runtime/owned_combat_effects.js';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
system.run(async()=>{
 const receipt={probe:'native-melee-critical-v1',status:'FAIL',cases:[],errors:[],observationsOnly:true,liveWorldModified:false};let a,b,active;const evidence=new MeleeEvidence();let runtime;
 const before=event=>{if(event.hurtEntity.id!==b?.id||event.damageSource.damagingEntity?.id!==a?.id||!active)return;const state={riding:!!a.getComponent('minecraft:riding')?.entityRidingOn,onGround:a.isOnGround,falling:a.isFalling,climbing:a.isClimbing,inWater:a.isInWater,flying:a.isFlying,gliding:a.isGliding,sprinting:a.isSprinting,velocityY:a.getVelocity().y,blindness:!!a.getEffect('blindness')};evidence.capture(a.id,b.id,event.damage,system.currentTick,state);active.hits.push({damage:event.damage,targetRawHealth:b.getComponent('minecraft:health').currentValue,cause:event.damageSource.cause,onGround:a.isOnGround,falling:a.isFalling,climbing:a.isClimbing,inWater:a.isInWater,flying:a.isFlying,gliding:a.isGliding,sprinting:a.isSprinting,velocityY:a.getVelocity().y,blindness:!!a.getEffect('blindness')});};
 const after=event=>{if(event.hurtEntity.id!==b?.id||event.damageSource.damagingEntity?.id!==a?.id||!active)return;const critical=evidence.consume(a.id,b.id,event.damage,system.currentTick);const result=runtime.handlePlayerMeleeAttack({attackerId:a.id,targetId:b.id,attackerLocation:a.location,targetLocation:b.location,dimension:a.dimension.id,isJumpCrit:critical});active.criticalConsumed=critical;active.slownessApplied=result.hitEffects.inflictSlowness&&b.getEffect('slowness')?.amplifier===0;active.slownessDuration=b.getEffect('slowness')?.duration;};
 const melee=event=>{if(event.damagingEntity.id===a?.id&&event.hitEntity.id===b?.id&&active)active.meleeEvents++;};
 try{
  const dimension=world.getDimension('minecraft:overworld');await world.tickingAreaManager.createTickingArea('melee_critical',{dimension,from:{x:96,y:64,z:96},to:{x:143,y:100,z:143}});await wait(3);
  for(let x=118;x<=128;x++)for(let z=118;z<=124;z++)dimension.getBlock({x,y:79,z}).setType('minecraft:stone');
  a=gameTest.spawnSimulatedPlayer({dimension,x:120,y:80,z:120},'CriticalNativeA',GameMode.Survival);b=gameTest.spawnSimulatedPlayer({dimension,x:122,y:80,z:120},'CriticalNativeB',GameMode.Survival);await wait(3);
  a.getComponent('minecraft:equippable').setEquipment(EquipmentSlot.Mainhand,new ItemStack('minecraft:iron_sword',1));
  runtime=new CombatRuntime(undefined,{setOnFire:()=>{},applyEffect:(id,name,ticks,amplifier)=>combatEffectsFor(b).apply(name,ticks,amplifier)});runtime.setStreakState(a.id,{...createInitialStreakState(a.id),currentStreak:7});
  world.afterEvents.entityHurt.subscribe(after);world.beforeEvents.entityHurt.subscribe(before);world.afterEvents.entityHitEntity.subscribe(melee);
  for(const config of [{id:'ground',falling:false},{id:'falling',falling:true},{id:'falling-blind',falling:true,blind:true},{id:'ground-blind',falling:false,blind:true},{id:'falling-sprint',falling:true,sprint:true},{id:'ground-sprint',falling:false,sprint:true}]){
   active=undefined;a.isSprinting=false;b.removeEffect('slowness');a.removeEffect('blindness');a.teleport({x:120,y:80,z:120},{dimension});b.teleport({x:122,y:80,z:120},{dimension});a.getComponent('minecraft:health').setCurrentValue(20);b.getComponent('minecraft:health').setCurrentValue(20);await wait(15);
   if(config.blind)a.addEffect('blindness',200,{amplifier:0,showParticles:false});
   if(config.falling){a.teleport({x:120,y:82,z:120},{dimension});for(let tick=0;tick<10;tick++){await wait(1);if(a.isFalling&&a.getVelocity().y<0)break;}}
   a.isSprinting=config.sprint===true;
   active={id:config.id,hits:[],meleeEvents:0,preAttack:{onGround:a.isOnGround,falling:a.isFalling,velocityY:a.getVelocity().y}};
   active.attackAccepted=a.attackEntity(b);await wait(2);active.healthAfter=b.getComponent('minecraft:health').currentValue;
   if(active.attackAccepted!==true||active.hits.length!==1||active.meleeEvents!==1)throw Error('Native melee sample missing:'+JSON.stringify(active));if(active.slownessApplied&&(active.slownessDuration<29||active.slownessDuration>30))throw Error('Native Thunderclap duration differs');if(active.criticalConsumed!==(config.falling&&!config.blind)||active.slownessApplied!==(config.falling&&!config.blind))throw Error('Confirmed critical/slowness bridge mismatch:'+JSON.stringify(active));receipt.cases.push(active);
  }
  receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{world.afterEvents.entityHurt.unsubscribe(after);world.beforeEvents.entityHurt.unsubscribe(before);world.afterEvents.entityHitEntity.unsubscribe(melee);try{a?.disconnect();b?.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
