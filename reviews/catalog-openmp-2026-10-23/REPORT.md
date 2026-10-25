# Catalog OpenMP and native tile batching — completed October 24, 2026

User approved the reviewed plan and two900s cumulative experiment allocations.
This work targets full-world enrichment; personal screening seeds/second and
catalog worlds/second are different work units. Database capacity/engine Step4,
GPU, new discovery campaigns, live harvesting and service restarts remain excluded.

## Implemented candidate

The existing source-bound native extension already supports OpenMP point loops.
No C/vendor/native binary/library/compiler change or installation was needed.
The candidate adds explicit per-handle Backend threads, an additive native bulk
refinement worker, and strict source/native/runtime/thread/quantum execution pins
for new versioned workspaces. Parent/child dispatch and durable checkpoint settings
are bound together; mismatched profiles cannot resume old checkpoints. Parent
runners require the pinned OpenMP environment before dispatch; launch tools set
it before importing native modules. Existing caller defaults, old root policies,
scalar/game-backed providers and historical saved data retain their meanings.

Tile calls process exact row-major logical points in bounded256/1024 quanta instead
of crossing Python/C once per block. Current selected quantum is1024. The generic
scalar tile oracle, complete tile representation, names/checksums, coverage,
lease fencing, acknowledged checkpoint boundaries and fsyncs remain. Numerical
libraries stay at1thread. One extraction child remains; the private single-seed
Realm sweep stays at1 because its parallelism distributes seeds rather than
points. This change does not create multiple writers or catalog worker processes.

## Native evidence and team choice

The host has18physical/36logical CPUs. Existing extension SHA:
`c18610aa8008a27eb130808b18d69099d023771182b55b8c731054883d765f63`;
libomp SHA:
`af4f16ce7fb34f8e444d328b105adead0b655768e32aadbf438972d8e79f92f6`.

Repeated24x4096-point component medians were0.456/0.225/0.117/0.062s for1/2/4/8
threads. Separately, one4096-point scalar tile took0.0404s versus0.0202s for bulk1.
These isolate batching from parallel native work and are not whole-pipeline speed.
Raw IDs and tile digests match for all tested heights/dimensions/seeds/teams.

Stable Mach thread identifiers and before/after user+system CPU deltas observed
1/2/4/8active threads in steady-state calls to the actual loaded native bulk kernel.
Requested settings alone are not the proof. First samples exclude newly created
threads absent from the initial snapshot. The initial probe used Mach port names
and inherited spin waits, and overcounted active threads in its first1thread
sample; it is retained but not used as exact team evidence. Corrected probe pins
KMP_BLOCKTIME0 and uses thread_identifier_info.thread_id. Source audit checks
pre-initialized dimension state and const noise/generator inputs with local buffers;
stress/parity tests supplement this audit rather than claiming to prove all races
impossible. End is outside the catalog activation scope.

Eight threads won the component test but the initial full pipeline pilot was
24.10s versus21.68s at4. Personal search was completed/CPU0% during these tests;
this was not competition with its34threads. Timing variation, serial work, memory
behavior and parallel overhead remain possible causes; the one pilot does not
identify a unique cause.

Three counterbalanced full sparse-world bulk1vs4pairs measured23.785→22.430s
median (5.70% less time). All three paired deltas favored4. Four threads therefore
passed the incremental>=5% selection gate and are the smallest of the repeatedly
qualified1/4thread teams within5% of the fastest repeated median. Two and eight
threads received single full screening pilots plus native correctness/component
coverage; they do not have equally replicated full-path selection medians. This
establishes a qualified four-thread recommendation, not an exhaustive global
optimum across all thread counts. Full baseline/candidate comparison:

| Complete fixed-work record | Current scalar/1thread median | Bulk/4thread median | Less elapsed |
| --- | ---: | ---: | ---: |
| Sparse saved world |25.443s|22.181s|12.82%|
| Dense saved world |26.747s|23.537s|12.00%|

Twelve complete real-production records cover two known worlds and three
counterbalanced pairs each, with native work, refinement, checkpoints, active
registry extension, V3 summaries, offers/retention and durable fresh-root publication.
Every expanded logical XYZ/dimension/raw native result and ordered work item is
checked; native answers are always computed. Scalar/bulk call grouping differs,
so new benchmark traces normalize logical points instead of weakening old traces.
Global clocks/resources are not patched. Local decision clocks freeze finite work;
wall timing remains real. Full manifests/observations/bundles match exactly except
independently verified new policy revision. No reduced coverage or changed budgets
manufactured the result. These are instrumented fixed-work times, not sustained
catalog throughput, fresh-wall-budget quality proof or incremental222world capacity.

## Review, corrections and verification

Plan critiqueacbde3258a66 and final source reviewf43be2dfaee7 both succeeded,
explicitgemini-3.8-flash-high/High, exit0/denied[], no edits/checks. Codex implemented,
reviewed and ran the tests. REVIEW.md and FINAL_REVIEW.md record accepted fixes
and source-based disagreements. Initial context-size rejection3626d1ff7d51 occurred
before model launch; packet trimmed before successful resubmission. No account
switch, quota bypass or permission bypass.

The first104test run missed a protocol1 regression because the runtime's installed
seed_runtime.pth prepended primary checkout paths in some subprocesses. A gated
isolated sitecustomize hook now selects candidate for test subprocesses, is never
installed/delivered, and reproduced the actual NameError red. The fix restores
protocol1's original Backend call. New bulk timeouts now acknowledge partial-world
checkpoints normally while leaving tile claims fenced until expiry. Parent runtime
environment mismatch fails explicitly rather than changing an initialized runtime.
Inherited provider __exit__ already closes handles; inverted bounds are already
rejected by make_tile before native work; no fixes were made for those reviewer
claims. Existing process-global default semantics were preserved deliberately.

