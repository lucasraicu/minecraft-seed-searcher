# Consolidated Implementation Plan: Manual Bank Setup, Structure Template & Job Bounty Board

## 1. Executive Summary & Objective
- **Objective**: Deliver a clean, reusable structure template (`bank-empty.mcstructure`), packaging generator pipeline, and runtime/UI architecture for future bank placements. Provide operator manual setup tools for 20 player stalls and upstairs double chest storage, automatic placement for 5 teller stations, 3 interactive wallboards, floating stall nametags, transactional feedback, strict administrative bank protection, and an escrow-backed Item Delivery Job Board system.
- **Strict Scope Boundary**: Targets ONLY the derived structure asset and generator pipeline for future bank placements. Live world remodeling, live block patching, and active bank migrations are excluded. Preexisting banks remain untouched on legacy layout via runtime version gating (`layoutVersion` / `sourceHash` metadata fallback).
- **Approval Gate**: Concrete code implementation is blocked pending explicit user sign-off on this plan, proposed limits, upstairs chest qualification, and removal allowlists.

## 2. Architecture & File Modularization
- **`EffectiveLayoutProvider`** (`server-addons/economy/src/core/effective_layout.ts`): Replaces static layout imports in `bank.ts`, `platform.ts`, `storage_builder.ts`, and `main.ts`. Yields active stalls, tellers, chests, and board anchors. Invalidation clears `BankChestEscrow` cache.
- **Manual Layout Registry** (`server-addons/economy/src/runtime/bank_storage.ts`): Dual-key model (`bedrock_econ:manual_layout_draft` and `bedrock_econ:manual_layout_active`). Incomplete drafts never trigger entity reconciliation or trading.
- **Job Domain & Ledger Engine** (`server-addons/economy/src/core/job_types.ts`, `job_engine.ts`, `job_storage.ts`, `ledger.ts`): Manages item bounty lifecycles, dedicated poster partitions, and monetary invariants ($C + J = 10R$).
- **Three Wallboards & Stall Labels** (`server-addons/economy/src/gameplay/boards_ui.ts`, `job_board_ui.ts`, `server-addons/economy/economy_bp/entities/display.json`): Frontends on physical blocks/barrels with floating nametags (`economy:display`) and modal forms.
- **Administrative Protection & Landclaim Bridge** (`server-addons/economy/src/runtime/bank.ts`, `server-addons/compatibility/vendor/landclaim/scripts/bank-bridge.js`): Bank overrides enforcing interaction whitelists, explosion blocking, and 1-tick teleport ejection.
- **Template Generation & Manifests** (`server-addons/economy/tools/packaging/bank_template.py`, `prepare_bank.py`): Modifies NBT structure, updates layouts, recomputes SHA-256 digests, and generates packaging manifests.

## 3. Template Geometry Modifications & Explicit Allowlist
Edits apply strictly to derived template `bank-empty.mcstructure` (source baseline preserved):
- **Group 1: Eight Front Lobby Benches (40 blocks removed)**: North row ($z=21$) and South row ($z=24$) across $x \in [4, 30]$, floor $y=1$. 24 `minecraft:birch_stairs` (facing North `weirdo_direction: 2`) and 16 flanking `minecraft:wall_sign` armrests replaced with `minecraft:air`.
- **Group 2: Two Freestanding Lobby Fixtures (10 blocks removed)**: Symmetrical 3-block columns at $z=19$ ($x=3$ and $x=31$): 4 `minecraft:dropper`, 2 `minecraft:light_blue_shulker_box`, 2 `minecraft:wooden_button`, 2 `minecraft:frame` replaced with `minecraft:air`.
- **Group 3: ATM & Tickets Fixtures & Wall Fill (8 blocks modified)**: Recessed fixtures at $z=14..15$, $x \in \{4, 7\}$: 2 wall signs, 2 wooden buttons, 3 droppers, 1 heavy weighted pressure plate removed. 4 wall openings at $(4,1,14)$, $(4,2,14)$, $(7,1,14)$, and $(7,2,14)$ filled flush with `minecraft:quartz_block`.
- **Proposed Removal Allowlist (Pending User Approval)**: Rear ATM feeder dropper `(4, 2, 13)`, torch `(4, 1, 13)`, and directional sign "ATM&Tickets machine" at `(9, 3, 11)`.
- **Explicit Preservation Allowlist**: Exactly 10 chairs preserved: 5 staff chairs behind counter at $z=11$ ($x \in \{11,15,19,23,27\}$) and 5 customer chairs in lobby facing counter at $z \in \{16, 17\}$ ($x \in \{11,15,19,23,27\}$) with all flanking signs intact. 5 teller counter bays ($z=14..15, x \in \{11,15,19,23,27\}$). Entrance quartz walls at $x=2$ and $x=32$. Public walking concourse and door clearance.

