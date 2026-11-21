# Consolidated All-Systems Release Plan: Economy Expansion, Milestones 9–16, Realm Map Monument & Community Lottery

Required latest layout/acceptance override: [PLAYER_STORAGE_COLUMNS_AND_FINAL_OPTIMIZATION.md](PLAYER_STORAGE_COLUMNS_AND_FINAL_OPTIMIZATION.md).

Current consolidated scope and review: [CURRENT_IMPLEMENTATION_REVIEW.md](CURRENT_IMPLEMENTATION_REVIEW.md). Latest user answers there supersede earlier grandfathering, season-end and schedule proposals.

Latest authoritative override: [lottery funding and schedule](LOTTERY_FINAL_FUNDING_AND_SCHEDULE.md): one 100-coin draw at 10 PM America/Chicago; tickets burn, non-ticket fees fill the next-prize pot to100 then burn overflow; offline winners are paid automatically. Conflicting historical rules below are superseded.

Required override: [PAID_CAPACITY_PROGRESSION.md](PAID_CAPACITY_PROGRESSION.md) defines paid stall/request entitlements, lottery allocation, legacy migration and acceptance. Earlier flat capacity statements are hard ceilings, subject to these entitlements.

Latest user-approved four-week-server tuning (2026-10-25): Central Banker requires 500 verified wealth coins; Special Requests expire after three real-world days (259,200 seconds / 259,200,000 milliseconds); lottery prizes are 100 coins only. This supersedes older threshold, seven-day and two-prize statements in historical drafts. Test wealth 499/500 and request expiry immediately before/at/after the saved deadline, including offline/restart and expiry-versus-fulfillment races. Expiry refunds only eligible unfilled escrow; completed item entitlements and unresolved HELD custody are not deleted or refunded speculatively. The user subsequently approved one daily real-world draw opportunity with full funding and two paid accounts required; a missed opportunity retains the same round and paid tickets. The draw is10PM America/Chicago; countdown starts9:59PM. Operators will handle eventual closure; no automatic four-week shutdown is requested. These are requirements, not completed source implementation.

## 1. Executive Summary & Document Authority

### 1.1 Scope and Authority
This plan consolidates all four confirmed major system expansions into a unified, coherent release architecture:
1. **Central Bank & Player Economy Expansion**: Manual stall setup, dedicated upstairs storage chests, exact-bundle auto-restock, 3-day job board, 20 detailed seller receipts, public sale broadcasts, daily wealth chat, and unified Schema v3 persistence.
2. **User-Approved Monetary Fee Reallocation**: Reallocation of future fees: 100% of the 1-coin diamond withdrawal fee funds the community lottery pot ($L$); 50% of the 5% market sales tax funds the lottery pot ($L$) while 50% is permanently burned ($B_t$). Previously burned coins ($B_{\text{hist}}$) remain non-spendable and are never resurrected.
3. **Bedrock Milestones Companion Expansion (Milestones 9–16)**: Addition of milestones 9 through 16 to the existing 8 milestones, with strict integration hooks to real producers (Special Requests, Auto-Restock, Grave restoration, and genuine Stalker mob retreat).
4. **64-Grid Realm Map Monument & Gazebo Community Lottery**: Physical monument covering the $2048 \times 2048$ Overworld border, paired with the extracted $31 \times 11 \times 31$ neoclassical gazebo housing the community lottery terminal.

This document adds the lottery/milestone/map contracts; the detailed bank safeguards and ownership in combined-plan sections 3–12 remain mandatory. The latest explicit funding decision supersedes the historical burn-only policy in the scope decisions and review-resolution files. This document serves as an authoritative extension to [COMBINED_IMPLEMENTATION_PLAN.md](COMBINED_IMPLEMENTATION_PLAN.md) and incorporates the confirmed choices from [COMBINED_SCOPE_DECISIONS.md](COMBINED_SCOPE_DECISIONS.md).

