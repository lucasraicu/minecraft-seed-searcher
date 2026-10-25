# Unified Implementation Plan: Manual Bank Setup, Structure Template & Complete Economy Expansion

## 1. Executive Summary & Combined Objective

### 1.1 Objective and Scope
This plan combines the bank redesign, job board and economy expansion for implementation approval. In accordance with the authoritative user confirmations in [COMBINED_SCOPE_DECISIONS.md](/Users/lucasraicu/Downloads/minecraft-seed-searcher/reviews/manual-bank-setup-2026-10-25/COMBINED_SCOPE_DECISIONS.md), no previously requested features are deferred or omitted.

Included in this delivery: 10-coin deposits; 11-coin withdrawals; 5% seller tax with fractional carry; free online transfers; exact-bundle restock and individually approved special-item queues;20receipts and public completed-sale announcements; item-delivery jobs with held rewards and whole-delivery pickup;20manualstalls/60stallpairs and manually assigned owner jobchests;5automatic tellers;3clickable wallboards; floating labels, sounds and particles; derived-template removals and preserved chairs; bank protections and ordinary player-claim settings. The sections below specify these behaviors and their acceptance gates. Nothing in that requested scope is deferred.

### 1.2 Strict Scope Boundaries & Template Target
- **Target Asset**: Modifications apply strictly to the derived template asset `server-addons/economy/generated/bank-empty.mcstructure`, packaged as `structures/economy/bank_empty.mcstructure` and its companion packaging generator pipeline. The authoring baseline structure and preexisting live worlds remain completely untouched.
- **No Live Remodeling**: Preexisting bank installations continue operating on their legacy geometry version via runtime layout gating (`layoutVersion` / `sourceHash` fallback). No live block patching or in-world restructuring is authorized.
- **Unrequested Features Excluded**: Tier cards, treasury redirection, bounty/job taxes, automatic chest pool assignment, and live world schema tampering remain explicitly excluded.

### 1.3 User Approval Gate
Feature implementation requires approval of this combined plan under AGENTS.md. Product choices already approved remain approved.

This combined plan and COMBINED_SCOPE_DECISIONS.md supersede conflicting earlier drafts. The detailed withdrawal, transfer gateway, directory, receipt/announcement, stock-journal migration and return contracts in [the prior specification](../five-feature-plan-2026-10-25/REVISED_FEATURE_SPECIFICATION.md) remain required, with these overrides: combined C + J + B accounting; all-credit caps and wealth include funded jobholds; 20 receipts; individually approved special-item queues; all requested features included. Historical Codex coding assignments are superseded by the Antigravity assignments below.

---

## 2. Architecture, Unified Schemas & Monetary Invariant

### 2.1 Unified Persistence Model (Schema v3)
To resolve Fresh Review Finding 1, all financial operations, accounts, stalls, lots, recoveries, jobs, and burn metrics commit under a single durable commit boundary in [`StorageManager`](/Users/lucasraicu/Downloads/minecraft-seed-searcher/server-addons/economy/src/core/storage.ts) under **Schema v3**.

#### Shard Partitioning & Category Descriptors
The unified generation includes these nine sharded categories (new prefixes are proposed internal names):
1. `econ_acc`: Sharded player account records, balances, fractional tax remainders, and embedded receipt histories.
2. `econ_stl`: Sharded stall registration, ownership, status, and bounded active lot indices.
3. `econ_lot`: Sharded listing lot definitions, pricing, bundle counts, and status.
4. `econ_rec`: Sharded physical item quarantine and recovery records.
5. `econ_op`: Sharded audit and transactional journal records.
6. `econ_job`: Jobs, funded liabilities, delivery and collection evidence.
7. `econ_tpl`: Restock templates and explicit special-item queue references.
8. `econ_sale`: Sale lifecycle, recovery links and public announcement claims.
9. `econ_ret`: Bounded seller stock-return manifests.

Extend metadata counts, checksummed descriptors, strict validators and typed operation allowlists for every category. Native-container journals remain separately versioned evidence; use cross-store intents and fences, not a claim of atomic native/ledger writes.

#### Atomic Generational Publication
Persistence commits follow a strict two-phase atomic generation sequence:
1. All category shards are serialized and written under generation-scoped keys (`<prefix>_g<generation>_<index>`). Each shard's UTF-8 byte length and checksum are computed. Pack whole records into shards below 30,000 UTF-8 bytes. An oversized individual record cannot be split by the current writer; preflight all record, shard and descriptor budgets before monetary/native effects.
2. The metadata shard `econ_meta` is constructed, embedding generation number, reserve diamonds, cumulative burn metrics ($B_w, B_t$), authoritative job held liabilities ($J$), shard counts, and an array of verified `ShardDescriptor` entries with a checksum of the descriptor set.
3. `econ_meta` is written to `StoragePort` and immediately read back to verify data integrity.
4. Upon confirmed publication of generation $N$, shards from generation $N-1$ are retained intact for crash recovery; shards strictly older than $N-1$ (i.e. $\le N-2$) are pruned.

#### Migration Contract (v1/v2 $\to$ v3)
When authorized release deployment occurs, existing banks running schema v1 or v2 migrate during initial load:
- Missing `withdrawalBurnCoins` and `marketTaxBurnCoins` initialize to 0.
- Missing `jobHeldCoins` initializes to 0, and `jobShardCount` initializes to 0.
- Missing `marketTaxRemainder` on account records initializes to 0.
- Missing `recentSales` on account records initializes to an empty array `[]`.
- Existing account coins, pending earnings, stalls, lots, and recovery records validate intact.
- If a legacy world violates the baseline invariant ($C = 10R$) at load time, migration fails closed, logging corruption and freezing mutations into read-only mode.
- Newer unsupported schema versions (>3) throw `CORRUPTED_DATA` immediately.

### 2.2 Unified Monetary Invariant & Conservation Law
Every financial mutation across banking, sales, transfers, and bounty escrow strictly preserves the unified conservation law:

$$C + J + B = 10 \times R$$

Where:
- $C$: The sum of all registered player accounts' `coins` (available) and `pendingCoins` (uncollected earnings).
- $J$: The authoritative sum of all unspent job liabilities currently in escrow, including active `OPEN` jobs, jobs under `DELIVERY_INTENT`, and jobs in `HELD` quarantine states.
- $B$: Cumulative permanently burned coins ($B = B_w + B_t$, withdrawal burns plus market tax burns). Non-spendable backing.
- $R$: Recorded reserve-diamond backing in the existing ledger model; no new physical reserve-vault inventory is introduced.

