import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world} from './mock_minecraft.js';
import {runShelfRefreshTick,SHELF_VIEW_RADIUS,type ShelfRefreshTick} from '../../src/runtime/platform.js';
import {computeChecksum} from '../../src/core/storage.js';
import {BANK_SETUP_BAYS,BANK_SETUP_TEMPLATE_SHA256} from '../../src/runtime/bank_setup_layout.js';
import {STOREFRONT_OFFSETS} from '../../src/runtime/storefront_layout.js';

/**
 * Performance fix 3: the 20-tick listing shelf pass returns before any Bank state read, maintenance check
 * or ledger audit when no valid player is within range of an ACTIVE stall, and keeps the original
 * refresh cadence, gates and per-stall range recheck once a viewer is close.
 */
const bank={dimension:'minecraft:overworld',structureHash:BANK_SETUP_TEMPLATE_SHA256,origin:{x:0,y:64,z:0}} as any;
const linkedBay=BANK_SETUP_BAYS[0],unlinkedBay=BANK_SETUP_BAYS[1];
const REGISTRY='economy:storefront_registry';
const registry=JSON.stringify({version:1,bankSignature:computeChecksum(JSON.stringify([bank.dimension,bank.origin,bank.structureHash])),revision:1,
 bindings:[{bayNumber:linkedBay.bayNumber,stallId:linkedBay.stallId,columnId:`column_${linkedBay.bayNumber}`,slotId:STOREFRONT_OFFSETS[0].slotId,revision:1,linkedBy:'owner',linkedAt:1}]});

const flush=async()=>{for(let i=0;i<5;i++)await Promise.resolve();};
function harness(){
 const counts={maintenance:0,state:0,ready:0};const refreshed:string[]=[];
 let maintenance=false,healthy=true,qualified=true,fail=false;
 const players:any[]=[];
 const stalls=[
  {stallId:linkedBay.stallId,status:'ACTIVE',location:{dimension:'minecraft:overworld',x:100,z:100}},
  {stallId:unlinkedBay.stallId,status:'ACTIVE',location:{dimension:'minecraft:overworld',x:-100,z:-100}},
 ];
 const tick:ShelfRefreshTick={busy:false};const warnings:string[]=[];
 const deps={
  qualified:()=>qualified,players:()=>players,stalls:()=>stalls.values(),
  bank:{isMaintenance:()=>{counts.maintenance++;return maintenance;},getState:()=>{counts.state++;return bank;}},
  gateway:{get ready(){counts.ready++;return healthy;}},
  refresh:async(id:string)=>{refreshed.push(id);if(fail)throw Error('chunk unloaded');},
  warn:(m:string)=>warnings.push(m),
 };
 const saved=world.getDynamicProperty;
 world.getDynamicProperty=(key:string)=>key===REGISTRY?registry:undefined;
 return {counts,refreshed,players,stalls,tick,warnings,
  run:async()=>{runShelfRefreshTick(tick,deps as any);await flush();},
  set:(o:{maintenance?:boolean;healthy?:boolean;qualified?:boolean;fail?:boolean})=>{
   if(o.maintenance!==undefined)maintenance=o.maintenance;if(o.healthy!==undefined)healthy=o.healthy;
   if(o.qualified!==undefined)qualified=o.qualified;if(o.fail!==undefined)fail=o.fail;},
  restore:()=>{world.getDynamicProperty=saved;}};
}
const player=(x:number,z:number,dimension='minecraft:overworld')=>({isValid:true,dimension:{id:dimension},location:{x,y:64,z}});
const untouched=(h:ReturnType<typeof harness>)=>assert.deepEqual(h.counts,{maintenance:0,state:0,ready:0});

test('viewerless passes make no Bank state read, maintenance check, audit or refresh',async()=>{
 const h=harness();
 try{
  await h.run();untouched(h);
  h.players.push(player(400,400),player(100,100,'minecraft:nether'));await h.run();untouched(h);
  const gone=player(100,100);gone.isValid=false;h.players.push(gone);await h.run();untouched(h);
  h.stalls[0].status='SUSPENDED';h.players.push(player(100,100));await h.run();untouched(h);
  assert.deepEqual(h.refreshed,[]);
 }finally{h.restore();}
});

test('a customer approaching an active shelf is refreshed on the next pass and stops after leaving',async()=>{
 const h=harness();
 try{
  const customer=player(100+SHELF_VIEW_RADIUS+20,100);h.players.push(customer);
  await h.run();untouched(h);
  customer.location.x=100+SHELF_VIEW_RADIUS-1;await h.run();
  assert.deepEqual(h.refreshed,[linkedBay.stallId]);
  assert.deepEqual(h.counts,{maintenance:1,state:1,ready:1},'original gates run once when a viewer is present');
  await h.run();assert.equal(h.refreshed.length,2,'keeps the existing 20-tick cadence while in range');
  customer.location.x=400;await h.run();assert.equal(h.refreshed.length,2);assert.equal(h.counts.state,2);
 }finally{h.restore();}
});

test('a viewer near an unlinked active stall passes the gates but triggers no refresh, as before',async()=>{
 const h=harness();
 try{h.players.push(player(-100,-100));await h.run();assert.deepEqual(h.refreshed,[]);assert.equal(h.counts.state,1);}
 finally{h.restore();}
});

test('maintenance, unhealthy ledger and missing qualification still block a viewed shelf',async()=>{
 const h=harness();
 try{
  h.players.push(player(100,100));
  h.set({maintenance:true});await h.run();
  h.set({maintenance:false,healthy:false});await h.run();
  h.set({healthy:true,qualified:false});await h.run();
  assert.deepEqual(h.refreshed,[]);assert.equal(h.counts.state,0);
  h.set({qualified:true});await h.run();assert.deepEqual(h.refreshed,[linkedBay.stallId]);
 }finally{h.restore();}
});

test('a moved stall follows its ledger location and a failed refresh releases the pass',async()=>{
 const h=harness();
 try{
  h.players.push(player(100,100));
  h.stalls[0].location={dimension:'minecraft:overworld',x:500,z:500};await h.run();assert.deepEqual(h.refreshed,[]);
  h.players[0].location={x:505,y:64,z:500};h.set({fail:true});await h.run();
  assert.equal(h.refreshed.length,1);assert.match(h.warnings[0],/chunk unloaded/);assert.equal(h.tick.busy,false);
  h.set({fail:false});await h.run();assert.equal(h.refreshed.length,2,'recovers on the next pass');
 }finally{h.restore();}
});

test('an in-flight pass blocks the next one',async()=>{
 const h=harness();
 try{h.players.push(player(100,100));h.tick.busy=true;await h.run();untouched(h);assert.deepEqual(h.refreshed,[]);}
 finally{h.restore();}
});
