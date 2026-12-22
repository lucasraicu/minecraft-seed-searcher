import test from 'node:test';
import assert from 'node:assert/strict';
import {DirtyTiles,RefreshClock,TpsWindow,decodeDirtyTiles,decodeTpsLimits,validTpsLimits,formatMapRefreshStatus,slotAction,surfaceChange,wallTileAt,
  REFRESH_SLOT_MS} from '../../src/core/map_dirty_tiles.js';
import {surveyTile,MapSurveySchedule,type SurveyRecord} from '../../src/core/map_survey.js';
import {refreshArchivedWall} from '../../src/runtime/map_refresh.js';
import {loadDirtyTiles,MAP_DIRTY_KEY,trackWallChanges} from '../../src/runtime/map_survey_controller.js';
import {world} from './mock_minecraft.js';

test('wall tiles span -1088..959 on both axes and match the archive slot geometry',()=>{
  assert.equal(wallTileAt(-1088,-1088),0);
  assert.equal(wallTileAt(959,-1088),7);
  assert.equal(wallTileAt(-1088,959),56);
  assert.equal(wallTileAt(959,959),63);
  assert.equal(wallTileAt(959.9,0.5),wallTileAt(959,0));
  for(const [x,z] of [[-1089,0],[960,0],[0,-1089],[0,960]])assert.equal(wallTileAt(x,z),undefined);
  for(let i=0;i<64;i++){
    const t=surveyTile(i,-64,-64);
    // Tile centre and both edges map back to the archive slot.
    assert.equal(wallTileAt(t.x,t.z),i);
    assert.equal(wallTileAt(t.x-128,t.z-128),i);
    assert.equal(wallTileAt(t.x+127,t.z+127),i);
  }
});

test('only surface changes mark a tile',()=>{
  assert.equal(surfaceChange(70,70),true);   // placed block is the new top
  assert.equal(surfaceChange(71,70),true);   // broken block above the new top
  assert.equal(surfaceChange(40,70),false);  // underground
  assert.equal(surfaceChange(-30,undefined),true);
});

test('dirty writes are coalesced and the persisted set round-trips',()=>{
  const writes:number[][]=[],queued:(()=>void)[]=[];
  const dirty=new DirtyTiles([],t=>writes.push(t),f=>queued.push(f));
  for(let n=0;n<50;n++){dirty.mark(3);dirty.mark(9);dirty.mark(3);}
  assert.equal(queued.length,1);assert.equal(writes.length,0);
  queued.shift()!();
  assert.deepEqual(writes,[[3,9]]);
  dirty.mark(9);assert.equal(queued.length,0,'already dirty: no write');
  const restored=new DirtyTiles(decodeDirtyTiles(JSON.stringify(writes[0])),()=>{},()=>{});
  assert.deepEqual(restored.snapshot(),[3,9]);
  assert.deepEqual(decodeDirtyTiles(undefined),[]);
  assert.equal(decodeDirtyTiles('{"bad":1}').length,64,'corrupt data fails safe to a full redraw');
  assert.equal(decodeDirtyTiles('[64]').length,64);
});

test('a tile changed during its redraw stays dirty',()=>{
  const dirty=new DirtyTiles([4,5],()=>{},()=>{});
  const g4=dirty.generation(4);dirty.drawing=4;
  assert.equal(dirty.wants(4),true);assert.equal(dirty.wants(5),false);
  dirty.mark(4);
  assert.equal(dirty.clearIf(4,g4),false);assert.equal(dirty.has(4),true);
  const g5=dirty.generation(5);
  assert.equal(dirty.clearIf(5,g5),true);assert.equal(dirty.has(5),false);
});

test('refresh slots fire at :00 and :30 only, never at start-up, and never overlap or spawn for a clean wall',()=>{
  const base=Date.UTC(2026,11,2,11,0,0);
  const clock=new RefreshClock(base+5*60_000);
  assert.equal(clock.due(base+29*60_000+59_000),false);
  assert.equal(clock.due(base+30*60_000),true);
  assert.equal(clock.due(base+30*60_000+20_000),false);
  assert.equal(clock.due(base+45*60_000),false);
  assert.equal(clock.due(base+60*60_000+1_000),true);
  assert.equal(REFRESH_SLOT_MS,1_800_000);
  // Chicago is a whole number of hours from UTC, so UTC half-hours are Chicago :00/:30.
  assert.equal(new Date(base+30*60_000).getUTCMinutes(),30);
  assert.equal(slotAction(true,10),'skip-running');
  assert.equal(slotAction(false,0),'clean');
  assert.equal(slotAction(false,1),'attempt');
});

