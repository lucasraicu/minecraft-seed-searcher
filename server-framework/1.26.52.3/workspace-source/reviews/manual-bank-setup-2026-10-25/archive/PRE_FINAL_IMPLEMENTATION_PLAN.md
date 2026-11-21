# Consolidated Implementation Plan: Manual Bank Setup, Structure Template & Job Bounty Board

## 1. Executive Summary & Objective
- **Objective**: Deliver a clean, reusable structure template (`bank-empty.mcstructure`), generator pipeline, and runtime architecture for future bank placements. Provide operator manual setup tools for 20 player stalls (each with 3 upstairs double chests), 5 active teller windows, 3 interactive wall-mounted information boards (Market Listings, Wealth Leaderboard, and Job Bounty Board), and a dedicated, escrow-backed Item Delivery Job Board system.
- **Strict Scope Boundary**: As established in `SCOPE_ADDITIONS.md`, this plan targets ONLY the derived structure asset and generator pipeline for future bank placements. All live world remodeling, live block patching, and active bank migrations are excluded. Preexisting banks remain untouched on their legacy layout via runtime version gating.
- **Approval Gate**: Concrete code implementation is blocked pending explicit user sign-off on this plan, its proposed operational limits, and removal allowlists.

## 2. Architecture & File Modularization
The architecture decouples static assumptions, partitions ledger accounting, and establishes isolated double-chest storage across modular files:

- **`EffectiveLayoutProvider`** (`server-addons/economy/src/core/effective_layout.ts`):
  Dynamic provider replacing static `BANK_LAYOUT` imports in `platform.ts`, `bank.ts`, and `storage_builder.ts`. Yields active stall positions, teller coordinates, chest pairs, and board anchors. Revisions trigger cache invalidation in `BankChestEscrow`.
- **Manual Layout Registry** (`server-addons/economy/src/runtime/bank_storage.ts`):
  Dual-key state model: `bedrock_econ:manual_layout_draft` stores work-in-progress operator assignments. Only upon validating all 20 stalls, 60 chest pairs, 5 tellers, and 3 boards does an atomic publish write to `bedrock_econ:manual_layout_active`. Incomplete drafts never trigger entity reconciliation or trading.
- **Job Domain & Ledger Engine** (`server-addons/economy/src/core/job_types.ts`, `job_engine.ts`, `job_storage.ts`):
  Dedicated sub-engine managing item bounty lifecycles. Integrates with `ledger.ts` to enforce monetary invariants and balances.
- **Dedicated Job Storage** (`job_storage.ts`):
  Isolates poster double chests into a dedicated namespace (`jobstock_<bankId>_<posterUuid>`). Strictly separate from the 60 stall chests in `RegisteredStorage`.
- **Three Wallboard Systems** (`server-addons/economy/src/gameplay/boards_ui.ts`, `job_board_ui.ts`):
  Interactive frontends attached to physical board blocks with floating nametag summaries and paginated ActionForm modals.
- **Template Generation & Asset Manifests** (`server-addons/economy/tools/packaging/bank_template.py`, `prepare_bank.py`):
  Python tooling to modify the NBT structure file, recalculate canonical SHA-256 digests, and update packaging manifests.

## 3. Template Geometry Modifications & Explicit Allowlist
Geometry edits apply strictly to the derived template `bank-empty.mcstructure`:

- **Group 1: Eight Front Lobby Benches (40 blocks removed)**:
  - Coordinates: North row ($z=21$) and South row ($z=24$) across $x \in [4, 30]$, floor level $y=1$.
  - 24 `minecraft:birch_stairs` (upright, facing North) and 16 flanking `minecraft:wall_sign` armrests replaced with `minecraft:air`.
- **Group 2: Two Freestanding Lobby Fixtures (10 blocks removed)**:
  - Symmetrical 3-block columns at $z=19$ ($x=3$ and $x=31$): 4 `minecraft:dropper`, 2 `minecraft:light_blue_shulker_box`, 2 `minecraft:wooden_button`, 2 `minecraft:frame` replaced with `minecraft:air`.
- **Group 3: ATM & Tickets Wall Fixtures & Wall Fill (8 blocks modified)**:
  - Recessed fixtures at $z=14..15$, $x \in \{4, 7\}$: 2 wall signs, 2 wooden buttons, 3 droppers, and 1 weighted pressure plate removed.
  - 4 resulting wall openings at $(4,1,14)$, $(4,2,14)$, $(7,1,14)$, and $(7,2,14)$ filled flush with `minecraft:quartz_block`.
