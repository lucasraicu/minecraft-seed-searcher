import {world,system,ScriptEventSource,PlayerPermissionLevel,BlockPermutation,StructureSaveMode,type Player} from '@minecraft/server';
import {relocateArenaHeight,type ArenaMovePreview,type ArenaMoveRecord,type ArenaMovePort} from '../core/arena_relocation.js';
import type {EconomyPlatform} from './platform.js';
import {ARENA_PROFILE} from './arena_profile.js';
import {arenaPlacementGeometry,type ArenaPlacement} from './arena_geometry.js';
import {civicZones,saveCivicZone,waitForCivicRegistration,civicRegistrationPending} from './civic_zones.js';
import {civicPlacementZone,verifyCivicPlacement} from './civic_structures.js';
import {requireCivicClaimClearance} from './civic_placement_claims.js';
import {computeChecksum} from '../core/storage.js';
import {ARENA_MOVE_KEY,ARENA_PROCESS_NONCE,savedArenaAttendant} from './arena_relocation_state.js';
const BACKUP_PROOF='bedrock_econ:arena_move_paired_backup_v1';
const wait=()=>new Promise<void>(resolve=>system.runTimeout(resolve,1));
const configKey='bedrock_econ:combat_zone';
export interface ArenaHeightMoveRecord extends ArenaMoveRecord{bootNonce:string;targetConfigurationSignature?:string;}
const config=(placement:ArenaPlacement)=>{const geometry=arenaPlacementGeometry(placement);return {...geometry,arenaCheckpoint:{x:Math.floor(geometry.safePlazaSpawn.x),y:geometry.safePlazaSpawn.y-1,z:Math.floor(geometry.safePlazaSpawn.z)}};};
export function arenaMoveDetachType(id:string):boolean{return ['minecraft:sand','minecraft:gravel','minecraft:lever','minecraft:wall_banner','minecraft:lantern','minecraft:flower_pot','minecraft:tripwire','minecraft:light_blue_carpet'].includes(id);}
function decorativeLeaf(value:BlockPermutation):boolean{return /(?:_leaves|:leaves2?)$/.test(value.type.id)&&value.getState('persistent_bit')!==undefined;}
/** Engine-derived leaf scheduling and wire suspension can change when the same
 * blocks receive neighbor updates. Types, support blocks, powered/disarmed/
 * attached flags, connections and every other saved state remain exact. */
export function permutation(value:BlockPermutation):string{return JSON.stringify([value.type.id,Object.entries(value.getAllStates()).filter(([key])=>!(decorativeLeaf(value)&&key==='update_bit'||value.type.id==='minecraft:trip_wire'&&key==='suspended_bit')).sort(([a],[b])=>a.localeCompare(b))]);}

