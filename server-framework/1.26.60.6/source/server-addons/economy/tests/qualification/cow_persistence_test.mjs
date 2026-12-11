/**
 * Node Qualification Tests for Copy-On-Write (COW) Hierarchical Engine
 * Independently validates:
 * 1. Unicode byte math & checksum verification across planes
 * 2. Page byte boundary enforcement & defensive splitting (4 KiB target / 16 KiB ceiling)
 * 3. Large record segmentation & reassembly (162-slot manifests chunked <= 4 KiB)
 * 4. Tree fanout (16) & tree depth bounds (depth <= 4)
 * 5. COW path-copying invariant (unchanged pages reused by key)
 * 6. Isolated per-transaction dirty drafts & safe rollback
 * 7. Publication state machine: child-first/meta-last & 3-way outcomes (COMMITTED / PROVEN_NOT_PUBLISHED / AMBIGUOUS)
 * 8. Execution fence on ambiguity (rejection of silent memory rollback)
 * 9. Monotonic key collision immunity & restart sequence recovery
 * 10. Reference-safe dual-root mark/sweep GC (no age-based pruning, no resurrection)
 * 11. Product-preserving 20-receipt ring in econ_acc and details in econ_sale
 * 12. Complete synchronous two-commit transaction (INTENT + FINAL) with monetary invariant C+J+L+B=10R
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';

import {
  COW_CONSTANTS,
  PUBLICATION_OUTCOMES,
  computeChecksum,
  utf8ByteLength,
  PERSISTENCE_CEILINGS,
  getMonotonicNow,
  getClockDisclosure,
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
} from '../../tools/qualification/cow/segmentation.mjs';

import {
  buildTreeFromEntries,
  buildTreeFromEntriesChunked,
  lookupRecordInTree,
  scanAllEntriesInTree,
  applyTreeMutations,
  loadVerifiedPage,
  packNode,
  clearVerifiedPageCache,
  resetCowCounters,
  getCowCounters,
  COW_COUNTERS,
} from '../../tools/qualification/cow/tree.mjs';

import {
  appendReceiptToAccount,
  acknowledgeAccountReceipts,
  resolveAccountReceipts,
} from '../../tools/qualification/cow/receipts.mjs';

import {
  ExecutionFence,
  AmbiguousPublicationError,
  publishCandidateRoot,
  recoverPublicationState,
  recoverIntentVsFinal,
  rollbackUnfinishedIntent,
} from '../../tools/qualification/cow/publication.mjs';

import {
  collectReachablePageKeys,
  runDualRootMarkSweepGC,
  GCSession,
  getOrCreateGCSession,
  clearReachablePageCache as clearReachableGCCache,
} from '../../tools/qualification/cow/gc.mjs';

import {
  StorageGateway,
  createEncodedRoot,
  routeFee,
  calculateSalesTax,
  assertMonetaryConservation,
} from '../../tools/qualification/cow/gateway.mjs';

import {
  stageStagedEnvelope,
} from '../../tools/qualification/cow/staging.mjs';

import {
  WORKFLOW_NAMES,
  buildWorkflowIntent,
  buildWorkflowFinal,
  getAccountTicketCount,
} from '../../tools/qualification/cow/workflows.mjs';

function createMemoryStorage() {
  const store = new Map();
  return {
    store,
    loadShard: (k) => (store.has(k) ? store.get(k) : null),
    saveShard: (k, v) => store.set(k, v),
    deleteShard: (k) => store.delete(k),
    listShardKeys: (prefix) => Array.from(store.keys()).filter((k) => k.startsWith(prefix)),
  };
}

test('Unicode byte math and astral plane checksum integrity in COW engine', () => {
  const testStrings = [
    '§6Merchant_🦊_acc_0001 §a[VIP]',
    '§b★_Special_Return_Manifest_162_Slots',
    '\\u{10000}', // SMP 4-byte astral
    '\\u{20000}', // SIP 4-byte astral
    'Mixed accents: naïve façade café résumé',
    'CJK + Cyrillic: こんにちは世界 Привет мир 한국어',
    'Emojis: 🦊💰💎✨🔥🏰⚔️🛡️',
  ];

  for (const s of testStrings) {
    const customLen = utf8ByteLength(s);
    const bufferLen = Buffer.byteLength(s, 'utf8');
    assert.equal(customLen, bufferLen, `UTF-8 length mismatch for '${s}'`);
  }

  // Known checksum vector
  assert.equal(computeChecksum(''), '811c9dc59e3779b9');
  assert.match(computeChecksum('econ_test_data'), /^[0-9a-f]{16}$/);
});

test('Page byte boundary enforcement & defensive splitting (4 KiB target / 16 KiB ceiling)', () => {
  const keyAlloc = new MonotonicKeyAllocator(100);
  const outPages = [];
  const entries = [];

  // Generate 80 records of ~200 bytes each -> total ~16 KiB, should produce multiple 4 KiB leaves
  for (let i = 0; i < 80; i++) {
    const key = `acc_${i.toString().padStart(4, '0')}`;
    entries.push({
      key,
      data: {
        accountId: key,
        displayName: `§aPlayer_${i}_🦊`,
        coins: 1000 + i * 10,
        payload: 'X'.repeat(150),
      },
    });
  }

  const rootDesc = buildTreeFromEntries('econ_acc', 1, entries, keyAlloc, outPages);

  assert.ok(outPages.length > 1, 'Must split across multiple pages');
  assert.ok(rootDesc.depth >= 1 && rootDesc.depth <= COW_CONSTANTS.MAX_TREE_DEPTH);

  // Verify all created pages strictly respect target and ceiling limits
  for (const page of outPages) {
    const bytes = utf8ByteLength(page.raw);
    assert.ok(bytes <= COW_CONSTANTS.MAX_PAGE_CEILING_BYTES, `Page ${page.key} exceeded ceiling: ${bytes}`);
    assert.ok(bytes < COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES, `Page ${page.key} exceeded 30k limit: ${bytes}`);
    assert.equal(bytes, page.byteLength);
    assert.equal(computeChecksum(page.raw), page.checksum);
  }
});

test('Large record segmentation & reassembly (162-slot return manifests chunked <= 4 KiB)', () => {
  const keyAlloc = new MonotonicKeyAllocator(500);

  // Generate a large 162-slot return manifest (~12 KiB JSON)
  const items = [];
  for (let i = 0; i < 162; i++) {
    items.push({
      slotIndex: i,
      typeId: i % 2 === 0 ? 'minecraft:diamond' : 'minecraft:emerald',
      count: 1 + (i % 64),
      tag: `§eManifest_Item_Entry_${i}_§6Priceless_Treasure`,
    });
  }
  const manifestRecord = {
    manifestId: 'ret_001',
    stallId: 'stall_001',
    sellerAccountId: 'acc_0001',
    itemCount: 162,
    items,
    status: 'CLAIMED',
    createdAt: 1700000000000,
  };

  assert.ok(requiresSegmentation(manifestRecord), '162-slot manifest must require segmentation');

  const { descriptor, segmentPages } = segmentRecord('ret_001', manifestRecord, 1, keyAlloc);
  assert.ok(segmentPages.length >= 2, 'Must split into at least 2 segments');
  assert.equal(descriptor.isSegmented, true);
  assert.equal(descriptor.segmentKeys.length, segmentPages.length);

  // Verify all segment pages are strictly <= MAX_SEGMENT_BYTES (4096 bytes)
  const storage = createMemoryStorage();
  for (const sp of segmentPages) {
    assert.ok(
      sp.byteLength <= COW_CONSTANTS.MAX_SEGMENT_BYTES,
      `Segment ${sp.key} exceeds 4096 bytes: ${sp.byteLength}`
    );
    storage.saveShard(sp.key, sp.raw);
  }

  // Reassemble from storage
  const reassembled = reassembleSegmentedRecord(descriptor, storage);
  assert.equal(reassembled.manifestId, 'ret_001');
  assert.equal(reassembled.items.length, 162);
  assert.deepEqual(reassembled, manifestRecord);

  // Test corruption detection: tamper with one segment
  const tamperedStorage = createMemoryStorage();
  for (const sp of segmentPages) tamperedStorage.saveShard(sp.key, sp.raw);
  const seg0Key = segmentPages[0].key;
  const parsedSeg0 = JSON.parse(tamperedStorage.loadShard(seg0Key));
  parsedSeg0.data = parsedSeg0.data.slice(0, -10) + 'TAMPERED!!';
  tamperedStorage.saveShard(seg0Key, JSON.stringify(parsedSeg0));

  assert.throws(
    () => reassembleSegmentedRecord(descriptor, tamperedStorage),
    /Checksum mismatch|Total byte length mismatch/
  );
});

test('Tree fanout (16) and depth (<= 4) bounds across scaled record insertions', () => {
  const keyAlloc = new MonotonicKeyAllocator(1000);
  const outPages = [];
  const entries = [];

  // Generate 300 entries in category econ_op
  for (let i = 0; i < 300; i++) {
    const opId = `op_${i.toString().padStart(4, '0')}`;
    entries.push({
      key: opId,
      data: { opId, type: 'TRANSFER', amount: 50 + (i % 20), timestamp: 1700000000000 + i },
    });
  }

  const rootDesc = buildTreeFromEntries('econ_op', 1, entries, keyAlloc, outPages);
  assert.ok(rootDesc.depth <= COW_CONSTANTS.MAX_TREE_DEPTH, `Depth ${rootDesc.depth} exceeded limit 4`);

  const storage = createMemoryStorage();
  for (const p of outPages) storage.saveShard(p.key, p.raw);

  // Verify fanout of all index nodes
  for (const p of outPages) {
    const node = JSON.parse(p.raw);
    if (node.type === 'cow_index') {
      assert.ok(
        node.children.length <= COW_CONSTANTS.NODE_FANOUT,
        `Index node ${p.key} exceeded fanout 16: ${node.children.length}`
      );
    }
  }

  // Verify lookup of arbitrary entries
  for (const testIdx of [0, 42, 150, 299]) {
    const targetKey = `op_${testIdx.toString().padStart(4, '0')}`;
    const found = lookupRecordInTree(storage, rootDesc, targetKey);
    assert.ok(found, `Entry ${targetKey} must be found in tree`);
    assert.equal(found.key, targetKey);
    assert.equal(found.data.opId, targetKey);
  }

  // Verify non-existent key returns null
  assert.equal(lookupRecordInTree(storage, rootDesc, 'op_9999'), null);
});

test('COW path-copying invariant: unchanged pages reused by key', () => {
  const keyAlloc = new MonotonicKeyAllocator(2000);
  const gen1Pages = [];
  const entries = [];

  for (let i = 0; i < 50; i++) {
    const key = `acc_${i.toString().padStart(4, '0')}`;
    entries.push({
      key,
      data: { accountId: key, coins: 1000, revision: 1 },
    });
  }

  const rootGen1 = buildTreeFromEntries('econ_acc', 1, entries, keyAlloc, gen1Pages);
  const storage = createMemoryStorage();
  for (const p of gen1Pages) storage.saveShard(p.key, p.raw);

  const gen1KeySet = new Set(gen1Pages.map((p) => p.key));

  // Mutate ONLY account acc_0005
  const gen2Pages = [];
  const mutations = new Map();
  mutations.set('acc_0005', {
    key: 'acc_0005',
    data: { accountId: 'acc_0005', coins: 1500, revision: 2 },
  });

  const rootGen2 = applyTreeMutations('econ_acc', 2, rootGen1, mutations, storage, keyAlloc, gen2Pages);
  for (const p of gen2Pages) storage.saveShard(p.key, p.raw);

  // In COW, gen2Pages must allocate new keys
  for (const p of gen2Pages) {
    assert.ok(!gen1KeySet.has(p.key), `New COW page ${p.key} must have unique monotonic key`);
  }

  // Verify account acc_0005 updated in gen2, but acc_0001 intact in both
  const acc5Gen1 = lookupRecordInTree(storage, rootGen1, 'acc_0005');
  const acc5Gen2 = lookupRecordInTree(storage, rootGen2, 'acc_0005');
  assert.equal(acc5Gen1.data.coins, 1000);
  assert.equal(acc5Gen2.data.coins, 1500);

  const acc1Gen1 = lookupRecordInTree(storage, rootGen1, 'acc_0001');
  const acc1Gen2 = lookupRecordInTree(storage, rootGen2, 'acc_0001');
  assert.equal(acc1Gen1.data.coins, 1000);
  assert.equal(acc1Gen2.data.coins, 1000);
});

test('Dirty draft isolation and safe rollback', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 3000 });

  const initialAccs = [
    { accountId: 'acc_0001', coins: 500, revision: 1, receiptRing: [] },
    { accountId: 'acc_0002', coins: 1000, revision: 1, receiptRing: [] },
  ];
  gateway.initFresh(1, { econ_acc: initialAccs }, { reserveDiamonds: 150 });

  assert.equal(gateway.getAccount('acc_0001').coins, 500);

  // Begin draft and mutate
  gateway.beginTransactionDraft(2);
  gateway.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 700, revision: 2, receiptRing: [] });

  // Discard draft
  gateway.rollbackDraft();

  // Active state must be completely untouched
  assert.equal(gateway.getAccount('acc_0001').coins, 500);
  assert.equal(gateway.activeDraft, null);
});

test('Publication state machine: child-first/meta-last & 3-way outcomes (COMMITTED / PROVEN_NOT_PUBLISHED / AMBIGUOUS)', () => {
  const baseStorage = createMemoryStorage();
  const fence = new ExecutionFence();
  const keyAlloc = new MonotonicKeyAllocator(4000);

  const pages = [
    { key: 'econ_p_1_1_aaaa1111', raw: '{"leaf":1}', byteLength: 10, checksum: computeChecksum('{"leaf":1}') },
  ];
  const masterRoot = {
    type: 'master_root',
    schemaVersion: 3,
    layout: 'cow_v1',
    generation: 1,
    seqHWM: 4001,
  };
  const rootKey = 'econ_root_1_4001_bbbb2222';

  // 1. Normal commit -> COMMITTED
  const res1 = publishCandidateRoot(baseStorage, masterRoot, rootKey, pages, null, fence);
  assert.equal(res1.outcome, PUBLICATION_OUTCOMES.COMMITTED);
  assert.equal(res1.meta.currentRootKey, rootKey);
  assert.equal(baseStorage.loadShard('econ_meta'), JSON.stringify(res1.meta));

  // 2. Fault injected before econ_meta -> PROVEN_NOT_PUBLISHED
  const failChildStorage = {
    loadShard: (k) => baseStorage.loadShard(k),
    saveShard: (k, v) => {
      if (k.startsWith('econ_p_2_')) throw new Error('DISK_IO_FAULT: Child write error');
      baseStorage.saveShard(k, v);
    },
  };
  const pages2 = [
    { key: 'econ_p_2_2_cccc3333', raw: '{"leaf":2}', byteLength: 10, checksum: computeChecksum('{"leaf":2}') },
  ];
  const rootKey2 = 'econ_root_2_4002_dddd4444';
  const masterRoot2 = { ...masterRoot, generation: 2 };

  const res2 = publishCandidateRoot(failChildStorage, masterRoot2, rootKey2, pages2, res1.meta, fence);
  assert.equal(res2.outcome, PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED);
  // econ_meta must still point to generation 1 root!
  assert.equal(JSON.parse(baseStorage.loadShard('econ_meta')).currentRootKey, rootKey);

  // 3. Fault injected during econ_meta readback -> AMBIGUOUS
  const corruptMetaReadStorage = {
    loadShard: (k) => {
      if (k === 'econ_meta') throw new Error('READBACK_TIMEOUT: Dynamic property timed out');
      return baseStorage.loadShard(k);
    },
    saveShard: (k, v) => baseStorage.saveShard(k, v),
  };

  assert.throws(
    () => publishCandidateRoot(corruptMetaReadStorage, masterRoot2, rootKey2, pages2, res1.meta, fence),
    (err) => {
      assert.ok(err instanceof AmbiguousPublicationError);
      assert.equal(err.outcome, PUBLICATION_OUTCOMES.AMBIGUOUS);
      return true;
    }
  );

  // 4. Verify Execution Fence: any subsequent transaction is refused
  assert.equal(fence.isFenced(), true);
  assert.throws(
    () => fence.assertNotFenced(),
    /EXECUTION_FENCED: Economic engine is fenced due to ambiguous publication state/
  );
});

test('Monotonic key collision immunity & restart sequence HWM recovery', () => {
  const storage = createMemoryStorage();
  const keyAlloc = new MonotonicKeyAllocator(5000);

  // Allocate 5 keys
  const k1 = keyAlloc.allocatePageKey(1, '{"data":1}');
  const k2 = keyAlloc.allocatePageKey(1, '{"data":2}');
  const parsed1 = parseKey(k1);
  const parsed2 = parseKey(k2);

  assert.equal(parsed1.sequence, 5001);
  assert.equal(parsed2.sequence, 5002);
  assert.ok(parsed2.sequence > parsed1.sequence);

  storage.saveShard(k1, '{"data":1}');
  storage.saveShard(k2, '{"data":2}');

  // Simulate server restart: recover seqHWM from storage
  const recoveredSeq = recoverSeqHWM(storage, [k1, k2]);
  assert.equal(recoveredSeq, 5002);

  // New allocator initialized from recoveredSeq
  const newAlloc = new MonotonicKeyAllocator(recoveredSeq);
  const k3 = newAlloc.allocatePageKey(2, '{"data":3}');
  const parsed3 = parseKey(k3);
  assert.equal(parsed3.sequence, 5003);
  assert.ok(!storage.store.has(k3), 'Newly allocated key cannot collide with pre-existing keys');
});

test('Reference-safe dual-root mark/sweep GC (no age-based pruning, no resurrection)', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 6000 });

  const initialAccs = [
    { accountId: 'acc_0001', coins: 1000, revision: 1, receiptRing: [] },
    { accountId: 'acc_0002', coins: 2000, revision: 1, receiptRing: [] },
  ];
  gateway.initFresh(1, { econ_acc: initialAccs }, { reserveDiamonds: 300 });

  const gen1Root = gateway.getActiveMasterRoot();
  const gen1Meta = gateway.getActiveMeta();

  // Commit gen 2
  gateway.beginTransactionDraft(2);
  gateway.stageRecord('econ_acc', 'acc_0002', { accountId: 'acc_0002', coins: 2500, revision: 2, receiptRing: [] });
  gateway.commitIntent();
  gateway.commitFinal();

  const gen2Root = gateway.getActiveMasterRoot();

  // Manually insert an abandoned orphan page from a failed write
  const orphanKey = 'econ_p_2_9999_deadbeef';
  storage.saveShard(orphanKey, '{"orphan":true}');

  // Run GC with dual roots pinned: gen2Root (CURRENT) and gen1Root (PREVIOUS)
  const gcResult = runDualRootMarkSweepGC(storage, gen2Root, gen1Root);

  // Orphan page must be swept
  assert.ok(gcResult.sweptKeys.includes(orphanKey), 'Orphan page must be swept');
  assert.equal(storage.loadShard(orphanKey), null);

  // Both gen 1 and gen 2 reachable pages must REMAIN INTACT!
  for (const pageKey of collectReachablePageKeys(storage, gen1Root)) {
    assert.ok(storage.loadShard(pageKey) !== null, `Gen 1 page ${pageKey} must not be swept under dual-root GC`);
  }
  for (const pageKey of collectReachablePageKeys(storage, gen2Root)) {
    assert.ok(storage.loadShard(pageKey) !== null, `Gen 2 page ${pageKey} must not be swept under dual-root GC`);
  }

  // Verify unchanged account acc_0001 from gen 1 was preserved across GC without resurrection
  assert.equal(gateway.getAccount('acc_0001').coins, 1000);
});

test('Product-preserving 20-receipt ring in econ_acc and details in econ_sale', () => {
  const storage = createMemoryStorage();
  let account = {
    accountId: 'acc_0001',
    coins: 1000,
    receiptRing: [],
    unreadSaleCount: 0,
    unreadTotalCoins: 0,
  };

  const saleEntries = [];
  const keyAlloc = new MonotonicKeyAllocator(7000);

  // Append 25 sales (should ring-buffer to keep only last 20)
  for (let s = 0; s < 25; s++) {
    const saleRecord = {
      saleId: `sal_sale_${s}`,
      sellerAccountId: 'acc_0001',
      buyerAccountId: 'acc_0002',
      lotId: `lot_${s % 5}_0`,
      priceCoins: 50,
      taxCoins: 2,
      timestamp: 1700000000000 + s * 1000,
      payload: `Detailed receipt payload #${s}`,
    };
    account = appendReceiptToAccount(account, saleRecord);
    saleEntries.push({ key: saleRecord.saleId, data: saleRecord });
  }

  // 1. Verify ring buffer has exactly 20 IDs
  assert.equal(account.receiptRing.length, 20);
  assert.equal(account.receiptRing[0], 'sal_sale_5'); // Oldest retained
  assert.equal(account.receiptRing[19], 'sal_sale_24'); // Newest
  assert.equal(account.unreadSaleCount, 25);
  assert.equal(account.unreadTotalCoins, 25 * 48); // 48 net coins per sale

  // 2. Build tree for econ_sale
  const outPages = [];
  const saleRootDesc = buildTreeFromEntries('econ_sale', 1, saleEntries, keyAlloc, outPages);
  for (const p of outPages) storage.saveShard(p.key, p.raw);

  // 3. Resolve receipts on demand from econ_sale
  const resolved = resolveAccountReceipts(storage, saleRootDesc, account);
  assert.equal(resolved.length, 20);
  assert.equal(resolved[0].saleId, 'sal_sale_5');
  assert.equal(resolved[19].saleId, 'sal_sale_24');
  assert.equal(resolved[19].payload, 'Detailed receipt payload #24');

  // 4. Acknowledge receipts over captured range: preserves older > 20 and newer sales
  const ackRes = acknowledgeAccountReceipts(account, {
    acknowledgedCount: 20,
    acknowledgedCoins: 20 * 48,
    upToSaleId: 'sal_sale_24',
  });
  // 5 older sales outside the ring remain unread!
  assert.equal(ackRes.unreadSaleCount, 5);
  assert.equal(ackRes.unreadTotalCoins, 5 * 48);
  assert.equal(ackRes.receiptRing.length, 20);
});

test('Receipt ACK captured range preserves newer sales and unread aggregates independent of 20-ring', () => {
  let account = {
    accountId: 'acc_0001',
    coins: 1000,
    receiptRing: [],
    unreadSaleCount: 0,
    unreadTotalCoins: 0,
    unreadGrossCoins: 0,
    unreadTaxCoins: 0,
  };

  // Add 25 sales: each price 50, tax 2 -> net 48
  for (let i = 0; i < 25; i++) {
    account = appendReceiptToAccount(account, {
      saleId: `sal_${i.toString().padStart(3, '0')}`,
      priceCoins: 50,
      taxCoins: 2,
    });
  }

  // Ring ceiling is 20: ring has sal_005 to sal_024
  assert.equal(account.receiptRing.length, 20);
  assert.equal(account.receiptRing[0], 'sal_005');
  assert.equal(account.receiptRing[19], 'sal_024');
  assert.equal(account.unreadSaleCount, 25);
  assert.equal(account.unreadTotalCoins, 25 * 48); // 1200
  assert.equal(account.unreadGrossCoins, 25 * 50); // 1250
  assert.equal(account.unreadTaxCoins, 25 * 2);   // 50

  // While viewing the UI with 20 receipts (sal_005 to sal_024), 3 NEWER sales arrive
  for (let i = 25; i < 28; i++) {
    account = appendReceiptToAccount(account, {
      saleId: `sal_${i.toString().padStart(3, '0')}`,
      priceCoins: 50,
      taxCoins: 2,
    });
  }

  assert.equal(account.receiptRing.length, 20); // Ring shifted to sal_008 to sal_027
  assert.equal(account.unreadSaleCount, 28);
  assert.equal(account.unreadTotalCoins, 28 * 48); // 1344

  // User acknowledges ONLY the 20 captured sales from the UI view
  account = acknowledgeAccountReceipts(account, {
    acknowledgedCount: 20,
    acknowledgedCoins: 20 * 48,
    ackGrossCoins: 20 * 50,
    ackTaxCoins: 20 * 2,
    upToSaleId: 'sal_024',
  });

  // Older pending sales (5) + newer sales (3) = 8 unread sales remain!
  assert.equal(account.unreadSaleCount, 8);
  assert.equal(account.unreadTotalCoins, 8 * 48);
  assert.equal(account.unreadGrossCoins, 8 * 50);
  assert.equal(account.unreadTaxCoins, 8 * 2);
  assert.equal(account.receiptRing.length, 20);
});

test('Missing-child page error detection in tree traversal', () => {
  const storage = createMemoryStorage();
  const keyAlloc = new MonotonicKeyAllocator(12000);
  const outPages = [];
  const entries = [];
  for (let i = 0; i < 40; i++) {
    entries.push({ key: `acc_${i.toString().padStart(4, '0')}`, data: { id: `acc_${i}` } });
  }
  const rootDesc = buildTreeFromEntries('econ_acc', 1, entries, keyAlloc, outPages);
  for (const p of outPages) storage.saveShard(p.key, p.raw);

  // If root is index node (depth > 1), delete one child page
  if (rootDesc.depth > 1) {
    const rootNode = JSON.parse(storage.loadShard(rootDesc.pageKey));
    const childKeyToDrop = rootNode.children[0].pageKey;
    storage.deleteShard(childKeyToDrop);

    assert.throws(
      () => lookupRecordInTree(storage, rootDesc, 'acc_0000'),
      /STORAGE_ERROR: Missing tree page/
    );
  }
});

test('Write-drop during candidate child write yields PROVEN_NOT_PUBLISHED', () => {
  const baseStorage = createMemoryStorage();
  const fence = new ExecutionFence();
  const keyAlloc = new MonotonicKeyAllocator(13000);

  const pages = [
    { key: 'econ_p_1_1_aaaa1111', raw: '{"leaf":1}', byteLength: 10, checksum: computeChecksum('{"leaf":1}') },
  ];
  const masterRoot = { type: 'master_root', schemaVersion: 3, layout: 'cow_v1', generation: 1, seqHWM: 13001 };
  const rootKey = 'econ_root_1_13001_aaaa1111';
  const initialPub = publishCandidateRoot(baseStorage, masterRoot, rootKey, pages, null, fence);
  assert.equal(initialPub.outcome, PUBLICATION_OUTCOMES.COMMITTED);

  // Simulate write drop on child page in generation 2
  const dropStorage = {
    loadShard: (k) => baseStorage.loadShard(k),
    saveShard: (k, v) => {
      if (k.startsWith('econ_p_2_')) {
        throw new Error('IO_ERROR: Simulated write drop');
      }
      baseStorage.saveShard(k, v);
    },
  };
  const gen2Pages = [
    { key: 'econ_p_2_2_bbbb2222', raw: '{"leaf":2}', byteLength: 10, checksum: computeChecksum('{"leaf":2}') },
  ];
  const rootKey2 = 'econ_root_2_13002_bbbb2222';
  const masterRoot2 = { ...masterRoot, generation: 2 };

  const dropPub = publishCandidateRoot(dropStorage, masterRoot2, rootKey2, gen2Pages, initialPub.meta, fence);
  assert.equal(dropPub.outcome, PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED);
  // econ_meta was untouched!
  assert.equal(JSON.parse(baseStorage.loadShard('econ_meta')).currentRootKey, rootKey);
  assert.equal(fence.isFenced(), false);
});

test('Write-then-throw and read error at BOTH meta boundaries trigger AMBIGUOUS and ExecutionFence', () => {
  // --- Boundary 1: INTENT meta boundary ---
  {
    const storage = createMemoryStorage();
    const gateway = new StorageGateway(storage, { initialSeqHWM: 14000 });
    gateway.initFresh(1, { econ_acc: [{ accountId: 'acc_0001', coins: 1000 }] }, { reserveDiamonds: 100 });

    gateway.beginTransactionDraft(2, 3);
    gateway.stageIntentRecord('econ_op', 'op_test', { opId: 'op_test', status: 'INTENT' });

    // Inject read error on econ_meta during INTENT commit
    const origLoad = storage.loadShard.bind(storage);
    storage.loadShard = (k) => {
      if (k === 'econ_meta') throw new Error('DYNAMIC_PROPERTY_TIMEOUT: Intent meta read failed');
      return origLoad(k);
    };

    assert.throws(
      () => gateway.commitIntent(),
      (err) => {
        assert.ok(err instanceof AmbiguousPublicationError);
        assert.equal(err.outcome, PUBLICATION_OUTCOMES.AMBIGUOUS);
        return true;
      }
    );
    assert.equal(gateway.getFence().isFenced(), true);
    assert.throws(() => gateway.commitFinal(), /EXECUTION_FENCED/);
  }

  // --- Boundary 2: FINAL meta boundary ---
  {
    const storage = createMemoryStorage();
    const gateway = new StorageGateway(storage, { initialSeqHWM: 15000 });
    gateway.initFresh(1, { econ_acc: [{ accountId: 'acc_0001', coins: 1000 }] }, { reserveDiamonds: 100 });

    gateway.beginTransactionDraft(2, 3);
    gateway.stageIntentRecord('econ_op', 'op_test', { opId: 'op_test', status: 'INTENT' });
    const intentRes = gateway.commitIntent();
    assert.equal(intentRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);

    // Inject read error on econ_meta during FINAL commit
    const origLoad = storage.loadShard.bind(storage);
    storage.loadShard = (k) => {
      if (k === 'econ_meta') throw new Error('DYNAMIC_PROPERTY_TIMEOUT: Final meta read failed');
      return origLoad(k);
    };

    gateway.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 1000, revision: 2 });
    assert.throws(
      () => gateway.commitFinal(),
      (err) => {
        assert.ok(err instanceof AmbiguousPublicationError);
        assert.equal(err.outcome, PUBLICATION_OUTCOMES.AMBIGUOUS);
        return true;
      }
    );
    assert.equal(gateway.getFence().isFenced(), true);
  }
});

test('Multiple mutations to SAME leaf in one commit generate single new leaf', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 16000 });
  const accounts = [
    { accountId: 'acc_0001', coins: 100, revision: 1 },
    { accountId: 'acc_0002', coins: 200, revision: 1 },
    { accountId: 'acc_0003', coins: 300, revision: 1 },
  ];
  gateway.initFresh(1, { econ_acc: accounts }, { reserveDiamonds: 60 });

  gateway.beginTransactionDraft(2, 3);
  // Mutate both acc_0001 and acc_0002 (residing on same leaf)
  gateway.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 150, revision: 2 });
  gateway.stageRecord('econ_acc', 'acc_0002', { accountId: 'acc_0002', coins: 250, revision: 2 });
  gateway.stageTotals({ reserveDiamonds: 70 });

  const intentRes = gateway.commitIntent();
  assert.equal(intentRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);

  const finalRes = gateway.commitFinal();
  assert.equal(finalRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);

  // Both accounts updated in final cache
  assert.equal(gateway.getAccount('acc_0001').coins, 150);
  assert.equal(gateway.getAccount('acc_0002').coins, 250);
  assert.equal(gateway.getAccount('acc_0003').coins, 300); // Unchanged sibling intact
});

test('Segmented record rewrite and delete', () => {
  const storage = createMemoryStorage();
  const keyAlloc = new MonotonicKeyAllocator(17000);

  // 1. Create 162-slot manifest (~12KB)
  const items = [];
  for (let i = 0; i < 162; i++) {
    items.push({ slot: i, tag: `§eItem_${i}` });
  }
  const manifest = { manifestId: 'ret_001', itemCount: 162, items };
  assert.ok(requiresSegmentation(manifest));

  const seg1 = segmentRecord('ret_001', manifest, 1, keyAlloc);
  for (const sp of seg1.segmentPages) storage.saveShard(sp.key, sp.raw);

  // Reassemble
  const reassembled1 = reassembleSegmentedRecord(seg1.descriptor, storage);
  assert.equal(reassembled1.items.length, 162);

  // 2. Rewrite: modify one item
  manifest.items[0].tag = '§aModified_Item_0';
  const seg2 = segmentRecord('ret_001', manifest, 2, keyAlloc);
  for (const sp of seg2.segmentPages) storage.saveShard(sp.key, sp.raw);

  const reassembled2 = reassembleSegmentedRecord(seg2.descriptor, storage);
  assert.equal(reassembled2.items[0].tag, '§aModified_Item_0');

  // Verify old segment keys and new segment keys are distinct
  for (const k of seg1.descriptor.segmentKeys) {
    assert.ok(!seg2.descriptor.segmentKeys.includes(k));
  }
});

test('Deepfreeze external input alias immutability', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 18000 });
  const acc = { accountId: 'acc_0001', coins: 1000, revision: 1 };
  gateway.initFresh(1, { econ_acc: [acc] }, { reserveDiamonds: 100 });

  // Caller mutates original external input object
  acc.coins = 999999;
  // Gateway cached object must NOT be mutated!
  assert.equal(gateway.getAccount('acc_0001').coins, 1000);

  // Staged record alias test
  gateway.beginTransactionDraft(2, 3);
  const draftAcc = { accountId: 'acc_0001', coins: 500, revision: 2 };
  gateway.stageRecord('econ_acc', 'acc_0001', draftAcc);
  draftAcc.coins = 888888;
  assert.equal(gateway.getAccount('acc_0001').coins, 500);

  // Cached object must be deeply frozen
  const cachedAcc = gateway.getAccount('acc_0001');
  assert.ok(Object.isFrozen(cachedAcc));
});

test('Complete 2-commit with INTENT and FINAL meta publication, restart recovery, and conservation C+J+L+B=10R', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 19000 });

  const initialAccs = [
    { accountId: 'acc_0001', coins: 1000, revision: 1, receiptRing: [] },
    { accountId: 'acc_0002', coins: 500, revision: 1, receiptRing: [] },
  ];
  // C = 1500, J = 0, L = 0, B = 0 -> 10R = 1500 -> R = 150
  gateway.initFresh(1, { econ_acc: initialAccs }, {
    reserveDiamonds: 150,
    withdrawalBurnCoins: 0,
    marketTaxBurnCoins: 0,
    ticketBurnCoins: 0,
    otherFeeBurnCoins: 0,
    jobHeldCoins: 0,
    lotteryPotCoins: 0,
    lotteryReservedCoins: 0,
    lotteryClaimsCoins: 0,
  });

  gateway.assertConservation('PRE_TRANSACTION');

  // Begin transaction draft with distinct monotonic generations: genIntent = 2, genFinal = 3
  gateway.beginTransactionDraft(2, 3);

  // Stage Intent: record op in econ_op, balances unchanged!
  const opRecord = {
    opId: 'op_xfr_1',
    type: 'TRANSFER',
    status: 'INTENT',
    senderId: 'acc_0001',
    recipientId: 'acc_0002',
    amount: 100,
    feeCoins: 5,
    netCoins: 95,
  };
  gateway.stageIntentRecord('econ_op', 'op_xfr_1', opRecord);

  // Commit INTENT: child pages first, master root second, econ_meta published LAST!
  const intentRes = gateway.commitIntent();
  assert.equal(intentRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
  assert.equal(intentRes.meta.phase, 'INTENT');
  assert.equal(intentRes.meta.generation, 2);

  // Balances and totals remain strictly conserved at INTENT commit!
  gateway.assertConservation('POST_INTENT');
  assert.equal(gateway.getAccount('acc_0001').coins, 1000); // Unchanged!
  assert.equal(gateway.getAccount('acc_0002').coins, 500);  // Unchanged!

  // --- Test Restart Recovery in INTENT_PENDING state ---
  const recoveredIntent = recoverIntentVsFinal(storage);
  assert.equal(recoveredIntent.state, 'INTENT_PENDING');
  assert.equal(recoveredIntent.pendingOp.opId, 'op_xfr_1');
  assert.equal(recoveredIntent.pendingOp.status, 'INTENT');

  // Stage FINAL mutations: apply settlement
  gateway.stageRecord('econ_acc', 'acc_0001', {
    ...gateway.getAccount('acc_0001'),
    coins: 900, // Debited 100
    revision: 2,
  });
  gateway.stageRecord('econ_acc', 'acc_0002', {
    ...gateway.getAccount('acc_0002'),
    coins: 595, // Credited 95
    revision: 2,
  });
  gateway.stageTotals({
    withdrawalBurnCoins: 5, // Burned 5 fee coins
  });
  gateway.stageRecord('econ_op', 'op_xfr_1', {
    ...opRecord,
    status: 'COMMITTED',
  });

  // Commit FINAL: child pages first, master root second, econ_meta published LAST!
  const finalRes = gateway.commitFinal();
  assert.equal(finalRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
  assert.equal(finalRes.meta.phase, 'FINAL');
  assert.equal(finalRes.meta.generation, 3);
  assert.ok(finalRes.meta.generation > intentRes.meta.generation);

  // Assert conservation holds strictly at FINAL commit!
  gateway.assertConservation('POST_FINAL');
  assert.equal(gateway.getAccount('acc_0001').coins, 900);
  assert.equal(gateway.getAccount('acc_0002').coins, 595);
  assert.equal(gateway.getTotals().withdrawalBurnCoins, 5);
  // C = 1495, B = 5 -> C + B = 1500 = 10 * 150!

  // --- Test Restart Recovery in FINAL_COMMITTED state ---
  const recoveredFinal = recoverIntentVsFinal(storage);
  assert.equal(recoveredFinal.state, 'FINAL_COMMITTED');
  assert.equal(recoveredFinal.masterRoot.generation, 3);
  assert.equal(recoveredFinal.masterRoot.phase, 'FINAL');
});

test('Reload cache from cold storage warms up deep-frozen state identical to committed state', () => {
  const storage = createMemoryStorage();
  const gw1 = new StorageGateway(storage, { initialSeqHWM: 20000 });
  gw1.initFresh(1, {
    econ_acc: [
      { accountId: 'acc_0001', coins: 777, revision: 1, receiptRing: [] },
    ],
  }, { reserveDiamonds: 78, withdrawalBurnCoins: 3 });

  // Simulate cold restart: create brand new gateway from storagePort
  const recovery = recoverPublicationState(storage);
  assert.ok(recovery);
  assert.equal(recovery.meta.generation, 1);

  const gw2 = new StorageGateway(storage);
  gw2.initFromRoot(recovery.masterRoot, recovery.meta);

  // State in gw2 matches gw1
  const loadedAcc = gw2.getAccount('acc_0001');
  assert.ok(loadedAcc);
  assert.equal(loadedAcc.coins, 777);
  assert.ok(Object.isFrozen(loadedAcc));
  gw2.assertConservation('COLD_RELOAD');
});

test('Exact fee routing min(F, 100-pot) overflow burn and fractional sales tax carry mod 20', () => {
  // Pot headroom cases: 0, 98, 99, 100
  // Pot = 0, Fee = 5 -> fund 5, burn 0
  assert.deepEqual(routeFee(5, 0), { fundCoins: 5, burnCoins: 0 });

  // Pot = 98, Fee = 5 -> fund 2, burn 3
  assert.deepEqual(routeFee(5, 98), { fundCoins: 2, burnCoins: 3 });

  // Pot = 99, Fee = 5 -> fund 1, burn 4
  assert.deepEqual(routeFee(5, 99), { fundCoins: 1, burnCoins: 4 });

  // Pot = 100, Fee = 5 -> fund 0, burn 5
  assert.deepEqual(routeFee(5, 100), { fundCoins: 0, burnCoins: 5 });

  // Tax carry mod 20: four 5-coin sales from carry 0 collect exactly 1 coin tax
  const s1 = calculateSalesTax(5, 0);
  assert.equal(s1.taxCoins, 0);
  assert.equal(s1.nextCarry, 5);

  const s2 = calculateSalesTax(5, s1.nextCarry);
  assert.equal(s2.taxCoins, 0);
  assert.equal(s2.nextCarry, 10);

  const s3 = calculateSalesTax(5, s2.nextCarry);
  assert.equal(s3.taxCoins, 0);
  assert.equal(s3.nextCarry, 15);

  const s4 = calculateSalesTax(5, s3.nextCarry);
  assert.equal(s4.taxCoins, 1);
  assert.equal(s4.nextCarry, 0);
});

test('Staged qualification envelope generation outside timings', async () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 10000 });

  const progressEvents = [];
  const staged = await stageStagedEnvelope(gateway, 16, {
    seed: 42,
    sleepTicks: async (ticks) => {
      // Mock tick sleep
    },
    onProgress: (p) => progressEvents.push(p.event),
  });

  assert.equal(staged.population, 16);
  assert.equal(staged.accountCount, 16);
  assert.ok(staged.saleCount >= 16 * 20);
  assert.ok(progressEvents.includes('staging_start'));
  assert.ok(progressEvents.includes('staging_complete'));

  // Verify master root was committed and accessible
  const masterRoot = gateway.getActiveMasterRoot();
  assert.ok(masterRoot);
  assert.equal(masterRoot.schemaVersion, 3);
  assert.equal(masterRoot.layout, 'cow_v1');

  // Verify account 0 has 20-receipt ring
  const acc0 = gateway.getAccount('acc_0000');
  assert.ok(acc0);
  assert.equal(acc0.receiptRing.length, 20);
});

test('Incremental async boot builder: tick metering, progress ticks, startup fencing', async () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 20000 });

  const tickEvents = [];
  const progressTicks = [];

  const mockSleep = async (ticks) => {
    tickEvents.push(ticks);
    // While bootstrapping is in progress, any transaction draft attempt must fail closed!
    assert.throws(
      () => gateway.beginTransactionDraft(100, 101),
      /BOOTSTRAP_IN_PROGRESS/
    );
  };

  const initialCategories = {
    econ_acc: [
      { accountId: 'acc_0001', coins: 1000, revision: 1 },
      { accountId: 'acc_0002', coins: 2000, revision: 1 },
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
  };

  const totals = {
    reserveDiamonds: 300,
    withdrawalBurnCoins: 0,
    marketTaxBurnCoins: 0,
    ticketBurnCoins: 0,
    otherFeeBurnCoins: 0,
    jobHeldCoins: 0,
    lotteryPotCoins: 0,
    lotteryReservedCoins: 0,
    lotteryClaimsCoins: 0,
    marketTaxSplitBit: 0,
  };

  const res = await gateway.initFreshChunked(1, initialCategories, totals, {
    sleepTicks: mockSleep,
    onProgress: (p) => progressTicks.push(p.event),
    publishBatchSize: 1,
  });

  assert.ok(res.masterRoot);
  assert.ok(res.meta);
  assert.ok(tickEvents.length > 0, 'Must have yielded ticks during boot');
  assert.ok(progressTicks.includes('boot_builder_start'));
  assert.ok(progressTicks.includes('boot_builder_complete'));

  // Once bootstrap is complete, execution fence is cleared and transactions can proceed
  assert.doesNotThrow(() => gateway.beginTransactionDraft(2, 3));
  gateway.rollbackDraft();

  // Cache was hydrated directly
  const loaded = gateway.getAccount('acc_0001');
  assert.ok(loaded);
  assert.equal(loaded.coins, 1000);
});

test('GC corrupt JSON or unreadable pinned page aborts ALL deletions (fail-closed)', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 25000 });

  gateway.initFresh(1, {
    econ_acc: [
      { accountId: 'acc_0001', coins: 500, revision: 1 },
      { accountId: 'acc_0002', coins: 500, revision: 1 },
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
  }, { reserveDiamonds: 100 });

  const currentRoot = gateway.getActiveMasterRoot();
  const orphanKey = 'econ_p_0_999999_abcd1234';
  storage.saveShard(orphanKey, JSON.stringify({ type: 'orphan', data: 'should_not_delete_on_corrupt' }));

  // Find a reachable leaf page and corrupt it in storage
  const accRootDesc = currentRoot.categoryRoots.econ_acc;
  assert.ok(accRootDesc && accRootDesc.pageKey);
  clearVerifiedPageCache();
  storage.saveShard(accRootDesc.pageKey, '{ corrupted_json_unreadable');

  // Run GC: must abort and sweep ZERO keys!
  const gcRes = runDualRootMarkSweepGC(storage, currentRoot, null, { maxDeletions: 100 });
  assert.equal(gcRes.aborted, true);
  assert.equal(gcRes.sweptKeys.length, 0);
  assert.ok(gcRes.reason && gcRes.reason.includes('traversal verification failed'));

  // Orphan page must NOT have been deleted
  assert.ok(storage.loadShard(orphanKey) !== null, 'Orphan must remain untouched when pinned subtree is unverified');
});

test('16KiB hard node ceiling enforcement on pack and load', () => {
  const keyAlloc = new MonotonicKeyAllocator(30000);

  // 1. packNode throws on node exceeding 16,384 bytes
  const largeEntries = [];
  for (let i = 0; i < 200; i++) {
    largeEntries.push({ key: `acc_${i}`, data: 'x'.repeat(100) });
  }
  const largeLeaf = { type: 'cow_leaf', category: 'econ_acc', depth: 1, entries: largeEntries };
  const rawLeaf = JSON.stringify(largeLeaf);
  const leafBytes = utf8ByteLength(rawLeaf);
  assert.ok(leafBytes > COW_CONSTANTS.MAX_PAGE_CEILING_BYTES);

  assert.throws(
    () => packNode('econ_acc', 1, largeLeaf, keyAlloc),
    /STORAGE_ERROR: Packed node for econ_acc exceeds 16KiB ceiling/
  );

  // 2. loadVerifiedPage throws on loaded shard exceeding 16,384 bytes
  const storage = createMemoryStorage();
  const oversizeKey = 'econ_p_1_30001_over16k';
  storage.saveShard(oversizeKey, JSON.stringify({ type: 'cow_leaf', padding: 'y'.repeat(17000) }));
  clearVerifiedPageCache();

  assert.throws(
    () => loadVerifiedPage(storage, oversizeKey),
    /exceeds 16KiB ceiling/
  );
});

test('Cold cache miss verified lookup fallback from tree', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 35000 });

  gateway.initFresh(1, {
    econ_acc: [
      { accountId: 'acc_cold_001', coins: 1234, revision: 1 },
      { accountId: 'acc_cold_002', coins: 5678, revision: 1 },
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
  }, { reserveDiamonds: 691 + 1 /* 1234+5678=6912 -> wait 6920 */ });

  // Simulate cold / partial cache by clearing the in-memory econ_acc map
  gateway.cache.get('econ_acc').clear();
  assert.equal(gateway.cache.get('econ_acc').size, 0);

  // getAccount must perform verified lookup fallback from tree, deep-freeze, and populate cache
  const loaded = gateway.getAccount('acc_cold_001');
  assert.ok(loaded);
  assert.equal(loaded.accountId, 'acc_cold_001');
  assert.equal(loaded.coins, 1234);
  assert.ok(Object.isFrozen(loaded));
  assert.equal(gateway.cache.get('econ_acc').size, 1);

  // Second lookup is cached
  const cached = gateway.getAccount('acc_cold_001');
  assert.equal(cached, loaded);
});

