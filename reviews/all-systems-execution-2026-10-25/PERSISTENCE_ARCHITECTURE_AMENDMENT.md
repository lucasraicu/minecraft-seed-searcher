# Persistence Architecture Amendment: Copy-On-Write (COW) Hierarchical Storage Engine

> **Status: APPROVED FOR PROTOTYPE-FIRST IMPLEMENTATION — NATIVE QUALIFICATION PENDING**
> **Notice**: The user explicitly approved this amendment and reviewed scope; see [STORAGE_AMENDMENT_APPROVAL.md](STORAGE_AMENDMENT_APPROVAL.md). Prototype implementation is authorized. Dependent financial features remain gated on native qualification; live-world remodeling and deployment are excluded. Historical product approval is recorded in [IMPLEMENTATION_APPROVAL.md](../manual-bank-setup-2026-10-25/IMPLEMENTATION_APPROVAL.md), subject to the later scope addenda.

---

## 1. Baseline Failure Truth & Measured Native Evidence

### 1.1 Measured Failure in Real Disposable BDS 1.26.52.3
The whole-ledger generational rewrite architecture approved in Stage-0 failed native qualification in clean disposable BDS 1.26.52.3. Measured progress logs recorded:

| Account Population | Measured Samples | Full Transaction p50 | Full Transaction p95 | Full Transaction Max | Target (p95 / Max) | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **16 accounts** | 5 samples | 1,325 ms | **1,376.8 ms** | 1,386 ms | **25 ms / 50 ms** | **FAIL** (55x p95 target) |
| **64 accounts** | 5 samples | 5,046 ms | **5,220.0 ms** | 5,231 ms | **25 ms / 50 ms** | **FAIL** (209x p95 target) |
| **256 accounts** | 0 samples | N/A | N/A | N/A: fixture watchdog | **25 ms / 50 ms** | **FAIL** (Watchdog timeout) |

- **256-account fixture watchdog**: Fixture setup timed out at 10,010 ms outside the transaction; an earlier quadratic version hung during intent packing.
- **Root cause**: Whole-ledger rewrite on every transaction commit. Synchronous two-commit transactions (`INTENT` and `FINAL`) serialized, hashed, and wrote all category shards twice.
- **Truthful reporting**: Prototype measurements from `PERSISTENCE_NATIVE_FINDINGS.json`, not live incidents. We never claim an unmeasured 256-account transaction percentile or unmeasured subcosts.

### 1.2 What Changes and Why
- **Transition to Copy-On-Write (COW)**: Instead of rewriting all category shards, the engine persists only dirty records, modified leaf pages, and ancestor index nodes. Unchanged subtrees are reused by reference.
- **Preservation of Approved Product Scope**: All approved business and monetary contracts remain unchanged:
  - Monetary conservation invariant: $C + J + L + B = 10R$ (Circulation $C$, Job escrow $J$, Lottery liabilities $L$, Cumulative burns $B$, Reserve diamonds $R$).
  - Current product contracts are those in [CURRENT_IMPLEMENTATION_REVIEW.md](../manual-bank-setup-2026-10-25/CURRENT_IMPLEMENTATION_REVIEW.md) and the latest lottery/teller/capacity addenda: fixed100coin nightly prize, burned5coin tickets, capped fee funding, paid tiers and free card activation. Earlier lottery tuning is superseded; storage work must not change those product decisions.
  - UI and feedback: 20 browsable sale receipts, independent unread aggregates, native item custody fencing, typed reconciliation, latest storage-full feedback, 20 stalls with 3,240 buffer slots, and restock templates.

---

## 2. Core Architecture: COW Page Tree & Publication Model

```
econ_meta (Stable Pointer: schemaVersion:3, layout:"cow_v1", gen:G, currentRootKey, previousRootKey)
  | references
  v
Master Root (CURRENT: Totals C,J,L,B,R,s, seqHWM, 10 Category Root Pointers)
  +--> Category Intermediate Index Node (Fanout = 16)
  |      +--> Immutable Leaf Page (~4 KiB payload, records)
  |      +--> Unchanged sibling leaf (reused by key)
  v
Unchanged Category Subtrees (Reused by Pointer Key)
```

