import {world,system} from '@minecraft/server';
const before=/*CHECKPOINT*/null;
const wait=ticks=>new Promise(r=>system.runTimeout(r,ticks));
system.run(async()=>{
 const r={probe:'multiplayer-town-restore',status:'FAIL',checks:{},errors:[]},areas=[];
 const assert=(ok,description)=>{if(!ok)throw Error(description);};
 try{
  const dim=world.getDimension('minecraft:overworld');
  for(const [id,x,z] of [['bank',16,18],['gazebo',62,90],['bounty',before.bounty.x,before.bounty.z],['arena',before.arena.origin.x+21,before.arena.origin.z+21]]){
   const area='inspect_town_'+id;await world.tickingAreaManager.createTickingArea(area,{dimension:dim,from:{x:x-24,y:0,z:z-24},to:{x:x+24,y:40,z:z+24}});areas.push(area);
  }
  await wait(35);
  assert(dim.runCommand('economy:bank').successCount>0,'Bank command unavailable');
  const host=world.getEntity(before.gazebo.host);assert(host?.isValid&&host.nameTag===before.gazebo.label&&dim.getBlock(before.gazebo.backup)?.typeId==='minecraft:chiseled_quartz_block','Saved host identity or backup missing');
  assert(dim.getBlock(before.bounty)?.typeId==='minecraft:lectern','Restored bounty lectern missing');
  assert(before.bank.connectedShops===40&&before.bank.pairs===160,'Bank checkpoint failed');
  for(const [x,y,z] of before.bank.counters){
   assert(dim.getBlock({x,y,z})?.typeId==='economy:market_stall'&&dim.getBlock({x,y:y+1,z})?.typeId==='minecraft:birch_shelf','Restored shop missing at '+[x,y,z]);
  }
  assert(before.bank.tellerIds.length===5&&before.bank.tellerIds.every(id=>world.getEntity(id)?.isValid),'Original tellers unavailable after restart');
  const arena=before.arena.origin;
  assert(world.structureManager.get('economy:arena_colosseum')&&dim.getBlock({x:arena.x+21,y:arena.y,z:arena.z+21}),'Saved arena missing');
  const entry=dim.getBlock(before.arena.checkpoint);
  assert(entry&&(entry.isSolid||entry.typeId==='minecraft:bed'),'Cold-loaded arena entrance has no floor');
  Object.assign(r.checks,{bank:true,gazebo:true,bounty:true,arena:true,backed:true});r.status='PASS';
 }catch(error){r.errors.push(String(error));}finally{
  for(const id of areas)try{world.tickingAreaManager.removeTickingArea(id);}catch{}
  console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(r));
 }
});
