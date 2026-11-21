# Storage Engine Instrumentation & Candidate Oracle Report

**Worker:** Worker I (`gemini-2`, role: `code`)  
**Assignment:** Approved Storage Profiling Instrumentation & Candidate Oracle Gates  
**Reference:** `PROFILING_IMPLEMENTATION_ASSIGNMENTS.md`  
**Date:** 2026-10-26  

---

## 1. Executive Summary & Assigned Scope

Worker I has implemented and verified the unified instrumentation probe, timing boundaries, candidate oracle gates, and fail-closed validation rules for the approved 2026-10-26 native storage profiling campaign.

All work was completed strictly within the 10 owned snapshot paths:
- `server-addons/economy/tools/qualification/cow/constants.mjs`
- `server-addons/economy/tools/qualification/cow/gateway.mjs`
- `server-addons/economy/tools/qualification/cow/tree.mjs`
- `server-addons/economy/tools/qualification/cow/publication.mjs`
- `server-addons/economy/tools/qualification/cow/segmentation.mjs`
- `server-addons/economy/tools/bedrock/cow_persistence_probe.js`
- `server-addons/economy/tests/qualification/cow_profiling_test.mjs`
- `server-addons/economy/tests/qualification/cow_candidate_oracle_test.mjs`
- `reviews/all-systems-execution-2026-10-25/cow_probe_bundle.js`
- `reviews/storage-results-review-2026-10-26/INSTRUMENTATION_REPORT.md`

No production source code under `src/`, test harness, runner, or git state was modified. Zero native BDS runs were initiated.

### Test & Preflight Status
- **Preflight (`smoke`)**: Pinned Node v20.20.2, esbuild 0.25.12, TypeScript 5.9.3, SDK declarations verified.
- **Qualification Suite (`qualification-js`)**: **146 / 146 tests passed** (129 legacy qualification tests + 7 profiling tests + 10 candidate oracle tests, 0 failures, 1.48s runtime).
- **Bundle Compilation (`build-cow-probe`)**: Successfully compiled `cow_probe_bundle.js` with esbuild targeting `es2020` ESM.

---

## 2. Instrumentation Architecture & Runner Contract

### Unified Build: MINIMAL vs DETAILED Modes
A single bundled probe entry point supports both profiling modes without branching business code:
1. **MINIMAL Mode (`__COW_PROFILE_MODE__ = 'MINIMAL'`):**
   - Intended for the primary 27-run matrix (baseline, C, A+C x 16/64/256 x 3).
   - Minimizes measurement overhead: leaf timers (`treeTiming`, `segmentationMs`) are bypassed by passing `{ detailedTiming: false }` to `commitIntent` and `commitFinal`.
   - Records non-overlapping top-level phase spans: `totalTxMs`, `intentMs`, `finalMs`, `notificationMs`.
   - Strictly zero async yields, macro-task hops, or event loop deferrals inside business transactions.
   - Authoritative state validation (`assertMonetaryConservation`) and two-commit persistence are 100% preserved.

2. **DETAILED Mode (`__COW_PROFILE_MODE__ = 'DETAILED'`):**
   - Intended for the 3 diagnostic runs (64-account drilldowns).
   - Captures per-transaction breakdowns in `detailed_transactions`.
   - Measures declared nested leaf phases:
     - `treeMs`: hierarchical tree mutation span, including nested leaf timers `pathcopyMs` and `serializeHashMs`.
     - `segmentationMs`: chunking, hashing, and segment page preparation for records exceeding 4 KiB.
     - `rootSerializeHashMs`: master root JSON serialization and 64-bit FNV hash calculation.
     - `totalPublishMs`: child page write/readback (`pagePublishReadbackMs`), master root write/readback (`rootPublishReadbackMs`), and metadata write/readback (`metaPublishReadbackMs`).
     - `cachePromotionMs`: promoting candidate pages into verified page cache upon commit.
     - `residualMs`: raw signed residual `totalCommitMs - (treeMs + segmentationMs + rootSerializeHashMs + totalPublishMs + cachePromotionMs)`.
   - End-to-end transaction residual is computed signed without artificial `Math.max(0, ...)` clamping: `end_to_end_residual_ms = Math.round((endToEndSpanMs - txExplainedMs) * 100) / 100`.

### Runner Global Inputs Contract
The probe reads execution configuration from global variables injected by Worker R's runner:
- `globalThis.__COW_PROFILE_MODE__`: `'MINIMAL'` or `'DETAILED'`. Defaults to `'MINIMAL'`.
- `globalThis.__COW_RUN_KIND__`: `'MAIN'`, `'DIAGNOSTIC'`, or `'SMOKE'`. Defaults to `'MAIN'`.
- `globalThis.__COW_PROFILE_SAMPLE_LIMIT__`: Optional positive integer. Permitted ONLY when `__COW_RUN_KIND__` is `'DIAGNOSTIC'` or `'SMOKE'`. In `'MAIN'` runs, sample count is strictly fixed at 55 (11 workflows x 5 samples).
- `globalThis.__COW_FACTOR_MASK__`: Optimization mask string.

