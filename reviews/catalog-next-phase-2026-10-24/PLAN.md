# Catalog remaining CPU work, throughput and final GPU/storage assessment

Status: APPROVED by user “I approve” after reviewed plan and caps were presented. Gemini High critique reconciled below. User authorized
progress through the remaining CPU roadmap and explicitly added database comparison
at the end, including custom bitmap storage and DuckDB. The pasted scenario is
input to investigate, not accepted performance/correctness evidence.

## Objective and constraints

Improve useful complete-world throughput while preserving exact observations,
coverage/unknown semantics, anchor/scoped scoring, retention ordering, durable
acknowledgements, source pins, saved history and personal-search results. Establish
which actual native work warrants a future GPU experiment; compare storage choices
against the resulting measured workload. No guaranteed speedup or winning engine.
Current matched fixed-work medians: sparse19.823s/dense22.198s,208checks passing.
Live personal8918 completed; catalog36961 paused/zerojobs; Vite17880 unchanged.
HEADa5374ea with extensive inherited dirty work. Three unrelated Gemini tasks were
observed active (420eb6ad2a7a,576be47cdbd3,c504a0a31eb2); leave them untouched.

All experiments use disposable private roots and frozen dirty-tree snapshots,
known saved seeds/fixtures only. No new discovery campaign, trillion-seed search,
live service restart/activation, old-root repin, migration, networked database
service or GPU device execution. Preserve live configuration/database/snapshot
hashes. Native binaries/ABI remain unchanged unless a later reviewed amendment
explicitly authorizes native implementation. No merge/commit/push/reset/stash.

## Assignments and dependencies

Codex owns architecture, bounded implementation, source reconciliation, integration,
resource ledger, tests and final decisions. One Gemini High worker critiques this
plan read-only using remaining queue capacity; no worker owns implementation now.
Stages A–E are sequential; do not overlap performance measurements with each other
or owned tests. Existing unrelated processes/workers are not stopped or modified;
record host load and exclude contaminated performance samples transparently with
failures/retries charged, never silently discard inconvenient timings.

### A. Versioned incremental checkpoint prototype and qualification (high complexity)

First instrument bytes and CPU at each of the119current acknowledgement boundaries.
Reuse catalog-serial-costs benchmark and exact ordered native-work/output oracle.
Prototype an explicitly opt-in checkpoint store for NEW source-pinned V2 execution
workspaces; old full-JSON reader/writer and public callback contract remain intact.
Proposed format: immutable canonical base plus bounded, ordered, checksummed delta
records and an atomically replaced committed-generation manifest. Deltas represent
explicit dirty component replacements/list appends; mutation hints come from the
extractor/harvest stages, never guessed from mutable object identity. If a complete
recursive diff costs more than serialization, reject it rather than adopting it.

Each progress callback is still a synchronous durable acknowledgement: write/fsync
new immutable delta data, fsync its directory, atomically publish/fsync the manifest
and directory, then return. Bind identity, source/configuration, sequence, parent
hash, payload length/hash and reconstructed state identity. Reader follows only
committed generations, validates chain/sizes/schema before replay and validates the
materialized observation with unchanged validators. Unreferenced tails never become
acknowledged work. Bound journal length/bytes/replay work, compact periodically to
an immutable base, retain the prior committed generation until the replacement is
verified, and safely reclaim only unreferenced data. Corruption is explicit failure;
never silently roll back an acknowledged generation or infer absence from missing
coverage. Child-generation handoff copies the complete referenced checkpoint set;
original protocol1 and old V2 JSON resume remain readable under historical pins.
Export exact legacy full observation at existing publication/API boundaries.

Do not re-encode the full observation merely to hash every delta: use a manifest /
component hash tree with explicit dirty tracking; full materialized canonical hash
is a qualification oracle/final publication check. Format hash and canonical
observation hash are distinct and versioned. If this complexity cannot be qualified
within the cap, leave prototype isolated and report; do not weaken recovery gates.

