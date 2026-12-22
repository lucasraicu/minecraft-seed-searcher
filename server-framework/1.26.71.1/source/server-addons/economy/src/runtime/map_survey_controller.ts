import {clearMapStation,createArchivedMap,savedMapStation,stationPosition} from './map_creation.js';
import {SURVEY_TERRAIN_AREA} from './map_tile_terrain.js';
import {system,world,type Dimension,type Vector3} from '@minecraft/server';
import {MapSurveySchedule} from '../core/map_survey.js';
import {DirtyTiles,RefreshClock,TpsWindow,decodeDirtyTiles,decodeTpsLimits,validTpsLimits,type TpsLimits,slotAction,surfaceChange,wallTileAt,WALL_CENTER,
  type MapRefreshRunSummary,type MapRefreshStatus} from '../core/map_dirty_tiles.js';
import {mapCommission,mapFramePoint} from './map_commissioning.js';
import {townMapArchive} from './map_archive.js';
import {surveyStore} from './map_survey_store.js';
import {recoverMapRefresh,refreshArchivedWall,type SurveyActor} from './map_refresh.js';
import {isMapSurveyor} from './map_surveyor_identity.js';

// The former daily refresh time ('economy:map_survey_minute_v1') is no longer read.
const area='economy_town_map_archive';
export const MAP_DIRTY_KEY='economy:town_map_dirty_v1';
/** The operator's explicit bank maintenance switch. An uncommissioned bank does not pause the map. */
export const OPERATOR_MAINTENANCE_KEY='bedrock_econ:maintenance_mode';
export const MAP_TPS_LIMITS_KEY='economy:town_map_tps_v1';
export function mapTpsLimits():TpsLimits{return decodeTpsLimits(world.getDynamicProperty(MAP_TPS_LIMITS_KEY));}
export function setMapTpsLimits(limits:TpsLimits):void{
  if(!validTpsLimits(limits))throw Error('Start must be 10-20 TPS and stop must be at least 5 and below start.');
  world.setDynamicProperty(MAP_TPS_LIMITS_KEY,JSON.stringify({start:limits.start,abort:limits.abort}));
}
export function operatorMaintenance():boolean{
  const raw=world.getDynamicProperty(OPERATOR_MAINTENANCE_KEY);
  return raw===true||raw==='true';
}
const wait=(ticks:number)=>new Promise<void>(resolve=>system.runTimeout(resolve,ticks));

let manual:(()=>Promise<void>)|undefined;
let changedNow:(()=>Promise<void>)|undefined;
let status:(()=>MapRefreshStatus)|undefined;
export function refreshNow():Promise<void>{
  if(!manual)throw Error('Map surveyor startup is incomplete');
  return manual();
}
/** Operator: redraw only the changed tiles now, under the same conditions as a :00/:30 slot. */
export function refreshChangedNow():Promise<void>{
  if(!changedNow)throw Error('Map surveyor startup is incomplete');
  return changedNow();
}
export function mapRefreshStatus():MapRefreshStatus{
  if(!status)throw Error('Map surveyor startup is incomplete');
  return status();
}

/** Load the persisted dirty set; writes are coalesced to one per second. */
export function loadDirtyTiles(extra:readonly number[]=[]):DirtyTiles{
  const dirty=new DirtyTiles([...decodeDirtyTiles(world.getDynamicProperty(MAP_DIRTY_KEY)),...extra],
    tiles=>world.setDynamicProperty(MAP_DIRTY_KEY,JSON.stringify(tiles)),flush=>{system.runTimeout(flush,20);});
  if(extra.length)dirty.flush();
  return dirty;
}

/** Mark wall tiles whose visible surface changed. Underground and surveyor changes are ignored. */
export function trackWallChanges(dirty:DirtyTiles):void{
  function note(dimension:Dimension,location:Vector3){
    if(dimension.id!=='minecraft:overworld')return;
    const tile=wallTileAt(location.x,location.z);
    if(tile===undefined||!dirty.wants(tile))return;
    let top:number|undefined;
    try{top=dimension.getTopmostBlock({x:location.x,z:location.z})?.location.y;}catch{top=undefined;}
    if(surfaceChange(location.y,top))dirty.mark(tile);
  }
  world.afterEvents.playerBreakBlock.subscribe(event=>{if(!isMapSurveyor(event.player))note(event.dimension,event.block.location);});
  world.afterEvents.playerPlaceBlock.subscribe(event=>{if(!isMapSurveyor(event.player))note(event.dimension,event.block.location);});
  world.afterEvents.blockExplode.subscribe(event=>note(event.dimension,event.block.location));
}

