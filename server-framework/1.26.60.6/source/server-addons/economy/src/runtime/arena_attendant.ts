import {world,system,type Entity,type Player,type Vector3} from '@minecraft/server';
import {arenaPoint} from './arena_geometry.js';
import {ARENA_PROFILE} from './arena_profile.js';
import {savedArenaPlacement} from './arena_height_move.js';
import {ARENA_ATTENDANT_KEY,arenaRelocationBlocksRuntime} from './arena_relocation_state.js';
import {civicZones} from './civic_zones.js';

const TYPE='economy:arena_attendant',KEY=ARENA_ATTENDANT_KEY;
const label='Colosseum Attendant';
interface Saved {point:Vector3;dimension:string;id?:string;}
const distance=(a:Vector3,b:Vector3)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
function read():Saved|undefined{
 const raw=world.getDynamicProperty(KEY);if(raw===undefined)return;
 const value=JSON.parse(String(raw)) as Saved;
 if(value.dimension!=='minecraft:overworld'||![value.point.x,value.point.y,value.point.z].every(Number.isFinite)||value.id!==undefined&&typeof value.id!=='string')throw Error('Invalid saved arena attendant');
 return value;
}
function save(record:Saved){
 const raw=JSON.stringify(record);world.setDynamicProperty(KEY,raw);
 if(world.getDynamicProperty(KEY)!==raw)throw Error('Arena attendant point could not be verified');
}
function loaded(dimension:string,point:Vector3):boolean{
 try{return !!world.getDimension(dimension).getBlock(point);}catch{return false;}
}
// A second loaded observation gives Bedrock time to rehydrate actors on chunk entry.
let missing:string|undefined;
export function reconcileArenaAttendant(point:Vector3,dimension:string):void{
 const area=world.getDimension(dimension),previous=read();
 if(!loaded(dimension,point)){missing=undefined;return;}
 if(area.getBlock({...point,y:point.y-1})?.typeId!=='minecraft:stone'||!area.getBlock(point)?.isAir||
    !area.getBlock({...point,y:point.y+1})?.isAir){missing=undefined;return;}
 if(previous&&!loaded(previous.dimension,previous.point)){missing=undefined;return;}
 const actors=area.getEntities({type:TYPE});
 if(actors.length>1){missing=undefined;return;}
 let actor=actors[0];
 if(actor&&actor.id!==previous?.id&&distance(actor.location,point)>.25){missing=undefined;return;}
 if(!actor){
  const signature=JSON.stringify([dimension,point,previous?.id]);
  if(missing!==signature){missing=signature;return;}
  save({point,dimension});missing=undefined;
  actor=area.spawnEntity<string>(TYPE,point);
 }
 missing=undefined;
 if(distance(actor.location,point)>.05)actor.teleport(point,{dimension:area,checkForBlocks:true});
 if(actor.nameTag!==label)actor.nameTag=label;
 if(previous?.id!==actor.id||previous.dimension!==dimension||distance(previous.point,point)>.01)save({point,dimension,id:actor.id});
}
export function arenaAttendantAvailable(player:Player,target:Entity):boolean{
 if(!player.isValid||!target.isValid||target.typeId!==TYPE||arenaRelocationBlocksRuntime())return false;
 const record=read();
 return !!record&&record.id===target.id&&player.dimension.id===record.dimension&&target.dimension.id===record.dimension&&
  distance(target.location,record.point)<.25&&distance(player.location,record.point)<=8;
}
let installed=false;
export function installArenaAttendant():void{
 if(installed)return;installed=true;
 const local=ARENA_PROFILE.standing.find(p=>p.role==='attendant')!;
 system.runInterval(()=>{
  try{
   if(arenaRelocationBlocksRuntime()||!civicZones().some(z=>z.kind==='arena')){missing=undefined;return;}
   const arena=savedArenaPlacement(),point=arenaPoint(arena.origin,arena.rotation,local);
   if(world.getAllPlayers().some(p=>p.isValid&&p.dimension.id===arena.dimension&&distance(p.location,point)<=64))
    reconcileArenaAttendant(point,arena.dimension);
   else missing=undefined;
  }catch{missing=undefined;}
 },40);
}
