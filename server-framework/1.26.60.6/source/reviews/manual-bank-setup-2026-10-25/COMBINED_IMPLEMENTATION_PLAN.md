# Unified Implementation Plan: Manual Bank Setup, Structure Template & Complete Economy Expansion

> **2026-10-26 user approval override:** Scope includes this plan AND the Daily Crown Auction specification. Direct Codex implementation (no Gemini). Development integration may use the selected A+C+focused method measured at53.3ms p95/56ms maximum; the earlier pre-integration25/50ms block is lifted for development only. Original release performance targets, safety/recovery checks and separate live-deployment approval remain. Current confirmations and actual source/test evidence supersede historical standby/exclusion statements below.

Current scope: [review](CURRENT_IMPLEMENTATION_REVIEW.md); [20 storage columns and final optimization](PLAYER_STORAGE_COLUMNS_AND_FINAL_OPTIMIZATION.md).

## 1. Executive Summary & Combined Objective

### 1.1 Objective and Scope
Complete bank/economy, milestones 9–16, realm map and gazebo lottery scope confirmed. [ALL_SYSTEMS_RELEASE_PLAN.md](ALL_SYSTEMS_RELEASE_PLAN.md) adds milestones/lottery/map contracts and proposed tuning; it supersedes conflicting earlier fee-burn rules. Accepted Claude/Argon findings and eight product choices remain required. Significant code awaits consolidated design approval.

### 1.2 Strict Scope Boundaries & Template Target
- **Target Asset**: Modifications apply strictly to the derived template asset `server-addons/economy/generated/bank-empty.mcstructure`, packaged as `structures/economy/bank_empty.mcstructure` via `prepare_bank.py`. The authoring baseline structure and preexisting live worlds remain completely untouched.
- **No Live Remodeling**: Preexisting bank installations continue operating on their legacy geometry version via runtime layout gating (`layoutVersion` / `sourceHash` fallback). No live block patching or in-world restructuring is authorized.
- **Unrequested Features Excluded**: Tier cards, treasury redirection beyond the approved lottery allocation, bounty/job taxes, automatic chest pool assignment, and live world schema tampering remain explicitly excluded.

### 1.3 User Approval Gate
Implementation requires design approval under AGENTS.md; confirmed choices remain approved.

**All-Bedrock platform requirement (user clarification, 2026-10-25):** Target Windows PCs, Android/iOS phones and tablets, and Xbox/PlayStation/Switch consoles. All player flows must support touch, controller and keyboard/mouse through normal interaction and navigable native forms; no required chat typing, hover-only actions or device-specific gestures. Acceptance includes resource-pack rendering, readable UI, controller focus/navigation, transaction confirmation/cancellation and duplicate-input handling across representative target devices. Record untested platforms and connection-route limitations honestly; the existing mobile-test environment is not all-device certification. Phone/iPad are available for initial testing; other device/input and connection routes remain unverified. The all-systems addendum includes proposed lottery flow, not implemented code.

This plan plus ALL_SYSTEMS_RELEASE_PLAN.md override drafts. COMBINED_SCOPE_DECISIONS.md retains historical answers; the latest explicit lottery funding decision supersedes its burn-only policy. Detailed withdrawal, transfer, directory, receipt/chat, stock-migration and return contracts in [REVISED_FEATURE_SPECIFICATION.md](../five-feature-plan-2026-10-25/REVISED_FEATURE_SPECIFICATION.md) remain required subject to the combined overrides here. Antigravity owns feature implementation.

### 1.4 Accepted Argon fixes and investigations

[ARGON_ACCEPTED_FIXES_AND_INVESTIGATIONS.md](ARGON_ACCEPTED_FIXES_AND_INVESTIGATIONS.md) is required: AF1–AF4 fixes and AI5–AI7 guarded investigations, with its owners and acceptance checks. Nothing is claimed implemented.

---

## 2. Architecture, Unified Schemas & Monetary Invariant

### 2.1 Unified Persistence Model (Schema v3)
All financial mutations, accounts, stalls, listings, physical recoveries, operations, jobs, restock templates, sales, return manifests, and lottery state commit under a single durable commit boundary in `StorageManager` under **Schema v3**.

#### Shard Partitioning & Category Descriptors
Ten sharded categories commit under a unified generation:
1. `econ_acc`: Sharded player accounts, balances, fractional tax remainders, embedded 20-receipt histories.
2. `econ_stl`: Sharded stall registration, ownership, status, bounded active lot indices.
3. `econ_lot`: Sharded listing lot definitions, pricing, bundle counts, status.
4. `econ_rec`: Sharded physical item quarantine and recovery records.
5. `econ_op`: Sharded transactional journals and audit records (bounded to 1,000).
6. `econ_job`: Jobs, funded escrow liabilities, delivery custody evidence, collection records.
7. `econ_tpl`: Restock templates and explicit special-item queue references.
8. `econ_sale`: Sale lifecycles, recovery links, public announcement claims.
9. `econ_ret`: Bounded seller stock-return manifests (`StockReturnRecord`).
10. `econ_lottery`: Authoritative lottery state: active round configuration, accumulated pot $L_{\text{pot}}$, reserved prize $L_{\text{reserved}}$, ticket ledger, immutable winner claims $L_{\text{claims}}$, and winner history.

Authoritative slot, custody, and phase evidence must reside on `econ_job` (or nonprunable referenced lifecycle records), never solely in prunable `econ_op.details`. Audits cannot erase referenced custody evidence. Native container journals remain separately versioned evidence; cross-store intents and fences ensure fail-closed reconciliation without claiming atomic cross-store writes.

#### Atomic Generational Publication
Persistence commits follow a strict two-phase atomic generation sequence:
1. Category shards are serialized under `<prefix>_g<generation>_<index>`, computing UTF-8 byte lengths and checksums. Whole records are packed into shards below 30,000 UTF-8 bytes. Preflight all budgets before monetary or native effects.
2. The metadata shard `econ_meta` embeds generation number, reserve diamonds ($R$), cumulative burns ($B$), unspent job liabilities ($J$), all lottery liabilities ($L = L_{\text{pot}} + L_{\text{reserved}} + L_{\text{claims}}$), global tax split bit ($s$), shard counts, and verified `ShardDescriptor` entries with descriptor checksum.
3. `econ_meta` is written to `StoragePort` and immediately read back to verify data integrity.
4. Shards from generation $N-1$ are retained intact for active server crash recovery; shards older than $N-1$ ($\le N-2$) are pruned.

#### Pre-Migration Paired Backup & Dual v1/v2 Migration (S3)
A stopped-server paired backup is a hard offline precondition before first v3 boot:
- The target BDS server must be gracefully stopped and verified terminated before migration.
- Create an offline paired copy of full world data plus exact behavior/resource packs and configuration, recording SHA-256 digests and documenting the restore procedure.
- The $N-1$ generation retention in `StorageManager` is short crash-recovery history for active server runs, NOT a durable pre-migration backup; pre-migration backups live outside dynamic property pruning.
- Migration logic atomically handles both schema v1 $\to$ v3 and schema v2 $\to$ v3 transitions: missing burn totals (`withdrawalBurnCoins`, `marketTaxBurnCoins`), job liabilities (`jobHeldCoins`), lottery liabilities (`lotteryPotCoins`, `lotteryReservedCoins`, `lotteryClaimsCoins`), `marketTaxSplitBit`, `marketTaxRemainder`, and `recentSales` initialize safely to zero/empty without minting currency.
- Legacy invariant violation ($C \ne 10R$) fails closed, freezing mutations into read-only mode. Unsupported versions (>3) throw `CORRUPTED_DATA`. Paired rollback requires explicit operator authorization. The live test world is never modified or migrated during plan drafting.

