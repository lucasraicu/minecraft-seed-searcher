// Review-only native event/health-buffer feasibility. Never staged in live packs.
import {world,system,GameMode,EntityDamageCause,ItemStack,EquipmentSlot} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
system.run(async()=>{
 const receipt={probe:'competitive-native-health-buffer-v1',status:'FAIL',checks:{},cases:[],errors:[],observationsOnly:true};
 const players=[];let active;
 const snapshot=p=>{const hp=p.getComponent('minecraft:health');return {health:hp.currentValue,max:hp.effectiveMax,min:hp.effectiveMin,triggered:p.getProperty('qualification:buffer_triggered')};};
 const before=e=>{if(e.hurtEntity.id===active?.player.id)active.events.push({kind:'before',damage:e.damage,...snapshot(active.player)});};
 const after=e=>{if(e.hurtEntity.id===active?.player.id)active.events.push({kind:'after',damage:e.damage,...snapshot(active.player)});};
 const died=e=>{if(e.deadEntity.id===active?.player.id)active.deaths++;};
 try{
  const d=world.getDimension('minecraft:overworld');await world.tickingAreaManager.createTickingArea('competitive_ko_buffer',{dimension:d,from:{x:96,y:64,z:96},to:{x:143,y:100,z:143}});await wait(3);
  for(let x=118;x<=138;x++)for(let z=118;z<=124;z++)d.getBlock({x,y:79,z}).setType('minecraft:stone');
  world.beforeEvents.entityHurt.subscribe(before);world.afterEvents.entityHurt.subscribe(after);world.afterEvents.entityDie.subscribe(died);
  const cases=[{id:'nonlethal-control',damage:19},{id:'lethal-exact',damage:20},{id:'absorption-survives',damage:25,absorption:true},
   {id:'absorption-lethal',damage:100,absorption:true},{id:'armor-lethal',damage:100,armor:true},{id:'totem-lethal',damage:100,totem:true},{id:'ordinary-control',damage:100,ordinary:true}];
  for(const [index,config] of cases.entries()){
   const p=gameTest.spawnSimulatedPlayer({dimension:d,x:120+index*2,y:80,z:120},'Buffer'+index,GameMode.Survival);players.push(p);await wait(2);
   if(!config.ordinary)p.triggerEvent('qualification:buffer_arm');await wait(2);
   p.getComponent('minecraft:health').setCurrentValue(20);
   if(config.absorption)p.addEffect('absorption',600,{amplifier:1});
   if(config.armor)p.getComponent('minecraft:equippable').setEquipment(EquipmentSlot.Chest,new ItemStack('minecraft:diamond_chestplate',1));
   if(config.totem)p.getComponent('minecraft:equippable').setEquipment(EquipmentSlot.Offhand,new ItemStack('minecraft:totem_of_undying',1));
   await wait(2);active={...config,player:p,events:[],deaths:0,entry:snapshot(p)};
   p.applyDamage(config.damage,{cause:EntityDamageCause.entityAttack});active.immediate=snapshot(p);await wait(3);active.final=snapshot(p);
   active.totemRemaining=p.getComponent('minecraft:equippable').getEquipment(EquipmentSlot.Offhand)?.typeId??null;
   active.chestDamage=p.getComponent('minecraft:equippable').getEquipment(EquipmentSlot.Chest)?.getComponent('minecraft:durability')?.damage??null;
   if(!config.ordinary){p.triggerEvent('qualification:buffer_disarm');await wait(2);active.disarmed=snapshot(p);}
   receipt.cases.push({...active,player:undefined});active=undefined;
  }
  receipt.checks.nativeBufferPreventsActualDeath=receipt.cases.filter(r=>!r.ordinary).every(r=>r.deaths===0&&r.final.health>0);
  const absorbed=receipt.cases.find(r=>r.id==='absorption-survives');
  receipt.checks.absorptionSurvivalRemainsThreeHP=absorbed?.deaths===0&&absorbed.final.health===3&&absorbed.final.max===20;
  receipt.checks.bufferTriggerCorrelated=receipt.cases.filter(r=>!r.ordinary).every(r=>r.final.triggered===['lethal-exact','absorption-lethal','armor-lethal','totem-lethal'].includes(r.id));
  receipt.checks.healthRestoresNormal=receipt.cases.filter(r=>!r.ordinary).every(r=>r.disarmed.max===20&&r.disarmed.min===0);
  receipt.checks.ordinaryControlStillDies=receipt.cases.find(r=>r.ordinary)?.deaths===1;
  receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));if(active)receipt.incompleteCase={...active,player:undefined};}
 finally{world.beforeEvents.entityHurt.unsubscribe(before);world.afterEvents.entityHurt.unsubscribe(after);world.afterEvents.entityDie.unsubscribe(died);for(const p of players)try{p.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