test('TPS hysteresis: start needs a full window at 18+, abort below 15, one slow second does not abort',()=>{
  const tps=new TpsWindow();
  for(let i=0;i<9;i++)tps.sample(1000);
  assert.equal(tps.canStart(),false,'window not full');
  tps.sample(1000);assert.equal(tps.canStart(),true);assert.equal(tps.average(),20);
  tps.sample(3000); // one 3-second hitch: 200 ticks / 12 s ≈ 16.7
  assert.equal(tps.shouldAbort(),false);assert.equal(tps.canStart(),false);
  for(let i=0;i<9;i++)tps.sample(1000);
  assert.equal(tps.canStart(),false,'the hitch is still inside the window');
  tps.sample(1000);assert.equal(tps.canStart(),true);
  for(let i=0;i<10;i++)tps.sample(1500); // 13.3 TPS
  assert.equal(tps.shouldAbort(),true);
  const s=tps.status();assert.equal(s.samples,10);assert.ok(Math.abs(s.worstTps!-13.333)<0.01);
  for(let i=0;i<10;i++)tps.sample(1150); // ≈17.4: between thresholds
  assert.equal(tps.shouldAbort(),false);assert.equal(tps.canStart(),false);
  const text=formatMapRefreshStatus({tps:tps.status(),lagBlockedSlots:2,lagAborts:1,skippedWhileRunning:0,running:false,dirty:5,
    lastRun:{at:Date.UTC(2026,11,2,11,30),mode:'changed',redrawn:3,outcome:'interrupted'}});
  assert.match(text,/17\.4/);assert.match(text,/13\.3/);assert.match(text,/5\/64/);assert.match(text,/2026-12-02 11:30 UTC/);
  assert.match(text,/skipped for lag: 2/);assert.match(text,/Lag stops: 1/);
  assert.match(text,/^Server TPS \(last 10 × 20 ticks\): 17\.4$/m);assert.doesNotMatch(text,/10 s average/);
});

test('a full refresh clears completed tiles; a run that stops leaves the rest dirty for the next slot',async()=>{
  let record:SurveyRecord={},held:any,valid=true,stops=0;const tags=new Set<string>();
  const store={read:()=>record,save:(r:SurveyRecord)=>{record=r;}},schedule=new MapSurveySchedule(store);
  const dimension={id:'minecraft:overworld',isChunkLoaded:()=>true,getTopmostBlock:()=>({location:{y:70}})};
  const actor={id:'s',name:'TownMapSurveyor',dimension,get isValid(){return valid;},location:{x:0,y:0,z:0},
    addTag:(t:string)=>tags.add(t),hasTag:(t:string)=>tags.has(t),addEffect:()=>{},getComponent:()=>({container:{setItem:()=>{},getItem:()=>held}}),
    setItem:(item:any)=>{held=item;},disconnect:()=>{valid=false;},teleport(p:any){this.location=p;}};
  const archive={getItem:()=>({typeId:'minecraft:filled_map',amount:1,clone:()=>({typeId:'minecraft:filled_map'})})};
  const ready={lagged:false,maintenance:false,commissioned:true};
  const dirty=new DirtyTiles([],()=>{},()=>{});dirty.markAll();
  let lagged=false;
  const go=()=>{valid=true;assert.equal(schedule.begin(ready,'r'+stops),true);
    return refreshArchivedWall('r'+stops,{schedule,read:store.read,center:{x:-64,z:-64},archive:archive as any,dimension:dimension as any,
      tiles:dirty.snapshot(),dirty,spawn:()=>actor as any,allowed:()=>!lagged,
      wait:async ticks=>{if(ticks!==40)return;stops++;if(stops===9*2+3)dirty.mark(2);if(stops===9*10)lagged=true;}});};
  await assert.rejects(go(),/interrupted/);
  // Tiles 0,1 and 3..8 completed (tile 2 changed while drawing); tile 9 was stopped part way.
  assert.deepEqual(dirty.snapshot().slice(0,3),[2,9,10]);assert.equal(dirty.size,64-8);
  assert.equal(valid,false);assert.equal(record.active,undefined);
  lagged=false;await go();
  assert.equal(dirty.size,0);
});

test('an archived map that fails validation is never counted as redrawn and the operator is told which tile',async()=>{
  let record:SurveyRecord={},held:any,valid=true;const tags=new Set<string>();
  const store={read:()=>record,save:(r:SurveyRecord)=>{record=r;}},schedule=new MapSurveySchedule(store);
  const dimension={id:'minecraft:overworld',isChunkLoaded:()=>true,getTopmostBlock:()=>({location:{y:70}})};
  const actor={id:'s',name:'TownMapSurveyor',dimension,get isValid(){return valid;},location:{x:0,y:0,z:0},
    addTag:(t:string)=>tags.add(t),hasTag:(t:string)=>tags.has(t),addEffect:()=>{},getComponent:()=>({container:{setItem:()=>{},getItem:()=>held}}),
    setItem:(item:any)=>{held=item;},disconnect:()=>{valid=false;},teleport(p:any){this.location=p;}};
  const map=(id:string):any=>({typeId:'minecraft:filled_map',amount:1,nativeId:id,clone(){return map(id);},isStackableWith(o:any){return o?.nativeId===id;}});
  const slots=new Map<number,any>([[0,map('a')],[1,map('a')],[2,map('c')],[3,map('d')]]);
  const archive={size:64,getItem:(i:number)=>slots.get(i)};
  const dirty=new DirtyTiles([],()=>{},()=>{});for(const i of [0,1,2,3])dirty.mark(i);
  let swap=false;
  const run=(id:string,tiles:number[])=>{valid=true;assert.equal(schedule.begin({lagged:false,maintenance:false,commissioned:true},id),true);
    return refreshArchivedWall(id,{schedule,read:store.read,center:{x:-64,z:-64},archive:archive as any,dimension:dimension as any,
      tiles,dirty,spawn:()=>actor as any,allowed:()=>true,wait:async ticks=>{if(ticks===40&&swap)held=map('zz');}});};
  // Tiles 0 and 1 share one map: neither is trusted; tiles 2 and 3 redraw normally.
  await assert.rejects(run('dup',[0,1,2,3]),/left 2 tiles to redraw: Tile row 1, column 1 holds the same map as row 1, column 2\..*Tile row 1, column 2 holds the same map as row 1, column 1/);
  assert.deepEqual(dirty.snapshot(),[0,1]);assert.equal(record.active,undefined);assert.equal(valid,false);
  // Replacing tile 1's map fixes both; a map swapped in the surveyor's hand still never counts.
  slots.set(1,map('b'));swap=true;
  await assert.rejects(run('swap',[0,1]),/lost position or map/);assert.deepEqual(dirty.snapshot(),[0,1]);
  swap=false;await run('ok',[0,1]);assert.equal(dirty.size,0);
});