#### Early Worst-Case BDS Persistence Benchmark (S2)
In Stage 0 before freezing schemas or dispatching dependent consumer waves, execute a concrete worst-case persistence benchmark on a dedicated BDS server:
- Measure two-phase generation commit latency (intent commit + final commit), stock journal persistence, announcement pump writes, and retained world save limitations.
- Record distributions (p50, p95, max) for: serialization time, world-property publish/read-back time (not disk-flush acknowledgement), dynamic property byte length, shard count, tick duration impact, and watchdog overhead across realistic bursts.
- Test against the maximum declared envelope: 20 detailed receipts per account, maximum registered accounts, 1,000 global unresolved lifecycles, 162 buffer slots per stall, and 54 job slots. Keep `OperationRecord.details` small references.
- Freeze declared account counts and aggregate descriptor/shard ceilings before benchmarking; include boundary-sized accounts/lifecycles and increasing population. Record host/full-tick impact separately. Budgets are targets, not measured results. Proposed engineering go/no-go budgets: total synchronous transaction (intent+final+slot journals) p95<=25ms, max<=50ms; notification work p95<=10ms; zero watchdog timeouts. If persistence fails these budgets, stop dependent coding; optimization must preserve immutable publication and undergo review.

### 2.2 Unified Monetary Invariant & Conservation Law
Every financial mutation across banking, sales, transfers, bounty escrow, and community lottery strictly preserves the universal conservation law:

$$C + J + L + B = 10 \times R$$

Where:
- $C$: The sum of all registered player accounts' `coins` (available) and `pendingCoins` (uncollected earnings).
- $J$: The authoritative sum of all unspent job liabilities currently in escrow, including active `OPEN` jobs, jobs under `DELIVERY_INTENT`, and funded `delivery-HELD` quarantine states only. Paid `collection-HELD` is already PAID and pending earnings credited to the fulfiller; it never contributes to $J$.
- $L$: The authoritative sum of ALL lottery liabilities ($L = L_{\text{pot}} + L_{\text{reserved}} + L_{\text{claims}}$: unallocated community pot, reserved closing-round prize, and unpaid winner claims).
- $B$: Cumulative permanently burned coins ($B = B_w + B_t$, all existing withdrawal burns plus cumulative actual burned market tax (existing and future)). Non-spendable backing; previously burned coins are never resurrected.
- $R$: Recorded reserve-diamond backing in the ledger ($10R$ coins equivalent backing); no new physical reserve-vault inventory is introduced.

| Financial Operation | $\Delta C$ | $\Delta J$ | $\Delta L$ | $\Delta B$ | $\Delta R$ |
|---|---:|---:|---:|---:|---:|
| **Deposit $D$ Diamonds** | $+10D$ | $0$ | $0$ | $0$ | $+D$ |
| **Withdraw $D$ Diamonds** | $-11D$ | $0$ | $+D$ | $0$ | $-D$ |
| **Market Sale (Price $P$, Tax $T$)** | $-T$ | $0$ | $+T_{\text{lottery}}$ | $+T_{\text{burn}}$ | $0$ |
| **Post Job (Reward $W$)** | $-W$ | $+W$ | $0$ | $0$ | $0$ |
| **Job Cancel / Expiry Refund** | $+W$ | $-W$ | $0$ | $0$ | $0$ |
| **Job Completion Payout** | $+W$ | $-W$ | $0$ | $0$ | $0$ |
| **Transfer $A$ Coins** | $0$ | $0$ | $0$ | $0$ | $0$ |
| **Collect Pending Earnings** | $0$ | $0$ | $0$ | $0$ | $0$ |
| **Buy Lottery Tickets ($K \times 5$)** | $-5K$ | $0$ | $+5K$ | $0$ | $0$ |
| **Lottery Prize Reservation ($Z$)** | $0$ | $0$ | $0^*$ | $0$ | $0$ |
| **Winner Claim Creation ($Z$)** | $0$ | $0$ | $0^*$ | $0$ | $0$ |
| **Lottery Claim Credit / Payout ($Z$)** | $+Z$ | $0$ | $-Z$ | $0$ | $0$ |
| **Admin Give / Take $A$** | $\pm A$ | $0$ | $0$ | $0$ | $\pm A/10$ |

*\*Note: Internal subledger reallocations within $L$ ($L_{\text{pot}} \to L_{\text{reserved}} \to L_{\text{claims}}$) do not alter the aggregate $L$ total.*

### 2.3 Per-Account Balance Cap, Headroom & Lottery Claim Protection
Reserve refund headroom with the combined account cap:

$$(\text{available} + \text{pending} + \text{ownHeldJobRewards}) \le \text{maxBalanceCoins}$$

Where `ownHeldJobRewards` sums only still-funded liabilities owned by that poster. Persist `rewardState` (`FUNDED`, `PAID`, `REFUNDED`) separately from custody phase. Collection failure after payout adds no liability and cannot restore escrow or pay twice. Cross-check cached J against authoritative FUNDED jobs and L subledger totals against authoritative round/claim records.

**Strict Headroom Enforcement**: This combined headroom inequality is enforced at job posting time and across **all incoming credit operations**:
1. Diamond deposits at tellers.
2. Market sale proceeds credited to seller pending earnings.
3. Job fulfillment rewards credited to fulfiller pending earnings.
4. Administrative coin gifts (`adminGive`).
5. **Incoming player-to-player transfers** (via card UI, `/economy:pay`, `/pay`, and `!pay`).

**Lottery Claim Protection**: Winner selection and conversion of the reserved prize to an immutable winner claim precede payout; recovery never rerolls or pays twice. If crediting a lottery prize would cause the winner's account to exceed `maxBalanceCoins`, the payout is held securely in $L_{\text{claims}}$, separate from future round funding. Cap checks are serialized, and the engine automatically retries paying out outstanding claims whenever balance headroom is restored.

If an incoming transaction would cause the recipient's total potential wealth to exceed `maxBalanceCoins`, the operation is refused before state mutation. Withdrawals deduct available coins only. For administrative deductions, `adminTake` preserves actual available-then-pending semantics (drawing available coins first, then pending) and excludes funded escrow $J$ from confiscatable funds; audit every `totalWealth` caller. Use separate `spendableTotal=available+pending`, `rankedWealth=spendableTotal+fundedOwnJobs`, and `circulatingCoins=sum(spendableTotal)` helpers. C must not include J before adding J in the invariant; adminTake must never use ranked wealth as confiscatable funds (P3).

### 2.4 Wealth Leaderboard Ranking Policy
In accordance with user confirmation 5:
- The Right Entrance Wallboard displays player rankings ordered by total wealth:
  $$\text{Total Wealth} = \text{available} + \text{pending} + \text{ownHeldJobRewards}$$
