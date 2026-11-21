import {world,system,type Entity} from '@minecraft/server';
import type {CivicZone,CivicPoint} from './civic_zones.js';
import {civicZones} from './civic_zones.js';
import type {BankState} from './bank.js';
export interface CivicRelocation {id:string;typeId:string;from:CivicPoint;to:CivicPoint;state:'PLANNED'|'MOVING'|'MOVED';}
const movable=new Set(['minecraft:item','minecraft:cow','minecraft:pig','minecraft:sheep','minecraft:chicken','minecraft:rabbit']);
const inFootprint=(zone:CivicZone,p:CivicPoint)=>p.x>=zone.min.x&&p.x<zone.max.x+1&&p.z>=zone.min.z&&p.z<zone.max.z+1;
export function placementActors(zone:CivicZone):Entity[]{return world.getDimension(zone.dimension).getEntities({location:zone.min,volume:{x:zone.max.x-zone.min.x+1,y:zone.max.y-zone.min.y+1,z:zone.max.z-zone.min.z+1}}).filter(entity=>entity.isValid);}
function assertMovable(entity:Entity):void{
 if(entity.typeId==='minecraft:falling_block')throw Error('Falling blocks must settle before placement; wait and preview again');
 if(!entity.id||!movable.has(entity.typeId)||entity.nameTag||entity.getComponent('minecraft:inventory')||entity.getComponent('minecraft:tameable')?.isTamed||entity.getComponent('minecraft:leashable')?.isLeashed||entity.getComponent('minecraft:rideable')?.getRiders().length||entity.getComponent('minecraft:riding'))throw Error(`Entity ${entity.typeId} requires separate review; move attached, named, valuable or container entities manually`);
 if(entity.typeId==='minecraft:item'&&!entity.getComponent('minecraft:item')?.itemStack)throw Error('Dropped item identity is unavailable; no automatic relocation');
}
export function safeRelocationTarget(zone:CivicZone,p:CivicPoint,bank?:BankState):boolean{
 if(inFootprint(zone,p)||Math.abs(p.x)>29999000||Math.abs(p.z)>29999000||p.y< -62||p.y>316)return false;
 if(bank?.dimension===zone.dimension&&p.x>=bank.bounds.min.x-1&&p.x<=bank.bounds.max.x+1&&p.z>=bank.bounds.min.z-1&&p.z<=bank.bounds.max.z+1)return false;
 if(civicZones().some(other=>other.kind!=='town'&&other.dimension===zone.dimension&&p.x>=other.min.x-1&&p.x<=other.max.x+1&&p.z>=other.min.z-1&&p.z<=other.max.z+1))return false;
 const dimension=world.getDimension(zone.dimension);
 for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){
  const floor=dimension.getBlock({x:Math.floor(p.x)+dx,y:p.y-1,z:Math.floor(p.z)+dz});
  if(!floor?.isSolid||!['minecraft:grass_block','minecraft:dirt','minecraft:stone','minecraft:gravel','minecraft:sand'].includes(floor.typeId))return false;
  for(let dy=0;dy<3;dy++)if(!dimension.getBlock({x:Math.floor(p.x)+dx,y:p.y+dy,z:Math.floor(p.z)+dz})?.isAir)return false;
 }
 return !dimension.getEntities({location:p,maxDistance:2}).some(e=>e.isValid);
}
/** Read-only preview: at most 32 actors, 512 loaded candidate sites, no chunk loads. */
export function previewCivicRelocation(zone:CivicZone,bank?:BankState):CivicRelocation[]{
 const actors=placementActors(zone).sort((a,b)=>a.id.localeCompare(b.id));
 if(actors.length>32)throw Error('More than 32 entities need relocation; split the cleanup into reviewed batches');
 actors.forEach(assertMovable);if(!actors.length)return [];
 const dimension=world.getDimension(zone.dimension),targets:CivicPoint[]=[];
 let inspected=0;
 for(let ring=4;ring<=16&&targets.length<actors.length;ring+=4){
  for(let edge=0;edge<4&&targets.length<actors.length;edge++){
   const length=edge%2?zone.max.z-zone.min.z:zone.max.x-zone.min.x;
   for(let offset=0;offset<=length&&targets.length<actors.length;offset+=4){
    if(++inspected>512)throw Error('No bounded safe relocation space found. Prepare a clear supported area beside the footprint');
    const x=edge===1?zone.max.x+ring:edge===3?zone.min.x-ring:zone.min.x+offset;
    const z=edge===0?zone.min.z-ring:edge===2?zone.max.z+ring:zone.min.z+offset;
    const top=dimension.getTopmostBlock({x,z});if(!top)continue;
    const point={x:x+.5,y:top.location.y+1,z:z+.5};
    if(targets.some(t=>Math.hypot(t.x-point.x,t.z-point.z)<4)||!safeRelocationTarget(zone,point,bank))continue;
    targets.push(point);
   }
  }
 }
 if(targets.length<actors.length)throw Error('Not enough safe loaded space beside the footprint; prepare it and preview again');
 return actors.map((entity,i)=>({id:entity.id,typeId:entity.typeId,from:{...entity.location},to:targets[i],state:'PLANNED'}));
}
export function assertRelocationActors(zone:CivicZone,rows:readonly CivicRelocation[]):void{
 const actors=placementActors(zone),pending=rows.filter(row=>row.state!=='MOVED');
 if(actors.length!==pending.length)throw Error('Entities changed after preview; no further placement may proceed');
 for(const row of pending){const actor=actors.find(e=>e.id===row.id);if(!actor||actor.typeId!==row.typeId)throw Error('Entity identity changed after preview');assertMovable(actor);
  if(Math.hypot(actor.location.x-row.from.x,actor.location.y-row.from.y,actor.location.z-row.from.z)>2)throw Error('An entity moved after preview; review its current position');
 }
}
export function moveCivicActor(zone:CivicZone,row:CivicRelocation,bank?:BankState):void{
 const actor=placementActors(zone).find(e=>e.id===row.id);if(!actor||actor.typeId!==row.typeId)throw Error('Original entity is missing; never recreate it');
 assertMovable(actor);if(!safeRelocationTarget(zone,row.to,bank))throw Error('Relocation destination changed; inspect partial relocation before continuing');
 actor.teleport(row.to,{dimension:world.getDimension(zone.dimension),checkForBlocks:true});actor.clearVelocity();
 if(!actor.isValid||actor.id!==row.id||actor.dimension.id!==zone.dimension||Math.hypot(actor.location.x-row.to.x,actor.location.y-row.to.y,actor.location.z-row.to.z)>.1)throw Error('Relocation result is uncertain; inspect the original entity and saved coordinates');
}

/** Give transient falling blocks two seconds to settle, then require a fresh survey. */
export async function waitForCivicSettling(zone:CivicZone,allowed:()=>boolean):Promise<void>{
 for(let tick=0;tick<40;tick++){
  if(!allowed())throw Error('Operator access changed while waiting for falling blocks');
  if(!placementActors(zone).some(entity=>entity.typeId==='minecraft:falling_block'))return;
  await new Promise<void>(resolve=>system.runTimeout(resolve,1));
 }
 if(placementActors(zone).some(entity=>entity.typeId==='minecraft:falling_block'))throw Error('Falling blocks have not settled. Inspect the terrain and preview again');
}
