# Catalog CPU roadmap results — October 24, 2026

The approved A–E roadmap is complete. Checkpoint/publication improvements and a
limited opt-in two-child coordinator are integrated. **Keep SQLite plus immutable
artifacts. Prioritize CPU data processing and cold-query readiness before catalog GPU.**
Live harvesting remains paused/zerojobs; personal search remains completed. No live
repin, restart, new seed search, GPU execution, migration, commit or push occurred.

## Measured speed

| Workload | Elapsed | Completed worlds/s | Scope |
|---|---:|---:|---|
| Fresh12, after A/C |205.259s|0.058463|12completed/retained,0failed; diagnostic before C311.215s|
|24starting +12withheld |289.186s|0.041496|Final36retained,0failed;107.068s setup separately charged|
|4worlds,1child×4threads |71.425s median|0.056003|Three counterbalanced fixed-work pairs|
|Same4worlds,2children×2threads |55.609s median|0.071930|28.44%throughput gain, exact outputs/order|

Worlds are complete catalog observations, not personal input seeds. The fresh
same-cohort comparison is34.04%less elapsed time, not a paired fleet-capacity claim.
Four-world trials execute real native work with recorded local-clock frontiers;
no prerecorded native answers. New-seed retention yield and sustained capacity
remain unmeasured.

## Delivered and verified

- **A:** source-bound immutable checkpoint base/deltas, bounded replay/compaction/GC,
  durable pointers, locking/fencing and historical reader compatibility. Twelve
  records: sparse20.767→16.734s (19.42%less), dense21.151→18.246s (13.74%less).
  All119acknowledged states/case exact;8savedworlds/40states plus clones exact;
  16real process-kill barriers tested. See A_DELIVERY_MANIFEST.json/A_FULL_RESULTS.json.
- **C:** bounded serialized publication-entry metadata cache; every hit rehashes
  bundle, extension and3projections. Same-length corruption rejects; missing
  projections rebuild. Shared original commit/recovery machinery, unchanged schema/
  geometry/scorer. Three paired8-world sequences/48events:60.023→17.615s cumulative
  publication median, **70.65%less**, all generations/receipts/projections exact.
  Twelve native records: sparse1.44%faster, dense2.983%slower (narrow3%gate).
  See C_RESULTS.json/C_DELIVERY_MANIFEST.json.
- **B:** both12-world real-clock campaigns passed. Fresh publication27.779s total;
  larger-root first46.933s rebuilt metadata, last5.687s at36worlds. All9personal
  replay records/receipts exact; all6catalog arms overlapped actual native work.
  Median personal74013/s solo,66994/s with catalog (9.48%less),68107/s with catalog
  plus2queryworkers (7.98%less). Noise does not show a query benefit. All6HTTPcache
  misses passed under10s. See B_RESULTS.json.
- **D:** one supervisor/publisher; persisted task-ID order; at most2running+buffered
  outcomes; separate queue connections; running/buffered lease renewal; immutable
  source/checksum-bound outcomes; fenced retries and once-only wave reservations.
  Parent death leaves unfinished reservation charged; buffer wait counts toward
  world deadline. **Frozen manifests at most4worlds only. Default remains1.**
  Qualified opt-in uses2children×2native threads plus selected A/C revisions.
  Full observation/projection/receipt/winner/order parity across all6final records.
  **11coordinator checks and203primary regression checks pass**, including real
  parentSIGKILL, reverse completion, expired leases, stalled head/retry, cancellation
  and publication recovery. Matched personal65880/s→62647/s:4.907%additional loss,
  narrowly below5%gate. Queryp95 (6samples/arm)6.486→3.935s, both<10s. This is a short
  noisy experiment, not general concurrency proof. Keep1when personal throughput
  matters most. See D_RESULTS.json/D_DELIVERY_MANIFEST.json/D_DESIGN_REVIEW.md.

Fresh parent CPU133.216s/205.259s wall; aggregate child CPU114.391s. Parent Python
fsync360calls0.0256s excludes SQLite internal syncs. macOS observed writes128286720
parent +245268480children bytes. Checkpoint commits20.424CPU/20.916wall seconds,
summary33.888s, extension2.793s aggregate. Inclusive counters overlap; these are not
saturated writer/disk-capacity measurements.

## GPU/database decision and next priorities

[DATABASE_GPU_DECISION.md](DATABASE_GPU_DECISION.md) gives the measured comparison,
primary sources, transfer accounting and limitations. Full HTTP ordered results,
cursors, anchors, witnesses and unknowns match across SQLite+existing views, dense
bitmap, DuckDB and Parquet candidate indexes. No general speed win merits adoption.
All4unprimed in-process HTTP cold requests exceeded10s; verified-context projection-cold requests passed.
That service readiness/decoding issue remains; this investigation did not fix it.

Two normal-clock profiles covering all native-backed Backend operations without
nested double-counting: sparse1.179/14.836s (7.95%); dense1.339/15.678s (8.54%).
Even infinitely accelerating those wrapped calls gives only1.086–1.093×, before
transfer/continuation. Wrappers include Python conversions/guards, making this
optimistic; other native paths are outside the aggregate. No GPU measurement exists.

Next priorities: native/compiled summary and projection construction, repeated
validation/canonical encoding and refinement bookkeeping; cold-query readiness,
decoding and ranking. A separate small personal seed/village GPU parity experiment
is a more plausible first device investigation than a catalog fleet claim. It needs
its own concrete reviewed plan and measured continuation/transfer accounting.

## Approvals, resources and evidence

Original A–E approved; Amendment1 approved C-before-remaining-B; Amendment2 explicitly
increased only B1200→1320s. No reset/transfer/discarded failure. Closed cumulative
seconds: A670.602/1200; B1093.660/1320; C638.186/900; D1081.698/1200;
E277.841/1200; correctness285.169/900. Experiment supervisor enforced6GiB tree RSS,
12GiB scratch and8MiB/log. No catalog worker or experiment remains running.

Retained incidents are documented in PROGRESS_ARCHIVE.md/CHECKPOINT.json: compaction
fixture expectation; compressed-CAS fixture restaging; historical-source guard;
Dschema initialization/deadline correction and full matrix repeat; deliberately
interrupted wrong180s control command then explicit250s rerun; wrong qualifier
interpreter corrected; Python CA trust failure corrected with system curl trust;
initial HTTP503retained; empty bitmap case retained plus nonempty16437/17983case;
preservation self-ledger guard corrected. No query deadline or acceptance weakened.

Gemini High plan reviews6a58a5dc45cb/fa94f3c3240b and Ddesign9b13550c8d4c succeeded,
with objections reconciled against source/tests. Optional Asource review9b4b7c0f2e29
was denied/empty and not counted. Malformed bridge calls failed before creation;
no duplicate execution/permission bypass. Codex implemented and independently tested.

FINAL_VERIFICATION.json confirms delivered source hashes, live snapshot/configuration/
SQLite logical contents, legacy saved DBs and existing services preserved. Inherited
work remains intact. PROGRESS_ARCHIVE.md preserves milestone history; CHECKPOINT.json
is the recovery entry point.