- **Proposed Removal Allowlist (Pending User Approval)**:
  - Auxiliary ATM feeder dropper at `(4, 2, 13)` and redstone torch at `(4, 1, 13)`.
  - Directional partition wall sign reading "ATM&Tickets machine" at `(9, 3, 11)`.
- **Explicit Preservation Allowlist**:
  - Exactly 10 chairs preserved: 5 staff chairs behind counter at $z=11$ ($x \in \{11,15,19,23,27\}$) and 5 customer chairs facing counter at $z \in \{16, 17\}$ ($x \in \{11,15,19,23,27\}$) with all flanking signs intact.
  - 5 teller windows/counters ($z=14..15, x \in \{11,15,19,23,27\}$).
  - Entrance quartz walls at $x=2$ and $x=32$.

## 4. Three Interactive Wallboards
All three boards share the same UX paradigm: a physical wall-mounted interactable block, a short floating nametag entity (`economy:display`), and a paginated Script API modal form.
- **Left Entrance Wall ($x=2, y=2.5, z=22.5$, facing East)**:
  - *Market Listings Directory*: Displays total active listings and top categories. Interacting opens a paginated directory to search items, prices, seller names, and stall IDs. Browse only; remote purchasing is disabled.
- **Right Entrance Wall ($x=32, y=2.5, z=22.5$, facing West)**:
  - *Wealth Leaderboard*: Displays top account rankings. Anchored on the solid quartz wall at $x=32$ (correcting the review error $x=30$, which is air). Shows available and pending coins; held job rewards are excluded.
- **Former ATM/Tickets Wall ($z=14, x=5.5, y=2.5$, facing South)**:
  - *Job Bounty Board*: Displays active job count and newest postings. Interacting opens the comprehensive Job Board menu (Browse Open Jobs, Post Item Job, My Active Jobs / Cancel, Collect Completed Deliveries).

Floating labels are constrained to compact multi-line text (≤24 chars/line, 4–5 lines) to avoid mobile Bedrock nametag truncation. Visual QA on mobile clients is required; no arbitrary render distances are assumed.

## 5. Job Bounty Board Specifications & Product Rules
Implemented strictly according to `JOB_BOARD_DECISIONS.md`:

- **Posting & Eligibility**: Any registered player account may post item bounties. Zero posting fee.
- **Single Fulfiller & Full Delivery**: Jobs require exact item specifications and full bundle fulfillment in a single transaction (no partial deliveries).
- **Monetary Invariant & Escrow**:
  - Conservation invariant: $\sum (\text{available} + \text{pending}) + \sum J = 10 \times \text{reserveDiamonds}$ ($C + J = 10R$).
  - Reward coins are debited from the poster's available balance at post time into held escrow $J$.
  - Per-account headroom check: $(\text{available} + \text{pending} + \text{ownHeldJobRewards}) \le \text{maxBalanceCoins}$ is enforced, guaranteeing that cancelled or expired jobs can be fully refunded without balance overflow.
  - Spendable commands (e.g., `adminTake`) are prohibited from deducting held job escrow.
- **Fulfillment & Payout**:
  - On delivery, the fulfiller receives reward coins in `pendingCoins` (not immediately spendable).
  - Coins must be collected manually at a teller counter proximity, mirroring seller revenue collection.
- **Dedicated Poster Storage**:
  - Exactly 1 dedicated native double chest (54 slots) upstairs per poster.
  - Completely separate from the 60 stall chests in `RegisteredStorage`. Different posters never share a chest.
  - Physical capacity is fixed at 54 slots (no unbounded multi-chest pooling). Deliveries reject with `JOB_STORAGE_FULL` if slots are insufficient.
- **Lifecycle & Expiry**:
  - State machine: `OPEN` $\to$ `DELIVERY_INTENT` $\to$ `COMPLETE` or `HELD`; terminal states `CANCELLED` and `EXPIRED`.
  - Posters may cancel unfilled jobs at any time for a 100% refund.
  - 7-day absolute duration; expired unfilled jobs refund held coins automatically via lazy evaluation and bounded periodic maintenance.
  - Offline fulfillment supported; poster collects delivered items from dedicated storage via board UI at any time.

## 6. Concurrency, Integrity & Failure Recovery
- **Lexicographical Resource Locking**: All operations acquire resource locks via `ResourceLocker` using natural lexicographical key sorting (`acc:*`, `job:*`, `jobstorage:*`), preventing deadlocks without arbitrary ordering mandates.
- **Two-Phase Intent & Failure Handling**: Native container modifications are wrapped in two-phase journals. Interrupted deliveries enter `HELD` quarantine during startup recovery. Refundable held balances in `HELD` state are preserved in an explicit ledger field until administrative or verified resolution.
- **Item Qualification**: Items are verified using exact component matching and runtime stack qualification, not superficial `ItemPreview` data. Unsupported custom items fail closed.
- **Storage Fingerprinting**: Native slot validation utilizes the engine's verified custom checksum primitives (not SHA-256).

