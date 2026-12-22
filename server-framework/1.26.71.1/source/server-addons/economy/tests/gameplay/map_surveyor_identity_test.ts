import test from 'node:test';
import assert from 'node:assert/strict';
import type { Player } from '@minecraft/server';
import { isMapSurveyor, markMapSurveyor, SURVEYOR_NAME } from '../../src/runtime/map_surveyor_identity.js';
import { ensurePlayerPortableItems, protectPlayerPortableItems } from '../../src/gameplay/portable_items.js';

test('only the marked native actor skips starter items, including the periodic repair path', () => {
  const tags = new Set<string>();
  let inventoryReads = 0;
  function player(id: string, name: string): Player {
    return { id, name, isValid: true, hasTag: (tag: string) => tags.has(tag),
      addTag: (tag: string) => tags.add(tag), getComponent: () => { inventoryReads++; } } as unknown as Player;
  }
  const surveyor = player('actor1', SURVEYOR_NAME);
  const sameName = player('actor2', SURVEYOR_NAME);
  assert.equal(isMapSurveyor(surveyor), false);
  markMapSurveyor(surveyor);
  ensurePlayerPortableItems(surveyor);
  protectPlayerPortableItems(surveyor);
  assert.equal(inventoryReads, 0);
  assert.equal(isMapSurveyor(sameName), false);
  ensurePlayerPortableItems(sameName);
  assert.equal(inventoryReads, 1);
  assert.throws(() => markMapSurveyor(player('actor3', 'OrdinaryPlayer')));
});

import {afterGameplaySpawn,gameplayPlayers,installSurveyorProtection,isSurveyorDeparture} from '../../src/runtime/map_surveyor_identity.js';
import {world,system} from './mock_minecraft.js';
test('the surveyor is omitted from gameplay rosters, damage, spawn and recorded departures',()=>{
 const tagset=new Set<string>();
 const survey={id:'map-probe',name:SURVEYOR_NAME,typeId:'minecraft:player',isValid:true,
   hasTag:(s:string)=>tagset.has(s),addTag:(s:string)=>tagset.add(s)};
 const human={...survey,id:'ordinary-uuid'};
 const w=world as any,original=[w.getAllPlayers,w.beforeEvents.playerLeave,w.beforeEvents.entityHurt,system.run,system.runTimeout];
 let left:Function=()=>{},hurt:Function=()=>{},expire:Function=()=>{};const queued:Function[]=[],spawns:string[]=[];
 try{
  w.getAllPlayers=()=>[survey,human];
  system.run=fn=>{queued.push(fn);};system.runTimeout=fn=>{expire=fn;return 1;};
  w.beforeEvents.playerLeave={subscribe:(fn:Function)=>{left=fn;}};
  w.beforeEvents.entityHurt={subscribe:(fn:Function)=>{hurt=fn;}};
  afterGameplaySpawn(survey as any,()=>spawns.push('survey'));afterGameplaySpawn(human as any,()=>spawns.push('human'));
  markMapSurveyor(survey as any);queued.forEach(fn=>fn());
  assert.deepEqual(spawns,['human']);assert.deepEqual(gameplayPlayers(),[human]);
  installSurveyorProtection();
  for(const [victim,attacker,canceled] of [[survey,human,true],[human,survey,true],[human,human,false]] as const){
   const event={hurtEntity:victim,damageSource:{damagingEntity:attacker},cancel:false};hurt(event);assert.equal(event.cancel,canceled);
  }
  left({player:human});assert.equal(isSurveyorDeparture(human.id),false);
  left({player:survey});assert.equal(isSurveyorDeparture(survey.id),true);expire();assert.equal(isSurveyorDeparture(survey.id),false);
 }finally{[w.getAllPlayers,w.beforeEvents.playerLeave,w.beforeEvents.entityHurt,system.run,system.runTimeout]=original as any;}
});

test('a player who spawned and disconnected in the same tick is skipped quietly, deferred or not',()=>{
 const gone={id:'gone',isValid:false,get name():string{throw Error("Failed to get property 'name'");},hasTag(){throw Error('InvalidEntityError');}};
 const original=system.run;const queued:Function[]=[];let ran=0;
 try{
  system.run=fn=>{queued.push(fn);return 1;};
  assert.doesNotThrow(()=>afterGameplaySpawn(gone as any,()=>{ran++;}));
  assert.equal(queued.length,0);assert.equal(ran,0);
  const late={id:'late',name:SURVEYOR_NAME,isValid:true,hasTag:()=>false};
  afterGameplaySpawn(late as any,()=>{ran++;});late.isValid=false;queued.forEach(fn=>fn());assert.equal(ran,0);
 }finally{system.run=original;}
});
