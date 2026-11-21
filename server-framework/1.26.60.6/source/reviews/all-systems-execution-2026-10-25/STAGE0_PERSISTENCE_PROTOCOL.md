# Stage 0 Persistence Qualification Protocol: Schema v3 Envelope & BDS Benchmark

## 1. Executive Summary & Qualification Mandate

Under `AGENTS.md` and `ALL_SYSTEMS_RELEASE_PLAN.md` (Stage 0: Qualification & Baseline Benchmarks), this protocol establishes the exact mathematical, structural, and performance boundaries for the Central Bank & Player Economy **Schema v3 synchronous persistence envelope**.

All implementation files produced for this milestone are fully task-scoped prototypes:
- Portable Envelope Module: `server-addons/economy/tools/qualification/persistence_envelope.mjs`
- Standalone BDS Probe Entry: `server-addons/economy/tools/bedrock/persistence_envelope_probe.js`
- Independent Node Test Suite: `server-addons/economy/tests/qualification/persistence_envelope_test.mjs`
- Bundled Standalone Probe: `reviews/all-systems-execution-2026-10-25/persistence_probe_bundle.js`

> [!IMPORTANT]
> **Native World Execution Status: PENDING Independent Coordinator Run.**
> In strict accordance with delegation boundaries, actual Bedrock Dedicated Server (BDS) runtime execution is performed independently by Codex using the isolated test harness (`harness.py`). No synthetic or fabricated native execution numbers are reported.

---

## 2. Frozen Concrete Engineering Ceiling & Byte Budget Envelope

The qualification envelope freezes concrete worst-case operational bounds across all 10 Schema v3 categories. If workloads exceed these ceilings or if descriptor lists cannot fit in the metadata shard, the engine fails closed before committing state mutations.

| Dimension / Domain | Declared Concrete Ceiling | Shard / Byte Boundary | Failure Mode |
|---|---|---|---|
| **Registered Player Accounts** | 256 accounts | Capped at 20 receipts per account; whole account record $< 30,000$ B | Rejects registration when capacity reached |
| **Account Receipts** | 20 receipts / account | Max receipt size $\le 1,024$ B; boundary targets exact $1,024$ or $1,023$ B | Prunes oldest settled receipts beyond 20 |
| **Market Stalls & Buffers** | 20 stalls | 162 buffer slots per stall (3,240 buffer slots total); record $< 30,000$ B | Rejects stall allocation or buffer placement |
| **Job Bounty Escrow & Slots** | 20 stalls $\times$ 54 job slots | Up to 1,080 job slots across 1,000 jobs; individual job records $< 30,000$ B | Rejects job creation if slot capacity exhausted |
| **Lifecycle Admissions** | 1,000 combined admissions | 1,000 sale lifecycles and 1,000 job bounty admissions | Stops new admissions before balance debit |
| **Operations Journal** | 1,000 operations | Sharded under `econ_op_g<gen>_<idx>` | Prunes reconciled generational entries $\le N-2$ |
| **Physical Item Recoveries** | 1,000 quarantine records | Sharded under `econ_rec_g<gen>_<idx>` | Blocks physical drop; halts affected operation |
| **Community Lottery Tickets** | 1,280 tickets / round | Max 5 tickets / account (256 accounts $\times$ 5); sharded under `econ_lottery` | Rejects purchase when 5-ticket cap or round full |
| **Lottery Protected Claims** | 128 claims ceiling | Immutable claims in $L_{\text{claims}}$; subledger sharded under `econ_lottery` | Fails closed; halts draw until claims serviced |
| **Lottery Settled History** | 50 rounds ceiling | Bounded historical round outcomes | Prunes fully settled, unreferenced history |
| **Individual Shard Byte Limit** | Strict $< 30,000$ UTF-8 bytes | Strict whole-record packing; records are never split | `STORAGE_ERROR`: fails before disk write |
| **Metadata Shard (`econ_meta`)** | Strict $< 30,000$ UTF-8 bytes | Embeds all category descriptors and `metaChecksum` | `STORAGE_ERROR`: fails closed if descriptors $\ge 30,000$ B |

