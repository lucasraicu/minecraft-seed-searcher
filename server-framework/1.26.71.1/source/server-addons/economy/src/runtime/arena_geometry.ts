import {ARENA_PROFILE} from './arena_profile.js';
import type {Coordinate3D,BoundingBox3D} from './combat_runtime.js';
import type {CombatZoneCoordinates} from '../gameplay/combat_integration.js';
export type ArenaRotation=0|90|180|270;
export interface ArenaPlacement {version:1;dimension:string;origin:Coordinate3D;rotation:ArenaRotation;sourceSha256:string;}
/** Origin is the minimum corner of the placed43×24×43 bounding box. */
export function arenaPoint(origin:Coordinate3D,rotation:ArenaRotation,p:Coordinate3D):Coordinate3D {
 if(![0,90,180,270].includes(rotation)||![origin.x,origin.y,origin.z].every(Number.isSafeInteger))throw Error('Choose an integer arena minimum corner and a quarter-turn rotation');
 let x=p.x,z=p.z;
 if(rotation===90){x=43-p.z;z=p.x;}else if(rotation===180){x=43-p.x;z=43-p.z;}else if(rotation===270){x=p.z;z=43-p.x;}
 return {x:origin.x+x,y:origin.y+p.y,z:origin.z+z};
}
function box(origin:Coordinate3D,rotation:ArenaRotation,min:Coordinate3D,max:Coordinate3D):BoundingBox3D {
 const a=arenaPoint(origin,rotation,min),b=arenaPoint(origin,rotation,max);
 return {min:{x:Math.min(a.x,b.x),y:a.y,z:Math.min(a.z,b.z)},max:{x:Math.max(a.x,b.x),y:b.y,z:Math.max(a.z,b.z)}};
}
export function arenaPlacementGeometry(placement:ArenaPlacement):CombatZoneCoordinates {
 if(placement.version!==1||placement.sourceSha256!==ARENA_PROFILE.sourceSha256||placement.dimension!=='minecraft:overworld')throw Error('Arena placement must use the reviewed Overworld structure');
 const {origin,rotation}=placement;
 if(origin.y<-64||origin.y+ARENA_PROFILE.dimensions[1]-1>319||Math.abs(origin.x)>29999900||Math.abs(origin.z)>29999900)throw Error('Arena exceeds world limits');
 // Keep ordinary jumps, Jump Boost and upward knockback inside the pit's full
 // interior column. The old standing-height slice was not a fighting ceiling.
 const sections=ARENA_PROFILE.floorRows.map(([z,left,right])=>box(origin,rotation,{x:left,y:ARENA_PROFILE.floorY,z},{x:right+1,y:ARENA_PROFILE.dimensions[1]-1,z:z+1}));
 const arenaBounds={min:{x:Math.min(...sections.map(b=>b.min.x)),y:origin.y+ARENA_PROFILE.floorY,z:Math.min(...sections.map(b=>b.min.z))},max:{x:Math.max(...sections.map(b=>b.max.x)),y:origin.y+ARENA_PROFILE.dimensions[1]-1,z:Math.max(...sections.map(b=>b.max.z))}};
 const standing=(role:string)=>{
  const p=ARENA_PROFILE.standing.find(p=>p.role===role);if(!p)throw Error('Reviewed standing position missing');return arenaPoint(origin,rotation,p);
 };
 const entry=standing('entry');
  const ffaLocal=[{x:21.5,z:11.5},{x:28.5,z:14.5},{x:31.5,z:21.5},{x:28.5,z:28.5},{x:21.5,z:31.5},{x:14.5,z:28.5},{x:11.5,z:21.5},{x:14.5,z:14.5}];
  if(ffaLocal.some(p=>!ARENA_PROFILE.floorRows.some(([z,left,right])=>Math.floor(p.z)===z&&p.x>=left&&p.x<right+1)))throw Error('An FFA start lies outside the reviewed pit floor');
 return {dimension:placement.dimension,arenaBounds,arenaPublicBounds:box(origin,rotation,{x:0,y:0,z:0},{x:43,y:ARENA_PROFILE.dimensions[1],z:43}),arenaFloorSections:sections,
  arenaTeamSpawns:{team_a:[standing('team_a_0'),standing('team_a_1')],team_b:[standing('team_b_0'),standing('team_b_1')]},
  arenaFfaSpawns:ffaLocal.map(p=>arenaPoint(origin,rotation,{...p,y:ARENA_PROFILE.floorY})),
  plazaSafeBounds:box(origin,rotation,{x:35.01,y:2,z:18},{x:36,y:7,z:23}),safePlazaSpawn:entry,arenaSpectatorSpawn:entry,
  combatTagDurationMs:10000,ggDurationMs:6000,maxMatchDurationMs:300000};
}
