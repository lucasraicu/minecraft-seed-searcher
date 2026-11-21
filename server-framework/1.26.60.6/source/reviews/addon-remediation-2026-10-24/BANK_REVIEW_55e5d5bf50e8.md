> Raw independent reviewer output; not an accepted implementation specification. See `bank-plan-inputs/review-resolution.txt` and the revised main plan for Codex corrections. No implementation or engine verification was performed by this review.

Return concise source-grounded findings with file evidence, explicit recommended decisions, alternatives/tradeoffs, acceptance cases and unresolved facts. Do not claim implementation or tests ran.

---

### 1. Executive Summary & Source Reconciliations

This review evaluates the **Economy, Data, and Player Flow** architecture of the approved Bank Modernization Plan against existing core implementations in `server-addons/economy`.

* **Existing Escrow Capacity Fact**: `BarrelEscrowPort` exposes **2,160 slots** (80 barrels × 27 slots) ([escrow.ts#L18-L20](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/runtime/escrow.ts#L18-L20)), confirming the runtime does not match earlier 2,000-slot documentation.
* **Rent/Upkeep Fact**: A full scan across [types.ts](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/types.ts), [ports.ts](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/ports.ts), [storage.ts](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/storage.ts), and [engine.ts](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/engine.ts) reveals **zero existing code** for stall rent or recurring upkeep.
* **Dual-Balance Ledger Gap**: [types.ts#L35-L44](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/types.ts#L35-L44) defines only liquid `coins`. In [engine.ts#L1587](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/engine.ts#L1587), `buyLot` credits `seller.coins` directly upon purchase, lacking `pendingCoins`.
* **Minecraft + Ledger Boundary**: The Bedrock Script API offers no two-phase distributed transactions across `@minecraft/server` native container slots and dynamic property JSON state. Idempotent multi-stage recovery and gateway freezing must bridge this boundary.

---

### 2. Physical Capacity vs. Listing Count (162 Slots vs. 10 Active Listings)

#### The Problem
The user-approved architecture assigns **20 stalls**, each with **3 native double chests (162 slots)** upstairs, totaling 60 double chests (3,240 physical slots). However, the engine caps stalls at `maxLotsPerStall = 10` ([types.ts#L29](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/types.ts#L29), [engine.ts#L1145](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/engine.ts#L1145)), where 1 lot currently binds to exactly 1 `escrowSlotKey` ([engine.ts#L1192-L1210](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/engine.ts#L1192-L1210)). Under a strict 1-slot-per-lot rule, 152 out of 162 physical slots per stall remain perpetually idle.

#### Recommended Baseline Decision
* **Keep 10 Active UI Listings as Indivisible Whole Lots with Multi-Stack Depth (Option 1 - Recommended)**:
  * Each stall retains a limit of 10 active lots displayed in the public menu block (`economy:market_stall`).
  * A lot represents an indivisible bundle up to a configurable slot depth (e.g., a "Bulk Iron Lot" containing up to 16 stacks across 16 chest slots). 
  * The stall’s 3 chests (Units A, B, C; 54 slots each) are indexed as a unified 162-slot pool assigned strictly to `stallId`.
  * *Tradeoffs*: Matches player expectations for bulk merchant stalls without cluttering the Bedrock Action Form with 162 separate buttons. Requires extending `LotRecord` with `slotKeys: string[]` or a contiguous slot range.

#### Labeled Improvement Options (Alternative Gameplay Choices)
* **Option 2 (10 Active Lots + 152-Slot Auto-Replenishing Stock Pool)**: A listing sells 1 stack/unit; when purchased, the engine automatically draws the next identical item from the stall's assigned stockroom reserve slots until depleted.
  * *Tradeoffs*: High gameplay convenience, but requires complex item-matching rules (enchantment/durability equality checks) in `ports.ts`.
* **Option 3 (Expand Active Listings to 54 or 162)**: Remove `maxLotsPerStall: 10` or increase it to 54 (1 double chest per lot page).
  * *Tradeoffs*: Severe Bedrock UI lag; modal forms become unwieldy to navigate without client-side pagination.

---

### 3. Dual-Balance State, Pending Revenue, & Reserve Invariants

#### Concrete Interface & Data Contract
Bump [storage.ts#L19](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/storage.ts#L19) `CURRENT_SCHEMA_VERSION` from `1` to `2`.

```typescript
export interface AccountRecord {
  readonly accountId: string;
  displayName: string;
  coins: number;         // Spendable available balance
  pendingCoins: number;  // Escrowed proceeds from sales; claimable at teller
  revision: number;
  firstListingMilestonePending: boolean;
  hasListedBefore: boolean;
  createdAt: number;
  updatedAt: number;
}
```

#### Invariant Rules
1. **Total Wealth**: `TotalWealth = coins + pendingCoins`. Leaderboard rankings in `leaderboard_ui.ts` sort strictly by `TotalWealth`.
2. **Reserve Conservation**: `sum(all accounts.coins + all accounts.pendingCoins) === 10 * reserveDiamonds`.
3. **Settlement Flow**:
   * `engine.buyLot` ([engine.ts#L1583-L1589](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/engine.ts#L1583-L1589)):
     ```typescript
     buyer.coins -= lot.priceCoins;
     seller.pendingCoins += lot.priceCoins; // Seller receives pending, not available
     ```
   * Total system supply and reserve remain unchanged.
4. **Teller Claim Flow**:
   * New operation `CLAIM_PENDING_INCOME` executed exclusively at the bank teller:
     ```typescript
     seller.coins += seller.pendingCoins;
     seller.pendingCoins = 0;
     ```
   * Requires physical player proximity check (`BankRuntime.isNearTeller(player)`), verified both before opening the form and immediately before committing the transaction. Claiming zero pending coins returns an idempotent success no-op.

---

### 4. Rent & Upkeep: Recommended Defaults vs. Alternatives

* **Source Baseline**: Currently nonexistent.
* **Recommended Default**: **Disabled (0 rent, permanent stall claim until manual abandonment or administrative foreclosure)**.
  * *Rationale*: Avoids punishing offline players and prevents abandoned stalls from flooding the recovery quarantine table with orphaned items.
* **Improvement Option (Optional Weekly Lease)**:
  * If enabled via `EconomyConfig.stallRentCoinsPerWeek`:
    * Debits `available` coins first; cascades to `pendingCoins` second.
    * If both are insufficient, initiates a 72-hour `DELINQUENT` grace period.
    * If unpaid after 72 hours, triggers automated `forecloseStall` ([engine.ts#L1024-L1100](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/engine.ts#L1024-L1100)), moving all chest items into seller `QuarantineRecord` recovery.

---

### 5. Item Fidelity, Crash Recovery, & Idempotency

#### Fidelity & Exclusions
* [ports.ts#L119](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/ports.ts#L119) guarantees 100% ItemStack clone fidelity (lore, dynamic properties, enchantments, damage).
* Nested containers (`minecraft:shulker_box`, `minecraft:bundle`) must remain rejected in `isSupportedItem` ([ports.ts#L33](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/ports.ts#L33)) until serialized recursion and nested tag size limits are qualified.

#### Non-Atomic Recovery Pipeline
Because Minecraft item transfer and dynamic property saves cannot be committed atomically:
1. **List Intent Phase**: `engine.listLot` records `intent: OperationRecord` with status `'PENDING'` ([engine.ts#L1160](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/engine.ts#L1160)).
2. **Escrow Mutation**: Physical item is placed into the registered stockroom chest slot ([escrow.ts#L79](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/runtime/escrow.ts#L79)).
3. **Crash Reconciliation on Startup**:
   * Inspect any `PENDING` intent in the shard log.
   * If container slot contains item but intent was uncommitted: rollback container item to player recovery.
   * If container slot is empty: abort intent cleanly without balance change.

---

### 6. Stall Reassignment & Turnover Governance

* **Strict Clearance Invariant**: A stall barrel and its 3 stockroom double chests cannot be reassigned or deleted while any `LotRecord.status === 'ACTIVE'` exists for that `stallId` ([engine.ts#L1142](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/engine.ts#L1142)).
* **Unassignment Sequence**:
  1. Operator or owner triggers `ABANDON_STALL` or `FORECLOSE_STALL`.
  2. All active lots are marked `'FORECLOSED'`; physical items are evicted from the 3 double chests into seller quarantine recovery ([engine.ts#L1043-L1055](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/engine.ts#L1043-L1055)).
  3. Chest slot contents are verified empty (`Container.getItem(slot) === undefined`).
  4. Stall is released.
* **Separation of Balances**: Pending proceeds belong to `AccountRecord`, keyed by `ownerAccountId`. Reassigning a stall never moves pending proceeds to the new occupant; the former owner claims them at the teller.

---

### 7. Versioned Storage & Escrow Interface Contracts

#### Storage Adapter Upgrade (`DedicatedChestEscrowPort`)
Replace the barrel coordinate math in [escrow.ts#L24-L30](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/runtime/escrow.ts#L24-L30) with explicit registered storage addresses:

```typescript
export interface StockroomSlotAddress {
  readonly stallId: string;
  readonly unitIndex: 0 | 1 | 2; // 3 double chests A, B, C
  readonly containerSlot: number; // 0..53 (54 slots per native double chest)
}
```

The dynamic property key scheme changes from flat `escrow_slot_${i}` ([escrow.ts#L47](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/runtime/escrow.ts#L47)) to partitioned `bedrock_econ:escrow_slot_${stallId}_${unitIndex}_${containerSlot}`.

#### Migration Stages
1. **Stage 1 (Pre-flight Backup)**: Full snapshot of world database and `bedrock_econ:*` dynamic properties.
2. **Stage 2 (Data Migration v1 $\rightarrow$ v2)**:
   * Load JSON storage shards via `StoragePort` ([ports.ts#L124](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/ports.ts#L124)).
   * Normalize every `AccountRecord`: populate `pendingCoins = 0` if missing; verify `coins + 0 <= maxBalanceCoins`.
   * Assert `sum(coins) === 10 * reserveDiamonds`. Write `schemaVersion: 2`.
3. **Stage 3 (Physical Item Evacuation)**:
   * Iterate over existing 2,160 underground barrel slots ([escrow.ts#L20](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/runtime/escrow.ts#L20)).
   * Transfer items directly into the assigned stall's new upstairs double-chest slots (Units A–C). If stall unassigned, route to seller recovery quarantine.
4. **Stage 4 (Commissioning Gate)**:
   * Validate all 20 stalls and 60 double chest pairs (120 blocks) before unfreezing trading operations.

---

### 8. Acceptance Verification Cases & Unresolved Facts

#### Bounded Acceptance Cases
1. **Trade Settlement**: Buyer purchasing a 50-coin lot has available balance decremented by 50; offline seller `pendingCoins` increments by 50; `TotalWealth` for both accounts remains strictly conserved; leaderboard rank reflects new `TotalWealth` immediately.
2. **Teller Collection**: Proximity check failure halts claim; successful claim transfers 100% of `pendingCoins` to `coins`; zero-pending claim returns success no-op; reserve diamond count is untouched.
3. **Stall Capacity Exhaustion**: Attempting to list an 11th lot on a stall returns `LOT_LIMIT_EXCEEDED` ([engine.ts#L1146](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/55e5d5bf50e8/workspace/server-addons/economy/src/core/engine.ts#L1146)).
4. **Foreclosure Evacuation**: Stall with 10 active listings undergoes administrative foreclosure; all 10 listings change to `'FORECLOSED'`; all items move to seller quarantine; stall becomes immediately claimable by another account with 0 legacy items remaining in chests.
5. **Schema Migration Integrity**: Corrupted account missing `coins` or failing integer check triggers clean abort without touching other accounts.

#### Unresolved Facts for Layout / Runtime Reviewer
* Confirmation of upstairs physical dimensions: Whether 60 native double chests (120 chest blocks) physically fit with valid lid clearances and required walking aisles within the 33×32×37 volume without blocking doorways.
* BDS 1.26.52.3 native double-chest Script API behavior: Whether native double chests expose one unified 54-slot `Container` component or require paired coordinate resolution across two 27-slot components.

