# Consolidated Review Resolution Ledger: Manual Bank Setup & Economy Expansion

## 1. Overview & Resolution Framework
This ledger documents the concrete design resolutions for all findings identified in [FRESH_PLAN_REVIEW.md](/Users/lucasraicu/Downloads/minecraft-seed-searcher/reviews/manual-bank-setup-2026-10-25/FRESH_PLAN_REVIEW.md) and reconciles earlier proposals with the authoritative confirmations in [COMBINED_SCOPE_DECISIONS.md](/Users/lucasraicu/Downloads/minecraft-seed-searcher/reviews/manual-bank-setup-2026-10-25/COMBINED_SCOPE_DECISIONS.md). Rather than concatenating fragmented plans or deferring requested scope, this document establishes a single, non-contradictory contract combining all manual bank setup features and economy expansion systems.

---

## 2. Resolutions for the Eight Fresh Plan Review Findings

### 1. Single Durable Commit Boundary & Schema Migration (P1)
- **Correction**: Plan lacked a unified commit boundary across fee burns, job liabilities, and balances. Parallel v3 schema drafts risked state desynchronization on crash.
- **Resolution**: Establish a single, authoritative Schema v3 in [`StorageManager`](/Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/core/storage.ts). All monetary mutations commit atomically in `econ_meta` with checksummed shard descriptors across nine sharded categories: accounts, stalls, lots, recoveries, operations, jobs, templates, sale lifecycles and return manifests. Aggregate unspent job escrow liabilities ($J$) and cumulative permanent burns ($B$) are recorded in metadata and strictly verified against category records under the invariant $C + J + B = 10 \times R$. Migration from v1/v2 to v3 occurs during authorized release startup: missing burn and job shard counts default safely to 0, existing account balances and lots migrate intact, and old binary rollbacks are prevented via fail-closed schema checks.

### 2. Exact Item Requests & Multi-Slot Delivery Protocol (P1)
- **Correction**: Runtime inventory moved only single stacks; multi-slot deliveries (e.g., 128 carrots across two slots) and special items lacked safe verification.
- **Resolution**: Define explicit request criteria for stackable items (verified via native `isStackableWith` and observable components) and verifiable special items (explicit enchantments, damage bounds, and custom names). Unsupported opaque dynamic items fail closed at posting. Delivery execution implements a multi-slot reservation protocol in [`JobEngine`](/Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/core/job_engine.ts): pre-verifies all source slots in fulfiller inventory, reserves target slots in the poster's dedicated chest, journals slot fingerprints in a two-phase intent (`OPEN` $\to$ `DELIVERY_INTENT` $\to$ `COMPLETE` or `HELD`), and executes verified writes without item recreation.

### 3. Complete Pickup & Recovery State Machines (P1)
- **Correction**: Poster item collection lacked transaction journals, capacity preflight, and recovery handling.
- **Resolution**: Poster collection enforces strict all-or-none inventory preflight: the poster must have free inventory capacity for the entire completed delivery before any chest slots are cleared. If native Bedrock container writes encounter partial or ambiguous failure, the unwritten items transition immediately to durable quarantine (`HELD` status in `recoveries`), preserving slot fingerprints. Items are never recreated or silently deleted. Cancel and expiry handlers lock against active delivery intents, and completed delivery entitlements remain permanently collectible regardless of 7-day job expiry.

### 4. Frozen Occupied Mappings & Cross-Registry Alias Prevention (P1)
- **Correction**: Reconfiguring layouts risked reassigning occupied stall or job chests, corrupting item custody.
- **Resolution**: Layout mappings are strictly frozen whenever a chest or stall contains active stock, open jobs, uncollected deliveries, or unresolved quarantine journals. Active and draft configurations are isolated (`manual_layout_draft` vs `manual_layout_active`). Layout validation enforces strict physical coordinate disjointness between `RegisteredStorage` (existing `stock_<bankId>_<unitId>` journals) and `JobStorageRegistry` (`jobstock_*`), including both halves of native double chests. Post-commissioning job chest assignments use an explicit operator flow with exclusive UUID binding.

### 5. Executable Setup Order & Early Feasibility Qualification (P2)
- **Correction**: Chicken-and-egg bootstrap deadlock between entity reconciliation, commissioning checks, and late geometry validation.
- **Resolution**: Establish an executable 6-stage lifecycle: Registration $\to$ Protected Setup (bank claim active, non-OP blocked, maintenance on) $\to$ Automatic Component Placement (5 tellers and 3 wallboards spawned) $\to$ Manual Linking (wands link 20 stalls and 60 stall chests) $\to$ Validation $\to$ Activation. Upstairs physical capacity for 80 double chests (60 stall pairs + 20 poster pairs) and Script API hook qualifications are verified as early acceptance gates prior to consumer wave execution.