| Financial Operation | $\Delta C$ | $\Delta J$ | $\Delta B$ | $\Delta R$ | Accounting Rule |
|---|---:|---:|---:|---:|---|
| **Deposit $D$ Diamonds** | $+10D$ | $0$ | $0$ | $+D$ | 0 fee; available coins credited directly. |
| **Withdraw $D$ Diamonds** | $-11D$ | $0$ | $+D$ | $-D$ | 10 base coins + 1 permanently burned coin. |
| **Market Sale (Price $P$, Tax $T$)** | $-T$ | $0$ | $+T$ | $0$ | Buyer pays $P$; seller pending credited $P - T$; burn $B_t \mathrel{+}= T$. |
| **Post Job (Reward $W$)** | $-W$ | $+W$ | $0$ | $0$ | Debited from poster available; credited to escrow $J$. |
| **Job Cancel / Expiry Refund** | $+W$ | $-W$ | $0$ | $0$ | 100% of escrow returned to poster available. |
| **Job Completion Payout** | $+W$ | $-W$ | $0$ | $0$ | Escrow $J$ debited; fulfiller `pendingCoins` credited. |
| **Transfer $A$ Coins** | $0$ | $0$ | $0$ | $0$ | Sender available -= $A$; recipient available += $A$. |
| **Collect Pending Earnings** | $0$ | $0$ | $0$ | $0$ | Pending debited; available credited at teller proximity. |
| **Admin Give / Take $A$** | $\pm A$ | $0$ | $0$ | $\pm A/10$ | Backed admin model; adjusts vault reserve proportionally. |

### 2.3 Per-Account Balance Cap & Headroom Guarantee
Reserve refund headroom with the combined account cap:

$$(\text{available} + \text{pending} + \text{ownHeldJobRewards}) \le \text{maxBalanceCoins}$$

Where `ownHeldJobRewards` sums only still-funded liabilities owned by that poster. Persist `rewardState` (`FUNDED`, `PAID`, `REFUNDED`) separately from custody phase. Collection failure after payout adds no liability and cannot restore escrow or pay twice. Cross-check cached J against authoritative funded job records.

**Strict Enforcement**: This combined headroom inequality is enforced at job posting time and across **all incoming credit operations**:
1. Diamond deposits at tellers.
2. Market sale proceeds credited to seller pending earnings.
3. Job fulfillment rewards credited to fulfiller pending earnings.
4. Administrative coin gifts (`adminGive`).
5. **Incoming player-to-player transfers** (via card UI, `/pay`, and `!pay`).

If an incoming transaction would cause the recipient's total potential wealth to exceed `maxBalanceCoins`, the operation is refused before state mutation. Spendable operations (withdrawals and `adminTake`) deduct from available coins and never touch held escrow.

### 2.4 Wealth Leaderboard Ranking Policy
In accordance with user confirmation 5 from `COMBINED_SCOPE_DECISIONS.md`:
- The Right Entrance Wallboard displays player rankings ordered by total wealth:
  $$\text{Total Wealth} = \text{available} + \text{pending} + \text{ownHeldJobRewards}$$
- Permanently burned coins ($B$) are strictly excluded from all player wealth calculations.
- Held job rewards are audited and included so a player's displayed wealth does not artificially plummet while funding an active bounty.
- The leaderboard modal explicitly breaks down a player's ranking into Available Coins, Pending Earnings, and Active Job Bounties, preventing double-counting.

---

## 3. Monetary Operations & Player Flows

The following integration contracts are mandatory across the later feature sections:

- **Money and custody separation:** store rewardState and custodyPhase independently. Posting publishes the available debit, FUNDED job and liability together. Cancel/expiry acquires the same account/job locks as delivery, acts only on OPEN/FUNDED, then publishes REFUNDED plus the available credit once. Persist absolute expiresAt; expire lazily at load/access and via a bounded pump, including server downtime. DELIVERY_INTENT or delivery-HELD never auto-refunds on timeout. Proven full delivery publishes PAID, pending reward and COMPLETE together. Collection-HELD is already PAID and never contributes to J. Evidence-backed reconciliation can finish a proven delivery/payment once, prove no effect and restore OPEN if still eligible, or hold for operator review; never guess a refund/retry after ambiguous effects.
- **Native effects and recovery:** reserve all source/destination slots and recovery/journal capacity before any removal. Journal before/after counts, full qualified fingerprints, ownership, request/revision and each individual removal/addition phase. Full bundle pickup preflights actual compatible stack capacity, not merely empty slots. On partial or ambiguous writes, record proven delivered quantity and unresolved evidence without manufacturing a physical recovery item from JSON. Keep the remainder and account/slot fences; do not advertise the original full bundle as collectible again. Reconciliation must not remove/recreate already delivered items. Locks cover account inventories, poster storage, jobs and every affected slot in a single deterministic order. Recheck caps, fences and identity under those locks, including an offline poster's existing registered account.
- **Requests and availability:** job quantity/reward are positive safe integers; checked arithmetic and bounded serialized criteria are mandatory. Criteria specify exact type, required enchantment minimums, permitted damage and optional exact name; UI explicitly explains whether extra enchantments are allowed. Only qualified predicates are exposed. For ordinary items use a validated canonical matching template, not JSON reconstruction of opaque items. Limits on a full requested bundle account for worst-case native stack sizes and a normal eligible player's full inventory so jobs cannot become inherently uncollectible. Filling a chest blocks fulfillment, not refunds. No stall ownership requirement is added to jobs; unassigned players get an operator-assignment explanation.
- **Lifetime bounds:** 5/50 limits count OPEN jobs. Additionally reserve an unresolved-lifecycle slot at admission: proposed shared cap 1,000 for sales and jobs including delivery-held, completed-uncollected and collection-held jobs; sale announcement work retains its slot until resolved. Refuse new work at capacity before charges; never let an admission cap block resolution of admitted work. Existing per-account/global recovery limits remain and must be preflighted. No age-based pruning of funded rewards, uncollected items, journals or pending announcements. Keep at most 100 resolved job-history summaries per owner; prune only fully paid/refunded, fully collected and unreferenced records. Persistent chest ownership has a 20-owner physical cap; no eviction for inactivity. New players wait when full. Operator release/reassignment requires no open/funded jobs, deliveries, holds, references or native contents, and an explicit reviewed action. Do not silently recycle assigned empty chests.
- **Versioning and safe publication:** one schema-v3 validator covers accounts, burns, jobs, receipts, templates, operations, sales and returns, including literal-version branches. Job aggregate J is derived or cross-checked, never an independent spendable balance. Preserve immutable preimages and the old complete generation; never load unchecked fallback shards. Upgrade stock journal v1 to role/owner-aware v2 without moving items; existing listings and recoveries retain their entitlements. Publish cross-store migration markers and fence mismatches. Preserve UUID bindings and legacy layout versions. Reject malformed new data rather than defaulting it; rollback after new activity requires a paired world/pack backup and explicit acknowledgement of transaction loss.
- **Remote versus physical access:** share account/engine health checks without imposing teller proximity on territory-wide card browsing/pay. Browse may remain available in maintenance with unavailable labels; mutation requires healthy unfenced accounts and no maintenance. Transfers require exactly one online recipient, distinct UUIDs, positive integral amounts, both-account locks and durable request results. Sender territory is rechecked on every route and after awaits; recipient need only be online. Physical buying remains at the registered stall, job actions at the job board, money collection at tellers. Match the existing teller/stall gateway distances; qualify board reach on actual touch/controller clients instead of imposing a universal four-block rule. Directory has ten-result pages, deterministic categories, case-insensitive item/enchantment/seller search, bundle price, stall location, and stale-result refresh; read-only browsing creates no account.
- **Restock and returns:** a template owns exact item/bundle quantity/price, revision, enabled state, current lot ID and READY/WAITING_STOCK/HELD/DISABLED status. Only that seller's verified BUFFER stock can refill it. Special queue approval binds each real stored item; publish the next lot's actual item preview and revalidate buyers against it. Never group incompatible special items or silently change quantity/price. Repricing/disabling invalidates stale UI and incompatible approvals. Whole bundles may rebind in place; splits/consolidations need per-slot intents. Never publish ACTIVE before custody proof. A HELD purchase pauses its template until recovery resolves. Maintenance blocks refill. Terminal retirement preserves notification/receipt/recovery references; disable templates before DRAINING and preflight active-lot recovery quotas. Buffer return manifests stay protected for offline owners and move one proven native stack per claim without fabricating hundreds of ordinary recovery entries.

