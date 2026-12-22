import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FinancialGateway, ROYAL_FREE_HOLD } from '../../src/core/financial_gateway.js';
import { EconomyEngine } from '../../src/core/engine.js';
import { MockEscrowPort, MockInventoryPort, MockStoragePort, type MockItemStack } from './mock_ports.js';

function fixture() {
  const storage = new MockStoragePort(), escrow = new MockEscrowPort(), inventory = new MockInventoryPort();
  const engine = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'cow' });
  assert.equal(engine.initialize().ok, true);
  return { storage, escrow, inventory, engine };
}

describe('Selected COW engine development integration', () => {
  it('free card activation is idempotent, durable and assigns no stall/storage', () => {
    const f = fixture();f.engine.getOrCreateAccount('newcomer', 'Newcomer');
    assert.equal(f.engine.activateBankCard('newcomer').ok, true);
    const generation = f.engine.getLedger().generation;
    assert.equal(f.engine.activateBankCard('newcomer').ok, true);
    assert.equal(f.engine.getLedger().generation, generation);
    assert.equal(f.engine.getAccount('newcomer')?.coins, 0);
    assert.equal(f.engine.getLedger().stalls.size, 0);
    const cold = new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
    assert.equal(cold.initialize().ok, true);
    assert.equal(cold.getAccount('newcomer')?.bankCardActivated, true);
    assert.equal(cold.getLedger().stalls.size, 0);
  });
  it('uses two actual metadata publications for a financial operation and reloads mutable balances', t => {
    t.mock.method(Date,'now',()=>Date.UTC(2026,10,30,14)); // Regular draw funding day.
    const f = fixture();
    f.engine.getOrCreateAccount('miner', 'Miner');
    const phases: string[] = [];
    const save = f.storage.saveShard.bind(f.storage);
    f.storage.saveShard = (key, raw) => { if (key === 'econ_meta') phases.push(JSON.parse(raw).phase); save(key, raw); };
    f.inventory.getOrCreateInventory('miner').diamonds = 5;
    const result = f.engine.deposit('miner', 5);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(phases, ['INTENT', 'FINAL']);
    assert.equal(f.inventory.getOrCreateInventory('miner').diamonds, 0);
    const cold = new EconomyEngine<MockItemStack>(f.storage, f.escrow, f.inventory, { storageBackend: 'cow' });
    const restarted = cold.initialize();
    assert.equal(restarted.ok, true, JSON.stringify(restarted));
    assert.equal(cold.getAccount('miner')?.coins, 50);
    assert.equal(cold.withdrawDiamonds('miner', 2).ok, true);
    assert.equal(cold.getAccount('miner')?.coins, 28);
    assert.equal(cold.getLedger().monetary.lotteryPotCoins, 2);
    assert.equal(cold.getDiagnostics().invariantHolds, true);
  });

  it('migrates validated schema2 balances and preserves legacy metadata without erasing old shards', () => {
    const storage = new MockStoragePort(), escrow = new MockEscrowPort(), inventory = new MockInventoryPort();
    const old = new EconomyEngine<MockItemStack>(storage, escrow, inventory);
    assert.equal(old.initialize().ok, true);
    inventory.getOrCreateInventory('legacy').diamonds = 4;
    assert.equal(old.deposit('legacy', 4).ok, true);
    const oldMeta = storage.loadShard('econ_meta');
    const oldKeys = storage.listShardKeys('econ_acc_');
    const next = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'cow' });
    assert.equal(next.initialize().ok, true);
    assert.equal(next.getAccount('legacy')?.coins, 40);
    assert.equal(storage.loadShard('econ_migration_legacy_meta'), oldMeta);
    for (const key of oldKeys) assert.notEqual(storage.loadShard(key), null);
    assert.equal(JSON.parse(storage.loadShard('econ_meta')!).schemaVersion, 3);
    const cold = new EconomyEngine<MockItemStack>(storage, escrow, inventory, { storageBackend: 'cow' });
    assert.equal(cold.initialize().ok, true);
    assert.equal(cold.getAccount('legacy')?.coins, 40);
  });

  it('fences intent publication failure before removing diamonds', () => {
    const f = fixture();f.engine.getOrCreateAccount('miner', 'Miner');
    f.inventory.getOrCreateInventory('miner').diamonds = 3;
    const save = f.storage.saveShard.bind(f.storage);
    f.storage.saveShard = (key, raw) => { if (key === 'econ_meta') throw new Error('intent unavailable'); save(key, raw); };
    assert.equal(f.engine.deposit('miner', 3).ok, false);
    assert.equal(f.inventory.getOrCreateInventory('miner').diamonds, 3);
    assert.equal(f.engine.isFrozen(), true);
  });

  it('restart after final publication failure retains intent fencing instead of inventing a refund', () => {
    const f = fixture();f.engine.getOrCreateAccount('miner', 'Miner');
    f.inventory.getOrCreateInventory('miner').diamonds = 3;
    const save = f.storage.saveShard.bind(f.storage);
    f.storage.saveShard = (key, raw) => {
      if (key === 'econ_meta' && JSON.parse(raw).phase === 'FINAL') throw new Error('final unavailable');
      save(key, raw);
    };
    assert.equal(f.engine.deposit('miner', 3).ok, false);
    assert.equal(f.inventory.getOrCreateInventory('miner').diamonds, 0);
    f.storage.saveShard = save;
    const cold = new EconomyEngine<MockItemStack>(f.storage, f.escrow, f.inventory, { storageBackend: 'cow' });
    assert.equal(cold.initialize().ok, true);
    assert.equal(cold.getAccount('miner')?.coins, 0);
    assert.equal(cold.isAccountFenced('miner'), true);
    assert.equal(cold.deposit('miner', 1).ok, false);
  });

  it('rejects a corrupt legacy reserve without publishing COW metadata', () => {
    const storage = new MockStoragePort(), inventory = new MockInventoryPort(), escrow = new MockEscrowPort();
    const old = new EconomyEngine(storage, escrow, inventory);old.initialize();
    const raw = JSON.parse(storage.loadShard('econ_meta')!);raw.reserveDiamonds = 10;
    storage.saveShard('econ_meta', JSON.stringify(raw));
    const corrupt = storage.loadShard('econ_meta');
    const next = new EconomyEngine(storage, escrow, inventory, { storageBackend: 'cow' });
    assert.equal(next.initialize().ok, false);
    assert.equal(storage.loadShard('econ_meta'), corrupt);
    assert.equal(storage.loadShard('econ_migration_legacy_meta'), null);
  });

  it('child-page write loss fails before custody without advancing authoritative metadata', () => {
    const f = fixture();f.engine.getOrCreateAccount('miner', 'Miner');
    f.inventory.getOrCreateInventory('miner').diamonds = 2;
    const before = f.storage.loadShard('econ_meta');
    const save = f.storage.saveShard.bind(f.storage);
    f.storage.saveShard = (key, raw) => { if (key.startsWith('econ_p_')) return; save(key, raw); };
    assert.equal(f.engine.deposit('miner', 2).ok, false);
    assert.equal(f.inventory.getOrCreateInventory('miner').diamonds, 2);
    assert.equal(f.storage.loadShard('econ_meta'), before);
    assert.equal(f.engine.isFrozen(), true);
  });

  it('restart never trusts corrupted balances; verified previous intent stays account-fenced', () => {
    const f = fixture();f.engine.getOrCreateAccount('miner', 'Miner');
    f.inventory.getOrCreateInventory('miner').diamonds = 2;
    assert.equal(f.engine.deposit('miner', 2).ok, true);
    const meta = JSON.parse(f.storage.loadShard('econ_meta')!);
    const root = JSON.parse(f.storage.loadShard(meta.currentRootKey)!);
    const accountPage = root.categoryRoots.econ_acc.pageKey;
    f.storage.saveShard(accountPage, f.storage.loadShard(accountPage)!.replace('20', '30'));
    const cold = new EconomyEngine(f.storage, f.escrow, f.inventory, { storageBackend: 'cow' });
    const recovered = cold.initialize();
    if (recovered.ok) {
      // Recovery is allowed to fall back to a verified previous INTENT root.
      // Its uncertain inventory operation must remain fenced, not replayed/refunded.
      assert.equal(cold.isAccountFenced('miner'), true);
      assert.equal(cold.getAccount('miner')?.coins, 0);
      assert.ok(cold.getLedger().operations.some(op => op.status === 'QUARANTINED'));
      assert.equal(cold.deposit('miner', 1).ok, false);
    } else assert.equal(cold.getLedger().corrupted, true);
  });

  it('a stored COW root remains readable when a caller omits the backend option on restart', () => {
    const f = fixture();f.engine.getOrCreateAccount('miner', 'Miner');
    f.inventory.getOrCreateInventory('miner').diamonds = 2;
    assert.equal(f.engine.deposit('miner', 2).ok, true);
    const cold = new EconomyEngine(f.storage, f.escrow, f.inventory);
    assert.equal(cold.initialize().ok, true);
    assert.equal(cold.getAccount('miner')?.coins, 20);
    assert.equal(cold.withdrawDiamonds('miner', 1).ok, true);
    assert.equal(JSON.parse(f.storage.loadShard('econ_meta')!).schemaVersion, 3);
  });

  it('bounded garbage collection removes stale pages while retaining both committed roots across interleaved commits', () => {
    const f = fixture();f.engine.getOrCreateAccount('miner', 'Miner');
    f.inventory.getOrCreateInventory('miner').diamonds = 2;
    assert.equal(f.engine.deposit('miner', 2).ok, true);
    for (let i=0;i<12;i++) { f.engine.getAccount('miner')!.displayName=`Miner ${i}`;f.engine.commit(); }
    let swept=0;
    for(let i=0;i<100;i++) {
      if(i===5) { f.engine.getAccount('miner')!.displayName='Latest';f.engine.commit(); }
      const step=f.engine.collectStorageGarbage();assert.ok(step.swept<=20);swept+=step.swept;
      if(step.phase==='IDLE'&&i>5)break;
    }
    assert.ok(swept>0);
    const meta=JSON.parse(f.storage.loadShard('econ_meta')!);
    assert.notEqual(f.storage.loadShard(meta.currentRootKey),null);assert.notEqual(f.storage.loadShard(meta.previousRootKey),null);
    const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
    assert.equal(cold.initialize().ok,true);assert.equal(cold.getAccount('miner')?.coins,20);
    assert.equal(cold.getAccount('miner')?.displayName,'Latest');
  });
});


