import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const code=fs.readFileSync(new URL('../vendor/grave/scripts/arena-respawn.js',import.meta.url),'utf8');
const {ArenaRespawns}=await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
function fixture(home=true){
 const properties=new Map(),dimension={id:'minecraft:overworld'},world={getDimension:()=>dimension,
  getDynamicProperty:key=>properties.get(key),setDynamicProperty:(key,value)=>value===undefined?properties.delete(key):properties.set(key,value)};
 let spawn=home?{x:30,y:70,z:50,dimension}:undefined;
 const player={id:'fighter',dimension,location:{x:0,y:65,z:0},
  getSpawnPoint:()=>spawn,setSpawnPoint:value=>{spawn=value;},
  teleport:(value,options)=>{player.location={x:value.x,y:value.y,z:value.z};player.dimension=options.dimension;}};
 const entrance={dimension:dimension.id,x:10.5,y:65,z:12.5};
 return {world,player,entrance,properties,coordinator:new ArenaRespawns(world)};
}
test('checkpoint saves home first, verifies spawn, and retries without overwriting home',()=>{
 const f=fixture();f.coordinator.arm(f.player,'match',f.entrance);
 assert.deepEqual(f.player.getSpawnPoint(),{x:10,y:65,z:12,dimension:f.player.dimension});
 assert.equal(f.coordinator.arm(f.player,'match',f.entrance).previous.x,30);
 assert.throws(()=>f.coordinator.arm(f.player,'other',f.entrance),/Previous/);
});
for(const home of [true,false])test(`actual death preserves pending entrance return then restores ${home?'home':'unset spawn'}`,()=>{
 const f=fixture(home);f.coordinator.arm(f.player,'match',f.entrance);
 f.coordinator.activate(f.player,'match');
 assert.equal(f.coordinator.beforeDeath(f.player),true);
 assert.equal(f.coordinator.finish(f.player,'match'),false);
 const reload=new ArenaRespawns(f.world);assert.equal(reload.afterSpawn(f.player),true);
 assert.deepEqual(f.player.location,{x:10.5,y:65,z:12.5});
 assert.equal(f.player.getSpawnPoint()?.x,home?30:undefined);
 assert.equal(reload.read(f.player.id),undefined);assert.equal(reload.afterSpawn(f.player),false);
});
test('survivor and failed admission restore home without teleporting',()=>{
 const f=fixture();f.coordinator.arm(f.player,'match',f.entrance);const before={...f.player.location};
 assert.equal(f.coordinator.finish(f.player,'stale-match'),false);
 assert.equal(f.coordinator.finish(f.player,'match'),true);
 assert.deepEqual(f.player.location,before);assert.equal(f.player.getSpawnPoint().x,30);
});
test('failure before native spawn change preserves the original spawn',()=>{
 const f=fixture();f.world.setDynamicProperty=()=>{throw Error('save failed');};
 assert.throws(()=>f.coordinator.arm(f.player,'match',f.entrance),/save failed/);
 assert.equal(f.player.getSpawnPoint().x,30);
});
test('native spawn failure retains home for rollback and cannot pass admission',()=>{
 const f=fixture(),set=f.player.setSpawnPoint;f.player.setSpawnPoint=()=>{throw Error('native failed');};
 assert.throws(()=>f.coordinator.arm(f.player,'match',f.entrance),/native failed/);
 assert.equal(f.coordinator.read(f.player.id).previous.x,30);
 f.player.setSpawnPoint=set;assert.equal(f.coordinator.finish(f.player,'match'),true);assert.equal(f.player.getSpawnPoint().x,30);
});
test('a restore failure survives reload and never re-teleports a completed entrance return',()=>{
 const f=fixture();f.coordinator.arm(f.player,'match',f.entrance);f.coordinator.activate(f.player,'match');f.coordinator.beforeDeath(f.player);
 const setter=f.player.setSpawnPoint;f.player.setSpawnPoint=()=>{throw Error('restore failed');};
 assert.throws(()=>f.coordinator.afterSpawn(f.player),/restore failed/);
 assert.equal(f.coordinator.read(f.player.id).phase,'RESTORING');f.player.location={x:15,y:65,z:15};f.player.setSpawnPoint=setter;
 assert.equal(new ArenaRespawns(f.world).afterSpawn(f.player),true);assert.deepEqual(f.player.location,{x:15,y:65,z:15});
});

test('a prepared checkpoint alone does not make a wilderness death an arena death',()=>{
 const f=fixture();f.coordinator.arm(f.player,'match',f.entrance);
 assert.equal(f.coordinator.beforeDeath(f.player),false);
 assert.equal(f.coordinator.read(f.player.id).phase,'DEAD');
 assert.equal(f.coordinator.afterSpawn(f.player),true);assert.equal(f.player.getSpawnPoint().x,30);
});
test('offline cancellation persists home restoration until the player returns',()=>{
 const f=fixture();f.coordinator.arm(f.player,'match',f.entrance);
 assert.equal(f.coordinator.finishOffline(f.player.id,'match'),true);
 const cold=new ArenaRespawns(f.world);assert.equal(cold.read(f.player.id).phase,'RESTORING');
 const before={...f.player.location};assert.equal(cold.afterSpawn(f.player),true);
 assert.deepEqual(f.player.location,before);assert.equal(f.player.getSpawnPoint().x,30);
});
