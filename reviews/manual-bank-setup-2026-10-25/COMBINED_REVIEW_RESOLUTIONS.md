# Consolidated Review Resolution Ledger: Manual Bank Setup & Economy Expansion

## Daily day-counter and wealth notice

The user selected every Minecraft day, superseding the hourly suggestion, and specified the opening “Day 42 has begun!” followed by the richest player and their coin amount. [DAILY_WEALTH_ANNOUNCEMENT.md](DAILY_WEALTH_ANNOUNCEMENT.md) is a required part of the plan. It uses one-based Overworld day age and the wall leaderboard's available + pending + funded-own-job wealth, including offline leaders. The contract covers sleep/natural dawn, ties, empty servers, restarts, time changes, healthy-snapshot requirements and claim-before-send deduplication. It is recurring chat, not repeat milestone awards. Only the leader's total is newly public; component balances/IDs stay private. A defines the checkpoint/ranking port, D implements/tests the announcer and E wires startup. This is a user-confirmed plan addition; runtime implementation remains on standby.

## Accepted Argon additions

The user's latest request adds [ARGON_ACCEPTED_FIXES_AND_INVESTIGATIONS.md](ARGON_ACCEPTED_FIXES_AND_INVESTIGATIONS.md) to the combined plan. AF1–AF4 are concrete future fixes: emitted advancement-book overlay, configured ACTIVE listing limit, accurate dedicated-VCMC/economy/eight-milestone guide, and stopped-server paired backup examples. AI5–AI7 are guarded investigations: revision-safe state/storage caching, portable-scan consolidation with full recovery/HUD coverage, and optimization while retaining one-tick boundary scheduling. Owners C/D implement the fixes in their existing waves; B/C/D perform the relevant investigations. These tasks are planned and unmeasured; no game fix, guide rewrite, backup run, performance improvement or native acceptance is claimed by this amendment. All eight product choices remain unchanged. Automatic layout placement, barrel substitution, remote pending collection, relaxed fencing and nested-container support are not added.

## 1. Overview & Resolution Framework
This ledger documents the concrete design resolutions for all findings identified in [FRESH_PLAN_REVIEW.md](/Users/lucasraicu/Downloads/minecraft-seed-searcher/reviews/manual-bank-setup-2026-10-25/FRESH_PLAN_REVIEW.md) and [CLAUDE_REVIEW_1e317c7.md](/Users/lucasraicu/Downloads/minecraft-seed-searcher/reviews/manual-bank-setup-2026-10-25/CLAUDE_REVIEW_1e317c7.md), reconciling all prior proposals with the authoritative confirmations in [COMBINED_SCOPE_DECISIONS.md](/Users/lucasraicu/Downloads/minecraft-seed-searcher/reviews/manual-bank-setup-2026-10-25/COMBINED_SCOPE_DECISIONS.md) and [CLAUDE_ACCEPTED_REVISION_BRIEF.md](/Users/lucasraicu/Downloads/minecraft-seed-searcher/reviews/manual-bank-setup-2026-10-25/CLAUDE_ACCEPTED_REVISION_BRIEF.md).

Rather than appending conflicting overrides or leaving disjoint wave lists, this document establishes a single, non-contradictory contract combining all manual bank setup features, the item bounty job board, exact-bundle restock, and economy expansion systems under strict Schema v3 persistence and verified ownership boundaries.

---

## 2. Resolutions for the Eight Fresh Plan Review Findings