## 4. Automatic 5-Teller Spawning & Counter Configuration
- **Automatic Spawning**: All 5 tellers spawn automatically at fixed block coordinates in front of preserved staff chairs on the rear (North) counter side:
  - Local offsets: `(11, 1, 12)`, `(15, 1, 12)`, `(19, 1, 12)`, `(23, 1, 12)`, `(27, 1, 12)`.
  - In origin `(166, 64, 469)`, world blocks are `(177, 65, 481)`, `(181, 65, 481)`, `(185, 65, 481)`, `(189, 65, 481)`, `(193, 65, 481)`.
  - Centering: Centered within target block at $x+0.5, z+0.5$ (e.g., `[11.5, 1.0, 12.5]`), facing South (`+Z`) through counter openings toward customers.
- **No Manual Teller Tools**: Operator `TellerLinker` wand and manual 5-teller checklist are completely removed.
- **Teller Menu Decoupling**: Remove leaderboard display and leaderboard menu actions from EVERY teller in new layout; rankings reside exclusively on Right entrance wallboard. (Card rankings untouched).

## 5. Three Interactive Wallboards
All three boards use a physical wall-mounted block, a short floating nametag (`economy:display`, $\le 24$ chars/line, 4–5 lines for mobile safety), and a paginated Script API modal form:
Wall coordinates below identify the backing surfaces, not permission to replace the preserved white wall. Mount clickable boards in adjacent free interior space (left wall toward +X, right toward -X, job wall toward +Z), with separately qualified readable label offsets, support and collision checks. A click routes by registered board ID and location, not merely its block type.
- **Left Entrance Wall ($x=2, y=2.5, z=22.5$, facing East $+X$)**: *Market Listings Directory*. Displays total active listings and top categories. Paginated modal searches items, prices, sellers, and stall IDs. Browse only; remote purchases disabled.
- **Right Entrance Wall ($x=32, y=2.5, z=22.5$, facing West $-X$)**: *Wealth Leaderboard*. Displays top account rankings (available + pending balances). Anchored on solid quartz at $x=32$ (correcting review error $x=30$, which is air). Held job rewards audited separately.
- **Former ATM/Tickets Wall ($z=14, x=5.5, y=2.5$, facing South $+Z$, span $x \in [3,8], y \in [1,3]$)**: *Job Bounty Board*. Displays active open job count and newest postings. Interacting opens Job Board menu (Browse Open Jobs, Post Item Job, My Active Jobs / Cancel, Collect Completed Deliveries).

## 6. Floating Stall Labels & Transaction Feedback
- **Floating Stall Labels**: Spawned above each barrel stall using `economy:display` with stable owned tags and dedup. Displays: Shop/Owner, Stall ID (1..20), ACTIVE LISTING COUNT (not misleading total item count), and status (Vacant / Active / Sold Out). Updates trigger immediately on stall claim, listing, cancellation, or purchase. No "Restocking soon" status (auto-restock excluded).
- **Transaction Feedback**: Sounds and small particle bursts trigger ONLY on confirmed state commit: deposits, withdrawals, purchases, earnings collections, and job fulfillment. Held, refused, cancelled, or unproven actions NEVER play success feedback. Private per-player bounded-rate sounds and small particle bursts use candidate Bedrock identifiers that must be qualified on pinned BDS/clients (for example `random.orb`, `note.harp`, `minecraft:villager_happy`). No sound or particle identifier is claimed verified by this planning task.
- **Separate Scope**: No tier cards, treasury redirects or bounty tax are approved. Automatic restock, fees, transfers and public sale announcements belong to the earlier separate economy-expansion plan; they remain deferred, not rejected or silently implemented here.

## 7. Bank Administrative Protection vs Ordinary Player Claims
- **Ordinary Player Claims** (`server-addons/compatibility/vendor/landclaim/`): Owner/member/admin permissions; editable flags `interact` (non-protected blocks) and `pvp`; TNT forced false by `ui-main.js`; explosion block damage cancelled; `PROTECTED_BLOCKS` (chests, barrels, hoppers, droppers) hard-locked against non-members. Server presets: max 6 claims, depth 35, 75x75 max size, 15 members max.
- **Bank Administrative Claim** (Central Bank dedicated server policy):
  - Non-OP interaction whitelist: ONLY 5 tellers, 20 stalls, and 3 wallboards. All other block/entity interactions cancelled.
  - Deny non-OP block breaking AND placing unconditionally.
  - Block ALL explosion damage within bank bounds regardless of OP attribution or ignition source.
  - Hopper/piston/rail extraction within 12 blocks blocked.
  - Public lobby is local $z > 14$ (entrance at $z=27$, concourse $z \in [16, 26]$). Walking freely permitted; entrance doors never locked closed.
  - Restricted staff area is local $z < 14$ (teller feet $z=12$, staff chairs $z=11$) and upstairs ($y \ge \text{origin.y} + (\text{staffMinY} \mathbin{??} 6)$). Non-OP entry strictly forbidden.
