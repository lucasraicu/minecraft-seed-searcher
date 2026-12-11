import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {passValue, checkedInPass} from '../vendor/advancements/scripts/core/pass.js';
import {isMapSurveyor,isGameplayPlayer} from '../vendor/advancements/scripts/core/map-surveyor.js';

const marked={name:'TownMapSurveyor',id:'42',isValid:true,hasTag:tag=>tag==='economy:map_surveyor:42'};
const human={...marked,id:'43'};
function load(file,bindings) {
 const source=readFileSync(new URL('../vendor/advancements/scripts/core/'+file,import.meta.url),'utf8');
 const context=vm.createContext({isMapSurveyor,isGameplayPlayer,passValue,checkedInPass,...bindings});
 vm.runInContext(source.replace(/^import .*;$/gm,'').replace(/^export /gm,''),context);
 return context;
}
test('advancement checks and grants never create a record or award for the surveyor',()=>{
 let reads=0;
 const ordinaryProgress=()=>{reads++;return {isDone:()=>true};};
 const ctx=load('progress.js',{getAdvancement:()=>({criteria:{visit:true}}),recordOf:ordinaryProgress,getRecord:ordinaryProgress,world:{getAllPlayers:()=>[marked,human]}});
 assert.equal(ctx.awardCriterion(marked,'explore','visit'),false);
 assert.equal(ctx.grant(marked,'explore'),false);
 assert.equal(ctx.grant(marked.id,'explore'),false);
 assert.equal(ctx.hasCriterion(marked,'explore','visit'),false);
 assert.equal(ctx.isDone(marked,'explore'),false);
 assert.equal(reads,0);
 assert.equal(ctx.isDone(human,'explore'),true);
 assert.equal(reads,1);
});
test('periodic checks include the same-name human and omit the marked actor',()=>{
 const ctx=load('players.js',{system:{currentTick:10},world:{getAllPlayers:()=>[marked,human]}});
 assert.deepEqual(Array.from(ctx.onlinePlayers(),player=>player.id),[human.id]);
});
test('spawn listeners wait for native marking and still deliver the same-name human spawn',()=>{
 const queued=[],seen=[];let signal;
 const ctx=load('events.js',{world:{afterEvents:{playerSpawn:{subscribe:fn=>{signal=fn;}}}},system:{run:fn=>queued.push(fn)}});
 ctx.onAfter('playerSpawn',ev=>seen.push([ev.player.id,ev.initialSpawn]));
 const tags=new Set();
 const actor={...marked,hasTag:tag=>tags.has(tag)};
 signal({player:actor,initialSpawn:true});
 signal({player:human,initialSpawn:false});
 tags.add('economy:map_surveyor:42');
 queued.forEach(fn=>fn());
 assert.deepEqual(seen,[[human.id,false]]);
});
test('an incidental store lookup cannot persist the tagged actor under its player ID',()=>{
 const properties=new Map();
 const world={getDynamicProperty:k=>properties.get(k),setDynamicProperty:(k,v)=>properties.set(k,v)};
 const ctx=load('store.js',{world});
 const synthetic=ctx.recordOf(marked);
 synthetic.dirty=true;ctx.saveRecord(synthetic);ctx.flushAll();ctx.evict(marked.id);
 assert.equal(ctx.hasRecord(marked.id),false);
 assert.equal(properties.size,0);
 ctx.recordOf(human);ctx.flushAll();
 assert.equal(JSON.parse(properties.get('ba2:p:'+human.id)).n,human.name);
});
test('a spawn whose player is already invalid reaches no listener and throws nothing',()=>{
 const queued=[],seen=[];let signal;
 const ctx=load('events.js',{world:{afterEvents:{playerSpawn:{subscribe:fn=>{signal=fn;}}}},system:{run:fn=>queued.push(fn)}});
 ctx.onAfter('playerSpawn',ev=>seen.push(ev.player.id));
 const gone={id:'44',isValid:false,get name(){throw Error("Failed to get property 'name'");},hasTag(){throw Error('InvalidEntityError');}};
 assert.doesNotThrow(()=>signal({player:gone,initialSpawn:true}));assert.equal(queued.length,0);
 signal({player:human,initialSpawn:true});queued.forEach(fn=>fn());
 assert.deepEqual(seen,[human.id]);
});
