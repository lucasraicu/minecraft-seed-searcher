import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';

// Independent acceptance checks. Preserve the earlier failure reproductions.
const addon = fileURLToPath(new URL('../../server-addons/economy/', import.meta.url));
const require = createRequire(join(addon, 'package.json'));
const temp = mkdtempSync(join(tmpdir(), 'codex-combat-corrections-'));
const modulePath = join(temp, 'audit.mjs');
await require('esbuild').build({
  stdin: {contents: `export * from './src/gameplay/combat_integration.ts';
    export {CombatRuntime} from './src/runtime/combat_runtime.ts';
    export {CombatRecoveryStore} from './src/runtime/combat_recovery_store.ts';
    export {createMatch} from './src/core/colosseum_engine.ts';
    export {MockPlayer,world,ActionFormData} from './tests/gameplay/mock_minecraft.ts';`,
    resolveDir: addon, sourcefile: 'correction-audit.ts'},
  bundle: true, platform: 'node', format: 'esm', outfile: modulePath,
  alias: {'@minecraft/server': join(addon, 'tests/gameplay/mock_minecraft.ts'),
    '@minecraft/server-ui': join(addon, 'tests/gameplay/mock_minecraft.ts')}, logLevel: 'silent',
});
const m = await import(pathToFileURL(modulePath));
const {CombatRuntime, CombatRecoveryStore, createMatch} = m;
const T = Date.parse('2026-10-26T18:00:00Z');
const results = [];
const snapshot = id => ({playerId:id, timestamp:T, pieces:[]});
function environment(writes = []) {
  return {getPlayerHealth:()=>({currentValue:20,effectiveMax:20}),
    setPlayerHealth:(id,h)=>writes.push(['nativeHealth',id,h]),
    restoreHealthAndSaturation:()=>writes.push(['restore']),
    teleportPlayer:()=>writes.push(['teleport']),
    applyEffect:()=>{},removeEffect:()=>{},setOnFire:()=>{},applyKnockback:()=>{},
    broadcastMessage:()=>{},sendMessage:()=>{},playSound:()=>{},
    getArmorDurability:snapshot,setArmorDurability:()=>{},isArenaCustodyQualified:()=>true};
}
function registered(mode='1v1', env=environment()) {
  const r = new CombatRuntime(undefined, env);
  const ids = mode==='1v1' ? ['a','b'] : ['a1','a2','b1','b2'];
  r.registerMatch(createMatch({matchId:'audit',mode,stakeTier:5,createdAt:T,
    participants:ids.map(id=>({playerId:id,team:id.startsWith('a')?'team_a':'team_b',initialRating:1000}))}));
  return r;
}
function active(mode='1v1', env=environment()) {
  const r=registered(mode,env);r.startStagingMatch('audit',T+1000);r.startCombatMatch('audit',T+2000);
  r.processDeferredMutations();return r;
}
const hit=(hurt,attacker,damage,tick=100)=>({hurtEntityId:hurt,damage,resolutionTick:tick,
  damageSource:{cause:'entity_attack',damagingEntityId:attacker},
  hurtLocation:{x:190,y:70,z:200},hurtDimension:'minecraft:overworld',cancel:false});
async function check(name,fn) {await fn();results.push({name,status:'PASS'});}

