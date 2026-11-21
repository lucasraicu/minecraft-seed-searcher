# Worker Storage — Defect Correction Report

## Summary of Changes
Resolved review findings #1 and #5 strictly within authorized `owned_paths`:
1. **Finding 1 (P1 - Cold Reload Drops Tier and Column)**:
   - Updated `validateStallRecord` in `storage.ts` to strictly validate `tier` against finite enum `5 | 10 | 20` and `columnId` as non-empty bounded string (`<= 64` chars). Explicitly defaults missing legacy tier to `5` without wiping paid rights.
   - Preserves both `tier` and `columnId` across serialization and deserialization in both COW and Legacy storage managers.
   - Enforces unique stall column identities in `storage.ts:loadAll`, `storage.ts:saveAll`, `cow_storage.ts:validateSnapshot`, and `cow_storage.ts:loadAll` (rejects duplicates with `CORRUPTED_DATA`).
   - Extended `AccountRecord` with monotonic `lastUpgradeSequence` to prevent replay after audit pruning.
   - Defined `ColumnAllocationPort` interface in `types.ts` for clean future service worker allocation without inventing fake pools.
   - Connected `EconomyEngine` constructor to accept optional `ColumnAllocationPort` and release columns on empty stall abandonment.

2. **Finding 5 (P2 - Stale Upgrade Authorization & Replay)**:
   - Added `UpgradeStallOptions` (`expectedTier`, `expectedRevision`, `expectedCost`, `requestId` / `requestNonce`) and `UpgradeReceipt` contract in `types.ts`.
   - Updated `EconomyEngine.upgradeStall` to validate quotes under lock: rejects stale revisions, stale tiers, and stale prices. Replays committed receipts once on duplicate requests; validates monotonic request IDs.
   - Updated `stall_ui.ts` `handleOwnerUpgradeCapacity` to receive `stallLocation` and re-verify player validity, proximity (`<= 8` blocks), bank mutation permission (`platform.bank.canMutate`), authenticated account identity, bank card presence/activation, and quoted prices after every form await.

## Tests Run & Verified
- `worker_check.py core`: 552/552 passed (0 failed). Strict TypeScript passed (0 errors).
- `worker_check.py gameplay`: 360/360 passed (0 failed). Strict TypeScript passed (0 errors).
- Dedicated NEW test suites:
  - `server-addons/economy/tests/core/stall_progression_recovery_test.ts`: Cold restarts in COW and Legacy, malformed tier/column rejection, duplicate column rejection, monotonic request sequence, idempotent receipt replay, listing capacity at tiers 5, 10, and 20, and `ColumnAllocationPort` integration.
  - `server-addons/economy/tests/gameplay/stall_upgrade_authorization_test.ts`: Complete UI upgrade flow, walkaway proximity rejection, player identity mutation rejection, bank maintenance rejection, card loss rejection, stale quote rejection (never charges 10->20 on stale 5->10), and clean cancellation.
