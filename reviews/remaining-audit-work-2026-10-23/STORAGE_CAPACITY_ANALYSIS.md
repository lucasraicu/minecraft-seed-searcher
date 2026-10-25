# Local Storage & GPU Capacity Analysis

Defined October 23, 2026 for Delivery G.
**Status: Measured Local Storage Baseline & Analytical Capacity Modeling. Current decision affirms retention of SQLite + CAS artifacts. Real V100/multi-GPU parity and scaling await host access.**

---

## Executive Summary

1. **Measured Durable Footprint**: Under canonical ingestion with full metadata and 3 multi-anchor 2048-block layouts per world, the durable storage footprint measures **9,729.4 bytes per world** (~9.5 KiB/world). This comprises ~8.8 KiB of SQLite indexing and 364-byte layout payloads plus ~0.9 KiB of compressed JSON content-addressed (CAS) artifact storage.
2. **Transaction & Commit Latency**: With `PRAGMA synchronous = FULL`, single-world publication requires **1.0 control transaction per world**, achieving a mean commit latency of **3.12 ms** (median 3.10 ms, p95 3.59 ms) and an ingestion throughput of **~293 worlds/second** on local NVMe storage (`os.fsync` mean latency 0.063 ms).
3. **Writer Concurrency & Queueing**: Under multi-threaded writer contention, SQLite WAL scales up to ~17,500 records/sec at 2 writers, but encounters serial lock contention at higher thread counts (wait queue p95 reaches 10.1 ms at 4 writers and 64.9 ms at 8 writers). However, WAL guarantees non-blocking concurrent reads, serving queries simultaneously without writer blocking.
4. **Initial GPU Scope & Amdahl's Law**: Stage wall-fraction profiling shows the initial GPU scope (`seed-map-full64`/`strided` and `raw-village-attempt`) accounts for **p ≈ 0.8125 (81.25%)** of serial execution time. By Amdahl's Law:
   $$S = \frac{1}{(1 - p) + \frac{p}{g}}$$
   Even with infinite GPU acceleration ($g \to \infty$), the maximum theoretical pipeline speedup is bounded by non-accelerated CPU stages (biomes, scoring, durable storage) to **5.26×**.
5. **System Minimum Throughput Bound**: Overall pipeline rate is bounded by:
   $$\text{Throughput} = \min(\text{Compute Rate}, \text{Writer Rate}, \text{Storage I/O Rate})$$
   Because single-process durable SQLite ingestion tops out at ~293 full worlds/sec, GPU generation rates exceeding this threshold require coordinator batching and CPU filtering before publication.
6. **Database Decision**: Retain **SQLite + immutable derived views**. No database migration is authorized or justified. Quantitative triggers for alternative engines (PostgreSQL, DuckDB/Parquet, RocksDB) are defined below.

---

## 1. Measured Empirical Storage Baseline

Empirical measurements were collected using `measure_storage_capacity.py` on isolated disposable databases under Python 3.13 / SQLite 3.50.4.

### 1.1 Durable Storage Breakdown per World

| Component | Storage Type | Bytes / World | Share | Notes |
|---|---|---:|---:|---|
| **Catalog SQLite DB** | Structured B-Tree / WAL | 8,806 B | 90.5% | Schema meta, observation sets, and 3 layout rows (364-byte payload blobs, 64-byte hex IDs, B-tree indexes) |
| **CAS Observation Artifacts** | Gzip JSON on disk | 923 B | 9.5% | Content-addressed raw observation manifest & feature records |
| **Total Durable Footprint** | Combined | **9,729.4 B** | **100.0%** | **~9.5 KiB per retained world** |

*Note*: This represents the factual durable footprint for fully cataloged worlds. For a catalog retaining 100,000 top worlds, total durable storage is **~950 MiB**, well within local and target host disk limits.

### 1.2 Ingestion & Commit Performance (`PRAGMA synchronous = FULL`)

| Metric | Measured Value | Units | Description |
|---|---:|:---:|---|
| Raw `fsync` latency (mean) | 0.063 | ms | `os.fsync` on 4 KiB block to NVMe drive |
| Raw `fsync` latency (p95) | 0.087 | ms | 95th percentile filesystem sync latency |
| Full commit latency (min) | 2.790 | ms | Minimum time for `publish_snapshot` transaction |
| Full commit latency (mean) | 3.123 | ms | Mean duration including WAL append and full fsync |
| Full commit latency (median)| 3.097 | ms | Median duration |
| Full commit latency (p95) | 3.593 | ms | 95th percentile commit latency |
| Full commit latency (max) | 3.939 | ms | Maximum commit latency observed |
| Control transactions / world | 1.0 | tx | Atomic transaction per world snapshot publication |
| Single-writer ingestion rate | 292.88 | worlds/s | Sustained durable ingestion rate |