Candidate ownership: new catalog/checkpoint_store.py; extract.py,harvest_native.py,
automation.py,native_execution.py (explicit profile/config/source binding), and
focused tests. Extend source dependency pins transitively for new modules. Existing
models.py/ingestion.py/refinement.py/scoring and frozen validation oracles stay
unchanged. Fresh execution pin plus explicit checkpoint revision determines the
reader, never permissive format auto-detection or repinning saved data.

Acceptance: exact state at every old acknowledgement, exact expanded native work,
final manifests except independently verified new source/policy metadata; reader
compatibility, child retry/resume, stale generation fencing, oversized/truncated/
corrupted chain, reorder/duplication, failures/kills around every durable step,
compaction/restore/GC and disk-full/short-write behavior. Three counterbalanced
before/after pairs on each of sparse/dense known worlds (12complete records), plus
saved-world coverage. Adopt only >=5% median full-path reduction on both cases,
no regression/reduced work. Otherwise leave optimization unadopted and continue
measurements on last qualified implementation, clearly reporting the outcome.

### B. Continuous known-world throughput and personal coexistence (medium complexity)

Use the accepted implementation from A, otherwise current baseline. Freeze a
12-world diverse cohort from saved worlds, including sparse/dense/outlier anchors.
Measure real-clock continuous queue/extract/enrich/publish/retention operation,
not multiplied single-world latency. Report admitted, attempted, completed,
retained unique worlds and failures separately, actual bytes written/on disk,
checkpoint/replay CPU, commit/fsync, queue length, memory and publication latency.

Use a fresh starting root for the first run. For a second starting-size arm,
construct a validated private subset of the saved222-world corpus with the timed
cohort withheld, using existing publication/retention contracts; ingest withheld
worlds so cardinality really can grow. Report actual retained counts (policy may
reject some), not assumed counts. If constructing a source/policy-compatible subset
cannot be done faithfully within budget, use the existing222-world copy for a
clearly labelled duplicate/update workload and do not claim catalog growth. Never
fabricate unseen seed facts or rename synthetic worlds as real discoveries.

Known-input personal replay controls: three counterbalanced triples of personal
alone /personal plus accepted single catalog worker /personal plus catalog and two
query workers. Keep personal thread settings/work/ranges/results fixed, establish
actual native overlap and compare retained records/receipts exactly. Queries include
broad/selective/cold and warm result-cache misses, anchored to pinned snapshots.
Report all intervals, p50/p95/query maxima and personal seeds/s with denominators.
This is a bounded continuous campaign test, not hours-long capacity proof.
No live personal process is restarted, resumed or reconfigured.

Explicit B matrix: TWO continuous12-world runs (fresh root and larger starting-size
arm), not12worlds in every coexistence condition. THREE short counterbalanced
personal triples =9personal replays with identical known262144input ranges;
6catalog overlap arms each process ONE predetermined known world, not the entire
12-world cohort. Verify overlap for each arm with a bounded benchmark barrier;
use the predeclared sparse/dense/outlier seed schedule consistently across paired
arms. Initial projection at25s/world:24continuous jobs~600s,6overlap jobs~150s,
plus solo controls/query/setup reserve~300s =1050s below1200s. This is a planning
projection, not a throughput result; recalculate with measured pilot/setup costs
and stop before a mandatory matrix if it cannot fit. Do not shorten a failed
matrix mid-run or report extrapolated sustained capacity.

### C. Measured summary/publication CPU optimization (medium complexity)

On B's actual cost breakdown, optimize repeated decoding/derived lookup/summary
assembly if materially dominant. Keep existing exact scorer and summary oracle,
all layout rows/witnesses, deterministic ties and immutable publication semantics.
Potential files: summaries_v3_spatial.py,biome_extension.py,artifacts.py,store.py,
automation.py and matching source pins/tests, only for measured hotspots. No global
mutable cache or old artifact relabeling; derived caches bind content/source/revision
and have corruption/GC/restore lifecycle tests. If no supported optimization fits,
report that and keep code unchanged. Isolated candidate, meaningful component tests,
then same12record full matrix >=5% median both cases and no correctness regression
before integration. Existing failed typed-projection results are a negative control,
not permission to revive an unqualified path or omit full API work.

