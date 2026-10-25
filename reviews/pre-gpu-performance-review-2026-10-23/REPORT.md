# Pre-GPU performance review — October 23, 2026

The current bottlenecks are CPU work, repeated data decoding, and complete-world
enrichment. Existing evidence does not identify SQLite as the limiting engine.
Earlier optimizations delivered real improvements, but the latest additive CPU
modules are not production-integrated, and several October 23 capacity/completion
claims exceed what their benchmarks measure. GPU fleet work should wait for a
correct production baseline and a measured CPU continuation budget.

This review changes review artifacts and the handoff only. No application fixes,
seed campaign, migration, restart, GPU execution, commit or push was performed.

## Current speed and supported improvements

Live read-only requests to port 3001, existing snapshot
`cd76367cbd7a679322048d534821f3017e98c9d7f57e7569568f65183074109d`:

| Query | Observed HTTP result-cache miss | Two immediate result-cache hits |
|---|---:|---:|
| Origin 2048 | 2.920 s | 0.117–0.124 s |
| Broad recommended 8192 | 4.800 s | 0.127–0.138 s |
| Required basement + treasure bastion | 3.216 s | 0.096–0.104 s |
| Biome OR + village preference | 4.554 s | 0.125–0.126 s |
| Selective count filters | 0.227 s | 0.076–0.078 s |

All 15 requests returned HTTP 200. The selective case matched zero worlds; its
speed must not be generalized to nonempty results. This is a sequential spot
check with observed existing caches, not a controlled cold-storage experiment,
concurrency test or latency percentile. A 1.6-second synthetic component test
overlapped the beginning of the HTTP probe, so the origin sample is especially
unsuitable as a regression estimate. See [raw samples](LIVE_HTTP.json) and
[reproducible probe](probe_live_queries.py).

The following older results remain supported within their documented scope:

| Workload | Supported measurement | Qualification |
|---|---:|---|
| Personal screening, 34 native threads | ~74–76k input seeds/s alone; ~67–69k loaded | Earlier bounded replay cohorts; not measured again here; input rate, not completed worlds |
| Complete catalog record | 34.55 → 24.97 s median | Three earlier paired known-world replay trials; not a new population benchmark |
| Complete record under sustained coexistence | ~45 s/world | Earlier three replays sharing CPU with personal screening and HTTP workers |
| V3 summary derivation | 5.86 → 2.43 s | Earlier frozen-observation comparison |
| Guarded primary/reserve boards | ~3.3 → 0.146 s service; ~0.157 s HTTP | Earlier warm-file/context measurements |

Sources: [framework benchmark](../current-framework-benchmark-2026-10-22/REPORT.md),
[implemented readiness results](../pre-gpu-implementation-2026-10-22/REPORT.md),
[later audit results](../audit-implementation-2026-10-22/REPORT.md).
There is no verified new production full-record baseline after the latest
additive modules. Use ~25–26 s as the latest isolated replay evidence, not 3.73 s.

## Findings

1. **High: the new spatial summary accelerator fails on valid production data.**
   `summaries_v3_spatial.py:51` reads `extension['biomes']['nether']` immediately
   after calling `validate_extension`. The current validator explicitly requires
   `set(biomes) == {'overworld'}` (`biome_extension.py:25`). Every non-null valid
   extension therefore reaches an incompatible assumption. Both saved production
   worlds tested here failed with `KeyError: 'nether'`; the existing implementation
   returned 246 summaries per world. The candidate cannot be adopted as written.
   See [saved-world results](SAVED_OBSERVATIONS.json) and the retained
   [initial failure](saved-observations-first-failure.log).

