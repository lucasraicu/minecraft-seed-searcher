# Catalog serial-cost optimization — completed October 24, 2026

User approved the concrete reviewed plan and 600s profiling/900s qualification caps
with “Go ahead and continue”. Database capacity/engine Step4, GPU, additional
world workers, staged admission, live harvesting and service restart stayed excluded.

## Outcome

On top of the integrated four-thread OpenMP implementation, complete fixed-work
world processing used 16.37% less elapsed time for the sparse case and 7.98% less
for the dense case. All six paired comparisons favored the candidate. Both cases
met the planned >=5% median gain; no case regressed. Existing outputs and all 119
acknowledged checkpoint states per world are byte-identical before/after.

| Known complete-world case | Before median | After median | Less elapsed |
|---|---:|---:|---:|
|sparse|23.703s|19.823s|16.37%|
|dense|24.123s|22.198s|7.98%|

This is 12 instrumented complete-production records: two known worlds, three
counterbalanced before/after pairs each, fresh private roots. It includes real
native extraction, dense refinement, checkpoints, active-registry extension, V3
summaries, retention and durable publication. Expanded ordered native points and
results are checked against the inherited trace, with all native answers actually
computed. Entire final manifests match except the independently checked new
source-bound configuration policy. Successful durable checkpoint writes also
record exact ordered payload hashes: 119 acknowledgements each in all 12 records.
No coverage, tile order, sample count, fsync frequency or validator was reduced.
Full individual times and identities are in FULL_RESULTS.json; full raw manifests,
traces and logs remain under /Users/lucasraicu/Downloads/minecraft-catalog-serial-20261024.

These fixed-work medians are not sustained worlds/hour,222-world writer capacity,
or a universal speedup. Local decision clocks replay the original finite work;
real resource/wall clocks remain real. Granular profiling is disabled in the12
qualification records. Existing benchmark stage/trace wrappers remain enabled in
both arms. No throughput or GPU-bound claim is inferred.

## Changes and compatibility

- extract.py adds a private immutable canonical-bytes checkpoint sink for the
  execution-profile V2 harvest caller. It validates the same observation and
  synchronously publishes bytes before further mutation. Public on_progress still
  receives independent deep-copied dict snapshots; simultaneous sink/callback is
  rejected before work. Old-profile and protocol1 behavior remain.
- harvest_native.py shares one internal checksum/envelope writer between existing
  save_checkpoint and the new bytes sink. The envelope/reader and exact hashed
  bytes, atomic replacement and file/directory fsync contract are unchanged.
- refinement_worker_fast.py adds a job/thread/process-scoped BulkNativeSession.
  Providers are reused by dimension only after full identity/provider/evidence/
  build context validation; drift is rejected. ExitStack closes handles on all
  returns/errors/timeouts, with no global runtime-validation cache. Public
  standalone/scalar workers are unchanged. Existing source pins already cover
  all three changed modules, so native_execution.py needed no modification.
- tests/catalog/test_serial_costs.py adds 19 checks for callback isolation, snapshot
  equality at every publication, interrupted writes, checksum/reader compatibility,
  resume, stale contexts, cross-thread use, runtime changes, scoped cleanup and
  real queue claims. Actual harvest timeout/queue-write errors close real native
  handles and leave claims fenced. No native/vendor/binary/compiler/library edits.

DELIVERY_MANIFEST.json identifies precisely these four integrated files and
preimage/postimage hashes. Original dirty-tree snapshot is retained for review;
all 870 baseline files were checked and only the three declared source files differ.
No unrelated changes were overwritten, committed, reset, stashed or pushed.

## Refreshed phase evidence

Detailed reference/candidate diagnostics confirm the targeted overhead:

| Inclusive diagnostic counter | Sparse before → after | Dense before → after |
|---|---:|---:|
| Provider openings |64 → 2|64 → 1|
| Provider entry wall time |1.703 → 0.055s|1.748 → 0.027s|
| Extractor deepcopy wall time |1.110 → <0.001s|0.970 → <0.001s|
| Extractor deepcopy calls |47 → 2|47 → 2|
| fsync calls |624 → 624|624 → 624|
| All fsync wall time |0.130 → 0.101s|0.114 → 0.102s|

The remaining two extractor copies initialize bounds/anchors; progress snapshots
on the internal sink do not copy the mutable observation. The sparse case opens
one provider in each dimension; dense uses one in this finite tile workload. Saved
world tests independently cover both dimensions.

