> Organized review copy, October 30, 2026. [Original source](../../catalog-next-phase-2026-10-24/DATABASE_GPU_DECISION.md). Original dates, status and limitations remain authoritative; relative links have been adjusted.

# Database and GPU decision — October 24, 2026

**Retain SQLite for control/receipts and immutable CAS for evidence. Do not migrate
or adopt the experimental bitmap/DuckDB indexes now. Continue CPU processing and
cold-serving work before catalog GPU implementation.**

## What was measured

The same frozen222-world snapshot,17983compatible8192/recommended layout rows,
19structure features with4counts/coverage flags each; dynamic registry93entries.
The query path retains original source checks, scorer, unknowns/witnesses,
per-world best-anchor selection, TopK, serialization and HTTP pagination.
Alternatives change candidate admission only; all retain SQLite control storage.
DuckDB2.0.0, NumPy2.5.3, isolated PyRoaring1.2.0; dependency versions/hashes recorded.
No project dependencies or live storage changed. The comparison used the guarded
in-process service behind the bounded HTTP server; it does not benchmark the live
two-query-process topology. B/D separately measured that topology on private roots.

| Full HTTP warm result-cache miss, first page | Existing guarded views | Dense bitmap | DuckDB typed index | DuckDB/Parquet |
|---|---:|---:|---:|---:|
| Broad |2.026s|1.981s|2.071s|1.878s|
| Mixed required/preferred variants |0.352s|0.386s|0.398s|0.382s|
| Biome alternatives |1.669s|1.772s|1.650s|1.682s|
| Selective |0.254s|0.273s|0.273s|0.281s|

All complete ordered results, unknowns, evidence and cursor pages were identical.
Mixed/selective requests did not improve. Small broad differences are not robust
wins: one HTTP trial/arm, warm OS cache, no confidence interval. Two concurrent
cache-miss queries completed in about1.2–2.1s. Result-cache hits are separate in
DATABASE_ASSESSMENT.json, not substituted for these miss timings.

**True cold process first requests failed the unchanged10s allowance in all4arms.**
After loading verified snapshot context, projection-cold first-page requests took
about4.55–6.11s; warm misses are above. No deadline/guard was weakened. The original
cold503failure and later explicit cold outcomes remain evidence. Existing query
workers preload verified snapshot context; this study also exposes additional
first-use projection/materialization cost. Investigate readiness/preloading and
native decoding/ranking before claiming cold-latency readiness.

The concurrent writer replayed validated immutable entry metadata into a separate
experimental table in the private harvest DB. Each arm committed hundreds of
idempotent records; maximum observed transaction0.078–0.086s. This is not full native
ingestion or a saturated writer-capacity test. Stage B measured actual extraction,
enrichment, retention and publication separately. No unsampled fleet capacity claim.

## Bitmap versus complete search

The code uses verified layout rows plus filtering/ranking; it is not table[16389]
in a2^30array. Compatible layout/anchor/side/mode matters. Required predicates
intersect admission sets; OR alternatives belong within one query row; preferences
remain scoring contributions. Incomplete absence remains unknown, not false.
Exact counts, coordinates, coverage and original scorer remain authoritative.
Basement/treasure variant and spawn safety cannot be certified by generic presence.

1212admission/check cases passed, including100random count/coverage cases and
222real chunks at5thresholds. Dense candidates match the reference; DuckDB/Parquet
also match on the sampled engine checks; full API parity covers every benchmark
request. Same-length index corruption rejects on reuse/restart; backup hashes exact.

Nonempty bitmap case:16437/17983layouts in the intersection. Intersection+cardinality
only,10000iterations: dense Python integer0.765μs, PyRoaring2.613μs. Per-world masks
for the selected real predicate:2442dense bytes versus5246Roaring serialized bytes,
excluding headers/source/witnesses. The earlier empty case remains recorded; it
was not used as a general performance claim. These are finite bitsets of layout
IDs, not a world-wide OR summary or universal engine ranking.

