// Disposable native crafting experiment; each output is linked to its stopped map record.
import {GameMode,ItemStack,system,world} from '@minecraft/server';
import {spawnSimulatedPlayer} from '@minecraft/server-gametest';
const wait=t=>new Promise(resolve=>system.runTimeout(resolve,t));
const inventory=holder=>holder.getComponent('minecraft:inventory')?.container;
const check=(value,msg)=>{if(!value)throw Error(msg);};
async function experiment(){
 const result={probe:'native-map-zoom',phase:'zoom',status:'FAIL',errors:[]};
 const dimension=world.getDimension('overworld'),area='survey_zoom_witness';
 let actor,loaded=false;
 try{
  const x=576,z=576;
  await world.tickingAreaManager.createTickingArea(area,{dimension,from:{x:x-5,y:-64,z:z-5},to:{x:x+5,y:319,z:z+5}});loaded=true;
  const y=dimension.getTopmostBlock({x,z}).location.y+8;
  check(y<314,'Fixture exceeds height');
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
  const machine=fresh(0,0,0,'minecraft:crafter'),grid=inventory(machine);check(grid?.size===9,'Crafter has no nine-slot inventory');
  result.orientation=machine.permutation.getAllStates();
  const offsets=[[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[0,1,0],[0,-1,0]];
  // Leave the top for power unless the crafter faces up.
  const power=result.orientation.orientation?.startsWith('up')?[1,0,0]:[0,1,0];
  const catchers=offsets.filter(v=>!v.every((n,i)=>n===power[i])).map(v=>fresh(...v,'minecraft:barrel'));
  for(let i=0;i<9;i++)grid.setItem(i,i===4?original.clone():new ItemStack('minecraft:paper',1));
  fresh(...power,'minecraft:redstone_block');await wait(20);
  result.remaining=Array.from({length:9},(_,i)=>grid.getItem(i)?.typeId??null);
  const outputs=catchers.filter(b=>inventory(b).getItem(0));
  check(outputs.length===1,'Expected exactly one collected crafting output');
  const made=inventory(outputs[0]).getItem(0);check(made.typeId==='minecraft:filled_map','Output was '+made.typeId);
  actor.setItem(made.clone(),0,true);await wait(40);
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
