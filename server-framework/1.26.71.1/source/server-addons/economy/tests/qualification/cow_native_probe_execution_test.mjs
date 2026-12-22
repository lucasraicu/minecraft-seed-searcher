import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';

const entry=fileURLToPath(new URL('../../tools/bedrock/cow_persistence_probe.js',import.meta.url));
// Actual bundled entrypoint with just the native API boundary replaced.
const bundle=buildSync({entryPoints:[entry],bundle:true,write:false,format:'iife',external:['@minecraft/server']}).outputFiles[0].text;
const runnable=bundle.replace(/__require\("@minecraft\/server"\)/g,'globalThis.__minecraft');

async function execute(mask, mode='MINIMAL', kind='MAIN', limit=55, focused=false) {
  const store=new Map();
  let resolveReceipt;
  const done=new Promise(resolve=>{resolveReceipt=resolve;});
  const system={currentTick:0,runTimeout(fn,ticks=1){setImmediate(()=>{system.currentTick+=ticks;fn();});}};
  const world={getDynamicProperty:k=>store.get(k),setDynamicProperty(k,v){if(v===undefined)store.delete(k);else store.set(k,v);},getDynamicPropertyIds:()=>[...store.keys()]};
  const context={performance,Date,setImmediate,console:{warn(line){if(line.startsWith('[ECONOMY_RECEIPT]'))resolveReceipt(JSON.parse(line.slice('[ECONOMY_RECEIPT]'.length)));}},
    __minecraft:{world,system,CommandPermissionLevel:{},CustomCommandStatus:{}},
    __COW_SELECTED_POPULATION__:16,__COW_SERIES_ID__:'actual-probe-test',__COW_BUNDLE_SHA256__:'a'.repeat(64),
    __COW_FACTOR_MASK__:mask,__COW_PROFILE_MODE__:mode,__COW_RUN_KIND__:kind,__COW_PROFILE_SAMPLE_LIMIT__:limit,__COW_FOCUSED_OPT__:focused};
  vm.runInNewContext(runnable,context,{timeout:10000});
  const timer=setTimeout(()=>resolveReceipt({errors:['test_timeout']}),20000);
  try {return await done;} finally {clearTimeout(timer);}
}

for(const mask of ['00000','00100','10100']) {
  test('Actual shipped native probe executes 55 workflows for '+mask,async()=>{
    const q=await execute(mask);
    assert.deepEqual(q.errors,[]);
    assert.equal(q.config.optimization_mask,mask);
    assert.equal(q.sample_stats['16'].full_transaction_ms.length,55);
    assert.ok(Object.values(q.checks).every(Boolean));
    assert.ok(Object.values(q.sample_stats['16'].workflow_sample_counts).every(n=>n===5));
  });
}
test('Actual DETAILED entrypoint emits measured inclusive costs and conserved top-level spans',async()=>{
  const q=await execute('10100','DETAILED');
  assert.deepEqual(q.errors,[]);
  const rows=q.sample_stats['16'].detailed_transactions;
  assert.equal(rows.length,55);
  for(const row of rows){
    assert.ok(row.inclusive_costs.checksum.calls>0);
    assert.ok(row.inclusive_costs.native_write.calls>0);
    const residual=row.full_transaction_ms-Object.values(row.top_level_phases).reduce((a,b)=>a+b,0);
    assert.ok(Math.abs(residual-row.signed_residual_ms)<.04);
  }
  assert.equal(q.diagnostic_calibration.bursts.length,4);
});
test('Actual SMOKE is five samples and does not claim all workflows/ticket negatives',async()=>{
  const q=await execute('00000','MINIMAL','SMOKE',5);
  assert.deepEqual(q.errors,[]);
  assert.equal(q.sample_stats['16'].sample_count,5);
  assert.equal(q.checks.all_workflows_executed,false);
  assert.equal(q.checks.ticket_negative_acceptance_verified,false);
});
test('Actual probe rejects unsafe mask and MAIN truncation',async()=>{
  for(const [mask,limit] of [['11101',55],['00000',5]]){
    const q=await execute(mask,'MINIMAL','MAIN',limit);
    assert.ok(q.errors.length>0);
    assert.equal(Object.keys(q.sample_stats).length,0);
  }
});
test('Actual focused A+C probe preserves all 55 workflows and emits explicit candidate identity',async()=>{
  const q=await execute('10100','DETAILED','MAIN',55,true);
  assert.deepEqual(q.errors,[]);
  assert.equal(q.config.focused_optimization,true);
  assert.ok(Object.values(q.checks).every(Boolean));
  assert.equal(q.sample_stats['16'].sample_count,55);
  for(const row of q.sample_stats['16'].detailed_transactions)assert.equal(row.inclusive_costs.aggregate_rebuild,undefined);
});