### 2.1 Observed Dataset & Envelope Sizing (256 Account Ceiling)

Observed directly from the deterministic 256-account qualification workload:
- **Total Shards Generated**: 321 shards (320 data shards + 1 `econ_meta` metadata shard).
  - `econ_acc`: 256 shards (256 accounts $\times$ 20 boundary receipts at 1,024 bytes = 1 account per shard).
  - `econ_stl`: 20 shards (20 stalls $\times$ 162 buffer slots = 3,240 buffer slots).
  - `econ_lot`: 1 shard (40 lots).
  - `econ_job`: 12 shards (1,000 jobs containing 1,080 job slots).
  - `econ_tpl`: 1 shard (20 restock templates).
  - `econ_sale`: 7 shards (1,000 sale lifecycle records).
  - `econ_ret`: 1 shard (20 return manifests).
  - `econ_rec`: 8 shards (1,000 item recoveries).
  - `econ_op`: 10 shards (1,000 operations journal entries).
  - `econ_lottery`: 5 shards (1 active round, 1,280 tickets, 128 claims, 50 history entries).
- **Metadata Shard (`econ_meta`) Size**: exactly **24,283 bytes** (strictly $< 30,000$ bytes, with 5,716 bytes of headroom).
- **Total Data Payload Size**: **6,837,111 bytes** (~6.84 MB).
- **Total Serialized Envelope Size**: **6,861,394 bytes** (~6.86 MB).
- **Single Record Bounds**:
  - Boundary receipt: exactly 1,024 or 1,023 bytes (padded with `§b★` + ASCII filler).
  - Account record: ~20,776 bytes ($< 30,000$ bytes).
  - Stall record: ~17,400 bytes ($< 30,000$ bytes).

---

## 3. Two-Phase Generational Publication & Complete Transaction Lifecycle

Persistence strictly adheres to a data-first, metadata-last generational commit pipeline:

```mermaid
flowchart TD
    subgraph DatasetPreparation ["Outside Measured Transaction"]
        D1["Generate Intent Dataset (genIntent)"]
        D2["Generate Final Dataset (genFinal)"]
    end
    subgraph Commit1 ["Commit 1: Intent Generation"]
        C1_S["Serialize Intent Envelope (buildPersistenceEnvelope)"] --> C1_W["Publish Data Shards (econ_*_g<genIntent>_*) with Readback"]
        C1_W --> C1_M["Publish Metadata Shard (econ_meta) with Readback"]
        C1_M --> C1_V["Verify Intent Envelope (verifyPersistenceEnvelope)"]
        C1_V --> C1_J["Write Intent Journal with Readback"]
    end
    subgraph Commit2 ["Commit 2: Final Generation"]
        C2_S["Serialize Final Envelope (buildPersistenceEnvelope)"] --> C2_W["Publish Data Shards (econ_*_g<genFinal>_*) with Readback"]
        C2_W --> C2_M["Publish Metadata Shard (econ_meta) with Readback"]
        C2_M --> C2_V["Verify Final Envelope (verifyPersistenceEnvelope)"]
        C2_V --> C2_J["Write Final Journal with Readback"]
    end
    subgraph NotificationAndPruning ["Post-Commit & Tick Impact"]
        N1["Write Notification Dynamic Property with Readback"]
        N2["Prune Generations <= genFinal - 2 (Retain N-1 Intact)"]
        N3["Measure Tick Deltas & Tick Duration across Yield"]
    end
    DatasetPreparation --> Commit1
    Commit1 --> Commit2
    Commit2 --> NotificationAndPruning
```

### 3.1 Data-First, Meta-Last Atomic Publication Contract
1. **Data Shards First**: All category data shards are written and individually read back before `econ_meta` is touched.
2. **Meta Shard Last**: `econ_meta` acts as the generational commit gate. If any data shard write fails, `econ_meta` remains unchanged, pointing safely to the prior generation.
3. **Generational Retention (N-1)**: Shards from generation $N-1$ remain completely intact. Only shards $\le N-2$ are pruned after the new metadata shard is read back and verified.
4. **Fault Tolerance**: Under simulated I/O errors or readback mismatches on data shards, `econ_meta` is never updated. If `econ_meta` write fails mid-flight, ambiguous state is truthfully caught.

