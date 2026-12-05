/** Commissioned Central Town + Colosseum for the native arena fixture.
 * Setup uses the same production functions as the operator menus:
 *  - Civic town setup → "Review and save town corners" (civic_setup.ts) builds
 *    the civic:town zone literal and calls saveCivicZone + Land Claim ACK.
 *  - Structure Placement → Arena → "Place new" (civic_placement_ui.ts) calls
 *    placeCivicStructure with persistArenaPlacement as afterVerification.
 * No direct structureManager.place or fixture-only placement record is used.
 * Land Claim's own authoritative claim records are read back through the
 * disposable audit listener (arena_claim_fixture.js) staged into the actual
 * Land Claim pack by arena_native.py; Economy's civic registry is only intent. */
import {world,system,PlayerPermissionLevel,type Dimension,type Player,type Vector3} from '@minecraft/server';
import type {EconomyPlatform} from '../../server-addons/economy/src/runtime/platform.js';
import {ARENA_PROFILE} from '../../server-addons/economy/src/runtime/arena_profile.js';
import {arenaPlacementGeometry,type ArenaPlacement} from '../../server-addons/economy/src/runtime/arena_geometry.js';
import {civicPlacementFromGround,civicPlacementZone,civicGroundY,verifyCivicPlacement,type CivicPlacement} from '../../server-addons/economy/src/runtime/civic_structures.js';
import {placeCivicStructure,placementOperation} from '../../server-addons/economy/src/runtime/civic_placement.js';
import {previewCivicRelocation,waitForCivicSettling} from '../../server-addons/economy/src/runtime/civic_relocation.js';
import {civicZones,civicRegistrationPending,saveCivicZone,waitForCivicRegistration,type CivicZone} from '../../server-addons/economy/src/runtime/civic_zones.js';
import {persistArenaPlacement} from '../../server-addons/economy/src/gameplay/arena_setup_ui.js';
import {loadCommissionedZoneConfig,type CombatZoneCoordinates} from '../../server-addons/economy/src/gameplay/combat_integration.js';
import {assert,wait} from './native_support.js';

/** Center X/Z and ground/entrance Y typed into "Place new"; origin stays 96,80,96
 * so the restore aggregate and every chained case reuse the same Colosseum. */
export const NATIVE_ARENA_CENTER={x:117,y:83,z:117} as const;
export const NATIVE_ARENA_ORIGIN={x:96,y:80,z:96} as const;
/** Operator-marked town corners. They enclose the bank, the Colosseum, the
 * personal-home column (x=150) and the grave/return witness chests. */
export const NATIVE_TOWN_CORNERS=[{x:-48,y:83,z:-48},{x:175,y:83,z:175}] as const;
/** Pre-change fixture key from the direct structureManager.place scene. */
export const LEGACY_ARENA_SCENE_KEY='qualification:arena_scene';
const AUDIT_EVENT='qualification:arena_claim_audit';

/** Exact literal produced by openCivicSetup "Review and save town corners". */
export function nativeTownZone():CivicZone{
 const [a,b]=NATIVE_TOWN_CORNERS;
 return {id:'civic:town',kind:'town',name:'Central Town',dimension:'minecraft:overworld',min:{x:Math.min(a.x,b.x),y:-64,z:Math.min(a.z,b.z)},max:{x:Math.max(a.x,b.x),y:319,z:Math.max(a.z,b.z)},fixtures:[]};
}
export function nativeArenaCivicPlacement():CivicPlacement{
 const placement=civicPlacementFromGround('arena',{...NATIVE_ARENA_CENTER},0);
 assert(JSON.stringify(placement.origin)===JSON.stringify(NATIVE_ARENA_ORIGIN),'Production ground-to-origin derivation moved the native Colosseum origin');
 return placement;
}
/** Same projection as civic_placement_ui.ts arenaPlacement(). */
export function arenaPlacementOf(p:CivicPlacement):ArenaPlacement{return {version:1,dimension:'minecraft:overworld',origin:p.origin,rotation:p.rotation,sourceSha256:ARENA_PROFILE.sourceSha256};}
const encloses=(outer:{min:{x:number;z:number};max:{x:number;z:number}},inner:{min:{x:number;z:number};max:{x:number;z:number}})=>outer.min.x<=inner.min.x&&outer.max.x>=inner.max.x&&outer.min.z<=inner.min.z&&outer.max.z>=inner.max.z;

