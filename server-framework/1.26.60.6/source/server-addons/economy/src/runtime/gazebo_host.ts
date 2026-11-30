import {world,system,type Entity,type Player,PlayerPermissionLevel} from '@minecraft/server';
import {CIVIC_CATALOG} from './civic_catalog.js';
import {civicZones,contains,type CivicPoint,type CivicZone} from './civic_zones.js';
import {civicTransform,civicPlacementZone,verifyCivicPlacement,type CivicPlacement} from './civic_structures.js';
class GazeboUnloaded extends Error {}
const HOST_LABEL='§6Lottery & Auctions§r\nInteract for tickets or bids';
const KEY='bedrock_econ:gazebo_host_v1',PROOF='economy:gazebo_host',TYPE='economy:lottery_host';
interface RetiredHost{id:string;nonce:string;}
export interface GazeboHostState{version:1;placement:CivicPlacement;zoneSignature:string;nonce:string;phase:'INTENT'|'READY'|'HELD';entityId?:string;retired:RetiredHost[];reason?:string;}
export interface GazeboHostPreview{placement:CivicPlacement;zoneSignature:string;point:CivicPoint;approach:CivicPoint;existingSignature:string;}
const signature=(zone:CivicZone)=>JSON.stringify([zone.dimension,zone.min,zone.max,zone.fixtures]);
export function gazeboHostState():GazeboHostState|undefined{
 const raw=world.getDynamicProperty(KEY);if(raw===undefined)return;
 const state=JSON.parse(String(raw)) as GazeboHostState;
 if(state.version!==1||state.placement?.kind!=='gazebo'||typeof state.zoneSignature!=='string'||typeof state.nonce!=='string'||!/^gazebo_host_[a-z0-9_]+$/.test(state.nonce)||!['INTENT','READY','HELD'].includes(state.phase)||!Array.isArray(state.retired)||state.retired.length>8||new Set(state.retired.map(row=>row.id)).size!==state.retired.length||state.retired.some(row=>!row||typeof row.id!=='string'||!row.id||typeof row.nonce!=='string'||!/^gazebo_host_[a-z0-9_]+$/.test(row.nonce))||state.entityId!==undefined&&(typeof state.entityId!=='string'||!state.entityId)||state.phase==='READY'&&!state.entityId)throw Error('Gazebo host recovery record is invalid');
 civicPlacementZone(state.placement);return state;
}
function save(state:GazeboHostState):void{const raw=JSON.stringify(state);world.setDynamicProperty(KEY,raw);if(world.getDynamicProperty(KEY)!==raw)throw Error('Gazebo host save could not be verified; inspect before retrying');}
function registeredZone(p:CivicPlacement):CivicZone{
 const expected=civicPlacementZone(p),zone=civicZones().find(z=>z.kind==='gazebo');
 if(!zone||signature(zone)!==signature(expected))throw Error('Register this exact gazebo and rotation before adding its host');return zone;
}
export function gazeboHostPoints(p:CivicPlacement):{point:CivicPoint;approach:CivicPoint}{
 const profile=CIVIC_CATALOG.gazebo,[w,,l]=profile.dimensions,block=civicTransform(profile.host,p.origin,p.rotation,w,l),approach=civicTransform(profile.host.approach,p.origin,p.rotation,w,l);
 return {point:{x:block.x+.5,y:block.y,z:block.z+.5},approach:{x:approach.x+.5,y:approach.y,z:approach.z+.5}};
}
function verifyFloor(p:CivicPlacement):void{
 const zone=registeredZone(p),dimension=world.getDimension(zone.dimension);
 for(const position of Object.values(gazeboHostPoints(p))){
  const floor=dimension.getBlock({...position,y:position.y-1});
  if(!floor)throw new GazeboUnloaded('Gazebo chunk is unloaded');
  if(!contains(zone,zone.dimension,position)||floor.typeId!==CIVIC_CATALOG.gazebo.host.support)throw Error('Load and restore the reviewed host floor and approach');
  for(let y=0;y<3;y++){const block=dimension.getBlock({...position,y:position.y+y});if(!block)throw new GazeboUnloaded('Gazebo chunk is unloaded');if(!block.isAir)throw Error('Keep the host position and its approach clear above the floor');}
 }
}
const actors=(zone:CivicZone)=>world.getDimension(zone.dimension).getEntities({type:TYPE});
function entity(id:string|undefined):Entity|undefined{if(!id)return;try{const value=world.getEntity(id);return value?.isValid?value:undefined;}catch{return;}}
function proof(actor:Entity,nonce:string):boolean{return actor.isValid&&actor.typeId===TYPE&&actor.getDynamicProperty(PROOF)===nonce&&!actor.getComponent('minecraft:inventory');}
export function previewGazeboHost(placement:CivicPlacement):GazeboHostPreview{
 if(placement.kind!=='gazebo')throw Error('Choose the registered gazebo');
 const p=JSON.parse(JSON.stringify(placement)) as CivicPlacement;verifyCivicPlacement(p);verifyFloor(p);
 const state=gazeboHostState();return {placement:p,zoneSignature:signature(registeredZone(p)),...gazeboHostPoints(p),existingSignature:JSON.stringify(state??null)};
}
/** Recovery never creates a host for a previously READY but missing identity. */
export function reconcileGazeboHost():Entity|undefined{
 const state=gazeboHostState();if(!state)return;
 try{
  const zone=registeredZone(state.placement);if(signature(zone)!==state.zoneSignature)throw Error('Registered gazebo changed');verifyFloor(state.placement);
  // Only explicitly retired, proof-bound service actors can be removed. They own no stock or balances.
  for(const retired of state.retired){const old=entity(retired.id);if(old){if(!proof(old,retired.nonce))throw Error('Retired host identity changed');old.remove();}}
  const matches=actors(zone).filter(actor=>actor.getDynamicProperty(PROOF)===state.nonce);
  if(matches.length>1)throw Error('Duplicate host identity requires operator review');
  let host=entity(state.entityId)??matches[0];
  if(host&&!proof(host,state.nonce))throw Error('Saved host identity changed');
  const unknown=actors(zone).filter(actor=>contains(zone,actor.dimension.id,actor.location)&&!matches.some(match=>match.id===actor.id));
  if(unknown.length)throw Error('Another lottery host is in the gazebo; inspect it before creating or replacing one');
  if(!host){
   if(state.phase!=='INTENT')throw Error('Saved host is missing or unloaded. Load the gazebo and explicitly review replacement');
   host=world.getDimension(zone.dimension).spawnEntity<string>(TYPE,gazeboHostPoints(state.placement).point);
   host.setDynamicProperty(PROOF,state.nonce);host.addTag('economy:gazebo_host');
   if(!proof(host,state.nonce))throw Error('Spawn identity could not be verified');
  }
  const {point,approach}=gazeboHostPoints(state.placement);
  if(host.dimension.id!==zone.dimension||Math.hypot(host.location.x-point.x,host.location.y-point.y,host.location.z-point.z)>.01||host.nameTag!==HOST_LABEL)host.teleport(point,{dimension:world.getDimension(zone.dimension),checkForBlocks:true,rotation:{x:0,y:Math.atan2(-(approach.x-point.x),approach.z-point.z)*180/Math.PI}});if(host.nameTag!==HOST_LABEL)host.nameTag=HOST_LABEL;
  if(state.entityId!==host.id||state.phase!=='READY'||state.reason){state.entityId=host.id;state.phase='READY';delete state.reason;save(state);}
  return host;
 }catch(error){if(error instanceof GazeboUnloaded||error instanceof Error&&error.name==='LocationInUnloadedChunkError')return;const reason=String(error).slice(0,300);if(state.phase!=='HELD'||state.reason!==reason){state.phase='HELD';state.reason=reason;try{save(state);}catch{}}throw error;}
}
export function configureGazeboHost(preview:GazeboHostPreview,player:Player,allowed:()=>boolean,replace=false):void{
 if(!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator||!allowed())throw Error('Operator setup access changed');
 const current=previewGazeboHost(preview.placement);
 if(JSON.stringify(current)!==JSON.stringify(preview))throw Error('Gazebo, host or floor changed; reopen the preview');
 const old=gazeboHostState();
 if(old&&!replace){reconcileGazeboHost();return;}
 const retired=old?[...old.retired,...(old.entityId?[{id:old.entityId,nonce:old.nonce}]:[])]:[];
 // Also retire a crash-created actor recovered by nonce before replacing.
 if(old&&!old.entityId){for(const actor of actors(registeredZone(old.placement)))if(proof(actor,old.nonce)&&!retired.some(row=>row.id===actor.id))retired.push({id:actor.id,nonce:old.nonce});}
 if(retired.length>8)throw Error('Host replacement history needs operator review; no actors changed');
 save({version:1,placement:current.placement,zoneSignature:current.zoneSignature,nonce:`gazebo_host_${Date.now().toString(36)}_${Math.floor(Math.random()*1e9).toString(36)}`,phase:'INTENT',retired});
 reconcileGazeboHost();
}
export function gazeboHostAnchor(target:Entity):({dimension:string}&CivicPoint)|undefined{
 try{
  const state=gazeboHostState();if(!state||state.phase!=='READY'||target.id!==state.entityId||!proof(target,state.nonce))return;
  const zone=registeredZone(state.placement),{point}=gazeboHostPoints(state.placement);
  if(target.dimension.id!==zone.dimension||Math.hypot(target.location.x-point.x,target.location.y-point.y,target.location.z-point.z)>.25)return;
  const fixture=zone.fixtures.find(f=>f.service==='lottery');if(!fixture)return;return {dimension:zone.dimension,x:fixture.x,y:fixture.y,z:fixture.z};
 }catch{return;}
}
let installed=false;
export function installGazeboHost():void{
 if(installed)return;installed=true;
 system.runInterval(()=>{try{const state=gazeboHostState();if(state && (state.phase!=='HELD'||state.reason?.includes('unloaded')||state.reason==='Error: Load and restore the reviewed host floor and approach'))reconcileGazeboHost();}catch(error){console.warn(`[GAZEBO_HOST] ${String(error)}`);}},100);
}
