import {installMapWallDots} from '../../src/gameplay/map_wall_dots.js';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {world,system,TextPrimitive,MockPlayer,PlayerPermissionLevel} from './mock_minecraft.js';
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
  assert.throws(()=>recordMapObservation(f.player as any,1,{...report,column:2,mapId:'2'}),/changed/);assert.throws(()=>recordMapObservation(f.player as any,2,{...report,column:2}),/already assigned/);assert.throws(()=>recordMapObservation(f.player as any,2,{...report,column:2,mapId:'2',filled:false}),/Fill, align/);for(const blank of ['','  '])assert.throws(()=>recordMapObservation(f.player as any,2,{...report,column:3,mapId:blank}),/actual numeric map identity/);assert.equal(mapCommission()!.reports.length,1);
  assert.equal((mapCommission() as any).nativeVerified,undefined);assert.equal((mapCommission() as any).day0Frozen,undefined);
  f.player.playerPermissionLevel=PlayerPermissionLevel.Member;assert.throws(()=>recordMapObservation(f.player as any,2,{...report,mapId:'2'}),/Operator/);
 }finally{f.restore();}
});
test('final map reports require final town placement and an unchanged registered monument',()=>{
 const f=fixture();try{initializeMapCommission(f.player as any,0,0,false);assert.throws(()=>recordMapObservation(f.player as any,1,{row:1,column:1,mapId:'1',filled:true,locked:true,mounted:true,restartObserved:true}),/Finish town/);
  f.props.set(CIVIC_KEY,JSON.stringify([{...civicPlacementZone(f.p),min:{x:101,y:4,z:200}}]));assert.throws(()=>mapCommission(),/review/);
 }finally{f.restore();}
});

test('a filled unlocked map can be mounted and rechecked after restart',()=>{
 const f=fixture();try{
  initializeMapCommission(f.player as any,0,0,true);
  recordMapObservation(f.player as any,1,{row:1,column:1,mapId:'-17',filled:true,locked:false,mounted:true,restartObserved:true});
  const cell=mapCommission()!.reports[0];
  assert.equal(cell.locked,false);assert.equal(cell.mounted,true);assert.equal(cell.restartObserved,true);
 }finally{f.restore();}
});

test('wall dots move in place, disappear on disconnect, and expire when the border stops replying',()=>{
 const f=fixture(),w=world as any,signal=system.afterEvents.scriptEventReceive;
 const oldPlayers=w.getAllPlayers,oldManager=w.primitiveShapesManager,oldRun=system.runInterval,oldSend=system.sendScriptEvent;
 const priorListeners=[...signal.listeners],shapes:TextPrimitive[]=[];
 let update:Function=()=>{},reply=true,baseName='First team',published=true;
 try{
  initializeMapCommission(f.player as any,0,0,true);
  for(let i=0;i<64;i++)recordMapObservation(f.player as any,i+1,{row:1+Math.floor(i/8),column:1+i%8,mapId:String(i+1),filled:true,locked:false,mounted:true,restartObserved:true});
  const actor=(id:string,x:number,z:number)=>({id,name:id,isValid:true,dimension:{id:'minecraft:overworld'},location:{x,y:10,z}});
  const viewer=actor('viewer',104,203),walker=actor('walker',-600,32);
  const players=[viewer,walker];w.getAllPlayers=()=>players;
  w.primitiveShapesManager={addText:(s:TextPrimitive)=>shapes.push(s)};
  system.runInterval=fn=>{update=fn;return 1;};
  system.sendScriptEvent=(id,request)=>{
   if(!reply)return;
   const geometry=id==='economy:map_wall_border';
   const info=geometry?{request,x:-64,z:-64}:{request,pages:1,page:0,rows:published?[{id:31,name:baseName,x:0,z:0}]:[]};
   for(const cb of signal.listeners)cb({id:geometry?'economy:map_wall_geometry':'economy:map_wall_base_rows',sourceType:'Server',message:JSON.stringify(info)});
  };
  installMapWallDots();update();
  assert.equal(shapes.length,3);assert.equal(shapes[2].text,baseName);assert.deepEqual(shapes[1].visibleTo,[viewer]);
  const start=shapes[1].location.x;walker.location.x+=256;baseName="Renamed team";update();
  assert.equal(shapes.length,3);assert.equal(shapes[2].text,baseName);assert.equal(shapes[1].location.x,start+1);
  players.pop();published=false;update();assert.equal(shapes[1].removed,true);assert.equal(shapes[2].removed,true);
  reply=false;update();update();assert.equal(shapes[0].removed,true);
 }finally{
  w.getAllPlayers=oldPlayers;w.primitiveShapesManager=oldManager;
  system.runInterval=oldRun;system.sendScriptEvent=oldSend;signal.listeners=priorListeners;f.restore();
 }
});

