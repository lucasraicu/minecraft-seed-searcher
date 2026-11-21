# Copy-On-Write (COW) Hierarchical Engine: Intent Preservation & Pre-encoded Root Validation Report

> **Role**: Gemini High Coding Worker (`gemini-1`) delegated by Codex  
> **Status**: AUTHORIZED COW SAFETY FIX COMPLETE (INTENT PRESERVATION & ROOT VALIDATION) — Task-Scoped Owned Paths Only  
> **Notice**: Implemented strictly in approved owned paths (`server-addons/economy/tools/qualification/cow/publication.mjs`, `server-addons/economy/tools/qualification/cow/gateway.mjs`, `server-addons/economy/tests/qualification/cow_persistence_test.mjs`, `reviews/all-systems-execution-2026-10-25/cow_probe_bundle.js`, `reviews/all-systems-execution-2026-10-25/COW_PROTOTYPE_IMPLEMENTATION.md`). **Zero edits were made to `src/core/` financial core paths.** Native qualification gate remains pending Codex independent execution in disposable BDS Docker runtime.

---

## 1. Executive Summary & Safety Corrections Overview

This fix addresses two critical correctness and safety defects in the COW publication and recovery base:

### 1.1 Intent Preservation & Restoration of Memory-Only `rollbackDraft()`
- **Problem**: In experimental base `7c`, `StorageGateway.rollbackDraft()` was modified to automatically call `rollbackUnfinishedIntent()` when `this.activeDraft.intentCommitted` was true, rewriting the authoritative `econ_meta` pointer back to the previous root. This altered ordinary transaction discard semantics and erased durably committed `INTENT` journal/evidence without proving an absence of downstream physical delivery or custody effects.
- **Correction**:
  - Restored `rollbackDraft()` strictly to **memory draft discard only** (`this.activeDraft = null;`). When intent was published, persistent state (`econ_meta`, intent root, and `econ_op` journal entries) remains untouched byte-for-byte in storage and in `activeMasterRoot` / `activeMeta`.
  - Discarding an active in-memory draft no longer rewrites authoritative metadata or reverts storage.
  - Separated explicit recovery into a dedicated method: `gateway.rollbackUnfinishedIntent(recoveredIntent = null)` delegating to `rollbackUnfinishedIntent(this.storagePort, intent)`. This explicit rollback is reserved strictly for operator/qualification recovery flows and is **never** invoked by generic error catch or ordinary draft rollback.
  - Cold recovery via `recoverIntentVsFinal()` correctly returns `INTENT_PENDING` with all pending op journal evidence intact.
  - Reference-safe dual-root GC under `generationBarrier: 0` verifies that zero live intent pages, root shards, or category entries are pruned.

### 1.2 Non-Tautological Pre-Encoded Root Validation & Opaque Owned Object Registration
- **Problem**: Previously, `publishCandidateRoot()` attempted to validate `options.rootBytes` and `options.rootChecksum` by assigning `candidateRootBytes = (typeof options.rootBytes === 'number') ? options.rootBytes : ...` and then asserting `options.rootBytes !== candidateRootBytes`. This comparison was completely tautological and never detected mismatches. Furthermore, `options.rootRaw` was accepted without validating that it actually matched `candidateMasterRoot`, leaving open the possibility of generation, total, or candidate key tampering.
- **Correction**:
  - Introduced `registerPreencodedRoot(masterRoot, rootRaw, rootKey, byteLength, checksum)` backed by an unforgeable private `WeakMap` (`opaqueEncodedRoots`).
  - Trusted components (`StorageGateway.initFresh`, `initFreshChunked`, `commitIntent`, `commitFinal`) register verified pre-encoded descriptors at creation time. Hot-path publication validates the binding once and bypasses redundant JSON re-parsing and re-hashing, maintaining the >67% reduction in stringifications and hash counts.
  - If untrusted `options.rootRaw` is passed (or does not match the registered opaque descriptor), `publishCandidateRoot()` executes rigorous validation:
    - Asserts `options.rootBytes` against actual `utf8ByteLength(candidateRootRaw)`.
    - Asserts `options.rootChecksum` against actual `computeChecksum(candidateRootRaw)`.
    - Parses `candidateRootRaw` and validates exact matching against `candidateMasterRoot` for:
      - `generation`
      - `pageKey` / `currentRootKey`
      - All monetary total fields (`reserveDiamonds`, `withdrawalBurnCoins`, `marketTaxBurnCoins`, `ticketBurnCoins`, `otherFeeBurnCoins`, `jobHeldCoins`, `lotteryPotCoins`, `lotteryReservedCoins`, `lotteryClaimsCoins`, `marketTaxSplitBit`)
      - `phase`, `schemaVersion`, and `layout`.
    - Any mismatch throws immediately **before** writing any child page or mutating `econ_meta` (`shardWrites === 0`).
  - Valid pre-encoded roots publish cleanly, write authoritative checksums and byte lengths to `econ_meta`, and remain 100% recoverable on cold startup.

