# CPU performance steps 1–3 — completed October 23, 2026

User approved steps 1–3 and the concrete plan; Step 4 remains excluded. The
additional Step 1 allocation was explicitly approved (600 → 750 seconds), with
all earlier attempts retained. No database replacement, migration, GPU execution,
new discovery campaign or frontend changes are part of this delivery.

## Full production baseline and CPU changes

The benchmark executes the actual configured native child, spawn estimation,
base extraction, native inventory/sweep/height planes, larger Realm search,
refinement, acknowledged checkpoints, registry extension, V3 summaries, retention
and durable publication into fresh private roots. Two already-known worlds,
chosen from an eight-world saved cohort, have 2,533 and 2,628 structure points.
No new seeds were searched. Native libraries, runtime, source, registry, options,
calibration and work manifests are identity-bound.

Step 1: 12/12 full A/A replays reproduced all outputs exactly. Ordered native
calls, center evaluations and pair/triangle predicates are checked against the
recorded workload; replay still calls the real native functions. Clock proxies
preserve original budget/completion decisions while elapsed timing remains real.
The old verbose trace and a verified compact conversion are both retained.
Traced A/A medians were 32.25 / 34.31 seconds; untraced diagnostic records were
28.07 / 29.12 seconds. The partial earlier V2 benchmark is not the complete record.

Step 2: fixed the valid Overworld-only extension crash in the spatial summary
implementation and added explicit source/configuration/calibration-bound CPU
accelerator dispatch. New V3 configurations select the qualified implementation;
existing roots retain their historical pins. Parent and extraction child both
reject incorrect pins. Frozen policy, summary oracle, extraction and retention
sources retain their original bytes and meanings.

| Full fixed-work record | Before median | After median | Less elapsed time |
| --- | ---: | ---: | ---: |
| Sparse saved world | 30.93 s | 26.07 s | 15.7% |
| Dense saved world | 33.06 s | 27.71 s | 16.2% |

Three counterbalanced pairs per world (12 records total) preserved every
observation ID, raw bundle, full summary/membership manifest and completion flag.
The new policy revision is the sole allowed manifest difference and is checked
independently against each configuration. Eight-world component qualification
also reproduced 1,968 full V3 summary rows and complete bounded 81-center searches
for each larger size. Untraced candidate diagnostics were 21.43 / 22.51 seconds;
these are not substituted for the paired finite-work comparison or a quality claim
under wall-limited searches.

The benchmark binds a fresh private configuration to the current dirty native
adapter. The old live workspace has an older adapter pin; it was not relabeled or
repinned. Publication timings concern fresh single-world roots, not incremental
publication into the 222-world live catalog or database capacity.

## Serving

Three complete counterbalanced direct-service and actual two-worker HTTP pairs
use the verified 222-world immutable catalog. Each miss explicitly empties only
result caches; warm projection caches remain. Full ordered rows, witnesses,
pending counts, request digests, verified cursor payloads and all 72 primary/reserve
product views match the frozen oracle. Cursor expiry alone is observational;
snapshot/policy/request/product/view/page-size bindings are independently checked.

| HTTP query, warm projections and empty result cache | Before median | After median | Less elapsed time |
| --- | ---: | ---: | ---: |
| Origin | 2.43 s | 0.42 s | 82.8% |
| Broad recommended | 5.02 s | 2.09 s | 58.4% |
| Mixed variants | 0.45 s | 0.36 s | 20.1% |
| Biome OR | 4.23 s | 1.71 s | 59.6% |
| Selective empty result | 0.24 s | 0.25 s | 7.7% slower |

The candidate selects each world's winning anchor directly from packed blocks
using the original exact integer/Decimal ordering, then uses the original scorer
to render complete winner/pending payloads. A process-local compressed cache
avoids repeatedly parsing the same large JSON projections. It contains immutable
bytes generated only from validated projections, is discarded on restart, and
rehashes the original CAS source on every reuse, including nonmatches. It does
not persist a new index or change database/schema/artifact lifecycle.

The existing 32 MiB read-view plus 32 MiB result cache split is unchanged. Candidate
read-cache usage remained below its allowance. Startup for all six two-worker
trials was below five seconds; no timed query exceeded the ten-second allowance.
Two simultaneous broad HTTP misses passed: 4.98 / 5.01 seconds with cold projections,
1.94 / 2.00 seconds with warm projections, all four with result-cache misses.

First use still parses and builds the cache: broad HTTP first-use median is
5.21 seconds versus 5.05 before. Fresh origin increased from 2.51 to 2.89 seconds
(14.9%) because the new cache is encoded for reuse; direct origin increased11.8%.
Later query shapes may reuse earlier projections, so their first-use measurements
are not all fresh-process cold. Result-cache hits remain around0.08–0.16 seconds.
The selective path regressed7.7% (~18ms), within the planned10% miss allowance.
The warm results must not be represented as cold latency or universal throughput.

## Remaining bottlenecks before GPU

The evidence points to repeated decoding/scoring and full-world enrichment;
SQLite has not been demonstrated to be the dominant engine bottleneck. A sparse
untraced candidate record still spends14.60 seconds in the native child, including
8.15 seconds in refinement and4.42 seconds in checkpoint work. These nested
measurements overlap and must not be added. Summary derivation is2.52 seconds,
publication1.52 seconds in this fresh-root case. Checkpoint encoding/copying merits
a separate compatible optimization, with acknowledged durability retained; no
checkpoint-format rewrite was justified in this delivery.