- **Teleportation Policy & Truthful Bedrock SDK Limitations**:
  - *SDK Reality*: Pinned Bedrock Scripting API provides NO general `beforeEvents.teleport`.
  - *Preventive Item Interception*: Use cancellable before-item-use and before-item-on-block hooks for ender pearls, chorus fruit, wind charges and hazardous actions inside the bank. Qualify the actual hook behavior for each item on the pinned engine, including rockets and Riptide; do not promise a cancellable route for every charged item without testing. Wind charges are velocity hazards, not teleports. No worldwide item ban.
  - *SDK Gap Disclosure*: The SDK cannot intercept in-flight pearls thrown from outside landing inside, external chorus fruit warps (8-block radius), nether/end portals, `/tp` commands, or external script teleports before coordinates change. Universal pre-teleport prevention cannot be guaranteed.
  - *Reactive Boundary Guard*: Track per-player validated safe positions/dimension and distinguish normal walking from unauthorized movement. A staff/upstairs breach returns the player to a verified public landing. An incoming unauthorized teleport returns them to a verified previous outside position; an outgoing one returns them to a verified previous public bank position. Validate destinations, handle login/disconnect/death/respawn and dimension changes explicitly, and never loop or put a player into solids. A one-tick check is a scheduling target, not a wall-clock guarantee under lag. Test external projectiles, knockback, portals and controlled addon routes; do not label correction as universal pre-teleport cancellation. Non-OP players cannot use `/tp` with `cheats=false`; custom addon commands retain their own permissions.

## 8. Item Bounty Job Board System & Ledger Accounting
- **Product Rules**: Item delivery bounties only (no kills). Any registered player may post bounties. Zero posting fee. Single fulfiller supplies FULL exact requested quantity in a single transaction (no partial deliveries, no self-fulfillment). 7-day duration; expired or cancelled jobs refund 100% of held reward to poster. Completion reward credited to fulfiller `pendingCoins` (not immediately spendable), collected at teller proximity. Offline fulfillment supported; items safely delivered into dedicated storage.
- **Monetary Invariant & Account Cap Headroom**:
  - Conservation invariant: $\sum (\text{available} + \text{pending}) + \sum J = 10 \times \text{reserveDiamonds}$ ($C + J = 10R$).
  - Reward coins debited from poster available balance into explicit ledger field (`job_held_coins` / escrow).
  - Per-account headroom cap check: $(\text{available} + \text{pending} + \text{ownHeldJobRewards}) \le \text{maxBalanceCoins}$ enforced at posting AND every subsequent incoming credit (deposits, sales, job payout and admin give), with strict reload validation. Posting alone does not reserve refund headroom against later credits. Do not count held funds as spendable for withdrawal/admin take.
  - Invariant covers HELD native recovery states: spendable commands (`adminTake`) cannot deduct held job escrow.
  - Leaderboard ranks `available + pending`; reserved job coins audited separately as proposed UI policy.
- **Dedicated Poster Storage & Physical Feasibility**:
  - Exactly 1 dedicated native double chest (54 slots) upstairs per poster in namespace `jobstock_<bankId>_<posterUuid>`, completely isolated from 60 stall chests in `RegisteredStorage`. Different posters never share a chest.
  - Physical limit: 54 slots (no multi-chest pooling). Rejects delivery with `JOB_STORAGE_FULL` if full.
  - *Qualification Gate for 20 Poster Job Pairs*: Bounding up to 20 dedicated double chests upstairs is an explicit proposal subject to physical geometry and corridor clearance qualification. If 20 chests cannot fit alongside 60 stall chests while preserving 10 teller chairs and corridors, report to user for a product decision rather than silently expanding structure dimensions.