### 1.2 User Approval Gate & Tuning Status
- **Documentation Only**: This document is an authorized planning specification. No game code, asset edits, live commands, server restarts, deployment, git commits, or background tasks are authorized.
- **Approval Precedence**: Implementation requires explicit user review and approval under `AGENTS.md`. Confirmed decisions (such as fee reallocation and the eight product choices) are authoritative. The approved lottery now has a single fixed 100-coin prize; ticket limits, funding/participation gates and countdown remain as previously approved. A daily real-world draw opportunity is now approved; countdown start time is pending user selection. Previously confirmed milestone thresholds remain approved: 500 completed gross sales coins, 500 verified wealth, and five completed requests.
- **Preservation of Existing Work**: All prior accepted fixes (AF1–AF4) and guarded investigations (AI5–AI7) from [ARGON_ACCEPTED_FIXES_AND_INVESTIGATIONS.md](ARGON_ACCEPTED_FIXES_AND_INVESTIGATIONS.md) and daily wealth announcement rules from [DAILY_WEALTH_ANNOUNCEMENT.md](DAILY_WEALTH_ANNOUNCEMENT.md) remain strictly required.

### 1.3 Device Reality & Cross-Platform Truthfulness
- **Current Device Verification Baseline**: Currently, only **phone and iPad** native touch clients are physically accessible in the development environment.
- **Platform Scope vs. Verification Truthfulness**: The design targets all Bedrock clients (Windows PC keyboard/mouse, mobile touch, and Xbox/PlayStation/Switch controller navigation). All player forms must use focusable buttons and navigable native forms without required chat typing, hover-only controls, or device-specific gestures.
- **No Blanket Certification**: Controller navigation, keyboard bindings, and console network joining remain unverified until tested on actual physical hardware. The project must never claim "all-device certification" or describe the product as touch-only. Device access limitations must be stated truthfully in all release evidence.

---

## 2. Unified Monetary Invariant & Accounting Specification

### 2.1 The Extended Universal Invariant ($C + J + L + B = 10R$)
Every financial mutation across banking, sales, bounties, and lottery strictly preserves the extended conservation law:

$$C + J + L + B = 10 \times R$$

Where:
- **$C$ (Circulating & Pending)**: The sum of `coins` (available balance) and `pendingCoins` (uncollected earnings) across all registered player accounts.
- **$J$ (Job Liabilities)**: The authoritative sum of all unspent bounty escrow liabilities, including active `OPEN` bounties, bounties under active `DELIVERY_INTENT`, and funded `delivery-HELD` quarantine states. Paid `collection-HELD` is excluded from $J$ because fulfillment earnings have already been committed to the fulfiller's pending balance.
- **$L$ (Lottery Liabilities)**: The authoritative sum of ALL lottery subledger obligations:
  $$L = L_{\text{pot}} + L_{\text{reserved}} + L_{\text{claims}}$$
  - $L_{\text{pot}}$: Unallocated accumulated community lottery funds.
  - $L_{\text{reserved}}$: Prize amount locked during an active 60-second closing countdown.
  - $L_{\text{claims}}$: Immutable winner claims awaiting safe automatic account credit; no player collection is required.
- **$B$ (Cumulative Burn)**: $B = B_w + B_t$. Keep existing `withdrawalBurnCoins` ($B_w$, no future increments under this policy) and cumulative `marketTaxBurnCoins` ($B_t$, historical plus future burned shares). Preserve every historical burn once; never add historical market burns a second time.
- **$R$ (Vault Backing Reserve)**: The recorded reserve diamond count in the bank ledger ($10R$ coins equivalent backing). $R$ represents ledger backing, not a separate physical chest inventory.

### 2.2 User-Approved Fee Reallocation & Integer Split Bit
In accordance with explicit user confirmation, future fees are reallocated:
1. **Diamond Withdrawal Fee**: The entire 1-coin-per-diamond withdrawal fee is allocated to the community lottery pot ($L_{\text{pot}}$) instead of being burned. Cashing out diamonds directly funds the community prize pool.
2. **Market Sales Tax (5%) Split**: The per-seller fractional carry modulo 20 remains active. For each transaction generating integer tax $T \ge 0$, the split below allocates half cumulatively; an odd one-coin tax alternates destinations rather than creating fractions.
3. **Atomic Integer Split Bit ($s$)**: To guarantee exact integer conservation without fractional coin balances, the bank ledger persists a single global split bit $s \in \{0, 1\}$, initialized to $0$:
   $$\text{lotteryShare} = \left\lfloor \frac{T + s}{2} \right\rfloor$$
   $$s' = (T + s) \pmod 2$$
   $$\text{burnedShare} = T - \text{lotteryShare}$$
   - **Conservation Proof**: $\text{lotteryShare} + \text{burnedShare} = T$ holds identically for all $T \ge 0$ and $s \in \{0, 1\}$. Over any sequence of odd taxes, the split alternates fairly between $L$ and $B$, never losing or minting a coin.
   - **Atomic Commitment**: The updated split bit $s'$, seller pending credit, buyer debit, tax allocation, and metadata totals commit atomically in a single generational transaction.
   - **Odd Tax Example**: If $T=1$ and $s=0$: $\text{lotteryShare} = 0$, $s'=1$, $\text{burnedShare} = 1$. If the next sale has $T=1$ (now $s=1$): $\text{lotteryShare} = 1$, $s'=0$, $\text{burnedShare} = 0$. Exactly 1 coin burned, 1 coin to lottery, total tax 2 coins.