### 3.1 Diamond Withdrawal Contract
Withdrawals are executed via an explicit method `withdrawDiamonds(accountId, diamondCount)`:
- **Unit Economics**: Each diamond costs 11 available coins: 10 base coins redeemed for one recorded reserve diamond plus 1 permanently burned coin.
- **Preconditions**:
  1. Requested count $D \ge 1$ and integral.
  2. Account available balance $\ge 11 \times D$.
  3. Bank reserve diamonds $R \ge D$.
  4. Player inventory has free capacity for $D$ diamonds (native stack limits respected).
  5. Account and bank not fenced or in maintenance mode.
- **Execution & Receipt**:
  - Available coins debited by $11D$; $B_w$ incremented by $D$; vault reserve $R$ decremented by $D$.
  - Diamonds transferred into player inventory via two-phase native container write.
  - Receipt recorded: `baseCoins = 10D`, `feeCoins = D`, `totalDebited = 11D`, `diamondsRequested = D`, proven delivered count and recovery status. Never label ambiguous/partial delivery as fully delivered.
- **Teller Interface**: A paginated UI modal presents a slider for diamond quantity. The slider maximum is computed dynamically as $\min(\lfloor \text{available} / 11 \rfloor, R, \text{freeInventoryCapacity})$. If the maximum is zero, show an unavailable state without constructing an invalid slider. Require fee review/confirmation and fresh access/funds/reserve/recovery-capacity checks. Display floor(available/11) as withdrawable diamonds; coins/10 is only a labeled backing equivalent.

### 3.2 Market Sales & Fractional Seller Tax
Every financially committed market sale levies a 5% tax paid by the seller, preserving the buyer's full displayed bundle price. To guarantee exact integer coin accounting without rounding bias across fractional sales, each seller account maintains a persistent `marketTaxRemainder` integer in the range $0..19$.

#### Fractional Carry Algorithm
For a sale of gross price $P$:
```typescript
const taxNumerator = priceCoins + seller.marketTaxRemainder;
const taxCoins = Math.floor(taxNumerator / 20);
const newRemainder = taxNumerator % 20;
const netCoins = priceCoins - taxCoins;
```
- **Monetary Update**:
  - Buyer available balance debited by $P$.
  - Seller `pendingCoins` credited by `netCoins`.
  - Seller `lifetimeSalesCoins` gross analytics incremented by $P$.
  - Cumulative market tax burn $B_t$ incremented by `taxCoins`.
  - Seller `marketTaxRemainder` updated to `newRemainder`.
- **Conservation Proof**: Over any sequence of sales totaling gross revenue $G$ starting from remainder 0, cumulative tax collected equals exactly $\lfloor G / 20 \rfloor$.
- **Idempotency**: In the event of a physical delivery failure transitioning a sale to `HELD`, the financial commit and tax calculation are recorded once; subsequent recovery resolution never taxes the sale a second time.

### 3.3 Online Player Transfers
Player-to-player payments are processed exclusively through `transferCoins(senderId, recipientId, amount, requestId)`.

#### Gateway Rules & Validation
1. **Zero Fee**: Direct transfer from sender available balance to recipient available balance; no tax or burn is levied.
2. **Online Status**: Both sender and recipient must be actively connected to the server.
3. **Territory Enforcement**: The sender must be located within the approved 2048-by-2048 Overworld territory centered at the bank ($|x - \text{centerX}| \le 1024, |z - \text{centerZ}| \le 1024$). The recipient may be located anywhere in any dimension.
4. **Cap Protection**: Recipient account must satisfy $(\text{available} + \text{pending} + \text{ownHeldJobRewards} + \text{amount}) \le \text{maxBalanceCoins}$.
5. **Replay Protection**: Issue a server-controlled token bound to sender, recipient, amount, revisions and expiry; persist its result. Reject expired tokens even after result retention ends. Never reinterpret an old token as a new payment; unresolved requests remain retained.
6. **Interface Routes**: Supported via Economy Card modal, `/economy:pay <player> <amount>`, `/pay` alias only if pinned-runtime alias/collision qualification succeeds, and `!pay "<player>" <amount>` chat command. Malformed or ambiguous commands fail cleanly with descriptive feedback.

---

## 4. Item Bounty Job Board System

### 4.1 Core Product Rules & Governance
- **Eligible Bounties**: Item delivery bounties only (no player or mob kill bounties).
- **Posting Access**: Any registered player may post item bounties. Zero posting fee.
- **Full Bundle Fulfillment**: A single fulfiller must provide the full, exact requested quantity in a single transaction. Partial deliveries and self-fulfillment are strictly disallowed.
- **7-Day Wall-Clock Expiry**: Bounties remain open for exactly 604,800 seconds (7 days) from creation. Expired or poster-cancelled bounties refund 100% of held escrow to the poster's available balance.
- **Fulfillment Payout**: Fulfillment reward is credited to the fulfiller's `pendingCoins` (not immediately spendable), requiring proximity collection at a bank teller. Items are safely transferred into the poster's dedicated upstairs job storage.

### 4.2 Dedicated Poster Storage Architecture
To satisfy the physical custody requirements confirmed in `COMBINED_SCOPE_DECISIONS.md`:
- **Dedicated Double Chest**: Each poster is assigned exactly one physical native double chest (54 slots) upstairs, bound exclusively to their permanent player UUID in namespace `jobstock_<bankId>_<posterUuid>`.
- **Strict Isolation**: Job storage is completely isolated from the 60 stall chests managed by `RegisteredStorage` (existing `stock_<bankId>_<unitId>` journals). Different posters never share a chest.
- **Physical Limit (54 Slots)**: Open jobs promise future items without reserving stock at posting. Each bundle must fit within the 54-slot chest and supported player-inventory capacity so whole-delivery pickup is possible. Reserve actual destination capacity at fulfillment. If an incoming delivery lacks sufficient empty slots in the poster's double chest, fulfillment is rejected with `JOB_STORAGE_FULL`.
- **Manual Operator Assignment**: Operators manually link upstairs double chests to player UUIDs using the Storage Chest wand during bank commissioning or via post-commissioning administrative modal tools. Automatic chest creation in arbitrary containers is prohibited. Up to 20 dedicated chests are supported, subject to geometry qualification.

### 4.3 Item Request Criteria & Matching Contract
To resolve Fresh Review Finding 2, item bounty specifications are partitioned into verifiable categories:

