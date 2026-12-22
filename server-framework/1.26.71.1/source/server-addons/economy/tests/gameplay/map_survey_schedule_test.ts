import test from 'node:test';
import assert from 'node:assert/strict';
import { MapSurveySchedule, surveyTile, type SurveyRecord } from '../../src/core/map_survey.js';
import { DirtyTiles } from '../../src/core/map_dirty_tiles.js';

const ready={lagged:false,maintenance:false,commissioned:true};
test('64 distinct tiles and one running survey claim',()=>{
  let record:SurveyRecord={};
  const store={read:()=>record,save:(v:SurveyRecord)=>{record=v;}};
  const schedule=new MapSurveySchedule(store);
  assert.equal(schedule.begin(ready,'operator'),true);
  assert.equal(schedule.begin(ready,'duplicate'),false);
  assert.equal(schedule.owns('operator'),true);
  schedule.stop('stale');assert.equal(schedule.owns('operator'),true);
  const points=[];
  for(let i=0;i<64;i++)points.push(surveyTile(i,0,0));
  assert.equal(new Set(points.map(p=>p.x+','+p.z)).size,64);
  assert.deepEqual(points[0],{row:1,column:1,x:-896,z:-896});
  assert.deepEqual(points[63],{row:8,column:8,x:896,z:896});
  schedule.stop('operator');
  assert.equal(record.active,undefined);
});
test('maintenance, lag and an unfinished town block a claim; player count and evening hours do not',()=>{
  let record:SurveyRecord={};
  const s=new MapSurveySchedule({read:()=>record,save:r=>{record=r;}});
  assert.equal(s.begin({...ready,maintenance:true},'maint'),false);
  assert.equal(s.begin({...ready,lagged:true},'lag'),false);
  assert.equal(s.begin({...ready,commissioned:false},'unfinished'),false);
  assert.deepEqual(record,{});
  // The schedule no longer consults the clock (evening) or roster (≥9 players).
  assert.equal(s.begin(ready,'evening'),true);
});

import {recoverMapRefresh,refreshArchivedWall} from '../../src/runtime/map_refresh.js';
test('archived refresh visits all tile centres with native map copies and disconnects on interruption',async()=>{
 for(const interrupt of [false,true]){
  let record:SurveyRecord={},held:any,valid=true,visits=0;const points:number[][]=[],tags=new Set<string>();
  const store={read:()=>record,save:(r:SurveyRecord)=>{record=r;}},schedule=new MapSurveySchedule(store);
  schedule.begin(ready,'run');
  const dimension={id:'minecraft:overworld',isChunkLoaded:()=>false,getTopmostBlock:()=>({location:{y:70}})};
  let loaded=false;
  (world as any).tickingAreaManager={getTickingArea:()=>loaded,createTickingArea:async()=>{assert.equal(loaded,false);loaded=true;},
   removeTickingArea:async()=>{assert.equal(loaded,true);loaded=false;}};
  const bag={getItem:()=>held,setItem:(_:number,item:any)=>{held=item;}};
  const actor={id:'surveyor',name:'TownMapSurveyor',dimension,get isValid(){return valid;},location:{x:0,y:0,z:0},
   addTag:(tag:string)=>tags.add(tag),hasTag:(tag:string)=>tags.has(tag),addEffect:()=>{},
   getComponent:()=>({container:bag}),setItem:(item:any)=>{held=item;},disconnect:()=>{valid=false;},
   teleport(p:{x:number;y:number;z:number}){assert.equal(held,undefined);this.location=p;points.push([p.x,p.z]);}};
  const archive={getItem:(i:number)=>({typeId:'minecraft:filled_map',amount:1,clone:()=>({typeId:'minecraft:filled_map',index:i})})};
  const dirty=new DirtyTiles(Array.from({length:64},(_,i)=>i),()=>{},()=>{});
  const run=refreshArchivedWall('run',{schedule,read:store.read,center:{x:0,z:0},archive:archive as any,dimension:dimension as any,
   tiles:dirty.snapshot(),dirty,spawn:()=>actor as any,allowed:()=>!interrupt||visits<12,wait:async ticks=>{if(ticks===5){assert.equal(held,undefined);return;}assert.equal(ticks,40);assert.equal(held.index,Math.floor(visits++/9));}});
  if(interrupt)await assert.rejects(run,/interrupted/);else await run;
  assert.equal(loaded,false);assert.equal(valid,false);assert.equal(record.active,undefined);assert.equal(visits,interrupt?12:576);
  // Interruption leaves the unfinished tiles dirty; tile 0 completed before the stop.
  assert.equal(dirty.size,interrupt?63:0);assert.equal(dirty.has(0),false);
  assert.deepEqual(points[0],[-991.5,-991.5]);if(!interrupt)assert.deepEqual(points.at(-1),[992.5,992.5]);
 }
});

