import {world} from '@minecraft/server';
import {CIVIC_CATALOG} from './civic_catalog.js';
import {arenaPlacementGeometry} from './arena_geometry.js';
import {ARENA_PROFILE} from './arena_profile.js';
import {validateCivicZones,type CivicPoint,type CivicZone} from './civic_zones.js';

export type PlaceableCivicKind='arena'|'gazebo'|'nether_hub'|'map'|'bounty';
export interface CivicPlacement {kind:PlaceableCivicKind;origin:CivicPoint;rotation:0|90|180|270;}
export function civicOriginFromCenter(center:CivicPoint,rotation:number,width:number,length:number):CivicPoint{
 if(![center.x,center.y,center.z].every(Number.isSafeInteger)||![0,90,180,270].includes(rotation))throw Error('Use whole-number center coordinates, base Y and a quarter-turn rotation');
 return {x:center.x-Math.floor((rotation%180?length:width)/2),y:center.y,z:center.z-Math.floor((rotation%180?width:length)/2)};
}
export function civicCenter(p:CivicPlacement):CivicPoint{
 const [w,,l]=civicProfile(p.kind).dimensions;
 return {x:p.origin.x+Math.floor((p.rotation%180?l:w)/2),y:p.origin.y,z:p.origin.z+Math.floor((p.rotation%180?w:l)/2)};
}
export const CIVIC_NAMES={arena:'Arena',gazebo:'Lottery Gazebo',nether_hub:'Nether Portal Hub',bounty:'Bounty Board',map:'World Map Monument'};
export function civicTransform(p:CivicPoint,origin:CivicPoint,rotation:number,width:number,length:number):CivicPoint{
 if(![0,90,180,270].includes(rotation))throw Error('Choose a quarter-turn rotation');
 const [x,z]=rotation===90?[length-1-p.z,p.x]:rotation===180?[width-1-p.x,length-1-p.z]:rotation===270?[p.z,width-1-p.x]:[p.x,p.z];
 return {x:origin.x+x,y:origin.y+p.y,z:origin.z+z};
}
export function civicProfile(kind:PlaceableCivicKind){
 if(kind==='arena')return {asset:'economy:arena_colosseum',dimensions:ARENA_PROFILE.dimensions,sha256:ARENA_PROFILE.sourceSha256,anchors:ARENA_PROFILE.anchors,fixtures:[]};
 if(kind==='gazebo'||kind==='nether_hub'||kind==='map'||kind==='bounty')return CIVIC_CATALOG[kind];
 throw Error('Choose a reviewed civic structure');
}
/** Intended entrance/standing height minus the model's verified standing offset. */
export function civicStandingOffset(kind:PlaceableCivicKind):number{
 if(kind==='arena'){
  const entry=ARENA_PROFILE.standing.find(point=>point.role==='entry');
  if(!entry||entry.y!==ARENA_PROFILE.floorY)throw Error('Arena entrance and pit heights require review');
  return entry.y;
 }
 return kind==='nether_hub'?1:0;
}
export function civicPlacementFromGround(kind:PlaceableCivicKind,center:CivicPoint,rotation:CivicPlacement['rotation']):CivicPlacement{
 const [w,,l]=civicProfile(kind).dimensions;
 return {kind,rotation,origin:civicOriginFromCenter({...center,y:center.y-civicStandingOffset(kind)},rotation,w,l)};
}
export function civicGroundY(p:CivicPlacement):number{return p.origin.y+civicStandingOffset(p.kind);}
export function civicPlacementZone(p:CivicPlacement):CivicZone{
 if(!p||![p.origin?.x,p.origin?.y,p.origin?.z].every(Number.isSafeInteger)||![0,90,180,270].includes(p.rotation))throw Error('Use whole-number minimum corner coordinates and a quarter-turn rotation');
 const profile=civicProfile(p.kind),[w,h,l]=profile.dimensions;
 const zone:CivicZone={id:`civic:${p.kind}`,kind:p.kind,name:p.kind==='arena'?'Colosseum':CIVIC_NAMES[p.kind],dimension:'minecraft:overworld',min:{...p.origin},max:{x:p.origin.x+(p.rotation%180?l:w)-1,y:p.origin.y+h-1,z:p.origin.z+(p.rotation%180?w:l)-1},fixtures:profile.fixtures.map(f=>({...civicTransform(f,p.origin,p.rotation,w,l),typeId:f.typeId,service:f.service}))};
 validateCivicZones([zone]);return zone;
}
export function verifyCivicPlacement(p:CivicPlacement):void{
 const profile=civicProfile(p.kind),[w,,l]=profile.dimensions,dimension=world.getDimension('minecraft:overworld');
 for(const a of [...profile.anchors,...profile.fixtures]){
  const point=civicTransform(a,p.origin,p.rotation,w,l);
  if(dimension.getBlock(point)?.typeId!==a.typeId)throw Error(`Structure landmark missing at ${point.x},${point.y},${point.z}`);
 }
 if(p.kind==='arena')for(const s of ARENA_PROFILE.standing){
  const point=civicTransform({x:Math.floor(s.x),y:s.y,z:Math.floor(s.z)},p.origin,p.rotation,w,l);
  if(!dimension.getBlock(point)?.isAir||!dimension.getBlock({...point,y:point.y+1})?.isAir||dimension.getBlock({...point,y:point.y-1})?.typeId!==s.support)throw Error(`Arena standing position unsupported or obstructed at ${point.x},${point.y},${point.z}`);
 }
 if(p.kind==='arena'){
  const geometry=arenaPlacementGeometry({version:1,dimension:'minecraft:overworld',origin:p.origin,rotation:p.rotation,sourceSha256:ARENA_PROFILE.sourceSha256});
  for(const point of geometry.arenaFfaSpawns??[]){
   if(!dimension.getBlock(point)?.isAir||!dimension.getBlock({...point,y:point.y+1})?.isAir||!dimension.getBlock({...point,y:point.y-1})?.isSolid)throw Error(`FFA standing position unsupported or obstructed at ${point.x},${point.y},${point.z}`);
  }
 }

}