### 2.3 Monetary Operation Matrix

The complete delta table in combined-plan section 2.2 is mandatory. Each mutation satisfies `delta(C+J+L+B) = 10*delta(R)`. Reservation and winner-claim creation transfer within L without changing it; ticket purchases move C to L, and paid claims move L back to C. No player balance includes the same unpaid claim while L still holds it.

### 2.4 Unified Schema v3 Persistence & Category Descriptors
Use the ten categories listed in combined-plan section 2.1. `econ_lottery` adds the authoritative active round, ticket/result ledger, protected winner claims and bounded history to the original nine. Core A owns complete storage loading, validators, operation allowlists and one migration; no separate lottery save path.

#### Metadata Shard (`econ_meta`) & Migration Safety
- `econ_meta` contains: `schemaVersion: 3`, `generation: number`, `reserveDiamonds: number`, `withdrawalBurnCoins: number`, `marketTaxBurnCoins: number`, `jobHeldCoins: number`, `lotteryPotCoins: number`, `lotteryReservedCoins: number`, `lotteryClaimsCoins: number`, `marketTaxSplitBit: number`, shard descriptors, and descriptor checksums.
- **Single Dual Migration (v1 $\to$ v3 and v2 $\to$ v3)**: Executed transactionally on first upgraded startup only after a verified stopped-server paired backup; migration does not execute inside a stopped process. Unset fields (`lotteryPotCoins`, `lotteryReservedCoins`, `lotteryClaimsCoins`, `marketTaxSplitBit`) initialize safely to zero. No competing migrations or schema forks. Missing lottery state initialises to empty zero-liability records.
- Pre-migration stopped-server paired backups are mandatory before first v3 startup.

---

## 3. Gazebo Community Lottery Specification & Approved Tuning

### 3.1 Approved Round Model & Tuning Parameters
The following rules include the latest approved four-week-server tuning:

1. **Single Persistent Active Round**: Exactly one lottery round is active at any time.
2. **Single Fixed Prize: 100 Coins**:
   - Every round has a fixed prize $Z=100$, persisted to `econ_lottery` and published on the Gazebo terminal.
   - No 500-coin rounds, random prize-tier selection, 80/20 probability or mid-round prize reroll. This supersedes the earlier two-tier proposal and approval.
   - One daily real-world draw opportunity is approved. The full-funding/two-paid-account requirements and 60-second countdown remain; an unfunded payout is never authorized. Countdown start time is pending user selection.
3. **Ticket Pricing & Anti-Monopoly Limits**:
   - Ticket price is fixed at **5 coins** per ticket.
   - Maximum **5 tickets per player account per round** (25 coins max expenditure).
   - Tickets are stored as account entries in `econ_lottery`, never as physical inventory items.
4. **Draw Trigger Conditions**:
   - At the scheduled daily opportunity, closing countdown begins ONLY when **both** conditions are satisfied:
     1. **Full Prize Funding**: Total accumulated round pot $L_{\text{pot}} \ge Z$.
     2. **Community Participation**: At least **2 distinct registered player accounts** have purchased at least one ticket in the round.
   - **Anti-Solo-Farming Rationale**: The two-player requirement ensures the lottery remains a community feature and prevents a wealthy player from purchasing 5 tickets on an empty server to trigger a self-payout.
5. **60-Second Closing Countdown**:
   - When trigger conditions are met at the scheduled daily opportunity, the round transitions to `CLOSING` and locks the prize amount $Z$ from $L_{\text{pot}}$ into $L_{\text{reserved}}$.
   - A server-wide broadcast alerts all online players in all dimensions that the lottery will draw in 60 seconds, allowing final ticket purchases up to the 5-ticket cap.