test('restart preserves the survey claim on cleanup failure and leaves ordinary players alone',()=>{
 let record:SurveyRecord={active:{id:'old',nextTile:8},scheduledDay:'2026-12-02'};
 const schedule=new MapSurveySchedule({read:()=>record,save:r=>{record=r;}});
 const prior={name:'TownMapSurveyor',id:'oldActor',isValid:true,hasTag:(t:string)=>t.endsWith(':oldActor')};
 assert.throws(()=>recoverMapRefresh(record,schedule,[prior as any]),/disconnect/);
 assert.equal(record.active?.nextTile,8);
 let disconnected=0;
 recoverMapRefresh(record,schedule,[{...prior,hasTag:()=>false,disconnect:()=>assert.fail()} as any,
  {...prior,disconnect:()=>{disconnected++;}} as any]);
 assert.equal(disconnected,1);assert.deepEqual(record,{scheduledDay:'2026-12-02'});
});

import {surveyStore} from '../../src/runtime/map_survey_store.js';
import {world} from './mock_minecraft.js';
test('legacy daily records stay readable, keep their claim for recovery and reject corrupt tile indexes',()=>{
 const w=world as any,get=w.getDynamicProperty,set=w.setDynamicProperty;
 let raw:unknown;
 try{
  w.getDynamicProperty=()=>raw;w.setDynamicProperty=(_key:string,v:unknown)=>{raw=v;};
  raw=JSON.stringify({scheduledDay:'2026-12-02',active:{id:'a',nextTile:5},checkpoint:{wall:'w',nextTile:5}});
  const schedule=new MapSurveySchedule(surveyStore);
  assert.deepEqual(schedule.legacyDirty(),Array.from({length:59},(_,i)=>i+5));
  schedule.dropLegacy();
  assert.deepEqual(surveyStore.read(),{active:{id:'a'}});
  assert.deepEqual(schedule.legacyDirty(),[]);
  recoverMapRefresh(surveyStore.read(),schedule,[]);assert.deepEqual(surveyStore.read(),{});
  raw='{"scheduledDay":"2026-02-30"}';assert.doesNotThrow(()=>surveyStore.read());
  raw='{"active":{"id":"bad","nextTile":64}}';assert.throws(()=>surveyStore.read());
  raw='{"checkpoint":{"wall":"w","nextTile":-1}}';assert.throws(()=>surveyStore.read());
 }finally{w.getDynamicProperty=get;w.setDynamicProperty=set;}
});

import {clearMapStation,stationPosition} from '../../src/runtime/map_creation.js';
test('map crafting recovery clears only registered station blocks and protects changed construction',()=>{
 const position=stationPosition({x:-17,y:60,z:31});assert.deepEqual(position,{x:-24,y:314,z:24});
 const w=world as any,oldGet=w.getDynamicProperty,oldSet=w.setDynamicProperty;
 let marker:any=JSON.stringify(position);
 const make=(typeId:string)=>({typeId,get isAir(){return this.typeId==='minecraft:air';},setType(next:string){this.typeId=next;}});
 const cells=[make('minecraft:barrel'),make('minecraft:crafter'),make('minecraft:stone'),make('minecraft:air')];
 const d={getBlock:(v:any)=>cells[v.y>314?2:v.x>position.x?3:v.z<position.z?0:1]};
 try{
  w.getDynamicProperty=()=>marker;w.setDynamicProperty=(_k:string,v:any)=>{marker=v;};
  assert.throws(()=>clearMapStation(d as any,position),/modified/);assert.equal(cells[0].typeId,'minecraft:barrel');
  cells[2].setType('minecraft:hopper');clearMapStation(d as any,position);
  assert.equal(marker,undefined);assert.ok(cells.every(b=>b.isAir));
 }finally{w.getDynamicProperty=oldGet;w.setDynamicProperty=oldSet;}
});

import {loadTerrain,surveyMapTerrain} from '../../src/runtime/map_tile_terrain.js';
import {system} from './mock_minecraft.js';
test('a timed-out terrain load blocks reuse until its late completion removes the area',async()=>{
 const w=world as any,s=system as any,previousAreas=w.tickingAreaManager,previousTimer=s.runTimeout;
 let expire!:()=>void,finish!:()=>void,removals=0;
 try{
  s.runTimeout=(fn:()=>void)=>{expire=fn;return 1;};
  w.tickingAreaManager={getTickingArea:()=>undefined,createTickingArea:()=>new Promise<void>(resolve=>{finish=resolve;}),
   removeTickingArea:()=>{removals++;}};
  const visit=()=>loadTerrain({} as any,160.5,64.5,56);
  const first=visit();expire();await assert.rejects(first,/load timed out at/);
  await assert.rejects(visit(),/reserved/);assert.equal(removals,0);
  finish();await new Promise(resolve=>setImmediate(resolve));assert.equal(removals,1);
  const next=visit();expire();await assert.rejects(next,/timed out/);
  finish();await new Promise(resolve=>setImmediate(resolve));assert.equal(removals,2);
 }finally{w.tickingAreaManager=previousAreas;s.runTimeout=previousTimer;}
});