### 6. Protection Boundaries, Movement Reality & Teleport Limits (P2)
- **Correction**: Unrealistic promises of universal teleport cancellation; undefined behavior at the counter boundary ($z=14$) and within-lobby movement.
- **Resolution**: Define explicit physical zones: public concourse ($z > 14$), staff zone ($z < 14$), and upstairs ($y \ge \text{origin.y} + 6$). Truthfully disclose Script API limits: in-flight ender pearls, chorus fruit warps, and short within-lobby teleports cannot be cancelled before coordinate changes occur. Implement a reactive 1-tick boundary guard using distinct validated destinations for staff breaches, incoming and outgoing unauthorized movement, with no universal pre-teleport guarantee. Crucially, all asynchronous UI and modal form callbacks perform execution-time zone, existing qualified local gateway proximity (remote card/pay keep territory access), and coordinate re-validation, ensuring pre-opened menus fail closed if a player moves into unauthorized space.

### 7. Bounded Whole Job Lifecycle & Persistent Liabilities (P2)
- **Correction**: Unbounded long-lived chest allocations, uncollected deliveries, and risk of pruning active liabilities.
- **Resolution**: Enforce strict admission bounds: 5 OPEN jobs per player, 50 OPEN jobs per bank, up to 20 dedicated owner double chests. Bounded completed history retains the latest 20 detailed sales receipts per seller, aggregating older receipts into unread counters. Wall-clock 7-day expiry executes lazily on record access combined with a bounded background pump. Admission limits reject new postings when full but never prune unresolved escrow, uncollected deliveries, or quarantine liabilities.

### 8. Asynchronous Form Re-Validation & Execution-Time Authorization (P2)
- **Correction**: Race conditions where players walk away, jobs are fulfilled, or layouts change while a modal form is open.
- **Resolution**: Every asynchronous modal submission across Job Board, Tellers, Market Directory, Stalls, and Operator Wands must revalidate player identity, bank/layout revision, board anchor proximity, maintenance state, job/listing revision, account balances, and inventory capacity immediately prior to state mutation. Stale submissions fail cleanly with descriptive user notices.

---

## 3. Authoritative User Confirmations & Review Reconciliation
1. **Auto-Restock & Special Item Queues**: Ordinary stackables restock automatically from matching buffer stacks across all three pairs. Special items require explicit seller opt-in into an individual approved restock queue. Bundles, prices, and exact native payloads are strictly conserved.
2. **Dedicated Job Chest Allocation**: Operator manually assigns each upstairs double chest to a player account UUID. Unassigned pools and automatic chest creation are rejected.
3. **Combined Account Cap Headroom**: Invariant $C + J + B = 10 \times R$. All incoming credits—including online transfers—enforce $(\text{available} + \text{pending} + \text{ownHeldJobRewards}) \le \text{maxBalanceCoins}$, guaranteeing poster refund headroom.
4. **Wealth Leaderboard Formula**: Confirmed policy displays $\text{available} + \text{pending} + \text{ownHeldJobRewards}$, excluding burned coins $B$.
5. **Fixture Removals Allowlist**: Confirmed removal of ATM rear feeder dropper `(4, 2, 13)`, torch `(4, 1, 13)`, and directional sign `(9, 3, 11)` in derived template only.
6. **Barrel Container Locks**: The custom block `economy:market_stall` does not match the landclaim `barrel` suffix, avoiding non-member interaction conflicts.

---

## 4. Implementation Readiness & Approval Status
This resolution ledger and its companion plan fully reconcile all previous critiques and scope additions. No feature implementation code has been written. Execution remains blocked pending explicit user approval of the combined plan.


## 5. Cross-feature critique and independent final corrections

Gemini High read-only critic a30e04d80c76 completed with process exit0, denied actions[], changed files[], no tests. Its combined accounting and all-credit cap findings are addressed in the unified schema and include transfers. J includes only FUNDED reward liabilities; pickup HELD after payment cannot resurrect money.

The critic's claim that several accounts automatically overflow one shard is rejected: core/storage.ts splits records across shards. Its receipt payload assumption also overstated the earlier compact snapshot contract. Accept the real single-record/Unicode risk: bound each compact receipt to1024UTF8 bytes and verify the entire account below30000, retaining20 entries. Separate receipt shards are not required merely by the increased count. Native all-or-none pickup remains a preflight policy with recoverable partial failure, not an atomicity promise.

Document author5caeb7970185 wrote both owned files with verified read/write/command preflight, but its final provider status was ERROR/worker_failed despite process0 and no denials. It is not counted as a successful worker. Codex independently ran its documentation check, matched both actual file hashes to the reported receipts, recovered only the two draft documents, and corrected their contents. No quota/auth blocker was reported. Raw result retained in COMBINED_DOCUMENT_WORKER_RESULT.json.

Corrections cover the actual generated/package asset paths, recorded reserve rather than invented physical vault, nine persistent categories, single-record byte budgets,20receipt bounds, withdrawal partial-delivery receipts/zero-slider handling, token replay expiry, qualified /pay aliases, native special queues, no direct owner chest access, early qualification, actual test entry points and dependency smokes, shared engine ownership and all affected callers. Exact fixture coordinates, bounded lifecycle expiry/retention, source/destination intents, full-pickup recovery and distinct movement destinations are requirements, not claims of completed tests.

All eight latest user answers are authoritative. No requested economy feature is deferred. All game implementation and native/client acceptance remain pending final combined-plan approval; documentation checks are not feature tests.
