import {test} from 'node:test';
import assert from 'node:assert/strict';
import {world,system,ActionFormData} from './mock_minecraft.js';
import {installCivicGuard} from '../../src/gameplay/civic_guard.js';
import {CIVIC_KEY,type CivicZone} from '../../src/runtime/civic_zones.js';

test('every registered civic kind shows entry/exit HUD and matching sound without opening menus',()=>{
 const kinds:CivicZone['kind'][]=['town','arena','gazebo','nether_hub','bounty','map'];
 const zones=kinds.map((kind,i)=>({id:'civic:'+kind,kind,name:kind,dimension:'minecraft:overworld',min:{x:i*20,y:-64,z:0},max:{x:i*20+10,y:319,z:10},fixtures:[]}));
 const messages:string[]=[],sounds:number[]=[];let forms=0;
 const p:any={id:'civic-notice-player',isValid:true,dimension:{id:'minecraft:overworld'},location:{x:-10,y:4,z:5},onScreenDisplay:{setActionBar:(s:string)=>messages.push(s)},playSound:(_:string,o:any)=>sounds.push(o.pitch)};
 const saved={get:world.getDynamicProperty,players:world.getAllPlayers,interval:system.runInterval,show:ActionFormData.prototype.show,spawn:(world.afterEvents as any).entitySpawn,hurt:(world.beforeEvents as any).entityHurt};
 const intervals:Array<{fn:()=>void;ticks:number}>=[];
 try{
  world.getDynamicProperty=(key:string)=>key===CIVIC_KEY?JSON.stringify(zones):undefined;
  world.getAllPlayers=()=>[p];system.runInterval=(fn:any,ticks:number)=>{intervals.push({fn,ticks});return 0;};
  (world.afterEvents as any).entitySpawn={subscribe:()=>{}};(world.beforeEvents as any).entityHurt={subscribe:()=>{}};
  ActionFormData.prototype.show=async function(){forms++;throw Error('No transition menus');};
  installCivicGuard(()=>false);let queries=0;
  const dim=(world as any).getDimension;
  (world as any).getDimension=()=>({getEntities:()=>{queries++;return [];}});
  const poll=()=>{for(const interval of intervals.filter(i=>i.ticks===5))interval.fn();};
  try{for(let t=1;t<=200;t++)if(t%5===0)poll();assert.equal(queries,2*zones.length*40);}
  finally{(world as any).getDimension=dim;}
  poll();assert.equal(messages.length,0,'login baseline is silent');
  for(let i=0;i<kinds.length;i++){
   p.location.x=i*20+5;poll();assert.match(messages.at(-1)!,/Entering/);
   p.location.x=-10;poll();assert.match(messages.at(-1)!,/Leaving/);
  }
  assert.equal(messages.length,12);assert.equal(forms,0);
  assert.deepEqual(sounds,Array.from({length:6},()=>[1.15,.8]).flat());
 }finally{
  world.getDynamicProperty=saved.get;world.getAllPlayers=saved.players;system.runInterval=saved.interval;ActionFormData.prototype.show=saved.show;
  (world.afterEvents as any).entitySpawn=saved.spawn;(world.beforeEvents as any).entityHurt=saved.hurt;
 }
});
