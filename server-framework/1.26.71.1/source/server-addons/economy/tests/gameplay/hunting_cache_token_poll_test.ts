import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,system,MockPlayer,ItemStack} from './mock_minecraft.js';
import {installCacheTokenCustody} from '../../src/gameplay/place_hunting_cache.js';

/**
 * Performance fix 1: the 200-tick token fallback must check the player's inventory before
 * `gateway.ready`, which runs a full ledger diagnostic. Players without a token never reach it.
 */
const TOKEN='economy:hunting_cache';
function token(id:string){const item:any=new ItemStack(TOKEN,1);item.getDynamicProperty=(k:string)=>k==='economy:cache_id'?id:undefined;return item;}

function harness(opts:{ready?:boolean}={}){
 let readyCalls=0,healthy=opts.ready??true;const records:string[]=[];
 const intervals:Array<{fn:()=>void;ticks:number}>=[];let players:any[]=[];
 const state:any={
  gateway:{get ready(){readyCalls++;return healthy;}},
  platform:{account:(p:any)=>'acct:'+p.id},
  teams:{member:()=>({teamId:'team:red'})},
 };
 // record() is the first thing refreshCacheTokens asks for a token it finds; counting it proves a refresh ran.
 const cache:any={record:(id:string)=>{records.push(id);return {format:undefined};}};
 const saved={interval:system.runInterval,players:world.getAllPlayers,run:system.run,warn:console.warn};
 system.runInterval=((fn:any,ticks:number)=>{intervals.push({fn,ticks});return 0;}) as any;
 world.getAllPlayers=()=>players;system.run=((fn:Function)=>fn()) as any;console.warn=()=>{};
 const stop=installCacheTokenCustody(state,cache);
 const sweep=()=>{const i=intervals.find(i=>i.ticks===200);assert.ok(i,'200-tick fallback registered');i!.fn();};
 const restore=()=>{stop();system.runInterval=saved.interval;world.getAllPlayers=saved.players;system.run=saved.run;console.warn=saved.warn;};
 return {sweep,restore,setPlayers:(p:any[])=>{players=p;},setHealthy:(h:boolean)=>{healthy=h;},
  get readyCalls(){return readyCalls;},records};
}
const fire=(signal:any,arg:any)=>{for(const l of signal.listeners)l(arg);};

test('no-token sweep makes zero gateway readiness calls at 0, 1 and 50 players',()=>{
 const h=harness();
 try{
  h.setPlayers([]);h.sweep();assert.equal(h.readyCalls,0);
  h.setPlayers([new MockPlayer('p0','P0')]);h.sweep();assert.equal(h.readyCalls,0);
  h.setPlayers(Array.from({length:50},(_,i)=>{const p=new MockPlayer('p'+i,'P'+i);p.inventoryItems.fill({typeId:'minecraft:dirt',amount:64});return p;}));
  h.sweep();assert.equal(h.readyCalls,0,'full non-token inventories never reach the gateway audit');
  assert.deepEqual(h.records,[]);
 }finally{h.restore();}
});

test('token holder still refreshes, one readiness call per holder only',()=>{
 const h=harness();
 try{
  const holder=new MockPlayer('holder','Holder');holder.inventoryItems.fill({typeId:'minecraft:stone',amount:64});holder.inventoryItems[35]=token('cache:a');
  const others=Array.from({length:10},(_,i)=>new MockPlayer('o'+i,'O'+i));
  h.setPlayers([...others,holder]);h.sweep();
  assert.equal(h.readyCalls,1);assert.deepEqual(h.records,['cache:a'],'token in last slot of a full inventory is refreshed');
 }finally{h.restore();}
});

test('unhealthy or missing gateway still blocks a token refresh',()=>{
 const h=harness({ready:false});
 try{
  const holder=new MockPlayer('holder','Holder');holder.inventoryItems[0]=token('cache:a');
  h.setPlayers([holder]);h.sweep();
  assert.equal(h.readyCalls,1);assert.deepEqual(h.records,[]);
  h.setHealthy(true);h.sweep();assert.deepEqual(h.records,['cache:a'],'recovers once the gateway is healthy');
 }finally{h.restore();}
});

test('token acquired between sweeps, retained across reconnect, and spawn/inventory events still refresh',()=>{
 const h=harness();
 try{
  const p=new MockPlayer('p','P');h.setPlayers([p]);
  h.sweep();assert.equal(h.readyCalls,0);
  // Acquired: inventory-change event refreshes immediately; the next fallback refreshes again.
  p.inventoryItems[4]=token('cache:b');
  fire(world.afterEvents.playerInventoryItemChange,{player:p,itemStack:p.inventoryItems[4]});
  assert.deepEqual(h.records,['cache:b']);
  h.sweep();assert.deepEqual(h.records,['cache:b','cache:b']);
  // Non-token inventory events stay ignored.
  fire(world.afterEvents.playerInventoryItemChange,{player:p,itemStack:{typeId:'minecraft:dirt',amount:1}});
  assert.equal(h.records.length,2);
  // Reconnect: a fresh Player handle with the same retained token is refreshed on spawn and by the fallback.
  const back=new MockPlayer('p','P');back.inventoryItems[4]=token('cache:b');h.setPlayers([back]);
  fire(world.afterEvents.playerSpawn,{player:back});assert.equal(h.records.length,3);
  h.sweep();assert.equal(h.records.length,4);
  // Spawn of a token-less player is a no-op for the gateway too.
  fire(world.afterEvents.playerSpawn,{player:new MockPlayer('q','Q')});
  // Invalid (departed) handle is never scanned or audited.
  back.isValid=false;const before=h.readyCalls;h.sweep();assert.equal(h.readyCalls,before);
  assert.equal(h.readyCalls,4,'one readiness call per token refresh (event, sweep, spawn, sweep); none for token-less players');
 }finally{h.restore();}
});