6. **Ticket-Weighted Draw & Offline Winner Support**:
   - The winner is selected pseudorandomly, weighted exactly by ticket count among all eligible entries.
   - Both online and offline players are fully eligible.
7. **Funding & Ticket Carryover While Waiting**:
   - If either full funding or two paid accounts is missing at the daily opportunity, the round remains in `WAITING`. Keep the same round, funding and paid tickets for the next daily opportunity. Funding arriving later does not trigger an immediate off-schedule draw.
   - Tickets and funding never expire, reset daily, or burn. All tickets and funds carry over until the round successfully closes.
   - Any excess funding beyond the prize ($L_{\text{pot}} - Z$) carries over automatically to seed the next round.
8. **Small Server Funding & Waiting Transparency**:
   - A 100-coin round still waits for full funding and two paid accounts; no duration estimate is justified without measured activity.
   - The daily Overworld wealth announcement will display the current lottery status and waiting reason (e.g. `Lottery: 100-coin prize waiting for funding (70/100)` or `waiting for 2nd participant`).

### 3.2 Persisted Settlement & Headroom Guarantee
1. **Three-Phase Settlement Sequence**:
   - Phase 1 (`Prize Reservation`): $Z$ coins move from $L_{\text{pot}}$ to $L_{\text{reserved}}$.
   - Phase 2 (`Draw & Claim Creation`): Winner account ID is selected and an immutable winner claim record is written to `econ_lottery`, moving $Z$ from $L_{\text{reserved}}$ to $L_{\text{claims}}$.
   - Phase 3 (`Payout Commitment`): If winner account has balance headroom, $Z$ is credited automatically to winner available `coins`, and $L_{\text{claims}}$ is decremented by $Z$.
2. **Cap Headroom Guarantee & Claim Protection**:
   - If crediting $Z$ would cause the winner's total potential wealth to exceed `maxBalanceCoins`:
     $$(\text{available} + \text{pending} + \text{ownHeldJobRewards} + Z) > \text{maxBalanceCoins}$$
   - The payout is NOT lost, dropped, or cancelled. The claim remains secured in $L_{\text{claims}}$ as an immutable entitlement.
   - Payout cap checks are serialized. The engine automatically retries paying out outstanding claims upon player login, after withdrawals, or when balance headroom becomes available.
3. **Wealth Leaderboard Non-Interference**:
   - In accordance with confirmed wealth rules, total ranked wealth remains:
     $$\text{Total Wealth} = \text{available} + \text{pending} + \text{ownHeldJobRewards}$$
   - Unpaid lottery claims ($L_{\text{claims}}$) are excluded from ranked wealth until credited, avoiding silent ranking mutations. Unpaid claims are displayed separately on the player's personal "My Winnings" interface.
4. **Crash Recovery & Idempotency**:
   - If the server restarts during `CLOSING`, `L_reserved` prevents pot double-spending.
   - If the server restarts after winner selection, the saved winner/claim is reused; claim credit and its paid marker publish in one generation. No reroll of a committed outcome. Ambiguous persistence fails closed; read-back is not a disk-flush guarantee.

---

## 4. Bedrock Milestones Companion Expansion (Milestones 9–16)

### 4.1 Governance & Architecture
- **Preservation of Existing Milestones**: Milestones 1–8 (`welcome_to_smp`, `loud_and_clear`, `night_owl`, `staking_your_claim`, `edge_of_known_world`, `bounced_back`, `nether_frontier`, `open_for_business`) are strictly preserved.
- **No Currency Rewards**: Milestones grant in-game toast notifications, advancements UI entries, and optional cosmetic sound/particle feedback. They never mint or grant currency.
- **ACK-Driven Lifecycle**: Milestones use the installed BedrockAdvancements addon bridge protocol (`ba:completed`). Grants are persisted in player dynamic properties (`server_milestones:confirmed`) with automated join retries.
- **Safe Allowlist Expansion**: The allowed ID set is expanded from 8 to 16 IDs.

### 4.2 Comprehensive Specification for Milestones 9–16

