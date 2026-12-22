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
  system.sendScriptEvent('qualification:entity_policy',r.phase);
  await wait(5);
  if(!r.errors.length){world.setDynamicProperty('qualification:cold',true);r.status='PASS'}
 }catch(e){r.errors.push(String(e),e.stack)}
 finally{await wait(8);for(const a of actors)a.disconnect();await wait(4);console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(r))}
});
