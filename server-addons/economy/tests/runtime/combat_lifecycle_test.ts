import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import type { StoragePort } from '../../src/core/ports.js';
import { CombatRuntime } from '../../src/runtime/combat_runtime.js';
import { CombatLifecycle } from '../../src/runtime/combat_lifecycle.js';
import { CombatRecoveryStore } from '../../src/runtime/combat_recovery_store.js';

class MemoryStorage implements StoragePort {
  data = new Map<string,string>();
  failRoot = false;
  loadShard(key: string) { return this.data.get(key) ?? null; }
  saveShard(key: string, value: string) {
    if (this.failRoot && key.endsWith(':root')) throw new Error('root publication failed');
    this.data.set(key,value);
  }
  deleteShard(key: string) { this.data.delete(key); }
  listShardKeys(prefix='') { return [...this.data.keys()].filter(k=>k.startsWith(prefix)); }
}

function fileStorage(file: string): StoragePort {
  const data = () => JSON.parse(readFileSync(file,'utf8')) as Record<string,string>;
  return {loadShard:key=>data()[key] ?? null,
    saveShard:(key,value)=>{writeFileSync(file,JSON.stringify({...data(),[key]:value}));},
    deleteShard:key=>{const d=data();delete d[key];writeFileSync(file,JSON.stringify(d));},
    listShardKeys:(prefix='')=>Object.keys(data()).filter(k=>k.startsWith(prefix))};
}