| ID | String Identifier | Title & Frame | Specification, Trigger & Anti-Exploit Criteria | Required Producer Pipeline |
|---|---|---|---|---|
| **9** | `server_milestones:market_maker` | **Market Maker**<br>*(Goal)* | **500 coins in verified completed gross stall sales**.<br>- Triggers when `verifiedGrossSalesCoins >= 500`; this is a coin total, not a sale count.<br>- **Anti-Exploit**: Must count only completed, delivered sales; separate from uncommitted pre-delivery counters. Self-purchases are blocked by market engine. | Market Sales Engine (`sales.ts`). Increments verified completed sales counter upon storage commit. |
| **10** | `server_milestones:special_delivery` | **Special Delivery**<br>*(Task)* | **First successfully fulfilled Special Request**.<br>- Awarded to the fulfiller upon first successful delivery of ANY eligible request, ordinary or verifiable special items.<br>- Reward must be committed to pending earnings. | Job Bounty Engine (`job_engine.ts`). Emits event when any eligible request is fully delivered and its reward committed once. |
| **11** | `server_milestones:dont_blink` | **Don't Blink**<br>*(Challenge)* | **Maintain eye contact with a Stalker mob in the Overworld until it retreats**.<br>- Player must look directly at a genuine Stalker entity, meeting the real eligible vendor variant's eye-contact condition until its retreat is confirmed; no invented crosshair duration or visual effect.<br>- **Anti-Exploit**: Requires genuine Stalker producer; generic mob despawn, timeout, distance unload, or player running away fails closed. No fake killable variant. | Stalker Addon Producer hook. Script event `economy:stalker_eye_contact_retreat` with verified entity ID, vector alignment, and retreat state. |
| **12** | `server_milestones:central_banker` | **Central Banker**<br>*(Challenge)* | **Accumulate verified wealth $\ge 500$ coins**.<br>- Evaluated when `available + pending + ownHeldJobRewards >= 500`.<br>- **Anti-Exploit**: Evaluated on verified storage state; excludes unbacked or transient values. | Account Ledger (`ledger.ts`). Evaluated on credit commit, deposit, or job refund. |
| **13** | `server_milestones:back_in_stock` | **Back in Stock**<br>*(Task)* | **First successfully delivered sale of an auto-refilled bundle**.<br>- Awarded to the seller when a market lot generated by the exact-bundle auto-restock engine is purchased and delivered. | Auto-Restock Engine (`restock.ts`). Lot carries `restocked: true` flag in metadata; sales engine notifies companion. |
| **14** | `server_milestones:help_wanted` | **Help Wanted**<br>*(Task)* | **Own first job request completed and paid by another player**.<br>- Awarded to the job poster upon another player's successful fulfillment and payment commit.<br>- Must support offline posters: milestone is persisted to poster account and awarded upon next login. | Job Fulfillment Pipeline. Dispatches milestone grant to poster UUID; pending queue handles offline players. |
| **15** | `server_milestones:reliable_courier` | **Reliable Courier**<br>*(Goal)* | **Complete 5 unique job requests total**.<br>- Fulfiller completes 5 distinct job bounties.<br>- **Explicit Clarification**: There is **NO distinct-poster condition**. Fulfilling 5 different requests from the SAME poster fully qualifies. | Job Bounty Engine. Increments `completedJobsCount` on fulfiller account record. |
| **16** | `server_milestones:back_from_the_dead` | **Back from the Dead**<br>*(Goal)* | **First successful grave-key use on own nonempty grave releasing stored items**.<br>- Awarded when a player uses their reusable Grave Key on their own grave block containing preserved items, successfully triggering item restoration.<br>- **Anti-Exploit**: Barehand interaction, empty air, empty grave, wrong-owner interaction, or simple entity pickup does NOT qualify. Must verify vendor release event and nonzero item release. | Grave Vendor Bridge (`server-addons/compatibility/vendor/grave`). Script event `economy:grave_unlocked` verifying owner, key, and item count. |

---

## 5. 64-Grid Realm Map Monument & Plaza Integration

### 5.1 Grid Mathematics & Alignment Reality
- **Realm Geometry**: $2048 \times 2048$ blocks centered at Town Center $(C_X, C_Z) = (182, 487)$.
- **Map Slices**: 64 Level-1 locator maps ($256 \times 256$ blocks per map) arranged in an $8 \times 8$ grid ($8 \times 256 = 2048$ blocks).
- **Native Alignment Qualification**:
  - Measure actual map origin offset and grid snapping in the pinned Bedrock runtime; do not assume zero-based multiples of 256.
  - **Required Verification**: Before freezing map coordinates, Stage 0 must qualify whether the actual Overworld world border boundary aligns exactly to map chunk boundaries or block boundaries. If $(C_X, C_Z)$ is not an exact map grid center, maps will shift relative to the border.
  - **No Silent Border Modification**: The world border coordinates must never be shifted or redesigned to 81 maps ($9 \times 9$) without explicit authorization.

