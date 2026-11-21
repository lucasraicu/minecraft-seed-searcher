import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,system,MockPlayer} from './mock_minecraft.js';
import {CIVIC_KEY} from '../../src/runtime/civic_zones.js';
import {civicPlacementZone,civicTransform,civicProfile,type CivicPlacement} from '../../src/runtime/civic_structures.js';
import {gazeboHostPoints,previewGazeboHost,configureGazeboHost,installGazeboHost,reconcileGazeboHost,gazeboHostState,gazeboHostAnchor} from '../../src/runtime/gazebo_host.js';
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

const f=fixture();
try {
configureGazeboHost(f.preview(),f.player as any,()=>true);
let tick:()=>void=()=>{throw Error('Timer not installed')};
(system as any).runInterval=(fn:()=>void)=>{tick=fn;return 1};
installGazeboHost();
const savedBlocks=new Map(f.blocks);f.blocks.clear();
tick();const during=gazeboHostState()?.phase;
for(const [k,v]of savedBlocks)f.blocks.set(k,v);
tick();const after=gazeboHostState()?.phase;
const available=!!gazeboHostAnchor(f.actors[0]);
reconcileGazeboHost();
console.log(JSON.stringify({temporaryUnavailable:during,afterRecoveryTick:after,serviceAvailable:available,afterManualReconcile:gazeboHostState()?.phase,actorsCreated:f.count},null,2));
assert.equal(during,'HELD');assert.equal(after,'HELD');assert.equal(available,false);assert.equal(f.count,1);
}finally{f.restore();}