### 1. Single Durable Commit Boundary & Schema Migration (P1)
- **Correction**: Plan lacked a unified commit boundary across fee burns, job liabilities, and balances. Parallel v3 schema drafts risked state desynchronization on crash.
- **Resolution**: Establish a single, authoritative Schema v3 in [`StorageManager`](/Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/core/storage.ts). All monetary mutations commit atomically in `econ_meta` with checksummed shard descriptors across nine sharded categories: accounts, stalls, lots, recoveries, operations, jobs, templates, sale lifecycles, and return manifests. Aggregate unspent job escrow liabilities ($J$) and cumulative permanent burns ($B$) are recorded in metadata and strictly verified against category records under the invariant $C + J + B = 10 \times R$. Migration from v1/v2 to v3 occurs during authorized release startup: missing burn and job shard counts default safely to 0, existing account balances and lots migrate intact, and old binary rollbacks are prevented via fail-closed schema checks. Pre-migration backup is a hard offline precondition.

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
The eight product confirmations from `COMBINED_SCOPE_DECISIONS.md` remain authoritative and preserved verbatim:
1. **Auto-Restock & Special Item Queues**: Ordinary stackables restock automatically from matching buffer stacks across all three pairs. Special items require explicit seller opt-in into an individual approved restock queue. Bundles, prices, and exact native payloads are strictly conserved.
2. **Dedicated Job Chest Allocation**: Operator manually assigns each upstairs double chest to a player account UUID. Unassigned pools and automatic chest creation are rejected.
3. **Combined Account Cap Headroom**: Invariant $C + J + B = 10 \times R$. All incoming credits—including online transfers—enforce $(\text{available} + \text{pending} + \text{ownHeldJobRewards}) \le \text{maxBalanceCoins}$, guaranteeing poster refund headroom.
4. **Limits Approved**: 5 OPEN jobs per player, 50 OPEN jobs per bank, up to 20 dedicated owner job chests if physical fit is proved. Never evict another player's items. Technical admission constraints never erase liabilities.
5. **Wealth Leaderboard Formula**: Confirmed policy displays $\text{available} + \text{pending} + \text{ownHeldJobRewards}$, excluding burned coins $B$.
6. **Poster Pickup All-or-None**: Poster pickup requires enough room for the ENTIRE selected completed delivery before removing anything. No intentional partial pickup. Native partial/ambiguous write failures require durable evidence/quarantine, never item recreation or a claim of atomic native writes. Job fulfillment also remains full quantity from one fulfiller at once.
7. **Fixture Removals Allowlist**: Confirmed removal of ATM rear feeder dropper `(4, 2, 13)`, torch `(4, 1, 13)`, and directional sign `(9, 3, 11)` in derived template only.
8. **20 Detailed Receipts Rolling Window**: Keep the latest 20 detailed completed sale receipts per seller in account records. Preserve unread aggregates and unresolved lifecycle evidence separately.

---

## 4. Claude Review Claims: Disposition & Concrete Technical Resolutions