/** Central Town through the production civic registration + Land Claim ACK. */
export async function commissionNativeCentralTown(platform:EconomyPlatform,receipt:any):Promise<CivicZone>{
 const town=nativeTownZone(),bank=platform.bank.getState(),arena=civicPlacementZone(nativeArenaCivicPlacement());
 assert(bank&&bank.dimension===town.dimension&&encloses(town,bank.bounds),'Native Central Town corners must enclose the commissioned bank');
 assert(encloses(town,arena)&&encloses(town,{min:{x:146,z:110},max:{x:158,z:150}}),'Native Central Town corners must enclose the Colosseum, homes and witnesses');
 assert(!civicRegistrationPending(),'A civic registration is still awaiting Land Claim; inspect the seed before arena qualification');
 const existing=civicZones().find(zone=>zone.kind==='town');
 if(existing){
  assert(JSON.stringify(existing)===JSON.stringify(town),'Seed already has a different Central Town; do not remodel it for arena qualification');
  receipt.nativeCentralTown={reused:true,zone:existing};return existing;
 }
 saveCivicZone(town);await waitForCivicRegistration(town);
 assert(civicZones().some(zone=>JSON.stringify(zone)===JSON.stringify(town)),'Central Town registration was not acknowledged by Land Claim');
 receipt.nativeCentralTown={reused:false,zone:town,path:'civic_setup.openCivicSetup(save town corners) -> saveCivicZone -> economy:civic_zones_ack'};return town;
}

/** Colosseum through Structure Placement "Place new" (placeCivicStructure). */
export async function commissionNativeColosseum(platform:EconomyPlatform,operator:Player,receipt:any):Promise<{placement:ArenaPlacement;zone:CivicZone;config:CombatZoneCoordinates;fresh:boolean}>{
 assert(world.getDynamicProperty(LEGACY_ARENA_SCENE_KEY)===undefined,'Seed contains the legacy directly placed arena scene; start from a clean commissioned bank seed');
 const civic=nativeArenaCivicPlacement(),zone=civicPlacementZone(civic),placement=arenaPlacementOf(civic),dimension=world.getDimension(zone.dimension);
 const registered=civicZones().find(row=>row.id==='civic:arena');let fresh=false;
 if(registered){
  assert(JSON.stringify(registered)===JSON.stringify(zone),'Seed already registered a different Colosseum; do not remodel it for arena qualification');
  const operation=placementOperation('arena');assert(operation?.phase==='REGISTERED'&&JSON.stringify(operation.placement)===JSON.stringify(civic),'Registered Colosseum lacks its completed production placement record');
  verifyCivicPlacement(civic);
 }else{
  assert(operator.isValid&&operator.playerPermissionLevel===PlayerPermissionLevel.Operator,'Native Colosseum placement needs an Operator simulated player (default-player-permission-level=operator)');
  assert(placementOperation('arena')===undefined&&world.getDynamicProperty('bedrock_econ:combat_zone')===undefined,'Seed has an unfinished Colosseum placement or saved arena geometry; recover it with Register existing, do not place again');
  const wasMaintenance=platform.bank.isMaintenance();platform.bank.setMaintenance(operator,true);
  try{
   // Disposable level foundation of reviewed replaceable material (stone) up to
   // the entrance support plane; refuses to replace any non-air original block.
   const groundY=civicGroundY(civic)-1;let placed=0;
   for(let x=zone.min.x;x<=zone.max.x;x++){
    for(let z=zone.min.z;z<=zone.max.z;z++)for(let y=civic.origin.y;y<=groundY;y++){
     const block=dimension.getBlock({x,y,z});assert(block,'Native Colosseum foundation chunk is unloaded');
     if(block.typeId==='minecraft:stone')continue;assert(block.isAir,`Native Colosseum foundation would replace ${block.typeId} at ${x},${y},${z}`);block.setType('minecraft:stone');placed++;
    }
    if((x-zone.min.x)%8===7)await wait(1);
   }
   receipt.nativeColosseumFoundationBlocks=placed;
   const allowed=()=>platform.bank.isMaintenance();
   await waitForCivicSettling(zone,()=>operator.isValid&&allowed());
   const relocations=previewCivicRelocation(zone,platform.bank.getState());
   const placed_=await placeCivicStructure(civic,{player:operator,allowed,relocations,bank:()=>platform.bank.getState(),afterVerification:q=>persistArenaPlacement(arenaPlacementOf(q))});
   assert(JSON.stringify(placed_)===JSON.stringify(zone),'Production placement registered different Colosseum bounds');fresh=true;
   receipt.nativeColosseumPlacement={path:'civic_placement_ui.openStructurePlacement(Place new) -> placeCivicStructure -> persistArenaPlacement -> saveCivicZone -> economy:civic_zones_ack',relocations:relocations.length,operation:placementOperation('arena')?.phase};
  }finally{platform.bank.setMaintenance(operator,wasMaintenance);}
 }
 const config=loadCommissionedZoneConfig();assert(config,'Production persisted arena geometry is missing or blocked by a relocation record');
 const geometry=arenaPlacementGeometry(placement) as unknown as Record<string,unknown>,persisted=config as unknown as Record<string,unknown>;
 for(const key of Object.keys(geometry))assert(JSON.stringify(persisted[key])===JSON.stringify(geometry[key]),`Persisted arena geometry differs from the placed Colosseum (${key})`);
 assert(config.arenaCheckpoint&&config.arenaCheckpoint.x===Math.floor(config.safePlazaSpawn.x)&&config.arenaCheckpoint.y===config.safePlazaSpawn.y-1&&config.arenaCheckpoint.z===Math.floor(config.safePlazaSpawn.z),'Persisted arena checkpoint is not the reviewed entrance floor');
 assert(civicZones().some(row=>JSON.stringify(row)===JSON.stringify(zone)),'Colosseum civic registration was not acknowledged by Land Claim');
 receipt.nativeColosseumCivicZone={reused:!fresh,zone};
 return {placement,zone,config,fresh};
}