### 2.1 Single Schema-v3 Migration with Layout Discriminator
- **Unified Migration**: Single logical migration from schema v1/v2 to v3. No parallel or partial migrations for lottery or jobs.
- **Layout Discriminator**: Schema v3 payloads include an explicit format discriminator: `layout: "cow_v1"`. Unknown layout values fail closed immediately.
- **Unified Ownership (Owner A)**: Core Storage, data types, ledger invariants, and transaction engine remain strictly unified under Owner A. Storage ownership is not split across categories.

### 2.2 Trusted Transaction Gateway & Immutable In-Memory Cache
- **Read-Only / Deep-Frozen Cache**: External callers cannot mutate cached state. Exposed records and nested DTOs are read-only views or frozen via `Object.freeze()`.
- **Per-Transaction Drafts**: The gateway collects dirty mutations in an isolated draft context. Only dirty records write to new leaf pages.
- **No Native JSON Reconstruction**: Native inventory custody inspects typed in-memory records directly; no domain reconstruction by parsing raw JSON during custody transitions.

---

## 3. Concrete Bounded Hierarchical Index Specifications

### 3.1 Proposed Concrete Parameter Bounds

| Parameter | Proposed Engineering Bound | Technical Rationale |
| :--- | :--- | :--- |
| **Target Page Size** | **4 KiB** (4,096 UTF-8 bytes) | Proposed byte budget only; no per-page latency has been measured. Below the application strict30,000byte guard, not a claimed universal SDK limit. |
| **Max Page Size Ceiling** | **16 KiB** (16,384 UTF-8 bytes) | Hard safety cap. Exceeding triggers defensive page splitting before commit. |
| **Node Fanout ($B$)** | **16 child pointers** | Proposed fanout; measure actual UTF-8 descriptor/key/checksum sizes and split behavior before freezing. |
| **Max Tree Depth ($D$)** | **4 levels** (Root $\to$ L1 $\to$ L2 $\to$ Leaf) | At full fanout this four-node path allows4096leaves; usable occupancy/record capacity requires actual encoded sizes, split policy and envelope proof. |
| **Category Capacity** | $\ge$ **5,120 receipts + 1,000 lifecycles** | Must prove these records fit at supported occupancy and variable record sizes; not an established capacity claim. |
| **Large Record Splitting** | Segmented chunks $\le$ **4 KiB** | Multi-slot manifests (e.g. 162-slot returns) chunk into linked segments <= 4 KiB. |

### 3.2 Master Root and Publication Pointer (`econ_meta`)
- **`econ_meta` Structure**:
  ```json
  {"schemaVersion":3,"layout":"cow_v1","generation":1042,"currentRootKey":"econ_r_1042","previousRootKey":"econ_r_1041","rootChecksum":"a1b2c3d4e5f60718"}
  ```
- **Immutable Master Root**: Contains totals $C, J, L, B, R$, historical tax split bit $s$ (not applied to newly capped fee routing), sequence counter, validated new ticket/fee burn counters, and 10 category root pointers (`econ_acc`, `econ_stl`, `econ_lot`, `econ_rec`, `econ_op`, `econ_job`, `econ_tpl`, `econ_sale`, `econ_ret`, `econ_lottery`).

### 3.3 Honest Write and Byte Accounting (No False Guarantees)
Earlier research claimed an unsupported "30 descriptors < 2KB" and "2–5 writes guarantee". We reject those claims. Real worst-case path-copy accounting requires:
1. **Path-copy rule**: For each commit, count all changed leaf pages, segmented large-record pages, every distinct copied ancestor/category root, the master root and final metadata publication. Shared paths count once per commit; both INTENT and FINAL must be included in the full transaction. Native slot journals/notification persistence are additional where applicable.
2. **No fixed write-count guarantee**: Earlier illustrative8/17–22write estimates omitted worst-case second paths, splits and segmentation. They are not acceptance bounds or a complete transaction budget. Freeze exact byte/write maxima only from the implemented encoder and supported workloads.
3. **Benchmark**: Measure full synchronous INTENT+FINAL transaction span, allocations, encoded bytes, reads/writes and tick impact at declared population and overflow pressure. No predeclared22write success assumption and no yielding between irreversible native custody effects.