1. **Ordinary Stackable Items**:
   - Verified at runtime using the Bedrock native method `ItemStack.isStackableWith()`.
   - Compares item type identifier and observable components (e.g. `minecraft:carrot`, `minecraft:iron_ingot`).
   - Supports multi-stack quantities (e.g. 128 carrots requiring 2 full slots).
2. **Verifiable Special Items**:
   - Verified via explicit, observable criteria stored in the job specification:
     - `typeId`: Exact item identifier (e.g. `minecraft:enchanted_book`, `minecraft:diamond_sword`).
     - `enchantments`: Array of required enchantment IDs and minimum levels.
     - `damageBounds`: Maximum permitted durability damage (e.g. zero damage for pristine tools).
     - `nameTag`: Optional exact custom display name.
3. **Unsupported Dynamic Items**:
   - Items carrying opaque, unobservable NBT properties or unregistered dynamic components cannot be reliably verified by the Script API and are rejected at bounty creation time with an explicit `UNSUPPORTED_ITEM_CRITERIA` error. Universal opaque item matching is explicitly disclaimed.

### 4.4 Multi-Slot Fulfillment Protocol & Two-Phase Journal
Fulfillment of bounties requiring multiple slots operates under a robust two-phase intent journal:
- State Machine: `OPEN` $\to$ `DELIVERY_INTENT` $\to$ `COMPLETE` or `HELD`.
- Terminal States: `CANCELLED`, `EXPIRED`, `COLLECTED`.

#### Fulfillment Execution Steps
1. **Validation & Locking**:
   - Acquire lexicographical resource locks: `acc:<posterId>`, `acc:<fulfillerId>`, `job:<jobId>`, `jobstorage:<posterId>`.
   - Verify job status is `OPEN` and expiry timestamp $> \text{Date.now()}$.
   - Verify fulfiller inventory possesses the exact required items across one or more inventory slots.
   - Verify poster's dedicated chest possesses sufficient empty slots to receive all fulfillment stacks.
2. **Journaling Intent**:
   - Persist an intent record in `econ_op`: record fulfiller UUID, source inventory slot indices, target double chest slot indices, item fingerprints, and reward amount.
   - Transition job state to `DELIVERY_INTENT`.
3. **Native Physical Transfer**:
   - Transfer items from fulfiller inventory to target chest slots using Bedrock container APIs.
   - Compute before/after checksum fingerprints for all affected chest slots.
4. **Commit & Payout**:
   - If slot fingerprints confirm exact physical custody, transition job to `COMPLETE`.
   - Atomically debit job escrow $J \gets J - W$, credit fulfiller `pendingCoins \gets pendingCoins + W`, and clear job hold liability.
   - If native write fails or reports ambiguity, transition job to `HELD` quarantine. Items remain secured in chest/inventory; monetary balances remain unmutated until operator inspection.

### 4.5 Poster Pickup & Recovery Protocol
Poster pickup requires capacity preflight and recovery handling:
- **All-or-None Inventory Preflight**: When a poster accesses the Job Board to collect completed deliveries, the engine inspects the player's personal inventory. The player **must possess free inventory slots for the ENTIRE completed delivery** before any items are withdrawn from the chest. Partial withdrawals are never initiated intentionally.
- **Two-Phase Collection**:
  - `COMPLETE` $\to$ `COLLECTION_INTENT` $\to$ `COLLECTED`.
  - Upon preflight success, chest slots are transferred to player inventory.
- **Partial Native Failure Recovery**: If native Bedrock container writes encounter unexpected partial failure, the unwritten items are never dropped or deleted. They transition immediately to a durable `HELD` recovery record in `econ_rec` bound to the poster's UUID, preserving slot evidence.
- **Decoupled Entitlement**: Completed item deliveries represent immutable physical entitlements. Once a job reaches `COMPLETE`, it can never be cancelled or refunded by the 7-day expiry pump; the items remain safely stored until collected by the poster.

---

## 5. Exact-Bundle Auto-Restock & Storage Architecture

### 5.1 Upstairs Buffer Storage & Role Partitioning
Each of the 20 ground-floor stalls is backed by 3 dedicated joined double chest pairs upstairs (60 pairs total across the bank, comprising $3 \times 54 = 162$ native slots per stall). Managed via `RegisteredStorage`, native slots are partitioned into three distinct roles:
1. `LISTING`: Native slots holding active lots currently offered for sale in the ground-floor barrel.
2. `BUFFER`: Native slots holding reserve inventory assigned to specific restock templates.
3. `RECOVERY`: Dedicated slots holding quarantined items or uncollected buyer recovery stock.

### 5.2 Exact-Bundle Auto-Restock Engine
- **Seller-Controlled Templates**: Sellers create restock templates defining item type, exact bundle quantity, price, and enabled state.
- **Multi-Pair Aggregation**: When checking stock eligibility, the restock engine aggregates unreserved matching buffer stacks across all three chest pairs. For example, a 16-carrot listing is fulfilled by combining a stack of 10 carrots from pair 1 and a stack of 6 carrots from pair 2. Leftovers remain in their respective buffer slots.
- **Special Item Restock Queue**: Resolving user confirmation 1, ordinary stackables restock automatically from matching buffer stacks. For special items (enchanted books, weapons, tools, armor), **the seller must explicitly inspect and approve each individual item into that listing's restock queue**. The queue preserves exact native ItemStacks and custody evidence without reconstructing NBT from JSON. Each approval binds a specific stored item and template revision; ordinary matching cannot consume queued special items or recovery stock. The engine strictly forbids substituting an unapproved item or guessing equivalence based on type ID alone.
- **Synchronous & Asynchronous Restock**:
  - Upon a clean sale commit, the sold lot transitions to `SOLD`, and a `RESTOCK_AUTO` operation executes immediately.
  - If sufficient buffer stock exists, items are transferred to the listing slot, and a new lot is published.
  - If buffer stock is insufficient, the template status transitions to `WAITING_STOCK`. The template wakes automatically upon owner stock deposit, clean sale, or bank startup reconciliation.
  - Financial sales and restock operations are decoupled: restock failure can never abort or reverse a completed sale.

### 5.3 Reference-Safe Lot Retirement & Bounded Indices
To prevent unbounded memory growth while supporting high-throughput trading (satisfying the 10,000-sale acceptance scenario):
- Each stall record maintains a bounded `lotIds` array containing only active listings and immediate successors.
- Terminal lots (`SOLD`, `DELISTED`, `FORECLOSED`) are pruned from `stall.lotIds` and live storage only after:
  1. The sale lifecycle in `econ_sale` and completed receipt snapshot in `econ_acc` are durably published where applicable; non-sale removals retain their own return/recovery proof.
  2. All recovery, journal, and template references to that lot ID are cleared.
- Retired lot IDs are never reused.

### 5.4 Bulk Buffer Stock Returns (`StockReturnRecord`)
When an owner closes a stall or an operator initiates foreclosure:
- The stall status transitions to `DRAINING`, locking listings and new buffer deposits.
- The engine generates a single persistent `StockReturnRecord` manifest referencing all seller-owned buffer bindings (up to 162 slots), avoiding the creation of up to 162 individual recovery records.
- The owner collects buffer stock through a teller "Return Bank Stock" menu, withdrawing one verified native stack at a time. If the owner's inventory fills up, the remaining buffer stock remains safely preserved in the upstairs chest.
- The physical stall and its chests are released only after all 162 slots, buyer recoveries, and pending journals are fully cleared and verified empty.