## 7. Operator Setup Tools & Workflow
- **Item Delivery**: Admin UI dispenses operator wands via Script API (`container.addItem`) with `ItemLockMode.inventory`. No `/give` or cheats required. Items are automatically cleaned up when leaving setup.
- **Wand Suite**:
  1. *Stall Linker*: Validates position within ground floor bounds, sets facing, assigns stable stall ID (1..20).
  2. *Teller Linker*: Selects teller counter position (1..5), validates headroom and line of sight.
  3. *Storage Chest Builder*: Builds and links upstairs double chest pairs (1..60), validating facing (2..5), clearance, and non-empty status.
- **Commissioning**: Validates completeness of all 20 stalls, 60 chests, 5 tellers, and 3 boards before writing `manual_layout_active`.

## 8. Proposed Operational Limits (For User Approval)
To prevent resource exhaustion, the following limits are explicitly proposed for final user sign-off:
1. **Max Active Jobs Per Player**: 5 concurrent open jobs per account.
2. **Max Open Jobs System-Wide**: 50 active bounties per bank.
3. **Dedicated Poster Storage Capacity**: Up to 20 dedicated double chests upstairs (mapped to available alcoves).
4. **Proposed Allowlist Removals**: ATM auxiliary rear feeder dropper `(4,2,13)`, torch `(4,1,13)`, and directional sign `(9,3,11)`.

## 9. Disjoint Worker Assignments for Future Implementation
Upon user plan approval, implementation will be partitioned into four disjoint, non-overlapping Antigravity coding tasks coordinated by Codex:
- **Worker 1 (Runtime Registry & Storage Foundation)**:
  - Owned paths: `src/core/effective_layout.ts`, `src/runtime/bank_storage.ts`, `src/runtime/platform.ts`, `tests/manual_registry.test.ts`.
  - Scope: EffectiveLayoutProvider, draft/active registry keys, cache invalidation, backward-compatible layout gating.
- **Worker 2 (Job Engine & Storage Isolation)**:
  - Owned paths: `src/core/job_types.ts`, `src/core/job_engine.ts`, `src/core/job_storage.ts`, `src/core/ledger.ts`, `tests/job_lifecycle.test.ts`.
  - Scope: Job lifecycle, dedicated 54-slot chest management, $C+J=10R$ invariant, per-account cap headroom, two-phase delivery intents.
- **Worker 3 (Geometry, Structure Template & Assets)**:
  - Owned paths: `tools/packaging/bank_template.py`, `tools/prepare_bank.py`, `generated/bank-empty.mcstructure`, `config/bank-layout.json`, BP/RP block and display entity definitions.
  - Scope: 40 bench blocks removed, 10 freestanding blocks removed, ATM fixtures removed and quartz filled, proposed allowlist, manifest re-hashing, wallboard blocks/displays.
- **Worker 4 (Gameplay, Operator UI & Board Menus)**:
  - Owned paths: `src/gameplay/admin_ui.ts`, `src/gameplay/storage_builder.ts`, `src/gameplay/boards_ui.ts`, `src/gameplay/job_board_ui.ts`, `tests/boards_ui.test.ts`.
  - Scope: Operator wands without cheats, 20/60/5/3 commissioning validation, Market Listings menu, Wealth Leaderboard menu, Job Board posting/fulfillment forms, teller proximity collection.

## 10. Dependencies, Resources & Verification Plan
- **Environment**: Node.js 18+, Python 3.9+, Minecraft Bedrock Dedicated Server (BDS) disposable test environment.
- **Preflight & Tooling**: Each worker receives explicit permitted command wrappers for testing.
- **Verification Gates**:
  1. *Automated Unit Tests*: Invariant checks ($C+J=10R$), per-account caps, shard migration, registry draft/active isolation, slot checksum validation.
  2. *Pipeline Self-Tests*: `python3 prepare_bank.py --self-test` passes with matching SHA-256 digests.
  3. *Disposable BDS Integration*: Fresh placement verification of 20 stalls, 60 chests, 5 tellers, and 3 functional boards.
  4. *Mobile Visual QA*: Nametag billboarding, line wrapping, and readability verified under mobile resolutions.