- Permanently burned coins ($B$) are strictly excluded from all player wealth calculations.
- Held job rewards are audited and included so a player's displayed wealth does not artificially plummet while funding an active bounty.
- Unpaid lottery claims ($L_{\text{claims}}$) remain displayed separately on personal status forms and are excluded from ranked wealth until credited, preserving existing ranking rules.
- The leaderboard modal explicitly breaks down a player's ranking into Available Coins, Pending Earnings, and Active Job Bounties, preventing double-counting.

---

## 3. Monetary Operations & Player Flows

Integration contracts mandatory across all operations:
- **Money & Custody Separation (B1, P3)**: Store `rewardState` (`FUNDED`, `PAID`, `REFUNDED`) independently from `custodyPhase`. Posting atomically debits available and creates the FUNDED liability. Delivery-`HELD` counts in $J$; collection-`HELD` is already `PAID` and excluded from $J$. Expiry/cancel acts only on `OPEN`/`FUNDED`, refunding 100% of escrow to available. Timeout never auto-refunds `DELIVERY_INTENT` or `delivery-HELD`. Proven delivery publishes `PAID`, pending earnings, and `COMPLETE` atomically.
- **Job Reconciliation Gateway (B1)**: Generic operator commands (`DISMISS`/`RESOLVE` in `reconcileFencedOperation`) refuse operations referencing jobs; route to typed job reconciler. Three outcomes: (1) proven full delivery settles funded reward once; (2) proven no effect restores `OPEN` only before expiresAt; if proven no effect is reconciled after expiry, atomically set EXPIRED/REFUNDED and refund once under the same locks; (3) partial/unresolved stays `HELD` with exact proven counts and slot fences (no guessed rollback or item recreation). Payment-PAID collection failure cannot revive escrow or pay twice. Gateway validates maintenance, permissions, revisions, evidence, and loaded containers without requiring nonexistent unassigned chests. Owner paths: `engine.ts`, `admin_recovery_tools.ts`, `blocked_recovery_review.ts`, docs, and restart/failure tests.
- **Native Effects & Capacity Preflight**: Reserve source/destination slots and recovery capacity before removals. Journal before/after counts, fingerprints, ownership, and request revisions. Full pickup preflights compatible stack capacity, not merely empty slots. On partial/ambiguous writes, record proven delivered count and slot fences without manufacturing physical items from JSON; keep source/destination evidence even when one side is unavailable. Full native custody proof is required before payout, not merely a checksum at one destination. Reconciliation never recreates already delivered items. Acquire all account/inventory/storage/job/slot keys in ONE lexicographically ordered lock batch for delivery AND reconciliation. All native comparison/ItemStack construction lives in runtime/inventory behind typed ports; core stays Minecraft-free and Node-testable.
- **Item Classification & Limits (B2, P3)**: Ordinary stackables qualified against `new ItemStack(typeId, 1)` via native `isStackableWith()` (zero damage, no custom name, lore, enchants, dynamic properties). Persist validated `typeId` + matching version. Recreate canonical only for qualified ordinary items. Special items require explicit verifiable predicates (`typeId`, enchantment levels, permitted durability bounds, display name); retain original ItemStacks. Shulkers, bundles, and nested containers consistently excluded across listing, job, restock. Proposed engineering MAX_JOB_STACKS32 is per full requested delivery, bounded also by min(54, qualified BASE inventory slots minus3permanentitems); avoid subtracting the permanent slots twice. Its numeric quantity bound uses the qualified max stack size. This is a design proposal, not a ninth confirmed product choice.
- **Lifetime Bounds & Partitioned Budgets (S7)**: Limits: 5 `OPEN` jobs/player, 50 `OPEN` jobs/bank, up to certified $N \le 20$ owner chests upstairs (S4). Unresolved ops (`econ_op`, max 1,000), physical recoveries (`econ_rec`), and lifecycle admission records (`econ_sale`/`econ_job`, max 1,000) are separate independent budgets. Reserve bounded repair capacity at admission so 1,000-full state never blocks reconciliation. 100 resolved job summaries retained per owner; prune only fully paid/refunded, collected, unreferenced records.
- **Access & Restock**: Territory-wide card/directory/transfers within commissioned 2048x2048 Overworld territory. Local proximity for deposits/withdrawals/stalls/collection. Listing templates own item, bundle count, price, revision, status. Special queue approval binds real stored items. Buffer return manifests (`StockReturnRecord`) move one verified native stack per claim. Unresolved money, pickup/stock entitlements and evidence are never age-pruned. Keep offline owners protected; no inactivity eviction. Owner reassignment requires no jobs, deliveries, references, holds or native stock. Retain captured-range unread acknowledgement so newer sales stay unread.

### 3.1 Diamond Withdrawal Contract (S1)
Withdrawals are executed via `withdrawDiamonds(accountId, diamondCount)`:
- **Unit Economics**: Each diamond costs 11 available coins: 10 base coins redeemed for one recorded reserve diamond plus 1 coin allocated to the community lottery pot ($L_{\text{pot}}$). This explicitly supersedes the older 1-coin burn policy.
- **Preconditions**: Requested count $D \ge 1$ and integral; available balance $\ge 11D$; reserve $R \ge D$; player inventory has free capacity for $D$ diamonds; account and bank not fenced or in maintenance.
- **Execution & Receipt**: Available debited by $11D$; $L_{\text{pot}} \mathrel{+}= D$; vault reserve $R \mathrel{-}= D$; burn unmutated ($\Delta B = 0$). Diamonds transferred via two-phase native container write. Receipt recorded: `baseCoins = 10D`, `feeCoins = D`, `totalDebited = 11D`, `diamondsRequested = D`, proven delivered count, and recovery status.
- **Partial & Ambiguous Delivery Qualification (S1)**: Financially committed withdrawal charges including fees are retained during quarantine; no automatic refund is inferred from ambiguity. For $D$ requested diamonds, $11D$ coins are charged, lottery pot $+D$ ($L_{\text{pot}} \mathrel{+}= D$) and reserve $-D$ ($R \mathrel{-}= D$) on that financial commit. Delivered, undelivered, and unknown quantities are proven separately, with no second fee on recovery. Existing BLOCKED/no-escrow incidents cannot be approved into invented stock; existing irreversible write-off requires explicit operator acknowledgement and is NOT a guarantee of full restitution.
- Any later refund or per-delivered-fee policy change needs explicit approval. Test partial 40/64, zero, thrown/unknown delivery, repeat and restart; disclose retained committed charges.
- **Teller Interface**: Dynamic slider maximum: $\min(\lfloor \text{available} / 11 \rfloor, R, \text{freeInventoryCapacity})$. Zero maximum displays unavailable state without constructing an invalid slider. Display floor(available/11) as withdrawable diamonds; coins/10 is only a labeled backing equivalent.

### 3.2 Market Sales, Fractional Carry & Integer Tax Split (P3)
Every financially committed market sale levies a 5% tax paid by the seller, preserving the buyer's full displayed bundle price. Each seller account maintains a persistent `marketTaxRemainder` integer in the range $0..19$.