### D. Bounded multi-world extraction trial (high complexity)

Implement a private opt-in coordinator with at most TWO extraction children first.
One publication/retention owner; per-job isolated spool/checkpoint generations,
existing fenced leases/idempotent receipts. Buffer at most two completed outcomes;
commit in the recorded serial queue/offer order, so completion order never changes
retained tie results, frontiers or restart semantics. Current HarvestQueue.claim
orders by task ID, not raw descriptor seed order. For the initial trial, support
only frozen finite manifest descriptors, pre-expand the same bounded4world cohort
in both arms with matching pending caps, and persist the canonical claim/commit
sequence. Reject dynamic/range/ad-hoc registration in this experimental coordinator.
No independent concurrent automation.run calls: one coordinator holds the existing
supervisor ownership and delegates only isolated extraction work. Bound admission by CPU, RSS, disk and writer
queue; no unbounded future/result collection. Child timeout/crash remains scoped to
its own process group; never signal PIDs read from shared database state.

Files: automation.py,harvest.py,harvest_native.py, new bounded scheduler helper and
source pins/tests. Production default remains one child; larger pools and live
activation are excluded. Compare1x4threads vs2x2threads at equal aggregate native
team budget, then2x4 only if headroom and cap permit. Measure actual process-tree
CPU/memory, native activity and writer wait; requested thread counts alone are not
proof. Other private sweep/numerical pools stay bounded to avoid nested thread
oversubscription. Repeat personal/query controls with identical personal input.

Acceptance: exact committed observations/order/objective winners/receipts vs serial,
no lost/duplicate acknowledged jobs across out-of-order completion, crashes, lease
expiry, cancellation, publication failure and restart; demonstrate >=20% median
completed-world throughput gain on repeated continuous cohorts at equal CPU budget,
<=5% additional personal throughput loss vs the measured shared one-worker baseline
(report total loss vs personal-alone too), and no >10% query p95 regression or query
beyond the existing10s allowance. If these fail, keep one worker; do not tune away
work/coverage or weaken requirements to manufacture scaling. Do not promise two
workers scale linearly. Integrate code only if it qualifies and remains opt-in.

Renew and fence both running and buffered completed jobs; persist enough result
identity to recover buffered outcomes after parent death. Never acknowledge a
buffered completion as published before its actual ordered commit. On a slow or
failed head job, retain bounded buffering and follow existing bounded retry/backoff
and max-attempt policy; advance only after its qualified commit or explicit durable
terminal outcome. Do not evict/skip earlier work to claim throughput. Parent stage
wall cap stops admission and safely checkpoints outcomes if recovery cannot finish.
Test stalled first job, expired buffered lease, publication crash and retry across
restart. Head-of-line delay is measured; finite caps prevent unbounded waiting.

Explicit D scaling matrix: THREE counterbalanced before/after pairs of a fixed
4-world manifest (24total job executions),1x4 vs2x2; optional2x4 only with remaining
budget. At25s/job serial and conservative two-child behavior, core comparison is
~450–600s; reserve~300s for matched short coexistence controls and~300s for setup /
failures/verification. Preflight with actual B times before starting. The20% gate
qualifies optional multi-worker adoption only. Failure to gain20% keeps the single
worker and proceeds to E; it does not fail the whole roadmap.

### E. Joint GPU-target assessment and database/index comparison (medium/high)

