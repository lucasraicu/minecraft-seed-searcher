// Disposable engine observations. No product gates are enabled by this probe.
import {world, system, GameMode, EntityDamageCause, ItemStack, Potions} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';
const wait = ticks => new Promise(resolve => system.runTimeout(resolve, ticks));
const assert = (value, message) => { if (!value) throw Error(message); };
system.run(async () => {
  const receipt = {probe:'competitive-capabilities-v1',status:'FAIL',checks:{},observations:[],errors:[],clientTested:false,productionQualified:false};
  const players=[]; let active;
  const before = event => {
    if (event.hurtEntity.id !== active?.player.id) return;
    active.before.push({damage:event.damage,health:event.hurtEntity.getComponent('minecraft:health').currentValue,
      cause:event.damageSource.cause,source:event.damageSource.damagingEntity?.id??null,
      keys:Object.keys(event),absorption:event.hurtEntity.getEffect('absorption')?.amplifier??null});
  };
  const effect = event => {
    if(event.entity.id===active?.player.id) active.effects.push({type:event.effectType,keys:Object.keys(event),
      sourcePresent:'source' in event || 'sourceEntity' in event || 'damageSource' in event});
  };
  const died = event => { if(event.deadEntity.id===active?.player.id) active.deaths++; };
  try {
    const dimension=world.getDimension('minecraft:overworld');
    await world.tickingAreaManager.createTickingArea('competitive_capabilities',{dimension,from:{x:96,y:64,z:96},to:{x:143,y:100,z:143}});
    await wait(3);
    for(let x=117;x<=136;x++) for(let z=117;z<=125;z++) dimension.getBlock({x,y:79,z}).setType('minecraft:stone');
    world.beforeEvents.entityHurt.subscribe(before);world.beforeEvents.effectAdd.subscribe(effect);world.afterEvents.entityDie.subscribe(died);
    const target=gameTest.spawnSimulatedPlayer({dimension,x:120.5,y:80,z:120.5},'CapabilityTarget',GameMode.Survival);
    const caster=gameTest.spawnSimulatedPlayer({dimension,x:124.5,y:80,z:120.5},'CapabilityCaster',GameMode.Survival);
    players.push(target,caster);await wait(4);
    active={id:'absorption-survival',player:target,before:[],effects:[],deaths:0};
    target.addEffect('absorption',600,{amplifier:1,showParticles:false});await wait(2);
    target.applyDamage(25,{cause:EntityDamageCause.entityAttack,damagingEntity:caster});await wait(3);
    active.actualHealth=target.getComponent('minecraft:health').currentValue;
    assert(active.before.length===1 && active.actualHealth===3 && active.deaths===0,'Absorption survival control failed');
    receipt.observations.push({...active,player:undefined});
    receipt.checks.preDamageIsNotFinalLethality=active.before[0].damage>=active.before[0].health && active.actualHealth>0;
    // Effect callback provenance: same operation from player drinking and an outside splash.
    // Merely seeing effectType/entity cannot identify who supplied a beneficial effect.
    for(const origin of ['self-drink','outside-splash']) {
      for(const e of target.getEffects())target.removeEffect(e.typeId);
      target.getComponent('minecraft:health').setCurrentValue(20);
      active={id:origin,player:target,before:[],effects:[],deaths:0};
      const potion=Potions.resolve(Potions.getEffectType('minecraft:swiftness'),origin==='self-drink'?'Consume':'ThrownSplash');
      const user=origin==='self-drink'?target:caster;
      user.getComponent('minecraft:inventory').container.setItem(0,potion);
      if(origin!=='self-drink')caster.lookAtLocation({x:120.5,y:80,z:120.5});
      await wait(2);assert(user.useItemInSlot(0),'Potion use not accepted');await wait(origin==='self-drink'?40:35);
      active.applied=target.getEffects().map(e=>e.typeId);
      assert(active.effects.some(e=>e.type.toLowerCase().endsWith('speed')) && active.applied.some(e=>e.endsWith('speed')),'Real potion did not reach target');
      receipt.observations.push({...active,player:undefined});user.stopUsingItem();await wait(8);
    }
    receipt.checks.effectCallbackLacksProvenance=receipt.observations.filter(r=>r.id==='self-drink'||r.id==='outside-splash').every(r=>r.effects.every(e=>!e.sourcePresent));
    active=undefined;
    const shelf=dimension.getBlock({x:130,y:80,z:120});shelf.setType('minecraft:birch_shelf');await wait(2);
    const container=shelf.getComponent('minecraft:inventory')?.container;
    receipt.shelf={size:container?.size??null,states:shelf.permutation.getAllStates(),components:shelf.getComponents().map(c=>c.typeId)};
    receipt.checks.shelfThreeSlotReadWrite=false;
    if(container?.size===3) {
      container.setItem(0,new ItemStack('minecraft:arrow',1));container.setItem(1,new ItemStack('minecraft:cooked_beef',1));container.setItem(2,new ItemStack('minecraft:shield',1));
      assert(container.getItem(0)?.typeId==='minecraft:arrow'&&container.getItem(1)?.typeId==='minecraft:cooked_beef'&&container.getItem(2)?.typeId==='minecraft:shield','Shelf custody readback failed');
      receipt.checks.shelfThreeSlotReadWrite=true;
    }
    receipt.potions=[];
    for(const name of ['swiftness','fire_resistance']) {
      const item=Potions.resolve(Potions.getEffectType('minecraft:'+name),'Consume');
      const potion=item.getComponent('minecraft:potion');
      receipt.potions.push({name,typeId:item.typeId,amount:item.amount,maxAmount:item.maxAmount,
        effect:potion?.potionEffectType?.id,delivery:potion?.potionDeliveryType?.id,durationTicks:potion?.potionEffectType?.durationTicks});
      assert(item.typeId==='minecraft:potion'&&item.amount===1&&potion,'Cache potion identity unavailable');
    }
    receipt.checks.ordinaryCachePotionIdentity=true;
    receipt.limitations=['No safe knockout mechanism qualified: raw pre-hurt damage overstates absorption lethality.',
      'Effect callback lacks provenance; ranked source isolation remains unqualified.',
      'Shelf read/write is not protection, rotation or player-interaction qualification.'];
    receipt.status='PASS';
  } catch(error) {receipt.errors.push(String(error));if(active)receipt.incompleteCase={...active,player:undefined};}
  finally {
    world.beforeEvents.entityHurt.unsubscribe(before);world.beforeEvents.effectAdd.unsubscribe(effect);world.afterEvents.entityDie.unsubscribe(died);
    for(const p of players)try{p.disconnect();}catch{}
    console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(receipt));
  }
});