---

## 6. Private Sales History & Public Announcements

### 6.1 Private Sales History (20 Detailed Receipts)
To satisfy user confirmation 8 and resolve Fresh Review Finding 7:
- **Embedded Receipt Snapshots**: Each `AccountRecord` embeds an array `recentSales` holding the latest **20 detailed completed sale receipts** for that seller.
- **Receipt Payload**: Each receipt contains `saleId`, `completionSequence`, `buyerDisplayName`, `itemDisplayName`, `bundleCount`, `grossCoins`, `taxCoins`, `netCoins`, and `timestamp`.
- **Byte Budget Compliance**: Do not estimate. Keep only the listed compact fields, no full item lore/NBT. Bound each serialized receipt to 1,024 UTF-8 bytes using bounded IDs and presentation text (item label at most 128 characters). Verify the complete account remains below 30,000 bytes using worst-case escaped Unicode, IDs and counters. Preflight before sales. The writer splits multiple accounts across shards, not one account. Retain all 20 entries; transparently shorten display text rather than dropping transaction facts.
- **Aggregate Unread Tracking**: Independent of the 20-entry detailed rolling window, the account maintains monotonic completion/acknowledgement sequences and unread count/gross/tax/net aggregates. Acknowledge only a captured range; newer sales remain unread. Unread aggregates decrease on acknowledgement. Use checked arithmetic.
- **Claim-Before-Display Notice**: Upon player login or opening the Economy Card / Teller menu, the engine snapshots the unread range, commits its acknowledgment to storage, and displays an unread summary. If a server crash occurs during display, the notice is not re-broadcast, but the latest 20 detailed receipts remain browsable; older detail rolls off while unread totals and unresolved evidence remain protected.

### 6.2 Public Advancement-Style Sale Announcements
Completed marketplace sales trigger a public broadcast styled like an in-game advancement:

`[Market] Alex bought 16× Golden Carrot from Steve for 40 coins.`

- **Privacy Preservation**: Tax deducted, seller net earnings, and account balances are strictly omitted from the public broadcast.
- **Universal Reach**: Messages are delivered via `world.sendMessage()` to all online players across all dimensions and territories.
- **At-Most-Once Claim-Before-Send Pump**:
  1. When a sale commits to `COMPLETE`, an announcement entry is enqueued with status `PENDING`.
  2. The announcement pump transitions the record from `PENDING` $\to$ `ATTEMPTED` in durable storage.
  3. Only after the storage write is confirmed does the pump dispatch the chat message.
  4. If a crash or exception occurs after the claim is saved but before dispatch, the announcement is dropped and **never retried**. This design explicitly accepts rare crash loss to prevent duplicate spam.
  5. Bounded pump rate: at most 1 announcement sent per tick, at most 1 notification-generation commit per tick, and no idle notification commits; this does not limit all financial transactions to one per tick. Hold PENDING when nobody is online; drain in completion order. HELD sales wait for proven full delivery. Use sanitized bounded text, never interpolated commands.
  6. At-most-once attempts assume retained published state. World-property read-back is not a disk-flush acknowledgement; rollback or lost world saves can lose a claim. Qualify and disclose that boundary.

---

## 7. Bank Protection, Zone Boundaries & Movement Reality

### 7.1 Administrative Bank Protection vs Ordinary Claims
The Central Bank operates under dedicated administrative security policies that strictly override ordinary player landclaims:

| Security Domain | Ordinary Player Claim | Central Bank Administrative Claim |
|---|---|---|
| **Interaction Rights** | Owner, member, and guest permissions configured via UI flags. | **Non-OP interaction whitelist**: ONLY 5 tellers, 20 stalls, and 3 wallboards. All other block/entity interactions cancelled. |
| **Block Break / Place** | Governed by player claim membership. | **Strictly denied** for all non-OP players unconditionally. |
| **Explosions** | Block damage cancelled; entity damage optional. | **Unconditionally neutralized**: all explosion damage cancelled within bank bounding box regardless of source or OP attribution. |
| **Extraction Protection** | Chest/container protection locks non-members. | Hopper, piston, and rail extraction completely blocked within 12 blocks of bank perimeter. |
| **Container Access** | Container locks match `ends_with("barrel")`. | Custom stall block `economy:market_stall` bypasses barrel lock; upstairs chests inaccessible directly to ALL non-OPs, including owners; ownership authorizes downstairs menu operations only. |

### 7.2 Physical Boundaries & Zone Classification
The bank structure (origin local $[0, 0, 0]$, world $[166, 64, 469]$) is partitioned into explicit operational zones:
- **Public Concourse**: Local $z > 14$ ($z \in [16, 26]$, entrance at $z=27$, width $x \in [3, 31]$). Non-OP freely permitted.
- **Counter Boundary Plane**: Local $z = 14$ dividing lobby from teller stations.
- **Restricted Staff Quarters**: Local $z < 14$ (teller stations at $z=12$, staff chairs at $z=11$). Non-OP entry strictly forbidden.
- **Restricted Upstairs Storage**: Local $y \ge 6$ (origin.y + 6) holding 60 stall chests + 20 poster chests. Non-OP entry strictly forbidden.

### 7.3 Movement Guards & Truthful Bedrock SDK Limitations
To resolve Fresh Review Finding 6, the plan truthfully documents Bedrock Script API capabilities and limitations:
- **Absence of General Teleport Event**: The Bedrock Scripting API provides no `beforeEvents.teleport` event. The engine cannot intercept coordinates before teleportation occurs.
- **Preventive Item Interception**: Use the pinned SDK's cancellable item-use and applicable block-interaction hooks; qualify exact event names and item behavior before relying on them to cancel the use of ender pearls, chorus fruit, and wind charges when attempted within bank boundaries.
- **SDK Gaps Disclosed**:
  - Outside-launched pearls are not covered by inside-bank use cancellation; do not assume their landing can be cancelled before teleport. Qualify projectile tracking without universal guarantees.
  - Chorus fruit consumed outside that randomly warps a player inside (8-block radius) cannot be intercepted before landing.
  - Nether/End portal transitions, `/tp` administrative commands, and external script teleports cannot be blocked beforehand.
  - Position sampling cannot reliably distinguish short within-lobby teleports from rapid walking.
- **Reactive 1-Tick Boundary Guard**:
  - The runtime tracks per-player validated safe positions and dimension.
  - If a non-OP player is detected within the staff zone ($z < 14$) or upstairs storage ($y \ge 6$), the boundary guard immediately egests them to a verified public concourse landing.
  - If a player teleports into the bank from outside without passing through entrance doors, they are returned to their last verified outside coordinate.
- **Execution-Time Modal Re-Validation**: Resolving Fresh Review Finding 8, **every asynchronous UI modal submission** (Tellers, Boards, Stalls, Wands) verifies the player's real-time coordinate, zone, dimension, layout revision, and maintenance mode immediately before mutating state. Opening a form in the lobby and then glitching into the staff vault causes the submission to fail closed.