All113checks pass21.58s on the actual isolated candidate, including original
native/runtime guards, tile equality, profile/configuration/pin rejection,
profile-change/downgrade rejection, legacy process recovery, deadline handling,
claim fencing and native handle lifetime. A real4thread process hits its unchanged
aggregate1CPU-second hard limit, retaining its valid checkpoint and fenced tile
claim; another worker recovers after expiry. CPU allowances are not multiplied by
thread count. One pre-existing fork-after-threads test emits its existing Python
DeprecationWarning; it passes.

The12record performance matrix uses the preserved pre-review-fix source under
external timed-source/TIMED_SOURCE.json. Successful protocol2 sampling is unchanged
by the narrow error/legacy/environment repairs. Final complete sparse and dense
replays on repaired source pass all work/output oracles; their outer supervised
times are24.71/25.15s. This source distinction is retained, not relabeled.

## Parallel personal search and catalog

Synchronized private controls passed: three counterbalanced triples of
personal-only, personal+bulk1catalog and personal+bulk4catalog (nine262144-input
replays), with actual native batch overlap recorded. Personal uses34OpenMP threads;
its known inputs, durable ranges/decision receipts and retained records must match
across arms. Two actual HTTP query streams accompany each active-catalog arm;
request deadlines/cache misses and overlap are recorded. The real personal run
and paused live catalog are not restarted or resumed.

The four-thread profile passed the<=5% incremental personal-throughput loss gate:
paired losses versus1thread were-4.77%,-0.18%,+0.77%, median-0.18%. Negative values
are not evidence that catalog threads accelerate personal search; these are short
controls with ordinary variation and different query/projection warm histories.
The first one-thread arm had colder projections; all12requests were result-cache
misses. Three counterbalanced orders reduce, but do not eliminate, cache/order bias.

| Private control | Median personal seeds/second |
| --- | ---: |
| Personal alone |70,929|
| Personal + bulk1catalog +2query streams |65,379|
| Personal + bulk4catalog +2query streams |66,767|

Thus personal+catalog4+queries was about5.9% below the personal-only median in these
controls, with no measured extra slowdown from4versus1catalog threads. All personal
seed/range/count/retained-record fingerprints matched within each cohort, including
its real predicted survivor. All12queries returned200 and finished below10seconds;
the slowest was6.70s, with wall time including HTTP/IPC. Actual native point-call
overlap was recorded in every active arm. The barrier aligns dense-refinement
activity, not every extraction phase or a sustained campaign. Aggregate native
call overlap is only part of each interval; checkpoint/Python work also runs.
The live search was never restarted. No automatic thread-mode switch occurs inside
jobs or on resume; one thread remains an available conservative choice.

## Delivery status

Six source/test files are integrated with exact primary preimage checks:
backend.py, catalog/automation.py, catalog/harvest_native.py, new
catalog/native_execution.py, newcatalog/refinement_worker_fast.py and
newtests/catalog/test_native_execution.py. Full paths and old/new hashes are in
DELIVERY_MANIFEST.json. Native/vendor/binaries and frozen policy/oracle modules
are unchanged. Final integrated115native/configuration/recovery checks passed21.85s,
then45serving/queryworker/startup/publicHTTP checks passed20.01s. The inherited
fork-after-threads warning remains a passing existing test. Eight saved worlds additionally produced16complete4096point tiles across both
catalog dimensions (65,536logical points per arm), with scalar/bulk1/bulk4tile
bytes/digests exactly equal; this is component qualification, not16full extraction
runs. Final read-only integrity receipts accompany these results.

Fresh private profilesnative-1andnative-4 are source/runtime/policy bound and
paused with zero jobs. PREPARED_PROFILES.json records their absolute paths and
policy IDs. configure_profile.py creates only a fresh paused workspace and never
starts harvesting; OPERATIONS.md documents process environment and selection.
These are ready configurations, not a data migration or resumed campaign.

Final preservation receipt checks694baseline files: only3declared existing source
files differ, no missing files. All6delivery hashes match; native/vendor bytes,
live harvest logical rows, old configuration, catalog.sqlite/pilot.sqlite file
hashes and current snapshot remain unchanged. Personal8918 completed, catalog36961
paused/zerojobs, Vite17880 remain the same processes. The old live root retains
its historical execution configuration. There were no service restarts, database
engine experiments, new seed discovery campaigns, commits or pushes.

Cumulative qualification/full-path allocations and actual process-tree RSS are
recorded in BUDGET_RESULTS.json. Setup, probes, all timing pilots, fresh trace
acquisition, twelve-record matrix, nine coexistence controls, profile preparation
and saved-world qualification are charged. No ledger resets or cap increases.
Correctness test commands have separate bounded timeouts. Failed correctness
checks and both test-import versions are retained externally. Model execution
had no wall deadline; worker commands/checks remained constrained.

Large exact source snapshots, archived timed candidate, complete native traces,
full manifests, private replay roots and persistent ledgers remain in
/Users/lucasraicu/Downloads/minecraft-catalog-openmp-20261023/. Compact receipts are
copied beside this report. No untraced sustained throughput or database/GPU bound
is inferred. Remaining serial costs include checkpoint encoding/copying, Python
refinement bookkeeping, summaries and publication; OpenMP does not remove them.

Final cumulative experiment totals: qualification403.009s/900s; full-path/coexistence505.221s/900s. Peak supervised owned-treeRSS0.645GB, below4GiB; no running ledger entries.
