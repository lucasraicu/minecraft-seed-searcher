import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,system,MockPlayer,ScriptEventSource} from './mock_minecraft.js';
import {placeCivicStructure,surveyCivicPlacement,placementOperation} from '../../src/runtime/civic_placement.js';
import {civicPlacementZone,civicProfile,civicTransform,civicCenter,civicOriginFromCenter,type CivicPlacement} from '../../src/runtime/civic_structures.js';
import {CIVIC_KEY} from '../../src/runtime/civic_zones.js';
import {ARENA_PROFILE} from '../../src/runtime/arena_profile.js';

function fixture(kind:CivicPlacement['kind']='gazebo',rotation:CivicPlacement['rotation']=0){
 const saved={get:world.getDynamicProperty,set:(world as any).setDynamicProperty,dimension:(world as any).getDimension,players:world.getAllPlayers,structures:(world as any).structureManager};
 const props=new Map<string,unknown>(),blocks=new Map<string,any>(),key=(p:any)=>`${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`;
 const p:CivicPlacement={kind,origin:{x:-100,y:kind==='nether_hub'?3:4,z:-200},rotation},profile=civicProfile(kind),zone=civicPlacementZone(p);
 let calls=0,allowed=true,denyClaim=false,rejectRegistration=false,failPlace=false,skipGeometry=false,unloaded=false,occupied=false,afterClaim:(()=>void)|undefined;
 const player=new MockPlayer('placement-op','Operator',true);player.location={x:0,y:4,z:0};
 const dimension:any={id:'minecraft:overworld',getEntities:()=>[],getTopmostBlock:({x,z}:any)=>unloaded?undefined:{location:{x,y:p.origin.y-(kind==='nether_hub'?0:1)+(occupied?1:0),z},isSolid:true,typeId:'minecraft:grass_block'},getBlock:(point:any)=>blocks.get(key(point))??{typeId:'minecraft:air',isAir:true},runCommand:(command:string)=>{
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
  if(kind==='arena')for(const s of ARENA_PROFILE.standing){const q=civicTransform({x:Math.floor(s.x),y:s.y,z:Math.floor(s.z)},p.origin,rotation,w,l);blocks.set(key({...q,y:q.y-1}),{typeId:s.support});}
 }};
 const context={player:player as any,allowed:()=>allowed,bank:()=>undefined};
 return {p,zone,props,blocks,context,player,dimension,get calls(){return calls;},set allowed(v:boolean){allowed=v;},set denyClaim(v:boolean){denyClaim=v;},set rejectRegistration(v:boolean){rejectRegistration=v;},set failPlace(v:boolean){failPlace=v;},set skipGeometry(v:boolean){skipGeometry=v;},set unloaded(v:boolean){unloaded=v;},set occupied(v:boolean){occupied=v;},set afterClaim(v:()=>void){afterClaim=v;},restore(){world.getDynamicProperty=saved.get;(world as any).setDynamicProperty=saved.set;(world as any).getDimension=saved.dimension;world.getAllPlayers=saved.players;(world as any).structureManager=saved.structures;}};
}

for(const kind of ['arena','gazebo','nether_hub'] as const)for(const rotation of [0,90,180,270] as const)test(`${kind} ${rotation}: confirmed placement uses native rotation and waits for correlated registration`,async()=>{
 const f=fixture(kind,rotation);try{
  const result=await placeCivicStructure(f.p,f.context);assert.deepEqual(result,f.zone);assert.equal(f.calls,1);assert.equal(placementOperation(kind)?.phase,'REGISTERED');
  assert.deepEqual(JSON.parse(String(f.props.get(CIVIC_KEY))),[f.zone]);
  await assert.rejects(placeCivicStructure(f.p,f.context),/already registered/);assert.equal(f.calls,1);
 }finally{f.restore();}
});

test('center and base coordinates round trip all three rectangular/square profiles and four rotations',()=>{
 for(const kind of ['arena','gazebo','nether_hub'] as const)for(const rotation of [0,90,180,270] as const){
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
