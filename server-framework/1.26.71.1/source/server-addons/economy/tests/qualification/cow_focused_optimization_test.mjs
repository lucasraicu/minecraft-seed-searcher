import test from 'node:test';
import assert from 'node:assert/strict';
import { FOCUSED_OPTIMIZATIONS } from '../../tools/qualification/cow/profiling.mjs';
import { utf8ByteLength, computeChecksum, setOptimizationMask } from '../../tools/qualification/cow/constants.mjs';
import { segmentRecord, reassembleSegmentedRecord, clearRecordChecksumCache } from '../../tools/qualification/cow/segmentation.mjs';
import { MonotonicKeyAllocator } from '../../tools/qualification/cow/keys.mjs';
import { StorageGateway } from '../../tools/qualification/cow/gateway.mjs';

function storage(){const map=new Map();return {map,loadShard:k=>map.get(k)??null,saveShard:(k,v)=>map.set(k,v),deleteShard:k=>map.delete(k),listShardKeys:p=>[...map.keys()].filter(k=>k.startsWith(p))};}
test('Focused byte counting matches UTF8 oracle on ASCII, BMP, escapes and lone/pair surrogates',()=>{
  try {
    for(const value of ['', '\0abc\n', 'x'.repeat(100000),'é中😀','\ud800','\udc00','a\ud800b','"\\\u0001'.repeat(2000)]){
      FOCUSED_OPTIMIZATIONS.enabled=false;const base=utf8ByteLength(value);
      FOCUSED_OPTIMIZATIONS.enabled=true;assert.equal(utf8ByteLength(value),base);
      assert.equal(utf8ByteLength(value),Buffer.byteLength(value));
    }
  }finally{FOCUSED_OPTIMIZATIONS.enabled=false;}
});

test('Focused segment changes preserve exact pages, keys and checksums under shifts/count changes/Unicode/cache reset',()=>{
  const records=[{items:Array.from({length:162},(_,i)=>({slot:i,name:'diamond',lore:'abc'.repeat(20)})),status:'OPEN'},
    {items:Array.from({length:162},(_,i)=>({slot:i,name:'diamond',lore:'abc'.repeat(20)})),status:'RESTOCKED'}];
  records.push({...records[1],prefix:'前😀'.repeat(600)});
  records.push({items:[...records[1].items.slice(1),{slot:162,name:'a"\\'.repeat(800),lore:'\ud800中'}],status:'X'});
  records.push({items:records[1].items.slice(0,20),status:'SMALLER'});
  records.push(records[0]);
  function execute(enabled){
    FOCUSED_OPTIMIZATIONS.enabled=enabled;setOptimizationMask('10100');
    const port=storage(),allocator=new MonotonicKeyAllocator(100),results=[];
    let descriptor=null;
    for(let index=0;index<records.length;index++){
      if(index===4)clearRecordChecksumCache(allocator);
      const result=segmentRecord('record',records[index],index+1,allocator,descriptor,port);
      for(const page of result.segmentPages){assert.ok(page.byteLength<=4096);assert.equal(page.checksum,computeChecksum(page.raw));port.saveShard(page.key,page.raw);}
      descriptor=result.descriptor;assert.deepEqual(reassembleSegmentedRecord(descriptor,port),records[index]);
      results.push(result);
    }
    return results;
  }
  try{assert.deepEqual(execute(true),execute(false));}finally{FOCUSED_OPTIMIZATIONS.enabled=false;}
});

test('Focused E-off removes unused aggregate cache while full scanner still rejects offsetting negative escrow',async()=>{
  try{
    FOCUSED_OPTIMIZATIONS.enabled=true;setOptimizationMask('10100');
    const port=storage(),g=new StorageGateway(port);
    await g.initFreshChunked(1,{econ_acc:[{accountId:'a',coins:1000,pendingCoins:0}],econ_job:[{jobId:'j',status:'OPEN',jobSlots:[{status:'FUNDED',escrowCoins:10}]}]}, {reserveDiamonds:101,jobHeldCoins:10});
    assert.equal(g.verifiedAggregates,null);g.assertConservation();
    g.beginTransactionDraft(2,3);g.stageRecord('econ_job','j',{jobId:'j',status:'OPEN',jobSlots:[{status:'FUNDED',escrowCoins:-5},{status:'FUNDED',escrowCoins:15}]});
    assert.throws(()=>g.assertConservation(),/Invalid escrowCoins/);
    // A later E-on switch must fall back to the full validator, not stale aggregates.
    setOptimizationMask('10101');assert.throws(()=>g.assertConservation(),/Invalid escrowCoins/);
  }finally{FOCUSED_OPTIMIZATIONS.enabled=false;setOptimizationMask('00000');}
});

test('Focused two-commit balances survive cold recovery with identical canonical storage to control',async()=>{
  async function execute(enabled){
    FOCUSED_OPTIMIZATIONS.enabled=enabled;setOptimizationMask('10100');
    const port=storage(),g=new StorageGateway(port);
    await g.initFreshChunked(1,{econ_acc:[{accountId:'a',coins:1000,pendingCoins:0}]},{reserveDiamonds:100});
    g.beginTransactionDraft(2,3);g.stageIntentRecord('econ_op','op',{opId:'op',status:'INTENT'});g.commitIntent();
    g.stageRecord('econ_acc','a',{accountId:'a',coins:990,pendingCoins:10});g.commitFinal();g.assertConservation();
    const cold=new StorageGateway(port);cold.recover();assert.equal(cold.getAccount('a').pendingCoins,10);cold.assertConservation();
    return [...port.map.entries()];
  }
  const original=Date.now;Date.now=()=>123456789;
  try{assert.deepEqual(await execute(true),await execute(false));}finally{Date.now=original;FOCUSED_OPTIMIZATIONS.enabled=false;}
});
