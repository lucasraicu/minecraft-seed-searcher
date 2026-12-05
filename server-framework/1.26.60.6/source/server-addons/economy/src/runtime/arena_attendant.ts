import {gameplayPlayers} from './map_surveyor_identity.js';
import {world,system,type Entity,type Player,type Vector3} from '@minecraft/server';
import {arenaPoint} from './arena_geometry.js';
import {ARENA_PROFILE} from './arena_profile.js';
import {savedArenaPlacement} from './arena_height_move.js';
import {ARENA_ATTENDANT_KEY,arenaRelocationBlocksRuntime} from './arena_relocation_state.js';
import {civicZones} from './civic_zones.js';

const TYPE='economy:arena_attendant',STANDINGS_TAG='economy_glory_standings';
const roles={
 attendant:{key:ARENA_ATTENDANT_KEY,label:'Colosseum Attendant',command:'!arena'},
 standings:{key:'bedrock_econ:glory_standings_npc_v1',label:'§cGlory Standings§r',command:'!glory'},
} as const;
type Role=keyof typeof roles;
const actorsInRole=(actor:Entity,role:Role)=>(actor.hasTag?.(STANDINGS_TAG)===true)===(role==='standings');
interface Saved {point:Vector3;dimension:string;id?:string;}
const distance=(a:Vector3,b:Vector3)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
function read(role:Role):Saved|undefined{
 const raw=world.getDynamicProperty(roles[role].key);if(raw===undefined)return;
 const value=JSON.parse(String(raw)) as Saved;
 if(value.dimension!=='minecraft:overworld'||![value.point.x,value.point.y,value.point.z].every(Number.isFinite)||value.id!==undefined&&typeof value.id!=='string')throw Error('Invalid saved arena attendant');
 return value;
}
function save(role:Role,record:Saved){
 const key=roles[role].key,raw=JSON.stringify(record);world.setDynamicProperty(key,raw);
 if(world.getDynamicProperty(key)!==raw)throw Error('Arena attendant point could not be verified');
}
function loaded(dimension:string,point:Vector3):boolean{
 try{return !!world.getDimension(dimension).getBlock(point);}catch{return false;}
}
// A second loaded observation gives Bedrock time to rehydrate actors on chunk entry.
const missing=new Map<Role,string>();
export function reconcileArenaAttendant(point:Vector3,dimension:string,role:Role='attendant'):void{
 const area=world.getDimension(dimension),previous=read(role),label=roles[role].label;
 if(!loaded(dimension,point)){missing.delete(role);return;}
 if(area.getBlock({...point,y:point.y-1})?.typeId!=='minecraft:stone'||!area.getBlock(point)?.isAir||
    !area.getBlock({...point,y:point.y+1})?.isAir){missing.delete(role);return;}
 if(previous&&!loaded(previous.dimension,previous.point)){missing.delete(role);return;}
 const actors=area.getEntities({type:TYPE}).filter(actor=>actorsInRole(actor,role));
 if(actors.length>1){missing.delete(role);return;}
 let actor=actors[0];
 if(actor&&actor.id!==previous?.id&&distance(actor.location,point)>.25){missing.delete(role);return;}
 if(!actor){
  const signature=JSON.stringify([dimension,point,previous?.id]);
  if(missing.get(role)!==signature){missing.set(role,signature);return;}
  save(role,{point,dimension});missing.delete(role);
  actor=area.spawnEntity<string>(TYPE,point);
  if(role==='standings'&&!actor.addTag(STANDINGS_TAG)){
   actor.remove();
   throw Error('Glory Standings actor could not be verified');
  }
 }
 missing.delete(role);
 if(distance(actor.location,point)>.05)actor.teleport(point,{dimension:area,checkForBlocks:true});
 if(actor.nameTag!==label)actor.nameTag=label;
 if(previous?.id!==actor.id||previous.dimension!==dimension||distance(previous.point,point)>.01)save(role,{point,dimension,id:actor.id});
}
export function arenaActorCommand(player:Player,target:Entity):'!arena'|'!glory'|undefined{
 if(!player.isValid||!target.isValid||target.typeId!==TYPE||arenaRelocationBlocksRuntime())return;
 const role=actorsInRole(target,'standings')?'standings':'attendant',record=read(role);
 if(record&&record.id===target.id&&player.dimension.id===record.dimension&&target.dimension.id===record.dimension&&
  distance(target.location,record.point)<.25&&distance(player.location,record.point)<=8)return roles[role].command;
}
let installed=false;
export function installArenaAttendant():void{
 if(installed)return;installed=true;
 const local=ARENA_PROFILE.standing.find(p=>p.role==='attendant')!;
 const entry=ARENA_PROFILE.standing.find(p=>p.role==='entry')!;
 const standings={...local,z:2*entry.z-local.z};
 system.runInterval(()=>{
  try{
   if(arenaRelocationBlocksRuntime()||!civicZones().some(z=>z.kind==='arena')){missing.clear();return;}
   const arena=savedArenaPlacement(),point=arenaPoint(arena.origin,arena.rotation,local);
   if(gameplayPlayers().some(p=>p.isValid&&p.dimension.id===arena.dimension&&distance(p.location,point)<=64)){
    reconcileArenaAttendant(point,arena.dimension);
    reconcileArenaAttendant(arenaPoint(arena.origin,arena.rotation,standings),arena.dimension,'standings');
   }else missing.clear();
  }catch{missing.clear();}
 },40);
}