test('Segmented receipt details resolution and explicit error on missing receipt', () => {
  const storage = createMemoryStorage();
  const keyAlloc = new MonotonicKeyAllocator(40000);

  // Create a large receipt that segments
  const largeReceipt = {
    saleId: 'sal_seg_001',
    buyerAccountId: 'acc_0001',
    sellerAccountId: 'acc_0002',
    priceCoins: 50,
    taxCoins: 2,
    details: 'Z'.repeat(5000), // > 4096 bytes
  };
  assert.ok(requiresSegmentation(largeReceipt));

  const { descriptor, segmentPages } = segmentRecord('sal_seg_001', largeReceipt, 1, keyAlloc);
  for (const sp of segmentPages) {
    storage.saveShard(sp.key, sp.raw);
  }

  // Build sale category tree containing this segmented descriptor
  const outPages = [];
  const saleRootDesc = buildTreeFromEntries('econ_sale', 1, [descriptor], keyAlloc, outPages);
  for (const p of outPages) storage.saveShard(p.key, p.raw);

  // Account referencing this segmented receipt
  const account = {
    accountId: 'acc_0002',
    receiptRing: ['sal_seg_001'],
  };

  const resolved = resolveAccountReceipts(storage, saleRootDesc, account);
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].saleId, 'sal_seg_001');
  assert.equal(resolved[0].details.length, 5000);

  // Missing receipt ID throws explicit error
  const badAccount = {
    accountId: 'acc_0002',
    receiptRing: ['sal_missing_999'],
  };
  assert.throws(
    () => resolveAccountReceipts(storage, saleRootDesc, badAccount),
    /RECEIPT_RESOLUTION_ERROR: Missing receipt 'sal_missing_999'/
  );
});

