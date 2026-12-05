import {arenaActorCommand,reconcileArenaAttendant} from '../../src/runtime/arena_attendant.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,MockPlayer} from './mock_minecraft.js';
import {CIVIC_KEY} from '../../src/runtime/civic_zones.js';
import {civicPlacementZone,civicTransform,civicProfile,type CivicPlacement} from '../../src/runtime/civic_structures.js';
import {gazeboHostPoints,previewGazeboHost,configureGazeboHost,reconcileGazeboHost,gazeboHostState,gazeboHostAnchor} from '../../src/runtime/gazebo_host.js';
const KEY='bedrock_econ:gazebo_host_v1';
function fixture(rotation:CivicPlacement['rotation']=0){
 const saved={get:world.getDynamicProperty,set:(world as any).setDynamicProperty,dimension:(world as any).getDimension,entity:(world as any).getEntity};
 const properties=new Map<string,unknown>(),blocks=new Map<string,any>(),actors:any[]=[],p:CivicPlacement={kind:'gazebo',origin:{x:100,y:4,z:-200},rotation},zone=civicPlacementZone(p),profile=civicProfile('gazebo');
 properties.set(CIVIC_KEY,JSON.stringify([zone]));
 const key=(point:any)=>`${Math.floor(point.x)},${Math.floor(point.y)},${Math.floor(point.z)}`;
 for(const anchor of [...profile.anchors,...profile.fixtures])blocks.set(key(civicTransform(anchor,p.origin,rotation,31,31)),{typeId:anchor.typeId,isSolid:true,isAir:false});
 const points=gazeboHostPoints(p);for(const point of Object.values(points))blocks.set(key({...point,y:point.y-1}),{typeId:'minecraft:smooth_quartz',isSolid:true,isAir:false});
 let next=0,failSpawn=false,failFinal=false;
 const dimension:any={id:'minecraft:overworld',getBlock:(point:any)=>blocks.get(key(point))??{isAir:true,typeId:'minecraft:air'},getEntities:()=>actors.filter(actor=>actor.isValid),spawnEntity:(typeId:string,location:any)=>{
  const props=new Map<string,unknown>();const actor:any={id:`host-${++next}`,isValid:true,typeId,dimension,location:{...location},nameTag:'',getDynamicProperty:(key:string)=>props.get(key),setDynamicProperty:(key:string,value:unknown)=>props.set(key,value),addTag(){},getComponent:()=>undefined,teleport(point:any){this.location={...point};},clearVelocity(){},remove(){this.isValid=false;}};actors.push(actor);if(failSpawn)throw Error('Spawn interrupted before identity write');return actor;
 }};
 world.getDynamicProperty=(key:string)=>properties.get(key) as any;(world as any).setDynamicProperty=(key:string,value:unknown)=>{if(failFinal&&key===KEY&&JSON.parse(String(value)).phase==='READY')throw Error('Final save interrupted');properties.set(key,value);};
 (world as any).getDimension=()=>dimension;(world as any).getEntity=(id:string)=>actors.find(actor=>actor.id===id&&actor.isValid);
 const player=new MockPlayer('gazebo-admin','Operator',true);
 return {p,zone,points,properties,actors,blocks,dimension,player,preview:()=>previewGazeboHost(p),get count(){return next;},set failSpawn(v:boolean){failSpawn=v;},set failFinal(v:boolean){failFinal=v;},restore(){world.getDynamicProperty=saved.get;(world as any).setDynamicProperty=saved.set;(world as any).getDimension=saved.dimension;(world as any).getEntity=saved.entity;}};
}
for(const rotation of [0,90,180,270] as const)test(`gazebo host ${rotation}: reviewed clear floor/approach, one persistent actor and common fixture identity`,()=>{
 const f=fixture(rotation);try{
  const preview=f.preview();assert.equal(preview.point.y,5);assert.notDeepEqual(preview.point,preview.approach);
  configureGazeboHost(preview,f.player as any,()=>true);const host=f.actors[0];assert.equal(f.count,1);assert.equal(gazeboHostState()?.phase,'READY');
  assert.deepEqual(gazeboHostAnchor(host),{dimension:f.zone.dimension,x:115,y:4,z:-185});
  reconcileGazeboHost();configureGazeboHost(f.preview(),f.player as any,()=>true);assert.equal(f.count,1);
  host.location.x+=4;assert.equal(gazeboHostAnchor(host),undefined);reconcileGazeboHost();assert.deepEqual(host.location,preview.point);
 }finally{f.restore();}
});
test('interrupted final save reconnects the original marked actor without duplication',()=>{
 const f=fixture();try{
  f.failFinal=true;assert.throws(()=>configureGazeboHost(f.preview(),f.player as any,()=>true),/Final save/);assert.equal(f.count,1);assert.equal(gazeboHostState()?.phase,'HELD');assert.equal(gazeboHostAnchor(f.actors[0]),undefined);
  f.failFinal=false;reconcileGazeboHost();assert.equal(f.count,1);assert.equal(gazeboHostState()?.entityId,f.actors[0].id);
 }finally{f.restore();}
});
test('interruption before marker write never silently creates another actor',()=>{
 const f=fixture();try{
  f.failSpawn=true;assert.throws(()=>configureGazeboHost(f.preview(),f.player as any,()=>true),/Spawn interrupted/);assert.equal(f.count,1);
  f.failSpawn=false;assert.throws(()=>reconcileGazeboHost(),/Another lottery host/);assert.equal(f.count,1);assert.equal(f.actors[0].isValid,true);
 }finally{f.restore();}
});
test('explicit replacement retires only the proof-bound old host, and a late-returning retired host has no service',()=>{
 const f=fixture();try{
  configureGazeboHost(f.preview(),f.player as any,()=>true);const old=f.actors[0];old.isValid=false;
  assert.throws(()=>reconcileGazeboHost(),/missing or unloaded/);assert.equal(f.count,1);
  configureGazeboHost(f.preview(),f.player as any,()=>true,true);assert.equal(f.count,2);assert.equal(gazeboHostAnchor(old),undefined);
  old.isValid=true;reconcileGazeboHost();assert.equal(old.isValid,false);assert.equal(f.actors.filter(actor=>actor.isValid).length,1);assert(gazeboHostAnchor(f.actors[1]));
 }finally{f.restore();}
});
test('duplicate identity, stale preview, denied access and blocked floor cannot create duplicate services',()=>{
 for(const defect of ['duplicate','stale','permission','floor']){
  const f=fixture();try{
   if(defect==='duplicate'){
    configureGazeboHost(f.preview(),f.player as any,()=>true);const clone={...f.actors[0],id:'duplicate'};f.actors.push(clone);assert.throws(()=>reconcileGazeboHost(),/Duplicate/);assert.equal(gazeboHostAnchor(f.actors[0]),undefined);continue;
   }
   const preview=f.preview();if(defect==='stale')f.properties.set(KEY,JSON.stringify({version:0}));if(defect==='floor')f.blocks.set(`${Math.floor(preview.point.x)},${preview.point.y},${Math.floor(preview.point.z)}`,{typeId:'minecraft:chest',isAir:false});
   assert.throws(()=>configureGazeboHost(preview,f.player as any,()=>defect!=='permission'));assert.equal(f.count,0);
  }finally{f.restore();}
 }
});