### 3.2 Readback vs. Durable Flush Limitation Disclosure
> [!WARNING]
> **Property Readback is NOT an OS-Level Durable Flush.**
> When `world.setDynamicProperty` is executed in the Bedrock Script API and verified via `world.getDynamicProperty`, the script engine confirms only that the value was accepted into the in-memory/LevelDB state of the host BDS process. It does **not** issue an operating system `fsync()` or provide a durable disk-commit guarantee. If the BDS host machine loses power before LevelDB flushes WAL buffers, uncommitted state may be lost. Pre-migration stopped-server paired backups remain mandatory.

---

## 4. Performance Targets & Statistical Methodology

### 4.1 Engineering Go/No-Go Targets
- **Full Synchronous Transaction** (Two Complete Ledger Commits + Readbacks + Journals + Notification):
  - $p50 \le 15\text{ ms}$
  - $p95 \le 25\text{ ms}$
  - $\text{max} \le 50\text{ ms}$ (strictly avoiding BDS 50ms tick overruns)
- **Notification Write**:
  - $p95 \le 10\text{ ms}$
- **BDS Watchdog**:
  - Zero watchdog script termination timeouts (safe execution within single-tick budget; verified upon run completion).

### 4.2 Statistical Methodology & Metric Definitions
- Scaled populations tested: 16, 64, and 256 accounts.
- Bounded warmups: 2 complete cycles prior to measurement.
- Repeated samples: 5 independent samples per population.
- Timing: End-to-end `Date.now()` measured span of the synchronous transaction (covering intent serialize/publish/readback/journal, final serialize/publish/readback/journal, and notification).
- Tick impact: Measures `system.currentTick` deltas and `Date.now()` span between yields surrounding the transaction.
- Percentile calculation: standard linear interpolation between ranks (Method R7).
- Date.now() resolution caveat: Bedrock script runtime millisecond resolution may quantize sub-millisecond phases to 0 ms.

---

## 5. Codex Integration & Execution Instructions

Codex runs the bundled probe inside a dedicated disposable BDS container using the coordinator runner (`run_native_probe.py`):

```bash
# 1. Verify bundle exists and is valid ES2020 ESM
ls -la reviews/all-systems-execution-2026-10-25/persistence_probe_bundle.js

# 2. Execute disposable BDS harness via coordinator runner
python3 reviews/all-systems-execution-2026-10-25/run_native_probe.py persistence

# 3. Inspect generated native result and [ECONOMY_RECEIPT]
cat reviews/all-systems-execution-2026-10-25/persistence_native_result.json
```

### 5.1 Verification Checklist for Integration
- [x] Portable envelope module `persistence_envelope.mjs` implemented and verified (data-first/meta-last publish, strict $<30000$ byte limits, exact 1,024-byte boundary receipts, Murmur/FNV checksum parity).
- [x] Linear $O(N)$ packing optimization implemented preserving bit-for-bit canonical JSON bytes, shard keys, descriptors, and dual checksums; fails closed on invalid non-JSON types, prototypes, toJSON, and cycles.
- [x] Node qualification test suite `persistence_envelope_test.mjs` passes all 9 tests, including bit-for-bit differential comparison against independent quadratic slow reference across seeded Unicode, random, boundary, empty, large, and exact 30000 limit cases.
- [x] Native BDS probe `persistence_envelope_probe.js` updated with distinct `[ECONOMY_PERSISTENCE_PROGRESS]` progress logs per population/sample/phase, strictly single `[ECONOMY_RECEIPT]` on run completion, and `world.afterEvents.worldLoad` lifecycle event subscription.
- [x] Standalone probe bundle `persistence_probe_bundle.js` recompiled cleanly.
- [ ] Native BDS execution: PENDING independent coordinator run.

---

## 6. Linear Packing Complexity Optimization & Measured Node Comparison

