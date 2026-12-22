import {previewCivicRelocation,assertRelocationActors,moveCivicActor,type CivicRelocation} from './civic_relocation.js';
import {world,StructureRotation,PlayerPermissionLevel,type Player} from '@minecraft/server';
import {civicPlacementZone,civicProfile,civicGroundY,verifyCivicPlacement,type CivicPlacement,type PlaceableCivicKind} from './civic_structures.js';
import {civicZones,civicRegistrationPending,saveCivicZone,waitForCivicRegistration,validateCivicZones,type CivicZone} from './civic_zones.js';
import {requireCivicClaimClearance} from './civic_placement_claims.js';
import type {BankState} from './bank.js';

export type PlacementPhase='RELOCATING'|'PLACING'|'PLACED'|'REGISTRATION_PENDING'|'REGISTERED'|'NEEDS_REVIEW';
export interface CivicPlacementOperation {version:1;id:string;placement:CivicPlacement;phase:PlacementPhase;relocations?:CivicRelocation[];blocksStarted?:boolean;error?:string;}
const PREFIX='bedrock_econ:civic_placement_v1:';
/** Kinds that existing worlds may keep registered but that can never be placed again. */
export const RETIRED_PLACEMENT:ReadonlySet<PlaceableCivicKind>=new Set(['bounty']);
let busy=false;
const overlaps=(a:CivicZone,b:{min:{x:number;z:number};max:{x:number;z:number}})=>a.min.x<=b.max.x&&a.max.x>=b.min.x&&a.min.z<=b.max.z&&a.max.z>=b.min.z;
export function placementOperation(kind:PlaceableCivicKind):CivicPlacementOperation|undefined{
 const raw=world.getDynamicProperty(PREFIX+kind);if(raw===undefined)return;
 const value=JSON.parse(String(raw)) as CivicPlacementOperation;
 if(value.version!==1||value.placement?.kind!==kind||typeof value.id!=='string'||!['RELOCATING','PLACING','PLACED','REGISTRATION_PENDING','REGISTERED','NEEDS_REVIEW'].includes(value.phase))throw Error('Placement recovery record is invalid; inspect server storage before continuing');
 if(value.relocations!==undefined&&(!Array.isArray(value.relocations)||value.relocations.length>32||new Set(value.relocations.map(row=>row.id)).size!==value.relocations.length||value.relocations.some(row=>!row||typeof row.id!=='string'||!row.id||typeof row.typeId!=='string'||!['PLANNED','MOVING','MOVED'].includes(row.state)||![row.from,row.to].every(point=>point&&[point.x,point.y,point.z].every(Number.isFinite)))))throw Error('Entity relocation recovery evidence is invalid; inspect server storage');
 civicPlacementZone(value.placement);return value;
}
function writeOperation(value:CivicPlacementOperation):void{
 const encoded=JSON.stringify(value);world.setDynamicProperty(PREFIX+value.placement.kind,encoded);
 if(world.getDynamicProperty(PREFIX+value.placement.kind)!==encoded)throw Error('Placement recovery record could not be verified');
}
export function settlePlacementRegistration(zone:CivicZone):void{
 if(!['arena','gazebo','nether_hub','map','bounty'].includes(zone.kind))return;
 const old=placementOperation(zone.kind as PlaceableCivicKind);if(!old)return;
 if(JSON.stringify(civicPlacementZone(old.placement))!==JSON.stringify(zone))throw Error('Registered structure differs from the saved placement recovery location');
 old.phase='REGISTERED';delete old.error;writeOperation(old);
}
/** Read-only survey of the complete rotated footprint. No chunks are force-loaded. */
export function surveyCivicPlacement(p:CivicPlacement,bank?:BankState,options:{allowEntities?:boolean;operationId?:string}={}):CivicZone{
 if(RETIRED_PLACEMENT.has(p.kind))throw Error('The Bounty Board monument is retired. Existing monuments stay protected; use the gazebo Bounties host');
 const zone=civicPlacementZone(p),dimension=world.getDimension(zone.dimension),zones=civicZones();
 if(civicRegistrationPending())throw Error('Another civic registration is awaiting confirmation');
 if(zones.some(z=>z.kind===p.kind))throw Error('This structure is already registered; use Register existing to inspect it');
 if(p.kind==='arena'&&world.getDynamicProperty('bedrock_econ:combat_zone')!==undefined)throw Error('Arena coordinates are already saved; use Register existing');
 validateCivicZones([...zones,zone]);
 if(bank&&bank.dimension===zone.dimension&&overlaps(zone,bank.bounds))throw Error('Placement overlaps Central Bank');
 for(const other of zones){
  if(other.dimension!==zone.dimension||!overlaps(zone,other))continue;
  if(other.kind==='town'&&other.min.x<=zone.min.x&&other.max.x>=zone.max.x&&other.min.z<=zone.min.z&&other.max.z>=zone.max.z)continue;
  throw Error('Placement overlaps an existing civic boundary');
 }
 const old=placementOperation(p.kind);
 if(old&&!(options.operationId===old.id&&old.phase==='RELOCATING')){const q=old.placement;throw Error(`A ${old.phase.toLowerCase().replace(/_/g,' ')} placement already exists at ${q.origin.x},${q.origin.y},${q.origin.z}; use Register existing there. Do not place it again.`);}
 for(const player of world.getAllPlayers())if(player.isValid&&player.dimension.id===zone.dimension&&player.location.x>=zone.min.x&&player.location.x<zone.max.x+1&&player.location.z>=zone.min.z&&player.location.z<zone.max.z+1&&player.location.y>=zone.min.y&&player.location.y<zone.max.y+1)throw Error('Everyone must leave the structure footprint before placement');
 if(!options.allowEntities&&dimension.getEntities({location:zone.min,volume:{x:zone.max.x-zone.min.x+1,y:zone.max.y-zone.min.y+1,z:zone.max.z-zone.min.z+1}}).some(e=>e.isValid))throw Error('Move animals, entities and loose items outside the footprint before placement');
 for(let x=zone.min.x;x<=zone.max.x;x++)for(let z=zone.min.z;z<=zone.max.z;z++){
  const top=dimension.getTopmostBlock({x,z});
  if(!top||!dimension.getBlock({x,y:zone.max.y,z}))throw Error(`Footprint chunk unloaded at ${x},${z}; visit the area before placing`);
  const groundY=civicGroundY(p)-1;
  if(top.location.y!==groundY||!top.isSolid)throw Error(`Use a clear, level footprint: surface at ${x},${top.location.y},${z}, expected Y=${groundY}`);
  // Only the arena's reviewed foundation may replace natural ground below its entrance.
  if(p.kind==='arena')for(let y=p.origin.y;y<=groundY;y++){
   const block=dimension.getBlock({x,y,z});
   if(!block||!['minecraft:grass_block','minecraft:dirt','minecraft:stone','minecraft:gravel','minecraft:sand'].includes(block.typeId))throw Error(`Arena foundation contains an unreviewed block at ${x},${y},${z}; only grass, dirt, stone, gravel or sand may be replaced`);
  }
  if(p.kind==='nether_hub' &&!['minecraft:grass_block','minecraft:dirt'].includes(top.typeId))throw Error('Nether hub base may replace only the existing grass/dirt surface plane');
 }
 return zone;
}
export interface CivicPlacementContext {player:Player;allowed:()=>boolean;bank:()=>BankState|undefined;afterVerification?:(p:CivicPlacement)=>void;relocations?:readonly CivicRelocation[];}
export async function placeCivicStructure(input:CivicPlacement,context:CivicPlacementContext):Promise<CivicZone>{
 if(busy)throw Error('Another structure placement is running');
 busy=true;let operation:CivicPlacementOperation|undefined;
 const allowed=()=>context.player.isValid&&context.player.playerPermissionLevel===PlayerPermissionLevel.Operator&&context.player.dimension.id==='minecraft:overworld'&&context.allowed();
 try{
  // Own a stable copy so asynchronous validation cannot change the surveyed bounds.
  const p=JSON.parse(JSON.stringify(input)) as CivicPlacement;
  if(!allowed())throw Error('Placement requires an Overworld operator with bank maintenance enabled');
  const relocations=JSON.parse(JSON.stringify(context.relocations??[])) as CivicRelocation[];
  if(relocations.length>32||relocations.some(row=>row.state!=='PLANNED'))throw Error('Invalid relocation preview');
  const zone=surveyCivicPlacement(p,context.bank(),{allowEntities:relocations.length>0});
  if(relocations.length){
   // Recompute approved destinations from current loaded state; reject tampered/stale previews.
   if(JSON.stringify(previewCivicRelocation(zone,context.bank()).map(({id,typeId,to})=>({id,typeId,to})))!==JSON.stringify(relocations.map(({id,typeId,to})=>({id,typeId,to}))))throw Error('Relocation preview changed; review the new actors and destinations');
   for(const row of relocations)await requireCivicClaimClearance({...zone,fixtures:[],min:{x:Math.floor(row.to.x)-1,y:row.to.y-1,z:Math.floor(row.to.z)-1},max:{x:Math.floor(row.to.x)+1,y:row.to.y+2,z:Math.floor(row.to.z)+1}});
  }
  await requireCivicClaimClearance(zone);
  if(!allowed())throw Error('Operator access, dimension or maintenance changed; no structure was placed');
  surveyCivicPlacement(p,context.bank(),{allowEntities:relocations.length>0});
  if(relocations.length)assertRelocationActors(zone,relocations);
  const profile=civicProfile(p.kind),asset=world.structureManager.get(profile.asset);
  if(!asset||[asset.size.x,asset.size.y,asset.size.z].join()!==profile.dimensions.join())throw Error('The reviewed structure asset is missing or has unexpected dimensions');
  operation={version:1,id:`placement_${Date.now()}_${Math.floor(Math.random()*1000000)}`,placement:p,phase:relocations.length?'RELOCATING':'PLACING',relocations,blocksStarted:false};writeOperation(operation);
  for(const row of relocations){
   if(!allowed())throw Error('Operator access changed during entity relocation');
   surveyCivicPlacement(p,context.bank(),{allowEntities:true,operationId:operation.id});assertRelocationActors(zone,relocations);
   row.state='MOVING';writeOperation(operation);moveCivicActor(zone,row,context.bank());row.state='MOVED';writeOperation(operation);
  }
  if(relocations.length)surveyCivicPlacement(p,context.bank(),{operationId:operation.id});
  operation.phase='PLACING';operation.blocksStarted=true;writeOperation(operation);
  const rotations={0:StructureRotation.None,90:StructureRotation.Rotate90,180:StructureRotation.Rotate180,270:StructureRotation.Rotate270};
  world.structureManager.place(asset,world.getDimension(zone.dimension),p.origin,{rotation:rotations[p.rotation],includeBlocks:true,includeEntities:false,integrity:1});
  operation.phase='PLACED';writeOperation(operation);
  verifyCivicPlacement(p);context.afterVerification?.(p);
  saveCivicZone(zone);operation.phase='REGISTRATION_PENDING';writeOperation(operation);
  await waitForCivicRegistration(zone);
  operation.phase='REGISTERED';delete operation.error;writeOperation(operation);return zone;
 }catch(error){
  if(operation){operation.phase='NEEDS_REVIEW';operation.error=String(error).slice(0,500);try{writeOperation(operation);}catch{}
   console.warn(`[CIVIC_PLACEMENT] ${JSON.stringify(operation)}`);
   if(!operation.blocksStarted)throw Error(`Entity relocation needs review: ${String(error)}. Structure blocks were not written. Inspect saved original/destination coordinates before any retry; do not recreate entities.`);
   const p=operation.placement;
   throw Error(`Placement needs review at ${p.origin.x},${p.origin.y},${p.origin.z}: ${String(error)}. Do not place it again; repair or register the existing structure.`);
  }
  throw error;
 }finally{busy=false;}
}
