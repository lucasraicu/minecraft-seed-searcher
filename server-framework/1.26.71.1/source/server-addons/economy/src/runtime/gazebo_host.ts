import {world,system,type Entity,type Player,PlayerPermissionLevel} from '@minecraft/server';
import {CIVIC_CATALOG} from './civic_catalog.js';
import {civicZones,contains,type CivicPoint,type CivicZone} from './civic_zones.js';
import {civicTransform,civicPlacementZone,verifyCivicPlacement,type CivicPlacement} from './civic_structures.js';
class GazeboUnloaded extends Error {}
/** Lottery & Auctions keeps its original record, proof, actor type and nonce format; Bounties is a separate role. */
export type GazeboHostRole='lottery'|'bounties';
interface RoleSpec{key:string;proof:string;type:string;tag:string;label:string;nonce:RegExp;prefix:string;name:string;cell:{x:number;y:number;z:number;support:string;approach:{x:number;y:number;z:number}};}
const ROLES:Record<GazeboHostRole,RoleSpec>={
 lottery:{key:'bedrock_econ:gazebo_host_v1',proof:'economy:gazebo_host',type:'economy:lottery_host',tag:'economy:gazebo_host',label:'§6Lottery & Auctions§r\nInteract for tickets or bids',nonce:/^gazebo_host_[a-z0-9_]+$/,prefix:'gazebo_host_',name:'lottery host',cell:CIVIC_CATALOG.gazebo.host},
 bounties:{key:'bedrock_econ:gazebo_bounty_host_v1',proof:'economy:gazebo_bounty_host',type:'economy:bounty_host',tag:'economy:gazebo_bounty_host',label:'§cBounties§r\nInteract for the bounty board',nonce:/^gazebo_bounty_host_[a-z0-9_]+$/,prefix:'gazebo_bounty_host_',name:'Bounties host',cell:CIVIC_CATALOG.gazebo.bountyHost},
};
export const GAZEBO_HOST_ROLES:readonly GazeboHostRole[]=['lottery','bounties'];
export const GAZEBO_HOST_KEYS={lottery:ROLES.lottery.key,bounties:ROLES.bounties.key} as const;
interface RetiredHost{id:string;nonce:string;}
export interface GazeboHostState{version:1;placement:CivicPlacement;zoneSignature:string;nonce:string;phase:'INTENT'|'READY'|'HELD';entityId?:string;retired:RetiredHost[];reason?:string;}
export interface GazeboHostPreview{placement:CivicPlacement;zoneSignature:string;point:CivicPoint;approach:CivicPoint;existingSignature:string;}
const signature=(zone:CivicZone)=>JSON.stringify([zone.dimension,zone.min,zone.max,zone.fixtures]);
export function gazeboHostState(role:GazeboHostRole='lottery'):GazeboHostState|undefined{
 const spec=ROLES[role],raw=world.getDynamicProperty(spec.key);if(raw===undefined)return;
 const state=JSON.parse(String(raw)) as GazeboHostState;
 if(state.version!==1||state.placement?.kind!=='gazebo'||typeof state.zoneSignature!=='string'||typeof state.nonce!=='string'||!spec.nonce.test(state.nonce)||!['INTENT','READY','HELD'].includes(state.phase)||!Array.isArray(state.retired)||state.retired.length>8||new Set(state.retired.map(row=>row.id)).size!==state.retired.length||state.retired.some(row=>!row||typeof row.id!=='string'||!row.id||typeof row.nonce!=='string'||!spec.nonce.test(row.nonce))||state.entityId!==undefined&&(typeof state.entityId!=='string'||!state.entityId)||state.phase==='READY'&&!state.entityId)throw Error(role==='lottery'?'Gazebo host recovery record is invalid':'Gazebo Bounties host recovery record is invalid');
 civicPlacementZone(state.placement);return state;
}
function save(state:GazeboHostState,role:GazeboHostRole):void{const key=ROLES[role].key,raw=JSON.stringify(state);world.setDynamicProperty(key,raw);if(world.getDynamicProperty(key)!==raw)throw Error('Gazebo host save could not be verified; inspect before retrying');}
function registeredZone(p:CivicPlacement):CivicZone{
 const expected=civicPlacementZone(p),zone=civicZones().find(z=>z.kind==='gazebo');
 if(!zone||signature(zone)!==signature(expected))throw Error('Register this exact gazebo and rotation before adding its host');return zone;
}
export function gazeboHostPoints(p:CivicPlacement,role:GazeboHostRole='lottery'):{point:CivicPoint;approach:CivicPoint}{
 const profile=CIVIC_CATALOG.gazebo,cell=ROLES[role].cell,[w,,l]=profile.dimensions,block=civicTransform(cell,p.origin,p.rotation,w,l),approach=civicTransform(cell.approach,p.origin,p.rotation,w,l);
 return {point:{x:block.x+.5,y:block.y,z:block.z+.5},approach:{x:approach.x+.5,y:approach.y,z:approach.z+.5}};
}
function verifyFloor(p:CivicPlacement,role:GazeboHostRole):CivicZone{
 const zone=registeredZone(p),dimension=world.getDimension(zone.dimension);
 for(const position of Object.values(gazeboHostPoints(p,role))){
  const floor=dimension.getBlock({...position,y:position.y-1});
  if(!floor)throw new GazeboUnloaded('Gazebo chunk is unloaded');
  if(!contains(zone,zone.dimension,position)||floor.typeId!==ROLES[role].cell.support)throw Error('Load and restore the reviewed host floor and approach');
  for(let y=0;y<3;y++){const block=dimension.getBlock({...position,y:position.y+y});if(!block)throw new GazeboUnloaded('Gazebo chunk is unloaded');if(!block.isAir)throw Error('Keep the host position and its approach clear above the floor');}
 }
 return zone;
}
const actors=(zone:CivicZone,role:GazeboHostRole)=>world.getDimension(zone.dimension).getEntities({type:ROLES[role].type});
function entity(id:string|undefined):Entity|undefined{if(!id)return;try{const value=world.getEntity(id);return value?.isValid?value:undefined;}catch{return;}}
function proof(actor:Entity,nonce:string,role:GazeboHostRole):boolean{return actor.isValid&&actor.typeId===ROLES[role].type&&actor.getDynamicProperty(ROLES[role].proof)===nonce&&!actor.getComponent('minecraft:inventory');}
const near=(actor:{location:CivicPoint},point:CivicPoint,limit:number)=>Math.hypot(actor.location.x-point.x,actor.location.y-point.y,actor.location.z-point.z)<=limit;
export function previewGazeboHost(placement:CivicPlacement,role:GazeboHostRole='lottery'):GazeboHostPreview{
 if(placement.kind!=='gazebo')throw Error('Choose the registered gazebo');
 const p=JSON.parse(JSON.stringify(placement)) as CivicPlacement;verifyCivicPlacement(p);verifyFloor(p,role);
 const state=gazeboHostState(role);return {placement:p,zoneSignature:signature(registeredZone(p)),...gazeboHostPoints(p,role),existingSignature:JSON.stringify(state??null)};
}
/** Recovery never creates a host for a previously READY but missing identity. */
export function reconcileGazeboHost(role:GazeboHostRole='lottery'):Entity|undefined{
 const state=gazeboHostState(role),spec=ROLES[role];if(!state)return;
 try{
  const zone=registeredZone(state.placement);if(signature(zone)!==state.zoneSignature)throw Error('Registered gazebo changed');verifyFloor(state.placement,role);
  // Only explicitly retired, proof-bound service actors can be removed. They own no stock or balances.
  for(const retired of state.retired){const old=entity(retired.id);if(old){if(!proof(old,retired.nonce,role))throw Error('Retired host identity changed');old.remove();}}
  const matches=actors(zone,role).filter(actor=>actor.getDynamicProperty(spec.proof)===state.nonce);
  if(matches.length>1)throw Error('Duplicate host identity requires operator review');
  let host=entity(state.entityId)??matches[0];
  if(host&&!proof(host,state.nonce,role))throw Error('Saved host identity changed');
  const unknown=actors(zone,role).filter(actor=>contains(zone,actor.dimension.id,actor.location)&&!matches.some(match=>match.id===actor.id));
  if(unknown.length)throw Error(`Another ${spec.name} is in the gazebo; inspect it before creating or replacing one`);
  if(!host){
   if(state.phase!=='INTENT')throw Error('Saved host is missing or unloaded. Load the gazebo and explicitly review replacement');
   host=world.getDimension(zone.dimension).spawnEntity<string>(spec.type,gazeboHostPoints(state.placement,role).point);
   host.setDynamicProperty(spec.proof,state.nonce);host.addTag(spec.tag);
   if(!proof(host,state.nonce,role))throw Error('Spawn identity could not be verified');
  }
  const {point,approach}=gazeboHostPoints(state.placement,role);
  if(host.dimension.id!==zone.dimension||!near(host,point,.01)||host.nameTag!==spec.label)host.teleport(point,{dimension:world.getDimension(zone.dimension),checkForBlocks:true,rotation:{x:0,y:Math.atan2(-(approach.x-point.x),approach.z-point.z)*180/Math.PI}});if(host.nameTag!==spec.label)host.nameTag=spec.label;
  if(state.entityId!==host.id||state.phase!=='READY'||state.reason){state.entityId=host.id;state.phase='READY';delete state.reason;save(state,role);}
  return host;
 }catch(error){if(error instanceof GazeboUnloaded||error instanceof Error&&error.name==='LocationInUnloadedChunkError')return;const reason=String(error).slice(0,300);if(state.phase!=='HELD'||state.reason!==reason){state.phase='HELD';state.reason=reason;try{save(state,role);}catch{}}throw error;}
}
export function configureGazeboHost(preview:GazeboHostPreview,player:Player,allowed:()=>boolean,replace=false,role:GazeboHostRole='lottery'):void{
 if(!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator||!allowed())throw Error('Operator setup access changed');
 const current=previewGazeboHost(preview.placement,role);
 if(JSON.stringify(current)!==JSON.stringify(preview))throw Error('Gazebo, host or floor changed; reopen the preview');
 const old=gazeboHostState(role);
 if(old&&!replace){reconcileGazeboHost(role);return;}
 const retired=old?[...old.retired,...(old.entityId?[{id:old.entityId,nonce:old.nonce}]:[])]:[];
 // Also retire a crash-created actor recovered by nonce before replacing.
 if(old&&!old.entityId){for(const actor of actors(registeredZone(old.placement),role))if(proof(actor,old.nonce,role)&&!retired.some(row=>row.id===actor.id))retired.push({id:actor.id,nonce:old.nonce});}
 if(retired.length>8)throw Error('Host replacement history needs operator review; no actors changed');
 save({version:1,placement:current.placement,zoneSignature:current.zoneSignature,nonce:`${ROLES[role].prefix}${Date.now().toString(36)}_${Math.floor(Math.random()*1e9).toString(36)}`,phase:'INTENT',retired},role);
 reconcileGazeboHost(role);
}
export interface GazeboHostsPreview{lottery:GazeboHostPreview;bounties:GazeboHostPreview;}
/** Both hosts are previewed before either is created, so a blocked Bounties floor changes nothing. */
export function previewGazeboHosts(placement:CivicPlacement):GazeboHostsPreview{return {lottery:previewGazeboHost(placement,'lottery'),bounties:previewGazeboHost(placement,'bounties')};}
/**
 * Fresh gazebo: creates Lottery & Auctions, then Bounties. Existing gazebo: reconnects the saved Lottery host
 * without a second actor and adds Bounties once. `replace` names the single role whose saved identity is retired.
 */