test('a new run never spawns the surveyor for a clean wall and releases its claim',async()=>{
 let record:SurveyRecord={};
 const store={read:()=>record,save:(r:SurveyRecord)=>{record=r;}},schedule=new MapSurveySchedule(store);
 schedule.begin(ready,'clean');
 await refreshArchivedWall('clean',{schedule,read:store.read,center:{x:-64,z:-64},archive:{} as any,dimension:{} as any,tiles:[],
  dirty:new DirtyTiles([],()=>{},()=>{}),spawn:()=>assert.fail('spawned'),allowed:()=>true,wait:async()=>{}});
 assert.deepEqual(record,{});
});

test('an already loaded waypoint uses the player and checks every footprint chunk',async()=>{
 const visits=new Set<string>(),location={x:0,y:70,z:0};let held:any;
 const dimension={id:'minecraft:overworld',getTopmostBlock:()=>({location:{y:70}}),
  isChunkLoaded:(p:{x:number;z:number})=>{visits.add(p.x+','+p.z);return true;}};
 const actor={dimension,isValid:true,location,getComponent:()=>({container:{setItem:()=>{},getItem:()=>held}}),
  setItem:(item:any)=>{held=item;},teleport:(p:typeof location)=>Object.assign(location,p)};
 let waits=0;
 await surveyMapTerrain(actor as any,dimension as any,{typeId:'minecraft:filled_map'} as any,
  {x:64,z:64},async ticks=>{assert.equal(ticks,40);waits++;},()=>{});
 assert.equal(waits,9);
 assert.ok(visits.has('96,0')&&visits.has('208,112'));
});

test('a cold waypoint brings the empty-handed surveyor to survey altitude before waiting for neighbouring chunks',async()=>{
 const w=world as any,original=w.tickingAreaManager;
 let held:any,natural=false,loaded=false,approach=0,draw=0;
 const position={x:0,y:0,z:0};
 const dimension={id:'minecraft:overworld',isChunkLoaded:()=>natural,getTopmostBlock:()=>({location:{y:70}})};
 const actor={dimension,isValid:true,location:position,getComponent:()=>({container:{setItem:(_:number,v:any)=>{held=v;},getItem:()=>held}}),
  setItem:(item:any)=>{held=item;},teleport:(v:typeof position)=>Object.assign(position,v)};
 w.tickingAreaManager={getTickingArea:()=>loaded,createTickingArea:async(_:string,opts:any)=>{
  assert.equal(opts.from.x,opts.to.x);assert.equal(opts.from.z,opts.to.z);loaded=true;
 },removeTickingArea:()=>{assert.equal(loaded,true);loaded=false;}};
 try{
  await surveyMapTerrain(actor as any,dimension as any,{typeId:'minecraft:filled_map'} as any,
   {x:64,z:64},async ticks=>{
    if(ticks===5){assert.equal(held,undefined);assert.equal(position.y,300);natural=true;approach++;}
    else{assert.equal(loaded,false);assert.equal(held.typeId,'minecraft:filled_map');assert.equal(position.y,300);draw++;}
   },()=>{});
  assert.equal(approach,1);assert.equal(draw,9);
 }finally{w.tickingAreaManager=original;}
});

import {SURVEY_OPTIONS,surveyStandY} from '../../src/runtime/map_tile_terrain.js';
test('survey altitude defaults high, clamps to the build limit and can return to ground level',async()=>{
 const saved={...SURVEY_OPTIONS};
 try{
  assert.deepEqual(saved,{altitude:'high',highY:300,gameMode:'Survival'});
  assert.equal(surveyStandY(70),300);assert.equal(surveyStandY(297),300);assert.equal(surveyStandY(298),301);
  assert.equal(surveyStandY(310),313);assert.equal(surveyStandY(318),319,'a build at the limit caps at 319');
  SURVEY_OPTIONS.highY=400;assert.equal(surveyStandY(70),319);
  SURVEY_OPTIONS.altitude='ground';assert.equal(surveyStandY(70),72);assert.equal(surveyStandY(318),319);
  const heights:number[]=[],location={x:0,y:0,z:0};let held:any;
  const dimension={id:'minecraft:overworld',getTopmostBlock:()=>({location:{y:70}}),isChunkLoaded:()=>true};
  const actor={dimension,isValid:true,location,getComponent:()=>({container:{setItem:()=>{},getItem:()=>held}}),
   setItem:(item:any)=>{held=item;},teleport:(p:typeof location)=>{Object.assign(location,p);heights.push(p.y);}};
  await surveyMapTerrain(actor as any,dimension as any,{typeId:'minecraft:filled_map'} as any,{x:64,z:64},async()=>{},()=>{});
  assert.deepEqual(new Set(heights),new Set([72]));
 }finally{Object.assign(SURVEY_OPTIONS,saved);}
});