await check('Pre-hurt never calls native health setter or other native mutations',()=>{
  for(const damage of [1,20]) {
    const writes=[];const r=active('1v1',environment(writes));writes.length=0;
    r.handleEntityHurtBefore(hit('a','b',damage),T+3000);
    assert.deepEqual(writes,[]);
    r.processDeferredMutations();
    if(damage===1) assert.equal(writes.filter(x=>x[0]==='nativeHealth'||x[0]==='restore').length,0);
  }
});
await check('Unqualified equipment blocks admission before match transition',()=>{
  const r=registered('1v1',{});assert.throws(()=>r.startStagingMatch('audit',T+1000));
  assert.notEqual(r.getMatch('audit').state,'ACTIVE');
});
await check('2v2 trade preserves the surviving team winner',()=>{
  const r=active('2v2');r.handleEntityHurtBefore(hit('b1','a1',20),T+3000);
  r.handleEntityHurtBefore(hit('a1','b2',20),T+3000);
  r.handleEntityHurtBefore(hit('a2','b2',20),T+3000);
  assert.equal(r.getMatch('audit').outcome,'team_b');
});
await check('Nonlethal post-match hit is cancelled',()=>{
  const r=active();r.handleEntityHurtBefore(hit('a','b',20),T+3000);
  assert.equal(r.handleEntityHurtBefore(hit('b','a',1),T+3000).cancelled,true);
});
await check('Actual arena command reports unavailable rather than fake queue',async()=>{
  m.resetCombatSubsystemForTesting();
  const p=new m.MockPlayer('command-player','CommandPlayer');
  m.ActionFormData.prototype.show=async()=>({canceled:false,selection:0});
  assert.equal(await m.handleCombatChatCommand(p,'!arena'),true);
  assert.ok(p.messagesSent.some(s=>/unavailable/i.test(s)));
  assert.ok(p.messagesSent.every(s=>!s.includes('Queued')));
  assert.equal(m.getCombatRuntime().getPlayerActiveMatch(p.id),undefined);
});
await check('Native-shaped detached equipment is written back and verified',()=>{
  let storedDamage=41;let calls=0;
  const p=new m.MockPlayer('equipment-player','EquipmentPlayer');
  p.getComponent=id=>id==='minecraft:equippable'?{
    getEquipment:slot=>{if(slot!=='Head') return undefined;
      const durability={damage:storedDamage,maxDurability:363};
      return {typeId:'minecraft:diamond_helmet',getComponent:()=>durability};},
    setEquipment:(_slot,item)=>{calls++;storedDamage=item.getComponent().damage;return true;},
  }:undefined;
  m.world.getAllPlayers=()=>[p];
  m.createBedrockCombatEnvironmentPort().setArmorDurability(p.id,{playerId:p.id,timestamp:T,
    pieces:[{slot:0,typeId:'minecraft:diamond_helmet',damage:0}]});
  assert.equal(calls,1);assert.equal(storedDamage,0);
});
await check('Reconnect retains uncompleted grave and settlement evidence',()=>{
  const r=new CombatRuntime();r.applyCombatTag('wanted','hunter',T);
  const leaving=r.handlePlayerDisconnect('wanted',T+1);const id=leaving.evidence.settlementId;
  const rec=r.handlePlayerReconnect('wanted');assert.equal(rec.combatLogExecuted,false);
  const ev=r.exportRecoveryState().combatLogEvidences[0];assert.equal(ev.settlementId,id);
  assert.equal(ev.pendingGrave,true);assert.equal(ev.pendingSettlement,true);
});
await check('Durable recovery can be loaded by a genuinely fresh Node process',()=>{
  const file=join(temp,'shards.json');writeFileSync(file,'{}');
  const storage={loadShard:key=>JSON.parse(readFileSync(file,'utf8'))[key]??null,
    saveShard:(key,value)=>{const data=JSON.parse(readFileSync(file,'utf8'));data[key]=value;writeFileSync(file,JSON.stringify(data));}};
  const codec={schemaVersion:1,encode:JSON.stringify,decode:JSON.parse,validate:value=>{
    try {new CombatRuntime().importRecoveryState(value);return true;}catch{return false;}
  }};
  const r=active();r.handlePlayerDisconnect('a',T+3000);
  new CombatRecoveryStore(storage,codec).save(r.exportRecoveryState());
  const child=spawnSync(process.execPath,['--input-type=module','-e',`
    import {readFileSync} from 'node:fs';
    import {CombatRuntime,CombatRecoveryStore} from ${JSON.stringify(pathToFileURL(modulePath).href)};
    const storage={loadShard:key=>JSON.parse(readFileSync(${JSON.stringify(file)},'utf8'))[key]??null,saveShard:()=>{throw Error('read-only probe')}};
    const codec={schemaVersion:1,encode:JSON.stringify,decode:JSON.parse,validate:value=>{try{new CombatRuntime().importRecoveryState(value);return true;}catch{return false;}}};
    const r=new CombatRuntime();r.importRecoveryState(new CombatRecoveryStore(storage,codec).load().state);
    console.log(JSON.stringify(r.exportRecoveryState()));
  `],{encoding:'utf8'});
  assert.equal(child.status,0,child.stderr);
  assert.deepEqual(JSON.parse(child.stdout.trim()),r.exportRecoveryState());
  assert.ok(JSON.parse(child.stdout.trim()).plazaRestorations.length>0);
});
writeFileSync(new URL('./INDEPENDENT_REGRESSIONS.json',import.meta.url),JSON.stringify({results,
  limitation:'Port-level checks only; no native equipment/grave qualification or real financial gateway/payment proof.'},null,2)+'\n');
console.log(JSON.stringify(results,null,2));
