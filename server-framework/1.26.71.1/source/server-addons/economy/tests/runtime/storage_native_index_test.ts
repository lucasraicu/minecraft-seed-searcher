import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore generated runtime fixture
import {world,mockControl} from '@minecraft/server';
import {WorldStoragePort} from '../../src/runtime/storage.js';
beforeEach(()=>mockControl.reset());
test('native storage enumeration supports more than30KBof key names without a growing duplicate index',()=>{
 const storage=new WorldStoragePort();
 for(let i=0;i<1800;i++)storage.saveShard(`econ_test_${i}_${'x'.repeat(40)}`,`value${i}`);
 assert.equal(storage.listShardKeys('econ_test_').length,1800);
 assert.equal(world.getDynamicProperty('bedrock_econ:shard_index'),undefined);
 assert.equal(world.getDynamicProperty('bedrock_econ:storage_index_mode'),'native-v1');
 const cold=new WorldStoragePort();assert.equal(cold.loadShard(`econ_test_1799_${'x'.repeat(40)}`),'value1799');
 cold.deleteShard(`econ_test_0_${'x'.repeat(40)}`);assert.equal(cold.listShardKeys('econ_test_').length,1799);
});
test('native adoption preserves legacy shards, discovers physical orphan keys, and excludes unrelated properties',()=>{
 world.setDynamicProperty('bedrock_econ:shard_index',JSON.stringify(['old']));world.setDynamicProperty('bedrock_econ:shard:old','legacy');
 world.setDynamicProperty('bedrock_econ:shard:orphan','retained');world.setDynamicProperty('other:addon','unrelated');
 const storage=new WorldStoragePort();assert.deepEqual(storage.listShardKeys().sort(),['old','orphan']);
 storage.saveShard('new','fresh');assert.equal(storage.loadShard('old'),'legacy');assert.equal(storage.loadShard('orphan'),'retained');
 assert.equal(world.getDynamicProperty('bedrock_econ:shard_index'),JSON.stringify(['old']));
 assert.deepEqual(new WorldStoragePort().listShardKeys().sort(),['new','old','orphan']);
});
test('corrupt legacy index fails closed before native adoption',()=>{
 world.setDynamicProperty('bedrock_econ:shard_index','corrupt');const storage=new WorldStoragePort();
 assert.throws(()=>storage.saveShard('new','data'),/Corrupted shard index/);assert.equal(world.getDynamicProperty('bedrock_econ:shard:new'),undefined);
 assert.equal(world.getDynamicProperty('bedrock_econ:storage_index_mode'),undefined);
});
test('native enumeration failures and missing capabilities never fall back to a stale legacy index',()=>{
 const storage=new WorldStoragePort();storage.saveShard('new','data');
 const enumerate=world.getDynamicPropertyIds;
 try{
  (world as any).getDynamicPropertyIds=()=>{throw Error('enumeration unavailable');};assert.throws(()=>storage.listShardKeys(),/enumeration unavailable/);
  (world as any).getDynamicPropertyIds=undefined;assert.throws(()=>storage.saveShard('another','data'),/required/);
  assert.equal(world.getDynamicProperty('bedrock_econ:shard:another'),undefined);
 }finally{(world as any).getDynamicPropertyIds=enumerate;}
});
