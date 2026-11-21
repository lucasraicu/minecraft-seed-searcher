# Bank core correctness review

Scope: isolated `bank-codex-parallel-20261024/core` snapshot only. No live server, Docker, deployment, network, vendor sources or primary workspace changes. No subdelegation. Existing approval and critiques reused.

## Fixed

- A `success: true` response previously bypassed contradictory delivered counts, supplied remainder items and `ambiguous: true`. One delivery classifier now covers purchase, delist and recovery claims. Inconsistent outcomes retain the original storage reservation, create/retain a BLOCKED incident and quarantine the operation. No speculative stock recreation. A contradictory recovery result now returns an error instead of a misleading success. Known numerical partial-delivery evidence is retained even when its physical remainder cannot be proved.
- `abandonStall` previously overwrote an inspection failure's QUARANTINED status with COMMITTED. It now preserves the unresolved operation and restart fence.
- Added explicit stall/storage locks to buy, delist and recovery claim mutation paths. Regression proves a buyer-owned remainder keeps its seller's abandoned stall DRAINING through restart; only the buyer's successful collection releases the stall, while the former seller retains pending earnings.
- New `EscrowCapacityError`, exported from `src/core/ports.ts`, identifies only a read-only exhausted-domain scan. `RegisteredStorage.reserve` throws it when all 162 assigned slots are occupied/reserved. Engine records a failed no-effect listing without quarantining the account. Generic reservation failures, including mutation-then-throw, still quarantine. Public method signatures remain unchanged.
- Native storage loading builds temporary indexes and publishes them only after every unit validates; a repaired retry cannot retain stale bindings. Empty reservation keys and oversized loaded journals are rejected. Dropped writes and persistence-after-effect faults remain fenced.
- Persisted schema 2 now rejects invalid stall/lot/recovery/operation states and revisions, unknown operation types, malformed recovery origins/counts and duplicate record IDs. Descriptor counts, identities, byte lengths, checksums and category coverage are checked; a missing descriptor can no longer fall back to unchecked bytes. Version 1 original checksums still validate before normalization.
- Ledger category and meta writes now require exact immediate read-back before continuing. Silently dropped intent writes cannot precede inventory removal. Each record is checked against the shard byte limit even when it starts a new shard after a full one.

## Changed files

1. `server-addons/economy/src/core/engine.ts`
2. `server-addons/economy/src/core/ports.ts`
3. `server-addons/economy/src/core/registered_storage.ts`
4. `server-addons/economy/src/core/storage.ts`
5. `server-addons/economy/tests/core/registered_storage_test.ts`
6. `server-addons/economy/tests/core/bank_safety_test.ts` (new)

`CHANGE_MANIFEST.json` records original and final SHA-256 for integration. Do not copy generated test output.

## Verification

- New regression cases before fixes: `core-regression-before.log`, exit 1. Reproduced 22 failing leaf cases: contradictory delivery matrix, overwritten abandon quarantine, malformed v2 records and descriptor omission. Existing baseline and valid turnover/checksum cases continued passing.
- Final `node server-addons/economy/tools/core_check.mjs`: exit 0; runner reports **92/92**, 0 failed, strict TypeScript passes. Log: `core-final-2.log`. The runner includes selected suites in its count; actual count is **85 leaf tests and 13 suites**, all passing.
- Final `node server-addons/economy/tools/check.mjs typecheck`: exit 0, 0 errors. Log: `typecheck-final.log`.
- Intermediate failure logs preserved: one missing-remainder assertion required preserving known counts; one new oversized-record test initially used a sanitized name instead of injecting the intended oversized persisted record. Both corrected without weakening the safety assertions.
- All commands had 120-second subprocess bounds; no test process remains running.

## Limits / remaining work

- Native chest/runtime integration and exact-engine/client qualification remain the parent task. Pure tests do not prove Bedrock persistence across process termination or native item fidelity.
- Read-back verifies observed persistence API state, not atomic world/ledger writes or OS-level durable flush. Uncertain effects remain held for review.
- Version 1 saves without descriptors retain the existing legacy loading path. When descriptors exist, this change requires complete generation-scoped descriptors; the targeted prior implementation writes that format. An older external legacy-descriptor format would require an explicit audited importer.
- Physical storage reservations with ambiguous outcomes remain held even after operation resolution. No new automatic physical reconciliation/recreation or migration allocator was added. Historical recoveries without a known originating stall still need the approved audited migration workflow.
- Sales held by an ambiguous delivery keep the existing balanced pending-transfer behavior and lifetime counter; the accounts are fenced. This review did not invent refunds or rewrite the reconciliation policy.