Only after A–D, freeze the measured architecture/workload. Separate three roles:
checkpoint/control durability; immutable observations/evidence; query serving index.
Do not assume one engine must own all three. Reuse existing SQLite/DuckDB/mmap
predicate results (milliseconds) and prior full API negative results (seconds).
Verify installed versions and primary official documentation at research time.
Compare the existing fixed SQLite+CAS baseline against DuckDB/Parquet analytical
views and a custom versioned bitmap/columnar immutable serving artifact alongside
SQLite control storage. Evaluate Roaring vs dense bitmaps where useful; dependency
installation may occur only in isolated environments with exact versions. A wholly
custom transactional engine is research/cost comparison only, not implementation
of a new WAL/recovery/database service. Consider PostgreSQL/RocksDB only if measured
coordination/access patterns warrant them; no unnecessary five-engine bake-off.

Use real saved layout rows at current scale; labelled synthetic multipliers for
larger stress sizes never establish seed quality, retention yield or sustained
production capacity. Compare complete guarded HTTP queries including candidate
materialization, scoring, per-world best-anchor selection, TopK, serialization,
cold startup and concurrent reads/ingestion, plus build/rebuild bytes/time, writer
wait/write amplification, durable publication, crash/restore, backup and GC.
Cache-hit and warm projection timings are separate from cold result-cache misses.

Bitmap correctness: index compatible layout/anchor/border/dimension/scope rows,
not world-wide OR flags. Required rows intersect, alternatives OR within a row;
Preferred rows remain ranking contributions. Add threshold/count and coverage /
unknown semantics as needed, preserve unknown candidates for refinement; absence
requires actual completeness. Presence bits cannot certify basement/spawn safety,
unsupported radii, distances or exact score. Exact counts, coordinates/witnesses,
source/evidence and original scorer remain authoritative. Prove superset admission
(no false negatives) and full final-result/order parity. Select per-world best
anchor after compatible-row filtering. Dynamic feature registry, not a hardcoded30.

Audit pasted pipeline assumptions explicitly: present query_fast ranks verified
layout rows, not table[16389] in a2^30array. Bitmap AND candidate filtering is useful
but not full search latency; benchmark microseconds rather than repeating estimates.
GPU biomes require actual model/noise work, not just PRNG math. No measured600Mseed/s,
99.99% rejection,60000survivors/s,480KB/s packet or27.7minute total exists here. Eight
bytes transfers only seed IDs, not30feature facts/counts/distances/coverage/evidence.
Measure survivor packet layout/bytes, retained-value quality, false-negative risk,
CPU continuation and finite queues before any fleet extrapolation. Bounded heaps
alone do not avoid feature computation or preserve all future flexible searches.
No trillion-seed campaign/16-device execution or specific retained-world yield.

Deliver a decision matrix with measured end-to-end winners, correctness/operations
costs and confidence limits; “keep SQLite plus derived index” is a valid outcome.
Recommend a future single-device GPU experiment only for native kernels with real
cost share, regularity, transfer/continuation accounting and exact boundary parity
requirements. Actual GPU implementation/device tests and database migration require
a separate concrete reviewed plan; no device/host access is authorized here.

## Budgets, acceptance and escalation

Per-stage cumulative experiment wall caps, including setup/preflight/import probes,
failed runs/retries, baseline and full qualification: A1200s, B1200s, C900s, D1200s,
E1200s (95minutes maximum experiment wall, not predicted task completion time).
Correctness checks: additional900s aggregate, <=120s per command (<=180s for a
specified crash/recovery matrix), no unnecessary broad reruns. Max owned-process
aggregate RSS6GiB, new scratch12GiB, bounded per-command output8MiB. Each production
experiment <=180s and child aggregate CPU/wall caps remain enforced; continuous
runs can use a supervised parent with per-job180s and stage budget. Native team
and personal/query allocations are recorded explicitly, with unrelated host load.

Keep persistent ledgers; no resets/increases, charge all failed attempts. Project
complete mandatory matrix plus checks before starting each stage. If a cap cannot
fit, stop that stage and ask for a concrete revision; no partial matrix speed claim.
No new permission needed for routine choices inside this approved architecture,
qualified isolated fixes, scoped tests or preserving an unadopted prototype. Major
contract/ownership changes beyond this plan require an amended critique/approval.
No engine migration or GPU run is implied by a research recommendation.

