import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,MockPlayer,PlayerPermissionLevel} from './mock_minecraft.js';
import {CIVIC_KEY} from '../../src/runtime/civic_zones.js';
import {civicPlacementZone,civicProfile,civicTransform} from '../../src/runtime/civic_structures.js';
import {mapCommission,initializeMapCommission,recordMapObservation,mapFramePoint} from '../../src/runtime/map_commissioning.js';
function fixture(rotation:0|90|180|270=0){
 const previous={get:world.getDynamicProperty,set:(world as any).setDynamicProperty,dimension:(world as any).getDimension},props=new Map<string,unknown>(),p={kind:'map' as const,origin:{x:100,y:4,z:200},rotation},zone=civicPlacementZone(p),blocks=new Map<string,string>(),key=(point:any)=>`${point.x},${point.y},${point.z}`,profile=civicProfile('map');
 props.set(CIVIC_KEY,JSON.stringify([zone]));for(const anchor of [...profile.anchors,...profile.fixtures])blocks.set(key(civicTransform(anchor,p.origin,rotation,12,5)),anchor.typeId);
 world.getDynamicProperty=(key:string)=>props.get(key) as any;(world as any).setDynamicProperty=(key:string,value:unknown)=>props.set(key,value);(world as any).getDimension=()=>({getBlock:(point:any)=>({typeId:blocks.get(key(point))??'minecraft:frame',permutation:{getState:()=>[3,4,2,5][rotation/90]}})});
 const player=new MockPlayer('map-operator','Operator',true);return {props,p,player,restore(){world.getDynamicProperty=previous.get;(world as any).setDynamicProperty=previous.set;(world as any).getDimension=previous.dimension;}};
}
for(const rotation of [0,90,180,270] as const)test(`map mounting${rotation}: source64frames preserve top-left to bottom-right row order`,()=>{
 const f=fixture(rotation);try{initializeMapCommission(f.player as any,rotation,0,true);const record=mapCommission()!,points=[];
 for(let row=1;row<=8;row++)for(let column=1;column<=8;column++)points.push(mapFramePoint(record,row,column));assert.equal(new Set(points.map(point=>JSON.stringify(point))).size,64);assert.equal(points[0].y,13);assert.equal(points.at(-1)!.y,6);if(rotation===0){assert.deepEqual(points[0],{x:102,y:13,z:202});assert.deepEqual(points.at(-1),{x:109,y:6,z:202});}
 }finally{f.restore();}
});
test('map identities remain exact64bit strings; duplicates/stale reports/wrong stages cannot certify the grid',()=>{
 const f=fixture();try{
  initializeMapCommission(f.player as any,0,0,true);const report={row:1,column:1,mapId:'9223372036854775807',filled:true,locked:true,mounted:true,restartObserved:false};recordMapObservation(f.player as any,1,report);assert.equal(mapCommission()!.reports[0].mapId,report.mapId);
  assert.throws(()=>recordMapObservation(f.player as any,1,{...report,column:2,mapId:'2'}),/changed/);assert.throws(()=>recordMapObservation(f.player as any,2,{...report,column:2}),/already assigned/);assert.throws(()=>recordMapObservation(f.player as any,2,{...report,column:2,mapId:'2',filled:false}),/Fill, align/);assert.equal(mapCommission()!.reports.length,1);
  assert.equal((mapCommission() as any).nativeVerified,undefined);assert.equal((mapCommission() as any).day0Frozen,undefined);
  f.player.playerPermissionLevel=PlayerPermissionLevel.Member;assert.throws(()=>recordMapObservation(f.player as any,2,{...report,mapId:'2'}),/Operator/);
 }finally{f.restore();}
});
test('final map reports require final town placement and an unchanged registered monument',()=>{
 const f=fixture();try{initializeMapCommission(f.player as any,0,0,false);assert.throws(()=>recordMapObservation(f.player as any,1,{row:1,column:1,mapId:'1',filled:true,locked:true,mounted:true,restartObserved:true}),/Finish town/);
  f.props.set(CIVIC_KEY,JSON.stringify([{...civicPlacementZone(f.p),min:{x:101,y:4,z:200}}]));assert.throws(()=>mapCommission(),/review/);
 }finally{f.restore();}
});