| Claim ID | Review Topic | Disposition | Summary of Technical Contract Resolution |
|---|---|---|---|
| **B1** | Job Reconciliation Gateway & Recovery Owner | **Accepted** | Authoritative custody/slot/phase evidence stored on `econ_job`, never prunable `econ_op.details`. Generic DISMISS/RESOLVE refuses ops referencing jobs; routes to typed reconciler with 3 outcomes (proven delivery settles reward once; proven no effect returns OPEN or refunds on eligible expiry; partial/unresolved held with slot fences). `engine.ts`, `admin_recovery_tools.ts`, `blocked_recovery_review.ts` assigned to owners. |
| **B2** | Restart-Safe Ordinary Classification & Special Items | **Accepted with Qualification** | Ordinary stackables qualified against `new ItemStack(typeId, 1)` via native `isStackableWith()` (no extra damage, enchants, name, lore, dynamic properties). Persist validated `typeId` + matching version. Special items require explicit verifiable predicates; original stacks retained in native custody. Shulkers/bundles/nested containers excluded across listing, jobs, restock. |
| **B3** | Wave Ownership & Dependency Map | **Accepted** | Replaced contradictory wave lists with executable map: `engine.ts`, `core/index.ts`, `core/locks.ts`, `types/ports/ledger/storage` validators assigned to Wave 1 core owner. 15 previously unlisted files assigned explicit owners. Discovered test runner `tools/bank_check.mjs` used instead of unregistered directory. Packaging pipeline unified. |
| **S1** | Withdrawal Quarantine Fee Accounting | **Qualified** (Refund question **Not Adopted**) | Retain line 43 specification: 11 coins charged per diamond ($10D$ base + $D$ burn, $R \mathrel{-}= D$) on financial commit. Partial/ambiguous delivery creates quarantine without automatic fee refund. Existing write-off semantics apply; no invented restitution stock. Tested with 40/64 partial, zero, thrown deliveries. |
| **S2** | BDS Persistence Latency & Write Benchmark | **Accepted** | Concrete early worst-case BDS persistence benchmark added to Stage 0. Measures 2-phase commits, journal writes, notification commits, serialization/publish p50/p95/max, tick impact, watchdog/restart under max receipts (20), accounts, lifecycles (1,000), and slots (162 buffer, 54 job). Dependent coding stops if numeric budget fails. |
| **S3** | Pre-Migration Paired Backup & Dual v1/v2 Migration | **Accepted with Qualification** | Stopped-server paired copy of full world + packs/config with recorded hashes is a hard precondition before first v3 boot. Clarified that $N-1$ generation retention is short crash recovery, not durable pre-migration backup. Migration atomically upgrades both v1 and v2 worlds to v3. Paired rollback requires explicit operator approval. |
| **S4** | Upstairs Chest Geometry & Owner Bounds ($N \le 20$) | **Qualified** | Stage 0 establishes certified $N \le 20$ owner pairs alongside unchanged 60 stall pairs. 77 survey is a heuristic lower bound, not proof 80 is impossible. $N$ derived from native pairing and path proof. `RegisteredStorage` remains strictly 60 units for stalls; `JobStorageRegistry` manages separate $N$ owner pairs. |
| **S5** | Bank Security Policy vs Script API Gaps | **Accepted as Implementation Design Gap** | Distinguish target security policy from commissioning preflight/placement checks. Certified 12-block buffer, fail-closed maintenance on hazards, unauthorized placement/interaction denial. Disclose Script API gap (no cancellable hopper/piston transfer hook). Entrance doors use automatic noninteractive doors/gates under script control to prevent trapping players. |
| **S6** | Wallboard Asset Scheduling | **Accepted** | Define and register board assets and stable entity IDs in Stage 0 / Wave 2 runtime contracts before Wave 3/4 consumer dispatch. Disposable fixtures used in Stage 0 prototypes. |
| **S7** | Cap Collision & Independent Repair Budgets | **Accepted with Qualification** | Unresolved operations, physical recoveries, and lifecycle admission counts are separate budgets; no blanket unbounded exemption for repair. Reserve bounded repair capacity at admission so 1,000-full state never blocks reconciliation of admitted work. |
| **P3.1** | Job Liability Escrow Definition ($J$) | **Accepted** | $J$ strictly includes active `OPEN`, `DELIVERY_INTENT`, and funded `delivery-HELD` jobs. Paid `collection-HELD` is already PAID and pending earnings credited; it never contributes to $J$. |
| **P3.2** | `adminTake` Semantics & Wealth Check | **Accepted** | Preserve `adminTake` drawing available coins first, then pending. Exclude funded escrow $J$ from confiscatable assets; update every `totalWealth` caller. |
| **P3.3** | Gross 1 Sale with Tax Remainder 19 | **Accepted** | $P=1$ with remainder 19 yields tax 1, net 0. Valid successful sale: zero pending increment, receipt records `gross=1, tax=1, net=0`, paid item delivered, and public announcement emitted. |
| **P3.4** | Custom Stall Block Identity | **Accepted** | Use custom `economy:market_stall` block; bypasses landclaim barrel suffix; placement and linking responsibilities unambiguous. |
| **P3.5** | Landclaim Vendor Compatibility Paths | **Accepted** | Assign `server-addons/economy/config/compatibility-lock.json`, `server-addons/compatibility/build.py` provenance, and `server-addons/compatibility/tests/` paths; verify intentional vendor changes against lock. |
| **P3.6** | Wave 5 Packaging & Verification Order | **Accepted** | Complete `build` $\to$ `validate:pack` $\to$ `package` $\to$ `verify:dist` locally in Wave 5, unifying with global gate. |
| **P3.7** | Operator Wand Cleanup | **Accepted** | Wands auto-cleaned on join, startup, and exit using exact owned IDs (`economy:stall_linker`, `economy:storage_builder`); never remove player bankcard, book, key, or ordinary inventory. |
| **P3.8** | Maximum Job Bundle Ceiling | **Accepted** | Numeric engineering bundle ceiling set to 32 native stacks ($\le \min(54, \text{player usable capacity} - 3)$). Per-item max quantity: $32 \times \text{qualifiedMaxStack}$. Runtime full-capacity preflight enforced. |
| **Open Q** | Fee Refund on Ambiguous Withdrawal (S1) | **Not Adopted** | Preserve approved specification: $11D$ charged, $D$ burned, $-D$ reserve. Ambiguous/partial delivery does not refund fee. Any refund policy requires separate explicit product approval. |

---

## 5. Detailed Contract Breakdown of Accepted & Qualified Claims

