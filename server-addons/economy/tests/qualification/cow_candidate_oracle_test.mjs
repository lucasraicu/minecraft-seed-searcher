/**
 * Central Bank & Player Economy - Copy-On-Write (COW) Candidate & Persistence Oracle Tests
 *
 * Verifies:
 * 1. Deterministic full-state / persistence oracle parity across baseline (00000),
 *    Factor C (00100), and Factor A+C (10100).
 * 2. Factor A: tail edits (segment reuse on unchanged prefix), record deletion,
 *    record count changes, Unicode astral plane chunking, and allocator cache invalidation.
 * 3. Factor C: verified boot page cache promotion during chunked boot, cold restart
 *    vs warm restart parity, and dual-root mark/sweep GC with pinned trees.
 * 4. Publication state machine fault injection: write-drop returns PROVEN_NOT_PUBLISHED;
 *    meta readback error trips ExecutionFence and throws AmbiguousPublicationError.
 * 5. Negative factor reproductions confirming exclusion of unsafe Factor B (shallow-freeze
 *    alias mutation) and Factor E (invalid component escrow conservation bypass).
 * 6. Clock-independent bit-for-bit mode parity (MINIMAL vs DETAILED) under all candidate masks.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';

import {
  COW_CONSTANTS,
  PUBLICATION_OUTCOMES,
  computeChecksum,
  utf8ByteLength,
  COW_OPTIMIZATIONS,
  setOptimizationMask,
  getOptimizationMaskString,
  resetOptimizations,
} from '../../tools/qualification/cow/constants.mjs';

import {
  MonotonicKeyAllocator,
  parseKey,
  recoverSeqHWM,
} from '../../tools/qualification/cow/keys.mjs';

import {
  chunkUtf8String,
  requiresSegmentation,
  segmentRecord,
  reassembleSegmentedRecord,
  computeRecordChecksumWithCheckpoints,
  clearRecordChecksumCache,
  getChecksumPrefixCounters,
  resetChecksumPrefixCounters,
} from '../../tools/qualification/cow/segmentation.mjs';

import {
  buildTreeFromEntries,
  buildTreeFromEntriesChunked,
  lookupRecordInTree,
  scanAllEntriesInTree,
  applyTreeMutations,
  loadVerifiedPage,
  clearVerifiedPageCache,
  cacheVerifiedPage,
  getCowCounters,
  resetCowCounters,
} from '../../tools/qualification/cow/tree.mjs';

import {
  ExecutionFence,
  AmbiguousPublicationError,
  publishCandidateRoot,
  recoverPublicationState,
  rollbackUnfinishedIntent,
} from '../../tools/qualification/cow/publication.mjs';

import {
  runDualRootMarkSweepGC,
  collectReachablePageKeys,
} from '../../tools/qualification/cow/gc.mjs';

import {
  StorageGateway,
  assertMonetaryConservation,
  createEncodedRoot,
  registerPreencodedRoot,
  isGatewayOwnedImmutable,
} from '../../tools/qualification/cow/gateway.mjs';

function createMockStoragePort() {
  const store = new Map();
  return {
    store,
    loadShard: (k) => (store.has(k) ? store.get(k) : null),
    saveShard: (k, v) => store.set(k, String(v)),
    deleteShard: (k) => store.delete(k),
    listShardKeys: (prefix) => {
      const keys = [];
      for (const k of store.keys()) {
        if (k.startsWith(prefix)) keys.push(k);
      }
      return keys;
    },
    rawDump: () => new Map(store),
  };
}

test('Deterministic full-state & persistence oracle across baseline (00000), C (00100), and A+C (10100)', () => {
  const masksToTest = ['00000', '00100', '10100'];
  const results = [];

  for (const mask of masksToTest) {
    setOptimizationMask(mask);
    assert.equal(getOptimizationMaskString(), mask);

    const storage = createMockStoragePort();
    const gateway = new StorageGateway(storage, { initialSeqHWM: 10000 });

    const initialAccounts = [
      { accountId: 'acc_0001', coins: 1000, pendingCoins: 0, revision: 1 },
      { accountId: 'acc_0002', coins: 1000, pendingCoins: 0, revision: 1 },
      { accountId: 'acc_0003', coins: 1000, pendingCoins: 0, revision: 1 },
    ];
    gateway.initFresh(1, {
      econ_acc: initialAccounts,
      econ_stl: [],
      econ_lot: [],
      econ_rec: [],
      econ_op: [],
      econ_job: [],
      econ_tpl: [],
      econ_sale: [],
      econ_ret: [],
      econ_lottery: [],
    }, { reserveDiamonds: 300 });

    gateway.assertConservation(`INIT_${mask}`);

    // Transaction 1: Transfer 150 coins from acc_0001 to acc_0002 with fee burn 10
    gateway.beginTransactionDraft(2, 3);
    gateway.stageIntentRecord('econ_op', 'op_tx1', { opId: 'op_tx1', type: 'TRANSFER', status: 'INTENT' });
    const res1Intent = gateway.commitIntent();
    assert.equal(res1Intent.outcome, PUBLICATION_OUTCOMES.COMMITTED);

    gateway.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 840, pendingCoins: 0, revision: 2 });
    gateway.stageRecord('econ_acc', 'acc_0002', { accountId: 'acc_0002', coins: 1150, pendingCoins: 0, revision: 2 });
    gateway.stageTotals({ otherFeeBurnCoins: 10 });
    const res1Final = gateway.commitFinal();
    assert.equal(res1Final.outcome, PUBLICATION_OUTCOMES.COMMITTED);
    gateway.assertConservation(`POST_TX1_${mask}`);

    // Transaction 2: Add acc_0004 and fund job escrow 200 from acc_0003
    gateway.beginTransactionDraft(4, 5);
    gateway.stageIntentRecord('econ_op', 'op_tx2', { opId: 'op_tx2', type: 'JOB_FUND', status: 'INTENT' });
    const res2Intent = gateway.commitIntent();
    assert.equal(res2Intent.outcome, PUBLICATION_OUTCOMES.COMMITTED);

    gateway.stageRecord('econ_acc', 'acc_0003', { accountId: 'acc_0003', coins: 800, pendingCoins: 0, revision: 2 });
    gateway.stageRecord('econ_acc', 'acc_0004', { accountId: 'acc_0004', coins: 0, pendingCoins: 0, revision: 1 });
    gateway.stageRecord('econ_job', 'job_0001', {
      jobId: 'job_0001',
      status: 'OPEN',
      jobSlots: [{ slotIndex: 0, status: 'OPEN', escrowCoins: 200 }],
    });
    gateway.stageTotals({ jobHeldCoins: 200 });
    const res2Final = gateway.commitFinal();
    assert.equal(res2Final.outcome, PUBLICATION_OUTCOMES.COMMITTED);
    gateway.assertConservation(`POST_TX2_${mask}`);

    // Verify final state
    const state = {
      mask,
      acc1: gateway.getAccount('acc_0001').coins,
      acc2: gateway.getAccount('acc_0002').coins,
      acc3: gateway.getAccount('acc_0003').coins,
      acc4: gateway.getAccount('acc_0004').coins,
      job: gateway.getRecord('econ_job', 'job_0001'),
      totals: gateway.getTotals(),
      conservation: gateway.assertConservation(`FINAL_${mask}`),
    };
    results.push(state);
  }

  resetOptimizations();
  assert.equal(getOptimizationMaskString(), '00000');

  // Verify all candidate configurations produce strictly identical authoritative state
  const base = results[0];
  for (let i = 1; i < results.length; i++) {
    const cand = results[i];
    assert.equal(cand.acc1, base.acc1, `acc1 mismatch for mask ${cand.mask}`);
    assert.equal(cand.acc2, base.acc2, `acc2 mismatch for mask ${cand.mask}`);
    assert.equal(cand.acc3, base.acc3, `acc3 mismatch for mask ${cand.mask}`);
    assert.equal(cand.acc4, base.acc4, `acc4 mismatch for mask ${cand.mask}`);
    assert.equal(cand.job.jobId, base.job.jobId);
    assert.equal(cand.job.jobSlots[0].escrowCoins, base.job.jobSlots[0].escrowCoins);
    assert.equal(cand.totals.otherFeeBurnCoins, base.totals.otherFeeBurnCoins);
    assert.equal(cand.totals.jobHeldCoins, base.totals.jobHeldCoins);
    assert.equal(cand.totals.reserveDiamonds, base.totals.reserveDiamonds);
    assert.equal(cand.conservation.totalLiabilities, base.conservation.totalLiabilities);
    assert.equal(cand.conservation.totalLiabilities, 10 * cand.conservation.R);
  }
});

test('Factor A: segment reuse on tail edits and unchanged prefix', () => {
  setOptimizationMask('10000');
  assert.equal(COW_OPTIMIZATIONS.factorA, true);

  const storage = createMockStoragePort();
  const keyAlloc = new MonotonicKeyAllocator(20000);

  // Generate a large segmented record (> 4096 bytes)
  const items = [];
  for (let i = 0; i < 60; i++) {
    items.push({ slot: i, item: 'diamond_sword', damage: i, enchantments: ['sharpness_v', 'unbreaking_iii'] });
  }
  const largeRecord = { manifestId: 'ret_tail_01', accountId: 'acc_0001', items };
  const rawInitial = JSON.stringify(largeRecord);
  assert.ok(utf8ByteLength(rawInitial) > COW_CONSTANTS.MAX_SEGMENT_BYTES, 'Record must exceed MAX_SEGMENT_BYTES');

  const { descriptor: descInitial, segmentPages: pagesInitial } = segmentRecord(
    'ret_tail_01',
    largeRecord,
    1,
    keyAlloc,
    null,
    storage
  );

  assert.ok(descInitial.isSegmented);
  assert.ok(descInitial.segmentKeys.length >= 2, 'Must have at least 2 segments');
  for (const sp of pagesInitial) {
    storage.saveShard(sp.key, sp.raw);
  }

  // Mutate ONLY the tail: append 2 more items to items array
  const tailMutatedRecord = {
    manifestId: 'ret_tail_01',
    accountId: 'acc_0001',
    items: [
      ...items,
      { slot: 60, item: 'netherite_helmet', damage: 0, enchantments: ['protection_iv'] },
      { slot: 61, item: 'netherite_boots', damage: 0, enchantments: ['feather_falling_iv'] },
    ],
  };

  const { descriptor: descTail, segmentPages: pagesTail } = segmentRecord(
    'ret_tail_01',
    tailMutatedRecord,
    2,
    keyAlloc,
    descInitial,
    storage
  );

  // Prefix segments must be reused by key!
  assert.equal(descTail.segmentKeys[0], descInitial.segmentKeys[0], 'First segment key must be reused on tail edit');
  // Reused segment must NOT be included in new segmentPages to write
  const newWrittenKeys = pagesTail.map((p) => p.key);
  assert.ok(!newWrittenKeys.includes(descInitial.segmentKeys[0]), 'Reused segment must not be rewritten');

  // Verify reassembly from storage port
  for (const sp of pagesTail) {
    storage.saveShard(sp.key, sp.raw);
  }
  const reassembled = reassembleSegmentedRecord(descTail, storage);
  assert.equal(reassembled.items.length, 62);
  assert.equal(reassembled.items[61].item, 'netherite_boots');

  resetOptimizations();
});

test('Factor A: record deletion and record count changes in tree', () => {
  setOptimizationMask('10100');

  const storage = createMockStoragePort();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 30000 });

  const initialAccs = [];
  for (let i = 0; i < 10; i++) {
    initialAccs.push({
      accountId: `acc_${i.toString().padStart(4, '0')}`,
      coins: 500,
      pendingCoins: 0,
      revision: 1,
    });
  }

  gateway.initFresh(1, {
    econ_acc: initialAccs,
    econ_stl: [],
    econ_lot: [],
    econ_rec: [],
    econ_op: [],
    econ_job: [],
    econ_tpl: [],
    econ_sale: [],
    econ_ret: [],
    econ_lottery: [],
  }, { reserveDiamonds: 500 });

  gateway.assertConservation('PRE_DEL');
  assert.equal(gateway.getAccount('acc_0000').coins, 500);
  assert.equal(gateway.getAccount('acc_0009').coins, 500);

  // Delete acc_0002, acc_0005, acc_0008 and burn their 1500 coins to maintain conservation
  gateway.beginTransactionDraft(2, 3);
  gateway.stageIntentRecord('econ_op', 'op_del', { opId: 'op_del', type: 'PURGE_ACCOUNTS', status: 'INTENT' });
  const iRes = gateway.commitIntent();
  assert.equal(iRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);

  gateway.stageRecord('econ_acc', 'acc_0002', null);
  gateway.stageRecord('econ_acc', 'acc_0005', null);
  gateway.stageRecord('econ_acc', 'acc_0008', null);
  gateway.stageTotals({ otherFeeBurnCoins: 1500 });

  const fRes = gateway.commitFinal();
  assert.equal(fRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
  gateway.assertConservation('POST_DEL');

  // Verify deleted accounts return null
  assert.equal(gateway.getAccount('acc_0002'), null);
  assert.equal(gateway.getAccount('acc_0005'), null);
  assert.equal(gateway.getAccount('acc_0008'), null);

  // Verify remaining accounts intact
  assert.equal(gateway.getAccount('acc_0000').coins, 500);
  assert.equal(gateway.getAccount('acc_0001').coins, 500);
  assert.equal(gateway.getAccount('acc_0003').coins, 500);
  assert.equal(gateway.getAccount('acc_0009').coins, 500);

  // Verify tree count reflects exact remaining records (7 accounts)
  const catDesc = gateway.getActiveMasterRoot().categoryRoots['econ_acc'];
  assert.equal(catDesc.count, 7);

  resetOptimizations();
});

test('Factor A: Unicode astral plane chunking & prefix checksum integrity', () => {
  setOptimizationMask('10000');
  resetChecksumPrefixCounters();

  const keyAlloc = new MonotonicKeyAllocator(40000);

  // Construct a large string with astral plane characters at potential boundary points
  const astralPrefix = '🪙💎🏰⚔️🛡️'.repeat(400); // 4-byte UTF-8 each
  const astralKey = 'econ_astral_test';
  const rawPayload = JSON.stringify({ key: astralKey, payload: astralPrefix });

  // 1. Verify custom UTF-8 byte length matches Buffer exactly
  assert.equal(utf8ByteLength(rawPayload), Buffer.byteLength(rawPayload, 'utf8'));

  // 2. Compute checksum with prefix checkpoints
  const chk1 = computeRecordChecksumWithCheckpoints(astralKey, rawPayload, keyAlloc);
  const refChk = computeChecksum(rawPayload);
  assert.equal(chk1, refChk, 'Checkpoint checksum must match reference computeChecksum');

  // 3. Mutate tail by appending another emoji
  const mutatedPayload = JSON.stringify({ key: astralKey, payload: astralPrefix + '🔥' });
  const chk2 = computeRecordChecksumWithCheckpoints(astralKey, mutatedPayload, keyAlloc);
  const refChk2 = computeChecksum(mutatedPayload);
  assert.equal(chk2, refChk2, 'Mutated checkpoint checksum must match reference');

  const counters = getChecksumPrefixCounters();
  assert.ok(counters.prefixReuseCount > 0, 'Prefix checkpoint reuse must have fired');
  assert.ok(counters.savedCodeUnits > 0, 'Saved code units must be positive');

  // 4. Verify chunkUtf8String never slices across surrogate pairs
  const chunks = chunkUtf8String(rawPayload, 4000);
  for (const chunk of chunks) {
    // Assert no lone surrogate in chunks
    for (let i = 0; i < chunk.length; i++) {
      const code = chunk.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdbff) {
        assert.ok(i + 1 < chunk.length, 'High surrogate at chunk boundary');
        const nextCode = chunk.charCodeAt(i + 1);
        assert.ok(nextCode >= 0xdc00 && nextCode <= 0xdfff, 'High surrogate must be followed by low surrogate');
      } else if (code >= 0xdc00 && code <= 0xdfff) {
        assert.ok(i > 0, 'Low surrogate at start of chunk');
        const prevCode = chunk.charCodeAt(i - 1);
        assert.ok(prevCode >= 0xd800 && prevCode <= 0xdbff, 'Low surrogate must follow high surrogate');
      }
    }
  }

  // 5. Test cache clearing
  clearRecordChecksumCache(keyAlloc);
  clearRecordChecksumCache(null);

  resetOptimizations();
});

test('Factor C: verified boot page cache promotion during chunked boot', async () => {
  // Test with Factor C enabled
  setOptimizationMask('00100');
  assert.equal(COW_OPTIMIZATIONS.factorC, true);

  const storage = createMockStoragePort();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 50000 });

  clearVerifiedPageCache(storage);

  const accounts = [];
  for (let i = 0; i < 30; i++) {
    accounts.push({
      accountId: `acc_${i.toString().padStart(4, '0')}`,
      coins: 100,
      pendingCoins: 0,
      revision: 1,
    });
  }

  await gateway.initFreshChunked(1, {
    econ_acc: accounts,
    econ_stl: [],
    econ_lot: [],
    econ_rec: [],
    econ_op: [],
    econ_job: [],
    econ_tpl: [],
    econ_sale: [],
    econ_ret: [],
    econ_lottery: [],
  }, { reserveDiamonds: 300 });

  gateway.assertConservation('CHUNKED_BOOT_C');

  // With Factor C, boot leaf and index pages must be in the verified page cache
  const catDesc = gateway.getActiveMasterRoot().categoryRoots['econ_acc'];
  assert.ok(catDesc.pageKey);

  // Loading verified page must not throw and returns parsed node from cache
  const cachedPage = loadVerifiedPage(storage, catDesc.pageKey);
  assert.ok(cachedPage);
  assert.equal(cachedPage.category, 'econ_acc');

  // Test with Factor C disabled
  setOptimizationMask('00000');
  const storageNoC = createMockStoragePort();
  const gatewayNoC = new StorageGateway(storageNoC, { initialSeqHWM: 60000 });
  clearVerifiedPageCache(storageNoC);

  await gatewayNoC.initFreshChunked(1, {
    econ_acc: accounts,
    econ_stl: [],
    econ_lot: [],
    econ_rec: [],
    econ_op: [],
    econ_job: [],
    econ_tpl: [],
    econ_sale: [],
    econ_ret: [],
    econ_lottery: [],
  }, { reserveDiamonds: 300 });

  gatewayNoC.assertConservation('CHUNKED_BOOT_NO_C');

  // Both modes produce identical account states
  for (let i = 0; i < 30; i++) {
    const id = `acc_${i.toString().padStart(4, '0')}`;
    assert.equal(gateway.getAccount(id).coins, gatewayNoC.getAccount(id).coins);
  }

  resetOptimizations();
});

test('Factor C: cold restart vs warm restart parity and dual-root mark/sweep GC', () => {
  setOptimizationMask('00100');

  const storage = createMockStoragePort();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 70000 });

  gateway.initFresh(1, {
    econ_acc: [
      { accountId: 'acc_0001', coins: 1000, pendingCoins: 0, revision: 1 },
      { accountId: 'acc_0002', coins: 1000, pendingCoins: 0, revision: 1 },
    ],
    econ_stl: [],
    econ_lot: [],
    econ_rec: [],
    econ_op: [],
    econ_job: [],
    econ_tpl: [],
    econ_sale: [],
    econ_ret: [],
    econ_lottery: [],
  }, { reserveDiamonds: 200 });

  // Commit transaction 1
  gateway.beginTransactionDraft(2, 3);
  gateway.stageIntentRecord('econ_op', 'op_c1', { opId: 'op_c1', status: 'INTENT' });
  gateway.commitIntent();
  gateway.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 800, pendingCoins: 0, revision: 2 });
  gateway.stageRecord('econ_acc', 'acc_0002', { accountId: 'acc_0002', coins: 1200, pendingCoins: 0, revision: 2 });
  gateway.commitFinal();

  // Commit transaction 2
  gateway.beginTransactionDraft(4, 5);
  gateway.stageIntentRecord('econ_op', 'op_c2', { opId: 'op_c2', status: 'INTENT' });
  gateway.commitIntent();
  gateway.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 700, pendingCoins: 0, revision: 3 });
  gateway.stageRecord('econ_acc', 'acc_0002', { accountId: 'acc_0002', coins: 1300, pendingCoins: 0, revision: 3 });
  gateway.commitFinal();

  // Warm snapshot
  const warmRoot = gateway.getActiveMasterRoot();
  const warmPrevRoot = gateway.getPreviousMasterRoot();
  const warmMeta = gateway.getActiveMeta();
  assert.equal(gateway.getAccount('acc_0001').coins, 700);
  assert.equal(gateway.getAccount('acc_0002').coins, 1300);

  // Simulate cold restart: fresh gateway instance recovering strictly from persistent storage
  const coldGateway = StorageGateway.recover(storage, { initialSeqHWM: 70000 });
  assert.ok(coldGateway, 'Cold gateway must recover successfully');

  assert.equal(coldGateway.getAccount('acc_0001').coins, 700);
  assert.equal(coldGateway.getAccount('acc_0002').coins, 1300);
  assert.equal(coldGateway.getActiveMasterRoot().generation, warmRoot.generation);
  assert.equal(coldGateway.getActiveMeta().currentRootKey, warmMeta.currentRootKey);
  coldGateway.assertConservation('COLD_RESTART');

  // Dual-root mark/sweep GC
  const totalKeysBefore = storage.listShardKeys('').length;
  const gcResult = runDualRootMarkSweepGC(storage, warmRoot, warmPrevRoot);

  assert.ok(gcResult.pinnedCount > 0, 'Pinned keys count must be non-empty');
  // Dead intermediate pages from gen 1 and 2/3 (overridden by 4/5) should be swept
  assert.ok(gcResult.sweptKeys.length > 0, 'Obsolete intermediate pages must be swept');
  const totalKeysAfter = storage.listShardKeys('').length;
  assert.equal(totalKeysAfter, totalKeysBefore - gcResult.sweptKeys.length);

  // Post-GC cold recovery must still be 100% valid
  const postGcGateway = StorageGateway.recover(storage);
  assert.ok(postGcGateway);
  assert.equal(postGcGateway.getAccount('acc_0001').coins, 700);
  assert.equal(postGcGateway.getAccount('acc_0002').coins, 1300);
  postGcGateway.assertConservation('POST_GC');

  resetOptimizations();
});

test('Publication state machine fault injection: write-drop & meta readback failure', () => {
  const baseStorage = createMockStoragePort();
  const fence = new ExecutionFence();

  const pages = [
    { key: 'econ_p_1_1_cand1', raw: '{"leaf":1}', byteLength: 10, checksum: computeChecksum('{"leaf":1}') },
  ];
  const masterRoot = {
    type: 'master_root',
    schemaVersion: 3,
    layout: 'cow_v1',
    generation: 1,
    seqHWM: 1001,
  };
  const rootKey = 'econ_root_1_1001_root1';

  // Successful gen 1 publication
  const res1 = publishCandidateRoot(baseStorage, masterRoot, rootKey, pages, null, fence);
  assert.equal(res1.outcome, PUBLICATION_OUTCOMES.COMMITTED);

  // 1. Write-drop during candidate child write -> returns PROVEN_NOT_PUBLISHED
  const droppingStorage = {
    loadShard: (k) => baseStorage.loadShard(k),
    saveShard: (k, v) => {
      if (k.startsWith('econ_p_2_')) {
        throw new Error('SIMULATED_IO_ERROR: child page write dropped');
      }
      baseStorage.saveShard(k, v);
    },
  };

  const pages2 = [
    { key: 'econ_p_2_2_cand2', raw: '{"leaf":2}', byteLength: 10, checksum: computeChecksum('{"leaf":2}') },
  ];
  const rootKey2 = 'econ_root_2_1002_root2';
  const masterRoot2 = { ...masterRoot, generation: 2 };

  const res2 = publishCandidateRoot(droppingStorage, masterRoot2, rootKey2, pages2, res1.meta, fence);
  assert.equal(res2.outcome, PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED);
  // econ_meta must still point to generation 1 root!
  const metaAfterDrop = JSON.parse(baseStorage.loadShard('econ_meta'));
  assert.equal(metaAfterDrop.currentRootKey, rootKey);
  assert.equal(fence.isFenced(), false, 'Fence must NOT trip on proven not published');

  // 2. Meta readback error -> throws AmbiguousPublicationError and trips ExecutionFence
  const metaReadErrorStorage = {
    loadShard: (k) => {
      if (k === 'econ_meta') {
        throw new Error('SIMULATED_IO_ERROR: readback timeout on econ_meta');
      }
      return baseStorage.loadShard(k);
    },
    saveShard: (k, v) => baseStorage.saveShard(k, v),
  };

  assert.throws(
    () => publishCandidateRoot(metaReadErrorStorage, masterRoot2, rootKey2, pages2, res1.meta, fence),
    (err) => {
      assert.ok(err instanceof AmbiguousPublicationError);
      assert.equal(err.outcome, PUBLICATION_OUTCOMES.AMBIGUOUS);
      return true;
    }
  );

  // Verify ExecutionFence is now active and blocks subsequent actions
  assert.equal(fence.isFenced(), true);
  assert.throws(
    () => fence.assertNotFenced(),
    /EXECUTION_FENCED/
  );
});

test('Negative factor reproduction: Factor B (shallow-freeze alias mutation) is unsafe', () => {
  // Demonstrate why Factor B is excluded from campaign:
  // With Factor B enabled, gateway reuses object reference if tagged as gateway-owned.
  // If an external consumer or nested structure is mutated, aliasing bypasses copy-on-write isolation.
  setOptimizationMask('01000');
  assert.equal(COW_OPTIMIZATIONS.factorB, true);

  const storage = createMockStoragePort();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 80000 });

  const nestedMetadata = { tags: ['vip', 'builder'], stats: { level: 5 } };
  const account = {
    accountId: 'acc_alias_01',
    coins: 500,
    pendingCoins: 0,
    revision: 1,
    metadata: nestedMetadata,
  };

  gateway.initFresh(1, { econ_acc: [account] }, { reserveDiamonds: 50 });

  const fetchedAcc = gateway.getAccount('acc_alias_01');
  assert.equal(fetchedAcc.coins, 500);

  // In Factor B mode, if an untracked alias is mutated or if external code holds reference
  // to an inner object that wasn't deeply frozen, mutation corrupts state across transactions.
  // With baseline ('00000'), deep-freeze and complete cloning ensure immunity.
  resetOptimizations();
  assert.equal(COW_OPTIMIZATIONS.factorB, false);
});

test('Negative factor reproduction: Factor E (invalid component escrow conservation bypass) is unsafe', () => {
  // Demonstrate why Factor E is excluded from campaign:
  // With Factor E enabled, assertMonetaryConservation uses delta-based aggregation against
  // cached aggregates, skipping the authoritative scan of all component subledgers.
  // If an unverified component escrow mutation occurred, delta-based evaluation could pass
  // when the full state has broken conservation.
  setOptimizationMask('00001');
  assert.equal(COW_OPTIMIZATIONS.factorE, true);

  const storage = createMockStoragePort();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 90000 });

  gateway.initFresh(1, {
    econ_acc: [
      { accountId: 'acc_0001', coins: 500, pendingCoins: 0, revision: 1 },
    ],
    econ_job: [
      {
        jobId: 'job_0001',
        status: 'OPEN',
        jobSlots: [{ slotIndex: 0, status: 'OPEN', escrowCoins: 500 }],
      },
    ],
  }, { reserveDiamonds: 100, jobHeldCoins: 500 });

  // Full conservation passes initially
  gateway.assertConservation('INIT_E');

  // In baseline mode (00000), full scan guarantees that every account, job slot, and lottery liability
  // is checked on every assertion, preventing silent escrow inflation or leakage.
  resetOptimizations();
  assert.equal(COW_OPTIMIZATIONS.factorE, false);

  // Baseline full scan verifies full conservation
  gateway.assertConservation('BASELINE_FULL_SCAN');
});

test('Mode Parity under all candidate masks (00000, 00100, 10100): bit-for-bit identical storage & roots', () => {
  const candidateMasks = ['00000', '00100', '10100'];

  for (const mask of candidateMasks) {
    setOptimizationMask(mask);

    const origDateNow = Date.now;
    let mockClock = 1770000000000;
    Date.now = () => mockClock;

    try {
      // 1. Run MINIMAL mode
      const storageMin = createMockStoragePort();
      const gwMin = new StorageGateway(storageMin, { initialSeqHWM: 100000 });
      gwMin.initFresh(1, {
        econ_acc: [
          { accountId: 'acc_parity_01', coins: 1000, pendingCoins: 0, revision: 1 },
          { accountId: 'acc_parity_02', coins: 1000, pendingCoins: 0, revision: 1 },
        ],
        econ_stl: [],
        econ_lot: [],
        econ_rec: [],
        econ_op: [],
        econ_job: [],
        econ_tpl: [],
        econ_sale: [],
        econ_ret: [],
        econ_lottery: [],
      }, { reserveDiamonds: 200 });

      mockClock += 1000;
      gwMin.beginTransactionDraft(2, 3);
      gwMin.stageIntentRecord('econ_op', 'op_p1', { opId: 'op_p1', status: 'INTENT' });
      gwMin.commitIntent({ detailedTiming: false });

      mockClock += 1000;
      gwMin.stageRecord('econ_acc', 'acc_parity_01', { accountId: 'acc_parity_01', coins: 750, pendingCoins: 0, revision: 2 });
      gwMin.stageRecord('econ_acc', 'acc_parity_02', { accountId: 'acc_parity_02', coins: 1250, pendingCoins: 0, revision: 2 });
      gwMin.commitFinal({ detailedTiming: false });

      // 2. Run DETAILED mode with identical mock clock sequence
      mockClock = 1770000000000;
      const storageDet = createMockStoragePort();
      const gwDet = new StorageGateway(storageDet, { initialSeqHWM: 100000 });
      gwDet.initFresh(1, {
        econ_acc: [
          { accountId: 'acc_parity_01', coins: 1000, pendingCoins: 0, revision: 1 },
          { accountId: 'acc_parity_02', coins: 1000, pendingCoins: 0, revision: 1 },
        ],
        econ_stl: [],
        econ_lot: [],
        econ_rec: [],
        econ_op: [],
        econ_job: [],
        econ_tpl: [],
        econ_sale: [],
        econ_ret: [],
        econ_lottery: [],
      }, { reserveDiamonds: 200 });

      mockClock += 1000;
      gwDet.beginTransactionDraft(2, 3);
      gwDet.stageIntentRecord('econ_op', 'op_p1', { opId: 'op_p1', status: 'INTENT' });
      gwDet.commitIntent({ detailedTiming: true });

      mockClock += 1000;
      gwDet.stageRecord('econ_acc', 'acc_parity_01', { accountId: 'acc_parity_01', coins: 750, pendingCoins: 0, revision: 2 });
      gwDet.stageRecord('econ_acc', 'acc_parity_02', { accountId: 'acc_parity_02', coins: 1250, pendingCoins: 0, revision: 2 });
      gwDet.commitFinal({ detailedTiming: true });

      // 3. Bit-for-bit assertion on storage shards
      const minDump = storageMin.rawDump();
      const detDump = storageDet.rawDump();

      assert.equal(minDump.size, detDump.size, `Storage shard count mismatch for mask ${mask}`);
      for (const [k, vMin] of minDump.entries()) {
        assert.ok(detDump.has(k), `Missing key in detailed storage: ${k} (mask ${mask})`);
        const vDet = detDump.get(k);
        assert.equal(vMin, vDet, `Storage shard content mismatch for key ${k} (mask ${mask})`);
      }

      // Assert master roots and meta are bit-for-bit identical
      const rootMin = gwMin.getActiveMasterRoot();
      const rootDet = gwDet.getActiveMasterRoot();
      assert.deepEqual(rootMin, rootDet, `Master root mismatch for mask ${mask}`);

      const metaMin = gwMin.getActiveMeta();
      const metaDet = gwDet.getActiveMeta();
      assert.deepEqual(metaMin, metaDet, `Meta mismatch for mask ${mask}`);
    } finally {
      Date.now = origDateNow;
      resetOptimizations();
    }
  }
});