test('Small and large population job slots zero overflow (<= 54 slots per stall)', async () => {
  const storage = createMemoryStorage();

  // Test pop 16
  const gw16 = new StorageGateway(storage, { initialSeqHWM: 45000 });
  const staged16 = await stageStagedEnvelope(gw16, 16);
  assert.equal(staged16.stallCount, 20);

  // Count slots per stall
  const jobSlotsPerStall = new Map();
  const jobMap = gw16.cache.get('econ_job');
  for (const job of jobMap.values()) {
    const sId = job.stallId;
    const count = (jobSlotsPerStall.get(sId) || 0) + job.jobSlots.length;
    jobSlotsPerStall.set(sId, count);

    // Assert each slot index is 0..53
    for (const slot of job.jobSlots) {
      assert.ok(slot.slotIndex >= 0 && slot.slotIndex < 54);
      assert.equal(slot.slotKey, `${sId}_job_${slot.slotIndex}`);
    }
  }

  for (const [stallId, count] of jobSlotsPerStall.entries()) {
    assert.equal(count, 54, `Stall ${stallId} must have exactly 54 job slots`);
  }
});

test('Real monetary invariant: pendingCoins, funded job verification, lottery verification, safe integers', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 50000 });

  gateway.initFresh(1, {
    econ_acc: [
      { accountId: 'acc_0001', coins: 900, pendingCoins: 100, revision: 1 }, // 1000 total C
      { accountId: 'acc_0002', coins: 1000, pendingCoins: 0, revision: 1 },
    ],
    econ_stl: [],
    econ_lot: [],
    econ_rec: [],
    econ_op: [],
    econ_job: [
      {
        jobId: 'job_0001',
        status: 'OPEN',
        jobSlots: [
          { slotIndex: 0, escrowCoins: 10, status: 'OPEN' },
          { slotIndex: 1, escrowCoins: 10, status: 'OPEN' },
        ],
      },
    ],
    econ_tpl: [],
    econ_sale: [],
    econ_ret: [],
    econ_lottery: [
      { type: 'ACTIVE_ROUND', roundId: 1, potCoins: 100, reservedCoins: 0 },
      { type: 'WINNER_CLAIM', claimId: 'clm_1', status: 'PROTECTED', prizeCoins: 100 },
    ],
  }, {
    jobHeldCoins: 20, // matches 2 * 10
    lotteryPotCoins: 100,
    lotteryReservedCoins: 0,
    lotteryClaimsCoins: 100, // matches clm_1
    withdrawalBurnCoins: 0,
    marketTaxBurnCoins: 0,
    ticketBurnCoins: 0,
    otherFeeBurnCoins: 0,
    reserveDiamonds: 222, // (2000 C + 20 J + 200 L) = 2220 / 10 = 222
  });

  // Valid assertion
  const cons = gateway.assertConservation('BASE_VALID');
  assert.equal(cons.C, 2000); // 900 + 100 + 1000
  assert.equal(cons.J, 20);
  assert.equal(cons.L, 200);
  assert.equal(cons.totalLiabilities, 2220);

  // 1. Tweak job escrow via draft totals so it doesn't match funded jobs
  gateway.beginTransactionDraft(2, 3);
  gateway.stageTotals({ jobHeldCoins: 999 });
  assert.throws(
    () => gateway.assertConservation('JOB_MISMATCH'),
    /actual funded job slots\(20\) !== root\.jobHeldCoins\(999\)/
  );
  gateway.rollbackDraft();

  // 2. Tweak lottery pot via draft totals
  gateway.beginTransactionDraft(2, 3);
  gateway.stageTotals({ lotteryPotCoins: 999 });
  assert.throws(
    () => gateway.assertConservation('LOTTERY_MISMATCH'),
    /Lottery pot mismatch/
  );
  gateway.rollbackDraft();

  // 3. Inject negative coins via draft
  gateway.beginTransactionDraft(2, 3);
  gateway.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: -50, revision: 2 });
  assert.throws(
    () => gateway.assertConservation('NEGATIVE_COINS'),
    /Negative or non-safe coins/
  );
  gateway.rollbackDraft();

  // Negative coins in cache check
  const badGateway = new StorageGateway(storage, { initialSeqHWM: 55000 });
  badGateway.initFromRoot({
    type: 'master_root',
    schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
    layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
    generation: 1,
    reserveDiamonds: 100,
    jobHeldCoins: 0,
    lotteryPotCoins: 0,
    lotteryReservedCoins: 0,
    lotteryClaimsCoins: 0,
    withdrawalBurnCoins: 0,
    marketTaxBurnCoins: 0,
    ticketBurnCoins: 0,
    otherFeeBurnCoins: 0,
    categoryRoots: {},
  }, { schemaVersion: 3, layout: 'cow_v1', currentRootKey: 'k', generation: 1 });
  badGateway.cache.get('econ_acc').set('acc_neg', { accountId: 'acc_neg', coins: -10 });
  assert.throws(
    () => badGateway.assertConservation('NEGATIVE_COINS'),
    /Negative or non-safe coins/
  );

  badGateway.cache.get('econ_acc').set('acc_neg', { accountId: 'acc_neg', coins: 1.5 });
  assert.throws(
    () => badGateway.assertConservation('NON_SAFE_COINS'),
    /Negative or non-safe coins/
  );
});

test('Balanced funds fixture without arbitrary pad (otherFeeBurnCoins === 0)', async () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 60000 });

  const staged = await stageStagedEnvelope(gateway, 16);
  assert.equal(staged.totals.otherFeeBurnCoins, 0);

  const root = gateway.getActiveMasterRoot();
  assert.equal(root.otherFeeBurnCoins, 0);

  // Exact conservation verified
  const cons = gateway.assertConservation('BALANCED_FUNDS_TEST');
  assert.equal(cons.totalLiabilities, 10 * cons.R);
});

test('Restart publication state loads and verifies BOTH CURRENT and PREVIOUS roots', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 65000 });

  gateway.initFresh(1, {
    econ_acc: [{ accountId: 'acc_0001', coins: 1000, revision: 1 }],
    econ_stl: [],
    econ_lot: [],
    econ_rec: [],
    econ_op: [],
    econ_job: [],
    econ_tpl: [],
    econ_sale: [],
    econ_ret: [],
    econ_lottery: [],
  }, { reserveDiamonds: 100 });

  // Commit intent and final to create both CURRENT and PREVIOUS roots
  gateway.beginTransactionDraft(2, 3);
  gateway.stageIntentRecord('econ_op', 'op_1', { opId: 'op_1', type: 'TEST', status: 'INTENT' });
  gateway.commitIntent();

  gateway.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 1000, revision: 2 });
  gateway.commitFinal();

  // Recover state: must load and verify both CURRENT and PREVIOUS
  const recovered = recoverPublicationState(storage);
  assert.ok(recovered);
  assert.ok(recovered.masterRoot);
  assert.ok(recovered.previousMasterRoot);
  assert.equal(recovered.meta.generation, 3);
  assert.equal(recovered.previousMasterRoot.generation, 2);

  // Corrupt previousMasterRoot shard in storage: recovery must fail closed!
  clearVerifiedPageCache();
  storage.saveShard(recovered.meta.previousRootKey, '{ corrupted_json_root');
  assert.throws(
    () => recoverPublicationState(storage),
    /RECOVERY_ERROR: Corrupted previous master root/
  );
});

test('All 11 workflows execute 5 consecutive samples in order with two-commit lifecycle and conservation C+J+L+B=10R', async () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 70000 });

  await stageStagedEnvelope(gateway, 16);

  const pop = 16;
  const samplesPerWf = 5;

  for (let wfIdx = 0; wfIdx < WORKFLOW_NAMES.length; wfIdx++) {
    const wf = WORKFLOW_NAMES[wfIdx];

    for (let s = 0; s < samplesPerWf; s++) {
      const sampleIndex = wfIdx * samplesPerWf + s;
      const genIntent = pop * 1000 + sampleIndex * 2 + 1;
      const genFinal = pop * 1000 + sampleIndex * 2 + 2;

      // Authoritative pre-commit monetary conservation check
      gateway.assertConservation(`PRE_${wf}_s${s}`);

      gateway.beginTransactionDraft(genIntent, genFinal);

      const ctx = {
        pop,
        sampleIndex: s,
        genIntent,
        genFinal,
        timestamp: 1700000000000 + sampleIndex * 1000,
        accAId: 'acc_0000',
        accBId: 'acc_0001',
      };

      // INTENT: stage op journal, verify balances unchanged
      buildWorkflowIntent(gateway, wf, ctx);

      const intentRes = gateway.commitIntent();
      assert.equal(intentRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
      assert.equal(intentRes.meta.phase, 'INTENT');
      assert.equal(intentRes.meta.generation, genIntent);

      // Monetary conservation must hold with zero balance mutations!
      gateway.assertConservation(`POST_INTENT_${wf}_s${s}`);

      // FINAL: stage workflow mutations
      buildWorkflowFinal(gateway, wf, ctx);

      const finalRes = gateway.commitFinal();
      assert.equal(finalRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
      assert.equal(finalRes.meta.phase, 'FINAL');
      assert.equal(finalRes.meta.generation, genFinal);
      assert.ok(finalRes.meta.generation > intentRes.meta.generation);

      // Monetary conservation must hold strictly after final commit!
      gateway.assertConservation(`POST_FINAL_${wf}_s${s}`);
    }
  }

  // Verify duplicate claim attempt returns prior result with no charge/mint
  const claimCtx = { pop: 16, sampleIndex: 0, genIntent: 99991, genFinal: 99992, timestamp: 1700000099000, accAId: 'acc_0000', accBId: 'acc_0001' };
  const accABefore = gateway.getAccount('acc_0000').coins;
  gateway.beginTransactionDraft(99991, 99992);
  buildWorkflowIntent(gateway, 'draw_prize_claim', claimCtx);
  gateway.commitIntent();
  buildWorkflowFinal(gateway, 'draw_prize_claim', claimCtx);
  gateway.commitFinal();
  const accAAfter = gateway.getAccount('acc_0000').coins;
  assert.equal(accAAfter, accABefore, 'Duplicate claim attempt must not mint or credit coins');
  gateway.assertConservation('DUPLICATE_CLAIM_NO_OP');
});

test('Offline credit workflow: INTENT leaves balances unchanged, FINAL credits pendingCoins, C+J+L+B=10R conserved', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 80000 });

  const initialAccs = [
    { accountId: 'acc_0001', coins: 1000, pendingCoins: 0, revision: 1, receiptRing: [] },
    { accountId: 'acc_0002', coins: 500, pendingCoins: 0, revision: 1, receiptRing: [] },
  ];
  // C = 1500, R = 150
  gateway.initFresh(1, { econ_acc: initialAccs }, {
    reserveDiamonds: 150,
    withdrawalBurnCoins: 0,
    marketTaxBurnCoins: 0,
    ticketBurnCoins: 0,
    otherFeeBurnCoins: 0,
    jobHeldCoins: 0,
    lotteryPotCoins: 0,
    lotteryReservedCoins: 0,
    lotteryClaimsCoins: 0,
  });

  gateway.assertConservation('PRE_OFFLINE_CREDIT');

  // INTENT commit: record intent op
  gateway.beginTransactionDraft(2, 3);
  gateway.stageIntentRecord('econ_op', 'op_off_1', {
    opId: 'op_off_1',
    type: 'OFFLINE_CREDIT',
    status: 'INTENT',
    senderId: 'acc_0001',
    recipientId: 'acc_0002',
    amount: 250,
  });

  const intentRes = gateway.commitIntent();
  assert.equal(intentRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
  assert.equal(intentRes.meta.phase, 'INTENT');

  // Balances and pendingCoins must remain untouched at INTENT!
  assert.equal(gateway.getAccount('acc_0001').coins, 1000);
  assert.equal(gateway.getAccount('acc_0002').coins, 500);
  assert.equal(gateway.getAccount('acc_0002').pendingCoins, 0);
  gateway.assertConservation('POST_INTENT_OFFLINE_CREDIT');

  // FINAL commit: debit acc_0001 coins, credit acc_0002 pendingCoins
  gateway.stageRecord('econ_acc', 'acc_0001', {
    ...gateway.getAccount('acc_0001'),
    coins: 750, // 1000 - 250
    revision: 2,
  });
  gateway.stageRecord('econ_acc', 'acc_0002', {
    ...gateway.getAccount('acc_0002'),
    pendingCoins: 250, // Offline credit pending
    revision: 2,
  });
  gateway.stageRecord('econ_op', 'op_off_1', {
    opId: 'op_off_1',
    type: 'OFFLINE_CREDIT',
    status: 'COMMITTED',
    senderId: 'acc_0001',
    recipientId: 'acc_0002',
    amount: 250,
  });

  const finalRes = gateway.commitFinal();
  assert.equal(finalRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
  assert.equal(finalRes.meta.phase, 'FINAL');

  // C = 750 (acc1) + 500 (acc2 coins) + 250 (acc2 pending) = 1500 = 10 * 150!
  const postFinal = gateway.assertConservation('POST_FINAL_OFFLINE_CREDIT');
  assert.equal(postFinal.C, 1500);
  assert.equal(gateway.getAccount('acc_0001').coins, 750);
  assert.equal(gateway.getAccount('acc_0002').coins, 500);
  assert.equal(gateway.getAccount('acc_0002').pendingCoins, 250);

  // Subsequent transaction: settle pendingCoins when player comes online
  gateway.beginTransactionDraft(4, 5);
  gateway.stageIntentRecord('econ_op', 'op_settle_1', { opId: 'op_settle_1', type: 'SETTLE_PENDING', status: 'INTENT' });
  gateway.commitIntent();

  gateway.stageRecord('econ_acc', 'acc_0002', {
    ...gateway.getAccount('acc_0002'),
    coins: 750, // 500 + 250
    pendingCoins: 0,
    revision: 3,
  });
  gateway.stageRecord('econ_op', 'op_settle_1', { opId: 'op_settle_1', type: 'SETTLE_PENDING', status: 'COMMITTED' });
  gateway.commitFinal();

  const postSettle = gateway.assertConservation('POST_SETTLE_PENDING');
  assert.equal(postSettle.C, 1500);
  assert.equal(gateway.getAccount('acc_0002').coins, 750);
  assert.equal(gateway.getAccount('acc_0002').pendingCoins, 0);
});