### 5.2 Flight Survey Tool Qualification
- The automated aerial surveyor script (`scripts/auto_surveyor.py`) teleports an operator through 64 tile midpoints at $Y=160$.
- **Truthful Chunk Generation Limitation**: Teleporting through 64 points triggers chunk loading in the operator's immediate simulation radius, but does NOT guarantee 100% full chunk generation of all 16,384 chunks across the entire $2048 \times 2048$ realm. A 64-stop flight must not be described as "proof of full chunk generation."
- **Resumability & Safety**: The survey tool must record progress to disk, support safe resumption after disconnection, restore operator location safely without overwriting inventory changes or recreating native items, and eliminate any requirement for continuous held touch gestures.

### 5.3 Gazebo Structure & Asset Reconciliation
- **Palette Defect Correction**: The behavior pack contains an obsolete sandstone gazebo structure. The authoritative asset is the extracted $31 \times 11 \times 31$ neoclassical gazebo from Bedrock save `ynDq7JzwyMU=` with all perimeter sandstone replaced by `minecraft:grass_block` at $Y=0$. This will be corrected during Wave 2 asset packaging.
- **Plaza Siting & Public Concourse Protection**:
  - Monument and Gazebo placement must provide wide, open public approaches with zero obstruction to bank entrance doors ($z=27$).
  - Terminals and Item Frames are protected by the administrative bank claim against breaking, theft, and projectile damage.
  - The decorative pedestal occupies its physical footprint; standing on it has no mechanical effect.

---

## 6. Phased Implementation Roadmap, Ownership & Verification Gates

Implementation is partitioned into strictly ordered, non-overlapping waves. Up to four Gemini High workers are dispatched in isolated snapshots; Codex reviews and integrates.

```mermaid
flowchart TD
    S0["Stage 0: Qualification & Baseline Benchmarks"] --> W1["Wave 1: Core Schema v3 & Accounting (Worker A)"]
    W1 --> W2["Wave 2: Storage Registry, Adapters & Assets (Worker B)"]
    W2 --> W3["Wave 3: Bank Runtime, Claim Bridge & Protection (Worker C)"]
    W3 --> W4["Wave 4: UI, Gameplay & Milestones 9-16 (Worker D)"]
    W4 --> W5["Wave 5: Template Pipelines, Packaging & E2E (Worker E)"]
    W5 --> QA["Final Verification & Release Gates"]
```

### 6.1 Ordered Wave Assignments & Owned Paths

The **full assignments in combined-plan section 11 remain authoritative**, including core A versus job-engine B ownership. Add only these bounded extensions; expand every group to exact owned files/generated directories and exact command wrappers before dispatch. No folder grants spanning another owner's files.

| Owner | Added responsibility and paths (repository-relative) |
|---|---|
| A — core | `server-addons/economy/src/core/{lottery_engine,lottery_types}.ts`, existing A-owned engine/storage/types/ports/ledger/sales/restock, `server-addons/economy/tests/core/`. A keeps full persistence/migration; B retains `src/core/job_engine.ts` and registered/effective/job storage per the main plan. |
| B — native storage/assets | Existing B-owned adapters/config/registries, early board/tool assets, plus exact lottery terminal/display/pedestal block and texture definitions after identifier qualification. Register all native fixtures before consumer dispatch. |
| C — runtime/vendor | Existing bank/platform/protection/build and compatibility lock ownership; add `server-addons/compatibility/vendor/grave/scripts/grave.js`, `server-addons/compatibility/vendor/stalkers/scripts/{main,server-policy}.js` and exact matching compatibility tests. Preserve existing ownership, portable items and HUD behavior. |
| D — gameplay | Existing gameplay/tests/docs/guide ownership; explicitly add advancement/bridge updates, `src/gameplay/lottery_ui.ts`, daily-wealth lottery status and private payout acknowledgement. All listed gameplay paths are under `server-addons/economy/`. Recovery calls A/B typed gateways; no independent schema edits. |
| E — maps/template/package | Existing E template/packaging/main/layout scope plus `scripts/{auto_surveyor,generate_world_map_monument,generate_survey_guide}.py`, `structures/{world_map_monument,lottery_final,lottery_gazebo}.mcstructure`, survey guide and exact packaged structure copies. Preserve source bank and the user's original save/Gazeboo assets. Correct the stale packaged gazebo against the verified source asset without modifying live worlds. |

