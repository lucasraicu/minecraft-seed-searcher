// Changed-tile refresh on the stopped, fully mounted wall (seeded from the 156 pair).
// Bundled after the ordinary candidate Economy entry, so the production controller,
// dirty tracking and high-altitude surveyor are the code under test.
// A simulated editor makes real player edits in two tiles (place block; TNT explosion)
// and one underground edit in a control tile. Commands only widen the visible change.
import {Direction,GameMode,ItemStack,system,world} from '@minecraft/server';
import {spawnSimulatedPlayer} from '@minecraft/server-gametest';
import {MAP_DIRTY_KEY,mapRefreshStatus,refreshChangedNow} from './src/runtime/map_survey_controller';
import {SURVEY_OPTIONS} from './src/runtime/map_tile_terrain';
import {SURVEYOR_NAME} from './src/runtime/map_surveyor_identity';
import {surveyTile} from './src/core/map_survey';

const wait=t=>new Promise(resolve=>system.runTimeout(resolve,t));
const check=(v,m)=>{if(!v)throw Error(m);};
const PLACE_TILE=14,TNT_TILE=49,UNDER_TILE=9;
let running=false;

function spot(tile){const t=surveyTile(tile,-64,-64);return {x:t.x+30,z:t.z+30};}
const EDIT_AREA='qualification_wall_editor';
// Load the edit site fully before reading its surface or moving a player there (attempt 162).
async function surface(d,p){
 const areas=world.tickingAreaManager;
 if(areas.getTickingArea(EDIT_AREA))await areas.removeTickingArea(EDIT_AREA);
 await areas.createTickingArea(EDIT_AREA,{dimension:d,from:{x:p.x-16,y:-64,z:p.z-16},to:{x:p.x+16,y:319,z:p.z+16}});
 for(let i=0;i<60;i++){
  try{const top=d.getTopmostBlock({x:p.x,z:p.z});if(top){check(top.location.y<250,'Implausible surface '+top.location.y+' at '+p.x+', '+p.z);return top.location.y;}}catch(error){if(String(error).includes('Implausible'))throw error;}
  await wait(2);
 }
 throw Error('Terrain did not load at '+p.x+', '+p.z);
}
function dirtyTiles(){const raw=world.getDynamicProperty(MAP_DIRTY_KEY);return typeof raw==='string'?JSON.parse(raw):[];}
function monstersNear(d,x,z){
 try{return d.getEntities({families:['monster'],location:{x,y:64,z},maxDistance:128}).length;}catch{return -1;}
}