### 5.1 B1: Job Reconciliation Gateway & Recovery State Machine
- Authoritative custody, slot, and phase evidence must be preserved on `econ_job` (or nonprunable referenced lifecycle records), never solely in prunable `econ_op.details`. Pruning `econ_op` during audit maintenance cannot erase active custody evidence.
- Generic operator commands (`DISMISS` / `RESOLVE` in `reconcileFencedOperation`) must refuse operations that reference unresolved jobs or owned custody lifecycles, returning an actionable error directing the operator to the typed job reconciler.
- Typed job reconciler defines three deterministic outcomes:
  1. **Proven Full Delivery**: Settles funded reward to fulfiller `pendingCoins` once, marks job `COMPLETE`, decrements $J$, and removes slot fences.
  2. **Proven No Effect**: Restores job to `OPEN` if still within the 7-day wall-clock expiry; if expired, refunds 100% of escrow to poster available balance.
  3. **Unresolved / Partial Delivery**: Job transitions to `HELD` quarantine with exact proven item counts and slot fences retained. Partial effects require per-slot reconciliation; the engine never guesses rollback or recreates missing items.
- Payment-PAID collection recovery cannot revive escrow or pay fulfiller twice: collection failure after payout creates an item recovery record in `econ_rec`, leaving monetary balances intact.
- Operator gateway validates bank maintenance, operator permissions, layout revisions, slot evidence, and loaded registered stall/job containers without requiring nonexistent unassigned job chests.
- Files assigned to responsible owners: `engine.ts` (Wave 1 core owner), `admin_recovery_tools.ts` and `blocked_recovery_review.ts` (Wave 4 gameplay owner with Wave 1 core integration), and restart/failure tests in `tests/core/` and `tests/bank/`.

### 5.2 B2: Restart-Safe Ordinary Classification & Matching
- Candidate canonical ordinary items are defined as supported stackable types where `isStackableWith(new ItemStack(typeId, 1))` evaluates to true, with zero durability damage, no custom name tag, no enchantments, no custom lore, and no dynamic script properties.
- Persistence stores validated `typeId` plus matching-contract version. At runtime, canonical templates are reconstructed only for qualified ordinary types, never for arbitrary opaque special items.
- Item IDs alone are not evidence of special equivalence: two items sharing a `typeId` with different enchantments, damage, or dynamic NBT are distinct.
- Fingerprint amount belongs to custody count evidence, not normalized item identity; identity and quantity must be evaluated separately.
- Special queues retain original native ItemStacks in native buffer chests; special item jobs require explicit verifiable predicates (`typeId`, enchantment array with minimum levels, pristine durability bounds, exact display name).
- Consistent exclusion: nested containers (shulker boxes, bundles) are rejected across listing creation, restock deposit, and job bounty creation.
- Qualify actual Script API behavior before claiming support; unsupported items fail closed at creation with `UNSUPPORTED_ITEM_CRITERIA`. Canonical predicate is a candidate strategy, not engine proof from this revision.

### 5.3 B3: Executable Wave Ownership & File Assignments
- Replace contradictory wave lists with an executable ownership and dependency map.
- Assign `engine.ts`, `core/index.ts`, `core/locks.ts`, `core/types.ts`, `core/ports.ts`, `core/job_types.ts`, `core/ledger.ts`, `core/sales.ts`, `core/restock.ts`, and `core/storage.ts` complete persistence implementation and validators under one Wave 1 core owner.
- Wave 1 includes `tools/core_check.mjs`, `tools/check.mjs`, and `tsconfig.core.json`. It compiles cleanly without Wave 2 implementations via interfaces, guards, and migration fixtures. All subsequent core edits return to this owner.
- Assign all 15 previously unlisted files:
  - `src/core/locks.ts` $\to$ Wave 1 Core Engine Owner
  - `src/core/index.ts` $\to$ Wave 1 Core Engine Owner
  - `src/bedrock_globals.d.ts` $\to$ Wave 1 Core Owner (inspect-only declaration)
  - `src/runtime/escrow.ts` $\to$ Wave 2 Storage & Runtime Owner
  - `src/runtime/storage.ts` $\to$ Wave 2 Storage & Runtime Owner
  - `src/runtime/bank_protection_bridge.ts` $\to$ Wave 3 Bank Runtime & Protection Owner
  - `src/gameplay/admin_recovery_tools.ts` $\to$ Wave 4 Gameplay Recovery Owner (Wave 1 integration)
  - `src/gameplay/blocked_recovery_review.ts` $\to$ Wave 4 Gameplay Recovery Owner
  - `src/gameplay/leaderboard_ui.ts` $\to$ Wave 4 Gameplay UI Owner
  - `src/gameplay/wealth_hud.ts` $\to$ Wave 4 Gameplay UI Owner
  - `src/gameplay/types.ts` $\to$ Wave 4 Gameplay Owner
  - `src/gameplay/validation.ts` $\to$ Wave 4 Gameplay Owner
  - `src/gameplay/portable_items.ts` $\to$ Wave 4 Gameplay Owner
  - `src/gameplay/advancements.ts` $\to$ Wave 4 Gameplay Owner
  - `src/gameplay/vendor_milestone_bridges.ts` $\to$ Wave 4 Gameplay Owner
