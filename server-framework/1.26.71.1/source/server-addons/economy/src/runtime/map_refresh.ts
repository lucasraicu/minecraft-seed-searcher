import {surveyMapTerrain} from './map_tile_terrain.js';
import type {Container,Dimension,ItemStack,Player} from '@minecraft/server';
import {MapSurveySchedule,surveyTile,type SurveyRecord} from '../core/map_survey.js';
import type {DirtyTiles} from '../core/map_dirty_tiles.js';
import {mapCopy,validateArchivedMap} from './map_archive.js';
import {isMapSurveyor,markMapSurveyor} from './map_surveyor_identity.js';

export interface SurveyActor extends Player {
  setItem(item:ItemStack,slot:number,selectSlot?:boolean):void;
  disconnect():void;
  useItemInSlot(slot:number):boolean;
  stopUsingItem():void;
}
interface RefreshInputs {
  schedule:MapSurveySchedule;
  read:()=>SurveyRecord;
  archive:Container;
  center:{x:number;z:number};
  dimension:Dimension;
  /** Tiles to redraw, in order. An empty list never spawns the surveyor. */
  tiles:readonly number[];
  dirty:Pick<DirtyTiles,'generation'|'clearIf'|'drawing'>;
  spawn:()=>SurveyActor;
  allowed:()=>boolean;
  createMissing?:(actor:SurveyActor,slot:number,tile:{x:number;z:number},check:()=>void)=>Promise<void>;
  wait:(ticks:number)=>Promise<void>;
  onTileDone?:(index:number)=>void;
}

// Keep the originals in the loaded monument archive and equip a copy for each terrain survey.
// The dirty set is the checkpoint: a tile is cleared only when it was not changed during its redraw.
export async function refreshArchivedWall(id:string,input:RefreshInputs):Promise<void>{
  const {dimension,center,dirty}=input;
  let actor:SurveyActor|undefined;
  const rejected:string[]=[];
  function check(){
    if(input.read().active?.id!==id||!input.allowed())throw Error('Map refresh interrupted');
  }
  try{
    if(input.read().active?.id!==id)throw Error('Missing map survey claim');
    if(!input.tiles.length)return;
    check();
    // The controller holds the monument chunk for the duration of the run.
    actor=input.spawn();
    markMapSurveyor(actor);
    for(const i of input.tiles){
      check();
      actor.addEffect('invisibility',1200,{showParticles:false});
      actor.addEffect('resistance',1200,{amplifier:4,showParticles:false});
      actor.addEffect('slow_falling',1200,{showParticles:false});
      const tile=surveyTile(i,center.x,center.z),generation=dirty.generation(i);
      dirty.drawing=i;
      if(!input.archive.getItem(i)&&input.createMissing)await input.createMissing(actor,i,tile,check);
      // A tile whose archived map fails validation is never counted as redrawn: it stays dirty.
      let copy:ItemStack;
      try{copy=mapCopy(input.archive,i);}catch(error){dirty.drawing=undefined;rejected.push(String(error instanceof Error?error.message:error));continue;}
      await surveyMapTerrain(actor,dimension,copy,tile,input.wait,check);
      dirty.drawing=undefined;
      try{validateArchivedMap(input.archive,i);}catch(error){rejected.push(String(error instanceof Error?error.message:error));continue;}
      dirty.clearIf(i,generation);
      input.onTileDone?.(i);
    }
    if(rejected.length)throw Error(`Map refresh left ${rejected.length} ${rejected.length===1?'tile':'tiles'} to redraw: ${rejected.join(' ')}`);
  }finally{
    dirty.drawing=undefined;
    // Retain the claim until the actor has disconnected successfully.
    if(actor?.isValid)actor.disconnect();
    input.schedule.stop(id);
  }
}

// A previous process may have exited between spawning the actor and releasing its claim.
export function recoverMapRefresh(record:SurveyRecord,schedule:MapSurveySchedule,players:Player[]):void{
  for(const player of players){
    if(!player.isValid||!isMapSurveyor(player))continue;
    const actor=player as Partial<SurveyActor>;
    if(typeof actor.disconnect!=='function')throw Error('Cannot disconnect the previous map surveyor');
    actor.disconnect();
  }
  if(record.active)schedule.stop(record.active.id);
}