---

## 4. Publication State Machine & 3-Way Ambiguity Handling

```
1. Allocate Monotonic Keys for Dirty Leaves & Index Nodes
2. Serialize & Write All New Child Pages
3. Write Immutable CURRENT Master Root Page
4. Read Back & Verify Checksums of All Written Pages
5. Publish Stable Pointer econ_meta (points to CURRENT, retains PREVIOUS)
6. Read Back econ_meta:
   +---> Readback Matches CURRENT? ----------> [COMMITTED]
   +---> Readback Confirms PREVIOUS Intact? -> [PROVEN_NOT_PUBLISHED]
   +---> Error / Timeout / Corrupted Read? --> [AMBIGUOUS] (FAIL-CLOSED)
```

### 4.1 Publication Ordering Rule
1. New leaf pages, index nodes, and master root are written and verified **FIRST**.
2. Stable publication pointer `econ_meta` is written and read back **LAST**.
3. Previous root and candidate root descriptors are preserved until read-back confirmation.

### 4.2 Three-Way Outcome Classification
- **`COMMITTED`**: `econ_meta` points to candidate CURRENT root and matches checksum upon read-back.
- **`PROVEN_NOT_PUBLISHED`**: Write failed definitively before metadata modification; read-back confirms `econ_meta` still points to PREVIOUS with valid checksum. Candidate drafts discarded.
- **`AMBIGUOUS`**: Write threw unclassified exception, read-back timed out, or returned corrupted/partial data.

### 4.3 Fail-Closed Handling for AMBIGUOUS State (Rejection of Memory Rollback)
> [!CAUTION]
> **Critical Architectural Mandate**: An ambiguous publication must **NEVER** silently restore old memory and continue processing transactions!

If publication enters `AMBIGUOUS`:
1. **Immediate Execution Fence**: Halt economic transactions and freeze affected native inventory containers.
2. **Preserve Dual Evidence**: Retain in-memory copies of both `PREVIOUS` and candidate `CURRENT` roots along with exact operation journals.
3. **Fail-Closed Gate**: Deny new mutations until typed startup recovery or operator audit scans storage, determines whether candidate root `G` or prior root `G-1` is authoritative, and reconciles native custody.
4. **No Unilateral Effects**: Never perform automatic replays, refunds, or duplicate payouts while in an ambiguous state.

---

## 5. Collision Prevention, Monotonic Allocation & Capacity Limits

### 5.1 Monotonic Unique Page Keys
- **Key Schema**: Page keys use a strictly monotonic generation and sequence counter: `econ_p_<generation>_<seq>_<hash8>`.
- **Collision Immunity**: Keys are never reused for different payloads across crashes and restarts.
- **Startup Recovery**: On startup, engine scans valid roots, reads the highest sequence number, and advances the counter past orphan pages.
- **Single-Writer Mutex**: All storage mutations flow through a single-writer serialized queue with reentrancy protection.

### 5.2 Admission Control & Capacity Limits
- Before accepting a mutation, engine checks category depth and partition budgets.
- If an index category reaches depth $D=4$ or approaches property quota, new mutations are rejected **prior** to native item custody transitions.
- A dedicated reserve margin is maintained so recovery and rollback operations always have storage capacity to commit.

---

## 6. Product-Preserving 20-Receipt Architecture Reusing `econ_sale`

```
Account Record (econ_acc): balance, unreadSaleCount, unreadTotalCoins, receiptRing: ["sal_1091", ...] (Max20IDs; actual serialized byte budget qualified)
  | resolves on demand
  v
Domain History Index (econ_sale): sal_1091: { sellerId, buyerId, lotId, price, taxPaid, timestamp, ... } (1 KiB)
```