#### Fractional Carry & Integer Split Algorithm
For a sale of gross price $P$:
```typescript
const taxNumerator = priceCoins + seller.marketTaxRemainder;
const taxCoins = Math.floor(taxNumerator / 20);
const newRemainder = taxNumerator % 20;
const netCoins = priceCoins - taxCoins;

// Integer 50/50 tax split via bank-wide persistent split bit s (initially 0)
const lotteryShare = Math.floor((taxCoins + bank.marketTaxSplitBit) / 2);
const nextSplitBit = (taxCoins + bank.marketTaxSplitBit) % 2;
const burnedShare = taxCoins - lotteryShare;
```
- **Monetary Update**: Buyer available debited by $P$; seller `pendingCoins` credited by `netCoins`; seller `lifetimeSalesCoins` incremented by $P$; $L_{\text{pot}} \mathrel{+}= \text{lotteryShare}$; $B_t \mathrel{+}= \text{burnedShare}$; seller `marketTaxRemainder` updated to `newRemainder`; bank `marketTaxSplitBit` updated to `nextSplitBit`. Over sequence of sales, total tax collected equals $\lfloor G / 20 \rfloor$, split exactly without fractional coin balances.
- **Gross 1 Sale Edge Case (P3)**: A sale at $P=1$ with seller remainder 19 yields `taxNumerator = 20`, `taxCoins = 1`, `newRemainder = 0`, and `netCoins = 0`. Buyer pays 1 coin, tax is split (1 coin to burn if $s=0$, or 1 to lottery if $s=1$), seller pending earnings increment by 0, the item is transferred, receipt records `gross=1, tax=1, net=0`, and public advancement announcement emits `Alex bought 1× ... from Steve for 1 coin`.
- **Idempotency**: In the event of physical delivery failure transitioning a sale to `HELD`, the financial commit and tax calculation are recorded once; subsequent recovery resolution never taxes the sale a second time.

### 3.3 Online Player Transfers
Player-to-player payments are processed exclusively through `transferCoins(senderId, recipientId, amount, requestId)`:
- **Zero Fee**: Direct transfer from sender available balance to recipient available balance; no tax or burn is levied.
- **Online Status & Territory**: Both sender and recipient must be actively connected. Sender must be located within approved 2048x2048 Overworld territory centered at bank ($|x - \text{centerX}| \le 1024, |z - \text{centerZ}| \le 1024$). Recipient may be located anywhere in any dimension.
- **Cap Protection**: Recipient account must satisfy $(\text{available} + \text{pending} + \text{ownHeldJobRewards} + \text{amount}) \le \text{maxBalanceCoins}$.
- **Replay Protection**: Issue a server-controlled token bound to sender, recipient, amount, revisions, and expiry; persist its result. Reject expired tokens even after result retention ends.
- **Interface Routes**: Supported via Economy Card modal, `/economy:pay <player> <amount>`, `/pay` alias if qualified on pinned runtime, and `!pay "<player>" <amount>` chat command.

---

## 4. Item Bounty Job Board System

### 4.1 Core Product Rules & Governance
- **Eligible Bounties**: Item delivery bounties only (no player or mob kill bounties).
- **Posting Access**: Any registered player with an assigned job chest may post item bounties (subject to certified $N \le 20$ capacity and active limits). Zero posting fee.
- **Full Bundle Fulfillment**: A single fulfiller must provide the full, exact requested quantity in a single transaction. Partial deliveries and self-fulfillment are strictly disallowed.
- **3-Day Wall-Clock Expiry**: Bounties remain open for exactly 259,200 seconds (3 days) from creation. Expired or poster-cancelled bounties refund 100% of held escrow to the poster's available balance.
- **Fulfillment Payout**: Fulfillment reward is credited to fulfiller `pendingCoins` (not immediately spendable), requiring proximity collection at a bank teller. Items are safely transferred into poster's dedicated upstairs job storage.

### 4.2 Dedicated Poster Storage Architecture (S4, P3)
- **Dedicated Double Chest**: Each poster is assigned exactly one physical native double chest (54 slots) upstairs, bound exclusively to their permanent player UUID in namespace `jobstock_<bankId>_<posterUuid>`.
- **Strict Isolation & Registry Separation (S4)**: Job storage is completely isolated from the 60 stall chests managed by `RegisteredStorage` (existing `stock_<bankId>_<unitId>` journals). `RegisteredStorage` remains strictly configured for 60 units across 20 stalls; `JobStorageRegistry` manages separate $N$ owner pairs. Different posters never share a chest.
- **Physical Capacity Proof ($N \le 20$)**: Stage 0 establishes actual certified capacity $N \le 20$ owner job pairs alongside unchanged 60 stall pairs. 77-pair survey is a heuristic lower bound, not proof 80 is impossible. 20 is the proposal ceiling; actual $N$ is derived from geometry, native chest pairing, lid clearance, and path proof. Admission and UI use actual certified $N$; any shortfall is reported for review before freezing/releasing without silently lowering expectations or expanding building shell.
- **Manual Operator Assignment**: Operators manually link upstairs double chests to player UUIDs using Storage Chest wand during bank commissioning or via post-commissioning administrative modal tools. Automatic chest creation in arbitrary containers is prohibited. Unassigned players receive an explanation.
- **Numeric Engineering Bundle Ceiling (P3)**: Open jobs promise future items without reserving stock at posting. Each bundle ceiling is set to 32 native stacks ($\le \min(54, \text{qualified base inventory capacity} - 3 \text{ permanent items})$). Verify BASE slot capacity before subtracting protected-item reservations in Stage0; always recheck actual whole-delivery capacity at fulfillment/pickup. Multiple open jobs do not reserve a combined32slot allowance; if earlier deliveries fill the chest, later fulfillment refuses JOB_STORAGE_FULL before taking items. Per-item max quantity: $32 \times \text{qualifiedMaxStack}$. Runtime full-capacity preflight enforces collectible bounds.

### 4.3 Item Request Criteria & Matching Contract (B2)
Item bounty specifications are partitioned into verifiable categories:
1. **Restart-Safe Ordinary Stackable Items**: Qualified against `new ItemStack(typeId, 1)` using native `isStackableWith()`, requiring zero durability damage, no custom display name tag, no enchantments, no custom lore, and no dynamic script properties. Persist validated `typeId` plus matching-contract version. At runtime, canonical templates are reconstructed only for qualified ordinary types, never for arbitrary opaque special items. This predicate and per-type classification require pinned-engine qualification; constructor success alone is not identity proof. Item IDs alone are not evidence of special equivalence. Fingerprint amount belongs to custody count evidence, not normalized item identity; compare identity and quantity separately.
2. **Verifiable Special Items**: Verified via explicit, observable criteria stored in job specification: `typeId`, `enchantments` array with minimum levels, permitted `damageBounds`, optional exact `nameTag`. Original ItemStacks are preserved in native custody without reconstructing NBT from JSON.
3. **Unsupported Dynamic Items & Consistent Exclusions**: Items carrying opaque, unobservable NBT properties or unregistered dynamic components fail closed at bounty creation time with `UNSUPPORTED_ITEM_CRITERIA`. Shulkers, bundles, and nested containers are consistently excluded across listing, job, and restock admission.

