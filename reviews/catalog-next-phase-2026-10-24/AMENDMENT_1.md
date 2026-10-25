# Amendment 1 — publication scaling before remaining continuous tests

Status: APPROVED by user: “Yes I approve”. Gemini High critique reconciled below. Original
A–E plan/caps approved; this changes order and the growth-optimization gate, not
resource caps or live activation. Stage C implementation authorized; caps unchanged.

## Completed evidence and reason

Stage A integrated: sparse20.767→16.734s(19.42%less),dense21.151→18.246s(13.74%less),
12fixed-work records,119exact acknowledgement states each,8savedworlds/40states,
clone/compaction/process-kill tests;185primary checks pass. Live source/config/data
preserved. Full report in progress; no overall completion claimed.

Stage B first12-world real-clock campaign completed in311.215s,0.038559world/s,
12attempted/completed/retained. Publication times after retained world1..12:
1.524,3.455,4.581,6.542,8.413,9.457,11.053,12.867,14.607,16.330,18.515,21.290s.
Sum publication~128.6s; summary derivation35.65s. These are measured stage times,
not database engine attribution. Publication iterates every retained receipt,
validates/rebuilds bundles and serializes/compresses projections each generation.

Larger24-world starting-root preflight failed after7.42s on a fixture assertion:
restaging historical bundles can change compressed CAS references. Corrected
setup to copy/check original compressed artifacts and validate identical decoded
bundles, with a bounded one-world proof; no silent hash normalization. The larger
cohort has NOT run and no processes were killed. Both failed and successful setup
attempts are charged. B budget already~342s/1200s before fixture proof. Using the
observed publication growth to estimate a12job run starting at24 suggests~829s,
plus setup and personal/query controls: it will not fit B's remaining cap. This
estimate is a budget warning, not a production capacity extrapolation.

## Requested sequence and scope

A completed → B diagnostic completed → C measured publication optimization →
finish B's two starting-size arms/coexistence on selected implementation → D → E.
Original caps A1200/B1200/C900/D1200/E1200 +900correctness remain, never reset or
transfer failed work. ExistingBfresh is pre-C baseline; repeat fresh12worlds after
qualified C, then run larger24+12withheld and original9short personal controls.
Project the complete remaining B workload after C before any mandatory matrix;
if it still cannot fit, stop and present actual options. D/E remain in scope and
are not declared done. No GPU/device execution, migration or live restart.

C targets measured repeated publication work, not speculative new summary math.
Use new source-bound, opt-in publication_fast.py alongside automation.py and
native_execution.py profile binding (tests included). Permit a minimal store.py
refactor extracting the existing per-world publication-entry construction into a
protected method, whose default executes the identical original body. The opt-in
subclass can reuse verified entry metadata through that hook; do not duplicate the
whole publication/commit implementation. Keep artifacts.py,models.py,codec.py,
read_views.py,anchors.py,geometry.py and scorer/validation oracles byte-unchanged.
Historical view validator IDs bind codec/anchors/geometry/models, not store.py,
and retain their meanings. Bind store.py and publication_fast.py in new source pins.
AutomationStore.artifacts already lazily caches one ArtifactStore in _artifacts.
Use that owned per-runner instance (or an explicit opt-in subclass wrapper), not
global monkeypatching. _query_validator_id binds codec.py/anchors.py/geometry.py/
models.py; these existing validation modules remain unchanged. The draft sentence
saying the property creates a new instance per access was incorrect; source
inspection corrected it before implementation/user approval.

Prototype a bounded runner-local metadata cache of verified assembled publication
entries/projection pointers, canonical bundle validation tokens and deterministic
put_json results. Cached entry keys include full receipt identity/observation/artifact,
registry, sampling revision, root and validator identity. On a hit, reuse only
metadata pointers after cryptographic verification of all referenced immutable
bundle/extension/projection bytes; no retained decoded world corpus. This avoids
repacking/recompressing unchanged rows while keeping integrity checks. Key by full canonical
content hash, codec/compression level, registry/source-validator identity and
root. Never use mutable object identity. On a hit, verify existing compressed
CAS bytes against the cached manifest before reuse; reject corruption explicitly,
recreate missing/pruned immutable objects from supplied canonical data only under
the normal writer rules. Entry-to-world/observation/registry/extension bindings
must still be checked on every bundle access. No cache of unchecked arbitrary
caller dictionaries, no returned mutable aliases, no weakening get_json's hash /
length/codec checks. Bound/evict cache metadata; no retained decoded-world corpus
or unbounded RAM. Caches expire with the runner and do not alter backup/GC data.