export async function installMapSurvey(spawn:(d:Dimension,p:Vector3)=>SurveyActor):Promise<void>{
  if(manual)throw Error('Map surveyor already installed');
  const schedule=new MapSurveySchedule(surveyStore),areas=world.tickingAreaManager;
  // Legacy interrupted full refreshes become dirty tiles before their checkpoint is dropped.
  const dirty=loadDirtyTiles(schedule.legacyDirty());
  schedule.dropLegacy();
  trackWallChanges(dirty);
  const tps=new TpsWindow();
  let lagBlockedSlots=0,lagAborts=0,skippedWhileRunning=0,lastRun:MapRefreshRunSummary|undefined;
  let sequence=0,lap=Date.now(),running=false;
  const clock=new RefreshClock(lap);
  status=()=>({limits:mapTpsLimits(),tps:tps.status(),lagBlockedSlots,lagAborts,skippedWhileRunning,running,dirty:dirty.size,lastRun});
  for(const owned of [area,SURVEY_TERRAIN_AREA])if(areas.getTickingArea(owned))await areas.removeTickingArea(owned);
  recoverMapRefresh(surveyStore.read(),schedule,world.getAllPlayers());
  const abandoned=savedMapStation();
  if(abandoned){
    const dimension=world.getDimension('minecraft:overworld');
    await areas.createTickingArea(area,{dimension,from:abandoned,to:abandoned});
    try{clearMapStation(dimension,abandoned);}finally{await areas.removeTickingArea(area);}
  }
  let pending:{id:string;resolve:(p:{x:number;z:number})=>void}|undefined;
  system.afterEvents.scriptEventReceive.subscribe(event=>{
    if(event.id!=='economy:map_wall_geometry'||!pending||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock||event.message.length>240)return;
    try{
      const data=JSON.parse(event.message);
      if(data.request===pending.id&&Number.isSafeInteger(data.x)&&Number.isSafeInteger(data.z)){
        pending.resolve({x:data.x,z:data.z});pending=undefined;
      }
    }catch{/* Ignore unrelated messages. */}
  });
  function border(id:string){
    return new Promise<{x:number;z:number}>((resolve,reject)=>{
      pending={id,resolve};
      system.runTimeout(()=>{if(pending?.id===id){pending=undefined;reject(Error('World Border did not confirm the town bounds'));}},40);
      system.sendScriptEvent('economy:map_wall_border',id);
    });
  }
  function conditions(){
    return {maintenance:operatorMaintenance(),lagged:!tps.canStart(mapTpsLimits()),
      commissioned:mapCommission()?.townFinalReported===true};
  }
  async function run(request:'changed'|'manual'|'changedNow'){
    const operatorRequest=request!=='changed',mode:MapRefreshRunSummary['mode']=request==='manual'?'manual':'changed';
    if(operatorRequest&&running)throw Error('A map refresh is already running.');
    if(mode==='changed'){
      // Never overlap a run; nothing changed means the surveyor is not spawned.
      const action=slotAction(running,dirty.size);
      if(action==='skip-running')skippedWhileRunning++;
      if(action==='clean'&&operatorRequest)throw Error('No map tiles have changed since the last redraw.');
      if(action!=='attempt')return;
    }
    const state=conditions(),id='survey_'+system.currentTick+'_'+(++sequence);
    if(!schedule.begin(state,id)){
      if(!operatorRequest&&state.lagged&&!state.maintenance&&state.commissioned)lagBlockedSlots++;
      if(operatorRequest)throw Error(`Refresh unavailable. Check town setup, maintenance and server load (needs a steady ${mapTpsLimits().start}+ TPS).`);
      return;
    }
    running=true;
    let redrawn=0,lagStop=false,outcome:MapRefreshRunSummary['outcome']='failed';
    try{
      const record=mapCommission()!,dimension=world.getDimension('minecraft:overworld'),point=mapFramePoint(record,1,1);
      const center=await border(id);
      if(center.x!==WALL_CENTER.x||center.z!==WALL_CENTER.z)throw Error('The map wall requires the final Overworld border centre at -64, -64');
      if(mode==='manual')dirty.markAll();
      const tiles=dirty.snapshot();
      await areas.createTickingArea(area,{dimension,from:point,to:point});
      const allowed=()=>{
        if(tps.shouldAbort(mapTpsLimits())){lagStop=true;return false;}
        const now=conditions();
        return now.commissioned&&mapCommission()?.revision===record.revision&&!now.maintenance;
      };
      const station=stationPosition(point);
      clearMapStation(dimension,station);
      const archive=townMapArchive(record,true);
      await refreshArchivedWall(id,{schedule,read:surveyStore.read,center,archive,tiles,dirty,onTileDone:()=>{redrawn++;},
        createMissing:(actor,slot,tile,check)=>{
          if(record.reports.some(cell=>cell.row===Math.floor(slot/8)+1&&cell.column===slot%8+1&&cell.mounted))
            throw Error('Recover the original of this mounted tile before refreshing');
          return createArchivedMap(actor,dimension,archive,slot,tile,station,wait,check);
        },
        dimension,allowed,wait,spawn:()=>spawn(dimension,{x:point.x+.5,y:point.y+1,z:point.z+.5})});
      outcome='complete';
    }catch(error){
      if(/interrupted/.test(String(error))){
        outcome='interrupted';
        if(lagStop)lagAborts++;
      }
      throw error;
    }finally{
      lastRun={at:Date.now(),mode,redrawn,outcome};
      try{
        if(areas.getTickingArea(area))await areas.removeTickingArea(area);
        recoverMapRefresh(surveyStore.read(),schedule,world.getAllPlayers());
      }finally{running=false;}
    }
  }
  manual=()=>run('manual');
  changedNow=()=>run('changedNow');
  system.runInterval(()=>{
    const now=Date.now();tps.sample(now-lap);lap=now;
    if(clock.due(now))void run('changed').catch(error=>console.warn('[Town Map] '+String(error)));
  },20);
}