### 4.4 Multi-Slot Fulfillment Protocol & Two-Phase Journal (B1)
Fulfillment of bounties requiring multiple slots operates under a two-phase intent journal:
- State Machine: `OPEN` $\to$ `DELIVERY_INTENT` $\to$ `COMPLETE` or `HELD`. Terminal States: `CANCELLED`, `EXPIRED`, `COLLECTED`.
- **Validation & Locking**: Acquire lexicographical locks: `acc:<posterId>`, `acc:<fulfillerId>`, `job:<jobId>`, `jobstorage:<posterId>`. Verify job is `OPEN` and expiry $> \text{Date.now()}$. Verify fulfiller inventory possesses exact required items across slots. Verify poster chest possesses sufficient empty slots.
- **Journaling Intent**: Persist intent and slot evidence on `econ_job`: record fulfiller UUID, source inventory slot indices, target double chest slot indices, item fingerprints, reward amount. Transition job state to `DELIVERY_INTENT`.
- **Native Physical Transfer**: Transfer items from fulfiller inventory to target chest slots using Bedrock container APIs. Compute before/after checksum fingerprints for all affected chest slots.
- **Commit & Payout**: If slot fingerprints confirm exact physical custody, transition job to `COMPLETE`. Atomically debit job escrow $J \gets J - W$, credit fulfiller `pendingCoins \gets pendingCoins + W`, and clear job hold liability. If native write fails or reports ambiguity, transition job to `HELD` quarantine. Items remain secured; monetary balances remain unmutated until operator inspection.
- **Reconciliation Gateway**: Generic DISMISS/RESOLVE refuses operations referencing jobs; typed job reconciler settles proven full delivery once, returns proven no effect to `OPEN` before expiresAt or atomically EXPIRED/REFUNDED after expiry, or retains `HELD` partial custody with slot fences.

### 4.5 Poster Pickup & Recovery Protocol (B1, P3)
- **All-or-None Inventory Preflight**: When a poster accesses Job Board to collect completed deliveries, the engine inspects player inventory. The player **must possess free inventory slots for the ENTIRE completed delivery** before any items are withdrawn from chest. Partial withdrawals are never initiated intentionally.
- **Two-Phase Collection**: `COMPLETE` $\to$ `COLLECTION_INTENT` $\to$ `COLLECTED`. Upon preflight success, chest slots are transferred to player inventory.
- **Partial Native Failure Recovery**: If native Bedrock container writes encounter unexpected partial failure, unwritten items transition immediately to durable `HELD` recovery in `econ_rec` bound to poster UUID, preserving slot evidence.
- **Decoupled Entitlement**: Completed item deliveries represent immutable physical entitlements. Once a job reaches `COMPLETE`, it can never be cancelled or refunded by 3-day expiry pump. Payment-PAID collection failure cannot revive escrow $J$ or pay twice.

---

## 5. Exact-Bundle Auto-Restock & Storage Architecture

### 5.1 Upstairs Buffer Storage & Role Partitioning
Each of the 20 ground-floor stalls is backed by 3 dedicated joined double chest pairs upstairs (60 pairs total, $3 \times 54 = 162$ native slots per stall). Managed via `RegisteredStorage`, native slots are partitioned into three distinct roles:
1. `LISTING`: Native slots holding active lots currently offered for sale in the ground-floor stall.
2. `BUFFER`: Native slots holding reserve inventory assigned to specific restock templates.
3. `RECOVERY`: Dedicated slots holding quarantined items or uncollected buyer recovery stock.

Custom stall block `economy:market_stall` bypasses landclaim barrel locks; upstairs chests remain completely inaccessible directly to all non-OPs, including stall owners.

### 5.2 Exact-Bundle Auto-Restock Engine (B2)
- **Seller-Controlled Templates**: Sellers create restock templates defining item type, exact bundle quantity, price, and enabled state.
- **Multi-Pair Aggregation**: When checking stock eligibility, the restock engine aggregates unreserved matching buffer stacks across all three chest pairs (e.g. 10 carrots in pair 1 + 6 carrots in pair 2 fulfill a 16-carrot bundle). Leftovers remain in their respective buffer slots.
- **Special Item Restock Queue**: Ordinary stackables restock automatically from matching buffer stacks. For special items (enchanted books, weapons, tools, armor), **the seller must explicitly inspect and approve each individual item into that listing's restock queue**. The queue preserves exact native ItemStacks and custody evidence without reconstructing NBT from JSON. Each approval binds a specific stored item and template revision; ordinary matching cannot consume queued special items or recovery stock. Substituting an unapproved item or guessing equivalence based on type ID alone is strictly forbidden.
- **Synchronous & Asynchronous Restock**: Upon a clean sale commit, sold lot transitions to `SOLD`, and a `RESTOCK_AUTO` operation executes immediately. If sufficient buffer stock exists, items transfer to listing slot and new lot is published. If buffer stock is insufficient, template transitions to `WAITING_STOCK`, waking automatically upon owner stock deposit, clean sale, or bank startup reconciliation. Financial sales and restock operations are decoupled: restock failure can never abort or reverse a completed sale.

### 5.3 Reference-Safe Lot Retirement & Bounded Indices
- Each stall record maintains a bounded `lotIds` array containing only active listings and immediate successors (maximum 20 active lots).
- Terminal lots (`SOLD`, `DELISTED`, `FORECLOSED`) are pruned from `stall.lotIds` and live storage only after: (1) sale lifecycle in `econ_sale` and completed receipt snapshot in `econ_acc` are durably published where applicable; (2) all recovery, journal, and template references to that lot ID are cleared. Retired lot IDs are never reused.

### 5.4 Bulk Buffer Stock Returns (`StockReturnRecord`)
When an owner closes a stall or an operator initiates foreclosure:
- Stall status transitions to `DRAINING`, locking listings and new buffer deposits.
- The engine generates a single persistent `StockReturnRecord` manifest referencing all seller-owned buffer bindings (up to 162 slots), avoiding creation of up to 162 individual recovery records.
- Owner collects buffer stock through teller "Return Bank Stock" menu, withdrawing one verified native stack at a time. If owner inventory fills up, remaining buffer stock remains safely preserved in upstairs chest. Physical stall and chests are released only after all 162 slots, buyer recoveries, and pending journals are fully cleared and verified empty.

---

## 6. Private Sales History & Public Announcements

### 6.1 Private Sales History (20 Detailed Receipts)
To satisfy user confirmation 8 and resolve Fresh Review Finding 7:
- **Embedded Receipt Snapshots**: Each `AccountRecord` embeds an array `recentSales` holding latest **20 detailed completed sale receipts** for that seller.
- **Receipt Payload**: Each receipt contains `saleId`, `completionSequence`, `buyerDisplayName`, `itemDisplayName`, `bundleCount`, `grossCoins`, `taxCoins`, `netCoins`, and `timestamp`.
- **Byte Budget Compliance**: Keep only compact fields, no full lore/NBT. Bound each serialized receipt to 1,024 UTF-8 bytes using bounded IDs and presentation text (item label at most 128 characters). Verify complete account remains strictly below 30,000 UTF-8 bytes using worst-case escaped Unicode, IDs, and counters. Preflight before sales. Retain all 20 entries; transparently shorten display text rather than dropping transaction facts.
- **Aggregate Unread Tracking**: Independent of 20-entry detailed rolling window, the account maintains monotonic completion/acknowledgement sequences and unread count/gross/tax/net aggregates.
- **Claim-Before-Display Notice**: Upon player login or opening Economy Card / Teller menu, engine snapshots unread range, commits its acknowledgment to storage, and displays unread summary. If a server crash occurs during display, notice is not re-broadcast, but latest 20 detailed receipts remain browsable. Clear only the captured unread range; new sales remain unread.