Initial validation must execute the existing unchanged validator. A cache hit is
a proof reuse for byte-identical content, not a skip based on filename/stat alone.
All corruption, missing-object, source-change, shared-root and stale-entry cases
get meaningful tests. Enable via explicit publication revision in new execution
profiles and bind the helper source transitively. Historical configs keep the
original store implementation; no old checkpoint/config repin. Build before
benchmarks in isolated snapshot, verify important results independently.

## Revised C qualification (because fresh one-world roots hide O(N) cost)

1. Freeze an8-world subset of B's existing checkpoint observations. Reuse exact
   observations, summaries, offers and input order for three counterbalanced
   before/after PUBLICATION sequences (48publication events total). Same actual
   canonical data, fresh private roots; compare every generation's full manifest,
   all packed projection payloads/source/evidence bindings, exact objective winners
   and durable receipts. This replays existing facts to isolate publication; it is
   NOT full native extraction throughput or new discoveries. Target>=25% median
   cumulative publication reduction, no failed/corrupt/changed results.
2. Retain the complete sparse/dense full native12record matrix to guard full-path
   correctness and no>3% median regression in either case. Growth-only optimization
   need not improve a fresh one-world root by5%; requiring that would reject a
   scaling fix for a workload the earlier gate did not cover. Trace exact native
   work and final outputs as before. All checkpoint producer/codec modules remain
   byte-identical to qualified A; therefore disable qualification-only historical
   acknowledgement archives in BOTH C timing arms (reuse A's checkpoint oracles,
   rerun focused format/binding checks). No durability/work reduction.
3. On qualification, integrate only scoped code and exact source pins, then finish
   B with real native recomputation on both fresh and larger roots, actual query /
   personal overlap and the unchanged stated limits. Report native, publication,
   summary, total and completed/retained counts separately; no claim of repeated
   large-campaign statistical certainty. If C does not qualify, leave it isolated
   and ask how to finish B within its remaining budget; no relaxed success claim.

C preflight proposal:8world publisher baseline roughly50–70s/sequence from observed
curve; three pairs plus12native records~240s, setup/fault reserve~150s should fit
900s. These are planning estimates; update from actual setup/pilot results before
mandatory qualification. Do not treat a tuning pilot as a qualification replicate.
No additional experiment cap requested. Correctness commands remain<=120s each
and900s aggregate. MaxRSS6GiB/scratch12GiB, existing per-job caps unchanged.

Codex implements/integrates/tests; one Gemini High neutral amendment critique,
read-only with no file ownership/commands. Primary report/handoff will distinguish
completed A, partial B, pending C/D/E and all retained failures. This amendment
requires user approval under AGENTS before changing the approved sequencing/gate.


## Independent amendment critique reconciliation

fa94f3c3240b succeeded, exit0/denied_actions[], gemini-3.8-flash-high/High verified,
no edits/checks/tools. Codex reconciled all four findings against exact source.
1. Accept caching assembled entry metadata as well as compression/validation tokens;
otherwise decompression/packing work persists. Allow the minimal default-preserving
store.py entry hook, opt-in subclass and source pins; keep commit/recovery/manifest
logic in unchanged shared base. First creation still executes original validation.
No claim the whole publication becomes O(1): manifest/membership enumeration and
cryptographic verification remain proportional to actual data.
2. Reject stat/size-only cache hits. Same-length corruption must be caught as before;
keep full compressed-byte hash checks on reuse. The worker's guaranteed filesystem
thrashing claim is not a measurement. Measure the remaining hashing/I/O cost and
retain baseline if improvement is insufficient. No weaker integrity acceptance.
3. Correct workload arithmetic: remaining native cohort work is12fresh+12withheld,
NOT12+36. The24starting worlds are copied validated historical facts during setup,
not native extractions. There are also6short catalogue-overlap jobs. Worker counted
final retained population as extractions. Actual Bspent350.494/1200s after fixture
proof; remaining849.506s. Recalculate all remaining work after C, including setup,
coexistence and reserve. Stop for an explicit revision if still infeasible; do not
assume success or silently drop a required arm. No cap reset/transfer/increase.
4. Agree property fact correction: artifacts already caches _artifacts; corrected
before implementation and final user presentation. Source shows validator ID binds
four schema/geometry modules, so a tiny publisher hook in store.py does not itself
change existing projection validator IDs. Keep those four modules unchanged and
bind all new fast-publication implementation via explicit execution source pins.

Reviewer found revised8-world fixed-publication replay and full native no-regression
gates reasonable. This is source/text review only; no empirical speed guarantee.
All original live-data, durability, personal-result, cache-bound and parity gates
remain. No C/D/E implementation or GPU/database trial has been performed yet.