const childFile = process.env.COMBAT_LIFECYCLE_CHILD_FILE;
if (childFile) {
  const runtime = new CombatRuntime();
  const lifecycle = new CombatLifecycle(runtime,fileStorage(childFile));
  assert.equal(lifecycle.healthy,true);
  lifecycle.reconnect('victim',()=>true);
  console.log(JSON.stringify(runtime.exportRecoveryState()));
} else {
  test('cold Node process loads persisted disconnect evidence; completed work stays completed after another cold start',()=>{
    const dir=mkdtempSync(join(tmpdir(),'combat-lifecycle-'));const file=join(dir,'world.json');
    try {
      writeFileSync(file,'{}');
      const runtime=new CombatRuntime();const lifecycle=new CombatLifecycle(runtime,fileStorage(file));
      runtime.applyCombatTag('victim','hunter',1000);
      lifecycle.disconnect('victim',1001,'origin-session');
      const pending=runtime.exportRecoveryState();
      const cold=()=>{
        const result=spawnSync(process.execPath,[fileURLToPath(import.meta.url)],{
          env:{...process.env,COMBAT_LIFECYCLE_CHILD_FILE:file},encoding:'utf8',timeout:10000});
        assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout.trim());
      };
      assert.deepEqual(cold(),pending);
      let calls=0;
      lifecycle.reconnect('victim',()=>true,{isQualified:true,completeCombatLog:record=>{
        calls++;return {verified:true,settlementId:record.settlementId,grave:true,settlement:true};
      }});
      assert.equal(calls,1);assert.equal(cold().combatLogEvidences.length,0);
    } finally { rmSync(dir,{recursive:true,force:true}); }
  });

  test('pending grave is retained after settlement-only acknowledgment and reconnect without a consumer',()=>{
    const storage=new MemoryStorage();const runtime=new CombatRuntime();const lifecycle=new CombatLifecycle(runtime,storage);
    runtime.applyCombatTag('victim','hunter',1000);lifecycle.disconnect('victim',1001,'origin');
    lifecycle.reconnect('victim',()=>true,{isQualified:true,completeCombatLog:r=>({verified:true,settlementId:r.settlementId,settlement:true})});
    const restarted=new CombatRuntime();const next=new CombatLifecycle(restarted,storage);
    next.reconnect('victim',()=>true);
    const ev=restarted.exportRecoveryState().combatLogEvidences[0];
    assert.equal(ev.pendingGrave,true);assert.equal(ev.pendingSettlement,false);
  });

  test('distinct native entity IDs persist one account consequence and reconnect through a new entity',()=>{
    const storage=new MemoryStorage(),runtime=new CombatRuntime();
    const lifecycle=new CombatLifecycle(runtime,storage);
    runtime.bindPlayerIdentity('old-entity','victim-account');
    runtime.bindPlayerIdentity('hunter-entity','hunter-account');
    const streak={...runtime.getStreakState('victim-account'),currentStreak:7,killStreakBest:7};
    runtime.setStreakState('old-entity',streak);
    assert.equal(runtime.getStreakState('victim-account').currentStreak,7);
    runtime.applyCombatTag('old-entity','hunter-entity',1000);
    lifecycle.disconnect('old-entity',1001,'origin');
    const pending=runtime.exportRecoveryState().combatLogEvidences;
    assert.equal(pending.length,1);
    assert.equal(pending[0].victimAccountId,'victim-account');
    assert.equal(pending[0].attackerAccountId,'hunter-account');
    assert.equal(pending[0].streakReset.previousStreak,7);
    const restarted=new CombatRuntime(),next=new CombatLifecycle(restarted,storage);
    assert.equal(next.healthy,true);
    restarted.bindPlayerIdentity('new-entity','victim-account');
    assert.equal(restarted.handlePlayerReconnect('new-entity').evidence?.settlementId,pending[0].settlementId);
    let calls=0;
    next.reconnect('new-entity',()=>true,{isQualified:true,completeCombatLog:record=>{
      calls++;return {verified:true,settlementId:record.settlementId,settlement:true};
    }});
    assert.equal(calls,1);
    assert.equal(restarted.exportRecoveryState().combatLogEvidences[0].pendingSettlement,false);
    next.reconnect('new-entity',()=>true,{isQualified:true,completeCombatLog:record=>
      ({verified:true,settlementId:record.settlementId,grave:true})});
    assert.equal(restarted.exportRecoveryState().combatLogEvidences.length,0);
    const cold=new CombatRuntime();assert.equal(new CombatLifecycle(cold,storage).healthy,true);
    assert.equal(cold.exportRecoveryState().combatLogEvidences.length,0);
  });

  test('stale session never invokes a recovery consumer; mismatched receipts fence without clearing evidence',()=>{
    const runtime=new CombatRuntime();const lifecycle=new CombatLifecycle(runtime,new MemoryStorage());
    runtime.applyCombatTag('victim','hunter',1000);lifecycle.disconnect('victim',1001,'origin');
    let calls=0;const actions={isQualified:true,completeCombatLog:()=>{calls++;return {verified:true as const,settlementId:'wrong',grave:true as const};}};
    lifecycle.reconnect('victim',()=>false,actions);assert.equal(calls,0);
    assert.throws(()=>lifecycle.reconnect('victim',()=>true,actions),/Unverified/);
    assert.equal(lifecycle.healthy,false);assert.equal(runtime.exportRecoveryState().combatLogEvidences.length,1);
  });

  test('ambiguous external effect or root failure fences and cannot announce completion',()=>{
    for (const externalThrows of [true,false]) {
      const storage=new MemoryStorage();const runtime=new CombatRuntime();const lifecycle=new CombatLifecycle(runtime,storage);
      runtime.applyCombatTag('victim','hunter',1000);lifecycle.disconnect('victim',1001,'origin');
      storage.failRoot=!externalThrows;
      assert.throws(()=>lifecycle.reconnect('victim',()=>true,{isQualified:true,completeCombatLog:r=>{
        if (externalThrows) throw new Error('native effect ambiguous');
        return {verified:true,settlementId:r.settlementId,grave:true,settlement:true};
      }}));
      assert.equal(lifecycle.healthy,false);
      assert.throws(()=>lifecycle.reconnect('victim',()=>true),/FENCED/);
      storage.failRoot=false;
      const cold=new CombatRuntime();new CombatLifecycle(cold,storage);
      assert.equal(cold.exportRecoveryState().combatLogEvidences.length,1);
    }
  });

  test('stable plaza identity and origin session survive reload; successful verified recovery commits its acknowledgment',()=>{
    const runtime=new CombatRuntime();runtime.importRecoveryState({version:2,plazaRestorations:[{
      restorationId:'plaza-original',playerId:'victim',timestamp:1000,sessionIdentity:'origin',pending:true}],combatLogEvidences:[]});
    const storage=new MemoryStorage();const lifecycle=new CombatLifecycle(runtime,storage);
    // Publish preexisting imported state explicitly through another change.
    runtime.applyCombatTag('other','hunter',1000);lifecycle.disconnect('other',1001,'other-origin');
    const restarted=new CombatRuntime();const next=new CombatLifecycle(restarted,storage);
    assert.equal(restarted.getPendingPlazaRestoration('victim')?.restorationId,'plaza-original');
    next.reconnect('victim',()=>true,{isQualified:true,restorePlaza:record=>({verified:true,restorationId:record.restorationId})});
    const cold=new CombatRuntime();new CombatLifecycle(cold,storage);
    assert.equal(cold.getPendingPlazaRestoration('victim'),undefined);
  });

  test('malformed persisted root closes recovery instead of reseeding it',()=>{
    const storage=new MemoryStorage();storage.data.set('combat_recovery:root','broken');
    // Use a real publication first so the namespace is selected by the implementation.
    const runtime=new CombatRuntime();const valid=new MemoryStorage();const lifecycle=new CombatLifecycle(runtime,valid);
    runtime.applyCombatTag('victim','hunter',1000);lifecycle.disconnect('victim',1001,'origin');
    const root=[...valid.data.keys()].find(k=>k.endsWith(':root'))!;valid.data.set(root,'broken');
    const next=new CombatLifecycle(new CombatRuntime(),valid);assert.equal(next.healthy,false);
    assert.throws(()=>next.persist(),/FENCED/);assert.equal(valid.data.get(root),'broken');
  });

  test('known publication cannot regress through a valid older root',()=>{
    const storage=new MemoryStorage();
    const codec={schemaVersion:1,encode:JSON.stringify,decode:JSON.parse,validate:(x:unknown):x is {pending:boolean}=>
      !!x && typeof x==='object' && typeof (x as {pending?:unknown}).pending==='boolean'};
    const store=new CombatRecoveryStore(storage,codec);store.save({pending:true});
    const key=[...storage.data.keys()].find(k=>k.endsWith(':root'))!;const old=storage.data.get(key)!;
    store.save({pending:false});storage.data.set(key,old);
    assert.throws(()=>store.load(),/regressed/);assert.equal(store.getSequenceNumber(),2);assert.equal(store.isFenced(),true);
  });

  test('cold restart with a deleted root retains slot evidence and cannot initialize an empty registry',()=>{
    const storage=new MemoryStorage();const runtime=new CombatRuntime();const lifecycle=new CombatLifecycle(runtime,storage);
    runtime.applyCombatTag('victim','hunter',1000);lifecycle.disconnect('victim',1001,'origin');
    const root=storage.listShardKeys().find(k=>k.endsWith(':root'))!;storage.deleteShard(root);
    const before=[...storage.data.entries()];const restarted=new CombatLifecycle(new CombatRuntime(),storage);
    assert.equal(restarted.healthy,false);assert.throws(()=>restarted.persist(),/FENCED/);
    assert.deepEqual([...storage.data.entries()],before);
  });

  test('reentrant codec operations are rejected without publication',()=>{
    const storage=new MemoryStorage();let invoke=false;let store:CombatRecoveryStore<{pending:boolean}>;
    const codec={schemaVersion:1,encode:(value:{pending:boolean})=>{
      if(invoke) store.load();return JSON.stringify(value);},decode:JSON.parse,
      validate:(x:unknown):x is {pending:boolean}=>!!x && typeof x==='object' && typeof (x as {pending?:unknown}).pending==='boolean'};
    store=new CombatRecoveryStore(storage,codec);store.save({pending:true});invoke=true;
    assert.throws(()=>store.save({pending:false}),/Reentrant/);assert.equal(store.getSequenceNumber(),1);
    invoke=false;assert.equal(store.load().state?.pending,true);
  });
}