- Job and storage unit tests go through the discovered runner `tools/bank_check.mjs` and directory `tests/bank/`, not an unregistered `tests/storage/` path.
- Packaging tools and runner scripts (`tools/*.mjs`, `tools/prepare_bank.py`) are assigned to responsible waves with no concurrent editing overlap.

### 5.4 S1: Withdrawal Economics on Partial & Ambiguous Delivery
- Unit economics remain strictly as confirmed: $D$ requested diamonds debit $11D$ available coins, increment $B_w$ by $D$, and decrement vault reserve $R$ by $D$.
- In accordance with specification line 43, financially committed charges including fees are retained during quarantine; no automatic refund is inferred from delivery ambiguity.
- Delivered, undelivered, and unknown physical quantities are tracked and proven separately via container verification. Recovery resolution never charges the fee or debits coins a second time.
- Existing BLOCKED/no-escrow recovery incidents cannot be approved into invented diamond stock. Irreversible write-off requires explicit operator acknowledgement and is not a guarantee of restitution.
- Any change to fee-refund or per-delivered-fee policy constitutes an economic product modification requiring explicit user approval.
- Prominently disclose this limitation in UI and documentation. Fault-injection tests must cover 40/64 partial delivery, zero delivery, thrown/despawned delivery, and restart recovery.

### 5.5 S2: BDS Persistence Latency & Write Amplification Benchmark
- In Stage 0, execute an early persistence performance benchmark on a dedicated BDS server before freezing schemas or dispatching dependent consumer waves.
- Benchmark measures two-phase generation commit latency (intent commit + final commit), stock journal persistence, announcement pump writes, and retained world save limitations.
- Record metric distributions (p50, p95, max) for: serialization time, world-property publish/read-back time (not a disk-flush acknowledgement), dynamic property byte length, shard count, tick duration impact, and watchdog overhead across realistic bursts.
- Test against the maximum declared envelope: 20 detailed receipts per account, maximum registered accounts, 1,000 global unresolved lifecycles, 162 buffer slots per stall, and 54 job slots.
- Keep `OperationRecord.details` small references; authoritative lifecycle data lives in sharded category records (`econ_job`, `econ_sale`, `econ_rec`).
- Freeze numeric account/state envelopes and descriptor ceilings first. Proposed engineering targets: complete synchronous transaction (intent+final+journals) p95<=25ms, max<=50ms; notification p95<=10ms; zero watchdog timeouts. These are acceptance targets, not measured results. If persistence fails these budgets, stop dependent coding; optimization must preserve immutable publication and undergo review.

### 5.6 S3: Durable Pre-Migration Backup & Dual Schema Upgrades
- Precondition before first v3 boot: gracefully stop the target BDS server, verify process termination, create an offline paired copy of full world data plus exact behavior/resource packs and configuration, record SHA-256 digests, and document the rollback procedure.
- Clarify that `StorageManager` $N-1$ generation retention is short crash-recovery history for active server runs, NOT a durable pre-migration backup; pre-migration backups live outside dynamic property pruning.
- Migration logic atomically handles both v1 $\to$ v3 and v2 $\to$ v3 schema transitions. Missing burn totals, job liabilities, tax remainders, and recent sales initialize safely to zero/empty.
- Rolling back to a pre-migration backup restores pre-v3 state but loses subsequent transactions; rollback requires explicit operator authorization.
- The live test world is never modified or migrated during plan drafting.