async function run(){
 const d=world.getDimension('minecraft:overworld');
 const result={probe:'map-changed-tiles',phase:'changed_tiles',status:'FAIL',errors:[],options:{...SURVEY_OPTIONS},
  tiles:{place:PLACE_TILE,tnt:TNT_TILE,underground:UNDER_TILE},events:{},dirtyBefore:null,dirtyAfterEdits:null,dirtyAfterRefresh:null,
  surveyor:{samples:0,minY:null,maxY:null,gameModes:[]},monsters:{before:{},duringMax:{}},refresh:null};
 let editor,spawnedAt=0;
 try{
  result.dirtyBefore=dirtyTiles();
  check(result.dirtyBefore.length===0,'Restored wall should start clean');
  d.runCommand('time set midnight');
  for(const t of [PLACE_TILE,TNT_TILE]){const p=spot(t);result.monsters.before[t]=monstersNear(d,p.x,p.z);}
  // 1. Visible patch plus a real player placement on top of it.
  const a=spot(PLACE_TILE);
  const ay=await surface(d,a);
  editor=spawnSimulatedPlayer({dimension:d,x:a.x+.5,y:ay+2,z:a.z+.5},'WallEditor',GameMode.Creative);spawnedAt=system.currentTick;
  editor.addEffect('slow_falling',2000,{showParticles:false});
  d.runCommand(`fill ${a.x-12} ${ay+1} ${a.z-12} ${a.x+12} ${ay+1} ${a.z+12} red_concrete`);
  editor.teleport({x:a.x+.5,y:ay+2,z:a.z+.5},{dimension:d});await wait(4);
  editor.setItem(new ItemStack('minecraft:red_concrete',1),0,true);
  result.events.placeAccepted=editor.useItemInSlotOnBlock(0,{x:a.x+2,y:ay+1,z:a.z},Direction.Up);
  await wait(4);
  result.events.placedBlock=d.getBlock({x:a.x+2,y:ay+2,z:a.z})?.typeId;
  // 2. Explosion tile: a dark patch, then primed TNT on it (blockExplode, no player event).
  const b=spot(TNT_TILE);
  const by=await surface(d,b);
  d.runCommand(`fill ${b.x-12} ${by+1} ${b.z-12} ${b.x+12} ${by+1} ${b.z+12} black_concrete`);
  editor.teleport({x:b.x+12.5,y:by+3,z:b.z+12.5},{dimension:d});
  d.spawnEntity('minecraft:tnt',{x:b.x+.5,y:by+2,z:b.z+.5});
  await wait(100);
  result.events.craterBlock=d.getBlock({x:b.x,y:by+1,z:b.z})?.typeId;
  // 3. Covered control: a real break below the column's topmost block (a roof placed by
  // command) must not mark the tile. The test world is superflat, so "deep" means covered.
  const c=spot(UNDER_TILE);
  const cy=await surface(d,c);
  d.runCommand(`fill ${c.x-3} ${cy+4} ${c.z-3} ${c.x+3} ${cy+4} ${c.z+3} stone`);
  d.runCommand(`fill ${c.x-2} ${cy+1} ${c.z-2} ${c.x+2} ${cy+3} ${c.z+2} air`);
  editor.teleport({x:c.x+.5,y:cy+1,z:c.z+.5},{dimension:d});await wait(4);
  result.events.coveredTarget=d.getBlock({x:c.x+2,y:cy,z:c.z})?.typeId;
  result.events.undergroundBreakAccepted=editor.breakBlock({x:c.x+2,y:cy,z:c.z},Direction.Up);
  await wait(10);
  result.events.undergroundAfter=d.getBlock({x:c.x+2,y:cy,z:c.z})?.typeId;
  check(result.events.undergroundAfter==='minecraft:air','Covered control break did not happen');
  // Let every add-on's spawn handlers see a valid editor before it leaves (attempts 154-155).
  const settle=200-(system.currentTick-spawnedAt);if(settle>0)await wait(settle);
  editor.disconnect();editor=undefined;
  if(world.tickingAreaManager.getTickingArea(EDIT_AREA))await world.tickingAreaManager.removeTickingArea(EDIT_AREA);
  await wait(30);                                       // coalesced dirty write (20 ticks)
  result.dirtyAfterEdits=dirtyTiles();
  check(result.dirtyAfterEdits.includes(PLACE_TILE),'Player placement did not mark tile '+PLACE_TILE);
  check(result.dirtyAfterEdits.includes(TNT_TILE),'Explosion did not mark tile '+TNT_TILE);
  check(!result.dirtyAfterEdits.includes(UNDER_TILE),'Underground break marked tile '+UNDER_TILE);
  check(result.dirtyAfterEdits.length===2,'Unexpected dirty tiles '+JSON.stringify(result.dirtyAfterEdits));
  // 4. Operator "Redraw changed tiles now": same changed-tile path as a :00/:30 slot.
  for(let i=0;i<40&&!(mapRefreshStatus().tps.samples>=10&&mapRefreshStatus().tps.averageTps>=18);i++)await wait(10);
  const sampler=system.runInterval(()=>{
   const s=world.getAllPlayers().find(p=>p.name===SURVEYOR_NAME);if(!s?.isValid)return;
   const y=s.location.y;result.surveyor.samples++;
   result.surveyor.minY=result.surveyor.minY===null?y:Math.min(result.surveyor.minY,y);
   result.surveyor.maxY=result.surveyor.maxY===null?y:Math.max(result.surveyor.maxY,y);
   try{const m=s.getGameMode();if(!result.surveyor.gameModes.includes(m))result.surveyor.gameModes.push(m);}catch{}
   for(const t of [PLACE_TILE,TNT_TILE]){const p=spot(t);const n=monstersNear(d,p.x,p.z);result.monsters.duringMax[t]=Math.max(result.monsters.duringMax[t]??0,n);}
  },20);
  result.preRefresh=mapRefreshStatus();
  result.preRefresh.maintenanceSwitch=world.getDynamicProperty('bedrock_econ:maintenance_mode')??null;
  const started=Date.now();
  try{await refreshChangedNow();}finally{system.clearRun(sampler);}
  const status=mapRefreshStatus();
  result.refresh={seconds:(Date.now()-started)/1000,lastRun:status.lastRun,tps:status.tps,lagAborts:status.lagAborts};
  await wait(30);
  result.dirtyAfterRefresh=dirtyTiles();
  check(result.dirtyAfterRefresh.length===0,'Changed tiles remained dirty after the refresh');
  check(status.lastRun?.outcome==='complete'&&status.lastRun.redrawn===2,'Refresh did not redraw exactly the two changed tiles');
  check(!world.getAllPlayers().some(p=>p.name===SURVEYOR_NAME),'Surveyor still connected');
  check(result.surveyor.samples>0&&result.surveyor.minY>=SURVEY_OPTIONS.highY-30,'Surveyor did not stay at survey altitude');
  result.status='PASS';
 }catch(error){result.errors.push(String(error));}
 finally{
  try{if(editor?.isValid)editor.disconnect();}catch(e){result.errors.push(String(e));}
  try{if(world.tickingAreaManager.getTickingArea(EDIT_AREA))await world.tickingAreaManager.removeTickingArea(EDIT_AREA);}catch(e){result.errors.push(String(e));}
  if(result.errors.length)result.status='FAIL';
  console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(result));
 }
}
system.afterEvents.scriptEventReceive.subscribe(e=>{
 if(!running&&e.sourceType==='Server'&&e.id==='qualification:framed_map_spike'){running=true;system.run(()=>run());}
});