test('Async boot builder yields across record encoding, leaf packing, ancestor index levels, and cache hydration', async () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 85000 });

  let tickSleeps = 0;
  const progressEvents = [];

  const trackingSleep = async (ticks) => {
    tickSleeps += ticks;
    // Verify fail-closed startup fencing during boot
    assert.throws(
      () => gateway.beginTransactionDraft(10, 11),
      /BOOTSTRAP_IN_PROGRESS/
    );
  };

  // Create 120 accounts to trigger multiple record encoding chunk steps (every 50 records)
  // and multiple leaf packing and index node steps (batchSize = 4)
  const accounts = [];
  for (let i = 0; i < 120; i++) {
    accounts.push({
      accountId: `acc_${i.toString().padStart(4, '0')}`,
      coins: 1000,
      revision: 1,
    });
  }

  const res = await gateway.initFreshChunked(1, { econ_acc: accounts }, { reserveDiamonds: 12000 }, {
    sleepTicks: trackingSleep,
    onProgress: (p) => progressEvents.push(p.event),
    publishBatchSize: 4,
  });

  assert.ok(res.masterRoot);
  assert.ok(res.meta);
  assert.ok(tickSleeps >= 3, `Expected at least 3 tick yields, got ${tickSleeps}`);
  assert.ok(progressEvents.includes('boot_builder_start'));
  assert.ok(progressEvents.includes('boot_leaf_step'));
  assert.ok(progressEvents.includes('boot_category_complete'));
  assert.ok(progressEvents.includes('boot_builder_complete'));

  // After complete bootstrap, fence is cleared and draft can start
  assert.doesNotThrow(() => gateway.beginTransactionDraft(2, 3));
  gateway.rollbackDraft();

  // In-memory cache directly hydrated
  assert.equal(gateway.getAccount('acc_0000').coins, 1000);
  assert.equal(gateway.getAccount('acc_0119').coins, 1000);
});

test('Exact 256 envelope facts: 20 stalls, 3240 buffer, 1080 job slots, column ownership capped at 20 stalls', async () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 90000 });

  let ticks = 0;
  const staged = await stageStagedEnvelope(gateway, 256, {
    seed: 999,
    sleepTicks: async () => { ticks++; },
  });

  assert.equal(staged.population, 256);
  assert.equal(staged.accountCount, 256);
  assert.equal(staged.stallCount, 20);
  assert.equal(staged.saleCount, 5120); // 256 * 20
  assert.equal(staged.jobCount, 1000);
  assert.equal(staged.totals.otherFeeBurnCoins, 0); // No arbitrary burn pad!
  assert.equal(staged.totals.jobHeldCoins, 10800); // 1080 slots * 10 coins

  // Buffer slots count across 20 stalls: 20 * 162 = 3240
  let totalBufSlots = 0;
  for (let s = 0; s < 20; s++) {
    const stl = gateway.getStall(`stall_${s.toString().padStart(3, '0')}`);
    assert.ok(stl);
    assert.equal(stl.bufferSlots.length, 162);
    totalBufSlots += stl.bufferSlots.length;
  }
  assert.equal(totalBufSlots, 3240);

  // Job slots count across 20 stalls: 20 * 54 = 1080
  const jobMap = gateway.cache.get('econ_job');
  assert.equal(jobMap.size, 1000);
  let totalJobSlots = 0;
  for (const job of jobMap.values()) {
    totalJobSlots += job.jobSlots.length;
  }
  assert.equal(totalJobSlots, 1080);

  // Column ownership: only first 20 accounts have assignedColumnId
  const accMap = gateway.cache.get('econ_acc');
  assert.equal(accMap.size, 256);
  for (let i = 0; i < 256; i++) {
    const acc = accMap.get(`acc_${i.toString().padStart(4, '0')}`);
    assert.ok(acc);
    if (i < 20) {
      assert.equal(acc.assignedColumnId, `col_${i.toString().padStart(2, '0')}`);
    } else {
      assert.equal(acc.assignedColumnId, null, `Account ${acc.accountId} must have null assignedColumnId`);
    }
  }

  // 1024-byte boundary receipts in econ_sale
  const saleMap = gateway.cache.get('econ_sale');
  assert.equal(saleMap.size, 5120);
  const sampleSale = saleMap.get('sal_acc_0000_0');
  assert.ok(sampleSale);
  assert.equal(utf8ByteLength(JSON.stringify(sampleSale)), 1024);

  // Conservation verified
  gateway.assertConservation('ENVELOPE_256_CONSERVATION');
});

test('MonotonicKeyAllocator guarantees zero sequence collision across simulated restarts and orphan drafts', () => {
  const storage = createMemoryStorage();
  const keyAlloc = new MonotonicKeyAllocator(95000);

  const k1 = keyAlloc.allocatePageKey(1, '{"v":1}');
  const k2 = keyAlloc.allocatePageKey(1, '{"v":2}');
  storage.saveShard(k1, '{"v":1}');
  storage.saveShard(k2, '{"v":2}');

  // Inject orphan keys from an interrupted draft in generation 2
  const orphanKey1 = 'econ_p_2_95010_abcd1234';
  const orphanKey2 = 'econ_p_2_95055_deadbeef';
  storage.saveShard(orphanKey1, '{"orphan":1}');
  storage.saveShard(orphanKey2, '{"orphan":2}');

  // Restart recovery: recover sequence HWM across all keys
  const recoveredHWM = recoverSeqHWM(storage, [k1, k2, orphanKey1, orphanKey2]);
  assert.equal(recoveredHWM, 95055);

  const restartedAlloc = new MonotonicKeyAllocator(recoveredHWM);
  const nextKey = restartedAlloc.allocatePageKey(3, '{"v":3}');
  const parsed = parseKey(nextKey);
  assert.equal(parsed.sequence, 95056);
  assert.ok(parsed.sequence > 95055);
  assert.equal(storage.loadShard(nextKey), null, 'New key cannot collide with orphan keys');
});

test('Astral plane surrogate characters across segment boundaries preserve byte length and checksum', () => {
  const keyAlloc = new MonotonicKeyAllocator(99000);
  const storage = createMemoryStorage();

  // Create a record with 4-byte astral characters exactly at chunk boundaries
  const astralPadding = '🦊💰💎✨'.repeat(250); // 1000 astral emojis = 4000 bytes
  const boundaryManifest = {
    manifestId: 'ret_astral_001',
    title: '§6Astral_Treasure_Manifest_𠮷野家_🦊',
    itemCount: 162,
    payload: astralPadding + '\u{20000}\u{20001}\u{20002}' + 'A'.repeat(5000),
  };

  assert.ok(requiresSegmentation(boundaryManifest));
  const { descriptor, segmentPages } = segmentRecord('ret_astral_001', boundaryManifest, 1, keyAlloc);

  for (const sp of segmentPages) {
    assert.ok(sp.byteLength <= COW_CONSTANTS.MAX_SEGMENT_BYTES);
    storage.saveShard(sp.key, sp.raw);
  }

  const reassembled = reassembleSegmentedRecord(descriptor, storage);
  assert.equal(reassembled.manifestId, 'ret_astral_001');
  assert.equal(reassembled.payload, boundaryManifest.payload);
  assert.equal(computeChecksum(JSON.stringify(reassembled)), computeChecksum(JSON.stringify(boundaryManifest)));
});

test('Ticket sixth sample, replay, and closed round negative cases enforce state and zero money mutation', async () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 110000 });
  await stageStagedEnvelope(gateway, 16);

  const pop = 16;
  const accAId = 'acc_0000';
  const accBId = 'acc_0001';

  // Buy 5 valid tickets (samples 0..4) for acc_0000 in round 2
  const coinsInitial = gateway.getAccount(accAId).coins;
  const burnInitial = gateway.getTotals().ticketBurnCoins;

  for (let s = 0; s < 5; s++) {
    const ctx = {
      pop,
      sampleIndex: s,
      genIntent: 200000 + s * 2 + 1,
      genFinal: 200000 + s * 2 + 2,
      timestamp: 1700000000000 + s * 1000,
      accAId,
      accBId,
      roundId: 2,
    };
    gateway.beginTransactionDraft(ctx.genIntent, ctx.genFinal);
    buildWorkflowIntent(gateway, 'lottery_ticket_burn', ctx);
    gateway.commitIntent();
    buildWorkflowFinal(gateway, 'lottery_ticket_burn', ctx);
    gateway.commitFinal();
  }

  // After 5 valid tickets: exactly 25 coins debited, 25 coins burned, 5 tickets recorded
  assert.equal(gateway.getAccount(accAId).coins, coinsInitial - 25);
  assert.equal(gateway.getTotals().ticketBurnCoins, burnInitial + 25);
  assert.equal(getAccountTicketCount(gateway, 2, accAId), 5);
  gateway.assertConservation('POST_5_TICKETS_VALID');

  const coinsAfterFive = gateway.getAccount(accAId).coins;
  const burnAfterFive = gateway.getTotals().ticketBurnCoins;
  const entriesAfterFive = getAccountTicketCount(gateway, 2, accAId);

  // 1. Sixth sample attempt (sampleIndex = 5): must be REJECTED with zero mutation
  const sixthCtx = {
    pop,
    sampleIndex: 5,
    genIntent: 200021,
    genFinal: 200022,
    timestamp: 1700000006000,
    accAId,
    accBId,
    roundId: 2,
  };
  gateway.beginTransactionDraft(sixthCtx.genIntent, sixthCtx.genFinal);
  const sixthIntentJournal = buildWorkflowIntent(gateway, 'lottery_ticket_burn', sixthCtx);
  assert.ok(sixthIntentJournal.includes('REJECTED'));
  gateway.commitIntent();

  const sixthFinalJournal = buildWorkflowFinal(gateway, 'lottery_ticket_burn', sixthCtx);
  assert.ok(sixthFinalJournal.includes('REJECTED'));
  assert.ok(sixthFinalJournal.includes('OVERCAP'));
  gateway.commitFinal();

  // Full balance, fee/burn, entries remain 100% UNCHANGED
  assert.equal(gateway.getAccount(accAId).coins, coinsAfterFive, 'Sixth sample must NOT debit coins');
  assert.equal(gateway.getTotals().ticketBurnCoins, burnAfterFive, 'Sixth sample must NOT increment ticketBurnCoins');
  assert.equal(getAccountTicketCount(gateway, 2, accAId), entriesAfterFive, 'Sixth sample must NOT add ticket entry');
  gateway.assertConservation('POST_SIXTH_SAMPLE_REJECTED');

  // 2. Replay attempt: retry same sample 0 with identical ticketId
  const replayCtx = {
    pop,
    sampleIndex: 0, // ticket_burst_16_0 already committed
    genIntent: 200023,
    genFinal: 200024,
    timestamp: 1700000007000,
    accAId,
    accBId,
    roundId: 2,
  };
  gateway.beginTransactionDraft(replayCtx.genIntent, replayCtx.genFinal);
  const replayIntentJournal = buildWorkflowIntent(gateway, 'lottery_ticket_burn', replayCtx);
  assert.ok(replayIntentJournal.includes('REPLAY'));
  gateway.commitIntent();

  const replayFinalJournal = buildWorkflowFinal(gateway, 'lottery_ticket_burn', replayCtx);
  assert.ok(replayFinalJournal.includes('REPLAY'));
  gateway.commitFinal();

  // Full balance, fee/burn, entries remain 100% UNCHANGED
  assert.equal(gateway.getAccount(accAId).coins, coinsAfterFive, 'Replay retry must NOT debit coins');
  assert.equal(gateway.getTotals().ticketBurnCoins, burnAfterFive, 'Replay retry must NOT increment ticketBurnCoins');
  assert.equal(getAccountTicketCount(gateway, 2, accAId), entriesAfterFive, 'Replay retry must NOT add ticket entry');
  gateway.assertConservation('POST_REPLAY_SAMPLE_REJECTED');

  // 3. Closed round attempt: round 999 does not exist / closed
  const closedCtx = {
    pop,
    sampleIndex: 9,
    genIntent: 200025,
    genFinal: 200026,
    timestamp: 1700000008000,
    accAId,
    accBId,
    roundId: 999,
  };
  gateway.beginTransactionDraft(closedCtx.genIntent, closedCtx.genFinal);
  const closedIntentJournal = buildWorkflowIntent(gateway, 'lottery_ticket_burn', closedCtx);
  assert.ok(closedIntentJournal.includes('REJECTED'));
  gateway.commitIntent();

  const closedFinalJournal = buildWorkflowFinal(gateway, 'lottery_ticket_burn', closedCtx);
  assert.ok(closedFinalJournal.includes('REJECTED'));
  assert.ok(closedFinalJournal.includes('ROUND_CLOSED'));
  gateway.commitFinal();

  // Full balance, fee/burn, entries remain 100% UNCHANGED
  assert.equal(gateway.getAccount(accAId).coins, coinsAfterFive, 'Closed round must NOT debit coins');
  assert.equal(gateway.getTotals().ticketBurnCoins, burnAfterFive, 'Closed round must NOT increment ticketBurnCoins');
  assert.equal(getAccountTicketCount(gateway, 999, accAId), 0);
  gateway.assertConservation('POST_CLOSED_ROUND_REJECTED');
});

test('Buy fixture credits seller pendingCoins and preserves fractional tax carry and receipt ring', async () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 120000 });
  await stageStagedEnvelope(gateway, 16);

  const pop = 16;
  const accAId = 'acc_0000'; // buyer
  const accBId = 'acc_0001'; // seller

  const buyerBefore = gateway.getAccount(accAId);
  const sellerBefore = gateway.getAccount(accBId);
  const totalsBefore = gateway.getTotals();

  const ctx = {
    pop,
    sampleIndex: 0,
    genIntent: 210001,
    genFinal: 210002,
    timestamp: 1700000010000,
    accAId,
    accBId,
  };

  gateway.beginTransactionDraft(ctx.genIntent, ctx.genFinal);
  buildWorkflowIntent(gateway, 'buy_receipt_restock', ctx);
  gateway.commitIntent();

  // At INTENT: balances must be completely unchanged
  assert.equal(gateway.getAccount(accAId).coins, buyerBefore.coins);
  assert.equal(gateway.getAccount(accBId).coins, sellerBefore.coins);
  assert.equal(gateway.getAccount(accBId).pendingCoins, sellerBefore.pendingCoins ?? 0);
  gateway.assertConservation('POST_BUY_INTENT');

  buildWorkflowFinal(gateway, 'buy_receipt_restock', ctx);
  gateway.commitFinal();

  const buyerAfter = gateway.getAccount(accAId);
  const sellerAfter = gateway.getAccount(accBId);
  const totalsAfter = gateway.getTotals();

  // Buyer debited 45 coins
  assert.equal(buyerAfter.coins, buyerBefore.coins - 45);

  // Seller AVAILABLE coins must NOT increase directly!
  assert.equal(sellerAfter.coins, sellerBefore.coins, 'Seller available coins must NOT increase directly upon buy');

  // Seller pendingCoins must receive net proceeds (price 45 - tax 2 = 43 net)
  const { taxCoins, nextCarry } = calculateSalesTax(45, sellerBefore.taxCarry ?? 0);
  const netCoins = 45 - taxCoins;
  assert.equal(sellerAfter.pendingCoins, (sellerBefore.pendingCoins ?? 0) + netCoins);
  assert.equal(sellerAfter.taxCarry, nextCarry);

  // Seller receiptRing must include the new sale receipt
  assert.ok(sellerAfter.receiptRing.includes(`sal_burst_${pop}_0`));

  // Resolved receipt matches saleRecord in econ_sale
  const resolved = resolveAccountReceipts(
    storage,
    gateway.getActiveMasterRoot().categoryRoots.econ_sale,
    sellerAfter
  );
  assert.ok(resolved.length > 0);
  assert.equal(resolved[resolved.length - 1].saleId, `sal_burst_${pop}_0`);

  // Monetary conservation C + J + L + B = 10R holds strictly
  gateway.assertConservation('POST_BUY_FINAL_PENDING');
});

test('Incremental GC session with bounded work budgets, mark queue stepping, and sweep cursor', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 130000 });

  gateway.initFresh(1, {
    econ_acc: [
      { accountId: 'acc_0001', coins: 500, revision: 1 },
      { accountId: 'acc_0002', coins: 500, revision: 1 },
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
  }, { reserveDiamonds: 100 });

  const currentRoot = gateway.getActiveMasterRoot();
  const orphanKey1 = 'econ_p_1_99991_orphan1';
  const orphanKey2 = 'econ_p_1_99992_orphan2';
  storage.saveShard(orphanKey1, '{"orphan":1}');
  storage.saveShard(orphanKey2, '{"orphan":2}');

  const session = new GCSession(storage);
  assert.equal(session.phase, 'IDLE');

  // Step 1: Start GC cycle with tiny mark budget of 1 step
  const slice1 = runDualRootMarkSweepGC(storage, currentRoot, null, {
    session,
    incremental: true,
    markBudget: 1,
    maxDeletions: 1,
    batchSize: 10,
  });

  assert.equal(slice1.phase, 'MARK');
  assert.equal(slice1.hasMore, true);
  assert.equal(slice1.sweptKeys.length, 0, 'No keys can be swept during MARK phase');
  assert.ok(session.markSteps >= 1);

  // Step through mark until phase transitions to SWEEP
  let loopCount = 0;
  while (session.phase === 'MARK' && loopCount < 50) {
    loopCount++;
    runDualRootMarkSweepGC(storage, currentRoot, null, {
      session,
      incremental: true,
      markBudget: 2,
    });
  }
  assert.equal(session.phase, 'SWEEP', 'Mark queue should be drained and transitioned to SWEEP');

  // Step sweep with tiny maxDeletions of 1 key
  const sweepSlice1 = runDualRootMarkSweepGC(storage, currentRoot, null, {
    session,
    incremental: true,
    batchSize: 20,
    maxDeletions: 1,
  });

  assert.equal(sweepSlice1.sweptKeys.length, 1);
  const firstSwept = sweepSlice1.sweptKeys[0];
  assert.ok(firstSwept === orphanKey1 || firstSwept === orphanKey2);
  assert.equal(storage.loadShard(firstSwept), null);

  // Finish remaining sweep
  while (session.phase === 'SWEEP' && loopCount < 100) {
    loopCount++;
    runDualRootMarkSweepGC(storage, currentRoot, null, {
      session,
      incremental: true,
      batchSize: 20,
      maxDeletions: 5,
    });
  }

  assert.equal(session.phase, 'IDLE', 'GC cycle should complete to IDLE');
  assert.equal(storage.loadShard(orphanKey1), null);
  assert.equal(storage.loadShard(orphanKey2), null);

  // Reachable pages from currentRoot must be intact
  for (const pageKey of collectReachablePageKeys(storage, currentRoot)) {
    assert.ok(storage.loadShard(pageKey) !== null, `Reachable page ${pageKey} must remain intact`);
  }
});