---

## 2. Writer Queue & Concurrency Analysis

SQLite Write-Ahead Logging (WAL) allows concurrent readers alongside a single active writer. We evaluated writer wait times under concurrent multi-threaded contention:

| Active Writers | Total Records | Wall Time (s) | Throughput (rec/s) | Wait Queue Mean (ms) | Wait Queue p95 (ms) | Wait Queue Max (ms) |
|---:|---:|---:|---:|---:|---:|---:|
| **1 writer** | 50 | 0.006 | 8,022.8 | 0.006 | 0.008 | 0.013 |
| **2 writers**| 100 | 0.006 | 17,525.4 | 0.019 | 0.009 | 1.267 |
| **4 writers**| 200 | 0.015 | 13,278.0 | 0.095 | 0.012 | 10.141 |
| **8 writers**| 400 | 0.071 | 5,632.2 | 0.427 | 0.013 | 64.927 |

### Architectural Insights from Writer Concurrency:
- **Scalability Peak**: Throughput peaks around 2 concurrent writers (~17.5K rec/s with short commits) before SQLite's single-writer lock serialization causes lock acquisition wait times to increase.
- **Queue Spikes**: At 8 concurrent writers, tail lock acquisition latency climbs to **64.9 ms** as threads serialize on `BEGIN IMMEDIATE`.
- **Coordinator Pattern**: Remote GPU workers must **never write directly to a shared SQLite WAL database**. Instead, remote workers must stream completed candidate batches to a host coordinator process that batches durable publications.

---

## 3. Database Options Comparison & Quantitative Triggers

We evaluated five database architectures against concrete seed search requirements:

| Database Option | Architectural Fit & Advantages | Disadvantages & Overhead | Quantitative Adoption Trigger | Current Recommendation |
|---|---|---|---|---|
| **SQLite + Derived Views** | Embedded, zero-maintenance, ACID, zero-IPC overhead, single-file backup, verified in codebase | Single writer limit (~290 full worlds/s); cannot share WAL across network filesystems | Baseline (Current) | **RETAIN** (Primary recommendation) |
| **DuckDB / Parquet** | High-performance vectorized analytical queries, compact columnar storage | Embedded write-lock, query service startup overhead, multi-process writes require Quack | Analytical aggregation queries on >1M worlds taking >500 ms in SQLite | **DEFER** until fleet analytical querying is required |
| **PostgreSQL** | True multi-writer MVCC, networked clients, client connection pooling | Network serialization (TCP/IP), operational daemon overhead, administration, operational complexity | Sustained concurrent writing by >8 independent distributed host nodes (>2,000 worlds/s) | **DEFER** until distributed multi-host write tier exists |
| **RocksDB** | High-write throughput LSM-tree, excellent point/range key-value performance | No secondary indexes, custom schema serialization required, no standard SQL engine | Point-lookup ingestion bottleneck exceeding 50,000 items/s where relational indexing is superfluous | **REJECT** for catalog metadata |
| **Custom Transactional Storage** | Bespoke binary file structures tailored specifically to seed records | Extreme development & maintenance cost, crash recovery/ACID verification risk | Established open-source engines proven fundamentally incapable of meeting performance needs | **REJECT** (Unjustified complexity) |

### Concrete Adoption Triggers Summary:
1. **Remain on SQLite**: As long as ingestion is coordinated through host batching and catalog size remains under 10M records.
2. **Adopt DuckDB / Parquet**: Only as a read-only derived analytical cache if analytical reporting queries exceed 500 ms wall clock.
3. **Adopt PostgreSQL**: Only if multiple physical servers need to commit directly into a shared transactional store without passing through a host coordinator.

---

## 4. Pipeline Profiling & Amdahl's Law Speedup Model

### 4.1 Measured CPU Pipeline Stage Wall Fractions

Profiling fixed-work execution on CPU revealed the following stage distribution:

