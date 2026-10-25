# Database options and GPU capacity gates — October 23

Keep the current SQLite database and saved seeds. No replacement or migration is
authorized in this batch. This follow-up separates measured local costs from
hypothetical GPU scenarios; writer capacity and target-host measurements remain open.

## Evidence that changes the decision

The [existing comparison](../../docs/catalog/DATABASE_COMPARISON.md) tested 222 worlds,
109,918 memberships and 17,983 recommended 8192-wide anchor rows. Warm broad ID
materialization took 7.56 ms in SQLite, 5.13 ms in DuckDB and 0.53 ms in NumPy mmap.
These are predicate/ID timings. Full guarded queries still spend seconds decoding
and scoring. Replacing a millisecond SQL predicate does not remove those costs.

Current storage work addresses that materialization cost through durable typed
views, retaining canonical JSON and SQLite. Codec parity passed all 54,615 rows
across 666 world/scopes. Lifecycle tests also pass. Two complete vectorized serving pairs preserved
results, but remained slower; the candidate was rejected for adoption. The third
pair stopped at the cumulative 600-second experiment cap. This is a specialized derived format, not a new database.

The verified catalog test copy contains 1,270,798,175 source bytes, including history
and control data. The current worlds' bundles plus three original JSON projections
sum to 219,545,822 bytes; that subtotal excludes extension objects and other storage.
The candidate typed envelopes/payloads add 206,767,223 referenced bytes. These sums
do not account for deduplication, live write amplification, filesystem allocation
or retention growth. Do not divide them by 222 and extrapolate fleet capacity.

Evidence is retained under
`/Users/lucasraicu/Downloads/minecraft-remaining-audit-20261023/`:
`CATALOG_COPY_RECEIPT.json`, `CURRENT_WORLD_STORAGE.json`,
`typed-codec-qualification/receipt.json`, `TYPED_SERVING_PREPARATION.json` and
`typed-store-corrected.log`. Partial and failed timing attempts are retained too.

## Concrete options

| Option | Problem it could address | Cost and decision gate |
|---|---|---|
| Fixed SQLite + immutable derived views | Current coordination plus CPU cost of decoding facts | Current choice. Require complete-path speed, integrity and recovery proof for each new view. Measure transaction wait and fsync before changing the writer. |
| Custom columnar/bitmap index alongside SQLite | Repeated feature predicates and top-candidate selection | Derive only from validated canonical data; preserve exact scorer, unknowns, hashes, generations and GC. Adopt only when full API timing improves. No custom transaction manager. |
| DuckDB/Parquet analytical store | Large scans, batch analysis and compact immutable columns | Existing local predicate experiment is encouraging, but does not prove query-service benefit. Measure complete rows/witnesses, cold startup, concurrent serving and publication cost before adopting. |
| PostgreSQL control service | Actual networked workers or independently writing services | Benchmark only once that workload exists: leases, idempotent receipts, concurrent publication, failure recovery and operations cost. No measured speed claim yet. |
| RocksDB-backed custom index/service | A demonstrated dominant point/range lookup or ingestion workload | Requires application-owned schemas, secondary indexes, snapshot publication and recovery integration. No local benchmark supports adoption today. |
| Fully custom transactional database | A requirement established engines cannot meet | No demonstrated requirement. Must justify durability, crash recovery, compaction, upgrades and operational maintenance before implementation. |

SQLite WAL has one writer and requires same-host shared memory; do not share its
database file between GPU hosts over a network filesystem. Remote GPU workers can
submit bounded batches to a coordinator without changing the database.
[SQLite WAL](https://www.sqlite.org/wal.html).

DuckDB's embedded read-write mode uses one process with multiple threads. DuckDB
2.0 also supports multiprocess writing through Quack; that service and DuckLake
were not tested here. Their availability does not establish a benefit for this
catalog. [DuckDB concurrency](https://duckdb.org/docs/2.0/connect/concurrency).

PostgreSQL provides MVCC and concurrent transaction facilities; RocksDB is an
embedded key/value library with point and range operations. These are architectural
fits to investigate, not performance measurements for this repository.
[PostgreSQL MVCC](https://www.postgresql.org/docs/current/mvcc-intro.html),
[RocksDB overview](https://github.com/facebook/rocksdb/wiki/RocksDB-Overview).

## GPU scenarios, not predictions

For a fraction `p` of fixed serial work accelerated by `g`, the compute-only bound is
`S = 1 / ((1 - p) + p/g)`. The fractions below are hypothetical, not measurements of
seed mapping or village placement. Transfer, queueing, CPU continuation and storage
costs must be included before projecting actual throughput.

| Hypothetical accelerated fraction | Stage 10× faster | Stage 100× faster | Infinite stage speed limit |
|---|---:|---:|---:|
| 50% | 1.82× | 1.98× | 2× |
| 90% | 5.26× | 9.17× | 10× |
| 99% | 9.17× | 50.25× | 100× |

The initial GPU scope is only seed mapping and raw village placement. There is no
measurement establishing which row resembles this pipeline. Eight V100s do not
establish eightfold speed, and raw seeds/sec does not establish completed useful
worlds/sec. Supplied host profiles and unresolved inventory are in
[HOST_READINESS.md](../../docs/gpu/HOST_READINESS.md).

## Remaining measurable deliveries

1. Finish fixed-work extraction/Realm tracing and identify stage wall fractions.
   Count nested spread work explicitly; equal wall budgets are not equal work.
2. On disposable storage, measure durable record bytes, control transactions per
   record, commit/fsync latency, writer wait, queue growth and queries under ingestion.
   Record acknowledged writes and recovery outcomes. Replayed worlds are benchmark
   traffic, not new discoveries.
3. Measure the same stages on one actual V100, including transfer and all CPU work.
   Express compute, writer and disk limits in the same unit: completed observations
   per second. Sustainable rate cannot exceed their minimum.
4. At 1/2/4/8 devices, measure saturation and retention growth on the actual disks.
   Choose a database experiment only when writer coordination, scan cost or storage
   is demonstrably the limiting stage. Preserve current seeds throughout research.

The present decision is to retain SQLite. Local writer capacity, full retained-byte
accounting and real-device scaling remain unmeasured; this document does not close
those acceptance gates.