- **Concurrency & Two-Phase Journaling**:
  - `ResourceLocker` acquires locks using lexicographical key sorting (`acc:*`, `job:*`, `jobstorage:*`), preventing deadlocks.
  - Two-phase intent journal: `OPEN` $\to$ `DELIVERY_INTENT` $\to$ `COMPLETE` or `HELD`.
  - Container slot validation uses the existing custom checksum/fingerprint implementation (not SHA-256; not claimed to be CRC or Adler).
  - Full native physical custody verified before pending payout. Mismatches or crashes transition job to `HELD` quarantine without silent balance mutation. Items qualified via runtime `ItemStack` component qualification; opaque dynamic items fail closed.

## 9. Operator Manual Setup Tools & Commissioning
- **Operator Wands**: Dispensed via Script API modal form (`container.addItem` with `ItemLockMode.inventory`; no cheats or `/give` required; auto-cleanup on exit).
  1. *Stall Linker*: Validates ground floor location, assigns stall ID (1..20), sets facing, links barrel, spawns floating nametag.
  2. *Storage Chest Builder*: Builds and links upstairs double chest pairs for stalls (1..60) and poster job storage, validating clearance, facing (2..5), and non-empty status.
- **Commissioning Validation**: Draft checklist validates all 20 stalls, 60 upstairs stall chest pairs, autoteller health/coordinates, and 3 wallboard anchors before atomic write to `bedrock_econ:manual_layout_active`.

## 10. Proposed Operational Limits (For User Approval)
1. **Max Active Jobs Per Player**: 5 concurrent open bounties per account.
2. **Max Open Jobs System-Wide**: 50 active bounties per bank.
3. **Dedicated Poster Storage Capacity**: Up to 20 dedicated double chests upstairs (subject to geometry qualification).
4. **Proposed Allowlist Removals**: ATM rear feeder dropper `(4,2,13)`, torch `(4,1,13)`, and directional sign `(9,3,11)`.

## 11. Full Antigravity Implementation Work Plan (No Codex Glue)
Implementation is structured into 5 disjoint waves assigned entirely to Antigravity coding workers. Codex performs orchestration, review, and integration only:

- **Wave 1: Schemas, Types & Core Engine Foundation**
  - *Owned Paths*: `server-addons/economy/src/core/types.ts`, `server-addons/economy/src/core/ports.ts`, `server-addons/economy/src/core/job_types.ts`, `server-addons/economy/src/core/ledger.ts`, `server-addons/economy/tests/core/`
  - *Scope*: Core interfaces, job state machine, $C+J=10R$ invariant with explicit `job_held_coins`, per-account cap headroom check, two-phase intent journals, unit tests in existing core runner.
  - *Acceptance*: `node tools/core_check.mjs` from the economy package. Setup-only dependency smoke is defined below, not this test command.

- **Wave 2: Storage Registry, Effective Layout & Job Engine**
  - *Owned Paths*: `server-addons/economy/src/core/effective_layout.ts`, `server-addons/economy/src/core/storage.ts`, `server-addons/economy/src/runtime/bank_storage.ts`, `server-addons/economy/src/core/job_storage.ts`, `server-addons/economy/src/core/job_engine.ts`, `server-addons/economy/tests/bank/`
  - *Scope*: EffectiveLayoutProvider, draft/active layout storage keys, 1-to-1 poster 54-slot chest partitioning, job lifecycle engine, container checksum validation, unit tests in existing bank runner.
  - *Acceptance*: `node tools/bank_check.mjs` plus the focused storage/job suites from the economy package.

- **Wave 3: Bank Runtime, Auto-Tellers, Protection & Claim Bridge**
  - *Owned Paths*: `server-addons/economy/src/runtime/bank.ts`, `server-addons/economy/src/runtime/platform.ts`, `server-addons/compatibility/vendor/landclaim/scripts/bank-bridge.js`, `server-addons/compatibility/vendor/landclaim/scripts/protection-manager.js`, `server-addons/compatibility/tests/`
  - *Scope*: Automatic 5-teller spawning at fixed offsets, removal of teller leaderboards, non-OP interaction allowlist (stalls/tellers/boards only), explosive neutralization, preventive `itemUse` cancel (pearls/chorus/wind charges), 1-tick boundary ejection guard, compatibility tests in existing landclaim runner.
  - *Acceptance*: exact bounded Node compatibility test argv and Python unittest discovery wrappers, with cwd/relevant source fixtures specified before dispatch.