---

## 8. Template Geometry Modifications & Exact Allowlist

Protection implementation also requires precise bank-relative closed/open collision bounds: the counter cells at local z14 are restricted, not a gap between tests; retain normal front-lobby walking and entrance clearance. Validate player collision extents, not just feet coordinates. An outgoing unauthorized move returns to a proven previous public inside location, incoming to previous safe outside, staff breach to verified public landing. Initialize safe state on login and handle disconnect/death/respawn/dimension changes, unloaded destinations and failed correction without loops or teleporting into solids. One tick is a scheduling target under lag, not a wall-clock promise. Qualify wind charge, rocket, Riptide, outside projectile, portal and controlled addon routes; normal walking must not be mistaken for a teleport. New policy is bank-specific; preserve ordinary claim owner/member/admin bypass, configured interact/PVP choices and existing hard restrictions. Do not treat observed claim defaults as new immutable policies.

### 8.1 Derived Structure Pipeline
Structure modifications apply solely to the derived template `bank-empty.mcstructure` via `prepare_bank.py` and `bank_template.py`. The source authoring structure remains untouched.

### 8.2 Compact Geometry Allowlist & Chair Preservation
The table below details all confirmed block removals and preserved fixtures:

| Group | Local Coordinates / Span | Blocks Affected | Modifications | Preservation Status |
|---|---|---|---|---|
| **Group 1: Front Lobby Benches** | $z=21$ & $z=24$, $x \in [4, 30]$, $y=1$ | 40 blocks | 24 `minecraft:birch_stairs` and 16 `minecraft:wall_sign` armrests removed. | Replaced with `minecraft:air` to clear concourse. |
| **Group 2: Freestanding Lobby Fixtures** | $z=19$, $x=3$ & $x=31$, $y \in [1, 3]$ | 10 blocks | 4 droppers, 2 light blue shulker boxes, 2 wooden buttons, 2 item frames removed. | Replaced with `minecraft:air`. |
| **Group 3: Recessed ATM / Tickets Fixtures** | $z=14..15$, $x \in \{4, 7\}$, $y \in [1, 3]$ | 8 blocks | 2 wall signs, 2 wooden buttons, 3 droppers, 1 pressure plate removed. | 4 wall openings filled flush with `minecraft:quartz_block`. |
| **Extra Confirmed Removals** | `(4, 2, 13)`, `(4, 1, 13)`, `(9, 3, 11)` | 3 blocks | Rear ATM feeder dropper, torch, and directional sign removed. | Replaced with `minecraft:air` per user confirmation 7. |
| **Preserved Staff Chairs** | $z=11$, $x \in \{11, 15, 19, 23, 27\}$, $y=1$ | 15 blocks | 5 birch stairs + 10 flanking sign armrests. | **Strictly Preserved**: Behind counter bays. |
| **Preserved Customer Chairs** | $z \in \{16, 17\}$, $x \in \{11, 15, 19, 23, 27\}$, $y=1$ | 15 blocks | 5 birch stairs + 10 flanking sign armrests. | **Strictly Preserved**: Lobby customer seating. |
| **Preserved Counter Bays** | $z=14..15$, $x \in \{11, 15, 19, 23, 27\}$ | 5 bays | Quartz counter openings & glass partitions. | **Strictly Preserved**: Service teller windows. |
| **Preserved Quartz Walls** | $x=2$ and $x=32$, full height | Solid walls | White smooth quartz walls. | **Strictly Preserved**: Backing for interactive boards. |

Exact removal coordinates take precedence over the summary spans: bench stairs x5..7,10..12,22..24,27..29 and signs x4/8/9/13/21/25/26/30 at y1,z21/24. Freestanding dropper/shulker columns x3/31,z19,y1..3 have button/frame attachments at x4/30,y2/3. ATM signs are (4,3,15),(7,3,15); buttons (4,1,15),(7,1,15); droppers (4,1,14),(7,1,14),(7,2,14); plate (4,2,14). Fill all four (x4/7,y1/2,z14) openings with quartz. Preserve customer chairs individually at (11,1,16),(15,1,17),(19,1,16),(23,1,17),(27,1,16) and all chair signs. Validate every changed coordinate/block preimage and remove obsolete block-entity metadata without touching the immutable authoring baseline.

### 8.3 Automatic 5-Teller Spawning & Positioning
All five bank tellers spawn automatically during bank initialization at fixed local offsets in front of the preserved staff chairs:
- Local coordinates: `(11, 1, 12)`, `(15, 1, 12)`, `(19, 1, 12)`, `(23, 1, 12)`, `(27, 1, 12)`.
- World coordinates (origin $[166, 64, 469]$): `(177, 65, 481)`, `(181, 65, 481)`, `(185, 65, 481)`, `(189, 65, 481)`, `(193, 65, 481)`.
- Centering: Exact block center $[x + 0.5, y, z + 0.5]$, facing South ($+Z$) through counter bays.
- Decoupling: Teller menus provide deposits, withdrawals, pending collection, buffer returns, and directory access. All wealth leaderboard rankings are decoupled from tellers.

### 8.4 Three Interactive Wallboards
All three wallboards use an interactive physical block, an adjacent floating label and paginated forms. Coordinates below describe backing surfaces/label anchors, not permission to replace the white walls. Mount at adjacent interior air, qualify support/collision/reach and readability. Route clicks by registered ID/location, not block type alone:
1. **Left Entrance Wall ($x=2, y=2.5, z=22.5$, facing East $+X$)**:
   - *Market Listings Directory*: Displays total active listings and top categories. Paginated search filters by item name, seller, stall, and price. Browse-only; remote purchasing disabled.
2. **Right Entrance Wall ($x=32, y=2.5, z=22.5$, facing West $-X$)**:
   - *Wealth Leaderboard*: Displays ranked accounts based on $\text{available} + \text{pending} + \text{ownHeldJobRewards}$. Anchored on solid quartz at $x=32$.
3. **Former ATM/Tickets Wall ($z=14, x=5.5, y=2.5$, facing South $+Z$)**:
   - *Job Bounty Board*: Displays active open job count and newest postings. Interacting opens the Job Board modal (Browse Open Jobs, Post Item Bounty, My Active Jobs / Cancel, Collect Completed Deliveries).

### 8.5 Floating Stall Labels & Transaction Feedback
- **Floating Nametags**: Spawned above each of the 20 barrel stalls using `economy:display`. Displays: Stall ID (1..20), Owner Name, Active Listing Count, and Status (`Active`, `Vacant`, `Sold Out`).
- **Display lifecycle**: Stable owned entity tags, deduplication and layout-revision cache invalidation; update on claim/list/reprice/delist/buy/refill. Show active listing count and truthful waiting/held status. Bound sanitized label text and verify mobile readability. Audio is private per-player with a bounded cooldown; particles are small/bounded and cosmetic failures never reverse transactions. Deposit/withdraw/buy/earnings/job feedback follows proven successful result, not mere intent publication.
- **Confirmed-Commit Feedback**: Sound events (`random.orb`, `note.harp`) and particle bursts (`minecraft:villager_happy`) trigger **exclusively upon confirmed storage state commit**. Unproven, refused, cancelled, or held transactions never trigger success feedback. Labeled as pending manual BDS client qualification.