---

## 2. Technical Clarification: Verification Metrics & Measured Proof

- **Hot-Path Performance**: By leveraging the private `WeakMap` for owned root objects, publication avoids re-serializing and re-hashing the master root during normal `commitIntent` and `commitFinal` executions, keeping observed counters strictly bounded across 55 workflow samples.
- **Untrusted Path Safety**: Untrusted pre-encoded inputs incur a single JSON parse and FNV-1a checksum validation, guaranteeing fail-closed protection before any disk/storage write occurs.
- **Native Gate Status**: The native BDS gate remains **CLOSED**. Node.js qualification timings verify algorithmic logic, invariant preservation, and failure modes; they do not constitute native Bedrock SLA proofs.

---

## 3. Node.js Qualification Test Evidence

Executed via permitted command `worker_check.py qualification-js`:
- Total Tests: **89** (81 COW persistence tests + 8 envelope qualification tests)
- Passed: **89**
- Failed: **0**

```
✔ Unicode byte math and astral plane checksum integrity in COW engine (2.779193ms)
✔ Page byte boundary enforcement & defensive splitting (4 KiB target / 16 KiB ceiling) (5.014223ms)
✔ Large record segmentation & reassembly (162-slot return manifests chunked <= 4 KiB) (4.379169ms)
✔ Tree fanout (16) and depth (<= 4) bounds across scaled record insertions (4.363446ms)
✔ COW path-copying invariant: unchanged pages reused by key (1.533783ms)
✔ Dirty draft isolation and safe rollback (2.724468ms)
✔ Publication state machine: child-first/meta-last & 3-way outcomes (COMMITTED / PROVEN_NOT_PUBLISHED / AMBIGUOUS) (0.535539ms)
✔ Monotonic key collision immunity & restart sequence HWM recovery (0.452737ms)
✔ Reference-safe dual-root mark/sweep GC (no age-based pruning, no resurrection) (3.091884ms)
✔ Product-preserving 20-receipt ring in econ_acc and details in econ_sale (1.369461ms)
✔ Receipt ACK captured range preserves newer sales and unread aggregates independent of 20-ring (0.360516ms)
✔ Missing-child page error detection in tree traversal (0.49396ms)
✔ Write-drop during candidate child write yields PROVEN_NOT_PUBLISHED (0.291179ms)
✔ Write-then-throw and read error at BOTH meta boundaries trigger AMBIGUOUS and ExecutionFence (1.584717ms)
✔ Multiple mutations to SAME leaf in one commit generate single new leaf (0.907443ms)
✔ Segmented record rewrite and delete (1.45855ms)
✔ Deepfreeze external input alias immutability (0.526254ms)
✔ Complete 2-commit with INTENT and FINAL meta publication, restart recovery, and conservation C+J+L+B=10R (2.114576ms)
✔ Reload cache from cold storage warms up deep-frozen state identical to committed state (0.612499ms)
✔ Exact fee routing min(F, 100-pot) overflow burn and fractional sales tax carry mod 20 (0.873874ms)
✔ Staged qualification envelope generation outside timings (95.05148ms)
✔ Incremental async boot builder: tick metering, progress ticks, startup fencing (1.039183ms)
✔ GC corrupt JSON or unreadable pinned page aborts ALL deletions (fail-closed) (1.747889ms)
✔ 16KiB hard node ceiling enforcement on pack and load (0.975232ms)
✔ Cold cache miss verified lookup fallback from tree (0.412828ms)
✔ Segmented receipt details resolution and explicit error on missing receipt (0.611363ms)
✔ Small and large population job slots zero overflow (<= 54 slots per stall) (97.693658ms)
✔ Real monetary invariant: pendingCoins, funded job verification, lottery verification, safe integers (1.174085ms)
✔ Balanced funds fixture without arbitrary pad (otherFeeBurnCoins === 0) (97.605524ms)
✔ Restart publication state loads and verifies BOTH CURRENT and PREVIOUS roots (1.312234ms)
✔ All 11 workflows execute 5 consecutive samples in order with two-commit lifecycle and conservation C+J+L+B=10R (174.117067ms)
✔ Offline credit workflow: INTENT leaves balances unchanged, FINAL credits pendingCoins, C+J+L+B=10R conserved (1.035817ms)
✔ Async boot builder yields across record encoding, leaf packing, ancestor index levels, and cache hydration (1.479224ms)
✔ Exact 256 envelope facts: 20 stalls, 3240 buffer, 1080 job slots, column ownership capped at 20 stalls (327.676829ms)
✔ MonotonicKeyAllocator guarantees zero sequence collision across simulated restarts and orphan drafts (0.241422ms)
✔ Astral plane surrogate characters across segment boundaries preserve byte length and checksum (0.885954ms)
✔ Ticket sixth sample, replay, and closed round negative cases enforce state and zero money mutation (88.688647ms)
✔ Buy fixture credits seller pendingCoins and preserves fractional tax carry and receipt ring (89.816183ms)
✔ Incremental GC session with bounded work budgets, mark queue stepping, and sweep cursor (0.674353ms)
✔ GC interleaved new root: publish-root changes during active GC session never delete newly pinned refs (0.890748ms)
✔ GC scoped cache isolation: cross-store isolation and checksum mismatch detection (0.714716ms)
✔ GC descriptor checksum mismatch triggers re-verification and fail-closed error (0.428803ms)
✔ GC safety: new audit root or previous root registered during SWEEP phase transitions to MARK and saves descendants (0.672954ms)
✔ GC stepMark budget strictly bounds cached subtree copies and segmented-leaf segment loads (1.122643ms)
✔ GC verifies segment integrity not merely existence: corrupt segment page fails closed (1.017559ms)
✔ Two stores with identical keys without cache clear: second store corrupt fails closed (0.254189ms)
✔ Large record immutable unchanged segment reuse: only changed segment written, full reassembly and GC pins (3.092712ms)
✔ Clock fallback: getMonotonicNow falls back to Date.now() when performance is undefined (0.289743ms)
✔ Fake-clock injected timing test: performance undefined and incrementing Date.now avoids false zeros and proves local phase math (0.842079ms)
✔ Single-serialization optimization and explicit encoded input API with JSON string record roundtrip (1.280493ms)
✔ Publication outcome AMBIGUOUS retains ExecutionFence even if clock/timing throws (0.460924ms)
✔ Deterministic before/after counters: redundant encoding and chunk rehash elimination across 55 workflow samples (133.570504ms)
✔ Restart publication recovery + cache clear + GC pin authoritative current/previous roots and segments from meta, zero live page deletion under generationBarrier: 0 (2.368822ms)
✔ Embedded pointer mismatch fails closed across recovery and rollback paths (1.199522ms)
✔ Old-format wire master root with valid embedded pageKey succeeds and matches authoritative meta (0.42632ms)
✔ StorageGateway.recover() warms up cache, sets previousMasterRoot; rollbackDraft() preserves intent, explicit rollbackUnfinishedIntent restores previous root (1.147218ms)
✔ Preencoded root validation: non-tautological checks, malicious rootRaw mismatch fails before child or META mutation (0.661406ms)
✔ Population selection: default preserved on undefined, null, or "all" (1.842666ms)
✔ Population selection: individual allowed populations resolved as number, string, and array (0.323503ms)
✔ Population selection: arrays are sorted and deduplicated (0.172691ms)
✔ Population selection: strict allowlist fails closed on unrecognized populations (0.805158ms)
✔ Runtime getters read globalThis injected configuration (0.403684ms)
✔ Multi-population aggregation: valid 3 split receipts produce 165 total samples and passed=true (4.364215ms)
✔ Multi-population aggregation: fails closed on missing population receipt (0.726328ms)
✔ Multi-population aggregation: fails closed on series ID mismatch (stale / mixed receipts) (0.811221ms)
✔ Multi-population aggregation: fails closed on bundle SHA mismatch (1.611ms)
✔ Multi-population aggregation: fails closed on probe hash mismatch (1.117427ms)
✔ Multi-population aggregation: fails closed on incomplete sample count (e.g. 54 samples) (0.769183ms)
✔ Multi-population aggregation: fails closed on receipt acceptance failure or error present (1.225053ms)
✔ Multi-population aggregation: fails closed on SLA breach (p95 > 25ms, max > 50ms, notify > 10ms) (1.672471ms)
✔ Multi-population aggregation: fails closed on failed gate check (e.g. monetary conservation) (0.792558ms)
✔ Multi-population aggregation: fails closed on envelope facts mismatch across receipts (0.785056ms)
✔ Multi-population aggregation: fails closed on non-finite or negative raw samples (3.013629ms)
✔ Multi-population aggregation: fails closed on missing mandatory receipt fields (2.142723ms)
✔ Multi-population aggregation: fails closed on workflow mismatch or wrong workflow count (0.735047ms)
✔ Multi-population aggregation: fails closed on duplicate population in receipts array (0.583985ms)
✔ Multi-population aggregation: fails closed on inconsistent reported vs recomputed percentiles (1.188842ms)
✔ Multi-population aggregation: fails closed on envelope fixed count breach (0.786685ms)
✔ Multi-population aggregation: fails closed on explicit expectedSeriesId or expectedBundleSha mismatch (0.994345ms)
✔ Multi-population aggregation: fails closed on falsely certified targets_met (0.710032ms)
OBSERVED_ENVELOPE_STATS: totalShards=321, metaBytes=24283, totalDataBytes=6837111, totalBytes=6861394
✔ Unicode byte length matches Buffer.byteLength exactly across code planes (2.817867ms)
✔ Record boundaries and whole-record shard packing (100.439755ms)
✔ Deterministic generation produces bit-for-bit identical outputs with same seed (83.537521ms)
✔ Max-shard and metadata admissibility under engineering test ceilings (345.245328ms)
✔ Metadata readback error injection detects corruption and fails closed (8.941242ms)
✔ Statistical percentile calculation with exact pre-computed references (0.418826ms)
✔ Descriptor checksum parity against storage.ts reference with known test vectors (1.063651ms)
✔ Generational publication order, atomic readback, and fault injection (29.609633ms)
✔ Strict byte budget enforcement and real observed ceilings across 256 accounts (303.154045ms)
ℹ tests 89
ℹ suites 0
ℹ pass 89
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1309.555991
```

---

## 4. Bundle Build Verification

Rebuilt via permitted command `worker_check.py build-cow-probe`:
- Entry: `server-addons/economy/tools/bedrock/cow_persistence_probe.js`
- Output: `reviews/all-systems-execution-2026-10-25/cow_probe_bundle.js`
- Exit Code: `0`

---

## 5. Scope & Boundary Assertions

1. **Owned Paths Only**: Edits strictly confined to approved owned paths (`publication.mjs`, `gateway.mjs`, `cow_persistence_test.mjs`, `cow_probe_bundle.js`, `COW_PROTOTYPE_IMPLEMENTATION.md`).
2. **Financial Core Intact**: Zero modifications to `src/core/` financial paths.
3. **Intent Semantics Preserved**: Durably published `INTENT` records cannot be erased by ordinary draft discards.
4. **Validation Correctness**: Pre-encoded root checks are non-tautological, validating actual payload bytes, actual checksums, and master root field parity.
5. **Native Gate Closed**: Native BDS gate remains closed pending independent review and execution.
