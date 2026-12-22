import { describe,it } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyEngine } from '../../src/core/engine.js';
import { FinancialGateway,ROYAL_FREE_HOLD } from '../../src/core/financial_gateway.js';
import { MockStoragePort,MockInventoryPort,MockEscrowPort } from './mock_ports.js';

const MONDAY=Date.parse('2026-10-26T18:00:00Z');
function fixture(maxBalanceCoins=2000000000) {
  const storage=new MockStoragePort(),inventory=new MockInventoryPort(),escrow=new MockEscrowPort();
  const engine=new EconomyEngine(storage,escrow,inventory,{storageBackend:'cow',maxBalanceCoins});
  assert.equal(engine.initialize().ok,true);
  engine.getOrCreateAccount('payer','Payer');engine.getOrCreateAccount('winner','Winner');
  inventory.getOrCreateInventory('payer').diamonds=10;assert.equal(engine.deposit('payer',10).ok,true);
  return {engine,storage,inventory,escrow,gateway:new FinancialGateway(engine)};
}
describe('Shared financial gateway and replay-safe protected payments',()=>{
  it('commits account debit, protected hold, domain state and receipt under the existing COW root across restart',()=>{
    const f=fixture();const request={issuer:'payer',sequence:1,body:{kind:'stake',amount:25},now:MONDAY};
    const result=f.gateway.transact(request,draft=>{
      draft.debit('payer',25);draft.put('arena:1','ARENA_ESCROW',25,{state:'QUEUED'});return {reserved:25};
    });
    assert.deepEqual(result,{reserved:25});assert.equal(f.engine.getAccount('payer')!.coins,75);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    const gateway=new FinancialGateway(cold);let replayed=false;
    assert.deepEqual(gateway.transact({...request,now:MONDAY+1000},()=>{replayed=true;return {reserved:0};}),{reserved:25});
    assert.equal(replayed,false);assert.equal(cold.getAccount('payer')!.coins,75);
    assert.deepEqual(gateway.read('arena:1'),{state:'QUEUED'});assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('rejects identity reuse, skipped nonces, stale account revisions and unbacked drafts without applying them',()=>{
    const f=fixture();f.gateway.transact({issuer:'payer',sequence:1,body:{action:'first'},now:MONDAY},()=>({ok:true}));
    assert.throws(()=>f.gateway.transact({issuer:'payer',sequence:1,body:{action:'different'},now:MONDAY},()=>({ok:true})),/different arguments/);
    assert.throws(()=>f.gateway.transact({issuer:'payer',sequence:3,body:{},now:MONDAY},()=>({ok:true})),/sequence gap/);
    assert.throws(()=>f.gateway.transact({issuer:'payer',sequence:2,body:{},now:MONDAY},draft=>{draft.debit('payer',1,-1);return {ok:true};}),/Stale/);
    assert.throws(()=>f.gateway.transact({issuer:'payer',sequence:2,body:{},now:MONDAY},draft=>{draft.put('mint','ROYAL_TREASURY',1);return {ok:true};}),/Unbacked/);
    assert.equal(f.engine.getAccount('payer')!.coins,100);assert.equal(f.engine.getLedger().publicHolds.has('mint'),false);
    assert.equal(f.gateway.nextSequence('payer'),2);
  });
  it('bounded replay compaction rejects old requests rather than performing them again',()=>{
    const f=fixture();
    for(let sequence=1;sequence<=12;sequence++)f.gateway.transact({issuer:'payer',sequence,body:{sequence},now:MONDAY},()=>({sequence}));
    let called=false;
    assert.throws(()=>f.gateway.transact({issuer:'payer',sequence:1,body:{sequence:1},now:MONDAY},()=>{called=true;return {}; }),/retired/);
    assert.equal(called,false);assert.equal(f.gateway.nextSequence('payer'),13);
    const cursor=f.gateway.read<{receipts:unknown[]}>('service:cursor:payer')!;assert.equal(cursor.receipts.length,8);
  });
  it('protects cap-blocked/offline awards and retries only the remaining backed claim',()=>{
    const f=fixture(100);
    f.gateway.transact({issuer:'payer',sequence:1,body:{action:'fund'},now:MONDAY},draft=>{
      draft.debit('payer',100);draft.put('fund','ROYAL_TREASURY',100);return {ok:true};
    });
    f.inventory.getOrCreateInventory('winner').diamonds=9;assert.equal(f.engine.deposit('winner',9).ok,true);
    const pay=f.gateway.transact({issuer:'award',sequence:1,body:{winner:'winner'},now:MONDAY},draft=>draft.pay('fund','winner',20,'claim:win'));
    assert.equal(pay.pendingCoins,20);assert.equal(f.engine.getAccount('winner')!.coins,90);
    assert.deepEqual(f.gateway.retryClaims('winner',MONDAY+1),{paidCoins:10,pendingCoins:10});
    assert.equal(f.engine.getAccount('winner')!.coins,100);
    f.gateway.transact({issuer:'winner',sequence:1,body:{action:'spend'},now:MONDAY+2},draft=>{
      draft.debit('winner',10);draft.routeFee(10,'marketTax');return {ok:true};
    });
    assert.deepEqual(f.gateway.retryClaims('winner',MONDAY+3),{paidCoins:10,pendingCoins:0});
    assert.deepEqual(f.gateway.retryClaims('winner',MONDAY+4),{paidCoins:0,pendingCoins:0});
    assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('routes Monday fees to capped Daily/burn and Saturday fees entirely to the backed Treasury',()=>{
    const f=fixture();const saturday=Date.parse('2026-10-31T18:00:00Z');
    f.gateway.transact({issuer:'payer',sequence:1,body:{fee:20},now:saturday},draft=>{draft.debit('payer',20);draft.routeFee(20,'marketTax');return {ok:true};});
    assert.equal(f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,20);
    assert.equal(f.engine.getLedger().monetary.lotteryPotCoins,0);
    f.gateway.transact({issuer:'payer',sequence:2,body:{fee:80},now:MONDAY},draft=>{draft.debit('payer',80);draft.routeFee(80,'marketTax');return {ok:true};});
    assert.equal(f.engine.getLedger().monetary.lotteryPotCoins,80);assert.equal(f.engine.getDiagnostics().invariantHolds,true);
  });
  it('root failure never returns success and freezes subsequent requests; cold state never duplicates the debit',()=>{
    const f=fixture();const original=f.storage.saveShard.bind(f.storage);
    f.storage.saveShard=(key,value)=>{if(key==='econ_meta'&&JSON.parse(value).phase==='FINAL')throw new Error('publication lost');original(key,value);};
    assert.throws(()=>f.gateway.transact({issuer:'payer',sequence:1,body:{stake:25},now:MONDAY},draft=>{
      draft.debit('payer',25);draft.put('arena:1','ARENA_ESCROW',25);return {ok:true};
    }));
    assert.equal(f.engine.isFrozen(),true);
    assert.throws(()=>f.gateway.transact({issuer:'payer',sequence:1,body:{stake:25},now:MONDAY},()=>({ok:true})),/unavailable/);
    f.storage.saveShard=original;
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});const result=cold.initialize();
    if(result.ok)assert.equal(cold.getDiagnostics().invariantHolds,true);
    assert.ok(cold.getAccount('payer')===null||[75,100].includes(cold.getAccount('payer')!.coins));
  });
  it('Royal native deposit removes real diamonds once and never credits the operator personal balance',()=>{
    const f=fixture();f.inventory.getOrCreateInventory('payer').diamonds=20;
    const coins=f.engine.getAccount('payer')!.coins;
    const result=f.engine.depositRoyalDiamonds('payer',20,1);assert.equal(result.ok,true,JSON.stringify(result));
    assert.equal(f.inventory.getOrCreateInventory('payer').diamonds,0);assert.equal(f.engine.getAccount('payer')!.coins,coins);
    assert.equal(f.engine.getLedger().publicHolds.get(ROYAL_FREE_HOLD)!.coins,200);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});assert.equal(cold.initialize().ok,true);
    assert.equal(cold.depositRoyalDiamonds('payer',20,1).ok,false);assert.equal(cold.getDiagnostics().invariantHolds,true);
  });
  it('rechecks readiness before replay after a coordinator that cannot certify its in-memory work',()=>{
    const f=fixture();
    const request={issuer:'payer',sequence:1,body:{op:'original'},now:MONDAY};
    f.gateway.transact(request,()=>({ok:true}));
    const account=f.engine.getAccount('payer')!;
    const uninstall=f.engine.installFinancialCoordinator({
      beforeEntry:()=>{
        assert.equal(f.gateway.ready,true);
        account.coins++;
      },
      beforeCommit:()=>{},
    });
    try {
      assert.throws(()=>f.gateway.transact(request,()=>{throw Error('replay must not execute');}),/unavailable/);
    } finally {
      account.coins--;
      uninstall();
    }
    assert.equal(f.gateway.ready,true);
  });

  it('eliminates duplicate entry readiness inside transact while preserving direct drift, in-transition fault, cold-load and SETTLED hold checks',()=>{
    const f=fixture();
    let diagCalls=0;
    const origDiag=f.engine.getDiagnostics.bind(f.engine);
    f.engine.getDiagnostics=()=>{diagCalls++;return origDiag();};

    let coordinatorReadyReads=0;
    let commitInsideEntry=false;
    const uninstall=f.engine.installFinancialCoordinator({
      beforeEntry:()=>{
        coordinatorReadyReads++;
        if(!f.gateway.ready)return;
        if(commitInsideEntry){
          commitInsideEntry=false;
          f.engine.getOrCreateAccount('extra','Extra');
        }
        return true;
      },
      beforeCommit:()=>{}
    });
    try{
      // 1. Normal transact with coordinator: entry check (1) + pre-commit check (1) = 2 (down from 3).
      diagCalls=0;
      const r1=f.gateway.transact({issuer:'payer',sequence:1,body:{op:'ok'},now:MONDAY},draft=>{
        draft.debit('payer',10);draft.put('hold:1','ARENA_ESCROW',10,{step:1});return {ok:true};
      });
      assert.deepEqual(r1,{ok:true});
      assert.equal(coordinatorReadyReads,1);
      assert.equal(diagCalls,2);

      // 2. Same-sequence replay: entry check only = 1 (down from 2).
      diagCalls=0;
      const r1Replay=f.gateway.transact({issuer:'payer',sequence:1,body:{op:'ok'},now:MONDAY+1},()=>{throw Error('must not execute');});
      assert.deepEqual(r1Replay,{ok:true});
      assert.equal(diagCalls,1);

      // 3. Nested commit inside beforeEntry invalidates captured entry readiness -> re-evaluates ready fresh (3 calls).
      commitInsideEntry=true;
      diagCalls=0;
      const r2=f.gateway.transact({issuer:'payer',sequence:2,body:{op:'settle_hold'},now:MONDAY+2},draft=>{
        draft.pay('hold:1','payer',10,'claim:r2');
        draft.put('hold:1','ARENA_ESCROW',0,{step:2},undefined,'SETTLED');
        return {settled:true};
      });
      assert.deepEqual(r2,{settled:true});
      assert.equal(diagCalls,3);
      assert.equal(f.engine.getLedger().publicHolds.get('hold:1')!.status,'SETTLED');

      // 4. Settled hold cannot be reopened and cannot hold coins.
      assert.throws(()=>f.gateway.transact({issuer:'payer',sequence:3,body:{op:'reopen'},now:MONDAY+3},draft=>{
        draft.put('hold:1','ARENA_ESCROW',0,{step:3});return {reopened:true};
      }),/Settled hold/);
      assert.throws(()=>f.gateway.transact({issuer:'payer',sequence:3,body:{op:'nonzero_settled'},now:MONDAY+3},draft=>{
        draft.put('hold:2','ARENA_ESCROW',5,undefined,undefined,'SETTLED');return {bad:true};
      }),/Settled hold/);

      // 5. Direct in-memory ledger drift without generation bump is immediately caught by ready and pre-commit check.
      const acc=f.engine.getAccount('payer')!;
      acc.coins+=1;
      assert.equal(f.gateway.ready,false);
      assert.throws(()=>f.gateway.transact({issuer:'payer',sequence:3,body:{op:'drift'},now:MONDAY+3},()=>({ok:true})),/unavailable/);
      acc.coins-=1;
      assert.equal(f.gateway.ready,true);

      // 6. Drift introduced during transition(draft) callback is caught by pre-commit ready check before commit.
      assert.throws(()=>f.gateway.transact({issuer:'payer',sequence:3,body:{op:'mid_tx_drift'},now:MONDAY+3},()=>{
        acc.coins+=1;return {ok:true};
      }),/generation changed|unavailable/);
      acc.coins-=1;
      assert.equal(f.engine.getDiagnostics().invariantHolds,true);
    }finally{
      uninstall();
    }
  });
});