import {archiveMap,archiveTileSlot,mapCopy,townMapArchive} from '../../src/runtime/map_archive.js';
test('archive preserves native items, prevents replacement and refuses missing bound archives',()=>{
 const f=fixture(),w=world as any,oldEntity=w.getEntity;
 const inventory=()=>{const slots=new Map<number,any>();return {size:64,getItem:(i:number)=>slots.get(i),slots,moveItem(from:number,to:number,target:any){target.slots.set(to,slots.get(from));slots.delete(from);}};};
 const archive=inventory(),source=inventory();
 try{
  initializeMapCommission(f.player as any,0,0,true);
  const record=mapCommission()!,dimension=w.getDimension();
  let spawns=0,available=true;
  const entity={typeId:'economy:map_archive',id:'vault',isValid:true,location:{},dimension,getComponent:()=>({container:archive})};
  Object.assign(dimension,{id:'minecraft:overworld',getEntities:()=>[],spawnEntity:(_type:string,point:object)=>{spawns++;entity.location=point;return entity;}});
  w.getDimension=()=>dimension;w.getEntity=()=>available?entity:undefined;
  assert.equal(townMapArchive(record,true),archive);
  assert.equal(townMapArchive(record,false),archive);
  available=false;assert.throws(()=>townMapArchive(record,true),/unavailable/);assert.equal(spawns,1);
  const map={typeId:'minecraft:filled_map',amount:1,nativeId:'-8589934590',clone(){return {...this};}};
  const slot=archiveTileSlot(8,8);assert.equal(slot,63);assert.throws(()=>archiveTileSlot(1,9));
  source.slots.set(0,map);archiveMap(archive as any,slot,source as any,0);
  assert.equal(source.getItem(0),undefined);assert.equal(archive.getItem(slot),map);
  assert.deepEqual(mapCopy(archive as any,slot),map);assert.throws(()=>archiveMap(archive as any,slot,source as any,0),/already/);
  // Map identity: maps with the same native ID stack; a tile may never reuse another tile's map.
  const native=(id:string)=>({typeId:'minecraft:filled_map',amount:1,nativeId:id,clone(){return {...this};},isStackableWith(other:any){return other.nativeId===this.nativeId;}});
  archive.slots.set(slot,native('-8589934590'));
  source.slots.set(0,native('-8589934590'));
  assert.throws(()=>archiveMap(archive as any,0,source as any,0),/already archived for row 8, column 8/);
  assert.ok(source.getItem(0),'a refused map stays in the operator inventory');assert.equal(archive.getItem(0),undefined);
  source.slots.set(0,native('17'));archiveMap(archive as any,0,source as any,0);assert.equal(archive.getItem(0).nativeId,'17');
  archive.slots.set(1,native('17'));
  assert.throws(()=>mapCopy(archive as any,1),/row 1, column 2 holds the same map as row 1, column 1/);
  assert.throws(()=>mapCopy(archive as any,0),/same map/);
  archive.slots.set(2,{...native('99'),amount:2});assert.throws(()=>mapCopy(archive as any,2),/needs one archived filled map/);
  archive.slots.set(3,{...native('5'),isStackableWith(){throw Error('invalid');}});assert.throws(()=>mapCopy(archive as any,3),/same map/,'unreadable identity is not provably distinct');
 }finally{w.getEntity=oldEntity;f.restore();}
});