Counters overlap and must not be added: source fingerprinting is inside provider
entry, canonical JSON is also inside validators/checkpoint/queue operations, and
sampling counters include inherited logical native trace overhead. CPU and wall
counters are both saved in PHASE_PROFILES.json. Before optimization, source
fingerprinting had 133 calls (~1.44–1.47s); this is CPU repetition, not evidence of
SQLite lock pressure. Backend allocation itself was only~0.009s for 65 handles.

Initial instrumented-vs-uninstrumented diagnostic pairs differed by+3.83% sparse
and+3.04% dense. These single-pair differences include timing variation and are
not isolated causal profiler-overhead estimates. Both acceptance arms used the
same ordinary benchmark instrumentation and no granular hooks. The first profile
sink wrote to a shared benchmark path, so its sparse raw counters were overwritten;
this was corrected and all four detailed diagnostic arms were rerun into per-job
paths within the profiling cap. Earlier attempts remain charged.

## Correctness and independent review

- Isolated final candidate: 156 passed.
- Integrated primary checkout, corrected spawn-safe launcher:
  156 extraction/native/profile/recovery checks
  and 52 serving/query/startup/HTTP checks passed
  (208 distinct integrated checks total).
- Eight saved worlds, 16 complete 4096-point tiles across Overworld/Nether and
  multiple heights: scalar, standalone bulk4 and session bulk4 exact full tile
  bytes/digests, 65,536 points per arm. No cached native answers.
- Two additional real-clock complete candidate runs passed, with normal decision
  clocks, 120s job cap and 90s outer wall cap: sparse 18.591s,
  dense 18.612s. These can do different decision-budget work,
  so they are correctness diagnostics, not a paired speedup or sustained capacity.
- One existing native-runtime fork-after-threads test emits DeprecationWarning;
  it passed. No acceptance timeout/validator was weakened.
- Initial new tests had four expectation errors (LIFO teardown and earlier runtime
  guard wording). The first serving run exposed a benchmark-owned launcher bug:
  missing multiprocessing main guard caused spawned workers to rerun pytest,
  producing 13 startup failures/39 passes. Fixed the launcher, then reran serving
  and the complete core suite successfully. Production code did not change.
  See VERIFICATION_INCIDENTS.md; failed receipts/logs are retained and charged.
- Gemini plan 30941a2b5728 and final review f6497f487e5b both terminal succeeded,
  process_exit0/denied_actions[], gemini-3.8-flash-high/High verified, no edits/checks.
  Codex independently reconciled findings and executed all validation. Final
  review found no blocking source defects; it preceded two extra fault-path tests.

## Resource accounting and operational state

- profile: 208.328/600s, 9 attempts, 0 failed attempts.
- qualification: 387.491/900s, 18 attempts, 0 failed attempts.
- tests: 237.400/300s, 10 attempts, 3 failed attempts.

No budget reset/increase. Failed attempts remain charged. Owned-process peak RSS
stayed below 4GiB; scratch 154.0MiB below 6GiB. Workers
followed repository no-model-timeout policy; experiments had independent bounds.

Fresh profile /Users/lucasraicu/Downloads/minecraft-catalog-serial-20261024/profiles/native-4 is source-bound to
this delivered code, four threads/quantum1024, paused/zero jobs. Existing live and
prior private configurations were not repinned. Earlier private profiles remain
historical; do not try to resume them against changed sources. Use a fresh root
with the existing configure_profile.py helper and pinned OpenMP environment.
No campaign started and no service restarted. Live catalog 36961 remains paused/
zero jobs, personal 8918 completed, Vite 17880 unchanged. Snapshot
cd76367cbd7a679322048d534821f3017e98c9d7f57e7569568f65183074109d, live configuration,
harvest logical rows and both legacy database file hashes are unchanged.

## Remaining work before GPU

Full checkpoint encoding/validation, summary derivation and publication remain
serial costs. The real-clock diagnostics still spend ~4.7s in legacy save_checkpoint
calls (this timer excludes the new immutable sink writes) and ~6.3–6.5s in refinement,
which overlap; do not add them. Full-matrix V3 summary medians remain ~2.5–2.8s and
publication ~1.6–1.7s. Most fsync time was small in these private fresh-root cases;
this does not establish performance at larger catalog sizes or sustained load.

A future incremental/structured checkpoint design could reduce repeated full
serialization, but it changes the format/recovery contract and was deliberately
outside this compatible optimization. No evidence here justifies replacing SQLite.
Separate writer/capacity study remains deferred. More native threads or a GPU will
not remove these Python/serialization/publication costs. No further work is needed
for this approved delivery; sustained campaigns and architectural changes need
separate direction.
