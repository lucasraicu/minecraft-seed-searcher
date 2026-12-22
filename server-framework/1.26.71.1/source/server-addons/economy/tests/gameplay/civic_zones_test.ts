import {test} from 'node:test';import assert from 'node:assert/strict';
import {world,MockPlayer} from './mock_minecraft.js';
import {validateCivicZones,contains,civicFixture,CIVIC_KEY,type CivicZone} from '../../src/runtime/civic_zones.js';
import {civicDamageDenied,hostileEntity} from '../../src/gameplay/civic_guard.js';
import {civicTransform} from '../../src/gameplay/civic_setup.js';
const zone:CivicZone={id:'civic:town',kind:'town',name:'Central Town',dimension:'minecraft:overworld',min:{x:-20,y:-64,z:-30},max:{x:20,y:319,z:30},fixtures:[]};
test('manual town bounds include both corners, full height, enforce dimension and reject invalid registry',()=>{
 assert.equal(contains(zone,zone.dimension,{x:-20,y:-64,z:-30}),true);assert.equal(contains(zone,'minecraft:nether',{x:0,y:4,z:0}),false);assert.equal(contains(zone,zone.dimension,{x:21,y:4,z:0}),false);
 assert.deepEqual(validateCivicZones([zone]),[zone]);assert.throws(()=>validateCivicZones([zone,zone]));assert.throws(()=>validateCivicZones([{...zone,max:{...zone.max,x:5000}}]));
});
test('civic fixture requires exact registered block, dimension and location across JSON reload',()=>{
 const gazebo:CivicZone={...zone,id:'civic:gazebo',kind:'gazebo',name:'Lottery Gazebo',fixtures:[{x:1,y:4,z:2,typeId:'minecraft:chiseled_quartz_block',service:'lottery'}]};
 const old=world.getDynamicProperty,properties=new Map<string,unknown>([[CIVIC_KEY,JSON.stringify([gazebo])]]);world.getDynamicProperty=(k:string)=>properties.get(k) as any;
 try{const block={dimension:{id:zone.dimension},location:{x:1,y:4,z:2},typeId:'minecraft:chiseled_quartz_block'};assert.equal(civicFixture(block),'lottery');assert.equal(civicFixture({...block,location:{x:2,y:4,z:2}}),undefined);assert.equal(civicFixture({...block,typeId:'minecraft:stone'}),undefined);}finally{world.getDynamicProperty=old;}
});
test('town prevents incoming mob, player and projectile damage; arena override requires both players',()=>{
 const victim={dimension:{id:zone.dimension},location:{x:0,y:4,z:0},typeId:'minecraft:player'},outside={...victim,location:{x:50,y:4,z:0}};
 assert.equal(civicDamageDenied([zone],victim,{...outside,typeId:'minecraft:zombie'}),true);assert.equal(civicDamageDenied([zone],victim,outside),true);assert.equal(civicDamageDenied([zone],outside,victim),true);
 assert.equal(civicDamageDenied([zone],outside,outside),false);assert.equal(civicDamageDenied([zone],victim,outside,true),false);assert.equal(civicDamageDenied([zone],victim,{...outside,typeId:'minecraft:zombie'},true),true);
});
test('hostile predicate preserves villagers, pets and golems and includes custom hostile mob family',()=>{
 for(const typeId of ['minecraft:villager','minecraft:villager_v2','minecraft:iron_golem','minecraft:wolf','minecraft:cat'])assert.equal(hostileEntity({typeId,matches:()=>true} as any),false);
 assert.equal(hostileEntity({typeId:'minecraft:zombie',matches:(q:any)=>q.families.includes('monster')} as any),true);
 assert.equal(hostileEntity({typeId:'pntmc:evil_stalker',matches:(q:any)=>q.families.includes('pntmc')} as any),true);
 assert.equal(hostileEntity({typeId:'minecraft:cow',matches:()=>false} as any),false);
});
test('structure fixture coordinate transforms rotate correctly for rectangular footprints',()=>{
 const origin={x:-100,y:4,z:-200},p={x:3,y:2,z:5};assert.deepEqual(civicTransform(p,origin,90,11,7),{x:-99,y:6,z:-197});assert.deepEqual(civicTransform(p,origin,180,11,7),{x:-93,y:6,z:-199});assert.deepEqual(civicTransform(p,origin,270,11,7),{x:-95,y:6,z:-193});
});

import {system,ScriptEventSource} from './mock_minecraft.js';
import {saveCivicZone,installCivicAcknowledgements} from '../../src/runtime/civic_zones.js';
test('civic registration activates only after matching trusted acknowledgement; rejection preserves old boundary',()=>{
 const get=world.getDynamicProperty,set=(world as any).setDynamicProperty,props=new Map<string,unknown>();
 world.getDynamicProperty=(key:string)=>props.get(key) as any;(world as any).setDynamicProperty=(key:string,value:unknown)=>value===undefined?props.delete(key):props.set(key,value);
 try{
  installCivicAcknowledgements();saveCivicZone(zone);assert.equal(props.has(CIVIC_KEY),false);
  const pending=JSON.parse(String(props.get(CIVIC_KEY+'_pending')));
  const listeners=(system.afterEvents.scriptEventReceive as any).listeners;
  const ack=(sourceType:unknown,requestId:string,ready:boolean)=>{for(const fn of listeners)fn({id:'economy:civic_zones_ack',sourceType,message:JSON.stringify({requestId,ready,error:'conflicting claim'})});};
  ack(ScriptEventSource.Entity,pending.requestId,true);assert.equal(props.has(CIVIC_KEY),false);
  ack(ScriptEventSource.Server,'wrong',true);assert.equal(props.has(CIVIC_KEY),false);
  ack(ScriptEventSource.Server,pending.requestId,true);assert.deepEqual(JSON.parse(String(props.get(CIVIC_KEY))),[zone]);
  saveCivicZone({...zone,max:{...zone.max,x:50}});const rejected=JSON.parse(String(props.get(CIVIC_KEY+'_pending')));ack(ScriptEventSource.Server,rejected.requestId,false);
  assert.deepEqual(JSON.parse(String(props.get(CIVIC_KEY))),[zone]);assert.equal(props.has(CIVIC_KEY+'_pending'),false);
 }finally{world.getDynamicProperty=get;(world as any).setDynamicProperty=set;}
});
