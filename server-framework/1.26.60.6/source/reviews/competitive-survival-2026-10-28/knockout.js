// Native health-floor feasibility only. The player override is never installed live.
import {world,system,GameMode,EntityDamageCause,ItemStack,EquipmentSlot} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
const wait=ticks=>new Promise(resolve=>system.runTimeout(resolve,ticks));
system.run(async()=>{
 const receipt={probe:'competitive-native-health-floor-v1',status:'FAIL',checks:{},cases:[],errors:[],observationsOnly:true};
 const players=[];let active;
 const before=e=>{if(e.hurtEntity.id===active?.player.id)active.events.push({kind:'before',damage:e.damage,health:e.hurtEntity.getComponent('minecraft:health').currentValue});};
 const after=e=>{if(e.hurtEntity.id===active?.player.id)active.events.push({kind:'after',damage:e.damage,health:e.hurtEntity.getComponent('minecraft:health').currentValue});};
 const changed=e=>{if(e.entity.id===active?.player.id)active.events.push({kind:'changed',old:e.oldValue,new:e.newValue,health:e.entity.getComponent('minecraft:health').currentValue});};
 const died=e=>{if(e.deadEntity.id===active?.player.id)active.deaths++;};
 try{
  const d=world.getDimension('minecraft:overworld');await world.tickingAreaManager.createTickingArea('competitive_ko',{dimension:d,from:{x:96,y:64,z:96},to:{x:143,y:100,z:143}});await wait(3);
  for(let x=118;x<=138;x++)for(let z=118;z<=124;z++)d.getBlock({x,y:79,z}).setType('minecraft:stone');
  world.beforeEvents.entityHurt.subscribe(before);world.afterEvents.entityHurt.subscribe(after);world.afterEvents.entityHealthChanged.subscribe(changed);world.afterEvents.entityDie.subscribe(died);
  const cases=[{id:'nonlethal-one-hp',damage:19},{id:'lethal-exact',damage:20},{id:'absorption-survives',damage:25,absorption:true},
   {id:'absorption-lethal',damage:100,absorption:true},{id:'armor-lethal',damage:100,armor:true},{id:'totem-lethal',damage:100,totem:true},
   {id:'ordinary-control',damage:100,ordinary:true}];
  for(const [index,config] of cases.entries()){
   const p=gameTest.spawnSimulatedPlayer({dimension:d,x:120+index*2,y:80,z:120},'Floor'+index,GameMode.Survival);players.push(p);await wait(2);
   if(!config.ordinary)p.triggerEvent('qualification:casual_arm');await wait(2);
   const hp=p.getComponent('minecraft:health');hp.setCurrentValue(20);
   if(config.absorption)p.addEffect('absorption',600,{amplifier:1});
   if(config.armor)p.getComponent('minecraft:equippable').setEquipment(EquipmentSlot.Chest,new ItemStack('minecraft:diamond_chestplate',1));
   if(config.totem)p.getComponent('minecraft:equippable').setEquipment(EquipmentSlot.Offhand,new ItemStack('minecraft:totem_of_undying',1));
   await wait(2);active={...config,player:p,events:[],deaths:0,min:hp.effectiveMin};
   p.applyDamage(config.damage,{cause:EntityDamageCause.entityAttack});await wait(3);
   active.finalHealth=hp.currentValue;active.totemRemaining=p.getComponent('minecraft:equippable').getEquipment(EquipmentSlot.Offhand)?.typeId??null;
   if(!config.ordinary){p.triggerEvent('qualification:casual_disarm');await wait(2);active.disarmedMin=hp.effectiveMin;active.disarmedHealth=hp.currentValue;}
   receipt.cases.push({...active,player:undefined});active=undefined;
  }
  receipt.checks.nativePlayerFloorPreventsDeath=receipt.cases.filter(r=>!r.ordinary).every(r=>r.min===1&&r.deaths===0&&r.finalHealth>0);
  receipt.checks.ordinaryControlStillDies=receipt.cases.find(r=>r.ordinary)?.deaths===1;
  receipt.checks.exactNativeLethalitySignal=receipt.cases.filter(r=>!r.ordinary).every(r=>{
    const lethal=['lethal-exact','absorption-lethal','armor-lethal','totem-lethal'].includes(r.id);
    return r.events.some(e=>e.kind==='changed'&&e.new<=0)===lethal;
  });
  receipt.checks.floorRestoresZeroMinimum=receipt.cases.filter(r=>!r.ordinary).every(r=>r.disarmedMin===0);
  receipt.status='PASS';
 }catch(error){receipt.errors.push(String(error));if(active)receipt.incompleteCase={...active,player:undefined};}
 finally{world.beforeEvents.entityHurt.unsubscribe(before);world.afterEvents.entityHurt.unsubscribe(after);world.afterEvents.entityHealthChanged.unsubscribe(changed);world.afterEvents.entityDie.unsubscribe(died);for(const p of players)try{p.disconnect();}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));}
});