function placement(value:ArenaMovePreview['from']):ArenaPlacement{return {version:1,dimension:'minecraft:overworld',...value};}
export function arenaHeightMoveRecord():ArenaHeightMoveRecord|undefined{
 const raw=world.getDynamicProperty(ARENA_MOVE_KEY);if(raw===undefined)return;const value=JSON.parse(String(raw));
 if(value.version!==1||typeof value.id!=='string'||!value.preview||!['BACKUP','PLACING','CLEANUP','PUBLISHING','RESTART_REQUIRED','HELD'].includes(value.phase))throw Error('Arena move journal needs review');
 const manifest=value.cleanupManifest;
 if(manifest){
  if(!Number.isSafeInteger(manifest.total)||manifest.total<0||manifest.total>43*43*16||!Array.isArray(manifest.digests)||manifest.digests.length!==Math.ceil(manifest.total/64))throw Error('Arena cleanup manifest is invalid');
  const cleanup=[];
  for(let i=0;i<manifest.digests.length;i++){const chunk=world.getDynamicProperty(`${ARENA_MOVE_KEY}:${value.id}:${i}`);if(typeof chunk!=='string'||computeChecksum(chunk)!==manifest.digests[i])throw Error('Arena cleanup journal shard is missing or changed');const rows=JSON.parse(chunk);if(!Array.isArray(rows)||rows.length>64)throw Error('Invalid arena cleanup shard');cleanup.push(...rows);}
  if(cleanup.length!==manifest.total)throw Error('Arena cleanup journal is incomplete');value.preview.cleanup=cleanup;
 }
 return value;
}
export function savedArenaPlacement():ArenaPlacement{
 const zone=civicZones().find(row=>row.kind==='arena'),raw=world.getDynamicProperty(configKey);if(!zone||typeof raw!=='string')throw Error('Register the existing exact arena geometry before changing its height');
 const saved=JSON.parse(raw);
 for(const rotation of [0,90,180,270] as const){
  const candidate:ArenaPlacement={version:1,dimension:zone.dimension,origin:{...zone.min},rotation,sourceSha256:ARENA_PROFILE.sourceSha256},geometry=config(candidate);
  if(['arenaBounds','arenaTeamSpawns','arenaFfaSpawns','safePlazaSpawn','arenaCheckpoint'].every(key=>JSON.stringify((saved as any)[key])===JSON.stringify((geometry as any)[key])))return candidate;
 }
 throw Error('Saved arena geometry does not identify this exact reviewed structure and rotation');
}
export function assertArenaMoveIdle(platform:EconomyPlatform):void{
 if(!platform.bank.isMaintenance()||!platform.engine.getDiagnostics().healthy||!platform.engine.getDiagnostics().invariantHolds||platform.engine.isFrozen()||platform.engine.getFencedOpIds().length)throw Error('Enable maintenance and resolve financial recovery before moving the arena');
 if(civicRegistrationPending())throw Error('Finish pending civic protection registration first');
 const ledger=platform.engine.getLedger();
 for(const hold of ledger.publicHolds.values()){
  if(hold.kind==='ARENA_ESCROW'&&hold.status==='HELD'||/^arena:(reservation|spawn_cleanup:|practice_return:|respawn:)/.test(hold.holdId))throw Error('Resolve all matches, queues, stakes, spawn/home cleanup and practice returns before relocation');
  if(hold.holdId==='arena:queue'&&hold.payload&&JSON.parse(hold.payload).data?.entries?.length)throw Error('Arena queue must be empty');
 }
 for(const recovery of ledger.recoveries.values())if(['PENDING','BLOCKED'].includes(recovery.status)&&/arena|practice|respawn/i.test(JSON.stringify(recovery)))throw Error('Resolve saved arena custody before relocation');
}
function actors(preview:ArenaMovePreview):void{
 const min={...preview.from.origin,y:Math.min(preview.from.origin.y,preview.to.origin.y)},max={x:min.x+42,y:Math.max(preview.from.origin.y,preview.to.origin.y)+23,z:min.z+42},dimension=world.getDimension('minecraft:overworld');
 const present=dimension.getEntities({location:min,volume:{x:43,y:max.y-min.y+1,z:43}}).filter(entity=>entity.isValid&&!savedArenaAttendant(entity));if(present.length)throw Error(`Everyone, loose items, decorations and other entities must leave the complete arena move volume: ${present.slice(0,6).map(entity=>entity.typeId).join(', ')}`);
 for(const player of world.getAllPlayers())if(player.isValid&&player.dimension.id===dimension.id&&player.location.x>=min.x&&player.location.x<max.x+1&&player.location.z>=min.z&&player.location.z<max.z+1&&player.location.y>=min.y&&player.location.y<max.y+1)throw Error('Players must leave both old and new arena heights');
}
async function survey(preview:ArenaMovePreview,guard:()=>void,cleanup?:ArenaMovePreview['cleanup'],details?:{detachCount:number}):Promise<string>{
 const source=world.structureManager.get('economy:arena_colosseum');if(!source||source.size.x!==43||source.size.y!==24||source.size.z!==43)throw Error('Reviewed arena asset is unavailable');
 const dimension=world.getDimension('minecraft:overworld'),from=preview.from.origin,to=preview.to.origin,minY=Math.min(from.y,to.y),maxY=Math.max(from.y,to.y)+23,rows:string[]=[];let count=0;
 // Block types must match the reviewed rotated source. The persistent native
 // snapshot preserves the actual rotations/states; inventories/liquids are refused.
 for(let x=0;x<43;x++)for(let z=0;z<43;z++)for(let y=minY;y<=maxY;y++){
  const point={x:from.x+x,y,z:from.z+z},block=dimension.getBlock(point);if(!block)throw Error('Load the entire arena and destination before preview');
  if(block.isWaterlogged||block.isLiquid||block.getComponent('minecraft:inventory'))throw Error('Liquids or container custody require separate review before relocation');
  const encoded=permutation(block.permutation);rows.push(encoded);
  if(y>=from.y&&y<from.y+24){
   const rotation=preview.from.rotation,[sx,sz]=rotation===90?[z,42-x]:rotation===180?[42-x,42-z]:rotation===270?[42-z,x]:[x,z];
   const expected=source.getBlockPermutation({x:sx,y:y-from.y,z:sz});
   if((expected?.type.id??'minecraft:air')!==block.typeId)throw Error(`Existing arena differs from reviewed source at ${point.x},${point.y},${point.z}; no blocks moved`);
   if(details&&arenaMoveDetachType(block.typeId))details.detachCount++;
   if(cleanup&&(y<to.y||y>=to.y+24)&&!block.isAir)cleanup.push({point,permutation:encoded});
  }else if(!block.isAir&&!['minecraft:grass_block','minecraft:dirt','minecraft:stone','minecraft:gravel','minecraft:sand'].includes(block.typeId))throw Error('New foundation volume contains an unreviewed block');
  if(++count%256===0){await wait();guard();}
 }
 return computeChecksum(JSON.stringify(rows));
}
export async function previewArenaHeight(player:Player,platform:EconomyPlatform,groundY:number,allowed:()=>boolean=()=>true):Promise<ArenaMovePreview>{
 if(!Number.isSafeInteger(groundY))throw Error('Use whole-number intended entrance height');const from=savedArenaPlacement(),to={...from,origin:{...from.origin,y:groundY-ARENA_PROFILE.floorY}};
 if(Math.abs(to.origin.y-from.origin.y)>16||to.origin.y===from.origin.y||to.origin.y< -64||to.origin.y+23>319)throw Error('Choose a changed entrance height within 16 blocks and world limits');
 const preview:ArenaMovePreview={version:1,from:{origin:from.origin,rotation:from.rotation,sourceSha256:from.sourceSha256},to:{origin:to.origin,rotation:to.rotation,sourceSha256:to.sourceSha256},geometrySignature:String(world.getDynamicProperty(configKey)),worldSignature:'preview',cleanup:[]};
 const guard=()=>{if(!allowed()||!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator||player.dimension.id!=='minecraft:overworld')throw Error('Operator access changed');assertArenaMoveIdle(platform);actors(preview);if(world.getDynamicProperty(configKey)!==preview.geometrySignature)throw Error('Saved arena geometry changed');};
 guard();
 const dimension=world.getDimension('minecraft:overworld'),ground=to.origin.y+ARENA_PROFILE.floorY;
 for(const [x,z] of [[from.origin.x-1,from.origin.z-1],[from.origin.x+43,from.origin.z-1],[from.origin.x-1,from.origin.z+43],[from.origin.x+43,from.origin.z+43],[from.origin.x+21,from.origin.z-1],[from.origin.x+21,from.origin.z+43]]){
  const support=dimension.getBlock({x,y:ground-1,z});if(!support?.isSolid||!['minecraft:grass_block','minecraft:dirt','minecraft:stone','minecraft:gravel','minecraft:sand'].includes(support.typeId)||!dimension.getBlock({x,y:ground,z})?.isAir||!dimension.getBlock({x,y:ground+1,z})?.isAir)throw Error('Intended entrance height does not match the loaded natural ground beside the arena');
 }
 await requireCivicClaimClearance(civicPlacementZone({kind:'arena',origin:to.origin,rotation:to.rotation}),civicPlacementZone({kind:'arena',origin:from.origin,rotation:from.rotation}));guard();verifyCivicPlacement({kind:'arena',origin:from.origin,rotation:from.rotation});const details={detachCount:0};preview.worldSignature=await survey(preview,guard,preview.cleanup,details);preview.detachCount=details.detachCount;guard();
 return preview;
}
/** Host backup preparation must publish a verified paired-backup proof tied to
 * the exact preview. This function never accepts a checkbox or typed path. */