test('GC interleaved new root: publish-root changes during active GC session never delete newly pinned refs', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 140000 });

  gateway.initFresh(1, {
    econ_acc: [{ accountId: 'acc_0001', coins: 1000, revision: 1 }],
    econ_stl: [],
    econ_lot: [],
    econ_rec: [],
    econ_op: [],
    econ_job: [],
    econ_tpl: [],
    econ_sale: [],
    econ_ret: [],
    econ_lottery: [],
  }, { reserveDiamonds: 100 });

  const root1 = gateway.getActiveMasterRoot();
  const session = new GCSession(storage);

  // Start mark on root 1
  runDualRootMarkSweepGC(storage, root1, null, {
    session,
    incremental: true,
    markBudget: 1,
  });
  assert.equal(session.phase, 'MARK');

  // Concurrently commit a new transaction producing root 2
  gateway.beginTransactionDraft(2, 3);
  gateway.stageIntentRecord('econ_op', 'op_new_root', { opId: 'op_new_root', type: 'TEST', status: 'INTENT' });
  gateway.commitIntent();
  gateway.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 1000, revision: 2 });
  gateway.commitFinal();

  const root2 = gateway.getActiveMasterRoot();
  assert.notEqual(root2.pageKey, root1.pageKey);

  // Insert an orphan page that SHOULD be swept
  const trueOrphan = 'econ_p_2_88888_true_orphan';
  storage.saveShard(trueOrphan, '{"orphan":true}');

  // Run GC session passing the newly published root2
  // Session must detect new root, pin root2 and its category roots, and transition/queue mark
  let safetyLoop = 0;
  while (session.phase !== 'IDLE' && safetyLoop < 100) {
    safetyLoop++;
    runDualRootMarkSweepGC(storage, root2, root1, {
      session,
      incremental: true,
      markBudget: 10,
      maxDeletions: 10,
      batchSize: 20,
    });
  }

  assert.equal(session.phase, 'IDLE');

  // True orphan was swept
  assert.equal(storage.loadShard(trueOrphan), null);

  // Newly published root2 and ALL its reachable pages MUST be preserved!
  const root2Keys = collectReachablePageKeys(storage, root2);
  assert.ok(root2Keys.size > 0);
  for (const k of root2Keys) {
    assert.ok(storage.loadShard(k) !== null, `Newly published page ${k} must NOT be deleted by GC`);
  }
});

test('GC scoped cache isolation: cross-store isolation and checksum mismatch detection', () => {
  const storeA = createMemoryStorage();
  const storeB = createMemoryStorage();

  const gwA = new StorageGateway(storeA, { initialSeqHWM: 150000 });
  const gwB = new StorageGateway(storeB, { initialSeqHWM: 150000 });

  const initialAccs = [{ accountId: 'acc_0001', coins: 1000, revision: 1 }];
  gwA.initFresh(1, { econ_acc: initialAccs }, { reserveDiamonds: 100 });
  gwB.initFresh(1, { econ_acc: initialAccs }, { reserveDiamonds: 100 });

  const rootA = gwA.getActiveMasterRoot();
  const rootB = gwB.getActiveMasterRoot();

  // Warm up storeA cache
  const reachableA = collectReachablePageKeys(storeA, rootA);
  assert.equal(reachableA.verified, true);

  // Corrupt a page in storeB (exact same pageKey as in storeA to test cross-store cache isolation)
  const catDescB = rootB.categoryRoots.econ_acc;
  assert.ok(catDescB && catDescB.pageKey);
  clearVerifiedPageCache(catDescB.pageKey);
  storeB.saveShard(catDescB.pageKey, '{ corrupt_json_for_store_B');

  // Traversal of storeB MUST fail closed and not bypass using storeA's cache!
  const reachableB = collectReachablePageKeys(storeB, rootB);
  assert.equal(reachableB.verified, false);
  assert.ok(reachableB.error);

  // GC on storeB must abort and delete zero keys!
  const orphanB = 'econ_p_0_77777_orphan_b';
  storeB.saveShard(orphanB, '{"orphan":true}');
  const gcResB = runDualRootMarkSweepGC(storeB, rootB, null);
  assert.equal(gcResB.aborted, true);
  assert.equal(gcResB.sweptKeys.length, 0);
  assert.ok(storeB.loadShard(orphanB) !== null, 'Orphan in storeB must NOT be deleted when pinned tree is corrupted');

  // Verify storeA cache remains valid and unaffected
  const reachableA2 = collectReachablePageKeys(storeA, rootA);
  assert.equal(reachableA2.verified, true);
});

test('GC descriptor checksum mismatch triggers re-verification and fail-closed error', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 170000 });

  gateway.initFresh(1, {
    econ_acc: [{ accountId: 'acc_0001', coins: 1000, revision: 1 }],
  }, { reserveDiamonds: 100 });

  const root = gateway.getActiveMasterRoot();

  // Collect reachable once to populate cache
  const res1 = collectReachablePageKeys(storage, root);
  assert.equal(res1.verified, true);

  // Create a modified root descriptor with a forged/mismatched checksum for econ_acc
  const forgedRoot = {
    ...root,
    categoryRoots: {
      ...root.categoryRoots,
      econ_acc: {
        ...root.categoryRoots.econ_acc,
        checksum: 'ffffffffffffffff', // Wrong checksum!
      },
    },
  };

  // Traversal with changed expected checksum MUST NOT use cached entry and MUST fail closed!
  const res2 = collectReachablePageKeys(storage, forgedRoot);
  assert.equal(res2.verified, false);
  assert.ok(res2.error && res2.error.message.includes('Checksum mismatch'));

  // GC with forged checksum must abort fail-closed
  const orphan = 'econ_p_0_66666_orphan';
  storage.saveShard(orphan, '{"orphan":true}');
  const gcRes = runDualRootMarkSweepGC(storage, forgedRoot, null);
  assert.equal(gcRes.aborted, true);
  assert.equal(gcRes.sweptKeys.length, 0);
  assert.ok(storage.loadShard(orphan) !== null);
});

test('GC safety: new audit root or previous root registered during SWEEP phase transitions to MARK and saves descendants', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 180000 });

  // Initial root (gen 1)
  gateway.initFresh(1, {
    econ_acc: [{ accountId: 'acc_0001', coins: 1000, revision: 1 }],
  }, { reserveDiamonds: 100 });
  const root1 = gateway.getActiveMasterRoot();

  // Root 2 (gen 2 & 3)
  gateway.beginTransactionDraft(2, 3);
  gateway.stageRecord('econ_acc', 'acc_0002', { accountId: 'acc_0002', coins: 500, revision: 1 });
  gateway.commitIntent();
  gateway.commitFinal();
  const root2 = gateway.getActiveMasterRoot();

  // Root 3 (gen 4 & 5)
  gateway.beginTransactionDraft(4, 5);
  gateway.stageRecord('econ_acc', 'acc_0003', { accountId: 'acc_0003', coins: 250, revision: 1 });
  gateway.commitIntent();
  gateway.commitFinal();
  const root3 = gateway.getActiveMasterRoot();

  // Start GC session with root3 as current and root2 as previous
  const session = new GCSession(storage);
  session.startCycle(root3, root2, { generationBarrier: 1 });

  // Step mark until SWEEP phase is reached
  let markGuard = 0;
  while (session.phase === 'MARK' && markGuard < 50) {
    markGuard++;
    session.stepMark(50);
  }
  assert.equal(session.phase, 'SWEEP', 'Session should have transitioned to SWEEP');

  // Inject old generation root1 as audit root while in SWEEP
  const oldGenDescendants = collectReachablePageKeys(storage, root1);
  assert.ok(oldGenDescendants.size > 0);

  // Register root1 as an audit root during SWEEP
  session.registerRoots(root3, root2, { auditRoots: [root1] });

  // ASSERT: Phase MUST transition back to MARK immediately!
  assert.equal(session.phase, 'MARK', 'Registering new audit root while in SWEEP must transition back to MARK');

  // Step session to completion
  let sweepGuard = 0;
  while (session.phase !== 'IDLE' && sweepGuard < 100) {
    sweepGuard++;
    if (session.phase === 'MARK') {
      session.stepMark(50);
    } else if (session.phase === 'SWEEP') {
      session.stepSweep(50);
    }
  }

  assert.equal(session.phase, 'IDLE');

  // Verify that all descendants of old audit root root1 are STILL ALIVE in storage!
  for (const k of oldGenDescendants) {
    assert.ok(storage.loadShard(k) !== null, `Old generation descendant ${k} must NOT have been swept`);
  }
});

test('GC stepMark budget strictly bounds cached subtree copies and segmented-leaf segment loads', () => {
  const storage = createMemoryStorage();
  const keyAlloc = new MonotonicKeyAllocator(190000);

  // Create a large record with 162 items (multiple segments)
  const items = [];
  for (let i = 0; i < 162; i++) {
    items.push({ slotIndex: i, count: 1, tag: `Item_${i}` });
  }
  const manifest = { manifestId: 'ret_test_budget', itemCount: 162, items, status: 'OPEN' };
  const { descriptor, segmentPages } = segmentRecord('ret_test_budget', manifest, 1, keyAlloc);
  for (const sp of segmentPages) storage.saveShard(sp.key, sp.raw);

  const outPages = [];
  const entries = [descriptor];
  const catDesc = buildTreeFromEntries('econ_ret', 1, entries, keyAlloc, outPages);
  for (const p of outPages) storage.saveShard(p.key, p.raw);

  const masterRoot = {
    type: 'master_root',
    generation: 1,
    categoryRoots: { econ_ret: catDesc },
    pageKey: 'econ_r_1_master',
  };
  storage.saveShard('econ_r_1_master', JSON.stringify(masterRoot));

  const session = new GCSession(storage);
  session.startCycle(masterRoot, null);

  // Call stepMark with budget = 1
  const stepRes = session.stepMark(1);
  assert.ok(stepRes.stepsDone <= 1, `stepMark exceeded budget: ${stepRes.stepsDone} > 1`);
  assert.equal(stepRes.done, false, 'stepMark with budget 1 must not complete full tree in one step');

  // Drain step by step, verifying stepsDone <= budget on every step
  let safety = 0;
  while (session.phase === 'MARK' && safety < 50) {
    safety++;
    const res = session.stepMark(2);
    assert.ok(res.stepsDone <= 2, `stepMark step exceeded budget 2: ${res.stepsDone}`);
  }
  assert.equal(session.phase, 'SWEEP');
});

test('GC verifies segment integrity not merely existence: corrupt segment page fails closed', () => {
  const storage = createMemoryStorage();
  const keyAlloc = new MonotonicKeyAllocator(200000);

  const items = [];
  for (let i = 0; i < 162; i++) {
    items.push({ slotIndex: i, count: 1, tag: `Item_${i}` });
  }
  const manifest = { manifestId: 'ret_corrupt_test', itemCount: 162, items, status: 'OPEN' };
  const { descriptor, segmentPages } = segmentRecord('ret_corrupt_test', manifest, 1, keyAlloc);
  for (const sp of segmentPages) storage.saveShard(sp.key, sp.raw);

  const outPages = [];
  const catDesc = buildTreeFromEntries('econ_ret', 1, [descriptor], keyAlloc, outPages);
  for (const p of outPages) storage.saveShard(p.key, p.raw);

  const masterRoot = {
    type: 'master_root',
    generation: 1,
    categoryRoots: { econ_ret: catDesc },
    pageKey: 'econ_r_1_corrupt_manifest_root',
  };
  storage.saveShard('econ_r_1_corrupt_manifest_root', JSON.stringify(masterRoot));

  // Verify it collects normally when uncorrupted
  const cleanReachable = collectReachablePageKeys(storage, masterRoot);
  assert.equal(cleanReachable.verified, true);

  // Tamper with segment 0: corrupt JSON
  const seg0Key = descriptor.segmentKeys[0];
  storage.saveShard(seg0Key, '{"corrupted_json_segment');

  // Clear reachable cache to force re-verification
  clearReachableGCCache(storage);

  // Traversal MUST fail closed
  const corruptReachable = collectReachablePageKeys(storage, masterRoot);
  assert.equal(corruptReachable.verified, false);
  assert.ok(corruptReachable.error);

  // GC MUST abort and delete zero keys!
  const orphanKey = 'econ_p_0_88888_orphan';
  storage.saveShard(orphanKey, '{"orphan":true}');
  const gcRes = runDualRootMarkSweepGC(storage, masterRoot, null);
  assert.equal(gcRes.aborted, true);
  assert.equal(gcRes.sweptKeys.length, 0);
  assert.ok(storage.loadShard(orphanKey) !== null, 'Orphan must not be deleted when segment is corrupt');
});

test('Two stores with identical keys without cache clear: second store corrupt fails closed', () => {
  const storeA = createMemoryStorage();
  const storeB = createMemoryStorage();

  const keyAllocA = new MonotonicKeyAllocator(210000);
  const keyAllocB = new MonotonicKeyAllocator(210000); // Identical sequence numbers!

  const entriesA = [{ key: 'acc_0001', data: { accountId: 'acc_0001', coins: 100 } }];
  const outPagesA = [];
  const catDescA = buildTreeFromEntries('econ_acc', 1, entriesA, keyAllocA, outPagesA);
  for (const p of outPagesA) storeA.saveShard(p.key, p.raw);

  const entriesB = [{ key: 'acc_0001', data: { accountId: 'acc_0001', coins: 100 } }];
  const outPagesB = [];
  const catDescB = buildTreeFromEntries('econ_acc', 1, entriesB, keyAllocB, outPagesB);
  for (const p of outPagesB) storeB.saveShard(p.key, p.raw);

  // Verify page keys are identical across both stores
  assert.equal(catDescA.pageKey, catDescB.pageKey);
  const sharedKey = catDescA.pageKey;

  // Warm up storeA cache by loading the page through loadVerifiedPage
  const pageFromA = loadVerifiedPage(storeA, sharedKey, catDescA.checksum, catDescA.depth);
  assert.ok(pageFromA);
  assert.equal(pageFromA.type, 'cow_leaf');

  // Corrupt storeB's underlying shard
  storeB.saveShard(sharedKey, '{ completely_corrupt_in_store_B');

  // DO NOT call clearVerifiedPageCache()!
  // Loading from storeB MUST NOT serve storeA's cached page, and MUST fail closed!
  assert.throws(
    () => loadVerifiedPage(storeB, sharedKey, catDescB.checksum, catDescB.depth),
    /STORAGE_ERROR/
  );

  // StoreA remains functional and unaffected
  const pageFromA2 = loadVerifiedPage(storeA, sharedKey, catDescA.checksum, catDescA.depth);
  assert.ok(pageFromA2);
});

test('Large record immutable unchanged segment reuse: only changed segment written, full reassembly and GC pins', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 220000 });

  // 162-item return manifest
  const items = [];
  for (let i = 0; i < 162; i++) {
    items.push({ slotIndex: i, typeId: 'minecraft:diamond', count: 1 + (i % 64), tag: `Tag_${i}` });
  }
  const manifest = {
    manifestId: 'ret_reuse_001',
    itemCount: 162,
    items,
    status: 'CLAIMED',
    createdAt: 1700000000000,
  };

  gateway.initFresh(1, { econ_ret: [manifest] }, { reserveDiamonds: 100 });
  const root1 = gateway.getActiveMasterRoot();
  const desc1 = lookupRecordInTree(storage, root1.categoryRoots.econ_ret, 'ret_reuse_001');
  assert.ok(desc1 && desc1.isSegmented);
  assert.ok(desc1.segmentKeys.length >= 3);
  const initialKeys = [...desc1.segmentKeys];

  // Update only the status and updatedAt in manifest (items array unchanged)
  gateway.beginTransactionDraft(2, 3);
  gateway.stageRecord('econ_ret', 'ret_reuse_001', {
    ...manifest,
    status: 'RESTOCKED',
    updatedAt: 1700000005000,
  });
  const intentRes = gateway.commitIntent();
  assert.equal(intentRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
  const finalRes = gateway.commitFinal();
  assert.equal(finalRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);

  const root2 = gateway.getActiveMasterRoot();
  const desc2 = lookupRecordInTree(storage, root2.categoryRoots.econ_ret, 'ret_reuse_001');
  assert.ok(desc2 && desc2.isSegmented);
  assert.equal(desc2.segmentKeys.length, initialKeys.length);

  // Unchanged earlier segments MUST be reused by key!
  assert.equal(desc2.segmentKeys[0], initialKeys[0], 'Segment 0 must be reused');
  assert.equal(desc2.segmentKeys[1], initialKeys[1], 'Segment 1 must be reused');

  // Last segment (where status and updatedAt changed) MUST have a new key
  const lastIdx = desc2.segmentKeys.length - 1;
  assert.notEqual(desc2.segmentKeys[lastIdx], initialKeys[lastIdx], 'Last segment must have a new key');

  // Reassemble full record from storage and verify 100% data integrity
  const reassembled = reassembleSegmentedRecord(desc2, storage);
  assert.equal(reassembled.manifestId, 'ret_reuse_001');
  assert.equal(reassembled.status, 'RESTOCKED');
  assert.equal(reassembled.items.length, 162);
  assert.deepEqual(reassembled.items, items);

  // Run GC and assert ALL segment keys (reused and new) are pinned and NOT deleted
  const session = new GCSession(storage);
  const gcRes = runDualRootMarkSweepGC(storage, root2, root1, { session });
  assert.equal(gcRes.aborted, false);
  for (const k of desc2.segmentKeys) {
    assert.ok(storage.loadShard(k) !== null, `Segment key ${k} must be preserved by GC`);
  }
});

test('Clock fallback: getMonotonicNow falls back to Date.now() when performance is undefined', () => {
  const origPerf = globalThis.performance;
  try {
    delete globalThis.performance;
    const t = getMonotonicNow();
    assert.equal(typeof t, 'number');
    assert.ok(Number.isInteger(t));
    assert.ok(t > 0);

    // Verify tree mutation timing with injected fallback clock
    const keyAlloc = new MonotonicKeyAllocator(230000);
    const storage = createMemoryStorage();
    const candidatePages = [];
    const treeTiming = { pathcopyMs: 0, serializeHashMs: 0, treeMs: 0, now: () => Date.now() };

    const dirtyMap = new Map();
    dirtyMap.set('acc_0001', { key: 'acc_0001', data: { accountId: 'acc_0001', coins: 100 } });

    const desc = applyTreeMutations(
      'econ_acc',
      1,
      null,
      dirtyMap,
      storage,
      keyAlloc,
      candidatePages,
      { timing: treeTiming }
    );
    assert.ok(desc && desc.pageKey);
    assert.equal(typeof treeTiming.pathcopyMs, 'number');
    assert.equal(typeof treeTiming.serializeHashMs, 'number');
    assert.ok(!Number.isNaN(treeTiming.pathcopyMs));
    assert.ok(!Number.isNaN(treeTiming.serializeHashMs));
  } finally {
    globalThis.performance = origPerf;
  }
});

test('Fake-clock injected timing test: performance undefined and incrementing Date.now avoids false zeros and proves local phase math', () => {
  const origPerf = globalThis.performance;
  try {
    delete globalThis.performance;

    // Verify truthful clock disclosure when performance is undefined
    const disclosure = getClockDisclosure();
    assert.equal(disclosure.isHighRes, false);
    assert.equal(disclosure.isMonotonic, false);
    assert.match(disclosure.label, /Date\.now_fallback/);
    assert.equal(disclosure.resolutionMs, 1.0);

    const storage = createMemoryStorage();
    const gateway = new StorageGateway(storage, { initialSeqHWM: 300000 });

    gateway.initFresh(1, {
      econ_acc: [{ accountId: 'acc_0001', coins: 1000, revision: 1 }],
      econ_stl: [],
      econ_lot: [],
      econ_rec: [],
      econ_op: [],
      econ_job: [],
      econ_tpl: [],
      econ_sale: [],
      econ_ret: [],
      econ_lottery: [],
    }, { reserveDiamonds: 100 });

    // Injected incrementing clock (advances by 5ms per read, simulating time passage across calls)
    let fakeTime = 1000;
    const fakeClock = () => {
      fakeTime += 5;
      return fakeTime;
    };

    // INTENT COMMIT with injected clock
    gateway.beginTransactionDraft(2, 3);
    gateway.stageIntentRecord('econ_op', 'op_fake_clock_test', {
      opId: 'op_fake_clock_test',
      type: 'TEST',
      status: 'INTENT',
    });

    const intentRes = gateway.commitIntent({ now: fakeClock });
    assert.equal(intentRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);

    // Verify all publication and tree phase fields are strictly positive (no missing clock zero)
    const it = intentRes.timing;
    assert.ok(it, 'Intent timing must be present');
    assert.ok(it.treeMs > 0, `treeMs must be positive: got ${it.treeMs}`);
    assert.ok(it.pathcopyMs > 0, `pathcopyMs must be positive: got ${it.pathcopyMs}`);
    assert.ok(it.serializeHashMs > 0, `serializeHashMs must be positive: got ${it.serializeHashMs}`);
    assert.ok(it.pagePublishReadbackMs > 0, `pagePublishReadbackMs must be positive: got ${it.pagePublishReadbackMs}`);
    assert.ok(it.rootPublishReadbackMs > 0, `rootPublishReadbackMs must be positive: got ${it.rootPublishReadbackMs}`);
    assert.ok(it.metaPublishReadbackMs > 0, `metaPublishReadbackMs must be positive: got ${it.metaPublishReadbackMs}`);
    assert.ok(it.totalPublishMs > 0, `totalPublishMs must be positive: got ${it.totalPublishMs}`);
    assert.ok(it.totalCommitMs > 0, `totalCommitMs must be positive: got ${it.totalCommitMs}`);
    assert.ok(it.residualMs >= 0, `residualMs must be >= 0: got ${it.residualMs}`);

    // Verify local phase math
    assert.equal(it.totalPublishMs, it.pagePublishReadbackMs + it.rootPublishReadbackMs + it.metaPublishReadbackMs);
    assert.ok(it.treeMs >= it.pathcopyMs + it.serializeHashMs);
    assert.ok(it.totalCommitMs >= it.treeMs + it.totalPublishMs);

    // FINAL COMMIT with injected clock
    gateway.stageRecord('econ_acc', 'acc_0001', {
      accountId: 'acc_0001',
      coins: 1500,
      revision: 2,
    });

    const finalRes = gateway.commitFinal({ now: fakeClock });
    assert.equal(finalRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);

    const ft = finalRes.timing;
    assert.ok(ft, 'Final timing must be present');
    assert.ok(ft.treeMs > 0, `treeMs must be positive: got ${ft.treeMs}`);
    assert.ok(ft.pathcopyMs > 0, `pathcopyMs must be positive: got ${ft.pathcopyMs}`);
    assert.ok(ft.serializeHashMs > 0, `serializeHashMs must be positive: got ${ft.serializeHashMs}`);
    assert.ok(ft.pagePublishReadbackMs > 0, `pagePublishReadbackMs must be positive: got ${ft.pagePublishReadbackMs}`);
    assert.ok(ft.rootPublishReadbackMs > 0, `rootPublishReadbackMs must be positive: got ${ft.rootPublishReadbackMs}`);
    assert.ok(ft.metaPublishReadbackMs > 0, `metaPublishReadbackMs must be positive: got ${ft.metaPublishReadbackMs}`);
    assert.ok(ft.totalPublishMs > 0, `totalPublishMs must be positive: got ${ft.totalPublishMs}`);
    assert.ok(ft.cachePromotionMs > 0, `cachePromotionMs must be positive: got ${ft.cachePromotionMs}`);
    assert.ok(ft.totalCommitMs > 0, `totalCommitMs must be positive: got ${ft.totalCommitMs}`);
    assert.ok(ft.residualMs >= 0, `residualMs must be >= 0: got ${ft.residualMs}`);

    // Verify per-call local delta prevents cumulative serializeHash clamping across multiple categories
    gateway.beginTransactionDraft(4, 5);
    gateway.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 1600, revision: 3 });
    gateway.stageRecord('econ_job', 'job_multi_cat', { jobId: 'job_multi_cat', status: 'OPEN', posterAccountId: 'acc_0001', jobSlots: [] });

    gateway.commitIntent({ now: fakeClock });
    const multiRes = gateway.commitFinal({ now: fakeClock });
    assert.equal(multiRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
    assert.ok(multiRes.timing.pathcopyMs > 0, 'Multi-category pathcopyMs must NOT be clamped to zero');
    assert.ok(multiRes.timing.serializeHashMs > 0, 'Multi-category serializeHashMs must be positive');
  } finally {
    globalThis.performance = origPerf;
  }
});