### 5.7 S4: Physical Fit Qualification for Owner Chests ($N \le 20$)
- In Stage 0, qualify upstairs physical space for up to 20 dedicated owner double chest pairs alongside the 60 stall pairs.
- The survey result of 77 pairs is a heuristic lower bound, not proof that 80 pairs cannot fit.
- The 20-chest allocation is a proposal ceiling; actual capacity $N$ is established by geometric clearance, lid opening clearance, gap separation, and player approach route verification.
- Admission limits and UI messaging dynamically bind to certified capacity $N$. If $N < 20$, report the concrete shortfall for review before freezing schemas; do not silently lower expectations or expand the building shell.
- `RegisteredStorage` remains strictly configured for 60 units across 20 stalls; `JobStorageRegistry` manages the separate $N$ owner pairs. Any player with an assigned chest may post jobs, subject to $N$ and active limits.

### 5.8 S5: Bank Protection Policy, Explosions & Non-Trapping Entrances
- Protection contracts distinguish target bank security policy from existing commissioning preflight checks (`bank.ts:602-610`) and player placement cancellation (`bank.ts:976, 1009`).
- Establish a certified 12-block extraction-free buffer around the bank perimeter, verified during commissioning and rechecked periodically. If hazards (e.g. hoppers, pistons) are detected, bank enters fail-closed maintenance.
- Disclose Script API limitations: Bedrock Script API provides no universal cancellable container transfer event; extraction cannot be intercepted directly at the hopper boundary.
- Maintain requested no-bank-destruction policy: cancel explosion block destruction within the bank bounding box. Qualify entity damage and fixture impacts conservatively.
- Entrance doors: use automatic noninteractive doors/gates controlled by trusted script logic (or keep entrance permanently open) so the strict non-OP interaction whitelist never traps players inside or locks them outside. Door routing and non-OP access must be explicitly tested.
- Stall custom block `economy:market_stall` bypasses landclaim barrel locks; upstairs chests remain inaccessible directly to all non-OPs.

### 5.9 S6: Board Asset Registration & Stage Ordering
- Define and register wallboard custom blocks, entities, and stable identifier bindings during Stage 0 / Wave 2 runtime setup before Wave 3/4 consumer dispatch.
- Stage 0 native prototypes may utilize explicitly owned disposable fixtures to qualify click routing and readability.
- Final behavior and resource pack assembly occurs in Wave 5; late packaging owners have no authority to unilaterally modify frozen runtime contracts.

### 5.10 S7: Partitioned Admission Budgets & Repair Headroom
- Unresolved operations (`econ_op`, max 1,000), physical recoveries (`econ_rec`), and lifecycle admission records (`econ_sale`, `econ_job`, max 1,000) are governed by separate, independent counters.
- Bounded repair headroom: reserve capacity at admission or transition existing records so that reaching 1,000 active records cannot block reconciliation or recovery of already admitted work.
- Test all counters at capacity, verify proper error responses on new admissions, and demonstrate successful bounded drain of unresolved work.

### 5.11 P3: Parameter Alignments & Minor Refinements
- **Escrow $J$ Scope**: $J$ sums unspent reward liabilities for `OPEN`, `DELIVERY_INTENT`, and funded `delivery-HELD` jobs only. Completed jobs awaiting pickup (`collection-HELD`) are already PAID; fulfiller `pendingCoins` are credited; collection failure creates an item recovery and never revives $J$.
- **`adminTake` Semantics**: Preserves actual implementation behavior: debits available coins first, then pending earnings. Excludes funded escrow $J$ from confiscatable assets; all `totalWealth` consumers updated accordingly.
- **Gross 1 Sale Edge Case**: A sale at $P=1$ with seller remainder 19 yields taxNumerator 20, tax 1, remainder 0, and net 0. This is a valid successful sale: buyer pays 1 coin, burn $B_t$ increments by 1, seller pending increments by 0, item is transferred, receipt records `gross=1, tax=1, net=0`, and public advancement announcement uses the paid gross price with singular/plural coin grammar.
- **Custom Stall Block**: Custom block identifier `economy:market_stall` is used for all stalls. Does not match `ends_with("barrel")`, avoiding landclaim container locks. Placement and linking contracts are explicit.
- **Landclaim Vendor Paths**: Explicitly assign `server-addons/compatibility/vendor/landclaim/scripts/bank-bridge.js`, `protection-manager.js`, economy `config/compatibility-lock.json`, compatibility `build.py`, vendor `landclaim/tests/`, and `server-addons/compatibility/tests/` to Wave 3. Verify changes against the lock file.
- **Packaging Sequence**: Unify packaging pipeline in Wave 5: `build` $\to$ `validate:pack` $\to$ `package` $\to$ `verify:dist`.
- **Wand Lifecycle**: Operator wands (`economy:stall_linker`, `economy:storage_builder`) are auto-cleaned on player join, startup, and exit using exact owned item identifiers; never strip player bankcards, books, keys, or standard inventory.
- **Bundle Ceiling**: Maximum job bundle ceiling is 32 native stacks ($\le \min(54, \text{inventory capacity} - 3)$). Maximum quantity per item: $32 \times \text{qualifiedMaxStack}$. Runtime preflight ensures players can hold the bundle.