export function createArenaHeightMovePort(player:Player,platform:EconomyPlatform,preview:ArenaMovePreview,allowed:()=>boolean=()=>true):ArenaMovePort{
 if(platform.isNativeArenaHeightMoveQualified?.()!==true)throw Error('Current-source backed arena move and restart recovery must pass native qualification before relocation');
 const dimension=world.getDimension('minecraft:overworld');
 const guard=()=>{if(!allowed()||!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator||player.dimension.id!==dimension.id)throw Error('Operator session changed');assertArenaMoveIdle(platform);actors(preview);if(world.getDynamicProperty(configKey)!==preview.geometrySignature)throw Error('Saved arena geometry changed');};
 let cleanupManifest:{total:number;digests:string[]}|undefined;const detachedOriginals=new Set<string>();
 const write=(record:ArenaMoveRecord)=>{
  if(!cleanupManifest){
   const chunks=Array.from({length:Math.ceil(record.preview.cleanup.length/64)},(_,i)=>JSON.stringify(record.preview.cleanup.slice(i*64,i*64+64)));
   if(chunks.some(chunk=>chunk.length>29000))throw Error('Arena cleanup evidence exceeds a bounded shard');
   cleanupManifest={total:record.preview.cleanup.length,digests:chunks.map(computeChecksum)};
   // Publish the intent header first. Partial shard writes contain no block effects
   // and remain a visible held/review record rather than enabling a new move.
   const initial={...record,preview:{...record.preview,cleanup:[]},cleanupManifest,bootNonce:ARENA_PROCESS_NONCE};world.setDynamicProperty(ARENA_MOVE_KEY,JSON.stringify(initial));
   for(let i=0;i<chunks.length;i++){const key=`${ARENA_MOVE_KEY}:${record.id}:${i}`;world.setDynamicProperty(key,chunks[i]);if(world.getDynamicProperty(key)!==chunks[i])throw Error('Arena cleanup shard save unverified');}
  }
  const value={...record,preview:{...record.preview,cleanup:[]},cleanupManifest,bootNonce:ARENA_PROCESS_NONCE,...(record.phase==='RESTART_REQUIRED'?{targetConfigurationSignature:String(world.getDynamicProperty(configKey))}:{})};
  const encoded=JSON.stringify(value);if(encoded.length>30000)throw Error('Arena cleanup header exceeds bounded storage');world.setDynamicProperty(ARENA_MOVE_KEY,encoded);if(world.getDynamicProperty(ARENA_MOVE_KEY)!==encoded)throw Error('Arena move journal readback failed');
 };
 const port:ArenaMovePort={guard:()=>guard(),survey:()=>survey(preview,guard),load:()=>arenaHeightMoveRecord(),save:write,
  pairedBackup:()=>{const raw=world.getDynamicProperty(BACKUP_PROOF);if(typeof raw!=='string')throw Error('Prepare and verify the stopped paired world+packs backup on the host first');const proof=JSON.parse(raw);if(proof.version!==1||proof.previewSignature!==computeChecksum(JSON.stringify(preview))||proof.expiresAt<Date.now()||proof.expiresAt>Date.now()+300000||!proof.verified)throw Error('Paired backup proof is stale or belongs to a different preview');return {id:proof.id,manifestSha256:proof.manifestSha256};},
  createNativeBackup:async record=>{
   const from=preview.from.origin,to=preview.to.origin,id=`economy:${record.id}`,union=`${id}_union`;
   world.structureManager.createFromWorld(id,dimension,from,{x:from.x+42,y:from.y+23,z:from.z+42},{includeBlocks:true,includeEntities:false,saveMode:StructureSaveMode.World});
   world.structureManager.createFromWorld(union,dimension,{...from,y:Math.min(from.y,to.y)},{x:from.x+42,y:Math.max(from.y,to.y)+23,z:from.z+42},{includeBlocks:true,includeEntities:false,saveMode:StructureSaveMode.World});
   // Explicit air must be retained in native snapshots. An absent/void cell
   // cannot safely stand in for the original air during overlap/rollback.
   const source=world.structureManager.get(id),backup=world.structureManager.get(union);
   for(const [snapshot,origin] of [[source,from],[backup,{...from,y:Math.min(from.y,to.y)}]] as const){
    if(!snapshot)throw Error('Persistent arena backup missing');let written=0;
    for(let x=0;x<snapshot.size.x;x++)for(let y=0;y<snapshot.size.y;y++)for(let z=0;z<snapshot.size.z;z++){
     const actual=dimension.getBlock({x:origin.x+x,y:origin.y+y,z:origin.z+z});if(!actual)throw Error('Backup source chunk unloaded');
     const cell={x,y,z},stored=snapshot.getBlockPermutation(cell);
     // Materialize omitted air; refuse missing nonair or changed native block
     // data before any arena blocks can be moved.
     if(!stored){
      if(!actual.isAir)throw Error(`Native backup omitted ${actual.typeId}; no arena blocks moved`);
      snapshot.setBlockPermutation(cell,actual.permutation,false);
     }
     const exact=snapshot.getBlockPermutation(cell);if(!exact||permutation(exact)!==permutation(actual.permutation))throw Error('Native backup does not preserve an exact original block');
     if(++written%256===0){await wait();guard();}
    }
    snapshot.saveToWorld();
   }
   if(!source)throw Error('Original arena source backup missing');
   // The reviewed decorative foliage must survive neighbor updates at its new
   // location. Keep untouched original/union backups; amend only a moving copy.
   world.structureManager.createFromWorld(`${id}_placement`,dimension,from,{x:from.x+42,y:from.y+23,z:from.z+42},{includeBlocks:true,includeEntities:false,saveMode:StructureSaveMode.World});
   const moving=world.structureManager.get(`${id}_placement`);if(!moving)throw Error('Independent moving snapshot missing');let stabilized=0;
   for(let x=0;x<43;x++)for(let y=0;y<24;y++)for(let z=0;z<43;z++){
    const cell={x,y,z},value=moving.getBlockPermutation(cell);
    if(value&&decorativeLeaf(value)){moving.setBlockPermutation(cell,value.withState('persistent_bit',true).withState('update_bit',false),false);stabilized++;}
    if((x*24*43+y*43+z+1)%256===0){await wait();guard();}
   }
   moving.saveToWorld();
   // Native bulk placement can notify carpet before its final support is placed.
   // Persist a body without fragile blocks, plus exact one-cell native snapshots
   // for the only reviewed fragile block-entity types. Restore details last.
   world.structureManager.createFromWorld(`${id}_body`,dimension,from,{x:from.x+42,y:from.y+23,z:from.z+42},{includeBlocks:true,includeEntities:false,saveMode:StructureSaveMode.World});
   const body=world.structureManager.get(`${id}_body`);if(!body)throw Error('Independent body snapshot missing');let detail=0;
   for(let y=0;y<24;y++)for(let x=0;x<43;x++)for(let z=0;z<43;z++){
    const cell={x,y,z},value=moving.getBlockPermutation(cell),original=source.getBlockPermutation(cell),expected=original&&decorativeLeaf(original)?original.withState('persistent_bit',true).withState('update_bit',false):original;
    if((value?.type.id??'minecraft:air')!==(expected?.type.id??'minecraft:air')||value&&expected&&permutation(value)!==permutation(expected))throw Error(`Independent moving snapshot changed original block ${x},${y},${z}`);
    if(value&&decorativeLeaf(value))body.setBlockPermutation(cell,value,false);
    if(value&&arenaMoveDetachType(value.type.id)){
     if(['minecraft:wall_banner','minecraft:flower_pot'].includes(value.type.id)){const point={x:from.x+x,y:from.y+y,z:from.z+z};world.structureManager.createFromWorld(`${id}_detail_${detail}`,dimension,point,point,{includeBlocks:true,includeEntities:false,saveMode:StructureSaveMode.World});}
     body.setBlockPermutation(cell,BlockPermutation.resolve('minecraft:air'),false);detail++;
    }
    if((y*43*43+x*43+z+1)%256===0){await wait();guard();}
   }
   body.saveToWorld();console.warn(`[ARENA_MOVE_FOLIAGE] ${JSON.stringify({transaction:record.id,stabilized})}`);
   if(!source||source.size.x!==43||source.size.y!==24||source.size.z!==43||!backup||backup.size.y!==24+Math.abs(from.y-to.y))throw Error('Persistent source and terrain-union backup could not be read back');return id;
  },
  placeOriginal:async record=>{
   const source=world.structureManager.get(record.nativeBackup!+'_placement'),original=world.structureManager.get(record.nativeBackup!);if(!source||!original)throw Error('Saved original structure backup is missing');
   // Clear only exact backed-up support-sensitive originals, top to bottom,
   // before their supports can change during the overlapping structure write.
   // Script setType(air) does not harvest/clone the block. Each intent is durable;
   // a lost reply holds the transaction rather than repeating this operation.
   const cells:Array<{point:{x:number;y:number;z:number};expected:BlockPermutation}>=[];
   for(let y=23;y>=0;y--)for(let x=0;x<43;x++)for(let z=0;z<43;z++){
    const expected=original.getBlockPermutation({x,y,z});if(expected&&arenaMoveDetachType(expected.type.id))cells.push({point:{x:preview.from.origin.x+x,y:preview.from.origin.y+y,z:preview.from.origin.z+z},expected});
   }
   if(cells.length!==preview.detachCount)throw Error('Support-sensitive source count changed');
   for(let i=0;i<cells.length;i++){
    guard();const {point,expected}=cells[i],block=dimension.getBlock(point);if(!block||permutation(block.permutation)!==permutation(expected))throw Error('Support-sensitive original changed before detachment');
    record.pendingDetach=point;write(record);block.setType('minecraft:air');if(!dimension.getBlock(point)?.isAir)throw Error('Support-sensitive detachment reply uncertain');
    record.detachCursor=i+1;delete record.pendingDetach;write(record);detachedOriginals.add(JSON.stringify(point));if((i+1)%128===0){await wait();guard();}
   }
   const body=world.structureManager.get(record.nativeBackup!+'_body');if(!body)throw Error('Backed arena body missing');
   world.structureManager.place(body,dimension,preview.to.origin,{includeBlocks:true,includeEntities:false,integrity:1});await wait();guard();
   let detail=0;
   // Carpet is last across every height, after pots/lanterns/tripwire and their
   // neighbor notifications; local bottom-up ordering alone is insufficient.
   for(let pass=0;pass<2;pass++){let sourceIndex=0;
   for(let y=0;y<24;y++)for(let x=0;x<43;x++)for(let z=0;z<43;z++){
    const value=source.getBlockPermutation({x,y,z});if(!value||!arenaMoveDetachType(value.type.id))continue;const backupIndex=sourceIndex++;if((value.type.id==='minecraft:light_blue_carpet')!==(pass===1))continue;
    const point={x:preview.to.origin.x+x,y:preview.to.origin.y+y,z:preview.to.origin.z+z};record.pendingDetail=point;write(record);guard();
    if(['minecraft:wall_banner','minecraft:flower_pot'].includes(value.type.id)){
     const snapshot=world.structureManager.get(`${record.nativeBackup}_detail_${backupIndex}`);if(!snapshot)throw Error('Exact native detail backup missing');world.structureManager.place(snapshot,dimension,point,{includeBlocks:true,includeEntities:false,integrity:1});
    }else{const block=dimension.getBlock(point);if(!block)throw Error('Arena detail chunk unloaded');block.setPermutation(value);}
    record.detailCursor=++detail;delete record.pendingDetail;write(record);if(detail%128===0){await wait();guard();}
   }
   }
   if(detail!==preview.detachCount)throw Error('Arena detail restoration incomplete');await wait();
  },
  verifyTarget:async record=>{
   const source=world.structureManager.get(record.nativeBackup!+'_placement');if(!source)throw Error('Original native backup is missing during target verification');let checked=0;
   for(let x=0;x<43;x++)for(let y=0;y<24;y++)for(let z=0;z<43;z++){
    const expected=source.getBlockPermutation({x,y,z}),point={x:preview.to.origin.x+x,y:preview.to.origin.y+y,z:preview.to.origin.z+z},actual=dimension.getBlock(point);
    if(!actual||actual.isWaterlogged||permutation(actual.permutation)!==permutation(expected??actual.permutation)||!expected&&!actual.isAir)throw Error(`Moved arena differs from its actual saved original at ${point.x},${point.y},${point.z}`);
    if(++checked%256===0){await wait();guard();}
   }
   verifyCivicPlacement({kind:'arena',origin:preview.to.origin,rotation:preview.to.rotation});
  },
  isDetachedOriginal:point=>detachedOriginals.has(JSON.stringify(point)),
  readPermutation:point=>{const block=dimension.getBlock(point);if(!block)throw Error('Cleanup block is unloaded');return block.isAir?'minecraft:air':permutation(block.permutation);},
  clearOriginalBlock:point=>{const block=dimension.getBlock(point);if(!block)throw Error('Cleanup block is unloaded');block.setType('minecraft:air');},
  publishGeometry:async()=>{const zone=civicPlacementZone({kind:'arena',origin:preview.to.origin,rotation:preview.to.rotation});await requireCivicClaimClearance(zone,civicPlacementZone({kind:'arena',origin:preview.from.origin,rotation:preview.from.rotation}));guard();saveCivicZone(zone);await waitForCivicRegistration(zone);const encoded=JSON.stringify(config(placement(preview.to)));world.setDynamicProperty(configKey,encoded);if(world.getDynamicProperty(configKey)!==encoded)throw Error('New arena geometry publication is unverified');},yield:wait};
 return port;
}
export async function executeArenaHeightMove(player:Player,platform:EconomyPlatform,preview:ArenaMovePreview,allowed:()=>boolean=()=>true):Promise<ArenaMoveRecord>{
 return await relocateArenaHeight(preview,createArenaHeightMovePort(player,platform,preview,allowed),`arena_move_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,10)}`);
}