---

## 9. Operator Setup Tools, Bootstrap Lifecycle & Commissioning

### 9.1 Bootstrap Lifecycle Order
To resolve Fresh Review Finding 5, bank commissioning executes through a deterministic 6-stage lifecycle:
1. **Registration**: Operator defines bank ID, origin coordinate, and bounding box dimensions.
2. **Protected Setup**: Administrative bank claim is activated immediately. All non-OP interaction, breaking, and placing are blocked. Bank trading remains closed in maintenance mode.
3. **Automatic Components**: Engine automatically spawns the 5 fixed tellers and mounts the 3 wallboard entities and nametags.
4. **Manual Linking**: Operator utilizes custom wands to link the 20 ground-floor barrel stalls and 60 upstairs chest pairs.
5. **Commissioning Validation**: Engine verifies that all 20 stalls, 60 stall chests, 5 tellers, and 3 boards are healthy, and validates cross-registry disjointness.
6. **Activation**: Draft layout is atomically published to `bedrock_econ:manual_layout_active`. Maintenance mode lifts, and public trading opens.

Each setup stage has a persisted revision and restart-safe ownership marker. Draft activity cannot open trading. Fixed tellers/boards may reconcile under a protected SETUP context before active publication. Validate disjoint chest halves across both registries, no accidental native joining, ownership and current empty status under locks. Publish active last; retain old active configuration on failure. Every link/assignment rechecks operator permission, maintenance, expected revision and physical evidence after awaits. Invalidate escrow/layout/entity caches by bank identity AND layout revision. Freeze occupied mappings and do not replace entity lineages in legacy banks.

### 9.2 Operator Wands & Post-Commissioning Assignment
- **Wand Dispensing**: Dispensed to operators via an administrative modal form using `container.addItem()` with `ItemLockMode.inventory`. No cheats or `/give` commands required; wands auto-clean upon operator exit.
  1. *Stall Linker*: Links ground-floor barrels (stalls 1..20), sets facing direction, and spawns floating nametags.
  2. *Storage Chest Builder*: Links upstairs double chest pairs for stalls 1..60 and poster job storage, verifying clear supported placement, joined54-slot identity, empty contents and no existing ownership/journal claims. The tools create the custom barrel-style stall or chest pair at the selected clear position and register it; they do not require operators to obtain inaccessible custom blocks separately.
  3. *TellerLinker*: **Completely removed**; tellers spawn automatically.
- **Frozen Occupied Mappings**: Resolving Fresh Review Finding 4, any chest pair or stall that contains active stock, active listings, open jobs, uncollected deliveries, or pending quarantine records is **strictly frozen** and cannot be moved, unlinked, or reassigned.
- **Post-Commissioning Job Chest Manual Assignment**: To support players who join after initial commissioning, operators can open an administrative modal (`Assign Player Job Chest`) to link an unassigned upstairs double chest directly to a new player UUID, providing exclusive binding without requiring full bank re-commissioning.

---

## 10. Operational Limits & Acceptance Scenarios

### 10.1 Operational Limits
1. **Max Active Jobs Per Player**: At most 5 concurrent open bounties per account.
2. **Max Open Jobs System-Wide**: At most 50 open bounties per bank.
3. **Dedicated Poster Storage**: Up to 20 dedicated double chests upstairs (subject to early physical fit qualification).
4. **Sales Receipts Window**: Latest up to 20 detailed completed sale receipts retained per seller.
5. **Global Lifecycle Capacity**: Up to 1,000 unresolved sale and job lifecycle records globally.
6. **Bulk Return Manifest**: At most 1 `StockReturnRecord` per draining stall (up to 162 native slots).

### 10.2 Comprehensive Acceptance Scenarios
1. **10,000 Successive Sales on Single Template**:
   - Executes 10,000 sequential purchases against a 16-carrot restock template.
   - Verifies bounded `stall.lotIds` index (respects the existing configured active-lot limit, currently 20, without accumulating terminal IDs), bounded retained state across the measured run, exact fractional tax carry modulo 20, exactly 20 receipts retained in account snapshot, and perfect $C + J + B = 10R$ balance conservation.
2. **162-Slot Bulk Stock Return**:
   - Closes a stall holding 162 occupied buffer slots while ordinary recovery count is at 50.
   - Verifies generation of a single `StockReturnRecord` manifest, stack-by-stack withdrawal at teller, graceful handling of full player inventory, offline seller preservation, and stall release only after complete container vacancy.
3. **Free Online Transfers Across Territory**:
   - Validates payments via card UI, `/economy:pay`, `/pay`, and `!pay`.
   - Confirms sender within 2048x2048 Overworld territory succeeds; sender outside territory fails cleanly.
   - Confirms recipient online in Nether/End receives funds successfully.
   - Verifies recipient cap check strictly includes recipient's `ownHeldJobRewards`.
4. **Public Announcement Pump & Crash Tradeoff**:
   - Validates that completed sales emit styled `[Market]` messages to all online players.
   - Injects server crash immediately after the pump marks an announcement `ATTEMPTED`.
   - Verifies that upon reboot, the announcement is **never re-broadcast**, preventing repeat attempts when the published claim survives; separately report lost-world-save behavior.
5. **Receipt Byte Budget Verification**:
   - Serializes an account record containing the maximum 20 detailed receipts, fractional tax carry, and unread counters.
   - Confirms the worst-case supported account remains below 30,000 UTF-8 bytes and each receipt meets its 1,024-byte contract; no invented 3,500-byte total.
6. **Teleportation & Movement Boundary Ejection**:
   - Simulates pearl throwing, chorus fruit consumption, and direct position mutation into staff zone ($z < 14$) and upstairs ($y \ge 6$).
   - Verifies reactive 1-tick ejection to public concourse and execution-time refusal of pre-opened UI forms.

---

## 11. Full Antigravity Implementation Work Plan

### Stage 0: qualification and frozen interfaces before dependent coding

First establish current regression/source-hash baselines and isolate the existing dirty work. Prove supported/lid-clear, joined-gap-separated space for 60 stall pairs plus up to 20 owner pairs with connected approaches and real stair access; qualify teller reach, board placement and preserved furniture. Use a disposable engine/world for native joining, matching special items, movement hooks and effects. If a required capability or 80-pair fit fails, report the concrete blocker rather than silently dropping scope or expanding the building. Geometry/API qualifications precede dependent consumer work; final template packaging remains wave 5.

Freeze combined schema, ports, state machines and effective-layout interfaces first. Assign `core/engine.ts` and `core/index.ts` to the core owner early (with later integration follow-ups), not only at the final wave. Explicitly include runtime escrow/storage adapters, gameplay types/validation/HUD/recovery callers, generated layout/config/provenance/manifests and exact BP/RP block/entity/tool assets. `tests/storage/` is a proposed new suite, not an existing runner. At most four independent workers; integrate each dependency stage before consumers and return shared-file follow-ups to the same owner. Broad directory descriptions below must become exact owned paths before dispatch, excluding the immutable authoring structure and unrelated packs.