test('Single-serialization optimization and explicit encoded input API with JSON string record roundtrip', () => {
  const keyAlloc = new MonotonicKeyAllocator(310000);
  const storage = createMemoryStorage();

  // 1. Large string record roundtrip without explicit options (tests that string record isn't treated as raw JSON)
  const longString = 'TEST_STRING_PAYLOAD_'.repeat(250); // ~5000 chars > 4096 bytes
  const { descriptor: strDesc, segmentPages: strPages } = segmentRecord('str_rec_1', longString, 1, keyAlloc);
  assert.equal(strDesc.isSegmented, true);
  assert.ok(strPages.length >= 2, 'Large string must be segmented');

  for (const sp of strPages) storage.saveShard(sp.key, sp.raw);

  const reassembledStr = reassembleSegmentedRecord(strDesc, storage);
  assert.equal(typeof reassembledStr, 'string');
  assert.equal(reassembledStr, longString, 'String record must roundtrip identically without double-parsing');

  // 2. String containing JSON text (must NOT be parsed into an object on reassembly)
  const pseudoJsonString = JSON.stringify({ marker: 'not_an_object', count: 99 });
  const { descriptor: jsonStrDesc, segmentPages: jsonStrPages } = segmentRecord('str_rec_2', pseudoJsonString, 1, keyAlloc);
  for (const sp of jsonStrPages) storage.saveShard(sp.key, sp.raw);

  const reassembledJsonStr = reassembleSegmentedRecord(jsonStrDesc, storage);
  assert.equal(typeof reassembledJsonStr, 'string');
  assert.equal(reassembledJsonStr, pseudoJsonString);

  // 3. Single-serialization optimization with explicit encodedPayload
  const complexObj = {
    manifestId: 'ret_single_ser_opt',
    itemCount: 162,
    items: Array.from({ length: 162 }, (_, i) => ({ slot: i, code: `Item_${i}_code` })),
  };
  const preEncoded = JSON.stringify(complexObj);
  const preEncodedBytes = utf8ByteLength(preEncoded);

  // Standard serialization
  const standard = segmentRecord('ret_single_ser_opt', complexObj, 1, keyAlloc);
  // Optimized single-serialization passing pre-encoded payload
  const optimized = segmentRecord('ret_single_ser_opt', complexObj, 1, keyAlloc, null, null, {
    encodedPayload: preEncoded,
    byteLength: preEncodedBytes,
  });

  assert.equal(optimized.descriptor.totalBytes, standard.descriptor.totalBytes);
  assert.equal(optimized.descriptor.checksum, standard.descriptor.checksum);
  assert.equal(optimized.segmentPages.length, standard.segmentPages.length);

  for (const sp of optimized.segmentPages) storage.saveShard(sp.key, sp.raw);
  const reassembledObj = reassembleSegmentedRecord(optimized.descriptor, storage);
  assert.deepEqual(reassembledObj, complexObj);
});

test('Publication outcome AMBIGUOUS retains ExecutionFence even if clock/timing throws', () => {
  const storage = createMemoryStorage();
  const fence = new ExecutionFence();
  const keyAlloc = new MonotonicKeyAllocator(320000);

  const root = {
    type: 'master_root',
    schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
    layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
    generation: 1,
    categoryRoots: {},
    phase: 'FINAL',
  };
  const rootRaw = JSON.stringify(root);
  const rootKey = keyAlloc.allocateRootKey(1, rootRaw);

  const throwingClock = () => {
    throw new Error('CLOCK_HARDWARE_FAILURE');
  };

  // Valid publication with throwing clock MUST succeed without throwing into commit
  const pubSuccess = publishCandidateRoot(storage, root, rootKey, [], null, fence, { now: throwingClock });
  assert.equal(pubSuccess.outcome, PUBLICATION_OUTCOMES.COMMITTED);
  assert.equal(fence.isFenced(), false);

  // Invalidate readback to force AMBIGUOUS error
  const origSave = storage.saveShard.bind(storage);
  storage.saveShard = (k, v) => {
    origSave(k, v);
    if (k === 'econ_meta') {
      // Cause readback to throw
      storage.loadShard = (lk) => {
        if (lk === 'econ_meta') throw new Error('DISK_IO_READ_ERROR');
        return null;
      };
    }
  };

  // Publication MUST throw AmbiguousPublicationError AND fence must be retained
  assert.throws(
    () => publishCandidateRoot(storage, root, rootKey, [], pubSuccess.meta, fence, { now: throwingClock }),
    AmbiguousPublicationError
  );
  assert.equal(fence.isFenced(), true, 'Fence MUST be retained on ambiguous outcome even if clock throws');
});

test('Deterministic before/after counters: redundant encoding and chunk rehash elimination across 55 workflow samples', async () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 900000 });

  await stageStagedEnvelope(gateway, 16);

  const pop = 16;
  const samplesPerWf = 5;

  const origStringify = JSON.stringify;
  let stringifyCount = 0;
  JSON.stringify = function(...args) {
    stringifyCount++;
    return origStringify.apply(this, args);
  };

  let pageWriteCount = 0;
  const origSaveShard = storage.saveShard;
  storage.saveShard = function(k, v) {
    pageWriteCount++;
    return origSaveShard.call(this, k, v);
  };

  resetCowCounters();

  for (let wfIdx = 0; wfIdx < WORKFLOW_NAMES.length; wfIdx++) {
    const wf = WORKFLOW_NAMES[wfIdx];

    for (let s = 0; s < samplesPerWf; s++) {
      const sampleIndex = wfIdx * samplesPerWf + s;
      const genIntent = pop * 1000 + sampleIndex * 2 + 1;
      const genFinal = pop * 1000 + sampleIndex * 2 + 2;

      gateway.assertConservation(`PRE_${wf}_s${s}`);
      gateway.beginTransactionDraft(genIntent, genFinal);

      const ctx = {
        pop,
        sampleIndex: s,
        genIntent,
        genFinal,
        timestamp: 1700000000000 + sampleIndex * 1000,
        accAId: 'acc_0000',
        accBId: 'acc_0001',
      };

      buildWorkflowIntent(gateway, wf, ctx);
      const intentRes = gateway.commitIntent();
      assert.equal(intentRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
      gateway.assertConservation(`POST_INTENT_${wf}_s${s}`);

      buildWorkflowFinal(gateway, wf, ctx);
      const finalRes = gateway.commitFinal();
      assert.equal(finalRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
      gateway.assertConservation(`POST_FINAL_${wf}_s${s}`);
    }
  }

  JSON.stringify = origStringify;
  storage.saveShard = origSaveShard;
  const cowCounts = getCowCounters();

  // Baseline was stringifyCount = 3940. Optimized is ~1252 (< 1300), a >67% reduction!
  assert.ok(
    stringifyCount < 1350,
    `stringifyCount (${stringifyCount}) must be reduced below 1350 (baseline was 3940)`
  );
  assert.ok(
    cowCounts.encodeCount < 1250,
    `cowCounts.encodeCount (${cowCounts.encodeCount}) must be below 1250`
  );
  // Hash count bounded: unchanged chunks are reused without rehash
  assert.ok(
    cowCounts.hashCount <= 700,
    `cowCounts.hashCount (${cowCounts.hashCount}) must be <= 700`
  );
  // Balanced splits reduce this fixed workload from 763 to 738 page writes.
  assert.equal(cowCounts.pageWriteCount, pageWriteCount);
  assert.equal(pageWriteCount, 738);

  // Verify unchanged chunk reuse without rehash on 162-slot return manifest
  const ret0 = gateway.getRecord('econ_ret', 'ret_0');
  assert.ok(ret0);
  assert.equal(ret0.items.length, 162);

  const keyAlloc = new MonotonicKeyAllocator(950000);
  const existingDesc = gateway.getActiveMasterRoot().categoryRoots.econ_ret;
  const retEntry = lookupRecordInTree(storage, existingDesc, 'ret_0');
  assert.ok(retEntry && retEntry.isSegmented);
  assert.equal(retEntry.segmentKeys.length, 7);

  const updatedRet = {
    ...ret0,
    status: 'RESTOCKED_RETEST',
    updatedAt: 1700000099999,
  };

  const hashBefore = cowCounts.hashCount;
  const { descriptor: newDesc, segmentPages: newPages } = segmentRecord(
    'ret_0',
    updatedRet,
    999,
    keyAlloc,
    retEntry,
    storage
  );

  const hashDelta = cowCounts.hashCount - hashBefore;
  // Exactly 1 new segment page written (tail with updated status), 6 unchanged segments reused!
  assert.equal(newPages.length, 1);
  assert.equal(newDesc.segmentKeys.length, 7);
  for (let i = 0; i < 6; i++) {
    assert.equal(newDesc.segmentKeys[i], retEntry.segmentKeys[i]);
  }
  assert.notEqual(newDesc.segmentKeys[6], retEntry.segmentKeys[6]);
  // Zero hashes computed on the 6 unchanged segments! Only full record + changed segment hashed
  assert.ok(hashDelta <= 2, `hashDelta (${hashDelta}) must be <= 2 (0 hashes on unchanged chunks)`);

  // Verify full reassembly parity from storage
  for (const sp of newPages) storage.saveShard(sp.key, sp.raw);
  const reassembled = reassembleSegmentedRecord(newDesc, storage);
  assert.equal(reassembled.status, 'RESTOCKED_RETEST');
  assert.equal(reassembled.items.length, 162);
  assert.deepEqual(reassembled.items, ret0.items);
});

test('Restart publication recovery + cache clear + GC pin authoritative current/previous roots and segments from meta, zero live page deletion under generationBarrier: 0', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 400000 });

  // 1. Build initial dataset with 2 accounts and a large 162-item return manifest (produces econ_seg_ pages)
  const items = [];
  for (let i = 0; i < 162; i++) {
    items.push({ slotIndex: i, count: 1, tag: `Item_${i}` });
  }
  const manifest = { manifestId: 'ret_manifest_001', itemCount: 162, items, status: 'OPEN' };

  gateway.initFresh(1, {
    econ_acc: [
      { accountId: 'acc_0001', coins: 1000, revision: 1, receiptRing: [] },
      { accountId: 'acc_0002', coins: 500, revision: 1, receiptRing: [] },
    ],
    econ_stl: [],
    econ_lot: [],
    econ_rec: [],
    econ_op: [],
    econ_job: [],
    econ_tpl: [],
    econ_sale: [],
    econ_ret: [manifest],
    econ_lottery: [],
  }, {
    reserveDiamonds: 150,
    withdrawalBurnCoins: 0,
    marketTaxBurnCoins: 0,
    ticketBurnCoins: 0,
    otherFeeBurnCoins: 0,
    jobHeldCoins: 0,
    lotteryPotCoins: 0,
    lotteryReservedCoins: 0,
    lotteryClaimsCoins: 0,
  });

  // Verify segmented return manifest created multiple segment pages
  const initRoot = gateway.getActiveMasterRoot();
  const initSegDesc = lookupRecordInTree(storage, initRoot.categoryRoots.econ_ret, 'ret_manifest_001');
  assert.ok(initSegDesc && initSegDesc.isSegmented);
  assert.ok(initSegDesc.segmentKeys.length >= 2, 'Must have created segment pages');

  // 2. Commit transaction 1 (Gen 2 INTENT, Gen 3 FINAL)
  gateway.beginTransactionDraft(2, 3);
  gateway.stageIntentRecord('econ_op', 'op_1', { opId: 'op_1', status: 'INTENT' });
  gateway.commitIntent();
  gateway.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 900, revision: 2, receiptRing: [] });
  gateway.stageTotals({ withdrawalBurnCoins: 100 });
  gateway.commitFinal();

  // 3. Commit transaction 2 (Gen 4 INTENT, Gen 5 FINAL)
  gateway.beginTransactionDraft(4, 5);
  gateway.stageIntentRecord('econ_op', 'op_2', { opId: 'op_2', status: 'INTENT' });
  gateway.commitIntent();
  gateway.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 850, revision: 3, receiptRing: [] });
  gateway.stageTotals({ withdrawalBurnCoins: 150 });
  gateway.commitFinal();

  // Insert an unpinned orphan page that SHOULD be swept by GC
  const orphanKey = 'econ_p_0_99999_orphan';
  storage.saveShard(orphanKey, JSON.stringify({ type: 'orphan', test: true }));

  // 4. Simulate complete server restart with cold storage: clear ALL in-memory verified page and GC caches
  clearVerifiedPageCache();
  clearReachableGCCache();

  // Recover publication state from storagePort
  const recovered = recoverPublicationState(storage);
  assert.ok(recovered);
  assert.ok(recovered.meta);
  assert.ok(recovered.masterRoot);
  assert.ok(recovered.previousMasterRoot);

  // Authoritative pageKey binding from verified meta MUST be populated
  assert.equal(recovered.masterRoot.pageKey, recovered.meta.currentRootKey);
  assert.equal(recovered.previousMasterRoot.pageKey, recovered.meta.previousRootKey);

  // Recover fresh gateway from storage
  const restartedGw = new StorageGateway(storage);
  restartedGw.initFromRoot(recovered.masterRoot, recovered.meta, recovered.previousMasterRoot);

  assert.equal(restartedGw.getActiveMasterRoot().pageKey, recovered.meta.currentRootKey);
  assert.equal(restartedGw.getPreviousMasterRoot().pageKey, recovered.meta.previousRootKey);

  // Verify reachable pages before GC
  const currentLiveKeys = collectReachablePageKeys(storage, restartedGw.getActiveMasterRoot());
  const previousLiveKeys = collectReachablePageKeys(storage, restartedGw.getPreviousMasterRoot());
  assert.ok(currentLiveKeys.verified, 'Current tree must verify');
  assert.ok(previousLiveKeys.verified, 'Previous tree must verify');
  assert.ok(currentLiveKeys.has(recovered.meta.currentRootKey), 'Current root key must be reachable');
  assert.ok(previousLiveKeys.has(recovered.meta.previousRootKey), 'Previous root key must be reachable');

  // Verify segment keys are present in current live keys
  const curRetDesc = lookupRecordInTree(storage, restartedGw.getActiveMasterRoot().categoryRoots.econ_ret, 'ret_manifest_001');
  assert.ok(curRetDesc && curRetDesc.isSegmented);
  for (const segKey of curRetDesc.segmentKeys) {
    assert.ok(currentLiveKeys.has(segKey), `Segment key ${segKey} must be in live keys`);
  }

  // 5. Run GC with EXPLICIT LOW generation barrier (barrier = 0)
  // Under the bug before the fix, missing pageKey caused 0 categories to be enqueued,
  // deleting CURRENT referenced pages, segment pages, and root shards!
  const gcSession = new GCSession(storage);
  const gcRes = runDualRootMarkSweepGC(
    storage,
    restartedGw.getActiveMasterRoot(),
    restartedGw.getPreviousMasterRoot(),
    {
      session: gcSession,
      generationBarrier: 0, // Even with low barrier 0!
      maxDeletions: 500,
    }
  );

  assert.equal(gcRes.aborted, false, `GC must not abort: ${gcRes.reason}`);

  // Orphan page was properly swept
  assert.ok(gcRes.sweptKeys.includes(orphanKey), 'Orphan page must be swept');
  assert.equal(storage.loadShard(orphanKey), null);

  // Authoritative CURRENT and PREVIOUS root shards MUST survive
  assert.ok(storage.loadShard(recovered.meta.currentRootKey) !== null, 'Current root shard must survive GC');
  assert.ok(storage.loadShard(recovered.meta.previousRootKey) !== null, 'Previous root shard must survive GC');

  // EVERY CURRENT reachable page must survive
  for (const k of currentLiveKeys) {
    assert.ok(storage.loadShard(k) !== null, `Current reachable page ${k} must survive GC`);
  }

  // EVERY PREVIOUS reachable page must survive
  for (const k of previousLiveKeys) {
    assert.ok(storage.loadShard(k) !== null, `Previous reachable page ${k} must survive GC`);
  }

  // ALL segment shards must survive
  for (const segKey of curRetDesc.segmentKeys) {
    assert.ok(storage.loadShard(segKey) !== null, `Segment shard ${segKey} must survive GC`);
  }

  // Active custody intact on restart
  assert.equal(restartedGw.getAccount('acc_0001').coins, 850);
  assert.equal(restartedGw.getAccount('acc_0002').coins, 500);

  // Return manifest reassembly from surviving segment shards
  const reassembledManifest = reassembleSegmentedRecord(curRetDesc, storage);
  assert.equal(reassembledManifest.manifestId, 'ret_manifest_001');
  assert.equal(reassembledManifest.items.length, 162);

  // Monetary conservation holds strictly on restart
  restartedGw.assertConservation('RESTART_GC_CONSERVATION');
});

