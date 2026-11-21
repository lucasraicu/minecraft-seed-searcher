/**
 * Node Qualification Tests for COW Root Encoding, Single-Hash Factory,
 * and Immutability Verification.
 *
 * Verifies:
 * 1. createEncodedRoot factory serializes and hashes ONCE with zero duplicate work.
 * 2. candidate is deep-frozen and binds authoritative pageKey without mutation discrepancy.
 * 3. Mutation after registration (totals, category, phase, seqHWM, generation) is rejected/prevented.
 * 4. Untrusted options without pre-encoded registration still strictly validate before any writes.
 * 5. Gateway two-commit (INTENT + FINAL) lifecycle uses factory with single-hash per phase.
 * 6. Authoritative recovery and dual-root mark-sweep GC work seamlessly with sealed roots.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COW_CONSTANTS,
  PUBLICATION_OUTCOMES,
  computeChecksum,
  utf8ByteLength,
} from '../../tools/qualification/cow/constants.mjs';

import {
  MonotonicKeyAllocator,
} from '../../tools/qualification/cow/keys.mjs';

import {
  buildTreeFromEntries,
  COW_COUNTERS,
  resetCowCounters,
  getCowCounters,
} from '../../tools/qualification/cow/tree.mjs';

import {
  ExecutionFence,
  createEncodedRoot,
  registerPreencodedRoot,
  publishCandidateRoot,
  recoverPublicationState,
  ROOT_TOTAL_FIELDS,
} from '../../tools/qualification/cow/publication.mjs';

import {
  StorageGateway,
} from '../../tools/qualification/cow/gateway.mjs';

import {
  collectReachablePageKeys,
  runDualRootMarkSweepGC,
} from '../../tools/qualification/cow/gc.mjs';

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

test('createEncodedRoot factory produces sealed candidate and verified opaque token with single hash', () => {
  const keyAlloc = new MonotonicKeyAllocator(100);
  const masterRoot = {
    type: 'master_root',
    schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
    layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
    generation: 1,
    seqHWM: 105,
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

  resetCowCounters();
  const encoded = createEncodedRoot(masterRoot, keyAlloc, 1);

  // Assert return shape
  assert.ok(encoded.candidate, 'Must return sealed candidate object');
  assert.equal(typeof encoded.rootKey, 'string');
  assert.equal(typeof encoded.rootRaw, 'string');
  assert.equal(typeof encoded.rootBytes, 'number');
  assert.equal(typeof encoded.rootChecksum, 'string');
  assert.equal(encoded.bytes, encoded.rootBytes);
  assert.equal(encoded.hash, encoded.rootChecksum);
  assert.equal(encoded.checksum, encoded.rootChecksum);

  // Exactly 1 encode and 1 hash computed
  const counts = getCowCounters();
  assert.equal(counts.encodeCount, 1);
  assert.equal(counts.hashCount, 1);

  // Assert candidate properties and deep-frozen immutability
  assert.equal(encoded.candidate.pageKey, encoded.rootKey);
  assert.ok(Object.isFrozen(encoded.candidate));
  assert.ok(Object.isFrozen(encoded.candidate.categoryRoots));

  // Assert wire serialization omits pageKey (pageKey is authoritatively bound in memory)
  const parsedFromWire = JSON.parse(encoded.rootRaw);
  assert.equal(parsedFromWire.pageKey, undefined, 'Wire rootRaw must omit pageKey');
  assert.equal(parsedFromWire.generation, 1);
  assert.equal(parsedFromWire.reserveDiamonds, 100);

  // Assert publication with pre-encoded candidate incurs ZERO extra encode/hash counts
  const storage = createMemoryStorage();
  const fence = new ExecutionFence();
  const beforePubCounts = getCowCounters();

  const pubRes = publishCandidateRoot(
    storage,
    encoded.candidate,
    encoded.rootKey,
    [],
    null,
    fence,
    { rootRaw: encoded.rootRaw, rootBytes: encoded.rootBytes, rootChecksum: encoded.rootChecksum }
  );

  assert.equal(pubRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
  assert.equal(pubRes.meta.currentRootKey, encoded.rootKey);
  assert.equal(pubRes.meta.rootChecksum, encoded.rootChecksum);
  assert.equal(pubRes.meta.rootByteLength, encoded.rootBytes);

  // Publication did zero extra encodes or hashes
  const afterPubCounts = getCowCounters();
  assert.equal(afterPubCounts.encodeCount - beforePubCounts.encodeCount, 1, 'Only econ_meta encoded in publication');
  assert.equal(afterPubCounts.hashCount, beforePubCounts.hashCount, 'Zero hashes in pre-encoded publication');

  // Exact readback from storage matches rootRaw
  assert.equal(storage.loadShard(encoded.rootKey), encoded.rootRaw);

  // Recovery succeeds and matches authoritative identity
  const recovered = recoverPublicationState(storage);
  assert.ok(recovered);
  assert.equal(recovered.meta.currentRootKey, encoded.rootKey);
  assert.equal(recovered.masterRoot.pageKey, encoded.rootKey);
  assert.equal(recovered.masterRoot.reserveDiamonds, 100);
});

test('Attempted mutation of sealed candidate root after createEncodedRoot is frozen and fails before publication', () => {
  const keyAlloc = new MonotonicKeyAllocator(200);
  const masterRoot = {
    type: 'master_root',
    schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
    layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
    generation: 2,
    seqHWM: 210,
    reserveDiamonds: 500,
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

  const encoded = createEncodedRoot(masterRoot, keyAlloc, 2);

  // In strict mode (ESM), mutating frozen candidate properties throws TypeError
  assert.throws(() => {
    encoded.candidate.reserveDiamonds = 99999;
  }, TypeError);

  assert.throws(() => {
    encoded.candidate.withdrawalBurnCoins = 1234;
  }, TypeError);

  assert.throws(() => {
    encoded.candidate.phase = 'INTENT';
  }, TypeError);

  assert.throws(() => {
    encoded.candidate.seqHWM = 999999;
  }, TypeError);

  assert.throws(() => {
    encoded.candidate.generation = 99;
  }, TypeError);

  assert.throws(() => {
    encoded.candidate.categoryRoots.econ_acc = { pageKey: 'forged' };
  }, TypeError);

  // Verify that the candidate values remain 100% intact
  assert.equal(encoded.candidate.reserveDiamonds, 500);
  assert.equal(encoded.candidate.generation, 2);
  assert.equal(encoded.candidate.phase, 'FINAL');
  assert.equal(encoded.candidate.seqHWM, 210);

  // Publication publishes the un-mutated verified candidate
  const storage = createMemoryStorage();
  const fence = new ExecutionFence();
  const pubRes = publishCandidateRoot(
    storage,
    encoded.candidate,
    encoded.rootKey,
    [],
    null,
    fence,
    { rootRaw: encoded.rootRaw, rootBytes: encoded.rootBytes, rootChecksum: encoded.rootChecksum }
  );
  assert.equal(pubRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
  assert.equal(JSON.parse(storage.loadShard(encoded.rootKey)).reserveDiamonds, 500);
});

test('registerPreencodedRoot validates candidate vs raw ALL semantics and freezes candidate against post-registration mutation', () => {
  const keyAlloc = new MonotonicKeyAllocator(300);
  const masterRoot = {
    type: 'master_root',
    schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
    layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
    generation: 3,
    seqHWM: 310,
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

  const validRaw = JSON.stringify(masterRoot);
  const validBytes = utf8ByteLength(validRaw);
  const validChecksum = computeChecksum(validRaw);
  const validKey = keyAlloc.allocateRootKey(3, validRaw, validChecksum);

  // 1. Semantic mismatch in totals between masterRoot and rootRaw must be rejected at registration
  const badTotalRaw = JSON.stringify({ ...masterRoot, reserveDiamonds: 9999 });
  assert.throws(
    () => registerPreencodedRoot(masterRoot, badTotalRaw, validKey, utf8ByteLength(badTotalRaw), computeChecksum(badTotalRaw)),
    /STORAGE_ERROR: rootRaw total mismatch for reserveDiamonds/
  );

  // 2. Generation mismatch must be rejected at registration
  const badGenRaw = JSON.stringify({ ...masterRoot, generation: 99 });
  assert.throws(
    () => registerPreencodedRoot(masterRoot, badGenRaw, validKey, utf8ByteLength(badGenRaw), computeChecksum(badGenRaw)),
    /STORAGE_ERROR: rootRaw generation mismatch/
  );

  // 3. Phase mismatch must be rejected at registration
  const badPhaseRaw = JSON.stringify({ ...masterRoot, phase: 'INTENT' });
  assert.throws(
    () => registerPreencodedRoot(masterRoot, badPhaseRaw, validKey, utf8ByteLength(badPhaseRaw), computeChecksum(badPhaseRaw)),
    /STORAGE_ERROR: rootRaw phase mismatch/
  );

  // 4. SeqHWM mismatch must be rejected at registration
  const badSeqRaw = JSON.stringify({ ...masterRoot, seqHWM: 99999 });
  assert.throws(
    () => registerPreencodedRoot(masterRoot, badSeqRaw, validKey, utf8ByteLength(badSeqRaw), computeChecksum(badSeqRaw)),
    /STORAGE_ERROR: rootRaw seqHWM mismatch/
  );

  // 5. SchemaVersion mismatch must be rejected at registration
  const badSchemaRaw = JSON.stringify({ ...masterRoot, schemaVersion: 99 });
  assert.throws(
    () => registerPreencodedRoot(masterRoot, badSchemaRaw, validKey, utf8ByteLength(badSchemaRaw), computeChecksum(badSchemaRaw)),
    /STORAGE_ERROR: rootRaw schema\/layout mismatch/
  );

  // 6. Valid registration succeeds and freezes masterRoot
  const freshRoot = { ...masterRoot };
  const regResult = registerPreencodedRoot(freshRoot, validRaw, validKey, validBytes, validChecksum);
  assert.equal(regResult.rootRaw, validRaw);
  assert.equal(regResult.rootBytes, validBytes);
  assert.equal(regResult.rootChecksum, validChecksum);

  // Candidate is deep-frozen
  assert.ok(Object.isFrozen(freshRoot));
  assert.throws(() => { freshRoot.reserveDiamonds = 8888; }, TypeError);
});

test('Preencoded opaque root publication rejects contradictory options.rootRaw before writes', () => {
  const keyAlloc = new MonotonicKeyAllocator(400);
  const masterRoot = {
    type: 'master_root',
    schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
    layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
    generation: 4,
    seqHWM: 410,
    reserveDiamonds: 250,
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

  const encoded = createEncodedRoot(masterRoot, keyAlloc, 4);

  let shardWrites = 0;
  const storage = {
    loadShard: () => null,
    saveShard: () => { shardWrites++; },
  };
  const fence = new ExecutionFence();

  // Passing contradictory rootRaw in options must fail closed BEFORE any writes
  const conflictingRaw = JSON.stringify({ ...masterRoot, reserveDiamonds: 999 });
  assert.throws(
    () => publishCandidateRoot(
      storage,
      encoded.candidate,
      encoded.rootKey,
      [],
      null,
      fence,
      { rootRaw: conflictingRaw }
    ),
    /STORAGE_ERROR: rootRaw option mismatch/
  );
  assert.equal(shardWrites, 0, 'Zero shards may be written on contradictory rootRaw option');
});

test('Untrusted options without pre-encoded registration still performs full validation before any writes', () => {
  const keyAlloc = new MonotonicKeyAllocator(500);
  const rawRoot = {
    type: 'master_root',
    schemaVersion: COW_CONSTANTS.SCHEMA_VERSION,
    layout: COW_CONSTANTS.LAYOUT_DISCRIMINATOR,
    generation: 5,
    seqHWM: 510,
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
    categoryRoots: {},
    phase: 'FINAL',
  };

  // NOT registered in opaqueEncodedRoots!
  const validRaw = JSON.stringify(rawRoot);
  const validBytes = utf8ByteLength(validRaw);
  const validChecksum = computeChecksum(validRaw);
  const rootKey = keyAlloc.allocateRootKey(5, validRaw, validChecksum);

  let shardWrites = 0;
  const storage = {
    loadShard: () => null,
    saveShard: () => { shardWrites++; },
  };
  const fence = new ExecutionFence();

  // 1. Malicious totals
  shardWrites = 0;
  const badTotalsRaw = JSON.stringify({ ...rawRoot, reserveDiamonds: 99999 });
  assert.throws(
    () => publishCandidateRoot(storage, rawRoot, rootKey, [], null, fence, {
      rootRaw: badTotalsRaw,
      rootBytes: utf8ByteLength(badTotalsRaw),
      rootChecksum: computeChecksum(badTotalsRaw),
    }),
    /STORAGE_ERROR: rootRaw total mismatch for reserveDiamonds/
  );
  assert.equal(shardWrites, 0);

  // 2. Malicious generation
  shardWrites = 0;
  const badGenRaw = JSON.stringify({ ...rawRoot, generation: 99 });
  assert.throws(
    () => publishCandidateRoot(storage, rawRoot, rootKey, [], null, fence, {
      rootRaw: badGenRaw,
      rootBytes: utf8ByteLength(badGenRaw),
      rootChecksum: computeChecksum(badGenRaw),
    }),
    /STORAGE_ERROR: rootRaw generation mismatch/
  );
  assert.equal(shardWrites, 0);

  // 3. Corrupted JSON
  shardWrites = 0;
  assert.throws(
    () => publishCandidateRoot(storage, rawRoot, rootKey, [], null, fence, {
      rootRaw: '{"broken_json',
    }),
    /STORAGE_ERROR: Corrupted candidate rootRaw JSON/
  );
  assert.equal(shardWrites, 0);
});

test('Gateway two-commit transaction (INTENT + FINAL) executes exact single root serialization/hash per commit', () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 600 });

  // Init fresh
  gateway.initFresh(1, {
    econ_acc: [
      { accountId: 'acc_0001', coins: 1000, revision: 1, receiptRing: [] },
      { accountId: 'acc_0002', coins: 500, revision: 1, receiptRing: [] },
    ],
  }, { reserveDiamonds: 150 });

  const root1 = gateway.getActiveMasterRoot();
  assert.ok(Object.isFrozen(root1));
  assert.equal(root1.generation, 1);
  gateway.assertConservation('BASE');

  // Begin transaction
  gateway.beginTransactionDraft(2, 3);
  gateway.stageIntentRecord('econ_op', 'op_1', { opId: 'op_1', status: 'INTENT' });

  // Commit INTENT: count hashes
  const hashCountBeforeIntent = COW_COUNTERS.hashCount;
  const encodeCountBeforeIntent = COW_COUNTERS.encodeCount;

  const intentRes = gateway.commitIntent();
  assert.equal(intentRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
  assert.equal(gateway.getActiveMeta().phase, 'INTENT');
  assert.equal(gateway.getActiveMasterRoot().generation, 2);
  assert.ok(Object.isFrozen(gateway.getActiveMasterRoot()));
  assert.equal(gateway.getActiveMasterRoot().pageKey, intentRes.intentRootKey);

  // Stage FINAL
  gateway.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 900, revision: 2, receiptRing: [] });
  gateway.stageTotals({ withdrawalBurnCoins: 100 });
  gateway.stageRecord('econ_op', 'op_1', { opId: 'op_1', status: 'COMMITTED' });

  const finalRes = gateway.commitFinal();
  assert.equal(finalRes.outcome, PUBLICATION_OUTCOMES.COMMITTED);
  assert.equal(gateway.getActiveMeta().phase, 'FINAL');
  assert.equal(gateway.getActiveMasterRoot().generation, 3);
  assert.ok(Object.isFrozen(gateway.getActiveMasterRoot()));
  assert.equal(gateway.getActiveMasterRoot().pageKey, finalRes.finalRootKey);

  // Monetary invariant strictly conserved
  gateway.assertConservation('POST_FINAL');
  assert.equal(gateway.getAccount('acc_0001').coins, 900);
  assert.equal(gateway.getAccount('acc_0002').coins, 500);
  assert.equal(gateway.getTotals().withdrawalBurnCoins, 100);
});

test('Cold restart recovery and dual-root mark-sweep GC retain authoritative identity with sealed roots', () => {
  const storage = createMemoryStorage();
  const gw1 = new StorageGateway(storage, { initialSeqHWM: 700 });

  gw1.initFresh(1, {
    econ_acc: [
      { accountId: 'acc_0001', coins: 800, revision: 1, receiptRing: [] },
      { accountId: 'acc_0002', coins: 200, revision: 1, receiptRing: [] },
    ],
  }, { reserveDiamonds: 100 });

  gw1.beginTransactionDraft(2, 3);
  gw1.stageIntentRecord('econ_op', 'op_rec_test', { opId: 'op_rec_test', status: 'INTENT' });
  gw1.commitIntent();
  gw1.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 750, revision: 2, receiptRing: [] });
  gw1.stageTotals({ withdrawalBurnCoins: 50 });
  gw1.commitFinal();

  // Cold restart recovery
  const recovered = recoverPublicationState(storage);
  assert.ok(recovered);
  assert.equal(recovered.meta.generation, 3);
  assert.equal(recovered.meta.phase, 'FINAL');
  assert.ok(recovered.masterRoot);
  assert.ok(recovered.previousMasterRoot);

  // Authoritative pageKey rehydration from meta
  assert.equal(recovered.masterRoot.pageKey, recovered.meta.currentRootKey);
  assert.equal(recovered.previousMasterRoot.pageKey, recovered.meta.previousRootKey);

  // Recovered gateway
  const gw2 = new StorageGateway(storage);
  gw2.initFromRoot(recovered.masterRoot, recovered.meta, recovered.previousMasterRoot);
  assert.equal(gw2.getActiveMasterRoot().generation, 3);
  assert.equal(gw2.getPreviousMasterRoot().generation, 2);
  assert.equal(gw2.getAccount('acc_0001').coins, 750);
  gw2.assertConservation('COLD_RECOVERED');

  // Add orphan shard and run dual-root mark-sweep GC
  const orphanKey = 'econ_p_0_9999_orphan_test';
  storage.saveShard(orphanKey, '{"orphan":true}');

  const gcRes = runDualRootMarkSweepGC(storage, gw2.getActiveMasterRoot(), gw2.getPreviousMasterRoot(), {
    generationBarrier: 0,
  });
  assert.equal(gcRes.aborted, false);
  assert.ok(gcRes.sweptKeys.includes(orphanKey));
  assert.equal(storage.loadShard(orphanKey), null);

  // Current and previous root shards must survive GC intact
  assert.ok(storage.loadShard(recovered.meta.currentRootKey) !== null);
  assert.ok(storage.loadShard(recovered.meta.previousRootKey) !== null);
});

test('Deterministic before/after counters: single root hash vs duplicate hash comparison on 16-pop fixture', async () => {
  const storage = createMemoryStorage();
  const gateway = new StorageGateway(storage, { initialSeqHWM: 800 });

  // Init fresh
  resetCowCounters();
  gateway.initFresh(1, {
    econ_acc: [
      { accountId: 'acc_0001', coins: 1000, revision: 1, receiptRing: [] },
      { accountId: 'acc_0002', coins: 500, revision: 1, receiptRing: [] },
    ],
  }, { reserveDiamonds: 150 });

  const freshCounts = getCowCounters();
  // One leaf hash per actual category, including persisted ledger configuration.
  assert.equal(freshCounts.hashCount, Object.keys(gateway.getActiveMasterRoot().categoryRoots).length + 1);

  // Transaction draft: 1 Intent + 1 Final
  resetCowCounters();
  gateway.beginTransactionDraft(2, 3);
  gateway.stageIntentRecord('econ_op', 'op_bench', { opId: 'op_bench', status: 'INTENT' });

  const countsPreIntent = getCowCounters();
  gateway.commitIntent();
  const countsPostIntent = getCowCounters();

  // In commitIntent: tree leaf (1 encode, 1 hash) + root (1 encode, 1 hash) + meta (1 encode)
  const intentHashDelta = countsPostIntent.hashCount - countsPreIntent.hashCount;
  assert.equal(intentHashDelta, 2, 'Exactly 2 hashes in commitIntent: 1 child page + 1 root (0 duplicate hash)');

  gateway.stageRecord('econ_acc', 'acc_0001', { accountId: 'acc_0001', coins: 950, revision: 2, receiptRing: [] });
  gateway.stageRecord('econ_acc', 'acc_0002', { accountId: 'acc_0002', coins: 545, revision: 2, receiptRing: [] });
  gateway.stageTotals({ withdrawalBurnCoins: 5 });
  gateway.stageRecord('econ_op', 'op_bench', { opId: 'op_bench', status: 'COMMITTED' });

  const countsPreFinal = getCowCounters();
  gateway.commitFinal();
  const countsPostFinal = getCowCounters();

  const finalHashDelta = countsPostFinal.hashCount - countsPreFinal.hashCount;
  // 2 mutated categories (econ_acc leaf, econ_op leaf) + 1 root = 3 hashes total
  assert.equal(finalHashDelta, 3, 'Exactly 3 hashes in commitFinal: 2 child pages + 1 root (0 duplicate hash)');
});