Deliver source preimage/postimage manifest, meaningful tests/fault evidence, per-run
full outputs/bytes/timing receipts, final report with outcome for each stage,
reconciled Gemini critique and factual A–J handoff. Preserve unrelated Bank work
and workers. Notify completion only when all approved required stages are resolved.


## Independent critique resolution

Gemini6a58a5dc45cb terminal succeeded/process_exit0/denied_actions[], no edits or
checks. Verified gemini-3.8-flash-high/reasoning_effort high. Raw result in
GEMINI_CRITIQUE.json. Codex checked all five findings against current code and
retained benchmark evidence; worker conclusions are not independent measurements.

1. Fsync amplification/recovery: accept measuring extra barriers, recovery-chain
validation and compaction costs. Reject milestone-only fsync: it loses previously
promised durable acknowledgements. The alleged guaranteed2–5s penalty assumes
5–10ms/barrier without host evidence; measured624fsyncs cost~0.10–0.13s TOTAL in
last qualified diagnostics. New barriers still must be measured; no guarantee of
success. Existing reader checks digest(observation) = SHA256(canonical_json(obs));
do NOT use digest(canonical_json(obs)) (bytes are not JSON objects). New internal
component/manifest hashes are versioned and distinct, old format reader retained.
Full reconstructed state equals legacy at every acknowledgement by oracle, and
exported canonical hash/envelope matches legacy at final boundaries.

2. Scheduler: accept head-of-line risk, explicit bounded retries/heartbeats and
buffered outcome recovery. Reject immediate failure/eviction to unblock publication:
that changes existing retry/retention behavior. Capture actual serial task-ID claim
order, restrict initial coordinator to fully pre-expanded finite4world manifests,
and preserve ordered publication. Treat20% as adoption gate only; failing it was
already allowed to retain single-worker default and proceed. No evidence establishes
SIMD/memory saturation or a guaranteed inability to gain20% on this Python-heavy
path; measure rather than accept the worker's prediction.

3. Matrices: accept need for explicit sample counts. Clarified B=two12world continuous
arms plus9short personal replays/6single-world overlap arms; not9x12world campaigns.
A=12complete records TOTAL, not12x2=24 (worker double-counted pairs). D=three4world
paired manifests. Keep caps/preflight reserves and failed attempts charged; do not
make C/D silently optional merely because a different stage consumed its own cap.
An unqualified prototype is explicitly reported and baseline retained; an exhausted
mandatory experiment needs a concrete revision, not invented completion.

4. Bitmap semantics: agree, already required in E. Extend tests with Required ANY
alternatives, unknown/pending threshold cases, incompatible anchors/borders and
equal-score deterministic ties. The243layouts/world figure describes an earlier
pilot, not a universal current V3 row count; current summaries/registry vary. Index
actual row IDs/coverage/scopes and count real rows/bytes, do not hardcode30features
or243layouts. Scorer/reference validation stays authoritative, no global world OR.

5. GPU scenario: agree all pasted rates/yields/packet/completion estimates remain
unverified. Reject worker's unconditional claim600M is impossible, speculative noise
cost dominance, arbitrary>70% branch-free-kernel gate, assumed survivor distribution,
and1.2million CPU-core forecast. Current~0.05world/s is a full four-native-thread
pipeline on this host, NOT per-core/fleet throughput. Kernel cost share, native
CPU work, transfer bytes, admission/quality, queue pressure and whole-path benefit
must be measured. No speculative fleet number is used as acceptance or projection.

No unresolved correctness disagreement after these amendments. Main open risks:
new checkpoint complexity may fail to pay off; true same-source starting-size
subset may be costly; two-worker queue ordering may limit throughput; bitmap/DuckDB
may save predicates but not full query time; other host work may contaminate samples.
The user approves these bounded investigations and qualification gates, not success
claims or live deployment. No significant implementation has started.