export function configureGazeboHosts(preview:GazeboHostsPreview,player:Player,allowed:()=>boolean,replace?:GazeboHostRole):void{
 for(const role of GAZEBO_HOST_ROLES)configureGazeboHost(preview[role],player,allowed,replace===role,role);
}
function readyHost(target:Entity,role:GazeboHostRole):{state:GazeboHostState;zone:CivicZone;point:CivicPoint}|undefined{
 const state=gazeboHostState(role);if(!state||state.phase!=='READY'||target.id!==state.entityId||!proof(target,state.nonce,role))return;
 const zone=registeredZone(state.placement),{point}=gazeboHostPoints(state.placement,role);
 if(target.dimension.id!==zone.dimension||!near(target,point,.25))return;
 return {state,zone,point};
}
export function gazeboHostAnchor(target:Entity):({dimension:string}&CivicPoint)|undefined{
 try{
  const ready=readyHost(target,'lottery');if(!ready)return;
  const fixture=ready.zone.fixtures.find(f=>f.service==='lottery');if(!fixture)return;return {dimension:ready.zone.dimension,x:fixture.x,y:fixture.y,z:fixture.z};
 }catch{return;}
}
/** Cheap identity check for the before-event; the deferred call must use bountyHostAvailable. */
export function isBountyHost(target:Entity):boolean{try{return !!readyHost(target,'bounties');}catch{return false;}}
/**
 * Re-resolves the saved Bounties identity on the deferred interaction: the same READY actor, proof, registered
 * gazebo, loaded and unobstructed floor/approach, and a valid player within reach in the same dimension.
 */
export function bountyHostAvailable(player:Player,target:Entity):boolean{
 try{
  if(!player.isValid||!target.isValid)return false;
  const ready=readyHost(target,'bounties');if(!ready||signature(ready.zone)!==ready.state.zoneSignature)return false;
  if(entity(ready.state.entityId)?.id!==target.id)return false;
  verifyFloor(ready.state.placement,'bounties');
  return player.dimension.id===ready.zone.dimension&&near(player,ready.point,8);
 }catch{return false;}
}
let installed=false;
const retryable=(state:GazeboHostState)=>state.phase!=='HELD'||state.reason?.includes('unloaded')||state.reason==='Error: Load and restore the reviewed host floor and approach';
export function installGazeboHost():void{
 if(installed)return;installed=true;
 system.runInterval(()=>{
  // Each role recovers independently; a held Bounties host never stops the Lottery host and vice versa.
  for(const role of GAZEBO_HOST_ROLES){try{const state=gazeboHostState(role);if(state&&retryable(state))reconcileGazeboHost(role);}catch(error){console.warn(`[GAZEBO_HOST] ${role}: ${String(error)}`);}}
 },100);
}