### 6.1 Rejection of the Implausible 600-Byte Rich Reference Claim
Earlier notes suggested embedding 20 rich receipt descriptors directly inside the account shard within 600 bytes. This is physically impossible for detailed receipts containing UUIDs, timestamps, item IDs, counts, prices, and tax breakdown (500–1,000 bytes each).

### 6.2 Solution: Ring of Stable Logical IDs in Existing `econ_sale`
- **Reuse Existing Store**: All detailed sale lifecycles, item manifests, and transaction metadata reside in the existing `econ_sale` domain. **No competing eleventh financial store is added.**
- **Bounded Account Ring**: Player account in `econ_acc` stores only a compact ring buffer of at most 20 stable logical receipt IDs plus aggregate counters: `unreadSaleCount`, `unreadTotalCoins`, `receiptRing` (20 logical IDs with an explicit encoded-length budget verified by the real ID format).
- **Snapshot Resolution**: When a player opens receipt UI, the active snapshot's `econ_sale` index resolves the 20 logical IDs into detailed view models on demand.
- **Unread Tracking Intact**: Player acknowledges receipt notifications over captured ranges without modifying historical receipt records, keeping unread totals completely accurate.

---

## 7. Garbage Collection (GC): Dual-Root Reference Safety

### 7.1 Reference-Safe Mark/Sweep vs Age-Based Pruning
- **No Age-Based Deletion**: Deleting pages by age/generation is strictly prohibited; unchanged pages remain referenced by CURRENT root.
- **Dual-Root Pinning**: The GC engine always pins: (1) pages reachable from `CURRENT` root, (2) pages reachable from `PREVIOUS` root, (3) active in-flight draft pages, and (4) active background reconciliation snapshots.
- **Mark/Sweep Execution**: GC executes in bounded slices. Unreferenced pages are collected only after an epoch barrier confirms no concurrent transaction references them.
- **Protection of Unresolved Records**: Unresolved job lifecycles, pending lottery claims, and quarantine recoveries are pinned roots; never pruned by GC.

### 7.2 Orphan Reclamation
Pages from failed transactions (orphans) are tracked and swept only after publication outcome has been proven `PROVEN_NOT_PUBLISHED` or resolved through startup recovery.

---

## 8. Startup Migration, Fixture Staging & Runtime Integrity

### 8.1 Offline Server Backup & Staged Migration
- **Mandatory Backup**: Operators must capture a verified stopped-server backup of world and pack before first upgraded boot. (Bedrock scripts execute during bootstrap).
- **Staged Startup Bootstrap**: Migration loads v1/v2 shards in metered tick batches while gameplay commands remain gated. Generates initial COW index pages, master root, and `econ_meta` pointer. Gates gameplay until full tree verification succeeds.

### 8.2 Staged Fixture Generation for Qualification
- **Eliminating Watchdog Timeouts**: Fixture generation for 256 accounts, 20 stalls (3,240 buffers), 20 job owners (1,080 slots), and 1,280 lottery tickets must run in metered batches **outside** the measured benchmark transaction.
- **Watchdog Target**: zero watchdog violations during setup and execution; measure tick impact rather than claiming zero runtime cost.

### 8.3 Native Inventory Custody & Background Reconciliation
- **Snapshot-Pinned Reconciliation**: Periodic background audits pin a specific master root generation and verify that in-memory and persisted totals match.
- **Fresh Native Checks Always**: Whenever an account or transaction interacts with a physical container (bank chest, stall chest, player inventory), the system must perform fresh identity, content, and revision checks on the native container. Storage caching does not exempt the system from native custody validation.

---

## 9. Qualification Benchmark Envelope & Target Verification

