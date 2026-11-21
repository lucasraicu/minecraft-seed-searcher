// Disposable observations for supported attributes, effect precedence and totem ordering.
import {world,system,GameMode,ItemStack,EquipmentSlot,EntityDamageCause} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
import {NativeCombatEffects} from '../../src/runtime/combat_effects.js';
import {prepareTrophy} from '../../src/runtime/combat_trophies.js';
import {combatEffectsFor} from '../../src/runtime/owned_combat_effects.js';
import {StreakPassives} from '../../src/runtime/streak_passives.js';
import {PhoenixInterceptions} from '../../src/runtime/phoenix_interceptions.js';
import {PhoenixRecovery} from '../../src/core/phoenix_recovery.js';
import {CombatServices} from '../../src/core/combat_services.js';
import {FinancialGateway} from '../../src/core/financial_gateway.js';
import {EconomyEngine} from '../../src/core/engine.js';
import {WorldStoragePort} from '../../src/runtime/storage.js';
import {MinecraftInventory} from '../../src/runtime/inventory.js';
import {CombatRuntime} from '../../src/runtime/combat_runtime.js';
import {createBedrockCombatEnvironmentPort} from '../../src/gameplay/combat_integration.js';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
const assert=(value,message)=>{if(!value)throw Error(message);};
const effect=(player,id)=>{const value=player.getEffect(id);return value?{amplifier:value.amplifier,duration:value.duration}:null;};
system.run(async()=>{
 const receipt={probe:'native-power-capabilities-v1',status:'FAIL',checks:{},observations:{},errors:[],liveWorldModified:false};
 let a,b,unsubscribe;
 try{
  const dimension=world.getDimension('minecraft:overworld');await world.tickingAreaManager.createTickingArea('power_capabilities',{dimension,from:{x:96,y:64,z:96},to:{x:143,y:110,z:143}});await wait(3);
  for(let x=118;x<=124;x++)for(let z=118;z<=124;z++)dimension.getBlock({x,y:79,z}).setType('minecraft:stone');
  a=gameTest.spawnSimulatedPlayer({dimension,x:120,y:80,z:120},'PowerNativeA',GameMode.Survival);b=gameTest.spawnSimulatedPlayer({dimension,x:122,y:80,z:120},'PowerNativeB',GameMode.Survival);await wait(3);
  for(const [id,minimum] of [['minecraft:health',1],['minecraft:player.hunger',0],['minecraft:player.saturation',0]]){
   const component=a.getComponent(id);assert(component&&typeof component.setCurrentValue==='function',`Native attribute missing:${id}`);
   const target=Math.max(minimum,Math.min(component.effectiveMax,10));component.setCurrentValue(target);assert(Math.abs(component.currentValue-target)<.001,`Native attribute write failed:${id}`);
  }
  receipt.checks.nativeHealthHungerSaturationReadback=true;
  a.addEffect('speed',200,{amplifier:0,showParticles:false});a.addEffect('speed',10,{amplifier:1,showParticles:false});
  receipt.observations.strongerOverlayImmediate=effect(a,'speed');await wait(12);receipt.observations.underlyingAfterOverlay=effect(a,'speed');
  a.removeEffect('speed');a.addEffect('speed',200,{amplifier:1,showParticles:false});a.addEffect('speed',10,{amplifier:0,showParticles:false});
  receipt.observations.weakerOverlayImmediate=effect(a,'speed');await wait(12);receipt.observations.strongerAfterWeaker=effect(a,'speed');a.removeEffect('speed');
  const nativeEffects=new NativeCombatEffects(owner=>owner==='probe_owner'?a:undefined),rewardNow=Date.now();
  a.getComponent('minecraft:health').setCurrentValue(5);
  const healRecord={key:'probe:heal',id:'heal',owner:'probe_owner',lifeSequence:1,status:'PENDING',kind:'COUNTER_HEAL',healHp:6,createdAt:rewardNow};
  assert(nativeEffects.prepare(healRecord,rewardNow).execute()==='APPLIED'&&a.getComponent('minecraft:health').currentValue===11,'Production counter-heal adapter failed native readback');
  a.getComponent('minecraft:player.hunger').setCurrentValue(1);a.getComponent('minecraft:player.saturation').setCurrentValue(0);
  const killRecord={...healRecord,kind:'KILL_REWARDS',rewards:{speedGranted:true,speedLevel:1,speedDurationSeconds:5,hungerRefilled:true,saturationRefilled:true,absorptionGranted:true,absorptionHearts:2,absorptionHp:4,absorptionDurationSeconds:30,absorptionRefreshOnly:false}};
  assert(nativeEffects.prepare(killRecord,rewardNow).execute()==='APPLIED','Production kill reward native readback failed');
  assert(a.getComponent('minecraft:player.hunger').currentValue===20&&a.getComponent('minecraft:player.saturation').currentValue===20,'Native hunger/saturation reward missing');
  receipt.checks.productionQueuedRewardNativePort=true;
  const refreshController=combatEffectsFor(a);
  a.getComponent('minecraft:health').setCurrentValue(20);refreshController.apply('absorption',600,0,true);await wait(2);
  a.applyDamage(3,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(12);
  refreshController.apply('absorption',600,0,true);await wait(2);
  a.applyDamage(5,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(2);
  assert(a.getComponent('minecraft:health').currentValue===19,'Owned absorption refreshed above fixed4HP shield');
  receipt.checks.nativeOwnedAbsorptionRefreshDoesNotStack=true;

  const inventory=a.getComponent('minecraft:inventory').container;
  for(let slot=0;slot<inventory.size;slot++)inventory.setItem(slot,new ItemStack('minecraft:stone',64));
  const trophy={key:'trophy:probe',poster:'probe_owner',target:'target',hunter:'hunter',streak:7,timestamp:Date.now(),status:'PENDING'};
  const fullTrophy=prepareTrophy(a,trophy,{target:'Target',hunter:'Hunter'},()=>true);
  assert(!fullTrophy.hasCapacity&&fullTrophy.deliver()==='NOT_DELIVERED','Full inventory trophy did not stay pending');
  inventory.setItem(0,undefined);
  const readyTrophy=prepareTrophy(a,trophy,{target:'Target',hunter:'Hunter'},()=>true);
  assert(readyTrophy.hasCapacity&&readyTrophy.deliver()==='DELIVERED','Native trophy delivery/readback failed');
  const head=inventory.getItem(0);assert(head.typeId==='minecraft:player_head'&&head.nameTag.includes('Target')&&head.getLore().some(line=>line.includes('7 Kills')),'Native trophy contents differ');
  receipt.checks.namedTrophyFullInventoryAndDelivery=true;

  receipt.observations.nativeComponentIds=a.getComponents().map(component=>component.typeId);
  receipt.observations.absorptionAttributeCandidates={};
  for(const id of ['minecraft:absorption','minecraft:player.absorption','minecraft:absorption_amount'])try{const c=a.getComponent(id);receipt.observations.absorptionAttributeCandidates[id]=c?{typeId:c.typeId,currentValue:c.currentValue,effectiveMax:c.effectiveMax}:null;}catch(error){receipt.observations.absorptionAttributeCandidates[id]=String(error);}
  a.removeEffect('speed');a.removeEffect('absorption');await wait(2);
  a.getComponent('minecraft:health').setCurrentValue(20);a.addEffect('absorption',200,{amplifier:0,showParticles:false});await wait(2);
  a.applyDamage(3,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(12);
  const shieldFirst=a.getComponent('minecraft:health').currentValue;
  a.addEffect('absorption',200,{amplifier:0,showParticles:false});await wait(2);
  a.applyDamage(3,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(12);
  receipt.observations.sameLevelAbsorptionRefresh={afterFirst:shieldFirst,afterRefreshAndSecond:a.getComponent('minecraft:health').currentValue,effect:effect(a,'absorption')};
  a.removeEffect('absorption');await wait(2);
  receipt.observations.damageCases=[];
  let activeDamageCase;
  const inspectDamage=event=>{
    if(event.hurtEntity.id!==a.id||!activeDamageCase)return;
    const observed=a.getComponent('minecraft:health').currentValue;
    activeDamageCase.eventDamage=event.damage;activeDamageCase.callbackHealth=observed;
    if(observed<=0&&activeDamageCase.id!=='absorption25'){event.cancel=true;activeDamageCase.controlCancelled=true;}
  };
  world.beforeEvents.entityHurt.subscribe(inspectDamage);
  for(const config of [{id:'unarmored11',damage:11},{id:'diamondArmor30',damage:30,armor:true},{id:'absorption25',damage:25,absorption:true}]){
    for(const slot of [EquipmentSlot.Head,EquipmentSlot.Chest,EquipmentSlot.Legs,EquipmentSlot.Feet])a.getComponent('minecraft:equippable').setEquipment(slot,undefined);
    a.removeEffect('absorption');a.removeEffect('resistance');a.getComponent('minecraft:health').setCurrentValue(20);await wait(12);
    if(config.armor)for(const [slot,id] of [[EquipmentSlot.Head,'diamond_helmet'],[EquipmentSlot.Chest,'diamond_chestplate'],[EquipmentSlot.Legs,'diamond_leggings'],[EquipmentSlot.Feet,'diamond_boots']])a.getComponent('minecraft:equippable').setEquipment(slot,new ItemStack('minecraft:'+id,1));
    if(config.absorption){a.addEffect('absorption',200,{amplifier:1,showParticles:false});await wait(2);}
    activeDamageCase={id:config.id,inputDamage:config.damage};a.applyDamage(config.damage,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(2);
    activeDamageCase.afterHealth=a.getComponent('minecraft:health').currentValue;receipt.observations.damageCases.push(activeDamageCase);activeDamageCase=undefined;
  }
  world.beforeEvents.entityHurt.unsubscribe(inspectDamage);
  for(const slot of [EquipmentSlot.Head,EquipmentSlot.Chest,EquipmentSlot.Legs,EquipmentSlot.Feet])a.getComponent('minecraft:equippable').setEquipment(slot,undefined);
  a.removeEffect('absorption');await wait(12);
  a.getComponent('minecraft:health').setCurrentValue(5);a.getComponent('minecraft:equippable').setEquipment(EquipmentSlot.Offhand,new ItemStack('minecraft:totem_of_undying',1));
  let beforeCount=0,deaths=0;
  const before=event=>{if(event.hurtEntity.id!==a.id)return;beforeCount++;receipt.observations.beforeFatal={damage:event.damage,health:a.getComponent('minecraft:health').currentValue,heldTotem:a.getComponent('minecraft:equippable').getEquipment(EquipmentSlot.Offhand)?.typeId};};
  const died=event=>{if(event.deadEntity.id===a.id)deaths++;};
  world.beforeEvents.entityHurt.subscribe(before);world.afterEvents.entityDie.subscribe(died);unsubscribe=()=>{world.beforeEvents.entityHurt.unsubscribe(before);world.afterEvents.entityDie.unsubscribe(died);};
  a.applyDamage(100,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(5);
  receipt.observations.afterFatal={health:a.getComponent('minecraft:health').currentValue,offhand:a.getComponent('minecraft:equippable').getEquipment(EquipmentSlot.Offhand)?.typeId??null,deaths};
  assert(beforeCount===1&&deaths===0&&receipt.observations.afterFatal.health>0&&receipt.observations.afterFatal.offhand===null,'Vanilla totem ordering did not match the observed pre-hurt path');
  receipt.checks.nativeTotemAfterBeforeHurt=true;unsubscribe();unsubscribe=undefined;
  a.removeEffect('absorption');a.removeEffect('speed');a.removeEffect('regeneration');a.removeEffect('fire_resistance');await wait(12);
  const owned=combatEffectsFor(a);owned.suppress('speed');owned.suppress('absorption');
  a.addEffect('speed',200,{amplifier:0,showParticles:false});owned.apply('speed',10,1);await wait(12);owned.maintain();
  assert(a.getEffect('speed')?.amplifier===0&&a.getEffect('speed').duration>=186,'Owned overlay did not restore external weaker speed');
  owned.suppress('speed');assert(a.getEffect('speed')?.amplifier===0,'Arena cleanup removed unowned external speed');a.removeEffect('speed');
  owned.apply('night_vision',80,0);owned.suppress('night_vision');assert(!a.getEffect('night_vision'),'Owned night vision survived suppression');
  receipt.checks.nativeOwnedOverlayAndSelectiveSuppression=true;
  const passives=new StreakPassives();passives.update(a,5,false,true);
  assert(a.getEffect('speed')?.amplifier===0&&a.getEffect('night_vision')?.amplifier===0,'Native financial passive entitlement missing');
  passives.update(a,5,true,true);assert(!a.getEffect('speed')&&!a.getEffect('night_vision'),'Native arena suppression left passive powers active');
  a.addEffect('speed',200,{amplifier:1,showParticles:false});passives.update(a,7,false,true);passives.update(a,7,true,true);
  assert(a.getEffect('speed')?.amplifier===1&&!a.getEffect('night_vision'),'Native arena cleanup removed ordinary stronger potion');a.removeEffect('speed');
  receipt.checks.nativeAuthoritativePassivesAndArenaIsolation=true;

  const store=new WorldStoragePort(),engine=new EconomyEngine(store,{},new MinecraftInventory(),{storageBackend:'cow'});
  assert(engine.initialize().ok,'Phoenix native ledger initialize failed');engine.getOrCreateAccount('probe_owner','Probe Owner');engine.commit();
  const gateway=new FinancialGateway(engine),combat=new CombatServices(gateway);combat.beginLife('probe_owner',false,Date.now());
  gateway.transact({issuer:'native_phoenix_fixture',sequence:1,body:{},now:Date.now()},draft=>{const profile=combat.profile('probe_owner');profile.streak={...profile.streak,currentStreak:7,slayerKillsTotal:7,phoenixAvailable:true,phoenixConsumedThisStreak:false};draft.state('combat:profile:probe_owner',profile);return {ready:true};});
  const phoenix=new PhoenixRecovery(gateway,'native_boot1');assert(phoenix.arm('probe_owner',Date.now()).status==='ARMED','Phoenix durable arm failed');
  const pending=new PhoenixInterceptions(()=>phoenix),base=createBedrockCombatEnvironmentPort(id=>id===a.id?a:id===b.id?b:undefined);
  const runtime=new CombatRuntime({dimension:dimension.id,plazaSafeBounds:{min:{x:-100,y:0,z:-100},max:{x:-90,y:200,z:-90}},arenaBounds:{min:{x:-80,y:0,z:-80},max:{x:-70,y:200,z:-70}}},base);
  runtime.setStreakState(a.id,combat.profile('probe_owner').streak);
  let phoenixHits=0,totemPasses=0,sameTickProtected=0,phoenixDeaths=0,flushFailure;
  const phoenixBefore=event=>{
   if(event.hurtEntity.id!==a.id)return;
   if(pending.pending(a.id)){event.cancel=true;sameTickProtected++;return;}
   const translated={hurtEntityId:a.id,damage:event.damage,healthPhase:'POST_DAMAGE',observedHealthAfterDamage:a.getComponent('minecraft:health').currentValue,absorptionUnresolved:!!a.getEffect('absorption'),heldTotem:!!a.getComponent('minecraft:equippable').getEquipment(EquipmentSlot.Offhand),phoenixAuthorized:phoenix.authorized('probe_owner'),damageSource:{cause:event.damageSource.cause,damagingEntityId:b.id},hurtLocation:a.location,hurtDimension:dimension.id,cancel:false};
   const result=runtime.handleEntityHurtBefore(translated,Date.now());
   if(result.cancelled)event.cancel=true;
   if(result.action==='WILDERNESS_PHOENIX_INTERCEPTED'){
    pending.reserve(a.id,'probe_owner');phoenixHits++;
    system.run(()=>{try{pending.flush(Date.now());assert(!combat.profile('probe_owner').streak.phoenixAvailable,'Charge not committed before native effects');runtime.processDeferredMutations();}catch(error){flushFailure=String(error);}});
   }else if(translated.heldTotem)totemPasses++;
  };
  const phoenixDie=event=>{if(event.deadEntity.id===a.id)phoenixDeaths++;};
  world.beforeEvents.entityHurt.subscribe(phoenixBefore);world.afterEvents.entityDie.subscribe(phoenixDie);unsubscribe=()=>{world.beforeEvents.entityHurt.unsubscribe(phoenixBefore);world.afterEvents.entityDie.unsubscribe(phoenixDie);};
  a.getComponent('minecraft:health').setCurrentValue(5);a.getComponent('minecraft:equippable').setEquipment(EquipmentSlot.Offhand,new ItemStack('minecraft:totem_of_undying',1));await wait(12);
  a.applyDamage(100,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(3);
  assert(totemPasses===1&&phoenixHits===0&&phoenix.authorized('probe_owner'),'Totem did not preserve the armed Phoenix charge');
  a.removeEffect('absorption');a.removeEffect('regeneration');a.removeEffect('fire_resistance');await wait(12);a.getComponent('minecraft:health').setCurrentValue(4);
  a.applyDamage(100,{cause:EntityDamageCause.entityAttack,damagingEntity:b});a.applyDamage(101,{cause:EntityDamageCause.entityAttack,damagingEntity:b});await wait(3);
  assert(!flushFailure&&phoenixHits===1&&sameTickProtected>=1&&phoenixDeaths===0&&a.getComponent('minecraft:health').currentValue===8,'Durable native Phoenix path failed:'+JSON.stringify({flushFailure,phoenixHits,sameTickProtected,phoenixDeaths,health:a.getComponent('minecraft:health').currentValue}));
  const cold=new EconomyEngine(new WorldStoragePort(),{},new MinecraftInventory(),{storageBackend:'cow'});assert(cold.initialize().ok,'Phoenix cold root failed');
  assert(!new PhoenixRecovery(new FinancialGateway(cold),'native_boot2').authorized('probe_owner'),'Spent Phoenix rearmed after cold root');
  receipt.checks.nativePhoenixTotemFirstFourHeartsSameTickAndColdSpent=true;
  receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));}
 finally{try{unsubscribe?.();a?.disconnect();b?.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