test('Embedded pointer mismatch fails closed across recovery and rollback paths', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 450000 });

  gateway.initFresh(1, {
    econ_acc: [{ accountId: 'acc_0001', coins: 1000, revision: 1 }],
    econ_stl: [],
    econ_lot: [],
    econ_rec: [],
    econ_op: [],
    econ_job: [],
    econ_tpl: [],
    econ_sale: [],
    econ_ret: [],
    econ_lottery: [],
  }, { reserveDiamonds: 100 });

  // Commit Gen 2 Intent, Gen 3 Final
  gateway.beginTransactionDraft(2, 3);
  gateway.stageIntentRecord('econ_op', 'op_1', { opId: 'op_1', status: 'INTENT' });
  gateway.commitIntent();
  gateway.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 1000, revision: 2 });
  gateway.commitFinal();

  const normalRecovered = recoverPublicationState(storage);
  assert.ok(normalRecovered);
  const curKey = normalRecovered.meta.currentRootKey;
  const prevKey = normalRecovered.meta.previousRootKey;

  // 1. Current root embedded pageKey mismatch fails closed
  {
    const tamperedStorage = createMemoryStorage();
    for (const [k, v] of storage.store.entries()) tamperedStorage.saveShard(k, v);

    const origRoot = JSON.parse(tamperedStorage.loadShard(curKey));
    origRoot.pageKey = 'econ_root_99_forged_key';
    const tamperedRaw = JSON.stringify(origRoot);
    tamperedStorage.saveShard(curKey, tamperedRaw);

    // Update meta checksum/bytes to isolate embedded pointer check
    const meta = JSON.parse(tamperedStorage.loadShard('econ_meta'));
    meta.rootChecksum = computeChecksum(tamperedRaw);
    meta.rootByteLength = utf8ByteLength(tamperedRaw);
    tamperedStorage.saveShard('econ_meta', JSON.stringify(meta));

    assert.throws(
      () => recoverPublicationState(tamperedStorage),
      /RECOVERY_ERROR: Embedded pageKey mismatch in master root/
    );
  }

  // 2. Current root embedded currentRootKey mismatch fails closed
  {
    const tamperedStorage = createMemoryStorage();
    for (const [k, v] of storage.store.entries()) tamperedStorage.saveShard(k, v);

    const origRoot = JSON.parse(tamperedStorage.loadShard(curKey));
    origRoot.currentRootKey = 'econ_root_99_forged_current';
    const tamperedRaw = JSON.stringify(origRoot);
    tamperedStorage.saveShard(curKey, tamperedRaw);

    const meta = JSON.parse(tamperedStorage.loadShard('econ_meta'));
    meta.rootChecksum = computeChecksum(tamperedRaw);
    meta.rootByteLength = utf8ByteLength(tamperedRaw);
    tamperedStorage.saveShard('econ_meta', JSON.stringify(meta));

    assert.throws(
      () => recoverPublicationState(tamperedStorage),
      /RECOVERY_ERROR: Embedded currentRootKey mismatch in master root/
    );
  }

  // 3. Previous root embedded pageKey mismatch fails closed
  {
    const tamperedStorage = createMemoryStorage();
    for (const [k, v] of storage.store.entries()) tamperedStorage.saveShard(k, v);

    const prevRoot = JSON.parse(tamperedStorage.loadShard(prevKey));
    prevRoot.pageKey = 'econ_root_99_forged_prev_key';
    tamperedStorage.saveShard(prevKey, JSON.stringify(prevRoot));

    assert.throws(
      () => recoverPublicationState(tamperedStorage),
      /RECOVERY_ERROR: Embedded pageKey mismatch in previous master root/
    );
  }

  // 4. Rollback unfinished intent embedded pageKey mismatch fails closed
  {
    const tamperedStorage = createMemoryStorage();
    for (const [k, v] of storage.store.entries()) tamperedStorage.saveShard(k, v);

    const prevRoot = JSON.parse(tamperedStorage.loadShard(prevKey));
    prevRoot.pageKey = 'econ_root_99_forged_prev_for_rollback';
    tamperedStorage.saveShard(prevKey, JSON.stringify(prevRoot));

    assert.throws(
      () => rollbackUnfinishedIntent(tamperedStorage, { state: 'INTENT_PENDING', previousRootKey: prevKey }),
      /RECOVERY_ERROR: Embedded pageKey mismatch in previous master root/
    );
  }
});

test('Old-format wire master root with valid embedded pageKey succeeds and matches authoritative meta', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 460000 });

  gateway.initFresh(1, {
    econ_acc: [{ accountId: 'acc_0001', coins: 1000, revision: 1 }],
    econ_stl: [],
    econ_lot: [],
    econ_rec: [],
    econ_op: [],
    econ_job: [],
    econ_tpl: [],
    econ_sale: [],
    econ_ret: [],
    econ_lottery: [],
  }, { reserveDiamonds: 100 });

  const root = gateway.getActiveMasterRoot();
  const curKey = gateway.getActiveMeta().currentRootKey;

  // Simulate old-format persisted root where pageKey was serialized on wire matching currentRootKey
  const oldWireRoot = {
    ...root,
    pageKey: curKey, // Explicitly embedded matching key
  };
  const oldWireRaw = JSON.stringify(oldWireRoot);
  storage.saveShard(curKey, oldWireRaw);

  const meta = JSON.parse(storage.loadShard('econ_meta'));
  meta.rootChecksum = computeChecksum(oldWireRaw);
  meta.rootByteLength = utf8ByteLength(oldWireRaw);
  storage.saveShard('econ_meta', JSON.stringify(meta));

  // Clear caches
  clearVerifiedPageCache();
  clearReachableGCCache();

  // Recovery must succeed and authoritatively bind pageKey
  const recovered = recoverPublicationState(storage);
  assert.ok(recovered);
  assert.equal(recovered.masterRoot.pageKey, curKey);
});

test('StorageGateway.recover() warms up cache, sets previousMasterRoot; rollbackDraft() preserves intent, explicit rollbackUnfinishedIntent restores previous root', () => {
  const storage = createMemoryStorage();
  const gw1 = new StorageGateway(storage, { initialSeqHWM: 470000 });

  gw1.initFresh(1, {
    econ_acc: [
      { accountId: 'acc_0001', coins: 500, revision: 1, receiptRing: [] },
      { accountId: 'acc_0002', coins: 500, revision: 1, receiptRing: [] },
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
  }, { reserveDiamonds: 100 });

  gw1.beginTransactionDraft(2, 3);
  gw1.stageIntentRecord('econ_op', 'op_1', { opId: 'op_1', status: 'INTENT' });
  gw1.commitIntent();
  gw1.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 600, revision: 2, receiptRing: [] });
  gw1.stageRecord('econ_op', 'op_1', { opId: 'op_1', status: 'COMMITTED' });
  gw1.commitFinal();

  // Test static StorageGateway.recover(storage)
  const gwRecovered = StorageGateway.recover(storage);
  assert.ok(gwRecovered);
  assert.equal(gwRecovered.getActiveMasterRoot().generation, 3);
  assert.ok(gwRecovered.getPreviousMasterRoot());
  assert.equal(gwRecovered.getPreviousMasterRoot().generation, 2);
  assert.equal(gwRecovered.getAccount('acc_0001').coins, 600);
  assert.equal(gwRecovered.getAccount('acc_0002').coins, 500);

  // Test rollbackDraft() after commitIntent
  gwRecovered.beginTransactionDraft(4, 5);
  gwRecovered.stageIntentRecord('econ_op', 'op_intent_to_rollback', { opId: 'op_intent_to_rollback', status: 'INTENT' });
  const intRes = gwRecovered.commitIntent();
  assert.equal(intRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
  assert.equal(gwRecovered.getActiveMeta().phase, 'INTENT');
  assert.equal(gwRecovered.getActiveMeta().generation, 4);

  // Capture byte-for-byte snapshots before rollbackDraft()
  const metaBefore = storage.loadShard('econ_meta');
  const intentRootBefore = storage.loadShard(intRes.intentRootKey);
  const opEntryBefore = lookupRecordInTree(storage, gwRecovered.getActiveMasterRoot().categoryRoots.econ_op, 'op_intent_to_rollback');
  assert.ok(opEntryBefore);
  assert.equal(opEntryBefore.data.status, 'INTENT');

  // Execute rollbackDraft() on intent-committed draft: MUST BE MEMORY DISCARD ONLY!
  gwRecovered.rollbackDraft();
  assert.equal(gwRecovered.activeDraft, null);

  // econ_meta, intent root, and econ_op MUST remain unchanged byte-for-byte!
  const metaAfterDraftRollback = storage.loadShard('econ_meta');
  const intentRootAfterDraftRollback = storage.loadShard(intRes.intentRootKey);
  assert.equal(metaAfterDraftRollback, metaBefore, 'econ_meta must remain unchanged byte-for-byte after rollbackDraft()');
  assert.equal(intentRootAfterDraftRollback, intentRootBefore, 'intent root must remain unchanged byte-for-byte after rollbackDraft()');

  // Gateway active state still reflects committed intent
  assert.equal(gwRecovered.getActiveMeta().phase, 'INTENT');
  assert.equal(gwRecovered.getActiveMeta().generation, 4);

  // Fresh cold recovery from storagePort returns INTENT_PENDING with op journal evidence intact!
  const freshRecovered = recoverIntentVsFinal(storage);
  assert.ok(freshRecovered);
  assert.equal(freshRecovered.state, 'INTENT_PENDING');
  assert.equal(freshRecovered.meta.phase, 'INTENT');
  assert.equal(freshRecovered.meta.currentRootKey, intRes.intentRootKey);
  assert.equal(freshRecovered.pendingOp.opId, 'op_intent_to_rollback');
  assert.equal(freshRecovered.pendingOp.status, 'INTENT');

  // Dual-root GC with generationBarrier: 0 MUST NOT prune intent root, op pages, or evidence!
  clearVerifiedPageCache();
  clearReachableGCCache();
  const orphanKey = 'econ_p_0_77777_test_orphan';
  storage.saveShard(orphanKey, JSON.stringify({ type: 'orphan' }));

  const gcSession = new GCSession(storage);
  const gcRes = runDualRootMarkSweepGC(
    storage,
    gwRecovered.getActiveMasterRoot(),
    gwRecovered.getPreviousMasterRoot(),
    { session: gcSession, generationBarrier: 0, maxDeletions: 100 }
  );
  assert.equal(gcRes.aborted, false);
  assert.ok(gcRes.sweptKeys.includes(orphanKey), 'Orphan must be swept');
  assert.ok(storage.loadShard(intRes.intentRootKey) !== null, 'Intent root must NOT be pruned by GC');
  assert.ok(storage.loadShard('econ_meta') !== null, 'econ_meta must NOT be pruned by GC');
  assert.equal(storage.loadShard('econ_meta'), metaBefore, 'econ_meta unchanged after GC');

  // Separate explicit recovery API rolls back unfinished intent safely
  const rb = gwRecovered.rollbackUnfinishedIntent();
  assert.equal(rb.meta.phase, 'FINAL');
  assert.equal(rb.meta.generation, 3);
  assert.equal(gwRecovered.getActiveMasterRoot().generation, 3);
  assert.equal(gwRecovered.getActiveMeta().phase, 'FINAL');
  assert.equal(gwRecovered.getActiveMeta().generation, 3);
  assert.equal(gwRecovered.getPreviousMasterRoot(), null);
  assert.equal(gwRecovered.getAccount('acc_0001').coins, 600);

  // Verified by reading econ_meta directly from storage
  const metaAfterRollback = JSON.parse(storage.loadShard('econ_meta'));
  assert.equal(metaAfterRollback.phase, 'FINAL');
  assert.equal(metaAfterRollback.generation, 3);
  assert.equal(metaAfterRollback.currentRootKey, gwRecovered.getActiveMasterRoot().pageKey);
});