### Fail-Closed Validation Rules
The probe fails closed before executing any transactions if:
1. `__COW_PROFILE_MODE__` is not `'MINIMAL'` or `'DETAILED'`.
2. `__COW_RUN_KIND__` is not `'MAIN'`, `'DIAGNOSTIC'`, or `'SMOKE'`.
3. `__COW_PROFILE_SAMPLE_LIMIT__` is specified during a `'MAIN'` run.
4. `__COW_PROFILE_SAMPLE_LIMIT__` is non-numeric or <= 0.
5. In campaign runs, `__COW_FACTOR_MASK__` enables prohibited unsafe factors:
   - Factor B (`01000`): Shallow-freeze alias mutation.
   - Factor D (`00010`): Canonical encoded entry reuse.
   - Factor E (`00001`): Component escrow conservation bypass.
   Only baseline `00000`, Factor C `00100`, and Factor A+C `10100` are permitted for campaign evaluation.

### Campaign Receipt Schema Updates
The returned execution receipt preserves all established fields while adding:
```json
{
  "config": {
    "profiling_mode": "MINIMAL",
    "run_kind": "MAIN",
    "optimization_mask": "00000",
    "sample_limit": null
  },
  "workflow_sample_counts": {
    "WORKFLOW_1": 5,
    "WORKFLOW_2": 5,
    ...
  },
  "detailed_transactions": [],
  "timing_disclosures": {
    "end_to_end_residual_ms": 1.23,
    "clock_source": "performance.now"
  }
}
```

---

## 3. Candidate Oracle & Persistence Invariant Verification

Deterministic full-state and persistence oracle tests (`cow_candidate_oracle_test.mjs`) verify:

1. **Mode Parity**:
   Under all candidate masks (`00000`, `00100`, `10100`), identical fixture inputs and transaction operations produce **bit-for-bit identical storage shards, page keys, root keys, checksums, and master roots** between `MINIMAL` and `DETAILED` modes under a controlled clock.
2. **Factor A (Segment Memoization & Prefix Checkpoints)**:
   - Tail edits reuse unchanged prefix segments by key without disk rewrites.
   - Record deletions properly clean tree entries and update category count descriptors.
   - UTF-8 astral plane characters (e.g. `🪙💎🏰⚔️🛡️`) chunk cleanly without surrogate pair truncation and verify checksum parity against independent `Buffer.byteLength`.
   - Checkpoint cache operates with WeakMap allocator scoping and safe cache invalidation.
3. **Factor C (Verified Boot Page Cache Promotion)**:
   - Leaf and index pages verified during chunked boot are promoted into `storePageCaches`, eliminating subsequent redundant storage reads.
   - Cold restart vs warm restart parity verified: fresh `StorageGateway.recover(storage)` produces identical authoritative state to the warm in-memory view.
   - Reference-safe dual-root mark/sweep GC correctly retains all reachable pages from both `CURRENT` and `PREVIOUS` roots while sweeping dead intermediate pages.
4. **Negative Factor Confirmations**:
   - Factor B (`01000`) is proven unsafe: reusing objects without defensive deep-freeze risks nested mutation aliasing across transaction drafts.
   - Factor E (`00001`) is proven unsafe: delta-based aggregate evaluation skips full subledger verification, which could conceal component escrow divergence.
5. **Publication State Machine Fault Injection**:
   - Write-drop on child pages returns `PROVEN_NOT_PUBLISHED` and leaves `econ_meta` pointing to the previous generation without tripping `ExecutionFence`.
   - Readback error on `econ_meta` throws `AmbiguousPublicationError` and trips `ExecutionFence`, blocking subsequent gateway transactions fail-closed.

---

## 4. Disclosures & Native Limitations

1. **Test Environment**:
   All qualification and oracle checks were executed in isolated Node v20.20.2 test runners using mock in-memory storage ports.
2. **Native Storage Engine**:
   Native Bedrock LevelDB disk flush, fsync timing, and hardware-specific I/O latency cannot be observed in headless Node. Native measurement must be conducted by Worker R under Bedrock Dedicated Server (BDS) within the approved 6,000-second budget.
3. **Clock Monotonicity**:
   In headless Node, `performance.now()` provides high-resolution monotonic timestamps (~1µs). On native Bedrock, the environment falls back to `Date.now()`, which has ~1ms resolution and is non-monotonic wall-clock time; residual and phase durations will reflect this lower resolution.
4. **Worker Boundary**:
   Harness changes, runner coordination, native execution, and collector aggregation belong to Worker R. Generated bundle `cow_probe_bundle.js` is built and ready for runner consumption.