### 9.1 Standardized Qualification Envelope
Must be tested against the exact engineering envelope defined in the design brief: 256 accounts, 20 merchant stalls with 3,240 buffer slots, 20 job owners with 1,080 job slots (1,000 active sale-job lifecycles), 1,280 lottery tickets (128 claims, 50 history rounds), 1,000 operation journals, 1,000 recovery records, and 20 detailed 1,024-byte sale receipts per account.

### 9.2 Measured Target Thresholds
Benchmarks execute realistic dirty bursts under synchronous two-commit (`INTENT` + `FINAL`) conditions:

| Metric | Target Limit | Measurement Condition |
| :--- | :--- | :--- |
| **Transaction p50** | $\le$ **15 ms** | Realistic multi-entity dirty burst |
| **Transaction p95** | $\le$ **25 ms** | Worst-case full two-commit dirty transaction including split/overflow/journals |
| **Transaction Max** | $\le$ **50 ms** | Peak burst commit span |
| **UI Notification Latency** | $\le$ **10 ms** | Form/chat feedback dispatch |
| **Server Watchdog Violations** | **0** | Zero watchdog triggers during setup or tests |

*Verification Principle*: Read-back verification is an integrity check, not an OS fsync guarantee. If prototype benchmarking reveals dynamic property write latencies exceed 25 ms / 50 ms under BDS 1.26.52.3, empirical evidence will be presented rather than falsifying results or diluting acceptance targets.

---

## 10. Work Breakdown, File Groups & Ownership Waves

- **Wave A: Core Storage, Types, Ledger & Gateway (Owner A)**: `server-addons/economy/src/core/storage.ts`, `types.ts`, `ledger.ts`, `engine.ts`. Implements COW page serialization, hierarchical index navigation, `econ_meta` publication state machine, dual-root GC, and Schema v3 migration.
- **Wave B: Native Container Custody & Job Engine (Owner B)**: The existing registered/effective/job-storage and native-adapter paths plus `server-addons/economy/src/core/job_engine.ts`, with test/probe output paths explicitly granted before dispatch. No independent financial persistence owner. Implements container fencing, journal validation, and job lifecycle persistence.
- **Wave D: Gameplay Receipt Readers & UI Forms (Owner D)**: Existing `server-addons/economy/src/gameplay/` receipt/teller/card/stall/request/lottery menus and tests; exact new paths frozen before dispatch. Implements on-demand receipt resolution from `econ_sale` and unread aggregate counters.
- **Wave E: Packaging & Structure Verification (Owner E)**: `server-addons/economy/tools/packaging/nbt_codec.py`, `prepare_bank.py`. Validates template packaging, strict NBT structure parity, and BDS distribution integrity.

---

## 11. Risks, Trade-offs & Next Steps

### 11.1 Identified Risks & Mitigations
1. **Dynamic Property Write Overhead**: BDS dynamic property writes are synchronous.  
   *Mitigation*: Target 4 KiB page size, limit tree depth to 4, keep dirty page sets minimal.
2. **Key Namespace Fragmentation**: Rapid generation advancement could accumulate orphan keys.  
   *Mitigation*: Dual-root GC epoch barrier and startup orphan reconciliation sweep.
3. **Bedrock Script Execution Budgets**: Deep recursive index traversals risk call-stack limits.  
   *Mitigation*: Iterative tree traversal with bounded loops.

### 11.2 Neutral Critic Assessment & Codex Resolution
Independent High critic `bcdda1d68b18` completed. Accept immutable transaction gateways, fail-closed ambiguity, GC epoch/pins and chunked bootstrap. Reject its invented native binding costs (measured64account publication~5ms for the whole publish phase), double-counted two-commit time and unsupported fixed write-count cap. Current full-scope reviewers are checking the latest fee/schedule/activation amendments separately. No performance pass is claimed.

### 11.3 Explicit Approval Gate
> [!IMPORTANT]
> **Approval recorded**: The user approved prototype-first implementation of this storage amendment and the reviewed product scope. The native correctness/performance gate must still pass before financial consumer implementation; live deployment remains separately reviewed. See STORAGE_AMENDMENT_APPROVAL.md.
