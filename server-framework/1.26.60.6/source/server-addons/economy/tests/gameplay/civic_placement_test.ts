import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,system,MockPlayer,ScriptEventSource} from './mock_minecraft.js';
import {placeCivicStructure,surveyCivicPlacement,placementOperation} from '../../src/runtime/civic_placement.js';
import {civicPlacementZone,civicProfile,civicTransform,civicCenter,civicOriginFromCenter,civicPlacementFromGround,civicGroundY,type CivicPlacement} from '../../src/runtime/civic_structures.js';
import {CIVIC_KEY} from '../../src/runtime/civic_zones.js';
import {arenaPlacementGeometry} from '../../src/runtime/arena_geometry.js';
import {previewCivicRelocation} from '../../src/runtime/civic_relocation.js';
import {ARENA_PROFILE} from '../../src/runtime/arena_profile.js';

function fixture(kind:CivicPlacement['kind']='gazebo',rotation:CivicPlacement['rotation']=0){
 const saved={get:world.getDynamicProperty,set:(world as any).setDynamicProperty,dimension:(world as any).getDimension,players:world.getAllPlayers,structures:(world as any).structureManager};
 const props=new Map<string,unknown>(),blocks=new Map<string,any>(),key=(p:any)=>`${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`;
 const p:CivicPlacement={kind,origin:{x:-100,y:kind==='nether_hub'?3:4,z:-200},rotation},profile=civicProfile(kind),zone=civicPlacementZone(p);
 let calls=0,allowed=true,denyClaim=false,rejectRegistration=false,failPlace=false,skipGeometry=false,unloaded=false,occupied=false,afterClaim:(()=>void)|undefined;
 const player=new MockPlayer('placement-op','Operator',true);player.location={x:0,y:4,z:0};
 const dimension:any={id:'minecraft:overworld',getEntities:()=>[],getTopmostBlock:({x,z}:any)=>unloaded?undefined:{location:{x,y:civicGroundY(p)-1+(occupied?1:0),z},isSolid:true,typeId:'minecraft:grass_block'},getBlock:(point:any)=>blocks.get(key(point))??(point.y<=civicGroundY(p)-1?{typeId:'minecraft:grass_block',isSolid:true,isAir:false}:{typeId:'minecraft:air',isAir:true}),runCommand:(command:string)=>{
  const [,id,...rest]=command.split(' '),data=JSON.parse(rest.join(' '));
  const emit=(payload:any)=>{for(const fn of (system.afterEvents.scriptEventReceive as any).listeners)fn({id,sourceType:ScriptEventSource.Server,message:JSON.stringify(payload)});};
  if(id==='economy:civic_placement_check'){
   afterClaim?.();for(const fn of (system.afterEvents.scriptEventReceive as any).listeners)fn({id:'economy:civic_placement_check_ack',sourceType:ScriptEventSource.Server,message:JSON.stringify({...data,ready:!denyClaim,error:'Claim conflict'})});
  }else if(id==='economy:civic_zones'){
   for(const fn of (system.afterEvents.scriptEventReceive as any).listeners)fn({id:'economy:civic_zones_ack',sourceType:ScriptEventSource.Server,message:JSON.stringify({requestId:data.requestId,ready:!rejectRegistration,error:'Claim rejected'})});
  }return {successCount:1};
 }};
 world.getDynamicProperty=(k:string)=>props.get(k) as any;(world as any).setDynamicProperty=(k:string,v:unknown)=>v===undefined?props.delete(k):props.set(k,v);
 (world as any).getDimension=()=>dimension;world.getAllPlayers=()=>[];
 (world as any).structureManager={get:()=>({size:{x:profile.dimensions[0],y:profile.dimensions[1],z:profile.dimensions[2]}}),place:(_asset:any,_dim:any,origin:any,options:any)=>{
  calls++;assert.deepEqual(origin,p.origin);assert.equal(options.includeEntities,false);assert.equal(options.integrity,1);
  assert.equal(placementOperation(kind)?.phase,'PLACING','intent must persist before native writes');
  assert.equal(options.rotation,['None','Rotate90','Rotate180','Rotate270'][rotation/90]);
  if(failPlace)throw Error('Native placement failed after possible effects');if(skipGeometry)return;
  const [w,,l]=profile.dimensions;
  for(const a of [...profile.anchors,...profile.fixtures])blocks.set(key(civicTransform(a,p.origin,rotation,w,l)),{typeId:a.typeId});
  if(kind==='arena')for(const s of ARENA_PROFILE.standing){const q=civicTransform({x:Math.floor(s.x),y:s.y,z:Math.floor(s.z)},p.origin,rotation,w,l);blocks.set(key({...q,y:q.y-1}),{typeId:s.support,isSolid:true});}
  if(kind==='arena')for(const q of arenaPlacementGeometry({version:1,dimension:'minecraft:overworld',origin:p.origin,rotation,sourceSha256:ARENA_PROFILE.sourceSha256}).arenaFfaSpawns??[])blocks.set(key({...q,y:q.y-1}),{typeId:'minecraft:sand',isSolid:true});
 }};
 const context={player:player as any,allowed:()=>allowed,bank:()=>undefined};
 return {p,zone,props,blocks,context,player,dimension,get calls(){return calls;},set allowed(v:boolean){allowed=v;},set denyClaim(v:boolean){denyClaim=v;},set rejectRegistration(v:boolean){rejectRegistration=v;},set failPlace(v:boolean){failPlace=v;},set skipGeometry(v:boolean){skipGeometry=v;},set unloaded(v:boolean){unloaded=v;},set occupied(v:boolean){occupied=v;},set afterClaim(v:()=>void){afterClaim=v;},restore(){world.getDynamicProperty=saved.get;(world as any).setDynamicProperty=saved.set;(world as any).getDimension=saved.dimension;world.getAllPlayers=saved.players;(world as any).structureManager=saved.structures;}};
}