### 6.2 Public Advancement-Style Sale Announcements
Completed marketplace sales trigger a public broadcast styled like an in-game advancement:

`[Market] Alex bought 16× Golden Carrot from Steve for 40 coins.`

- **Privacy Preservation**: Tax deducted, seller net earnings, and account balances are strictly omitted from public broadcast.
- **Universal Reach**: Messages delivered via `world.sendMessage()` to all online players across all dimensions and territories.
- **At-Most-Once Claim-Before-Send Pump**: When sale commits to `COMPLETE`, announcement entry is enqueued with status `PENDING`. Announcement pump transitions record from `PENDING` $\to$ `ATTEMPTED` in durable storage. Only after storage write is confirmed does pump dispatch chat message. If a crash occurs after claim is saved but before dispatch, announcement is dropped and **never retried** (accepted rare crash loss to prevent duplicate spam). Bounded pump rate: at most 1 announcement sent per tick, at most 1 notification-generation commit per tick. Hold `PENDING` when nobody is online; drain in completion order. `HELD` sales wait for proven full delivery. At-most-once assumes retained published state: property read-back is not disk-flush proof; lost world saves or manual rollback can lose the claim. Qualify on BDS. Sanitize bounded names, never interpolate commands, and make no idle notification commits.

### 6.3 Daily day counter and richest-player chat

“Day 42 has begun!” then “Alex is the richest player with 1,250 coins.” Each new Overworld day/sleep skip; replaces hourly. Required: [daily chat contract](DAILY_WEALTH_ANNOUNCEMENT.md), including ranking, scheduling, deduplication and tests.

---

## 7. Bank Protection, Zone Boundaries & Movement Reality

### 7.1 Administrative Bank Protection vs Ordinary Claims (S5, P3)
Protection statements distinguish required target policy from existing commissioning preflight and player placement checks:

| Security Domain | Ordinary Player Claim | Central Bank Administrative Claim |
|---|---|---|
| **Interaction Rights** | Owner, member, and guest permissions configured via UI flags. | **Non-OP interaction whitelist**: ONLY 5 tellers, 20 stalls, and 3 wallboards. All other block/entity interactions cancelled. |
| **Block Break / Place** | Governed by player claim membership. | **Strictly denied** for all non-OP players unconditionally. |
| **Explosions (S5)** | Block damage cancelled; entity damage optional. | **No Bank Destruction Policy**: cancel all explosion block destruction within bank bounding box regardless of source or OP attribution. Entity damage and fixtures qualified conservatively. |
| **Extraction Protection (S5)** | Chest/container protection locks non-members. | Certified 12-block extraction-free buffer around perimeter; periodic/recommission checks; fail-closed maintenance on discovered hazards. Disclose Script API gap (no universal cancellable hopper/piston transfer hook). |
| **Container Access (P3)** | Container locks match `ends_with("barrel")`. | Custom stall block `economy:market_stall` bypasses barrel lock; upstairs chests inaccessible directly to ALL non-OPs, including stall owners; ownership authorizes downstairs menu operations only. |
| **Entrance Doors (S5)** | Governed by door interaction flags. | **Automatic noninteractive public entrance doors/gates** with trusted script control (or keep entry permanently passable) so strict whitelist never traps players. |

### 7.2 Physical Boundaries & Zone Classification
The bank structure (origin local $[0, 0, 0]$, example world origin $[166, 64, 469]$; runtime derives all bounds from registered origin) is partitioned into explicit operational zones:
- **Public Concourse**: Local $z > 14$ ($z \in [16, 26]$, entrance at $z=27$, width $x \in [3, 31]$). Non-OP freely permitted.
- **Counter Boundary Plane**: Local $z = 14$ dividing lobby from teller stations.
- **Restricted Staff Quarters**: Local $z < 14$ (teller stations at $z=12$, staff chairs at $z=11$). Non-OP entry strictly forbidden.
- **Restricted Upstairs Storage**: Local $y \ge 6$ (origin.y + 6) holding 60 stall chests + up to 20 owner job chests. Non-OP entry strictly forbidden.

### 7.3 Movement Guards & Truthful Bedrock SDK Limitations
- **Absence of General Teleport Event**: The Bedrock Scripting API provides no `beforeEvents.teleport` event. The engine cannot intercept coordinates before teleportation occurs.
- **Preventive Item Interception**: Use pinned SDK's cancellable item-use and block-interaction hooks to cancel use of ender pearls, chorus fruit, and wind charges when attempted within bank boundaries.
- **SDK Gaps Disclosed**: Outside-launched pearls are not covered by inside-bank use cancellation; chorus fruit consumed outside that warps a player inside (8-block radius) cannot be intercepted before landing; Nether/End portals and `/tp` commands cannot be blocked beforehand; position sampling cannot reliably distinguish short within-lobby teleports from rapid walking.
- **Reactive 1-Tick Boundary Guard**: The runtime tracks per-player validated safe positions and dimension. If a non-OP player is detected within staff zone ($z < 14$) or upstairs storage ($y \ge 6$), boundary guard immediately egests them to verified public concourse landing. If a player teleports into bank from outside without passing through entrance doors, they are returned to last verified outside coordinate.
- **Execution-Time Modal Re-Validation**: **Every asynchronous UI modal submission** (Tellers, Boards, Stalls, Wands) verifies player real-time coordinate, zone, dimension, layout revision, and maintenance mode immediately before mutating state. Opening a form in lobby and glitching into staff vault causes submission to fail closed.

---

## 8. Template Geometry Modifications & Exact Allowlist

### 8.1 Derived Structure Pipeline
Structure modifications apply solely to derived template `bank-empty.mcstructure` via `prepare_bank.py` and `bank_template.py`. The source authoring structure remains untouched.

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

Exact removal coordinates: bench stairs $x \in \{5..7, 10..12, 22..24, 27..29\}$ and signs $x \in \{4, 8, 9, 13, 21, 25, 26, 30\}$ at $y=1, z \in \{21, 24\}$. Freestanding columns $x \in \{3, 31\}, z=19, y \in \{1..3\}$ with button/frame attachments at $x \in \{4, 30\}, y \in \{2, 3\}$. ATM signs $(4,3,15),(7,3,15)$; buttons $(4,1,15),(7,1,15)$; droppers $(4,1,14),(7,1,14),(7,2,14)$; plate $(4,2,14)$. Fill openings $(4,1,14),(4,2,14),(7,1,14),(7,2,14)$ with quartz. Preserve customer chairs individually at $(11,1,16),(15,1,17),(19,1,16),(23,1,17),(27,1,16)$ and all chair signs. Validate preimages before modifying derived assets.

### 8.3 Automatic 5-Teller Spawning & Positioning
All five bank tellers spawn automatically during bank initialization at fixed local offsets in front of preserved staff chairs:
- Local coordinates: `(11, 1, 12)`, `(15, 1, 12)`, `(19, 1, 12)`, `(23, 1, 12)`, `(27, 1, 12)`.
- World coordinates (origin $[166, 64, 469]$): `(177, 65, 481)`, `(181, 65, 481)`, `(185, 65, 481)`, `(189, 65, 481)`, `(193, 65, 481)`.
- Centering: Exact block center $[x + 0.5, y, z + 0.5]$, facing South ($+Z$) through counter bays.
- Decoupling: Teller menus provide deposits, withdrawals, pending collection, buffer returns, and directory access. Wealth rankings are decoupled from tellers.