2. **High: neither latest accelerator is wired into production.**
   `harvest_native.py:255` imports the original `evaluate_large_realms`.
   `automation.py:311` selects `summaries.summarize_v3` or the already-established
   `summaries_fast.summarize_v3`, not `summaries_v3_spatial`. The latest candidates
   have test imports only. Preserving old source hashes is necessary for existing
   policies, but additive files alone do not make production faster. Adoption needs
   explicit versioned dispatch and a new source-bound configuration/root; do not
   silently change historical policy identity.

   All six existing accelerator tests passed independently in 1.60 s. They use
   sparse synthetic observations and omit the production extension case. In this
   one sequential run, Realm was 114.28 → 55.76 ms; the summary candidate was
   258.03 → 280.31 ms. Neither is a robust throughput benchmark. Twenty fixed
   center/size evaluations across two saved worlds matched exactly for the Realm
   candidate. This is encouraging correctness evidence, not full search/budget,
   recovery or end-to-end adoption proof. See [test log](accelerator-tests.log).

3. **High: the 3.73-second “complete record” label is unsupported.**
   `fixed_work_runner.py` executes base `extract_observation_v2`, separately
   instrumented Realm work (81 centers per size), `summarize_v2`, and a temporary
   gzip/fsync bundle. It does not execute the full production harvest child:
   spawn estimation, Realm inventory, private native sweep, extra height planes,
   refinement and durable progress checkpoints; nor active-registry V3 extension,
   summaries, products, retention and snapshot publication. Speeding up its RSS
   instrumentation improves the harness. It does not demonstrate a production
   change from 25 seconds to 3.73 seconds. Its validation fraction also cannot
   close a production V3 validation materiality gate. The handoff alternately
   reports 1.10%, ~0.04%, and <0.05%; these are not interchangeable observations.

4. **High: the latest storage/GPU capacity claims are not production measurements.**
   `measure_storage_capacity.py` publishes empty observations with three 2048
   layouts using the legacy `CatalogStore.publish_snapshot` API. The live V3
   catalog has 54,615 summary rows and 109,918 memberships over 222 worlds, plus
   raw evidence, extensions, query projections and history. The reported 9,729
   bytes/world and 293 worlds/s describe the synthetic test. Its “commit latency”
   times the entire publish call, and transaction count is incremented once per
   call rather than measured from executed SQL.

   Existing full-data accounting measured 219,545,822 compressed bytes for current
   world bundles plus three projections (~0.99 MB/world in this corpus), excluding
   extensions, memberships, control DBs and history. This is a partial subtotal,
   not a fleet forecast. The verified complete test copy was ~1.27 GB including
   history. See [database follow-up](../remaining-audit-work-2026-10-23/DATABASE_FOLLOWUP.md)
   and external `minecraft-remaining-audit-20261023/CURRENT_WORLD_STORAGE.json`.

   The claimed 81.25% GPU fraction comes from a 30-seed, ~18 ms microbenchmark:
   one village attempt and two biome samples per seed, including Backend creation.
   It excludes the actual screening kernel and complete catalog/serving work.
   The resulting 5.26× Amdahl ceiling is not a measured system bound. The writer
   narrative also labels maxima 10.141/64.927 ms as p95; raw JSON p95 values are
   0.012/0.013 ms for those tiny insert tests. Preserve the measurements, correct
   their scope, and measure the real pipeline before capacity planning.

5. **Medium: website misses remain CPU/materialization-heavy.**
   The current snapshot has only 222 worlds, yet broad misses still take seconds.
   Earlier counter-only broad profiling attributed 2.258 of 4.270 s to parsing
   ~82.4 MB of JSON, versus 0.205 s for verified artifact reads and 0.131 s for
   decompression (nested counters, not additive). Later profiling also found
   substantial decoding time. Broad queries retain every world, so structure
   masks cannot remove this work. CPU scoring and result construction remain
   material after decoding. Existing board caching and selective masks helped;
   another engine alone would retain the costly representation and scorer.

   A durable typed candidate already passed extensive real-corpus parity and
   lifecycle checks but was slower in complete serving pairs; it was correctly
   rejected. Its ~206.8 MB additional data and ~66.8 s preparation are not hidden
   wins. Reusing the word “typed” or “NumPy” is insufficient: a successor must avoid
   reconstructing the same Python objects and win the complete guarded request.

