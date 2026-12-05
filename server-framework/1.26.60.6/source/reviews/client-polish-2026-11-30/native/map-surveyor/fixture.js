// Imported only by a disposable copy of the full Economy behavior pack.
import {BlockPermutation, Direction, GameMode, ItemStack, ScriptEventSource, system, world} from '@minecraft/server';
import * as gameTest from '@minecraft/server-gametest';

const id = 'qualification:framed_map_spike';
const wait = ticks => new Promise(resolve=>system.runTimeout(resolve,ticks));
const check = (ok,text) => { if (!ok) throw Error(text); };
const inv = entity => entity.getComponent('minecraft:inventory').container;
const chest = (d,y) => d.getBlock({x:516,y:y+1,z:526});
const frame = (d,y) => d.getBlock({x:518,y:y+1,z:526});
const point = (x,y,z) => ({x,y,z});
let busy=false;

async function phase(name) {
 const result={probe:'framed-map-spike-v1',phase:name,fixtureOnly:true,clientTested:false,status:'FAIL',errors:[],maxWorkMs:0};
 let actor,area;
 const d=world.getDimension('minecraft:overworld');
 // Explicit one-tick work sections keep initialization and map walking bounded.
 function measured(fn){
  const started=Date.now();try{return fn();}finally{result.maxWorkMs=Math.max(result.maxWorkMs,Date.now()-started);}
 }
 try {
  const raw=world.getDynamicProperty(id);
  check(name==='baseline'?raw===undefined:typeof raw==='string','Wrong phase or existing spike');
  const saved=raw?JSON.parse(raw):undefined;
  if(saved)check(saved.phase==='baseline','The refresh phase has already run');
  area='survey_map_'+name;
  await world.tickingAreaManager.createTickingArea(area,{dimension:d,from:point(512,-64,512),to:point(543,319,543)});
  await wait(6);
  let y=saved?.floor;
  if(name==='baseline'){
   // The file is staged only in an isolated campaign world. Refuse occupied fixture space.
   y=-64;
   for(let x=514;x<=533;x++){
    measured(()=>{for(let z=515;z<=529;z++){const top=d.getTopmostBlock({x,z});check(top,'Terrain unloaded');y=Math.max(y,top.location.y);}});
    await wait(1);
   }
   y+=3;check(y<315,'Fixture is too high');
   for(let x=514;x<=533;x++){
    measured(()=>{for(let z=515;z<=529;z++){
     const b=d.getBlock(point(x,y,z));check(b?.isAir,'Fixture platform is occupied');
     b.setType(x>=527&&z<=522?'minecraft:red_concrete':'minecraft:white_concrete');
    }});await wait(1);
   }
   const store=chest(d,y),display=frame(d,y),back=d.getBlock(point(518,y+1,527));
   check(store?.isAir&&display?.isAir&&back?.isAir,'Map witness positions occupied');
   store.setType('minecraft:chest');back.setType('minecraft:stone');
   display.setPermutation(BlockPermutation.resolve('minecraft:frame',{facing_direction:2}));
  } else {
   check(chest(d,y)?.typeId==='minecraft:chest'&&frame(d,y)?.typeId==='minecraft:frame','Stored frame or chest missing');
   for(let x=518;x<=523;x++){
    measured(()=>{for(let z=516;z<=521;z++){
     const b=d.getBlock(point(x,y,z));check(b?.typeId==='minecraft:white_concrete','Baseline terrain changed');
     b.setType('minecraft:red_concrete');
    }});await wait(1);
   }
  }
  actor=gameTest.spawnSimulatedPlayer({dimension:d,x:518.5,y:y+1,z:524.5},'MapSpikeSurveyor',GameMode.Survival);
  await wait(3);
  const held=inv(actor),store=inv(chest(d,y));
  if(name==='baseline'){
   check(store.emptySlotsCount===27,'Witness chest must be empty');
   actor.setItem(new ItemStack('minecraft:empty_map',1),0,true);
   actor.useItemInSlot(0);await wait(4);actor.stopUsingItem();await wait(20);
   const slots=Array.from({length:held.size},(_,i)=>i).filter(i=>held.getItem(i)?.typeId==='minecraft:filled_map');
   check(slots.length===1,'Native map use did not produce one filled map');
   held.moveItem(slots[0],0,store);
   actor.setItem(store.getItem(0).clone(),0,true);
   actor.interactWithBlock(frame(d,y).location,Direction.North);await wait(5);
   check(!held.getItem(0),'Frame did not take the test copy');
  }
  const original=store.getItem(0);
  check(original?.typeId==='minecraft:filled_map'&&original.amount===1,'Stored original is missing');
  actor.setItem(original.clone(),0,true);
  for(const [x,z] of [[518,520],[522,520],[530,520],[525,525],[518,520]]){
   measured(()=>actor.teleport({x:x+.5,y:y+1,z:z+.5},{dimension:d}));await wait(30);
   check(held.getItem(0)?.typeId==='minecraft:filled_map','Surveyor lost the map');
  }
  result.witness={floor:y,frame:frame(d,y).location,chest:chest(d,y).location};
  check(result.maxWorkMs<1000,'Spike synchronous work exceeded one second');
  world.setDynamicProperty(id,JSON.stringify({floor:y,phase:name}));
  result.status='PASS';
 } catch(error){result.errors.push(String(error));}
 finally{
  try{actor?.disconnect();}catch(error){result.errors.push(String(error));}
  if(area)try{await world.tickingAreaManager.removeTickingArea(area);}catch(error){result.errors.push(String(error));}
  if(result.errors.length)result.status='FAIL';
  console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(result));busy=false;
 }
}

system.afterEvents.scriptEventReceive.subscribe(event=>{
 if(busy||event.id!==id||event.sourceType!==ScriptEventSource.Server||!['baseline','refresh'].includes(event.message))return;
 busy=true;system.run(()=>phase(event.message));
});