E owns map/gazebo structure copies; B owns new block/item definitions, so no shared asset writers. Stage-0 map proof/prototypes belong to E; B qualifies chest geometry and A measures persistence. Jobs/restock/native custody must qualify before their dependent milestone acceptance; independent vendor hooks can be developed separately once interfaces freeze. Highest complexity is persistence, custody and recovery; moderate work is UI/protection/maps; cosmetic feedback is smaller. No calendar estimate is implied before native qualification.

### 6.2 Strict Acceptance Verification Gates
1. **Automated Documentation & Invariant Checks**: Pass `all_systems_doc_check.py` validating byte limits, formula syntax, and cross-document coherence.
2. **TypeScript Compilation & Unit Tests**: Clean pass of `npm run typecheck` and `npm test` across core, runtime, and gameplay suites.
3. **Persistence Fault Injection & Benchmark**:
   - Verify dual migration from v1/v2 to v3 with zero initialized lottery liabilities.
   - Benchmark two-phase commit latency against declared maximum envelope ($p95 \le 25\text{ms}$).
4. **Physical Client Form & UX Qualification**:
   - Test on physical **iPad and phone** touch clients and record results; available devices are not executed-test evidence.
   - Verify modal button focus, slider operation, receipt history readability, and duplicate input rejection.
   - Mark controller and console verification as pending until hardware access is available.
5. **Stopped-Server Paired Backup Verification**:
   - Verify offline stopped-server backup and paired restoration on a disposable qualification world before any live server deployment.

---

## 7. Consequential Risks & Explicit Open Decisions for User Review

The following items are explicitly surfaced for user consideration:

1. **Lottery Funding & Schedule**:
   - The user selected only 100-coin prizes for the four-week server. There is no random large-prize selection.
   - Draws now use one daily real-world opportunity, subject to full funding and two paid accounts. The countdown start time is pending user selection. The Minecraft-day wealth announcement does not schedule a draw.
2. **Two-Player Trigger Constraint**:
   - Requiring $\ge 2$ distinct paid accounts prevents a draw with only one paid account, but can leave the round waiting indefinitely if fewer than two accounts have bought entries; both buyers need not be online.
   - *Recommendation*: Retain the 2-player rule to protect economic integrity.
