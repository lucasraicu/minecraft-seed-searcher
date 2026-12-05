import {surveyMapTerrain} from './map_tile_terrain.js';
// Real-terrain single tile (fresh default world from a candidate town seed): the coverage
// experiment plus timing, surveyor altitude samples and night-time hostile mob counts.
import {GameMode,ItemStack,system,world} from '@minecraft/server';
import {spawnSimulatedPlayer} from '@minecraft/server-gametest';
const wait=t=>new Promise(resolve=>system.runTimeout(resolve,t));
const inventory=holder=>holder.getComponent('minecraft:inventory')?.container;
const check=(value,msg)=>{if(!value)throw Error(msg);};
async function experiment(){
 const result={probe:'native-map-zoom',phase:'coverage',status:'FAIL',errors:[]};
 const dimension=world.getDimension('overworld'),area='survey_zoom_witness';
 let actor,loaded=false;
 try{
  const x=576,z=576;
  dimension.runCommand('time set midnight');
  result.seedWorld=true;
  await world.tickingAreaManager.createTickingArea(area,{dimension,from:{x:x-5,y:-64,z:z-5},to:{x:x+5,y:319,z:z+5}});loaded=true;
  // Real terrain is uneven: stand the machinery 8 above the tallest block of its footprint
  // and clear that box (command, no player event) before the fresh-space checks.
  let top=-64;
  for(let dx=-2;dx<=4;dx++)for(let dz=-2;dz<=3;dz++)top=Math.max(top,dimension.getTopmostBlock({x:x+dx,z:z+dz})?.location.y??-64);
  // getTopmostBlock skips water: keep the machinery above sea level (ocean at this seed's 576,576).
  const y=Math.max(top,63)+8;result.fixtureY=y;result.footprintTop=top;
  check(y<314,'Fixture exceeds height');
  dimension.runCommand(`fill ${x-2} ${y-2} ${z-2} ${x+4} ${y+2} ${z+3} air`);
  function fresh(dx,dy,dz,type){
   const b=dimension.getBlock({x:x+dx,y:y+dy,z:z+dz});check(b?.isAir,'Fixture space occupied');b.setType(type);return b;
  }
  fresh(3,-1,0,'minecraft:stone');
  actor=spawnSimulatedPlayer({dimension,x:x+3.5,y,z:z+.5},'MapZoomProbe',GameMode.Survival);
  await wait(6);
  actor.setItem(new ItemStack('minecraft:empty_map',1),0,true);actor.useItemInSlot(0);await wait(5);actor.stopUsingItem();await wait(20);
  const bag=inventory(actor),slot=Array.from({length:bag.size},(_,i)=>i).find(i=>bag.getItem(i)?.typeId==='minecraft:filled_map');
  check(slot!==undefined,'No native filled map');
  const original=bag.getItem(slot),witness=fresh(3,0,2,'minecraft:barrel');inventory(witness).setItem(0,original.clone());
  const machine=fresh(0,0,0,'minecraft:crafter');
  result.orientation=machine.permutation.getAllStates();
  // Native hoppers insert into the crafter's empty slots in grid order.
  const hopper=fresh(0,1,0,'minecraft:hopper'),input=inventory(hopper);
  check(input?.size===5,'No input hopper inventory');
  const orientationKey=Object.keys(result.orientation).find(k=>k.endsWith('orientation'));
  if(orientationKey)machine.setPermutation(machine.permutation.withState(orientationKey,'north_up'));
  const power=[1,0,0],catchers=[[0,0,-1],[0,0,1],[-1,0,0],[0,-1,0]].map(v=>fresh(...v,'minecraft:barrel'));
  input.setItem(0,new ItemStack('minecraft:paper',4));
  input.setItem(1,original.clone());
  input.setItem(2,new ItemStack('minecraft:paper',4));
  for(let i=0;i<30&&input.emptySlotsCount<5;i++)await wait(5);
  result.inputRemaining=Array.from({length:5},(_,i)=>input.getItem(i)?.amount??0);
  check(input.emptySlotsCount===5,'Crafter failed to accept all nine ingredients');
  fresh(...power,'minecraft:redstone_block');await wait(25);
  const outputs=catchers.filter(b=>inventory(b).getItem(0));
  check(outputs.length===1,'Expected exactly one collected crafting output');
  const made=inventory(outputs[0]).getItem(0);check(made.typeId==='minecraft:filled_map','Output was '+made.typeId);
  actor.addEffect('slow_falling',1200,{showParticles:false});
  const hostile=()=>{try{return dimension.getEntities({families:['monster'],location:{x,y:64,z},maxDistance:160}).length;}catch{return -1;}};
  result.monstersBefore=hostile();result.surveyor={samples:0,minY:null,maxY:null};let monstersMax=result.monstersBefore;
  const sampler=system.runInterval(()=>{
   if(!actor?.isValid)return;const yy=actor.location.y;result.surveyor.samples++;
   result.surveyor.minY=result.surveyor.minY===null?yy:Math.min(result.surveyor.minY,yy);result.surveyor.maxY=result.surveyor.maxY===null?yy:Math.max(result.surveyor.maxY,yy);
   monstersMax=Math.max(monstersMax,hostile());
  },20);
  const started=Date.now();
  try{await surveyMapTerrain(actor,dimension,made.clone(),{x,z},wait,()=>check(actor.isValid,'Surveyor disappeared'));}
  finally{system.clearRun(sampler);}
  result.surveySeconds=(Date.now()-started)/1000;result.monstersDuringMax=monstersMax;result.monstersAfter=hostile();
  inventory(witness).setItem(1,inventory(actor).getItem(0));
  result.witness=witness.location;result.status='PASS';
 }catch(error){result.errors.push(String(error));}
 finally{
  try{actor?.disconnect();}catch(error){result.errors.push(String(error));}
  try{if(loaded)await world.tickingAreaManager.removeTickingArea(area);}catch(error){result.errors.push(String(error));}
  if(result.errors.length)result.status='FAIL';
  console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(result));
 }
}
let started=false;
system.afterEvents.scriptEventReceive.subscribe(e=>{if(!started&&e.id==='qualification:framed_map_spike'&&e.sourceType==='Server'){
 started=true;system.run(()=>experiment());
}});