it('routes a Saturday withdrawal fee to the Treasury and restores the backed balances', t=>{
 t.mock.method(Date,'now',()=>Date.UTC(2026,10,21,14));
 const f=fixture();f.engine.getOrCreateAccount('miner','Miner');f.inventory.getOrCreateInventory('miner').diamonds=5;
 assert.equal(f.engine.deposit('miner',5).ok,true);
 assert.equal(f.engine.withdrawDiamonds('miner',2).ok,true);
 const cold=new EconomyEngine(f.storage,f.escrow,f.inventory,{storageBackend:'cow'});
 assert.equal(cold.initialize().ok,true);
 assert.equal(cold.getAccount('miner')?.coins,28);
 assert.equal(cold.getLedger().monetary.lotteryPotCoins,0);
 assert.equal(cold.getLedger().publicHolds.get(ROYAL_FREE_HOLD)?.coins,2);
 assert.equal(cold.getDiagnostics().invariantHolds,true);
});

describe('Save-tree depth repair and publication recovery', () => {
  it('reproduces historical 300-cursor workload past 365/367 failure boundary with exact cold payloads', () => {
    const NOW = Date.parse('2026-12-02T18:00:00Z');
    const storage = new MockStoragePort();
    const engine = new EconomyEngine<MockItemStack>(storage, new MockEscrowPort(), new MockInventoryPort(), { storageBackend: 'cow' });
    assert.equal(engine.initialize().ok, true);
    const gw = new FinancialGateway(engine);

    let t = 0;
    let rng = 7;
    const rand = () => (rng = (rng * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const accts = [...Array(20)].map(() => 'acct_' + Math.floor(rand() * 1e12).toString(16));
    const issuers = [
      'life', 'respawn_shield', 'reward_inbox', 'death', 'death_ack', 'claim',
      'arena_entry', 'arena_withdraw', 'arena_return', 'arena_spawn_ack',
      'arena_queue_cancel', 'teams', 'services', 'title_choice', 'columns_register',
    ];
    const pairs: string[] = [];
    for (const a of accts) for (const s of issuers) pairs.push(`${s}:${a}`);
    pairs.sort(() => rand() - 0.5);

    const snapshot = (target: EconomyEngine<MockItemStack>) =>
      JSON.stringify([...target.getLedger().publicHolds].sort(([a], [b]) => a.localeCompare(b)));

    for (const issuer of pairs) {
      gw.transact({ issuer, sequence: 1, body: { a: issuer }, now: NOW + (++t) }, () => ({ ok: true }));
    }
    assert.equal(engine.getLedger().publicHolds.size, 300);

    for (let m = 1; m <= 30; m++) {
      const id = 'arena_' + m;
      gw.transact({ issuer: `arena_admission:${id}`, sequence: 1, body: { id }, now: NOW + (++t) }, d => {
        d.put(`arena:match:${id}`, 'ARENA_ESCROW', 0, {
          matchId: id,
          participants: accts.slice(0, 2).map(p => ({ playerId: p, team: 'team_a', initialRating: 1000 })),
          state: 'SETTLED',
          settlement: { matchId: id, note: 'x'.repeat(600) },
        });
        return { ok: true };
      });
      if (m === 14) {
        // Exact original failure boundary: 365 acknowledged -> 367 in-memory holds
        assert.equal(engine.getLedger().publicHolds.size, 367);
        assert.equal(engine.isFrozen(), false);
        const snapAt367 = snapshot(engine);
        const coldAt367 = new EconomyEngine<MockItemStack>(storage, new MockEscrowPort(), new MockInventoryPort(), { storageBackend: 'cow' });
        assert.equal(coldAt367.initialize().ok, true);
        assert.equal(coldAt367.getLedger().publicHolds.size, 367);
        assert.equal(snapshot(coldAt367), snapAt367);
        assert.equal(coldAt367.getDiagnostics().invariantHolds, true);
      }
      for (const k of ['arena_transport', 'arena_phase', 'arena_result']) {
        gw.transact({ issuer: `${k}:${id}`, sequence: 1, body: { id }, now: NOW + (++t) }, () => ({ ok: true }));
      }
    }

    assert.equal(engine.getLedger().publicHolds.size, 450);
    assert.equal(engine.isFrozen(), false);
    const finalSnap = snapshot(engine);

    const coldFinal = new EconomyEngine<MockItemStack>(storage, new MockEscrowPort(), new MockInventoryPort(), { storageBackend: 'cow' });
    const init = coldFinal.initialize();
    assert.equal(init.ok, true);
    assert.equal(coldFinal.getLedger().publicHolds.size, 450);
    assert.equal(snapshot(coldFinal), finalSnap);
    assert.equal(coldFinal.getDiagnostics().invariantHolds, true);
  });

  it('recovers last good root on interrupted publication before econ_meta and supports idempotent replay on ambiguous committed readback', () => {
    const NOW = Date.parse('2026-12-02T18:00:00Z');
    const storage = new MockStoragePort();
    let engine = new EconomyEngine<MockItemStack>(storage, new MockEscrowPort(), new MockInventoryPort(), { storageBackend: 'cow' });
    assert.equal(engine.initialize().ok, true);
    let gw = new FinancialGateway(engine);

    const r1 = gw.transact(
      { issuer: 'arena_admission:m1', sequence: 1, body: { match: 'm1' }, now: NOW + 1 },
      d => { d.put('arena:match:m1', 'ARENA_ESCROW', 0, { step: 1 }); return { receipt: 'm1_ok' }; }
    );
    assert.deepEqual(r1, { receipt: 'm1_ok' });
    const metaAfter1 = storage.loadShard('econ_meta');

    // 1a. Interrupted publication during FINAL child page write (before FINAL econ_meta; INTENT points back to last FINAL root)
    const origSave = storage.saveShard.bind(storage);
    const origLoad = storage.loadShard.bind(storage);
    storage.saveShard = (k, v) => {
      if (k.startsWith('econ_p_')) throw new Error('CHILD_WRITE_INTERRUPTED');
      origSave(k, v);
    };
    assert.throws(() =>
      gw.transact(
        { issuer: 'arena_admission:m2', sequence: 1, body: { match: 'm2' }, now: NOW + 2 },
        d => { d.put('arena:match:m2', 'ARENA_ESCROW', 0, { step: 2 }); return { receipt: 'm2_ok' }; }
      )
    );
    assert.equal(engine.isFrozen(), true);
    const metaAfter1a = JSON.parse(storage.loadShard('econ_meta')!);
    assert.equal(metaAfter1a.phase, 'INTENT');
    assert.equal(metaAfter1a.previousRootKey, JSON.parse(metaAfter1!).currentRootKey);

    storage.saveShard = origSave;
    engine = new EconomyEngine<MockItemStack>(storage, new MockEscrowPort(), new MockInventoryPort(), { storageBackend: 'cow' });
    assert.equal(engine.initialize().ok, true);
    assert.equal(engine.getLedger().publicHolds.has('arena:match:m2'), false);
    gw = new FinancialGateway(engine);

    // Replaying req 2 after cold restart executes cleanly once
    const r2 = gw.transact(
      { issuer: 'arena_admission:m2', sequence: 1, body: { match: 'm2' }, now: NOW + 2 },
      d => { d.put('arena:match:m2', 'ARENA_ESCROW', 0, { step: 2 }); return { receipt: 'm2_ok' }; }
    );
    assert.deepEqual(r2, { receipt: 'm2_ok' });
    const metaAfter2 = storage.loadShard('econ_meta');

    // 1b. Interrupted publication during master root write (before econ_meta)
    storage.saveShard = (k, v) => {
      if (k.startsWith('econ_root_')) throw new Error('ROOT_WRITE_INTERRUPTED');
      origSave(k, v);
    };
    assert.throws(() =>
      gw.transact(
        { issuer: 'arena_admission:m3', sequence: 1, body: { match: 'm3' }, now: NOW + 3 },
        d => { d.put('arena:match:m3', 'ARENA_ESCROW', 0, { step: 3 }); return { receipt: 'm3_ok' }; }
      )
    );
    assert.equal(engine.isFrozen(), true);
    assert.equal(storage.loadShard('econ_meta'), metaAfter2);

    storage.saveShard = origSave;
    engine = new EconomyEngine<MockItemStack>(storage, new MockEscrowPort(), new MockInventoryPort(), { storageBackend: 'cow' });
    assert.equal(engine.initialize().ok, true);
    assert.equal(engine.getLedger().publicHolds.has('arena:match:m3'), false);
    gw = new FinancialGateway(engine);

    const r3 = gw.transact(
      { issuer: 'arena_admission:m3', sequence: 1, body: { match: 'm3' }, now: NOW + 3 },
      d => { d.put('arena:match:m3', 'ARENA_ESCROW', 0, { step: 3 }); return { receipt: 'm3_ok' }; }
    );
    assert.deepEqual(r3, { receipt: 'm3_ok' });

    // 1c. Ambiguous readback where FINAL econ_meta write did NOT land -> recovers last good holds and allows retry
    storage.saveShard = (k, v) => {
      if (k === 'econ_meta' && JSON.parse(v).phase === 'FINAL') {
        storage.loadShard = lk => {
          if (lk === 'econ_meta') throw new Error('AMBIGUOUS_READBACK_AFTER_DROPPED_META');
          return origLoad(lk);
        };
        return; // Write dropped without landing
      }
      origSave(k, v);
    };
    assert.throws(() =>
      gw.transact(
        { issuer: 'arena_admission:m4', sequence: 1, body: { match: 'm4' }, now: NOW + 4 },
        d => { d.put('arena:match:m4', 'ARENA_ESCROW', 0, { step: 4 }); return { receipt: 'm4_ok' }; }
      )
    );
    assert.equal(engine.isFrozen(), true);

    storage.saveShard = origSave;
    storage.loadShard = origLoad;
    engine = new EconomyEngine<MockItemStack>(storage, new MockEscrowPort(), new MockInventoryPort(), { storageBackend: 'cow' });
    assert.equal(engine.initialize().ok, true);
    assert.equal(engine.getLedger().publicHolds.has('arena:match:m4'), false);
    gw = new FinancialGateway(engine);
    assert.equal(gw.nextSequence('arena_admission:m4'), 1);

    const r4 = gw.transact(
      { issuer: 'arena_admission:m4', sequence: 1, body: { match: 'm4' }, now: NOW + 4 },
      d => { d.put('arena:match:m4', 'ARENA_ESCROW', 0, { step: 4 }); return { receipt: 'm4_ok' }; }
    );
    assert.deepEqual(r4, { receipt: 'm4_ok' });

    // 2. Ambiguous readback AFTER FINAL econ_meta write DID land -> fences engine, cold restart recovers committed root & idempotent replay returns ack
    storage.saveShard = (k, v) => {
      origSave(k, v);
      if (k === 'econ_meta' && JSON.parse(v).phase === 'FINAL') {
        storage.loadShard = lk => {
          if (lk === 'econ_meta') throw new Error('AMBIGUOUS_READBACK_AFTER_COMMITTED_META');
          return origLoad(lk);
        };
      }
    };
    const req5 = { issuer: 'arena_admission:m5', sequence: 1, body: { match: 'm5' }, now: NOW + 5 };
    assert.throws(() =>
      gw.transact(req5, d => { d.put('arena:match:m5', 'ARENA_ESCROW', 0, { step: 5 }); return { receipt: 'm5_ok' }; })
    );
    assert.equal(engine.isFrozen(), true);

    storage.saveShard = origSave;
    storage.loadShard = origLoad;
    const cold = new EconomyEngine<MockItemStack>(storage, new MockEscrowPort(), new MockInventoryPort(), { storageBackend: 'cow' });
    assert.equal(cold.initialize().ok, true);
    assert.equal(cold.getLedger().publicHolds.has('arena:match:m5'), true);
    assert.equal(cold.getDiagnostics().invariantHolds, true);

    const coldGw = new FinancialGateway(cold);
    assert.equal(coldGw.nextSequence('arena_admission:m5'), 2);
    // Replay of committed req5 returns stored acknowledgement idempotently without re-running transition
    let transitionReexecuted = false;
    const replay5 = coldGw.transact(req5, () => { transitionReexecuted = true; return { receipt: 'wrong' }; });
    assert.equal(transitionReexecuted, false);
    assert.deepEqual(replay5, { receipt: 'm5_ok' });
    // Reusing same sequence with altered body fails closed
    assert.throws(
      () => coldGw.transact({ ...req5, body: { match: 'tampered' } }, () => ({ receipt: 'wrong' })),
      /Request identity reused with different arguments/
    );

    // 3. Interrupted publication during FINAL master root write (after INTENT landed, before FINAL econ_meta)
    storage.saveShard = (k, v) => {
      if (k.startsWith('econ_root_') && JSON.parse(v).phase === 'FINAL') {
        throw new Error('FINAL_ROOT_WRITE_INTERRUPTED');
      }
      origSave(k, v);
    };
    const req6 = { issuer: 'arena_admission:m6', sequence: 1, body: { match: 'm6' }, now: NOW + 6 };
    assert.throws(() =>
      coldGw.transact(req6, d => { d.put('arena:match:m6', 'ARENA_ESCROW', 0, { step: 6 }); return { receipt: 'm6_ok' }; })
    );
    assert.equal(cold.isFrozen(), true);
    storage.saveShard = origSave;

    const cold6 = new EconomyEngine<MockItemStack>(storage, new MockEscrowPort(), new MockInventoryPort(), { storageBackend: 'cow' });
    assert.equal(cold6.initialize().ok, true);
    assert.equal(cold6.getLedger().publicHolds.has('arena:match:m6'), false);
    assert.equal(cold6.getLedger().publicHolds.has('arena:match:m5'), true);
    const gw6 = new FinancialGateway(cold6);
    assert.deepEqual(
      gw6.transact(req6, d => { d.put('arena:match:m6', 'ARENA_ESCROW', 0, { step: 6 }); return { receipt: 'm6_ok' }; }),
      { receipt: 'm6_ok' }
    );

    // 4. Ambiguous readback on INTENT econ_meta write -> fences live engine, cold restart recovers last good holds and retries cleanly
    storage.saveShard = (k, v) => {
      origSave(k, v);
      if (k === 'econ_meta' && JSON.parse(v).phase === 'INTENT') {
        storage.loadShard = lk => {
          if (lk === 'econ_meta') throw new Error('INTENT_META_READBACK_TIMEOUT');
          return origLoad(lk);
        };
      }
    };
    const req7 = { issuer: 'arena_admission:m7', sequence: 1, body: { match: 'm7' }, now: NOW + 7 };
    assert.throws(() =>
      gw6.transact(req7, d => { d.put('arena:match:m7', 'ARENA_ESCROW', 0, { step: 7 }); return { receipt: 'm7_ok' }; })
    );
    assert.equal(cold6.isFrozen(), true);
    storage.saveShard = origSave;
    storage.loadShard = origLoad;

    const cold7 = new EconomyEngine<MockItemStack>(storage, new MockEscrowPort(), new MockInventoryPort(), { storageBackend: 'cow' });
    assert.equal(cold7.initialize().ok, true);
    assert.equal(cold7.getLedger().publicHolds.has('arena:match:m7'), false);
    assert.equal(cold7.getLedger().publicHolds.has('arena:match:m6'), true);
    const gw7 = new FinancialGateway(cold7);
    assert.deepEqual(
      gw7.transact(req7, d => { d.put('arena:match:m7', 'ARENA_ESCROW', 0, { step: 7 }); return { receipt: 'm7_ok' }; }),
      { receipt: 'm7_ok' }
    );
    assert.equal(cold7.getLedger().publicHolds.has('arena:match:m7'), true);
  });
});
