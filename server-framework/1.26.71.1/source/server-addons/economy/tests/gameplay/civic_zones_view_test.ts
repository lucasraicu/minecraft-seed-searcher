// Patch 11: the shared read-only civic view matches civicZones() exactly and re-parses only when the
// saved registry text changes.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {world} from './mock_minecraft.js';
import {civicZones,civicZonesView,townAt,CIVIC_KEY,type CivicZone} from '../../src/runtime/civic_zones.js';
const town:CivicZone={id:'civic:town',kind:'town',name:'Central Town',dimension:'minecraft:overworld',min:{x:-20,y:-64,z:-30},max:{x:20,y:319,z:30},fixtures:[]};
const gazebo:CivicZone={...town,id:'civic:gazebo',kind:'gazebo',name:'Lottery Gazebo',min:{x:0,y:0,z:0},max:{x:5,y:10,z:5},fixtures:[{x:1,y:4,z:2,typeId:'minecraft:chiseled_quartz_block',service:'lottery'}]};
function withRegistry(run:(set:(value:unknown)=>void)=>void){
 const old=world.getDynamicProperty;let saved:unknown;
 world.getDynamicProperty=((key:string)=>key===CIVIC_KEY?saved:undefined) as typeof world.getDynamicProperty;
 try{run(value=>{saved=value;});}finally{world.getDynamicProperty=old;}
}
test('the view equals civicZones() and is reused while the saved text is unchanged',()=>withRegistry(set=>{
 set(undefined);assert.deepEqual(civicZonesView(),[]);assert.deepEqual(civicZones(),[]);
 set(JSON.stringify([town,gazebo]));
 const first=civicZonesView();
 assert.deepEqual(first,civicZones());
 assert.equal(civicZonesView(),first,'same text: no re-parse');
 set(JSON.stringify([town,gazebo]));
 assert.equal(civicZonesView(),first,'an equal re-save is still the same text');
}));
test('a changed registry is seen on the very next call',()=>withRegistry(set=>{
 set(JSON.stringify([town]));
 assert.equal(townAt('minecraft:overworld',{x:25,y:4,z:0}),undefined);
 set(JSON.stringify([{...town,max:{...town.max,x:30}}]));
 assert.equal(townAt('minecraft:overworld',{x:25,y:4,z:0})?.id,'civic:town');
 assert.deepEqual(civicZonesView(),civicZones());
}));
test('an invalid registry throws on every call, exactly like civicZones()',()=>withRegistry(set=>{
 set(JSON.stringify([town]));civicZonesView();
 set(JSON.stringify([town,town]));
 assert.throws(()=>civicZonesView());assert.throws(()=>civicZones());
 assert.throws(()=>civicZonesView(),'not cached as a failure or a stale success');
 set('{not json');
 assert.throws(()=>civicZonesView());
}));
test('the shared view is deep-frozen; civicZones() still returns a private mutable copy',()=>withRegistry(set=>{
 set(JSON.stringify([town]));
 const view=civicZonesView() as CivicZone[];
 assert.throws(()=>{view[0].min.x=99;});
 assert.throws(()=>{view.push(gazebo);});
 const copy=civicZones();copy[0].min.x=99;
 assert.equal(civicZonesView()[0].min.x,-20);
}));