## Recommended order before GPU fleet work

1. **Repair the evidence and production baseline (small–medium effort).** Trace
   the actual configured extraction-through-publication pipeline. Record fixed
   native requests, center/nested work, heights, refinement, checkpoints and all
   completion dispositions. Report isolated and coexistence costs separately.
   Require exact fixed-work outputs plus three counterbalanced complete pairs;
   report wall-budget quality differences separately. Define useful retained
   worlds/hour alongside raw inputs/s. No fresh population search is needed for
   this baseline.
2. **Qualify the CPU candidates (medium effort).** Fix the extension mismatch;
   replay saved observations with active registry, extensions, sparse/dense
   structures, negative coordinates, spawn anchors, unknowns and all sizes.
   Checkpoint/resume and policy binding must remain valid. Adopt only through
   reviewed versioned dispatch and demonstrated complete-path benefit. The Realm
   candidate is promising; its end-to-end gain remains unmeasured.
3. **Improve broad serving and CPU enrichment (medium–large effort).** Investigate
   compact immutable serving blocks consumed directly by the scorer, query-invariant
   preprocessing, exact precomputed default-profile ranking, and constructing full
   display payloads only for final winners. Preserve source verification, same-anchor
   rules, OR/unknown semantics, exact ties and pinned generations. Reprofile repeated
   checkpoint encoding/copying on the current implementation before further changes;
   earlier work already removed one duplicate encoding. Do not relax durability.
   Measure a declared latency target, restart cost, memory and concurrent misses;
   result-cache hits alone do not satisfy acceptance.
4. **Keep SQLite while measuring actual publication capacity (medium effort).**
   Benchmark full V3 bundles/projections/memberships on disposable storage, actual
   transactions, lock waits, bytes written, checkpoints, queue growth and queries
   under ingestion. Retain recovery proofs. An engine change should address a
   measured dominant stage. Existing SQL-vs-DuckDB predicate differences are
   milliseconds, while the complete API takes seconds.
5. **Use one GPU as a bounded end-to-end experiment, then consider fleet scale.**
   Measure transfer, batch size, CPU continuation, useful selection yield and durable
   publication. GPU raw placement is not biome viability or catalog completion.
   Catalog admission must preserve all public objectives, not just personal-search
   survivors. The initial contract does not yet enable proven rejection; do not
   assume a safe high-rejection funnel exists. Size intake to measured downstream
   capacity with backpressure. Promote to 2/4/8 devices only after correctness and
   useful throughput scale on the intended host.

These are review recommendations, not approval to implement a new optimization
project. The implementation plan still needs the repository's critique/approval gate.

## Independent critique and verification limits

Gemini High worker `93ab43873276` completed with process exit 0, denied actions [],
no tools, no edits and no executed tests. It assessed the supplied source excerpts
and measurement packet; Codex independently inspected source and ran the checks
above. Full response/usage is in [GEMINI_REVIEW.json](GEMINI_REVIEW.json).

Accepted its scope objections and sequencing advice. Rejected its blanket statement
that CPU optimization is unsupported: earlier paired production improvements are
documented. Also rejected numerical “<15%” attribution inferred from unlike harnesses,
“negligible GPU return” without a measured eligible fraction, and its description of
typed parity as synthetic (the prior candidate was checked across the real corpus).
Parsing was 3.623 **of** 8.432 profiled seconds in the later report, not a 3.6–8.4 s
range. Do not promote reviewer prose to measurements.

No new full-record extraction, broad regression suite, browser usability audit,
cold-disk test, concurrent-miss load test or GPU test was run. Live PIDs 8918
(personal), 9200 (catalog) and 17880 (Vite) were present at reconciliation; no worker
was active before this review, and the one review worker is terminal. Historical
benchmarks remain historical; the fresh evidence is explicitly labeled above.