Cold projection decoding remains the serving limitation. A future durable compact
projection would need its own source binding, publication, corruption, GC, backup
and historical-reader qualification. Larger catalog/writer behavior remains
unmeasured here. Step4's database capacity/engine experiments are deferred at the
user's request. Existing synthetic293worlds/s and5.26x/Amdahl estimates must not be
used as production capacity or a GPU speedup bound.

## Verification, review and adoption

Fifteen source/test files were integrated only after their primary preimages
matched the frozen dirty source. The frozen old policy modules and native kernels
remain unchanged. All205 affected tests passed in57.06 seconds on the integrated
checkout: new pins/dispatch, summary/Realm boundaries, strict corruption and
nonmatch source checks, all sizes/modes, concurrent response isolation, eviction,
restart, worker failure/replacement, HTTP boundaries, query cursors/results,
reserve/product APIs and extraction/accuracy recovery. Import/hash smoke passed
on Python3.13.15/SQLite3.54.1.

Six trace-helper tests had also passed, including native forwarding, ordered
predicate parity, clock cleanup and fail-closed work corruption. The broader test
launch initially lacked its main guard and was interrupted (9failures/107passed);
this was a harness defect, not evidence of application regressions. An interim
204passed/1failed run then caught an obsolete legacy-policy setup; it now opts
explicitly into the original derivation, preserving all assertions. Earlier new
test inputs used unsupported thresholds/sides; those tests were corrected to the
existing API domain without changing validators.

The plan critique succeeded as GeminiHigh task8861616f1ca9. Coding helper
e26741851d7a was denied RunCommand and produced no patch; Codex implemented the
helper directly. Final read-only High task0e4a5e45c896 returned a substantive
four-concern review, but the provider classified the jobERROR despite exit0 and
no denials. It is not reported as a successful worker job or independent tests.
Codex resolved all four against complete source and tests; FINAL_REVIEW.md records
why none establishes a reachable defect. No account/quota bypass or retry occurred.

Detached preflight then exposed a pre-existing startup bug: query workers always
opened the strict legacy store, which rejects a colocated `catalog.sqlite` in the
live automation root. The frozen old reader failed too; the original service was
left running. Worker startup now routes automation roots to AutomationStore,
verifying the current snapshot directly before readiness. The strict legacy root
guard remains. Two new1/2-worker regressions failed before the fix;42 startup,
worker, public-boundary and bootstrap checks passed afterward in19.43 seconds.
The tests preserve legacy bytes and reject corrupt automation bindings. A separate
rollback source retains the old scorer/cache and only this startup prerequisite;
all other frozen Python source files match the reference. No database was deleted,
renamed or migrated. Failed preflight/diagnostic/preparation remain charged.

Detached qualification PASSED against the live catalog: rollback reader3.83s,
successor3.63s startup. Both matched capabilities, products, all five complete
paged queries and the actual saved detail/share target. Read-only logical harvest
rows, current snapshot and configuration hashes stayed identical.

The first adoption passed catalog checks but rolled back because an extra personal
status comparison included `discoveredAt`, which server.py generates with
`time.strftime()` at response time. Independent polls proved it was the sole
changing candidate field. The harness now excludes only that verified display
clock; all other seed/search-result fields remain compared. The actual rollback
succeeded and preserved the old reader. The subsequent adoption PASSED in27.69s:
new catalog PID36961, startup3.46s, same port3001, two query processes, same pinned
snapshot/policy, full query/detail parity and identical logical harvest rows.
The legacy `catalog.sqlite` and `pilot.sqlite` file SHA-256 values also match.
Public bootstrap is checked using the preview's snapshot-scoped metadata route.
An additional unscoped/admin snapshot-list smoke still returns400 on this mixed
root because the inherited strict legacy-store guard rejects `catalog.sqlite`.
The frozen source has the same guard/listing path. This limitation is recorded;
this delivery does not delete saved data or broaden into legacy store migration.
Pinned metadata, queries, product views and saved detail/share targets pass.
Personal PID8918 and Vite PID17880, completed personal run/results and saved seeds
are unchanged; harvesting remains paused. These failures and the successful retry
remain charged and are retained in the receipts. Historical shares keep the same
snapshot/world/layout identities. Cursor scope/ordering was verified; the existing
process-local cursor secret lifecycle was not changed to promise tokens across
service restarts.

Final trace-helper recheck:6passed0.18s. All15 delivery file hashes and package
imports are independently checked. The baseline preservation scan checks616
checkpointed files: only declared application/test changes, approved plan/handoff
metadata, and an append-only personal runtime log differ. Frozen log bytes remain
an unchanged prefix. There are no missing baseline files, native/kernel changes,
commits or pushes. The inherited frontend work was preserved.

| Cumulative experiment allocation | Charged | Cap |
| --- | ---: | ---: |
| Step1, including all failed preparation/trace work |619.941s|750s (explicitly approved increase)|
| Step2, including full qualification/parity verification |541.326s|600s|
| Step3, including failed rollout/diagnostics/rollback/retry |737.272s|900s|

Peak measured owned process-tree RSS was1.67GB, below4GiB; scratch stayed below6GiB.
Per-command correctness checks use separate bounded test timeouts. No allocations
were reset. Full ledgers remain external; BUDGET_RESULTS.json records totals.

Steps1–3 are complete. Step4 remains unexecuted. The new accelerator dispatch is
available for new versioned extraction workspaces; the paused live workspace was
not repinned and no new harvesting campaign was started.

Artifacts: `BASELINE_RESULTS.json`, `SERVING_RESULTS.json`, production/serving
harnesses in this directory. Large pinned source copies, raw traces, complete
output receipts and persistent experiment ledgers are under
`/Users/lucasraicu/Downloads/minecraft-cpu-steps123-20261023/`.