test('unloaded gazebo floor preserves the verified host and recovers the same interaction on return',()=>{
 const f=fixture();try{
  configureGazeboHost(f.preview(),f.player as any,()=>true);
  const host=f.actors[0],record=f.properties.get(KEY),getBlock=f.dimension.getBlock;
  f.dimension.getBlock=()=>undefined;
  assert.equal(reconcileGazeboHost(),undefined);assert.equal(f.properties.get(KEY),record);
  f.dimension.getBlock=getBlock;
  assert.equal(reconcileGazeboHost(),host);assert.equal(f.count,1);assert.ok(gazeboHostAnchor(host));
 }finally{f.restore();}
});

test('arena attendant waits for a loaded point, restores a missing actor once and recognizes only its own nearby interaction',()=>{
 const props=new Map(),actors:any[]=[];
 const dimension={id:'minecraft:overworld',getBlock:(p:any)=>loaded?{typeId:p.y===3?'minecraft:stone':'minecraft:air',isAir:p.y!==3}:undefined,
   getEntities:()=>actors.filter(a=>a.isValid),spawnEntity:(typeId:string,location:any)=>{
    const tags=new Set<string>();
    const actor={id:'npc'+actors.length,typeId,isValid:true,dimension,location,nameTag:'',
      hasTag:(tag:string)=>tags.has(tag),addTag:(tag:string)=>{tags.add(tag);return true;},teleport(p:any){this.location=p;}};
    actors.push(actor);return actor;
   }};
 const saved=[world.getDynamicProperty,(world as any).setDynamicProperty,(world as any).getDimension];
 let loaded=false;
 world.getDynamicProperty=(key:string)=>props.get(key);(world as any).setDynamicProperty=(key:string,value:unknown)=>props.set(key,value);
 (world as any).getDimension=()=>dimension;
 const point={x:15.5,y:4,z:22.5},player={isValid:true,dimension,location:point};
 const tick=()=>reconcileArenaAttendant(point,dimension.id);
 try{
  tick();tick();assert.equal(actors.length,0);
  loaded=true;tick();tick();tick();assert.equal(actors.length,1);
  assert.equal(arenaActorCommand(player as any,actors[0]),'!arena');
  assert.equal(arenaActorCommand({...player,location:{...point,x:100}} as any,actors[0]),undefined);
  loaded=false;tick();loaded=true;tick();assert.equal(actors.length,1);
  actors[0].isValid=false;tick();tick();tick();assert.equal(actors.length,2);
  assert.equal(arenaActorCommand(player as any,actors[0]),undefined);
  assert.equal(arenaActorCommand(player as any,actors[1]),'!arena');
  const standings={...point,z:point.z-4};
  for(let i=0;i<3;i++)reconcileArenaAttendant(standings,dimension.id,'standings');
  tick();assert.equal(actors.length,3);
  assert.equal(actors[2].nameTag,'§cGlory Standings§r');
  assert.equal(arenaActorCommand(player as any,actors[2]),'!glory');
  assert.equal(arenaActorCommand(player as any,actors[1]),'!arena');
 }finally{[world.getDynamicProperty,(world as any).setDynamicProperty,(world as any).getDimension]=saved;}
});