// The retired Bounty Board monument is refused before any write; see gazebo_bounties_test.ts.
for(const kind of ['arena','gazebo','nether_hub','map'] as const)for(const rotation of [0,90,180,270] as const)test(`${kind} ${rotation}: confirmed placement uses native rotation and waits for correlated registration`,async()=>{
 const f=fixture(kind,rotation);try{
  const result=await placeCivicStructure(f.p,f.context);assert.deepEqual(result,f.zone);assert.equal(f.calls,1);assert.equal(placementOperation(kind)?.phase,'REGISTERED');
  assert.deepEqual(JSON.parse(String(f.props.get(CIVIC_KEY))),[f.zone]);
  await assert.rejects(placeCivicStructure(f.p,f.context),/already registered/);assert.equal(f.calls,1);
 }finally{f.restore();}
});

for(const rotation of [0,90,180,270] as const)test(`retired bounty ${rotation}: placement is refused before claim checks or native writes`,async()=>{
 const f=fixture('bounty',rotation);try{
  await assert.rejects(placeCivicStructure(f.p,f.context),/retired/);assert.equal(f.calls,0);assert.equal(placementOperation('bounty'),undefined);
 }finally{f.restore();}
});

test('center and base coordinates round trip all three rectangular/square profiles and four rotations',()=>{
 for(const kind of ['arena','gazebo','nether_hub','map','bounty'] as const)for(const rotation of [0,90,180,270] as const){
  const center={x:-209,y:kind==='nether_hub'?3:4,z:139},[w,,l]=civicProfile(kind).dimensions;
  const origin=civicOriginFromCenter(center,rotation,w,l);assert.deepEqual(civicCenter({kind,origin,rotation}),center);
  if(kind==='nether_hub')assert.deepEqual(origin,{x:center.x-(rotation%180?12:13),y:3,z:center.z-(rotation%180?13:12)});
 }
});
for(const defect of ['permission','dimension','unloaded','occupied','pending','duplicate','player inside','animal inside','bank overlap','civic overlap','town clipped','claim conflict','stale access','stale footprint'])test(`placement refuses ${defect} before native writes`,async()=>{
 const f=fixture();try{
  if(defect==='permission')f.allowed=false;
  if(defect==='dimension')f.player.dimension={id:'minecraft:nether'};
  if(defect==='unloaded')f.unloaded=true;
  if(defect==='occupied')f.occupied=true;
  if(defect==='pending')f.props.set(CIVIC_KEY+'_pending','{}');
  if(defect==='duplicate')f.props.set(CIVIC_KEY,JSON.stringify([f.zone]));
  if(defect==='player inside')world.getAllPlayers=()=>[{isValid:true,dimension:{id:f.zone.dimension},location:f.p.origin}] as any;
  if(defect==='animal inside')f.dimension.getEntities=()=>[{isValid:true,typeId:'minecraft:wolf'}];
  if(defect==='bank overlap')(f.context.bank as any)=()=>({dimension:f.zone.dimension,bounds:f.zone});
  if(defect==='civic overlap')f.props.set(CIVIC_KEY,JSON.stringify([{...f.zone,id:'civic:map',kind:'map'}]));
  if(defect==='town clipped')f.props.set(CIVIC_KEY,JSON.stringify([{...f.zone,id:'civic:town',kind:'town',min:{...f.zone.min,x:f.zone.min.x+2}}]));
  if(defect==='claim conflict')f.denyClaim=true;
  if(defect==='stale access')f.afterClaim=()=>{f.allowed=false;};
  if(defect==='stale footprint')f.afterClaim=()=>{f.occupied=true;};
  await assert.rejects(placeCivicStructure(f.p,f.context));assert.equal(f.calls,0);assert.equal(placementOperation('gazebo'),undefined);
 }finally{f.restore();}
});
test('a containing town permits placement; failed native writes and verification fence automatic replay',async()=>{
 for(const phase of ['success','native','verification','registration']){
  const f=fixture();try{
   f.props.set(CIVIC_KEY,JSON.stringify([{...f.zone,id:'civic:town',kind:'town',name:'Central Town',min:{...f.zone.min,x:f.zone.min.x-2,z:f.zone.min.z-2},max:{...f.zone.max,x:f.zone.max.x+2,z:f.zone.max.z+2}}]));
   if(phase==='native')f.failPlace=true;if(phase==='verification')f.skipGeometry=true;if(phase==='registration')f.rejectRegistration=true;
   if(phase==='success')await placeCivicStructure(f.p,f.context);
   else{
    await assert.rejects(placeCivicStructure(f.p,f.context),/needs review.*Do not place it again/);
    assert.equal(placementOperation('gazebo')?.phase,'NEEDS_REVIEW');
    await assert.rejects(placeCivicStructure(f.p,f.context));assert.equal(f.calls,1);
   }
  }finally{f.restore();}
 }
});
test('concurrent placement calls cannot issue two native writes',async()=>{
 const f=fixture();try{
  const first=placeCivicStructure(f.p,f.context);
  await assert.rejects(placeCivicStructure(f.p,f.context),/Another structure placement is running/);
  await first;assert.equal(f.calls,1);
 }finally{f.restore();}
});

