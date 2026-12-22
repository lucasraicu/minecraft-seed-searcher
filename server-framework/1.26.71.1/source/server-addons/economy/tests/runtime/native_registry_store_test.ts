import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore runtime fixture
import {world,mockControl} from '@minecraft/server';
import {readNativeRegistry,writeNativeRegistry} from '../../src/runtime/native_registry_store.js';
beforeEach(()=>mockControl.reset());
test('hot native registry reads compare every page, reuse only unchanged validation and never return shared mutable data',()=>{
 const key='economy:large_cached_test',value={columns:Array.from({length:40},(_,i)=>({id:i,text:'界😀'.repeat(200)}))};writeNativeRegistry(key,value);
 let checks=0;const validate=(record:typeof value)=>{checks++;assert.deepEqual(record,value);};
 const first=readNativeRegistry(key,validate)!;first.columns[0].text='Changed returned object';
 for(let i=0;i<20;i++)assert.deepEqual(readNativeRegistry(key,validate),value);assert.equal(checks,1);
 const head=JSON.parse(String(world.getDynamicProperty(key)));assert.equal(head.pagedRegistry,1);
 const page=head.parts[0].key,original=world.getDynamicProperty(page),packet=JSON.parse(String(original));packet.text=packet.text.replace('界','坏');world.setDynamicProperty(page,JSON.stringify(packet));
 assert.throws(()=>readNativeRegistry(key,validate),/missing or changed/);assert.equal(checks,1);
 world.setDynamicProperty(page,original);assert.deepEqual(readNativeRegistry(key,validate),value);assert.equal(checks,2);
});
test('native manifest, schema validator and root replacement cannot reuse a stale cached success',()=>{
 const key='economy:root_cached_test';writeNativeRegistry(key,{version:1});let checks=0;
 const validate=(record:{version:number})=>{checks++;if(record.version!==1)throw Error('Unsupported version');};
 readNativeRegistry(key,validate);assert.equal(checks,1);world.setDynamicProperty(key,JSON.stringify({version:2}));
 assert.throws(()=>readNativeRegistry(key,validate),/Unsupported/);assert.throws(()=>readNativeRegistry(key,validate),/Unsupported/);assert.equal(checks,3);
 writeNativeRegistry(key,{version:1});assert.deepEqual(readNativeRegistry(key,validate),{version:1});assert.equal(checks,4);
 world.setDynamicProperty(key,42);assert.throws(()=>readNativeRegistry(key,validate),/property/);
});
