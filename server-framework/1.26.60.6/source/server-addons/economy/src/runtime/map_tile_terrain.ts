import {sameMap} from './map_archive.js';
import {system,world} from '@minecraft/server';
import type {Dimension,ItemStack} from '@minecraft/server';
import type {SurveyActor} from './map_refresh.js';

export const SURVEY_TERRAIN_AREA='economy_town_map_terrain';

/**
 * Native-test switches. Defaults: stand at a fixed high altitude (clamped to
 * the build limit) at every stop, and spawn the surveyor in Survival.
 * `altitude:'ground'` restores the former topmost-block + 2 stance.
 */
export const SURVEY_OPTIONS:{altitude:'high'|'ground';highY:number;gameMode:'Survival'|'Spectator'}=
  {altitude:'high',highY:300,gameMode:'Survival'};
export function surveyStandY(topY:number):number{
  // High mode clears tall builds and peaks: at least 3 blocks above the column's top block.
  return SURVEY_OPTIONS.altitude==='high'?Math.min(319,Math.max(Math.floor(SURVEY_OPTIONS.highY),topY+3)):Math.min(319,topY+2);
}

// Keep ownership until a timed-out native request settles. A late completion
// may remove only its own reservation, before another visit can acquire it.
let loadingTerrain=false;
export async function loadTerrain(dimension:Dimension,x:number,z:number,extent:number):Promise<void>{
  const areas=world.tickingAreaManager;
  if(loadingTerrain||areas.getTickingArea(SURVEY_TERRAIN_AREA))throw Error('Survey terrain is already reserved');
  loadingTerrain=true;
  let expired=false;
  let timer:number|undefined;
  try{
    const deadline=new Promise<never>((_,reject)=>{
      timer=system.runTimeout(()=>{
        expired=true;
        reject(Error('Survey terrain load timed out at '+x+', '+z));
      },400);
    });
    const loading=areas.createTickingArea(SURVEY_TERRAIN_AREA,{dimension,
      from:{x:Math.floor(x)-extent,y:-64,z:Math.floor(z)-extent},to:{x:Math.floor(x)+Math.max(0,extent-1),y:319,z:Math.floor(z)+Math.max(0,extent-1)}})
      .then(()=>{if(expired)areas.removeTickingArea(SURVEY_TERRAIN_AREA);})
      .finally(()=>{loadingTerrain=false;});
    await Promise.race([loading,deadline]);
  }finally{
    if(timer!==undefined)system.clearRun(timer);
    if(!expired)loadingTerrain=false;
  }
}

// A nearby simulated player can load the full footprint itself. Check every
// intersecting chunk, including both partially covered edge chunks.
export function terrainLoaded(dimension:Dimension,x:number,z:number):boolean{
  const firstX=Math.floor((Math.floor(x)-56)/16),lastX=Math.floor((Math.floor(x)+55)/16);
  const firstZ=Math.floor((Math.floor(z)-56)/16),lastZ=Math.floor((Math.floor(z)+55)/16);
  for(let cx=firstX;cx<=lastX;cx++){
    for(let cz=firstZ;cz<=lastZ;cz++){
      if(!dimension.isChunkLoaded({x:cx*16,y:64,z:cz*16}))return false;
    }
  }
  return true;
}

async function approachTerrain(actor:SurveyActor,dimension:Dimension,x:number,z:number,
  wait:(ticks:number)=>Promise<void>,check:()=>void):Promise<boolean>{
  if(terrainLoaded(dimension,x,z))return true;
  const center={x:Math.floor(x),y:64,z:Math.floor(z)};
  const acquireCenter=!dimension.isChunkLoaded(center);
  if(acquireCenter)await loadTerrain(dimension,x,z,0);
  try{
    check();
    const top=dimension.getTopmostBlock(center);
    if(!top)throw Error('Survey waypoint surface unavailable at '+x+', '+z);
    actor.teleport({x,y:surveyStandY(top.location.y),z},{dimension});
    for(let i=0;i<4;i++){
      await wait(5);
      check();
      if(terrainLoaded(dimension,x,z))return true;
    }
    return false;
  }finally{
    if(acquireCenter)world.tickingAreaManager.removeTickingArea(SURVEY_TERRAIN_AREA);
  }
}

// Native zoom-one maps updated only a 56×56-pixel area around a stationary holder.
// Neighbouring stops overlap and the outer stops reach beyond the tile edges.
export async function surveyMapTerrain(actor:SurveyActor,dimension:Dimension,map:ItemStack,
  center:{x:number;z:number},wait:(ticks:number)=>Promise<void>,check:()=>void):Promise<void>{
  const bag=actor.getComponent('minecraft:inventory')?.container;
  if(!bag)throw Error('Surveyor inventory unavailable');
  for(const dz of [-96,0,96]){
    for(const dx of dz===0?[96,0,-96]:[-96,0,96]){
      check();
      bag.setItem(0,undefined);
      const x=center.x+dx+.5,z=center.z+dz+.5;
      const areas=world.tickingAreaManager;
      const heldByPlayer=await approachTerrain(actor,dimension,x,z,wait,check);
      if(!heldByPlayer)await loadTerrain(dimension,x,z,56);
      try{
        check();
        const top=dimension.getTopmostBlock({x:Math.floor(x),z:Math.floor(z)});
        if(!top)throw Error('Survey terrain failed to load');
        actor.teleport({x,y:surveyStandY(top.location.y),z},{dimension});
        actor.setItem(map,0,true);
        await wait(40);
        check();
        if(heldByPlayer&&!terrainLoaded(dimension,x,z))throw Error('Survey terrain unloaded at '+x+', '+z);
        if(!actor.isValid||actor.dimension.id!==dimension.id||Math.abs(actor.location.x-x)>1||
          Math.abs(actor.location.z-z)>1||!sameMap(bag.getItem(0),map))throw Error('Surveyor lost position or map');
      }finally{if(!heldByPlayer)areas.removeTickingArea(SURVEY_TERRAIN_AREA);}
    }
  }
}
