import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const code=fs.readFileSync(new URL('../vendor/grave/scripts/combat-log-recovery.js',import.meta.url),'utf8');
const {CombatLogGraves}=await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const request={version:1,accountId:'owner',entityId:'entity1',sessionId:'session1',lifeSequence:1,consequenceId:'clog_owner_1_1000',location:{dimension:'minecraft:overworld',x:10,y:65,z:20}};
function fixture(){
 const props=new Map(),graveProps=new Map();let kills=0,validCustody=true;
 const player={id:'entity1',isValid:true,typeId:'minecraft:player',dimension:{id:'minecraft:overworld'},location:{x:15,y:70,z:25},kill(){kills++;return true;}};
 const world={getAllPlayers:()=>[player],getDynamicProperty:key=>props.get(key),setDynamicProperty:(key,value)=>props.set(key,value),getDynamicPropertyIds:()=>[...props.keys()]};
 const port={inArena:()=>false,safeLocation:value=>({...value}),teleport:(player,value)=>{player.location={x:value.x,y:value.y,z:value.z};player.dimension={id:value.dimension};},captureCustody:()=>[],verifyCustody:()=>validCustody};
 const grave={id:'grave1',hasTag:id=>id===player.id,getDynamicProperty:key=>graveProps.get(key),setDynamicProperty:(key,value)=>graveProps.set(key,value)};
 return {world,port,player,grave,graveProps,service:new CombatLogGraves(world,port),kills:()=>kills,setCustody:value=>{validCustody=value;}};
}
test('one native death executes after durable state and correct destination; repeated request never repeats it',()=>{
 const f=fixture();f.player.kill=()=>{assert.equal(f.service.read('owner').phase,'EXECUTING');assert.equal(f.player.location.x,10);return true;};
 f.service.execute(request);f.player.kill=()=>{throw Error('Must never kill twice');};assert.equal(f.service.execute(request).phase,'EXECUTING');
 assert.throws(()=>f.service.execute({...request,sessionId:'other'}),/identity/);
});
test('native throw after possible death stays HELD across a fresh receiver and cannot retry',()=>{
 const f=fixture();let calls=0;f.player.kill=()=>{calls++;throw Error('Native might have executed');};
 assert.throws(()=>f.service.execute(request),/might have executed/);assert.equal(f.service.read('owner').phase,'HELD');
 const cold=new CombatLogGraves(f.world,f.port);assert.equal(cold.execute(request).phase,'HELD');assert.equal(calls,1);
});
test('foreign/arena player, unavailable destination and unverified teleport cannot cause a native death',()=>{
 for(const kind of ['foreign','arena','unloaded','far','teleport']){
  const f=fixture();if(kind==='foreign')f.player.id='other';if(kind==='arena')f.port.inArena=()=>true;
  if(kind==='unloaded')f.port.safeLocation=()=>undefined;if(kind==='far')f.port.safeLocation=value=>({...value,x:100});if(kind==='teleport')f.port.teleport=()=>{};
  assert.throws(()=>f.service.execute(request));assert.equal(f.kills(),0);
 }
});
test('grave remains held until verified whole custody; mismatched grave and failed verification cannot unlock',()=>{
 const f=fixture();f.service.execute(request);f.service.bindGrave(f.player,f.grave);
 assert.equal(JSON.parse(f.graveProps.get('economy:grave_recovery')).phase,'HELD');
 f.setCustody(false);assert.throws(()=>f.service.confirmCustody(f.player,f.grave),/not verified/);
 assert.equal(JSON.parse(f.graveProps.get('economy:grave_recovery')).phase,'HELD');f.setCustody(true);
 assert.throws(()=>f.service.confirmCustody(f.player,{...f.grave,id:'foreign-grave'}),/not verified/);
 assert.equal(f.service.confirmCustody(f.player,f.grave).phase,'GRAVE_READY');assert.equal(JSON.parse(f.graveProps.get('economy:grave_recovery')).phase,'READY');
 assert.equal(f.kills(),1);assert.equal(f.service.execute(request).phase,'GRAVE_READY');assert.equal(f.kills(),1);
});
test('a later life cannot replace uncertain custody, but a lost COMPLETE message does not block a verified later request',()=>{
 const f=fixture();f.service.execute(request);assert.throws(()=>f.service.complete(request),/verified custody/);
 const next={...request,lifeSequence:2,consequenceId:'clog_owner_2_2000'};assert.throws(()=>f.service.execute(next),/identity/);
 f.service.bindGrave(f.player,f.grave);f.service.confirmCustody(f.player,f.grave);
 f.service.execute(next);assert.equal(f.kills(),2);assert.throws(()=>f.service.execute(request),/identity/);
});
test('failed execution record persistence prevents every native action',()=>{
 const f=fixture();f.world.setDynamicProperty=()=>{throw Error('Storage unavailable');};
 assert.throws(()=>f.service.execute(request),/Storage/);assert.equal(f.kills(),0);
});