### 8.4 Three Interactive Wallboards (S6)
All three wallboards use an interactive physical block, an adjacent floating label, and paginated forms:
1. **Left Entrance Wall ($x=2, y=2.5, z=22.5$, facing East $+X$)**:
   - *Market Listings Directory*: Displays active listings and categories. Paginated search filters by item name, seller, stall, and price. Browse-only; remote purchasing disabled.
2. **Right Entrance Wall ($x=32, y=2.5, z=22.5$, facing West $-X$)**:
   - *Wealth Leaderboard*: Displays ranked accounts based on $\text{available} + \text{pending} + \text{ownHeldJobRewards}$. Anchored on solid quartz at $x=32$.
3. **Former ATM/Tickets Wall ($z=14, x=5.5, y=2.5$, facing South $+Z$)**:
   - *Job Bounty Board*: Displays active open job count and newest postings. Interacting opens Job Board modal (Browse Open Jobs, Post Item Bounty, My Active Jobs / Cancel, Collect Completed Deliveries).

Define and register wallboard custom blocks, entities, and stable identifier bindings during Stage 0 / Wave 2 runtime setup before Wave 3/4 consumer dispatch (S6). Stage 0 native prototypes may use explicitly owned disposable fixtures to qualify click routing and readability.

### 8.5 Floating Stall Labels & Transaction Feedback
- **Floating Nametags**: Spawned above each of the 20 stalls using `economy:display`. Displays: Stall ID (1..20), Owner Name, Active Listing Count, and Status (`Active`, `Vacant`, `Sold Out`).
- **Display Lifecycle**: Stable owned tags/dedup and revision-based caches; update claim/list/reprice/delist/buy/refill. Bound sanitized text and verify mobile readability. Private per-player audio has a cooldown; particles are small and bounded. Cosmetic failures cannot reverse transactions.
- **Confirmed-Commit Feedback**: Sound events (`random.orb`, `note.harp`) and particle bursts (`minecraft:villager_happy`) trigger **exclusively upon confirmed storage state commit**. Unproven, refused, cancelled, or held transactions never trigger success feedback. Labeled as pending manual BDS client qualification.

---

## 9. Operator Setup Tools, Bootstrap Lifecycle & Commissioning

### 9.1 Bootstrap Lifecycle Order
Bank commissioning executes through a deterministic 6-stage lifecycle:
1. **Registration**: Operator defines bank ID, origin coordinate, and bounding box dimensions.
2. **Protected Setup**: Administrative bank claim is activated immediately. All non-OP interaction, breaking, and placing are blocked. Bank trading remains closed in maintenance mode.
3. **Automatic Components**: Engine automatically spawns the 5 fixed tellers and mounts the 3 wallboard entities and nametags.
4. **Manual Linking**: Operator utilizes custom wands to link the 20 ground-floor stalls and 60 upstairs chest pairs.
5. **Commissioning Validation**: Engine verifies that all 20 stalls, 60 stall chests, 5 tellers, and 3 boards are healthy, and validates cross-registry coordinate disjointness.
6. **Activation**: Draft layout is atomically published to `bedrock_econ:manual_layout_active`. Maintenance mode lifts, and public trading opens.

Each setup stage persists a revision/owned-component marker and resumes safely after interruption. Fixed tellers/boards may reconcile in protected SETUP context; incomplete drafts never open trading. Validate both chest halves and cross-registry physical identity, unintended joining, current ownership and native contents. Freeze occupied mappings. Link/assignment tools recheck operator, maintenance, expected revision and physical evidence after every await. Publish active last; retain the old active version on failure. Invalidate layout/escrow/entity caches by bank ID AND revision. Preserve owned entity lineage and legacy-bank geometry. This is not permission to remodel the current bank.

### 9.2 Operator Wands & Post-Commissioning Assignment (P3)
- **Wand Dispensing**: Dispensed to operators via administrative modal form using `container.addItem()` with `ItemLockMode.inventory`. Wands auto-clean on join, startup, and exit using exact owned item IDs (`economy:stall_linker`, `economy:storage_builder`); never remove player bankcard, book, key, or ordinary inventory (P3).
  1. *Stall Linker*: Creates or links the custom economy:market_stall (IDs1..20), validates empty destination/identity, sets facing and spawns its label.
  2. *Storage Chest Builder*: Links upstairs double chest pairs for stalls 1..60 and poster job storage, verifying clear supported placement, joined 54-slot identity, empty contents, and no existing ownership/journal claims. Creates native chest pairs at selected clear positions; custom stall creation belongs to Stall Linker.
  3. *TellerLinker*: Completely removed; tellers spawn automatically.
- **Frozen Occupied Mappings**: Any chest pair or stall containing active stock, active listings, open jobs, uncollected deliveries, or pending quarantine records is **strictly frozen** and cannot be moved, unlinked, or reassigned.
- **Post-Commissioning Job Chest Manual Assignment**: Operators can open an administrative modal (`Assign Player Job Chest`) to link an unassigned upstairs double chest directly to a new player UUID, providing exclusive binding without requiring full bank re-commissioning.

---

## 10. Operational Limits & Acceptance Scenarios

### 10.1 Operational Limits (S4, S7)
1. **Max Active Jobs Per Player**: At most 5 concurrent open bounties per account.
2. **Max Open Jobs System-Wide**: At most 50 open bounties per bank.
3. **Dedicated Poster Storage**: Up to certified $N \le 20$ dedicated double chests upstairs, determined in Stage 0.
4. **Sales Receipts Window**: Latest up to 20 detailed completed sale receipts retained per seller.
5. **Partitioned Lifecycle & Repair Budgets (S7)**: Unresolved operations (`econ_op`, max 1,000), physical recoveries (`econ_rec`), and lifecycle admission records (`econ_sale`/`econ_job`, max 1,000) are separate independent budgets. Bounded repair capacity is reserved at admission so 1,000-full state never blocks reconciliation of admitted work.
6. **Bulk Return Manifest**: At most 1 `StockReturnRecord` per draining stall (up to 162 native slots).

### 10.2 Comprehensive Acceptance Scenarios

[BANK_ECONOMY_ACCEPTANCE_CASES.md](BANK_ECONOMY_ACCEPTANCE_CASES.md) retains every required detailed case, including native recovery and byte-budget tests, with the new lottery allocation. ALL_SYSTEMS_RELEASE_PLAN.md adds lottery/milestone/map cases.

## 11. Antigravity Ownership and Dependency Plan (B3, S6)

All feature code is assigned to Gemini High workers in isolated snapshots; Codex reviews/integrates. Stages are ordered dependencies, not concurrent overlapping writers. Keep at most four workers active. Economy paths below are relative to `server-addons/economy/`; compatibility paths are repository-relative. Expand each group to exact paths and generated-output directories before dispatch.

### Stage 0 — qualification before consumer freeze

