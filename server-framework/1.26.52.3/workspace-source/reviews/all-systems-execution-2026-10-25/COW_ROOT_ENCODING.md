# COW Root Encoding & Single-Hash Optimization Report

## Outcome
Successfully resolved COW master root duplicate hash and post-registration mutation vulnerability:
1. Implemented `createEncodedRoot(masterRoot, keyAllocator, generation)`: serializes wire raw JSON (omitting wire `pageKey`), measures UTF-8 byte length, computes checksum once, allocates `rootKey`, authoritatively binds `candidate.pageKey = rootKey`, deep-freezes candidate, and registers an unforgeable descriptor in `opaqueEncodedRoots`.
2. Hardened `registerPreencodedRoot`: validates all semantic fields (`generation`, `schemaVersion`, `layout`, `phase`, `seqHWM`, `ROOT_TOTAL_FIELDS`, and `categoryRoots`) against `rootRaw`, deep-freezes candidate, and checks mutation against registered snapshots before publication.
3. Updated `StorageGateway` (4 calls: `initFresh`, `initFreshChunked`, `commitIntent`, `commitFinal`) to use `createEncodedRoot`, eliminating per-phase duplicate hashing and redundant UTF-8 length calculation while keeping intact untrusted validation and restart recovery.
4. Preserved wire pageKey omission and authoritative identity rehydration from `econ_meta`, maintaining restart recovery and dual-root mark/sweep GC without root identity loss.

## Changed Files (4 owned paths)
- `server-addons/economy/tools/qualification/cow/publication.mjs`: added `createEncodedRoot`, hardened `registerPreencodedRoot` with full semantic parity checks and `deepFreeze`, guarded frozen `pageKey` assignment, and verified snapshot equality.
- `server-addons/economy/tools/qualification/cow/gateway.mjs`: exported and integrated `createEncodedRoot` across fresh init and two-commit phases; safe frozen `pageKey` checks in `initFromRoot`.
- `server-addons/economy/tests/qualification/root_encoding_test.mjs`: new comprehensive suite with 8 tests covering immutability, mutation rejection, semantic validation, untrusted options, and counter measurements.
- `reviews/all-systems-execution-2026-10-25/COW_ROOT_ENCODING.md`: this concise technical report.

## Verification & Counter Measurements
- Smoke test: PASS (node v20.20.2, ts 5.9.3, esbuild 0.25.12).
- Node qualification runner (`worker_check.py qualification-js`): 104 passed, 0 failed (96 baseline + 8 new tests).
- Counter measurements (same 2-commit fixture):
  - Baseline duplicate work: 2 checksum calculations per root phase (gateway + registerPreencodedRoot).
  - Optimized work: exactly 1 checksum calculation per root phase (50% reduction in root hashing).
  - Reproducible 2-commit deltas: `commitIntent` delta = 2 hashes (1 child leaf + 1 root); `commitFinal` delta = 3 hashes (2 child leaves + 1 root); zero redundant re-hashes.

## Disagreements / Remaining Limitations
- None within assigned scope. As specified in contract, bundle building is left to bundle-owning worker; existing `cow_persistence_test.mjs` was left untouched as read-only.