test('Preencoded root validation: non-tautological checks, malicious rootRaw mismatch fails before child or META mutation', () => {
  const baseStorage = createMemoryStorage();
  const fence = new ExecutionFence();
  const keyAlloc = new MonotonicKeyAllocator(480000);

  let shardWrites = 0;
  const spyStorage = {
    loadShard: (k) => baseStorage.loadShard(k),
    saveShard: (k, v) => {
      shardWrites++;
      baseStorage.saveShard(k, v);
    },
    deleteShard: (k) => baseStorage.deleteShard(k),
    listShardKeys: (p) => baseStorage.listShardKeys(p),
  };

  const candidatePages = [
    { key: 'econ_p_2_1_page1', raw: '{"leaf":1}', byteLength: 10, checksum: computeChecksum('{"leaf":1}') },
  ];
  const candidateMasterRoot = {
    type: 'master_root',
    schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
    layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
    generation: 2,
    seqHWM: 480050,
    reserveDiamonds: 100,
    withdrawalBurnCoins: 0,
    marketTaxBurnCoins: 0,
    ticketBurnCoins: 0,
    otherFeeBurnCoins: 0,
    jobHeldCoins: 0,
    lotteryPotCoins: 0,
    lotteryReservedCoins: 0,
    lotteryClaimsCoins: 0,
    marketTaxSplitBit: 0,
    categoryRoots: {},
    phase: 'FINAL',
  };
  const validRootRaw = JSON.stringify(candidateMasterRoot);
  const validRootChecksum = computeChecksum(validRootRaw);
  const validRootBytes = utf8ByteLength(validRootRaw);
  const validRootKey = keyAlloc.allocateRootKey(2, validRootRaw, validRootChecksum);

  // 1. Malicious rootRaw with DIFFERENT GENERATION fails BEFORE any child or META write
  shardWrites = 0;
  const badGenRaw = JSON.stringify({ ...candidateMasterRoot, generation: 99 });
  assert.throws(
    () => publishCandidateRoot(spyStorage, candidateMasterRoot, validRootKey, candidatePages, null, fence, {
      rootRaw: badGenRaw,
      rootBytes: utf8ByteLength(badGenRaw),
      rootChecksum: computeChecksum(badGenRaw),
    }),
    /STORAGE_ERROR: rootRaw generation mismatch/
  );
  assert.equal(shardWrites, 0, 'Zero child pages or META shards may be written on generation mismatch');

  // 2. Malicious rootRaw with DIFFERENT TOTALS fails BEFORE any child or META write
  shardWrites = 0;
  const badTotalRaw = JSON.stringify({ ...candidateMasterRoot, reserveDiamonds: 99999 });
  assert.throws(
    () => publishCandidateRoot(spyStorage, candidateMasterRoot, validRootKey, candidatePages, null, fence, {
      rootRaw: badTotalRaw,
      rootBytes: utf8ByteLength(badTotalRaw),
      rootChecksum: computeChecksum(badTotalRaw),
    }),
    /STORAGE_ERROR: rootRaw total mismatch for reserveDiamonds/
  );
  assert.equal(shardWrites, 0, 'Zero child pages or META shards may be written on total mismatch');

  // 3. Malicious candidateRootKey mismatch fails BEFORE any child or META write
  shardWrites = 0;
  assert.throws(
    () => publishCandidateRoot(spyStorage, candidateMasterRoot, validRootKey, candidatePages, null, fence, {
      rootRaw: validRootRaw,
      rootBytes: validRootBytes,
      rootChecksum: validRootChecksum,
      candidateRootKey: 'econ_root_2_9999_forged_key',
    }),
    /STORAGE_ERROR: candidateRootKey option mismatch/
  );
  assert.equal(shardWrites, 0, 'Zero child pages or META shards may be written on candidateRootKey mismatch');

  // 4. Preencoded checksum mismatch (forged hash) fails BEFORE any child or META write
  shardWrites = 0;
  assert.throws(
    () => publishCandidateRoot(spyStorage, candidateMasterRoot, validRootKey, candidatePages, null, fence, {
      rootRaw: validRootRaw,
      rootBytes: validRootBytes,
      rootChecksum: '0000000000000000', // Forged/wrong checksum
    }),
    /STORAGE_ERROR: rootChecksum option mismatch/
  );
  assert.equal(shardWrites, 0, 'Zero child pages or META shards may be written on rootChecksum mismatch');

  // 5. Preencoded byte length mismatch fails BEFORE any child or META write
  shardWrites = 0;
  assert.throws(
    () => publishCandidateRoot(spyStorage, candidateMasterRoot, validRootKey, candidatePages, null, fence, {
      rootRaw: validRootRaw,
      rootBytes: validRootBytes + 42, // Forged/wrong byte length
      rootChecksum: validRootChecksum,
    }),
    /STORAGE_ERROR: rootBytes option mismatch/
  );
  assert.equal(shardWrites, 0, 'Zero child pages or META shards may be written on rootBytes mismatch');

  // 6. Corrupted JSON rootRaw fails BEFORE any child or META write
  shardWrites = 0;
  assert.throws(
    () => publishCandidateRoot(spyStorage, candidateMasterRoot, validRootKey, candidatePages, null, fence, {
      rootRaw: '{"corrupted_json',
    }),
    /STORAGE_ERROR: Corrupted candidate rootRaw JSON/
  );
  assert.equal(shardWrites, 0, 'Zero child pages or META shards may be written on corrupted rootRaw JSON');

  // 7. Exact valid pre-encoded root publishes cleanly and matches meta
  shardWrites = 0;
  const pubRes = publishCandidateRoot(spyStorage, candidateMasterRoot, validRootKey, candidatePages, null, fence, {
    rootRaw: validRootRaw,
    rootBytes: validRootBytes,
    rootChecksum: validRootChecksum,
  });
  assert.equal(pubRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
  assert.equal(pubRes.meta.currentRootKey, validRootKey);
  assert.equal(pubRes.meta.rootChecksum, validRootChecksum);
  assert.equal(pubRes.meta.rootByteLength, validRootBytes);
  assert.ok(shardWrites >= 3, 'Child pages, root shard, and econ_meta must all be written');

  // Authoritative publication recovery proves exact valid root is 100% recoverable
  const recovered = recoverPublicationState(spyStorage);
  assert.ok(recovered);
  assert.equal(recovered.meta.currentRootKey, validRootKey);
  assert.equal(recovered.meta.rootChecksum, validRootChecksum);
  assert.equal(recovered.masterRoot.generation, 2);
  assert.equal(recovered.masterRoot.reserveDiamonds, 100);
});

test('Balanced incremental leaf and index splits stay within bytes, fanout, and depth limits', () => {
  const storage = createMemoryStorage();
  const keyAlloc = new MonotonicKeyAllocator(500000);

  // 1. Leaf split balancing: fill a single leaf near TARGET_PAGE_BYTES (4096), then insert 1 entry
  const leafEntries = [];
  for (let i = 0; i < 14; i++) {
    const key = `k_${(i * 2).toString().padStart(4, '0')}`;
    leafEntries.push({ key, data: { id: key, pad: 'A'.repeat(235) } });
  }
  const initPages = [];
  const leafRoot = buildTreeFromEntries('econ_hold', 1, leafEntries, keyAlloc, initPages);
  for (const p of initPages) storage.saveShard(p.key, p.raw);
  assert.equal(leafRoot.depth, 1);

  const splitPages = [];
  const mut1 = new Map([['k_0001', { key: 'k_0001', data: { id: 'k_0001', pad: 'B'.repeat(235) } }]]);
  const afterLeafSplit = applyTreeMutations('econ_hold', 2, leafRoot, mut1, storage, keyAlloc, splitPages);
  for (const p of splitPages) storage.saveShard(p.key, p.raw);

  assert.equal(afterLeafSplit.depth, 2);
  const splitRootNode = JSON.parse(storage.loadShard(afterLeafSplit.pageKey));
  assert.equal(splitRootNode.children.length, 2);
  const leftLeafBytes = splitRootNode.children[0].byteLength;
  const rightLeafBytes = splitRootNode.children[1].byteLength;
  assert.ok(leftLeafBytes <= COW_CONSTANTS.TARGET_PAGE_BYTES && rightLeafBytes <= COW_CONSTANTS.TARGET_PAGE_BYTES);
  assert.ok(Math.abs(leftLeafBytes - rightLeafBytes) <= 600, `Expected balanced leaf split, got ${leftLeafBytes} vs ${rightLeafBytes}`);

  // 2. Index split balancing: 16 leaves under 1 index node, split 1 leaf -> 17 leaves -> [9, 8] not [16, 1]
  const sixteenLeafEntries = [];
  for (let i = 0; i < 16; i++) {
    const base = i * 10;
    for (let j = 0; j < 2; j++) {
      const key = `idx_${(base + j).toString().padStart(4, '0')}`;
      sixteenLeafEntries.push({ key, data: { id: key, pad: 'X'.repeat(1900) } });
    }
  }
  const idxPages1 = [];
  const idxRoot1 = buildTreeFromEntries('econ_hold', 1, sixteenLeafEntries, keyAlloc, idxPages1);
  for (const p of idxPages1) storage.saveShard(p.key, p.raw);
  assert.equal(idxRoot1.depth, 2);
  assert.equal(JSON.parse(storage.loadShard(idxRoot1.pageKey)).children.length, 16);

  const idxPages2 = [];
  const mut2 = new Map([['idx_0005', { key: 'idx_0005', data: { id: 'idx_0005', pad: 'Y'.repeat(1900) } }]]);
  const idxRoot2 = applyTreeMutations('econ_hold', 2, idxRoot1, mut2, storage, keyAlloc, idxPages2);
  for (const p of idxPages2) storage.saveShard(p.key, p.raw);
  assert.equal(idxRoot2.depth, 3);

  const level3Node = JSON.parse(storage.loadShard(idxRoot2.pageKey));
  assert.equal(level3Node.children.length, 2);
  const leftChildNode = JSON.parse(storage.loadShard(level3Node.children[0].pageKey));
  const rightChildNode = JSON.parse(storage.loadShard(level3Node.children[1].pageKey));
  assert.equal(leftChildNode.children.length, 9);
  assert.equal(rightChildNode.children.length, 8);
});

test('Bounded high-volume sequential and mixed insert/update/delete cases with byte limits and cold recovery', () => {
  const storage = createMemoryStorage();
  const keyAlloc = new MonotonicKeyAllocator(520000);

  // 1. Sequential single-record inserts (1,500 ascending records) via incremental applyTreeMutations
  let catDesc = null;
  const expectedSequential = new Map();
  let gen = 1;
  for (let i = 0; i < 1500; i++) {
    gen++;
    const key = `seq_${i.toString().padStart(5, '0')}`;
    const entry = { key, data: { id: key, seq: i, payload: 'S'.repeat(240) } };
    expectedSequential.set(key, entry);
    const outPages = [];
    catDesc = applyTreeMutations('econ_hold', gen, catDesc, new Map([[key, entry]]), storage, keyAlloc, outPages);
    for (const p of outPages) {
      assert.ok(p.byteLength <= COW_CONSTANTS.MAX_PAGE_CEILING_BYTES, `Page ${p.key} exceeded 16KiB`);
      assert.ok(p.byteLength <= COW_CONSTANTS.STRICT_PROPERTY_LIMIT_BYTES);
      storage.saveShard(p.key, p.raw);
    }
    assert.ok(catDesc.depth >= 1 && catDesc.depth <= COW_CONSTANTS.MAX_TREE_DEPTH, `Depth ${catDesc.depth} exceeded ceiling at i=${i}`);
  }
  clearVerifiedPageCache(storage);
  const scannedSeq = scanAllEntriesInTree(storage, catDesc);
  assert.equal(scannedSeq.length, 1500);
  for (const ent of scannedSeq) {
    assert.deepEqual(ent.data, expectedSequential.get(ent.key).data);
  }

  // 2. Mixed insert/update/delete/segmented workload through StorageGateway with cold recovery
  const gwStorage = createMemoryStorage();
  const gw = new StorageGateway(gwStorage, { initialSeqHWM: 550000 });
  gw.initFresh(1, { econ_acc: [{ accountId: 'acc_0001', coins: 1000, revision: 1 }] }, { reserveDiamonds: 100 });

  const expectedHolds = new Map();
  let g = 2;
  for (let step = 0; step < 300; step++) {
    gw.beginTransactionDraft(g, g + 1);
    gw.stageIntentRecord('econ_op', `op_${step}`, { opId: `op_${step}`, status: 'INTENT' });
    assert.equal(gw.commitIntent().outcome, PUBLICATION_OUTCOMES.COMMITTED);

    // Mix ascending, descending, hashed keys, updates, deletes, and occasional >4KiB segmented hold
    const ascKey = `mix_asc_${step.toString().padStart(4, '0')}`;
    const descKey = `mix_desc_${(9999 - step).toString().padStart(4, '0')}`;
    const hashedKey = `mix_h_${((step * 2654435761) >>> 0).toString(16).padStart(8, '0')}`;
    const holdA = { holdId: ascKey, kind: 'SERVICE_STATE', coins: 0, status: 'HELD', note: 'A'.repeat(220) };
    const holdD = { holdId: descKey, kind: 'SERVICE_STATE', coins: 0, status: 'HELD', note: 'D'.repeat(220) };
    const holdH = step % 50 === 0
      ? { holdId: hashedKey, kind: 'SERVICE_STATE', coins: 0, status: 'HELD', note: 'SEG_'.repeat(1200) }
      : { holdId: hashedKey, kind: 'SERVICE_STATE', coins: 0, status: 'HELD', note: 'H'.repeat(220) };

    gw.stageRecord('econ_hold', ascKey, holdA);
    gw.stageRecord('econ_hold', descKey, holdD);
    gw.stageRecord('econ_hold', hashedKey, holdH);
    expectedHolds.set(ascKey, holdA);
    expectedHolds.set(descKey, holdD);
    expectedHolds.set(hashedKey, holdH);

    if (step > 10 && step % 5 === 0) {
      const updKey = `mix_asc_${(step - 10).toString().padStart(4, '0')}`;
      const updHold = { holdId: updKey, kind: 'SERVICE_STATE', coins: 0, status: 'HELD', note: 'U'.repeat(260) };
      gw.stageRecord('econ_hold', updKey, updHold);
      expectedHolds.set(updKey, updHold);
    }
    if (step > 20 && step % 7 === 0) {
      const delKey = `mix_desc_${(9999 - (step - 20)).toString().padStart(4, '0')}`;
      gw.stageRecord('econ_hold', delKey, null);
      expectedHolds.delete(delKey);
    }
    assert.equal(gw.commitFinal().outcome, PUBLICATION_OUTCOMES.COMMITTED);
    g += 2;
  }

  clearVerifiedPageCache(gwStorage);
  const coldGw = StorageGateway.recover(gwStorage);
  assert.ok(coldGw);
  assert.ok(coldGw.getActiveMasterRoot().categoryRoots.econ_hold.depth <= COW_CONSTANTS.MAX_TREE_DEPTH);
  assert.equal(coldGw.cache.get('econ_hold').size, expectedHolds.size);
  for (const [k, v] of expectedHolds.entries()) {
    assert.deepEqual(coldGw.getRecord('econ_hold', k), v);
  }
  coldGw.assertConservation('MIXED_WORKLOAD_COLD');

  // 3. Index node byte-limit enforcement with long keys (~1200 bytes each) and illegal >16KiB entry check
  const longKeyStorage = createMemoryStorage();
  const longEntries = [];
  for (let i = 0; i < 20; i++) {
    const key = `long_${i.toString().padStart(3, '0')}_${'K'.repeat(1200)}`;
    longEntries.push({ key, data: { id: i, v: 'V'.repeat(2800) } });
  }
  const longPages = [];
  const longRoot = buildTreeFromEntries('econ_hold', 1, longEntries, keyAlloc, longPages);
  for (const p of longPages) {
    assert.ok(p.byteLength <= COW_CONSTANTS.MAX_PAGE_CEILING_BYTES, `Index/leaf page ${p.key} exceeded 16KiB: ${p.byteLength}`);
    longKeyStorage.saveShard(p.key, p.raw);
  }
  assert.ok(longRoot.depth <= COW_CONSTANTS.MAX_TREE_DEPTH);
  assert.equal(scanAllEntriesInTree(longKeyStorage, longRoot).length, 20);

  // Single unsegmented entry > 16KiB must still fail closed
  const illegalEntries = [{ key: 'too_big', data: { blob: 'Z'.repeat(17000) } }];
  assert.throws(
    () => buildTreeFromEntries('econ_hold', 2, illegalEntries, keyAlloc, []),
    /STORAGE_ERROR: Packed node for econ_hold exceeds 16KiB ceiling/
  );
});

test('Affected-category rebuild from verified records on shape overflow preserves other categories, fails closed on corruption and genuine capacity overflow', () => {
  // Helper to construct a valid skewed depth-4 tree with only ~61 leaves (full spine at index 0)
  function buildSkewedDepth4Tree(storage, keyAlloc) {
    const pages = [];
    const expected = new Map();
    let seq = 0;
    const makeLeaf = (count = 1) => {
      const entries = [];
      for (let c = 0; c < count; c++) {
        const key = `h_${(seq++).toString().padStart(6, '0')}`;
        const entry = { key, data: { holdId: key, kind: 'SERVICE_STATE', coins: 0, status: 'HELD', pad: 'P'.repeat(200) } };
        entries.push(entry);
        expected.set(key, entry);
      }
      const packed = packNode('econ_hold', 1, { type: 'cow_leaf', category: 'econ_hold', depth: 1, entries }, keyAlloc);
      pages.push(packed);
      return { keyRangeEnd: packed.keyRangeEnd, pageKey: packed.pageKey, checksum: packed.checksum, byteLength: packed.byteLength, count: packed.count };
    };
    const packIdx = (depth, children) => {
      const packed = packNode('econ_hold', 1, { type: 'cow_index', category: 'econ_hold', depth, children }, keyAlloc);
      pages.push(packed);
      return { keyRangeEnd: packed.keyRangeEnd, pageKey: packed.pageKey, checksum: packed.checksum, byteLength: packed.byteLength, count: packed.count };
    };

    // Full depth-2 node (16 leaves, first leaf ~4000 bytes so inserting into it splits!)
    const fullD2Children = [makeLeaf(15)];
    for (let i = 1; i < 16; i++) fullD2Children.push(makeLeaf(1));
    const fullD2 = packIdx(2, fullD2Children);

    // Full depth-3 node (16 depth-2 children: fullD2 + 15 single-leaf depth-2 nodes)
    const fullD3Children = [fullD2];
    for (let i = 1; i < 16; i++) fullD3Children.push(packIdx(2, [makeLeaf(1)]));
    const fullD3 = packIdx(3, fullD3Children);

    // Full depth-4 root (16 depth-3 children: fullD3 + 15 single-leaf depth-3 nodes)
    const rootChildren = [fullD3];
    for (let i = 1; i < 16; i++) rootChildren.push(packIdx(3, [packIdx(2, [makeLeaf(1)])]));
    const rootPacked = packNode('econ_hold', 1, { type: 'cow_index', category: 'econ_hold', depth: 4, children: rootChildren }, keyAlloc);
    pages.push(rootPacked);

    for (const p of pages) storage.saveShard(p.pageKey, p.raw);
    const rootDesc = { pageKey: rootPacked.pageKey, checksum: rootPacked.checksum, byteLength: rootPacked.byteLength, count: rootPacked.count, depth: 4 };
    return { rootDesc, expected, pages };
  }

  // 1. StorageGateway: shape overflow in econ_hold rebuilds ONLY econ_hold, leaving econ_acc & segmented econ_ret untouched
  {
    const storage = createMemoryStorage();
    const gw = new StorageGateway(storage, { initialSeqHWM: 600000 });
    const items = Array.from({ length: 162 }, (_, i) => ({ slotIndex: i, typeId: 'minecraft:diamond', count: 1 }));
    const manifest = { manifestId: 'ret_skew_001', itemCount: 162, items, status: 'OPEN' };
    gw.initFresh(1, {
      econ_acc: [{ accountId: 'acc_0001', coins: 1000, revision: 1 }],
      econ_ret: [manifest],
    }, { reserveDiamonds: 100 });

    const { rootDesc: skewedHoldDesc, expected: holdExpected } = buildSkewedDepth4Tree(storage, gw.getKeyAllocator());
    // Install skewed depth-4 econ_hold root cleanly into generation 2 master root
    const prevRoot = gw.getActiveMasterRoot();
    const seededRoot = {
      ...prevRoot,
      generation: 2,
      seqHWM: gw.getKeyAllocator().getSeqHWM(),
      categoryRoots: { ...prevRoot.categoryRoots, econ_hold: skewedHoldDesc },
    };
    const encoded = createEncodedRoot(seededRoot, gw.getKeyAllocator(), 2);
    const pub = publishCandidateRoot(storage, encoded.candidate, encoded.rootKey, [], gw.getActiveMeta(), gw.getFence(), {
      rootRaw: encoded.rootRaw,
      rootBytes: encoded.rootBytes,
      rootChecksum: encoded.rootChecksum,
    });
    assert.equal(pub.outcome, PUBLICATION_OUTCOMES.COMMITTED);
    gw.initFromRoot(encoded.candidate, pub.meta, prevRoot);

    const accDescBefore = gw.getActiveMasterRoot().categoryRoots.econ_acc;
    const retDescBefore = gw.getActiveMasterRoot().categoryRoots.econ_ret;

    // Insert into full leaf[0] of skewed branch -> incremental path-copy hits depth 5 -> rebuilds ONLY econ_hold
    const triggerHold = { holdId: 'h_000000_trigger', kind: 'SERVICE_STATE', coins: 0, status: 'HELD', pad: 'T'.repeat(200) };
    gw.beginTransactionDraft(3, 4);
    gw.stageIntentRecord('econ_op', 'op_rebuild_1', { opId: 'op_rebuild_1', status: 'INTENT' });
    assert.equal(gw.commitIntent().outcome, PUBLICATION_OUTCOMES.COMMITTED);
    gw.stageRecord('econ_hold', 'h_000000_trigger', triggerHold);
    const finalRes = gw.commitFinal();
    assert.equal(finalRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);

    const afterRoot = gw.getActiveMasterRoot();
    assert.ok(afterRoot.categoryRoots.econ_hold.depth <= COW_CONSTANTS.MAX_TREE_DEPTH);
    assert.equal(afterRoot.categoryRoots.econ_hold.count, holdExpected.size + 1);
    // Untouched categories preserve exact pageKey and checksum
    assert.equal(afterRoot.categoryRoots.econ_acc.pageKey, accDescBefore.pageKey);
    assert.equal(afterRoot.categoryRoots.econ_acc.checksum, accDescBefore.checksum);
    assert.equal(afterRoot.categoryRoots.econ_ret.pageKey, retDescBefore.pageKey);
    assert.equal(afterRoot.categoryRoots.econ_ret.checksum, retDescBefore.checksum);

    // Cold recovery verifies all records and segmented manifest
    clearVerifiedPageCache(storage);
    const cold = StorageGateway.recover(storage);
    assert.ok(cold);
    assert.equal(cold.getAccount('acc_0001').coins, 1000);
    assert.equal(cold.getRecord('econ_ret', 'ret_skew_001').items.length, 162);
    assert.deepEqual(cold.getRecord('econ_hold', 'h_000000_trigger'), triggerHold);
    for (const [k, ent] of holdExpected.entries()) {
      assert.deepEqual(cold.getRecord('econ_hold', k), ent.data);
    }

    // Exercise interrupted publication during rebuild (child write drop -> PROVEN_NOT_PUBLISHED, last good root intact)
    const { rootDesc: skewed2 } = buildSkewedDepth4Tree(storage, cold.getKeyAllocator());
    const root5 = cold.getActiveMasterRoot();
    const seeded2 = { ...root5, generation: 5, seqHWM: cold.getKeyAllocator().getSeqHWM(), categoryRoots: { ...root5.categoryRoots, econ_hold: skewed2 } };
    const enc2 = createEncodedRoot(seeded2, cold.getKeyAllocator(), 5);
    const pub2 = publishCandidateRoot(storage, enc2.candidate, enc2.rootKey, [], cold.getActiveMeta(), cold.getFence(), {
      rootRaw: enc2.rootRaw, rootBytes: enc2.rootBytes, rootChecksum: enc2.rootChecksum,
    });
    assert.equal(pub2.outcome, PUBLICATION_OUTCOMES.COMMITTED);
    cold.initFromRoot(enc2.candidate, pub2.meta, root5);
    const lastGoodMetaRaw = storage.loadShard('econ_meta');

    const origSave = storage.saveShard.bind(storage);
    const origLoad = storage.loadShard.bind(storage);
    storage.saveShard = (k, v) => {
      if (k.startsWith('econ_p_7_')) throw new Error('REBUILD_CHILD_DROP');
      origSave(k, v);
    };
    cold.beginTransactionDraft(6, 7);
    cold.stageIntentRecord('econ_op', 'op_rb_drop', { opId: 'op_rb_drop', status: 'INTENT' });
    assert.equal(cold.commitIntent().outcome, PUBLICATION_OUTCOMES.COMMITTED);
    const intentMetaRaw = storage.loadShard('econ_meta');
    cold.stageRecord('econ_hold', 'h_000000_drop', { holdId: 'h_000000_drop', kind: 'SERVICE_STATE', coins: 0, status: 'HELD' });
    const droppedFinal = cold.commitFinal();
    assert.equal(droppedFinal.outcome, PUBLICATION_OUTCOMES.PROVEN_NOT_PUBLISHED);
    assert.equal(storage.loadShard('econ_meta'), intentMetaRaw);
    assert.notEqual(intentMetaRaw, lastGoodMetaRaw);
    storage.saveShard = origSave;

    clearVerifiedPageCache(storage);
    const recoveredAfterDrop = StorageGateway.recover(storage);
    assert.equal(recoveredAfterDrop.getRecord('econ_hold', 'h_000000_drop'), null);
    assert.ok(recoveredAfterDrop.getRecord('econ_hold', 'h_000000'));

    // Exercise ambiguous readback after econ_meta landed during rebuild -> fences & cold restart recovers rebuilt tree
    const { rootDesc: skewed3 } = buildSkewedDepth4Tree(storage, recoveredAfterDrop.getKeyAllocator());
    const root8 = recoveredAfterDrop.getActiveMasterRoot();
    const seeded3 = { ...root8, generation: 8, seqHWM: recoveredAfterDrop.getKeyAllocator().getSeqHWM(), categoryRoots: { ...root8.categoryRoots, econ_hold: skewed3 } };
    const enc3 = createEncodedRoot(seeded3, recoveredAfterDrop.getKeyAllocator(), 8);
    const pub3 = publishCandidateRoot(storage, enc3.candidate, enc3.rootKey, [], recoveredAfterDrop.getActiveMeta(), recoveredAfterDrop.getFence(), {
      rootRaw: enc3.rootRaw, rootBytes: enc3.rootBytes, rootChecksum: enc3.rootChecksum,
    });
    assert.equal(pub3.outcome, PUBLICATION_OUTCOMES.COMMITTED);
    recoveredAfterDrop.initFromRoot(enc3.candidate, pub3.meta, root8);

    recoveredAfterDrop.beginTransactionDraft(9, 10);
    recoveredAfterDrop.stageIntentRecord('econ_op', 'op_rb_ambig', { opId: 'op_rb_ambig', status: 'INTENT' });
    assert.equal(recoveredAfterDrop.commitIntent().outcome, PUBLICATION_OUTCOMES.COMMITTED);
    const ambigHold = { holdId: 'h_000000_ambig', kind: 'SERVICE_STATE', coins: 0, status: 'HELD', pad: 'M'.repeat(200) };
    recoveredAfterDrop.stageRecord('econ_hold', 'h_000000_ambig', ambigHold);

    storage.saveShard = (k, v) => {
      origSave(k, v);
      if (k === 'econ_meta' && JSON.parse(v).generation === 10) {
        storage.loadShard = (lk) => {
          if (lk === 'econ_meta') throw new Error('REBUILD_META_READBACK_TIMEOUT');
          return origLoad(lk);
        };
      }
    };
    assert.throws(() => recoveredAfterDrop.commitFinal(), AmbiguousPublicationError);
    assert.equal(recoveredAfterDrop.getFence().isFenced(), true);

    storage.saveShard = origSave;
    storage.loadShard = origLoad;
    clearVerifiedPageCache(storage);
    const coldAfterAmbig = StorageGateway.recover(storage);
    assert.ok(coldAfterAmbig);
    assert.ok(coldAfterAmbig.getActiveMasterRoot().categoryRoots.econ_hold.depth <= COW_CONSTANTS.MAX_TREE_DEPTH);
    assert.deepEqual(coldAfterAmbig.getRecord('econ_hold', 'h_000000_ambig'), ambigHold);
  }

  // 2. Storage corruption in untouched sibling during shape-overflow rebuild MUST fail closed
  {
    const storage = createMemoryStorage();
    const keyAlloc = new MonotonicKeyAllocator(700000);
    const { rootDesc, pages } = buildSkewedDepth4Tree(storage, keyAlloc);
    // Corrupt the last leaf (untouched sibling branch)
    const lastLeaf = pages.find((p) => p.node.type === 'cow_leaf' && p.keyRangeEnd !== pages[0].keyRangeEnd);
    storage.saveShard(lastLeaf.pageKey, '{corrupt_sibling_page');
    clearVerifiedPageCache(storage);

    assert.throws(
      () => applyTreeMutations('econ_hold', 2, rootDesc, new Map([['h_000000_x', { key: 'h_000000_x', data: { id: 'x', pad: 'X'.repeat(200) } }]]), storage, keyAlloc, []),
      /STORAGE_ERROR: Checksum mismatch|STORAGE_ERROR: Corrupted JSON/
    );
  }

  // 3. Genuine capacity overflow (> 4096 leaves even after balanced rebuild) must fail closed
  {
    const storage = createMemoryStorage();
    const keyAlloc = new MonotonicKeyAllocator(750000);
    const maxEntries = [];
    // 4096 entries of ~2200 bytes -> 1 entry per leaf -> 4096 leaves (exact depth 4 capacity)
    for (let i = 0; i < 4096; i++) {
      maxEntries.push({ key: `cap_${i.toString().padStart(5, '0')}`, data: { id: i, pad: 'C'.repeat(2200) } });
    }
    const initPages = [];
    const fullDepth4Root = buildTreeFromEntries('econ_hold', 1, maxEntries, keyAlloc, initPages);
    assert.equal(fullDepth4Root.depth, 4);
    for (const p of initPages) storage.saveShard(p.key, p.raw);

    // Inserting 4097th 2200-byte entry cannot fit in depth <= 4 even after rebuild -> must fail closed
    assert.throws(
      () => applyTreeMutations(
        'econ_hold',
        2,
        fullDepth4Root,
        new Map([['cap_04096', { key: 'cap_04096', data: { id: 4096, pad: 'C'.repeat(2200) } }]]),
        storage,
        keyAlloc,
        []
      ),
      /STORAGE_ERROR: Tree depth exceeded ceiling/
    );
  }
});