test('block events mark surface tiles in the Overworld wall only, ignoring the surveyor',()=>{
  const w=world as any,saved=[w.afterEvents.playerBreakBlock,w.afterEvents.playerPlaceBlock,w.afterEvents.blockExplode,w.getDynamicProperty,w.setDynamicProperty];
  const handlers:Record<string,Function>={},props=new Map<string,unknown>();
  try{
    for(const name of ['playerBreakBlock','playerPlaceBlock','blockExplode'])w.afterEvents[name]={subscribe:(fn:Function)=>{handlers[name]=fn;}};
    w.getDynamicProperty=(k:string)=>props.get(k);w.setDynamicProperty=(k:string,v:unknown)=>props.set(k,v);
    props.set(MAP_DIRTY_KEY,'[1]');
    const dirty=loadDirtyTiles([2]);
    assert.equal(props.get(MAP_DIRTY_KEY),'[1,2]','legacy tiles are persisted immediately');
    trackWallChanges(dirty);
    let top:number|undefined=70;
    const overworld={id:'minecraft:overworld',getTopmostBlock:()=>top===undefined?undefined:{location:{y:top}}};
    const nether={...overworld,id:'minecraft:nether'};
    const player={name:'Steve',hasTag:()=>false};
    const surveyor={id:'x',name:'TownMapSurveyor',hasTag:()=>true};
    const at=(i:number,y:number)=>{const t=surveyTile(i,-64,-64);return {location:{x:t.x,y,z:t.z}};};
    handlers.playerPlaceBlock({player,dimension:overworld,block:at(10,70)});
    handlers.playerBreakBlock({player,dimension:overworld,block:at(11,40)});           // underground
    handlers.playerBreakBlock({player:surveyor,dimension:overworld,block:at(12,90)});  // surveyor
    handlers.playerPlaceBlock({player,dimension:nether,block:at(13,90)});              // other dimension
    handlers.blockExplode({dimension:overworld,block:{location:{x:2000,y:90,z:0}}});   // outside wall
    top=undefined;handlers.blockExplode({dimension:overworld,block:at(14,-50)});       // column emptied
    assert.deepEqual(dirty.snapshot(),[1,2,10,14]);
  }finally{[w.afterEvents.playerBreakBlock,w.afterEvents.playerPlaceBlock,w.afterEvents.blockExplode,w.getDynamicProperty,w.setDynamicProperty]=saved;}
});

test('operator TPS limits: validated, saved as JSON, defaults on anything invalid, and used by start/abort',()=>{
  assert.deepEqual(decodeTpsLimits(undefined),{start:18,abort:15});
  assert.deepEqual(decodeTpsLimits('{"start":17,"abort":14}'),{start:17,abort:14});
  for(const bad of ['{"start":21,"abort":14}','{"start":17,"abort":17}','{"start":17,"abort":4}','{"start":17.5,"abort":14}','nope',42])
    assert.deepEqual(decodeTpsLimits(bad),{start:18,abort:15},String(bad));
  assert.equal(validTpsLimits({start:10,abort:5}),true);assert.equal(validTpsLimits({start:10,abort:10}),false);
  const window=new TpsWindow();for(let i=0;i<10;i++)window.sample(1150);       // about 17.4 TPS
  assert.equal(window.canStart(),false,'default 18 blocks');
  assert.equal(window.canStart({start:17,abort:14}),true,'a host tuned to 17 starts');
  assert.equal(window.shouldAbort({start:17,abort:14}),false);
  assert.equal(window.shouldAbort({start:20,abort:18}),true);
  const text=formatMapRefreshStatus({tps:window.status(),lagBlockedSlots:0,lagAborts:0,skippedWhileRunning:0,running:false,dirty:0,limits:{start:17,abort:14}});
  assert.match(text,/starts at 17\+ TPS and stops below 14/);
});