### 6.1 Quadratic Packing Bottleneck Root Cause
In initial BDS native runs (`persistence_native_result.json`), the Script API watchdog aborted execution at 10,005 ms during the measured `INTENT` commit of population 256:
```
[Watchdog] 10005 ms hang detected in 'Economy Bedrock Probe Pack'
at utf8ByteLength (probe.js:42)
```
Profiling identified quadratic accumulated chunk reprocessing in `packRecordsIntoShards`:
- For each record candidate $i \in [0, M-1]$ within a chunk, the source packer executed `JSON.stringify(currentChunk)` and character-by-character `utf8ByteLength(chunkRaw)` across the entire growing chunk.
- For large categories (1,000 jobs, 1,000 operations, 1,000 recoveries, 1,000 sales admissions, 1,280 lottery tickets), this performed $O(M^2)$ string allocations, copy operations, and UTF-8 code point inspections.
- While Node's JIT tolerated this in ~4.5 seconds, QuickJS/interpreted execution in BDS exceeded the 10,000 ms single-turn script watchdog.

### 6.2 Linear $O(N)$ Architecture & Invariants Preserved
The optimized linear packing algorithm eliminates quadratic accumulation while preserving exact canonical JSON output:
1. **Single Serialization**: Each plain JSON record is validated and serialized exactly once via `JSON.stringify(record)`.
2. **Single Byte Count**: UTF-8 byte length is calculated once per record (`recordBytes = utf8ByteLength(recordRaw)`).
3. **Linear Byte Accumulation**: In-shard candidate size is computed via exact arithmetic:
   $$\text{candidateBytes} = \text{currentChunkBytes} + 1\text{ (comma)} + \text{recordBytes}$$
4. **Single Shard Join**: Completed shard JSON strings are joined once per finished shard (`[${currentRaws.join(',')}]`).
5. **Fail-Closed Protection**: Any non-JSON types (`undefined`, functions, symbols), unsupported prototypes, custom `toJSON` overrides, or circular references fail closed immediately with descriptive `STORAGE_ERROR` exceptions.
6. **Bit-for-Bit Equivalence**: Emits identical shard keys (`${prefix}_g${gen}_${idx}`), identical raw strings, identical byte lengths, and identical dual Murmur/FNV-1a checksums.

### 6.3 Measured Node Performance Comparison

| Measurement / Test Metric | Quadratic Baseline | Linear $O(N)$ Optimized | Delta / Speedup |
|---|---|---|---|
| **Full Node Qualification Suite Duration** | 4,583 ms | 1,007 ms | **4.55x speedup (-78.0%)** |
| `Max-shard and metadata admissibility` (256 pop) | 2,225 ms | 350 ms | **6.35x speedup (-84.3%)** |
| `Strict byte budget enforcement` (256 pop) | 1,219 ms | 310 ms | **3.93x speedup (-74.6%)** |
| `Deterministic generation bit-for-bit parity` | 558 ms | 85 ms | **6.56x speedup (-84.8%)** |
| `Generational publication order and fault checks` | 367 ms | 30 ms | **12.2x speedup (-91.8%)** |
| `Record boundaries and whole-record packing` | 10 ms | 100 ms* | *Includes comprehensive differential test suite |
| **Observed 256-Account Envelope Stats** | 321 shards / 6,861,394 B | 321 shards / 6,861,394 B | **Bit-for-bit identical** |
| **Observed Metadata Shard Size** | 24,283 bytes | 24,283 bytes | **Bit-for-bit identical** |

### 6.4 Progress Logging & World Load Lifecycle Protocol
- **Distinct Progress Log**: `[ECONOMY_PERSISTENCE_PROGRESS]` emitted per population, sample, and phase start/end. Timings and shard counts survive in host BDS stdout even if an external halt occurs.
- **Single Completion Receipt**: `[ECONOMY_RECEIPT]` is emitted strictly once upon completion of all populations and checks within the probe `finally` block.
- **Financial Data Isolation**: No phase timings, progress timestamps, or diagnostic counters are written to financial accounts, stalls, lots, subledgers, or persisted dynamic properties.
- **World Load Subscription**: Probe startup binds to `world.afterEvents.worldLoad.subscribe` with fallback timeout, ensuring world chunk and runtime readiness before transaction execution.