Record source hashes/regression baseline. Certify actual N<=20 job pairs alongside60stallpairs, paths/native joining, teller reach, board mounting and SDK/native matching. Record certified N in active layout metadata; no silent capacity downgrade or shell expansion. A owns Stage0 serialization prototypes in disposable paths. Freeze a concrete account/metadata/state-size envelope and benchmark protocol, then run §2.1; repeat on final v3 before release. Finalize schemas/ports/state machines and runtime board IDs/assets before consumers. Qualify player base capacity against proposed MAX_JOB_STACKS32. Prototypes use explicit disposable-world paths/assets owned by the responsible worker; no existing-bank deployment.

### Wave 1 — A: complete core schema and transaction contract

Owner A: `src/core/{engine,index,types,ports,job_types,ledger,storage,locks,sales,restock,lottery_engine,lottery_types}.ts`, `tests/core/`, `tools/{check,core_check}.mjs`, `tsconfig.core.json`. This includes FULL v3 load/save/validators and dual migration, not merely schema stubs. Keep `engine.ts` and `storage.ts` under A throughout later waves. Publish interfaces and guarded defaults first; no dependency on unimplemented Wave2 classes or Minecraft imports. Implement conservation/caps/fees/transfers and durable typed-reconcile contracts; jobs remain unavailable until their implementation qualifies. Acceptance from economy cwd: `node tools/core_check.mjs`; `node tools/check.mjs test` is the existing aggregate command, not an invented `test:core` mode.

### Wave 2 — B: storage, native adapters and early board assets

Owner B: `src/core/{registered_storage,effective_layout,job_storage,job_engine}.ts`, `src/runtime/{bank_storage,inventory,escrow,storage}.ts`, `tests/{bank,runtime}/`, `tools/{bank_check,runtime_check}.mjs`, `config/bank-layout.json`, `config/bank-storage-layout.json`. Interface changes return to A. Native canonical matching stays in runtime behind core ports. New job/storage cases are registered in existing discovered suites, not an orphan `tests/storage/` directory. Acceptance: `node tools/bank_check.mjs`, `node tools/runtime_check.mjs`, plus A's core checks after integration.

B also owns early operator-tool definitions `economy_bp/items/{stall_linker,storage_builder}.json`, their texture files and RP item atlas. B owns EARLY board definitions: proposed `economy_bp/blocks/wall_board.json`, board texture files, `economy_rp/blocks.json` and `economy_rp/textures/terrain_texture.json`; expand exact texture paths after geometry qualification. Reuse the owned `economy:display` label lineage where appropriate. Freeze identifiers/routing before Wave3/4; any later asset edits return to B. Existing display/teller entity assets are inspected and changed only if required, under explicit ownership. Board placement preserves white backing walls.

### Wave 3 — C: bank runtime, claim bridge and protection

Owner C (AF1, AI7; with B on AI5; also exact grave/Stalkers overlay hooks and tests per all-systems addendum): `src/runtime/{bank,platform,bank_protection_bridge}.ts`, `config/compatibility-lock.json`, `server-addons/compatibility/build.py`, `server-addons/compatibility/vendor/landclaim/scripts/{bank-bridge,protection-manager}.js`, `server-addons/compatibility/vendor/landclaim/tests/`, `server-addons/compatibility/tests/`. The lock is in economy/config, not a nonexistent compatibility-root path. Preserve original archive hashes; record intentional source patches and generated overlay provenance separately. Qualify automatic tellers/boards, entrance, hazard buffer and strict local authorization. Run exact existing Node `.test.js`/`_test.mjs` files (including vendor tests) through bounded wrappers; also repository cwd `python3 -m unittest discover -s server-addons/compatibility/tests -p test_*.py` with the pattern passed literally. Do not assume folder discovery finds all `.mjs` tests.

### Wave 4 — D: UI, operator recovery and feedback

Owner D (AF2–AF4, AI6; also root `SERVER_SETUP_GUIDE.md`): `src/gameplay/` and `tests/gameplay/`, `tools/gameplay_check.mjs`, `docs/{ADMIN_RECOVERY,PLAYER_GUIDE,BUILD,COMPATIBILITY,INSTALL,BANK_TEMPLATE_AND_TRANSFER,RELEASE_TEST_REPORT}.md`. Expand the full exact file list before dispatch. This explicitly includes `admin_recovery_tools.ts`, `blocked_recovery_review.ts`, `leaderboard_ui.ts`, `wealth_hud.ts`, `types.ts`, `validation.ts`, `storage_builder.ts` and all teller/card/stall/command/board/job/receipt/restock callers. Recovery actions call A's typed gateway; D cannot independently change core contracts. `portable_items.ts` also has the guarded AI6 investigation; `advancements.ts` and `vendor_milestone_bridges.ts` now implement milestones 9–16 per the all-systems addendum; preserve milestones 1–8. Preserve existing item/milestone behavior. `src/bedrock_globals.d.ts` is A inspect-only unless types require change. Acceptance: `node tools/gameplay_check.mjs`, core/bank regression checks after integration.

### Wave 5 — E: template pipeline and final qualification

Owner E: `tools/prepare_bank.py`, `tools/survey_bank_storage.py`, `tools/layout_overlay.py`, `tools/packaging/`, `src/runtime/layout.ts` (generated), `src/main.ts`, derived `generated/` outputs, exact packaging tests and BP/RP manifests. Immutable authored `economy_bp/structures/bank.mcstructure` is read-only. Do not give E blanket write ownership over B's assets. D owns later `sale_notifications.ts` integration; A owns all core follow-ups. Packaging order from economy cwd: `npm run build`, `npm run validate:pack`, `npm run package`, `npm run verify:dist`; repository cwd also `python3 server-addons/economy/tools/prepare_bank.py --self-test`. Run packaging tests via their actual entry points and install VERIFIED packaged runtime assets only in disposable qualification worlds.

Every dispatch supplies setup-only dependency preflights also in permitted argv; resolve/import actual TS/esbuild, read required SDK declarations, resolve fixtures, and import repository Python parser/tooling with prepared paths. SDK packages are declarations, not Node runtime imports. Prepare ignored dependencies/output dirs; verify real read/search/owned-write/acceptance grants. Pin Node20, TS5.9.3, esbuild0.25.12, Minecraft server2.11.0-beta.1.26.50-stable/UI2.3.0-beta.1.26.50-stable; preserve compatibility pins. No recursive delegation, unrestricted grants, merge/push or worker completion hooks. Highest complexity: custody/migration/restock; medium: protection/UI/geometry; smaller: effects.

---

## 12. Verification Plan & Approval Gate

### 12.1 Automated Verification Gates

The complete automated and disposable-client gates in [BANK_ECONOMY_ACCEPTANCE_CASES.md](BANK_ECONOMY_ACCEPTANCE_CASES.md) remain mandatory: full typecheck/tests, fault injection, declared-envelope BDS benchmark, package/verify-dist and prepare-bank self-test.

### 12.2 Disposable Server & Manual Client QA

Execute the linked multi-client, protection, commissioning and visual checks in a disposable BDS world; record actual phone/iPad results and untested device routes per ALL_SYSTEMS_RELEASE_PLAN.md.

### 12.3 Formal Approval Gate
This revision is documentation-only. Implementation remains on standby and requires explicit approval of the revised plan under AGENTS.md.