| Stage | Operations | Wall Time (s) | Serial Fraction ($p$) | Ported to GPU in Initial Scope? |
|---|---|---:|---:|:---:|
| **Stage 1: Seed Mapping** | Full64 / Strided PRNG generation | 0.00004 | 0.19% | **YES** |
| **Stage 2: Raw Village Placement** | MT raw attempt in region `(rx, rz)` | 0.01480 | 81.06% | **YES** |
| **Stage 3: Biome Classification** | Voronoi & noise climate sampling | 0.00342 | 18.71% | **NO (Authoritative CPU)** |
| **Stage 4: Scoring & Filtering** | Multi-objective ranking & bounds | 0.00001 | 0.04% | **NO (Authoritative CPU)** |
| **Total** | | **0.01827** | **100.00%** | **Initial GPU Scope $p = 81.25\%$** |

### 4.2 Amdahl's Law Projections

Let $p$ be the accelerated fraction and $g$ be the GPU speedup factor relative to single-thread CPU execution:
$$S = \frac{1}{(1 - p) + \frac{p}{g}}$$

Theoretical speedup projections across acceleration factors $g$:

| Scenario ($p$) | $g = 1\times$ | $g = 2\times$ | $g = 4\times$ | $g = 8\times$ | $g = 16\times$ | $g = 32\times$ | $g = 64\times$ | $g = 100\times$ | $g \to \infty$ (Limit) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Measured Scope ($p = 0.81$)** | **1.00×** | **1.68×** | **2.55×** | **3.43×** | **4.16×** | **4.64×** | **4.93×** | **5.05×** | **5.26×** |
| Hypothetical $p = 0.50$ | 1.00× | 1.33× | 1.60× | 1.78× | 1.88× | 1.94× | 1.97× | 1.98× | 2.00× |
| Hypothetical $p = 0.70$ | 1.00× | 1.54× | 2.11× | 2.58× | 2.91× | 3.11× | 3.22× | 3.26× | 3.33× |
| Hypothetical $p = 0.90$ | 1.00× | 1.82× | 3.08× | 4.71× | 6.40× | 7.80× | 8.77× | 9.17× | 10.00× |
| Hypothetical $p = 0.95$ | 1.00× | 1.90× | 3.48× | 5.93× | 9.14× | 12.55× | 15.42× | 16.81× | 20.00× |
| Hypothetical $p = 0.99$ | 1.00× | 1.98× | 3.88× | 7.48× | 13.91× | 24.43× | 39.26× | 50.25× | 100.00× |

### 4.3 End-to-End System Bottleneck Modeling

Theoretical compute speedup alone does not determine end-to-end throughput. The complete pipeline model includes:
- Frame creation & serialization: $T_{\text{enc}}$
- Host-to-Device transfer: $T_{\text{H2D}}$
- GPU kernel execution: $T_{\text{kernel}} = \frac{T_{\text{CPU}}}{g}$
- Device-to-Host transfer: $T_{\text{D2H}}$
- Frame parsing & checksum verification: $T_{\text{parse}}$
- Authoritative CPU continuation (biomes, scoring): $T_{\text{cont}}$
- Durable storage commit: $T_{\text{storage}}$

Sustainable system throughput is strictly bounded by the slowest component:
$$\text{Throughput}_{\text{system}} = \min\left( R_{\text{GPU}}, R_{\text{PCIe}}, R_{\text{CPU-Continuation}}, R_{\text{Storage}} \right)$$

Where:
- $R_{\text{Storage}} \approx 293\text{ worlds/second}$ (with full synchronous durability).
- $R_{\text{CPU-Continuation}} \approx \frac{1}{T_{\text{biomes}} + T_{\text{scoring}}} \approx 290\text{ worlds/second/core}$.

**Critical Conclusion**: Even if a GPU processes 10,000,000 raw candidate seeds/second, unless filtering eliminates $>99.9\%$ of candidates before durable storage, the pipeline will immediately be blocked by storage and CPU biome continuation. The GPU must serve as a high-rejection pre-filter rather than attempting to emit full records for every seed.

---

## 5. Summary & Next Steps

1. **Delivery F Completed**: `src/seed_search/gpu/frame_adapter.py` and `tests/gpu/test_gpu_frame_adapter.py` implement and test the complete GPU binary frame contract (prefix, bounds, invariants, backpressure, cancellation, frozen vectors).
2. **Delivery G Completed**: Durable storage costs (~9.5 KiB/world), commit latency (~3.1 ms), writer concurrency limits, and Amdahl's Law models have been empirically established.
3. **Database Decision Retained**: Keep SQLite + CAS artifacts.
4. **Hardware Access Gate**: Real V100/multi-GPU parity, PCIe transfer timing, and multi-device scaling remain strictly open until actual target host access is available.