3. **Stalker Mob & Grave Vendor Dependencies**:
   - Milestones 11 (Don't Blink) and 16 (Back from the Dead) require stable integration with external vendor behavior scripts. If vendor scripts are updated or fail to dispatch events, milestones will remain pending without false grants.
4. **Map Grid Alignment**:
   - Stage 0 must confirm whether the Overworld border coordinates align to the Bedrock 256-block map grid. If an offset exists, maps at the perimeter may extend partially outside the border wall.

*This plan is ready for coordinator and user review.*


## 8. Mandatory closing, player-flow and acceptance details

- **Purchase UI and duplicate input:** Normal terminal interaction opens native focusable forms showing round ID/tier, prize, funding, own/max entries, 5-coin ticket price and current ticket-weighted odds. Choose quantity, review total and confirm or cancel. Revalidate server-owned request ID, account binding, expected round/revision, cap, available coins and deadline after every await. Debit available and add paid entries/result atomically under account+round locks; retries return the same receipt. Stale/late/cancelled/over-cap requests never charge. No required player commands or physical ticket items.
- **Closing and time:** Persist an absolute UTC `closesAt` at the single OPEN/WAITING-to-CLOSING reservation. Purchases are accepted only while current time is strictly before that deadline, including during the countdown; later ticket money increases the remaining pot, not the fixed reserved prize. Startup resumes remaining time or, if expired, freezes entries and settles once without reopening sales. Do not restart a fresh 60 seconds. Unexpected time/state inconsistencies stop affected sales for review. Full funding and distinct-buyer checks plus reservation occur once under the same round lock.
- **Draw and next round:** Persist a canonical frozen entry snapshot and private random draw material before committing selection; derive an unbiased ticket-weighted index reproducibly from saved evidence. Never publish predictable future draw material. Persist winner/claim before credit/effects. Each round's entries are retired after its draw; losing tickets do not become free entries in the next round. Only surplus funding carries forward. Allocate a new monotonic round ID and tier once after the prior winner claim is saved, even if its credit is pending; never spend that claim. The two-account rule is not proof of two distinct humans or protection against alternate accounts.
- **Automatic winnings and presentation:** Proposed payout goes directly to available coins, including offline winners, with no teller collection, race, attendance requirement or physical chest. `My Winnings` is read-only paid/pending status. Winners Board records the saved outcome. Persist a private unread payout notice until acknowledged; celebrate only proven paid state with bounded qualified sounds/particles, and disclose pending credit without fake success. Public notifications use persisted claim-before-send deduplication and may be lost in the accepted rare crash window; notification failure cannot reverse money. Public gazebo center/approaches remain walkable to spectators and terminal users; the pedestal has no participation effect.
- **Bounds and failure handling:** Stage 0 declares maximum accounts, tickets, round summaries and unpaid-claim records and proves they fit the ten-category descriptor/byte envelope. Retain unresolved winners, paid-result idempotency fences and evidence; prune only fully settled, unreferenced history. Reserve recovery/admission capacity before selling tickets. If the next paid entry or protected claim cannot fit, stop that admission before debit and show why; no liability erasure or automatic reroll/expiry. Generic recovery commands cannot dismiss lottery liabilities; use a typed evidence-checked gateway or freeze for review. Restore a paired world+pack snapshot on genuine corruption; metadata read-back does not promise a BDS durable flush.
- **Milestone persistence:** Register local BA IDs under the existing namespace; table IDs are their qualified display form, not double-prefixed registration IDs. Derive the confirmation cap from the 16-ID allowlist, check UTF-8 budget and preserve the existing eight completions. The current 1,024-character application guard is not an SDK-wide string limit. Core counters and pending grants commit with verified sales/jobs; replay must not increment them again, even after summaries are pruned. Pending clears only after trusted completion acknowledgement and successful required persistence; retry on BA-ready, spawn and interval. Vendor grants retain durable pending evidence without inventing item pickup. No guessed legacy backfill from pre-delivery lifetime sales; record the verified-counter tracking start. Threshold checks include existing eligible verified balances at startup, not only future credit events.
- **Map acceptance:** Certify actual 64-tile coverage against the approved border before freezing origins. If it cannot fit, show measured alternatives for user decision; no silent border shift or 81-map expansion. Prove zoom, orientation, native cloned-map updates/locator behavior, frame protection, save/restart and same-world structure reload; separately qualify cross-world underlying map-data portability. An empty-frame reusable template is distinct from a completed world-specific display. Complete the original public explorer-copy chest/cartography workflow only if native updates and access protections qualify. Prove chunk coverage from saved chunk evidence and a bounded resumable route, not waypoint count; preserve existing player items and restore location safely. Review placement previews before live work.
- **Additional automated/native cases:** Test zero/odd/even taxes, split-bit restarts/many sellers and gross-one/net-zero sales; compare every delta to C+J+L+B. Fault-inject ticket commit/replay, cap and deadline races, repeated callbacks, offline settlement, every closing/claim/payout boundary, unpaid claim with a later active round, tiny/no participation and surplus funding. Verify threshold crossings 499-to-500 gross COINS, 499-to-500 wealth, courier 4-to-5 distinct completed requests from the SAME poster, ordinary-item first delivery, offline poster grant, sold-restocked provenance and successful keyed/nonempty versus barehand/wrong-owner grave cases. Exercise real producers, not synthetic-only event tests. Run existing pure-core, runtime, bank, gameplay, compatibility, packaging and disposable BDS checks via their actual entry points; preserve all cases in BANK_ECONOMY_ACCEPTANCE_CASES.md.
- **Device evidence and rollout:** Phone/iPad are available, not newly tested by this planning task. Record versions, rendering, touch interaction, readable labels/forms, confirmation/cancellation, rapid duplicate input, reconnect and protected public access on them. Controller/keyboard navigation and each console connection route remain pending until tested; target support does not certify an unsupported joining workaround. A touch-tested pilot can be reviewed separately while other-device verification remains explicitly incomplete. Final live release needs a concrete target/placement review, verified stopped-server paired backup, disposable restore/upgrade rehearsal, smoke tests and rollback procedure. No live-world mutation is authorized by this planning document.
