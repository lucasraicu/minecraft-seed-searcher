> Raw independent reviewer output; not an accepted implementation specification. See `bank-plan-inputs/review-resolution.txt` and the revised main plan for Codex corrections. No implementation or engine verification was performed by this review.

Return concise source-grounded findings with file evidence, explicit recommended decisions, alternatives/tradeoffs, acceptance cases and unresolved facts. Do not claim implementation or tests ran.

---

### 1. Executive Summary & Baseline File Evidence

The existing bank runtime and asset pipeline hardcode an underground 80-barrel vault and an 18-stall ground-floor retail overlay:
- [bank.ts#L80](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/9b5a05e1272d/workspace/server-addons/economy/src/runtime/bank.ts#L80): Envelope is strictly $33 \times 32 \times 37$ blocks.
- [bank.ts#L485-L585](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/9b5a05e1272d/workspace/server-addons/economy/src/runtime/bank.ts#L485-L585): `commission()` preflights and constructs 80 underground barrels at $y = \text{origin}.y - 3$ ($2 \times 2$ grid steps), checking single-barrel 27-slot inventories.
- [layout_overlay.py#L12-L31](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/9b5a05e1272d/workspace/server-addons/economy/tools/layout_overlay.py#L12-L31): Hardcodes 18 ground-level stalls (`SELECTED_18_STALLS`) pinned against quartz backing with BFS walk connectivity starting at `TELLER_START = (16, 2, 15)`.
- [prepare_bank.py#L471-L473](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/9b5a05e1272d/workspace/server-addons/economy/tools/prepare_bank.py#L471-L473): Integrates the overlay and generates `runtime/layout.ts` and `bank-layout.json`.
- [bank.ts#L833-L919](file:///Users/lucasraicu/.local/share/antigravity-worker-mcp/state/jobs/9b5a05e1272d/workspace/server-addons/economy/src/runtime/bank.ts#L833-L919): Enforces event-level protection (block break/place, explosion, container interaction), but container interaction protection is explicitly partitioned between underground ($y \le \text{origin}.y - 1$) and ground-floor interactables.

Migrating to 20 custom barrel menu stalls downstairs and 60 dedicated native double chests (120 blocks / 3,240 slots) upstairs requires replacing the underground vault logic with a validated multi-floor layout, builder placement lifecycle, stockroom boundary fencing, and fail-closed container resolution.

---

### 2. Geometry Survey & Layout Generation Pipeline

1. **Upstairs Fit Reality**: 60 double chest units require 120 floor blocks plus aisle clearance and 1 block of air/transparent space above every chest for lid opening. Within a $33 \times 37$ floor footprint (with interior walls, stairs, and pillars), fitting 60 pairs without crowding is **unverified** and cannot be assumed.
2. **Authoring Template (`config/bank-interior-plan.json`)**:
   - `stalls`: Exactly 20 ground-floor entries: `{ stallId: "stall_01".."stall_20", xyz: [x,y,z], sign: [sx,sy,sz], facing: number }`.
   - `storageUnits`: Exactly 60 upstairs chest pairs: `{ stallId, unit: "A"|"B"|"C", primary: [x,y,z], secondary: [x,y,z], facing: number }`.
   - `stockroomZone`: Bounding box `min`/`max`, access door coordinates, and safe landing coordinate downstairs `[lx, ly, lz]`.
3. **Pipeline Extension**:
   - `layout_overlay.py`: Expand BFS pathfinding to validate:
     - Reachability of all 20 stall approach tiles from teller entrance.
     - Reachability and lid clearance ($y+1$ air) for all 60 upstairs double chest positions.
   - `prepare_bank.py`: Reads `bank-interior-plan.json`, asserts 20 stalls and 60 non-overlapping pairs (3 per stall), and emits validated `runtime/layout.ts` and `config/bank-layout.json`.

---

### 3. Operator Builder Items & Placement Lifecycle

Two configured items: `economy:market_stall` (custom barrel menu block) and `economy:bank_storage_double_chest` (operator placement item for native chests).

#### Double Chest Placement Protocol:
1. **Preflight**:
   - Sender is operator (`isOperator(player)`).
   - Placement is inside the registered stockroom envelope.
   - Both target blocks (`primary` and `secondary` along chest axis) and the blocks above them ($y+1$) are air.
   - Solid support beneath both blocks ($y-1$).
   - Neighbor check: no adjacent native chest block on orthogonal axes that would trigger an unwanted 3-way join.
2. **Stall Assignment UI**:
   - Operator selects target stall (Stall 1..20) via ModalForm.
   - System auto-assigns next available slot: `A`, `B`, or `C`. Rejects placement if stall already has 3 units.
3. **Atomic Placement & Rollback**:
   - Place primary block as `minecraft:chest` with `facing_direction`.
   - Place secondary block as `minecraft:chest` with matching orientation.
   - Check container resolution: verify both halves join into a functional double chest.
   - **Rollback Gate**: If secondary placement or inventory component lookup fails, immediately replace both blocks with air, cancel registration, refund the placement item, and log an administrative alert.

---

### 4. Commissioning State Machine & Readiness Gate

```mermaid
stateDiagram-v2
    [*] --> Unregistered
    Unregistered --> Registered: surveyFootprint & registerBank()
    Registered --> SetupInProgress: First builder item placed
    SetupInProgress --> SetupInProgress: Place stalls (1..20) & chests (1..60)
    SetupInProgress --> PreflightAudit: Operator requests commission
    PreflightAudit --> Commissioned: 20 stalls + 60 empty pairs + claim verified
    PreflightAudit --> SetupInProgress: Audit fails (unloaded/missing/occupied/unjoined)
    Commissioned --> Maintenance: Operator toggle
    Maintenance --> Commissioned: Re-audit passes
```

#### Preflight Audit Invariants:
- **No Stock Cloning / Empty Verification**: All 60 double chest units must be 100% empty (0 items). Refuse commissioning if any existing items are detected.
- **Fail-Closed Chunk Check**: Probe every block in the registered manifest. If any coordinate is unloaded (`dim.getBlock(pos) === undefined`), abort immediately with: `"Commission blocked: stockroom chunk unloaded"`.
- **Claim Gate**: Explicit operator confirmation of external claim protection across the full vertical bounds ($y=0..37$).

---

### 5. Multi-Floor Protection, Boundaries & Addon Compatibility

1. **Dual-Half Chest Protection**:
   - In `runtime/bank_protection.ts`, intercept `world.beforeEvents.playerInteractWithBlock`:
   - If block matches *either* primary or secondary coordinate of any registered storage unit, cancel event unless `isMaintenance() && isOperator(player)`.
2. **Stockroom Boundary & Intrusion Fencing**:
   - Subscribe to player movement / tick checks for players entering the stockroom bounding volume without operator privileges.
   - Intercept `playerInteractWithBlock` on stockroom doors/gates.
   - Anti-Intrusion: Cancel Ender Pearl and Chorus Fruit teleports that land inside the stockroom volume. Unauthorized players inside are immediately teleported to the downstairs safe landing coordinate.
3. **Grave Mod Conflict Gate**:
   - Gravestone addons replace death coordinates with grave storage blocks.
   - If a player dies inside the bank structure bounds, a grave block could overwrite bank walls, stall barrels, or chest halves.
   - **Gate**: Hook entity death / block-place events. If an event targets the bank envelope, reject block mutation or relocate grave placement to a designated exterior cemetery drop point outside the $33 \times 32 \times 37$ perimeter.
4. **Automation Protection**:
   - Intercept piston extend/retract (`beforeEvents.pistonActivate` if supported, or via strict perimeter block claim) and hopper placement adjacent to any chest half.

---

### 6. Chunk Residency & Native Container Resolution

- **API Container Contract**: In BDS Script API (`@minecraft/server`), native chests joined as a double chest can expose either a single 54-slot container or two linked 27-slot views depending on the block entity queried.
  - Runtime container resolver `resolveStorageUnit(stallId, unitId)` must query the primary block. If size is 54, treat as unified `0..53`. If size is 27, query secondary block and present a virtual 54-slot wrapper (`0..26` on primary, `27..53` on secondary).
- **Chunk Residency & Ticking**:
  - Scanning all 3,240 slots per tick is prohibited (massive server stall).
  - Storage is accessed purely **on-demand** during transaction events (listing, purchase, collection).
  - If a player attempts a transaction and the target chest's chunk is unloaded, fail closed: cancel transaction, release ledger locks, and notify the player: `"Stall storage temporarily unavailable"`.
  - **Recommendation**: Register a server ticking area (`/tickingarea add ... bank_vault`) during commissioning covering the bank's chunk bounds ($1$ to $4$ chunks).

---

### 7. Structure Export & Target Seed Install Protocol

1. **Export Protocol**:
   - Saved `.mcstructure` assets must contain **only physical architectural blocks and empty containers**.
   - NEVER export structure with populated player stock; dynamic properties and economy ledger accounts do not serialize to `.mcstructure`.
   - Companion `bank-manifest.json` exported alongside `.mcstructure` records local offsets and stall/unit IDs.
2. **Import & Rebinding Protocol**:
   - On target seed/world, load `.mcstructure` via `world.structureManager.place()`.
   - Run layout binding: re-initialize `bank_block_registry` with fresh IDs; do not copy player accounts or balances from another world.

---

### 8. File Ownership & Deliverables

| File Path | Component / Ownership | Scope / Role |
| :--- | :--- | :--- |
| `config/bank-interior-plan.json` | Configuration (Worker B) | Layout authoring: 20 stalls, 60 pairs, bounds, safe landing. |
| `tools/layout_overlay.py` | Pipeline (Worker B) | 20-stall + 60-pair upstairs BFS walkability & lid clearance validator. |
| `tools/prepare_bank.py` | Pipeline (Worker B) | Generates `bank-layout.json` and `runtime/layout.ts` with layout hashes. |
| `runtime/bank.ts` | Runtime (Worker B) | Commissioning state machine, layout registration, lifecycle commands. |
| `runtime/bank_block_registry.ts` | Runtime New (Worker B) | Operator placement logic, stall/unit mapping, rollback mechanics. |
| `runtime/bank_protection.ts` | Runtime New (Worker B) | Dual-half protection, stockroom boundary fencing, grave mod fence. |
| `runtime/escrow.ts` | Inventory Adapter (Worker B) | 3,240-slot addressing via `resolveStorageUnit` (replaces 80 barrels). |
| `economy_bp/` & `economy_rp/` | Asset Definitions (Worker B) | JSON definitions for `economy:market_stall` and double chest builder item. |

---

### 9. Test Matrix

1. **Geometry & Pathing**: BFS reachability test confirms 20 downstairs stalls and 60 upstairs chest access points from entrance.
2. **Builder Placement Rollback**: Placing chest unit with missing support or blocked lid aborts cleanly with zero orphan blocks.
3. **Empty Storage Commission Gate**: Preflight rejects commissioning if any of the 120 chest blocks contains an item.
4. **Dual-Half Protection**: Survival player interaction with both primary and secondary halves of chest is rejected.
5. **Grave/Explosion Fencing**: Simulated death inside stockroom redirects/suppresses grave block; explosions cause zero block damage.
6. **Unloaded Chunk Fail-Closed**: Simulating an unloaded chest block during purchase halts trade without balance deduction or item duplication.

---

### 10. Recommended Decisions, Alternatives & Tradeoffs

- **Recommendation 1: Dynamic Ticking Area for Bank Chunks (Low Effort, High Reliability)**
  - *Alternative*: Rely on player presence to keep chunks loaded.
  - *Tradeoff*: Player presence causes random offline sales failures when players buy while the stockroom chunk unloads. A ticking area of 2–4 chunks guarantees 100% transaction uptime. *(Optional recommendation, requires no approval reset)*.
- **Recommendation 2: Dedicated `bank_protection.ts` and `bank_block_registry.ts` Modules (Medium Effort, High Maintainability)**
  - *Alternative*: Bloat `runtime/bank.ts` beyond 1,500 lines.
  - *Tradeoff*: Clean separation isolates placement and boundary logic from general economy runtime.
- **Recommendation 3: Virtual 54-Slot Container Adapter (Medium Effort, Robust Compatibility)**
  - *Alternative*: Assume BDS always returns a 54-slot container from the primary block.
  - *Tradeoff*: If BDS API treats halves independently, virtual mapping (`0..26` primary, `27..53` secondary) prevents silent stock clipping at slot 27.

---

### 11. Unresolved Facts & Feasibility Questions

1. **Upstairs Physical Fit**: Whether 60 double chest units (120 blocks + lids + aisles) fit inside the upstairs volume without destroying interior architecture remains **physically unverified**. An in-world survey on the actual structure is mandatory before committing block coordinates.
2. **BDS 1.26.52.3 Double Chest Script API Representation**: Whether querying `BlockInventoryComponent` on a joined double chest natively returns `size === 54` or `size === 27` on this pinned BDS version must be verified in the test harness before finalizing slot offset logic.

