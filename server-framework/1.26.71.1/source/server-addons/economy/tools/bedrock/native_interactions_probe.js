import {world,system,GameMode,ItemStack,Direction,PlayerPermissionLevel} from '@minecraft/server';
import * as gt from '@minecraft/server-gametest';
const wait=n=>new Promise(r=>system.runTimeout(r,n));
const r={status:'FAIL',events:[],errors:[],trials:{}};
const expect=(v,m)=>{if(!v)r.errors.push(m)};
let player;
system.runTimeout(()=>{for(const k of ['playerInteractWithBlock','playerPlaceBlock']){
 world.beforeEvents[k].subscribe(e=>{if(e.player.id===player?.id)r.events.push({type:k,cancel:e.cancel,location:e.block.location})});
}},2);
world.afterEvents.playerPlaceBlock.subscribe(e=>{if(e.player.id===player?.id)r.events.push({type:'placed',location:e.block.location})});
system.afterEvents.scriptEventReceive.subscribe(e=>{
 if(e.id==='economy:bank_protection_ack'){
  const m=JSON.parse(e.message);if(m.zoneId==='edgeTest')r[m.addon]=m.ready;
 }
});
system.run(async()=>{
 try{
  const d=world.getDimension('minecraft:overworld'),n=world.getDimension('minecraft:nether');
  await world.tickingAreaManager.createTickingArea('ctedge',{dimension:d,from:{x:928,y:65,z:-96},to:{x:975,y:115,z:-33}});
  await wait(5);
  d.runCommand('fill 928 79 -96 975 79 -33 stone');
  player=gt.spawnSimulatedPlayer({dimension:d,x:958.5,y:80,z:-64.5},'CTEdgeMember',GameMode.Survival);
  await wait(10);
  r.member=player.playerPermissionLevel===PlayerPermissionLevel.Member;
  expect(r.member,'ordinary player required');
  const inv=()=>player.getComponent('minecraft:inventory').container;
  async function trial(name,x,z,deny,side=false){
   const pos={x,y:80,z};
   d.getBlock(pos).setType('minecraft:air');
   const clicked=side?{x:x-1,y:80,z}:{x,y:79,z};
   if(side)d.getBlock(clicked).setType('minecraft:stone');
   player.setItem(new ItemStack('minecraft:red_concrete',4),0,true);await wait(4);
   const from=player.location;const start=r.events.length;
   const used=player.useItemInSlotOnBlock(0,clicked,side?Direction.East:Direction.Up);
   await wait(8);
   const state=r.trials[name]={used,from,block:d.getBlock(pos).typeId,count:inv().getItem(0)?.amount,events:r.events.slice(start)};
   if(deny)expect(state.block==='minecraft:air'&&state.count===4&&state.events.some(e=>e.cancel===true),name+': denied action did not preserve inventory/terrain or no cancel event');
   else expect(state.block==='minecraft:red_concrete'&&state.count===3,name+': positive placement control failed');
  }
  await trial('inside',958,-63,false);
  await trial('outside',960,-65,true);
  await trial('acrossEastFace',960,-64,true,true);
  d.runCommand('fill 955 79 -72 959 79 -68 magma');
  player.teleport({x:962.5,y:80,z:-69.5},{dimension:d});await wait(40);
  const at=player.location,ground=d.getBlock({...at,y:Math.floor(at.y)-1});
  r.corrected={at,ground:ground.typeId,solid:ground.isSolid};
  expect(at.x<960&&ground.typeId==='minecraft:stone','unsafe Overworld correction');
  const zone={version:1,zoneId:'edgeTest',createClaim:true,dimension:d.id,origin:{x:923,y:79,z:-86},bounds:{min:{x:921,y:79,z:-88},max:{x:957,y:95,z:-48}}};
  d.runCommand('scriptevent economy:bank_protection '+JSON.stringify(zone));await wait(12);
  player.teleport({x:958.5,y:80,z:-57.5},{dimension:d});await wait(8);
  await trial('bank',957,-58,true);
  expect(r.landclaim===true&&r.grave===true,'bank acknowledgement missing');
  await world.tickingAreaManager.createTickingArea('ctnether',{dimension:n,from:{x:480,y:60,z:-16},to:{x:527,y:110,z:15}});await wait(6);
  n.runCommand('fill 480 79 -16 527 79 15 stone');n.runCommand('fill 480 80 -16 527 84 15 air');
  player.teleport({x:515.5,y:80,z:0.5},{dimension:n});await wait(45);
  r.nether={dimension:player.dimension.id,position:player.location};
  expect(player.dimension.id===n.id&&player.location.x<512,'Nether correction missing');
  if(!r.errors.length)r.status='PASS';
 }catch(e){r.errors.push(String(e),e.stack)}finally{try{player?.disconnect()}catch{}console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(r))}
});