Prepare isolated ignored Node dependencies and generated test/build outputs. Pin Node20, TypeScript5.9.3, esbuild0.25.12, Minecraft server2.11.0-beta.1.26.50-stable and UI2.3.0-beta.1.26.50-stable; preserve compatibility packs' separate pins. All submissions use explicit setup-only preflight commands also in permitted argv, actual read/search/owned-write/acceptance grants and bounded command budgets. No runtime import of declaration-only SDK packages. Gemini stays High; no unrestricted grants, recursive delegation, merge/push or worker completion hook. Qualification failures are not a reason to bypass permissions. Highest complexity is native custody, schema migration and restock; UI/geometry/protection are medium, effects smaller. Codex reviews/integrates only feature code written by Antigravity.

Implementation is divided into five dependency waves, preceded by qualification stage 0 assigned entirely to Antigravity High coding workers. In accordance with project policy, Codex performs orchestration, independent review, and integration only; **zero Codex feature glue code** is permitted.

All economy paths below are relative to `server-addons/economy/`; compatibility paths remain repository-relative.

### Wave 1: Core Engine, Types, Ports & Ledger Foundation
- **Owned Paths**:
  - `src/core/types.ts`
  - `src/core/ports.ts`
  - `src/core/job_types.ts`
  - `src/core/ledger.ts`
  - `src/core/sales.ts`
  - `src/core/restock.ts`
  - `tests/core/`
- **Scope**: Implement the unified schema/types, accounting, caps, fees/tax and operation contracts in sections2–3.
- **Preflight & Acceptance**:
  - Setup preflight: `node -e "require('typescript')"`
  - Acceptance command: `node tools/core_check.mjs` from the economy package.

### Wave 2: Storage Registry, Effective Layout, Registered Buffers & Job Engine
- **Owned Paths**:
  - `src/core/storage.ts`
  - `src/core/registered_storage.ts`
  - `src/core/effective_layout.ts`
  - `src/core/job_storage.ts`
  - `src/core/job_engine.ts`
  - `src/runtime/bank_storage.ts`
  - `src/runtime/inventory.ts`
  - `tests/bank/`
  - `tests/storage/`
- **Scope**: Implement section3 custody/migration contracts and sections4–5 job/storage/restock behavior; include draft/active layout and frozen mappings.
- **Preflight & Acceptance**:
  - Setup preflight: `node -e "require('esbuild')"`
  - Acceptance command: `node tools/bank_check.mjs` plus the actual integrated core/runtime runners; add job/storage cases to existing suites.

### Wave 3: Bank Runtime, Auto-Tellers, Protection & Landclaim Bridge
- **Owned Paths**:
  - `src/runtime/bank.ts`
  - `src/runtime/platform.ts`
  - `server-addons/compatibility/vendor/landclaim/scripts/bank-bridge.js`
  - `server-addons/compatibility/vendor/landclaim/scripts/protection-manager.js`
  - `server-addons/compatibility/tests/`
- **Scope**: Implement sections7–9 automatic components, bank protection and compatibility contracts.
- **Preflight & Acceptance**:
  - Setup preflight: a bounded wrapper resolving actual compatibility fixtures/dependencies; a readiness print is insufficient
  - Acceptance command: exact argv listing existing `.test.js` and `_test.mjs` compatibility files, plus `python3 -m unittest discover -s server-addons/compatibility/tests -p test_*.py` with the pattern passed literally and repository cwd. Verify filenames before dispatch; directory discovery may omit `_test.mjs`.

### Wave 4: Player UI, Floating Labels, Three Wallboards & Gameplay Callers
- **Owned Paths**:
  - `src/gameplay/index.ts`
  - `src/gameplay/admin_ui.ts`
  - `src/gameplay/teller_ui.ts`
  - `src/gameplay/stall_ui.ts`
  - `src/gameplay/card_ui.ts`
  - `src/gameplay/chat_and_commands.ts`
  - `src/gameplay/directory_ui.ts`
  - `src/gameplay/transfer_ui.ts`
  - `src/gameplay/receipts_ui.ts`
  - `src/gameplay/restock_ui.ts`
  - `src/gameplay/storage_builder.ts`
  - `src/gameplay/boards_ui.ts`
  - `src/gameplay/job_board_ui.ts`
  - `tests/gameplay/`
- **Scope**: Implement sections3–6 and8–9 player/admin flows, menus, displays and effects with fresh gateway validation.
- **Preflight & Acceptance**:
  - Setup preflight: a bounded resolver/read smoke for installed Minecraft declaration files and actual TypeScript/esbuild dependencies; SDK declaration packages are not Node runtime modules
  - Acceptance command: `node tools/gameplay_check.mjs` from the economy package.

### Wave 5: Template Geometry, Manifest Packaging, Sale Announcements & Integration
- **Owned Paths**:
  - `tools/prepare_bank.py`
  - `tools/packaging/bank_template.py`
  - `src/gameplay/sale_notifications.ts`
  - `src/runtime/layout.ts`
  - `src/main.ts`
  - `src/core/engine.ts`
  - `tests/packaging/`
  - `economy_bp/`
  - `economy_rp/`
- **Scope**: Finish approved template edits, generated manifests, public notification pump and integrated engine/packaging qualification. Shared engine ownership begins in stage0/wave1; later edits are same-owner follow-ups.
- **Preflight & Acceptance**:
  - Setup preflight: a bounded import smoke for the repository's `bank_template`/NBT parser and standard-library hashing, with prepared module paths; no invented external `nbt` dependency
  - Acceptance command: `python3 server-addons/economy/tools/prepare_bank.py --self-test` and `node tools/check.mjs verify:dist`.

---

## 12. Verification Plan & Approval Gate

### 12.1 Automated Verification Gates
1. **TypeScript Typecheck & Unit Tests**: Full pass of `npm run typecheck` and `npm test` across economy suites, with compatibility suites invoked separately. Also run build, validate:pack, package and verify:dist; install only verified packaged runtime assets into disposable qualification worlds.
2. **Persistence Fault Injection**: Tests verifying schema migration from v1/v2 to v3, checksum validation, descriptor mismatch fail-closed behavior, interrupted multi-slot moves, and crash recovery with retained generations.
3. **Packaging Self-Test**: Execution of `python3 server-addons/economy/tools/prepare_bank.py --self-test` ensuring structure digest matching and manifest integrity.

### 12.2 Disposable Server & Manual Client QA
Upon completion of automated verification, runtime assets will be qualified in a disposable BDS world:
- Fresh structure placement and 6-stage commissioning.
- Multi-client trading, 128-item job delivery across multiple slots, and poster collection.
- Verification of 20 receipts rolling window and public advancement-style sale broadcasts across two connected clients.
- Verification that non-OP players cannot break blocks, open unauthorized chests, or enter staff areas via pearl or chorus fruit warps.
- Manual client visual QA checklist covering floating nametags, board readability, and commit-only sound/particle effects (labeled as pending until executed on physical clients).

### 12.3 Formal Approval Gate
This plan provides the complete, authoritative specification and implementation roadmap for the manual bank setup and economy expansion systems. **In accordance with project governance, no implementation code will be written until the user provides explicit sign-off on this plan and its operational limits.**