test('intended flat entrance height derives arena origin1 and checks buried foundation without replacing valuable blocks',()=>{
 for(const rotation of [0,90,180,270] as const){
  const placement=civicPlacementFromGround('arena',{x:100,y:4,z:200},rotation);
  assert.equal(placement.origin.y,1);assert.equal(civicGroundY(placement),4);
  const geometry=arenaPlacementGeometry({version:1,dimension:'minecraft:overworld',origin:placement.origin,rotation,sourceSha256:ARENA_PROFILE.sourceSha256});
  assert.equal(geometry.safePlazaSpawn.y,4);assert(geometry.arenaFfaSpawns!.every(p=>p.y===4));
 }
 const f=fixture('arena');try{
  const q={x:f.zone.min.x,y:f.p.origin.y,z:f.zone.min.z};f.blocks.set(`${q.x},${q.y},${q.z}`,{typeId:'minecraft:chest',isSolid:true});
  assert.throws(()=>surveyCivicPlacement(f.p),/unreviewed block/);assert.equal(f.calls,0);
 }finally{f.restore();}
});

function actorsFor(f:ReturnType<typeof fixture>,types:string[]){
 const actors=types.map((typeId,i)=>({id:`actor-${i}`,typeId,nameTag:'',isValid:true,dimension:f.dimension,location:{x:f.zone.min.x+2+i*3,y:f.p.origin.y,z:f.zone.min.z+2},originalItem:{typeId:'minecraft:diamond',amount:17},
  getComponent(name:string):any{return name==='minecraft:item'&&this.typeId==='minecraft:item'?{itemStack:this.originalItem}:undefined;},
  teleport(point:any){this.location={...point};},clearVelocity(){} }));
 f.dimension.getEntities=(query:any)=>actors.filter(actor=>query.volume?actor.location.x>=f.zone.min.x&&actor.location.x<=f.zone.max.x&&actor.location.z>=f.zone.min.z&&actor.location.z<=f.zone.max.z:Math.hypot(actor.location.x-query.location.x,actor.location.z-query.location.z)<=(query.maxDistance??0));
 return actors;
}
test('explicit relocation preview moves original mobs/items, persists each intent, then writes structure',async()=>{
 const f=fixture();try{
  const actors=actorsFor(f,['minecraft:cow','minecraft:item']),item=actors[1].originalItem;
  const rows=previewCivicRelocation(f.zone);assert.equal(rows.length,2);assert.equal(f.calls,0);
  const teleport=actors[0].teleport;actors[0].teleport=function(p:any){assert.equal(placementOperation('gazebo')?.relocations?.[0].state,'MOVING');assert.equal(f.calls,0);teleport.call(this,p);};
  await placeCivicStructure(f.p,{...f.context,relocations:rows});
  assert.equal(f.calls,1);assert.equal(actors[1].originalItem,item);assert.equal(item.amount,17);assert.equal(placementOperation('gazebo')?.phase,'REGISTERED');
  assert(placementOperation('gazebo')?.relocations?.every(row=>row.state==='MOVED'));
 }finally{f.restore();}
});
test('partial relocation failure records actual identities and fences structure placement and replay',async()=>{
 const f=fixture();try{
  const actors=actorsFor(f,['minecraft:cow','minecraft:item']),rows=previewCivicRelocation(f.zone);
  actors[1].teleport=()=>{throw Error('Native teleport interrupted');};
  await assert.rejects(placeCivicStructure(f.p,{...f.context,relocations:rows}),/Structure blocks were not written/);
  assert.equal(f.calls,0);const saved=placementOperation('gazebo')!;assert.equal(saved.phase,'NEEDS_REVIEW');assert.equal(saved.relocations![0].state,'MOVED');assert.equal(saved.relocations![1].state,'MOVING');
  assert.equal(actors[1].originalItem.amount,17);await assert.rejects(placeCivicStructure(f.p,f.context));assert.equal(f.calls,0);
 }finally{f.restore();}
});
for(const type of ['minecraft:wolf','minecraft:armor_stand','minecraft:chest_minecart','minecraft:falling_block','minecraft:player'])test(`relocation refuses ${type} for separate review`,()=>{
 const f=fixture();try{actorsFor(f,[type]);assert.throws(()=>previewCivicRelocation(f.zone));assert.equal(f.calls,0);}finally{f.restore();}
});
test('relocation rejects occupied/unloaded destinations and actor changes after asynchronous claim checks',async()=>{
 for(const defect of ['destination','actor','claim']){
  const f=fixture();try{
   const actors=actorsFor(f,['minecraft:cow']),rows=previewCivicRelocation(f.zone);
   if(defect==='destination')f.dimension.getBlock=()=>undefined;
   if(defect==='actor')f.afterClaim=()=>{actors[0].id='new-actor';};
   if(defect==='claim')f.denyClaim=true;
   await assert.rejects(placeCivicStructure(f.p,{...f.context,relocations:rows}));assert.equal(f.calls,0);assert.equal(actors[0].location.x,f.zone.min.x+2);
  }finally{f.restore();}
 }
});
