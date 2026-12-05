// Bundled into a disposable copy of the ordinary Economy entry. Source imports below
// resolve to the candidate, so both phases use the actual archive and survey implementation.
import {Direction,GameMode,system,world} from '@minecraft/server';
import {spawnSimulatedPlayer} from '@minecraft/server-gametest';
import {CIVIC_KEY} from './src/runtime/civic_zones';
import {civicPlacementZone,verifyCivicPlacement} from './src/runtime/civic_structures';
import {initializeMapCommission,mapCommission,mapFramePoint} from './src/runtime/map_commissioning';
import {townMapArchive,mapCopy} from './src/runtime/map_archive';
import {createArchivedMap,stationPosition} from './src/runtime/map_creation';
import {refreshArchivedWall} from './src/runtime/map_refresh';
import {SURVEYOR_NAME} from './src/runtime/map_surveyor_identity';
import {MapSurveySchedule} from './src/core/map_survey';
import {surveyStore} from './src/runtime/map_survey_store';

const wait=t=>new Promise(resolve=>system.runTimeout(resolve,t));
const check=(v,m)=>{if(!v)throw Error(m);};
const phaseKey='qualification:full_wall_captured';
const area='qualification_full_wall_monument';
const origin={x:240,y:70,z:240},placement={kind:'map',rotation:0,origin};
let running=false;

async function run(){
 const d=world.getDimension('minecraft:overworld'),restore=world.getDynamicProperty(phaseKey)===true;
 const result={probe:'full-map-wall',phase:restore?'wall_restore':'full_wall',status:'FAIL',errors:[],origin,restored:restore,cells:0};
 let operator,loaded=false;
 try{
  await world.tickingAreaManager.createTickingArea(area,{dimension:d,from:origin,to:{x:255,y:319,z:255}});loaded=true;
  const point={x:245.5,y:74,z:246.5};
  operator=spawnSimulatedPlayer({dimension:d,...point},'MapWallOperator',GameMode.Creative);
  if(!restore){
   await wait(6);
   world.structureManager.place('economy:world_map_monument',d,origin);
   await wait(8);
   verifyCivicPlacement(placement);
   check(world.getDynamicProperty(CIVIC_KEY)===undefined||JSON.parse(world.getDynamicProperty(CIVIC_KEY)).length===0,'Expected an empty civic registry in the isolated world');
   world.setDynamicProperty(CIVIC_KEY,JSON.stringify([civicPlacementZone(placement)]));
   initializeMapCommission(operator,0,0,true);
  }
  const record=mapCommission(),frame=mapFramePoint(record,1,1),archive=townMapArchive(record,!restore);
  if(!restore){
   const schedule=new MapSurveySchedule(surveyStore),id='qualification_wall';
   check(schedule.begin('manual',Date.UTC(2026,11,2,11),300,{commissioned:true,busy:false,maintenance:false},id),'No survey claim');
   await refreshArchivedWall(id,{schedule,read:surveyStore.read,archive,center:{x:-64,z:-64},dimension:d,
    wait,allowed:()=>true,spawn:()=>spawnSimulatedPlayer({dimension:d,...point},SURVEYOR_NAME,GameMode.Survival),
    createMissing:async(actor,i,tile,guard)=>{
      console.warn('[WALL_TILE] '+(i+1)+'/64');
      await createArchivedMap(actor,d,archive,i,tile,stationPosition(frame),wait,guard);
    }});
   check(!surveyStore.read().active,'Survey claim remained after completion');
  }
  const bag=operator.getComponent('minecraft:inventory').container;
  for(let i=0;i<64;i++){
   const copy=mapCopy(archive,i);
   const p=mapFramePoint(record,1+Math.floor(i/8),1+i%8);
   check(['minecraft:frame','minecraft:glow_frame'].includes(d.getBlock(p)?.typeId),'Missing frame '+i);
   if(!restore){
    operator.teleport({x:p.x+.5,y:p.y-1,z:p.z+1.8},{dimension:d});
    // Survival consumes a mounting copy. Creative placement retains the item.
    operator.setGameMode(GameMode.Survival);operator.addEffect('slow_falling',100,{showParticles:false});
    operator.setItem(copy,0,true);operator.interactWithBlock(p,Direction.South);await wait(3);
    check(!bag.getItem(0),'Frame did not take copy '+i);
   }
   result.cells++;
  }
  result.archive=world.getDynamicProperty('economy:town_map_archive_v1');
  check(typeof result.archive==='string','Missing archive binding');
  world.setDynamicProperty(phaseKey,true);
  result.status='PASS';
 }catch(error){result.errors.push(String(error));}
 finally{
  try{operator?.disconnect();}catch(e){result.errors.push(String(e));}
  try{if(loaded)await world.tickingAreaManager.removeTickingArea(area);}catch(e){result.errors.push(String(e));}
  if(result.errors.length)result.status='FAIL';
  console.warn('[ECONOMY_RECEIPT]'+JSON.stringify(result));
 }
}
system.afterEvents.scriptEventReceive.subscribe(e=>{
 if(!running&&e.sourceType==='Server'&&e.id==='qualification:framed_map_spike'){running=true;system.run(()=>run());}
});