let auditSequence=0;
/** Round trip to the disposable reader inside the actual Land Claim pack. */
export async function landClaimAudit(dimension:Dimension,points:ReadonlyArray<{label:string;location:Vector3}>):Promise<any>{
 assert(points.length<=8,'Too many Land Claim audit points');
 const requestId=`qualification_arena_claims_${++auditSequence}_${Date.now()}`;let ack:any;
 const listener=(event:any)=>{if(event.id!==AUDIT_EVENT+'_ack'||event.sourceType!=='Server'||event.sourceEntity||event.sourceBlock)return;try{const packet=JSON.parse(event.message);if(packet.requestId===requestId)ack=packet;}catch{}};
 system.afterEvents.scriptEventReceive.subscribe(listener);
 try{
  dimension.runCommand('scriptevent '+AUDIT_EVENT+' '+JSON.stringify({version:1,requestId,dimension:dimension.id,points:points.map(p=>({label:p.label,x:p.location.x,y:p.location.y,z:p.location.z}))}));
  const end=system.currentTick+40;while(!ack&&system.currentTick<end)await wait(1);
 }finally{system.afterEvents.scriptEventReceive.unsubscribe(listener);}
 assert(ack,'Land Claim claim audit did not answer: the disposable Land Claim audit fixture or the current Land Claim archive is not staged');
 assert(ack.ready===true,'Land Claim claim audit failed: '+String(ack.error));
 return ack;
}
const claimSummary=(claim:any)=>({id:claim.id,kind:claim.civicKind,owner:claim.owner,dimension:claim.dimension,min:claim.min,max:claim.max,baseY:claim.baseY,flags:claim.flags});
/** Requirement: Land Claim itself holds civic:arena inside civic:town before combat. */
export async function proveLandClaimCivicClaims(dimension:Dimension,town:CivicZone,arena:CivicZone,probes:{pit:Vector3;townOnly:Vector3;entrance:Vector3},receipt:any):Promise<any>{
 const ack=await landClaimAudit(dimension,[{label:'pit',location:probes.pit},{label:'townOnly',location:probes.townOnly},{label:'entrance',location:probes.entrance}]);
 assert(ack.storageReady===true,'Land Claim storage is not ready; claims are not authoritative');
 const pick=(zone:CivicZone)=>{
  const rows=(ack.civic as any[]).filter(claim=>claim.id===zone.id);assert(rows.length===1,`Land Claim holds ${rows.length} ${zone.id} claims instead of exactly one`);const claim=rows[0];
  assert(claim.owner==='Server'&&claim.civicManaged===true&&claim.civicKind===zone.kind&&!claim.baseId&&claim.dimension===zone.dimension,`Land Claim ${zone.id} is not a Server civic ${zone.kind} claim`);
  assert(claim.min?.x===zone.min.x&&claim.min?.z===zone.min.z&&claim.max?.x===zone.max.x&&claim.max?.z===zone.max.z&&claim.baseY===zone.min.y+35,`Land Claim ${zone.id} bounds differ from the registered civic zone`);
  assert(claim.flags?.pvp===false,`Land Claim ${zone.id} must still enforce its registered PvP protection`);return claim;
 };
 const townClaim=pick(town),arenaClaim=pick(arena);
 assert(encloses(townClaim,arenaClaim)&&townClaim.baseY<=arenaClaim.baseY,'Land Claim civic:arena is not inside the civic:town claim');
 const at=(label:string)=>(ack.points as any[]).find(point=>point.label===label);
 assert(at('pit')?.claimId==='civic:arena','Land Claim does not resolve the arena pit to civic:arena');
 assert(at('townOnly')?.claimId==='civic:town','Land Claim does not resolve the town outside the pit to civic:town');
 const proof={tick:ack.tick,storageReady:ack.storageReady,arena:claimSummary(arenaClaim),town:claimSummary(townClaim),arenaInsideTown:true,points:ack.points,otherCivicClaims:(ack.civic as any[]).filter(claim=>claim.id!=='civic:arena'&&claim.id!=='civic:town').map(claim=>claim.id)};
 receipt.landClaimCivicProof=proof;receipt.checks.nativeLandClaimCivicArenaInsideTown=true;return proof;
}
/** Land Claim's view of the Economy civic arena combat lease (Stage 5A). */
export async function landClaimArenaLease(dimension:Dimension,points:ReadonlyArray<{label:string;location:Vector3}>=[]):Promise<any>{
 const ack=await landClaimAudit(dimension,points);return {tick:ack.tick,lease:ack.lease,points:ack.points};
}