- **Wave 4: UI, Floating Labels, Boards & Gameplay Callers**
  - *Owned Paths*: `server-addons/economy/src/gameplay/index.ts`, `server-addons/economy/src/gameplay/admin_ui.ts`, `server-addons/economy/src/gameplay/teller_ui.ts`, `server-addons/economy/src/gameplay/storage_builder.ts`, `server-addons/economy/src/gameplay/boards_ui.ts`, `server-addons/economy/src/gameplay/job_board_ui.ts`, `server-addons/economy/tests/gameplay/`
  - *Scope*: Operator wands (stall linker, chest builder; no TellerLinker), 20/60 commissioning validation, 3 wallboard modal forms, floating stall nametags with listing count, confirmed-commit sounds/particles, unit tests in existing gameplay runner.
  - *Acceptance*: `node tools/gameplay_check.mjs` from the economy package.

- **Wave 5: Template Geometry, Manifest Packaging & Engine Integration**
  - *Owned Paths*: bank generator/packaging tools and tests; derived bank layout, provenance and manifest outputs; `src/runtime/layout.ts`; relevant BP/RP board/stall/tool definitions and assets; `src/main.ts` and `src/core/engine.ts`. Expand these into exact owned paths before dispatch. Immutable authoring bank baseline is read-only. Follow-up changes to another owner's files return to that owner in a later non-overlapping assignment.
  - *Scope*: Derived structure NBT modifications (40 bench blocks, 10 freestanding blocks, ATM wall fill, proposed allowlist), SHA-256 manifest re-derivation, wiring EffectiveLayoutProvider into engine and main, template packaging verification.
  - *Acceptance*: `python3 server-addons/economy/tools/prepare_bank.py --self-test`, actual core integration tests and all distribution checks; never treat these as dependency setup smokes.

*Dependencies & Isolation*: Existing pins: Node20, TS5.9.3, esbuild0.25.12, `@minecraft/server`2.11.0-beta.1.26.50-stable, `@minecraft/server-ui`2.3.0-beta.1.26.50-stable; existing compatibility packs retain their own API pins. Prepare isolated dependencies (ignored node_modules is not copied automatically), distinct generated test/cache outputs and exact read/search/edit/acceptance wrappers. Every coding submission must list setup-only `preflight_commands`, also in `permitted_commands`, that actually import/resolve required Node packages and Python tooling without modifying source. Verify effective reads, owned writes and command grants via bridge preflight/native qualification before model dispatch. Acceptance failures expected before a fix are not setup failures. Model deadlines remain disabled; command acceptance timeouts remain bounded. No unrestricted permissions, recursive delegation, merge/push or worker completion hook.

*Order and resources*: Waves are dependency stages, not five simultaneous writers. Freeze interfaces first, integrate/review each stage, then dispatch consumers and follow-up owners against the integrated snapshot; at most four independent workers. Include `src/runtime/inventory.ts`, job ports, board assets, generated `src/runtime/layout.ts`, compatibility UI/config if needed and all callers in explicit ownership rather than leaving Codex feature glue work. Prepare each stage's ignored outputs separately. Relative complexity is high for native job custody/accounting and dynamic registry, medium for UI/protection/template changes, and small-to-medium for effects. Codex orchestrates, independently reviews and integrates; Antigravity writes all feature code. Proposed limits and native qualification remain acceptance gates, not claims of working features.

## 12. Verification Plan & Approval Gate
- **Verification Gates**:
  1. *Unit Tests*: Invariant and all-credit/refund-cap tests; legacyv1/v2 migration/round-trip; cancel-versus-delivery/expiry races; full poster chest/offline owner; interruption before/after every source removal, native deposit, payout and collection write; duplicate claims/restarts; exact identity mismatch; draft/active isolation; old-bank version compatibility; two-operator stale forms; exact geometry allowlists/chair preservation; owned-entity dedup; actual feedback callbacks and no held-success effects. Existing core/runtime/bank/gameplay and compatibility suites must pass.
  2. *Pipeline Verification*: `python3 server-addons/economy/tools/prepare_bank.py --self-test` validates canonical SHA-256 manifests.
  3. *Disposable BDS Integration*: Fresh placement verification of 20 stalls, 60 stall chests, automatic 5 tellers, 3 interactive boards, and staff boundary ejection.
  4. *Mobile Visual/Behavior Check*: Three distinct clickable boards/menus, teller reach through windows, no teller ranking action, label legibility and effects, OP/non-OP place/break/interact/explosion tests, pearl/chorus/wind-charge/rocket/Riptide/outside-projectile/portal/staff-entry cases and honest fallback timing. Do not claim manual device checks complete until performed. Run typecheck, npm test, build, validate:pack, package and verify:dist; install/test verified packaged runtime assets in a separate disposable world, preserving the existing live bank.
- **Approval Gate**: This document constitutes the final reviewable plan. No feature implementation code will be written until the user explicitly approves this plan and its operational limits.