---

## 6. Implementation Readiness & Approval Status
This resolution ledger and its companion plan fully reconcile all previous critiques, scope additions, and technical findings. No feature implementation code has been written. Execution remains blocked pending explicit user approval of the combined plan under AGENTS.md.

---

## 7. Cross-Feature Critique & Worker Recovery Ledger
- Gemini High read-only critic `a30e04d80c76` completed with exit 0, zero denied actions, and no changed files. Its combined accounting and all-credit cap findings are addressed in the unified schema.
- The critic's claim that several accounts automatically overflow one shard was rejected: `core/storage.ts` splits records across shards. The single-record budget risk was accepted: compact receipts are bounded to 1,024 UTF-8 bytes and the entire account verified below 30,000 bytes.
- Document author `5caeb7970185` completed file writes but failed provider status (`ERROR/worker_failed`). Codex independently validated documentation checks, matched hashes, and recovered draft documents.
- All eight latest user answers are authoritative. No requested economy feature is deferred. All game implementation and native/client acceptance remain pending final combined-plan approval; documentation checks are not feature tests.


## 8. Final independent reconciliation of the revision

Gemini High writer ecb1dbb4b081: succeeded, process0, denied actions[], two actual owned-document writes, setup preflight/native grants verified, documentation check exit0. Raw result: CLAUDE_REVISION_WORKER_RESULT.json. Codex independently checked its file hashes and reviewed the changes before integration.

Gemini High read-only critic fb50d5664b58: succeeded, process0, denied actions[], changed files[], no tests. Raw result: CLAUDE_REVISION_GEMINI_CRITIQUE.json. Accepted: keep native ItemStack construction behind runtime ports; batch reconciliation locks once; atomically expire/refund proven-no-effect jobs when their original deadline passed; store certified N in active layout metadata. Its schema/cap warnings reiterate accepted B3/S7 requirements rather than establish new regressions in the revision brief. A second32stack delivery refusing a chest containing the first is expected capacity behavior, not a reason to limit all five OPEN jobs to32combinedstacks. Reject its unmeasured claim that full rewrites WILL exceed budgets and arbitrary50account/15ms numbers as findings; qualify performance with an explicit declared-envelope benchmark.

Codex corrected residual author errors: removed nonexistent test:core; kept ALL storage.ts persistence under Wave1 owner A instead of overlapping Wave2; placed board definitions/assets under B before consumers; assigned exact lock/provenance/vendor-test paths; restored actual dependency preflights; made packaging self-contained. All later shared-file edits return to their owner; no feature glue falls to Codex. Preserved original vendor archive hashes and separate patch provenance.

The shared totalWealth helper needs separate meanings: circulating/spendable=available+pending; ranked wealth adds funded own jobholds. Do not count J twice in conservation or let adminTake confiscate it. Withdrawals use available only; adminTake remains available-then-pending.32stack ceiling and performance budgets are explicit engineering proposals pending design approval, not additions to the eight confirmed product answers. Native matching and BASE inventory capacity still need qualification.

Existing full-document guards remain: held/uncollected liabilities never age-prune; failed native transfer never recreates opaque items; ordinary canonical comparison requires runtime qualification; known no-effect reconciliation after expiry refunds once under locks; partial custody stays held, and PAID collection recovery never revives J. Payment/restock/receipt/chat constraints from the earlier specification remain required subject to combined overrides. No source feature code, migration, deployment or client qualification occurred in this documentation revision.