Roaring uses adaptive array/bitmap/run containers; whether it wins depends on
sparsity, runs, universe and operations. The local dense case wins its isolated
kernel but does not improve the complete service enough to adopt.
[Roaring overview](https://roaringbitmap.org/),
[portable format](https://github.com/RoaringBitmap/RoaringFormatSpec).

## Storage and operations

Shared source decode/packing/CSV preparation9.827s; combined build11.308s. Index
files:6.834MBcolumns,2.109MBDuckDB,0.944MBParquet. These contain narrow structure
admission columns plus IDs, not equivalent complete warehouses or all evidence.
Per-request index integrity checking is included in HTTP timings. No synthetic
population multiplier or new retention yield was claimed.

Four fresh SIGKILL cases verified acknowledged commit survival and uncommitted
receipt rejection in SQLite and DuckDB. SQLite online API backup and clean-checkpoint
DuckDB copy/restore passed; immutable index checksum/restore passed. Earlier writer
conflict/reader snapshot tests were reused. This is not power-loss qualification.
New derived indexes still need production generation/GC/backup lifecycle integration;
there is no measured speed benefit to justify that implementation now.

| Role/option | Decision |
|---|---|
| SQLite leases/control/idempotent receipts |Keep; no evidence engine substitution fixes the measured CPU pipeline|
| Immutable canonical evidence + guarded caches |Keep; publication-entry reuse already removes repeated work|
| Dense/columnar serving accelerator |Revisit with native decoding/scoring and full-path qualification; no present adoption|
| DuckDB/Parquet |Useful analytical/batch option; this serving prototype does not win materially|
| Roaring |Useful candidate for different sparse/clustered layouts, not automatically superior|
| Fully custom transactional engine |Not justified; new WAL, recovery, upgrades and operations would be substantial|
| PostgreSQL/RocksDB |No new bake-off; revisit for measured remote-writer or point/range requirements|

SQLite WAL permits one writer, with checkpoint/read interactions; the database file
is not a networked GPU-worker queue. Consistent active backup uses its API, not a
copy of only the main WAL database file.
[SQLite WAL](https://sqlite.org/wal.html), [online backup](https://sqlite.org/backup.html).
DuckDB embedded writing supports threads in one writer process;2.0offers Quack for
client/server multiprocess writing. Neither Quack nor a distributed deployment was
tested here. Parquet supports projection/filter pushdown, which does not remove
scorer or evidence requirements.
[DuckDB concurrency](https://duckdb.org/docs/2.0/connect/concurrency),
[Parquet](https://duckdb.org/docs/extensions/parquet).

## Which native work merits a GPU experiment?

Normal-clock native4 profiles, all native-backed Backend operations aggregated
without nested double-counting:

| Saved world | Full pipeline | Backend operation wall | Share | Infinite removal bound |
|---|---:|---:|---:|---:|
| Sparse |14.836s|1.179s|7.95%|1.086×|
| Dense |15.678s|1.339s|8.54%|1.093×|

This aggregate includes wrapper conversion/guards, not solely GPU kernels; it is
optimistic to remove all of it. Other paths such as the tiny private sweep/spawn
adapter are outside the aggregate. These2diagnostics are not a universal workload
fraction or device benchmark. The whole extraction-child stage is much larger,
but contains Python validation, encoding, checkpoint and refinement orchestration;
it cannot be called a GPU-accelerable kernel.

Initial sparse profile: bulk biome calls0.594s; structure scans0.548s; child
observation validation1.154s; canonical JSON0.758s; parent summary2.528s and
publication1.835s. Counters are inclusive and overlap. Python fsync0.065s in that
child is not its dominant cost and excludes SQLite internal syncs.

For the catalog, prioritize compiled/native summary/projection construction,
repeated validation/canonical encoding and refinement bookkeeping, plus cold-query
readiness/materialization/ranking. Preserve exact oracles, unknowns and durability.
More native sampler threads or swapping the SQL engine cannot remove that work.
Two-child extraction qualified only a modest28.44%gain; its4.907%additional personal
loss barely passes the gate, so default remains1.

If choosing a first device investigation, propose a separate bounded **personal
seed mapping/raw village-placement** parity test, where the seed-screening workload
is actually native-heavy. First measure that kernel's CPU share and exact work;
then test one device including transfers, survivor continuation and finite queues.
Compare signed seeds, placement/biome boundaries, overflow, coverage and deterministic
results against native CPU. No device implementation, host access or fleet run was
authorized/performed in this roadmap.

The pasted600Mseed/s,16V100,0.01%survivor and27.7minute scenario has no measured
support here. Its8-byte packet transfers only a seed ID. One measured sparse
catalog bundle was516203compressed/5943849JSON bytes, plus168410projection and
11164extension wire bytes;102512Overworld+435Nether observed biome points,
2533structure records and246summaries. These are stored evidence sizes, not a
proposed GPU transfer format, but demonstrate why an8-byte ID is not a ready
catalog fact packet. Real biomes require model/noise evaluation, not PRNG bits.

A hypothetical60000survivors/s×8bytes is480KB/s of IDs; the required continuation
and evidence remain. Raw scan arithmetic cannot establish elapsed catalog build,
retained quality or flexible future-search recall. TopK storage bounds do not avoid
computing features or guarantee retention for all future user queries.

Machine-readable evidence: DATABASE_ASSESSMENT.json/GPU_ASSESSMENT.json. Primary
source links and exact experiment scripts are preserved in this review directory.
