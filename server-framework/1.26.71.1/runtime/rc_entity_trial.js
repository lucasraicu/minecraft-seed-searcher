// Installed in the isolated test world's Economy slot only.
import {world,system,GameMode,ItemStack,Direction,PlayerPermissionLevel} from '@minecraft/server';
import * as gt from '@minecraft/server-gametest';
const wait=n=>new Promise(resolve=>system.runTimeout(resolve,n));
const r={status:'FAIL',errors:[],responses:{},placements:{}},actors=[];
const check=(condition,message)=>{if(!condition)r.errors.push(message)};
system.afterEvents.scriptEventReceive.subscribe(e=>{
 if(e.sourceType!=='Server'||!['qualification:claims_ack','qualification:progress_ack'].includes(e.id))return;
 check(!r.responses[e.id],'Duplicate receipt '+e.id);
 r.responses[e.id]=JSON.parse(e.message);
});
system.run(async()=>{
 try{
  r.phase=world.getDynamicProperty('qualification:cold')?'restore':'capture';
  const d=world.getDimension('minecraft:overworld');
  await world.tickingAreaManager.createTickingArea('ct_fixture_'+r.phase,{dimension:d,from:{x:144,y:70,z:144},to:{x:239,y:96,z:239}});
  await wait(8);
  d.runCommand('fill 154 79 156 175 79 175 stone');
  for(const [name,x,z] of [['CTProgress',171,171],['CTPlot',164,164],['CTGuest',160,164]]){
   actors.push(gt.spawnSimulatedPlayer({dimension:d,x:x+.5,y:80,z:z+.5},name,GameMode.Survival));
  }
  await wait(15);
  check(actors.every(a=>a.playerPermissionLevel===PlayerPermissionLevel.Member),'Expected survival members');
  for(const name of ['claims','progress']){
   system.sendScriptEvent('qualification:'+name,r.phase);
   await wait(10);
   const response=r.responses['qualification:'+name+'_ack'];
   check(response?.status==='PASS'&&(response.phase??response.action)===r.phase,name+' response failed');
  }
  async function place(player,x,z,deny){
   const target=d.getBlock({x,y:80,z});target.setType('minecraft:air');
   player.setItem(new ItemStack('minecraft:red_concrete',4),0,true);await wait(4);
   const used=player.useItemInSlotOnBlock(0,{x,y:79,z},Direction.Up);
   await wait(8);
   const amount=player.getComponent('minecraft:inventory').container.getItem(0)?.amount;
   r.placements[player.name+'-'+x]={used,amount,block:target.typeId};
   check(deny?(amount===4&&target.isAir):(amount===3&&target.typeId==='minecraft:red_concrete'),'Placement failed '+player.name+' '+x);
  }
  const ownerId=r.responses['qualification:claims_ack']?.evidence?.claim?.ownerId;
  r.owner={saved:ownerId,actor:actors[1].id};
  check(!!ownerId && (r.phase==='restore'||actors[1].id===ownerId),'Missing or incorrect owner identity');
  // A new GameTest identity with a reused name must not inherit ownership.
  await place(actors[1],164,166,actors[1].id!==ownerId);
  await place(actors[2],159,165,false);
  await place(actors[2],161,165,true);
  // Actual item transfer is the witness. A simulated click alone may be ignored.
  const guest=actors[2];
  async function stand(x){
    const pos={x:x+.5,y:80,z:163.5};
    const target=d.spawnEntity('minecraft:armor_stand',pos);
    guest.teleport({x:160.5,y:80,z:164.5},{dimension:d,facingLocation:pos});
    guest.setItem(new ItemStack('minecraft:iron_chestplate',1),0,true);
    await wait(5);
    guest.selectedSlotIndex=0;guest.lookAtEntity(target);await wait(4);
    const used=guest.interactWithEntity(target);
    await wait(6);
    const helmet=target.getComponent('minecraft:equippable')?.getEquipment('Chest')?.typeId;
    const item=guest.getComponent('minecraft:inventory').container.getItem(0)?.typeId;
    target.remove();
    return {used,helmet,item};
  }
  r.stands={outside:await stand(159),inside:await stand(161)};
  r.stands.wildernessWitness=r.stands.outside.helmet==='minecraft:iron_chestplate'&&!r.stands.outside.item;
  check(!r.stands.inside.helmet&&r.stands.inside.item==='minecraft:iron_chestplate','Outsider equipped claimed stand');
  async function sheep(x,guest=actors[2]){
    const pos={x:x+.5,y:80,z:163.5},target=d.spawnEntity('minecraft:sheep',pos);
    target.triggerEvent('minecraft:ageable_grow_up');target.addEffect('slowness',160,{amplifier:5});
    guest.teleport({x:160.5,y:80,z:164.5},{dimension:d,facingLocation:pos});
    guest.setItem(new ItemStack('minecraft:shears',1),0,true);guest.selectedSlotIndex=0;
    guest.lookAtEntity(target);await wait(6);
    const used=guest.interactWithEntity(target);await wait(5);
    const shears=guest.getComponent('minecraft:inventory').container.getItem(0);
    const damage=shears.getComponent('minecraft:durability').damage;
    const sheared=target.hasComponent('minecraft:is_sheared');
    const location=target.location;
    target.remove();return {used,damage,sheared,location};
  }
  r.sheep={outside:await sheep(159),inside:await sheep(161)};
  r.sheep.owner=await sheep(161,actors[1]);
  check(r.sheep.owner.sheared===(actors[1].id===ownerId),'Owner or reused-name witness failed');
  check(r.sheep.outside.sheared&&r.sheep.outside.damage>0,'Missing sheep witness');
  check(!r.sheep.inside.sheared&&r.sheep.inside.damage===0,'Outsider sheared claimed sheep');
  if(!r.errors.length){world.setDynamicProperty('qualification:cold',true);r.status='PASS'}
 }catch(e){r.errors.push(String(e),e.stack)}
 finally{await wait(8);for(const a of actors)a.disconnect();await wait(4);console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(r))}
});