import {installMapSurvey,refreshChangedNow,refreshNow,mapRefreshStatus,mapTpsLimits,setMapTpsLimits} from '../../src/runtime/map_survey_controller.js';
test('manual full refresh and :00/:30 changed-tile slots need steady TPS, resolve the border and release the monument chunk',async()=>{
 const f=fixture(),w=world as any,oldAreas=w.tickingAreaManager,oldNow=Date.now,events=w.afterEvents,oldPlayers=w.getAllPlayers;
 const interval=system.runInterval,send=system.sendScriptEvent,signal=system.afterEvents.scriptEventReceive,listeners=[...signal.listeners];
 let center=0,requests=0,loads=0,removals=0,loaded=false,clock:Function=()=>{},now=Date.UTC(2026,11,2,11,5);
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 async function advance(to:number,step=1000){while(now<to){now=Math.min(to,now+step);clock();}await settle();}
 try{
  Date.now=()=>now;
  w.afterEvents={...events,playerBreakBlock:{subscribe:()=>{}},playerPlaceBlock:{subscribe:()=>{}},blockExplode:{subscribe:()=>{}}};
  w.getAllPlayers=()=>[];
  // A legacy daily refresh time is ignored rather than rejected.
  f.props.set('economy:map_survey_minute_v1',99999);
  initializeMapCommission(f.player as any,0,0,true);
  w.tickingAreaManager={getTickingArea:()=>loaded,createTickingArea:async()=>{loads++;loaded=true;},
   removeTickingArea:async()=>{removals++;loaded=false;}};
  system.runInterval=fn=>{clock=fn;return 1;};
  system.sendScriptEvent=(id,request)=>{
   assert.equal(id,'economy:map_wall_border');assert.match(request,/^survey_/);requests++;
   for(const cb of signal.listeners)cb({id:'economy:map_wall_geometry',sourceType:'Server',message:JSON.stringify({request,x:center,z:center})});
  };
  // No financial gateway is needed any more.
  // Only the explicit operator switch pauses the map; the test world's bank is uncommissioned.
  await installMapSurvey(()=>{throw Error('Unexpected spawn');});
  await assert.rejects(refreshNow(),/server load \(needs a steady 18\+ TPS\)/);           // TPS window not yet full
  setMapTpsLimits({start:16,abort:12});await assert.rejects(refreshNow(),/needs a steady 16\+ TPS/,'the refusal names the operator limit');
  setMapTpsLimits({start:18,abort:15});
  await advance(Date.UTC(2026,11,2,11,30));                   // first slot: wall is clean, nothing happens
  assert.equal(requests,0);assert.equal(mapRefreshStatus().tps.averageTps,20);
  await assert.rejects(refreshNow(),/border centre/);assert.equal(loads,0);
  assert.equal(mapRefreshStatus().dirty,0,'a refused border never marks the wall');
  await assert.rejects(refreshChangedNow(),/No map tiles have changed/);assert.equal(requests,1,'a clean wall never asks the border');
  center=-64;
  f.props.set('economy:town_map_archive_v1','null');
  await assert.rejects(refreshNow(),/binding|bound/);
  assert.equal(mapRefreshStatus().dirty,64);assert.equal(loads,1);assert.equal(removals,1);
  f.props.set('bedrock_econ:maintenance_mode',true);await advance(Date.UTC(2026,11,2,12,0));assert.equal(requests,2);
  f.props.set('bedrock_econ:maintenance_mode',false);await advance(Date.UTC(2026,11,2,12,30),2000);   // 10 TPS: slot skipped for lag
  assert.equal(requests,2);assert.equal(mapRefreshStatus().lagBlockedSlots,1);
  await advance(Date.UTC(2026,11,2,13,0));
  assert.equal(requests,3);assert.equal(loads,2);assert.equal(removals,2);
  const status=mapRefreshStatus();
  assert.equal(status.running,false);assert.equal(status.lastRun?.mode,'changed');assert.equal(status.lastRun?.outcome,'failed');
  assert.ok(Math.abs(status.tps.worstTps!-10)<1e-9);
  // Operator 'Redraw changed tiles now' takes the same changed-tile path and reports failures.
  await assert.rejects(refreshChangedNow(),/binding|bound/);assert.equal(requests,4);
  assert.equal(mapRefreshStatus().lastRun?.mode,'changed');assert.equal(mapRefreshStatus().dirty,64);
  // Operator TPS limits persist in the world and appear on the status screen.
  assert.deepEqual(mapTpsLimits(),{start:18,abort:15});
  assert.throws(()=>setMapTpsLimits({start:16,abort:16}),/below start/);
  setMapTpsLimits({start:16,abort:12});assert.deepEqual(mapRefreshStatus().limits,{start:16,abort:12});
 }finally{w.tickingAreaManager=oldAreas;Date.now=oldNow;system.runInterval=interval;system.sendScriptEvent=send;signal.listeners=listeners;
  w.afterEvents=events;w.getAllPlayers=oldPlayers;f.restore();}
});

test('the observation form never invites a blank map identity, which recording rejects',()=>{
 const source=readFileSync('src/gameplay/map_setup_ui.ts','utf8');
 assert.doesNotMatch(source,/[Ll]eave (unknown cells )?blank/);
 assert.match(source,/required; cancel until it is known/);
});