const REQUEST='bedrock_econ:arena_move_backup_request_v1';
export function requestArenaHeightBackup(player:Player,platform:EconomyPlatform,preview:ArenaMovePreview):string{
 if(!player.isValid||player.playerPermissionLevel!==PlayerPermissionLevel.Operator)throw Error('Operator permission required');assertArenaMoveIdle(platform);actors(preview);
 if(world.getDynamicProperty(configKey)!==preview.geometrySignature||arenaHeightMoveRecord())throw Error('Arena state changed; reopen its preview');
 const requestId=`arena_backup_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,10)}`,request={version:1,requestId,previewSignature:computeChecksum(JSON.stringify(preview)),geometrySignature:preview.geometrySignature,worldSignature:preview.worldSignature,expiresAt:Date.now()+300000};
 const encoded=JSON.stringify(request);world.setDynamicProperty(REQUEST,encoded);if(world.getDynamicProperty(REQUEST)!==encoded)throw Error('Backup request save unverified');
 console.warn(`[ARENA_MOVE_BACKUP_REQUEST]${encoded}`);return requestId;
}
let bridgeInstalled=false;
/** Only the trusted host console can acknowledge its independently verified
 * stopped paired backup. Player-origin scriptevents cannot supply this proof. */
export function installArenaHeightBackupBridge():void{
 if(bridgeInstalled)return;bridgeInstalled=true;
 const blockMoveEdit=(event:{block?:{dimension:{id:string};location:{x:number;y:number;z:number}};cancel:boolean})=>{
  try{const raw=world.getDynamicProperty(ARENA_MOVE_KEY);if(typeof raw!=='string'||!event.block)return;const saved=JSON.parse(raw),p=saved.preview;
   if(!p||saved.phase==='RESTART_REQUIRED'&&saved.bootNonce!==ARENA_PROCESS_NONCE)return;
   const point=event.block.location,from=p.from.origin,to=p.to.origin;
   if(event.block.dimension.id==='minecraft:overworld'&&point.x>=from.x&&point.x<from.x+43&&point.z>=from.z&&point.z<from.z+43&&point.y>=Math.min(from.y,to.y)&&point.y<=Math.max(from.y,to.y)+23)event.cancel=true;
  }catch{/* Invalid journal keeps arena runtime closed for explicit review. */}
 };
 world.beforeEvents.playerPlaceBlock.subscribe(blockMoveEdit);world.beforeEvents.playerBreakBlock.subscribe(blockMoveEdit);
 system.afterEvents.scriptEventReceive.subscribe(event=>{
  if(event.id!=='economy:arena_move_backup_ack'||event.sourceType!==ScriptEventSource.Server||event.sourceEntity||event.sourceBlock||event.message.length>3000)return;
  try{
   const reply=JSON.parse(event.message),raw=world.getDynamicProperty(REQUEST);if(typeof raw!=='string')throw Error('No saved backup request');const request=JSON.parse(raw);
   if(request.version!==1||request.expiresAt<Date.now()||reply.requestId!==request.requestId||reply.previewSignature!==request.previewSignature||typeof reply.id!=='string'||!reply.id||!/^[a-f0-9]{64}$/.test(reply.manifestSha256)||reply.verified!==true)throw Error('Backup acknowledgement differs from the current request');
   const proof={version:1,id:reply.id,manifestSha256:reply.manifestSha256,previewSignature:reply.previewSignature,expiresAt:request.expiresAt,verified:true},encoded=JSON.stringify(proof);world.setDynamicProperty(BACKUP_PROOF,encoded);if(world.getDynamicProperty(BACKUP_PROOF)!==encoded)throw Error('Backup proof save unverified');
  }catch(error){console.warn(`[ARENA_MOVE_BACKUP_REJECTED] ${String(error)}`);}
 });
}
