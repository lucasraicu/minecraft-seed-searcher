# CPU performance steps 1–3

Status: APPROVED by user “Yes go ahead” on October23; implementation underway.
High worker8861616f1ca9 succeeded/exit0/denied[]; see REVIEW.md for accepted
corrections and rejected suggestions. Steps1–3 and conditional catalog-only adoption
are approved; step4 stays excluded.
User scope: “Perform your fixes and do everything in your order from 1 to 3 but
no 4 yet.” This authorizes preparation of these deliveries. The concrete significant
implementation plan still follows AGENTS.md's critique/approval sequence.

## Objective and boundaries

Produce a truthful full-production baseline, fix and qualify the additive CPU
accelerators, and reduce uncached catalog decoding/scoring costs. Execute in that
order. Preserve discovered seeds, current SQLite databases, historical snapshots,
policy identities, exact ranking, completeness/unknown semantics and durable resume.

Excluded: step 4's writer/capacity/engine benchmarks, database replacement or seed
migration; GPU work; new discovery/BDS campaigns; frontend redesign; public hosting,
billing, commits/pushes and unrelated cleanup. Application lifecycle/recovery tests
needed for steps 1–3 remain in scope; they are not a storage-capacity study.

Current state: HEAD a5374ea with extensive inherited uncommitted changes. Personal
PID8918 is completed; catalog PID9200 paused; Vite PID17880 present; zero workers
active at preflight. Recheck before execution/adoption; current facts supersede this
snapshot. Canonical catalog has222worlds/54615summaryrows/109918memberships.

## Ownership, isolation and resources

Codex owns implementation, measurement, integration and rollout. One Gemini High
worker critiques this plan; a later independent High review examines final source
and evidence. Additional implementation delegation is optional, at most two workers
with disjoint paths; no recursive delegation. Every worker gets exact commands,
ownership and acceptance checks. Failed permissions are surfaced, not bypassed.

Before edits, checkpoint relevant dirty source/tests and establish source hashes in
an isolated checkout including relevant uncommitted files. Use the verified fixed
Python/SQLite runtime and explicitly bound native binaries; establish child import
paths without changing primary dependencies. Reuse the verified catalog-copy and
prior receipts only after hashes/source identities match. Large evidence belongs in
`/Users/lucasraicu/Downloads/minecraft-cpu-steps123-20261023/`; concise plans/reports,
tests and reusable harness code remain in the repository.

Independent benchmark ledgers: step1 full-record baseline/replay750s (user explicitly
approved600->750s after first exact replay; consumed time is preserved); step2 paired
candidate qualification/performance600s; step3 serving experiments900s. Failed or
aborted trials and necessary timed preparation count; no reset or automatic second
allocation. Trace acquisition, corpus selection/materialization and failed trials
remain charged; they are not moved outside the stopwatch to make the budget fit.
Reserve time for final complete pairs, stop early if completion cannot fit.
These are measured experiment wall budgets, not model execution deadlines or
promised total task duration. Tests have separate bounded per-command timeouts.
Up to4GiB aggregate owned RSS and6GiB new scratch/derived evidence; monitor parent
and children externally, cap output, stop rather than silently relax limits. Do
not run competing timing experiments simultaneously. Exceeding limits leaves honest
partial/no-go evidence and requires a scope decision, not adoption.

## 1. Full-production baseline — medium/high complexity

Files: new `reviews/cpu-steps123-2026-10-23/production_benchmark.py`, work-manifest
helpers and focused tests; reuse prior manifests/receipts after verification.
`harvest_native.py`, `automation.py`, `realm_evaluation.py`, extraction, refinement,
products/retention/publication are inspected to drive their actual call paths.
Benchmark-only wrappers/hooks are preferred; any necessary application hook must
default to no change, remain off for live services and have a parity regression.

Run bounded replays of already-known worlds through actual configured extraction
and the automation pipeline into private roots. Include spawn estimation, native
inventory/sweep, height planes, larger-Realm evaluation, refinement, progress
checkpoints, active-registry extension/V3 summaries, product evaluation, offers and
publication. Establish timings before any accelerator fix or dispatch change.

Trace exact native request identities/coordinates, selected candidate centers and
nested predicate visits, refinement requests and completion dispositions. Freeze
two existing-world cases covering differing structure density/spawn/extension
behavior; choose from saved data, not fresh discovery. One trace acquisition per
case is a measurement operation, never a timed speed claim. Identity-bind binaries,
sources, configuration, registry, calibration, sample lists and ordered work.

Replay finite recorded work through the actual stage functions, rejecting extra,
missing or reordered work. Every stage must be covered before calling it a complete
fixed-work record. Publish/checkpoint to private durable roots, not temporary gzip
as a substitute. Exclude only enumerated observational clock/resource fields from
semantic equality; preserve search-budget/unknown/completion flags. Record all
remaining full outputs/digests. Do not weaken live wall/CPU/work allowances to force
determinism. Instrumentation overhead and setup are reported separately.

Also measure real production-budget runs without tracing overhead. Equal elapsed
budgets are not equal work; differences in candidates/quality are reported explicitly.
Exact timing matrix: two frozen worlds x three pairs/world x two arms =12 complete
records, plus two charged trace acquisitions and two charged untraced production
calibration runs. Step1's timed arms are A/A repetitions of the same frozen source
and finite workload to establish reproducibility/variance, not a speedup comparison
between unlike harnesses. Step2 replaces one arm with the candidate on identical
work. At the prior isolated25s/record, step1 implies ~400s before setup/trace
overhead. The prior45s shared-load number is
not assumed to fit this allocation: timing requires an idle host/no competing
screening, and a pilot projects remaining cost before starting the matrix. If the
estimated complete matrix cannot fit the approved750s, stop/report before further trials;
do not silently reduce the cohort/pairs or reset the ledger. If full
fixed-work replay cannot be proved within the allocation, stop before making a
production speedup claim and report the exact missing gate. Keep the previous partial
V2 harness labeled as a component benchmark.

Outputs: baseline receipt, stage/work manifest, source hashes, full output oracles,
commands and a readable stage breakdown. Separate isolated and earlier coexistence
evidence; do not rerun personal screening unless a later change affects that path.

## 2. Correct and qualify CPU accelerators — medium complexity

Owned implementation: `catalog/summaries_v3_spatial.py`,
`catalog/realm_evaluation_fast.py`, narrow dispatch/configuration changes in
`catalog/automation.py` and `catalog/harvest_native.py`, focused tests. Existing
source-bound `realm_evaluation.py`, `summaries.py`, `summaries_fast.py`, retention
rules and native kernels remain unchanged.

First add the real-extension regression and remove the nonexistent Nether extension
lookup: validated extensions contribute Overworld samples only, with no extension
Nether samples. Continue strict validation; do not replace this with permissive
dictionary defaults that ignore malformed data. Audit candidate differences rather than
assuming the one-line fix establishes parity. Include Overworld-only extension,
null extension, active93-feature registry, variants, sparse/dense points, missing
coverage, duplicate coordinates, negative/edge coordinates, overlapping spawn/grid
anchors, absent calibration and deadline/work exhaustion.

Compare all summaries/sides/modes and ordered fixed Realm evaluations on eight
diverse saved worlds plus focused synthetic boundaries. Use complete bounded
search manifests for Realm; fixed centers alone are insufficient. Verify exact
outputs, declared incomplete states and no float approximation of ranking.

Add explicit new source-bound pins and validated dispatch for each accelerator,
including transitive helper/config/calibration dependencies. Old pin bytes retain
their meanings. Explicitly extend the strict allowed-option whitelist, pin validator,
configure(), policy-revision construction and child option propagation together;
merely adding a function/pin is insufficient. New configurations opt into the qualified implementation; existing
immutable roots are never relabeled. Unknown/corrupt pins fail explicitly. Saved
seed/data readers remain supported; no fallback from a broken new format.

Correctness on eight saved worlds is component replay (all summary rows and fixed
Realm work), not48 full extraction runs. Full-pipeline timing reuses exactly the
two-world baseline matrix: three counterbalanced pairs/world =12 complete records.
Both qualification and timing charge the step2 ledger; run a cost pilot and reserve
the full matrix before further optional exploration.
Report component, full-record and real-wall-budget quality effects separately.
Check resume/interrupted checkpoints and policy/config mismatch rejection. Integrate
only exact candidates with a reproducible material full-path improvement; otherwise
retain the correctness fix and report measured no-go, not a false speedup.

## 3. Reduce uncached serving costs — high complexity

Primary files: new `catalog/query_fast.py` for direct compact-block ranking;
`catalog/read_views.py`, `catalog/service.py`, `catalog/automation_query.py` for
dispatch/cache integration; `catalog/typed_projection.py`, `catalog/artifacts.py`
and `catalog/store.py` only as needed for validated offline derived publication;
focused query/lifecycle/HTTP tests. The existing exact scorer remains the oracle
and the reader for historical representations. No frontend changes are intended.

Reprofile the current miss path on the verified222-world copy. Separate verified
reads/hashes, decompression, JSON decoding, feature access, exact arithmetic,
ranking, display payloads and HTTP/IPC. Reuse prior failed typed artifacts and
lifecycle tests as evidence; never activate their slower implementation blindly.

Implement query preprocessing and direct access to immutable numeric blocks.
Apply same-anchor required predicates, completeness masks and biome-positive OR
semantics directly; preserve missing-witness pending states. Score/deduplicate
without rebuilding per-feature Python dictionaries for every anchor. Materialize
complete display records only for final winning/pending rows. Exact default-profile
units may be precomputed in source-bound derived views; Decimal contributions and
distance ties must retain original precision/order. No approximate top-K pruning.

Start with the existing qualified typed codec and compare direct block consumption
to current JSON scoring. Change layout/version only if measured decoding or footprint
requires it; bound feature arrays/offsets/integers and avoid unsafe writable aliasing.
Do not increase cache/RSS/time limits to manufacture a win. A source-verified
projection and immutable bytes remain authoritative; warm nonmatching queries must
still verify their bound sources.

If durable blocks are required to remove JSON reconstruction, build offline from
validated canonical projections and publish a separately versioned immutable
generation using the existing envelope/generation lifecycle. Explicitly cover
publication/reuse, source/payload binding, reachability/GC, historical pins, backup,
restart and concurrency. The earlier isolated typed lifecycle proposal is a
reference, not an approved patch. No unbound sidecar or query-time rebuild. New
artifact corruption fails closed; offline rebuild creates a new valid generation.

Acceptance: exact full ordered rows, witnesses, pending/unknown counts, rank keys,
request hashes, page cursors and all product primary/reserve lists versus the frozen
oracle. Test all sides/modes, required/preferred combinations, biome OR, mixed variants,
count overflow/domain boundaries, empty/nonempty selectivity, equal-score ties,
negative seeds/coordinates and unsupported data. Check corruption, eviction, restart,
concurrent readers and simultaneous result-cache misses.

Performance gate: three complete counterbalanced baseline/candidate service AND
loopback HTTP pairs over origin/broad/mixed/biomeOR/selective cases, with result
caches explicitly empty for miss trials. Also record first use, fresh-process and
two-worker startup, warm projections, cache hits and a bounded concurrent-miss test.
Keep startup5s, request10s and configured64MiB total cache/process limits, including
the existing32MiB read-view/32MiB result split. Stream immutable world/side blocks
rather than retaining the entire193MB corpus in RAM. Charge retained bytes to the
cache; do not treat mmap or NumPy views as unaccounted free storage. File-backed
writable aliasing after verification remains forbidden. Aim for
at least30% lower median broad and biomeOR misses, no unexplained>10% regression
on other cases, no added timeouts; timings are goals/acceptance, not guarantees.
Count offline preparation and derived footprint separately and in the experiment
ledger. If no candidate meets the gate, retain verified narrow improvements and
report the unresolved target; do not ship a slower format.

Reprofile current checkpoint copying/encoding as part of step1. Step3 may remove
measured redundant construction/copy work with a narrowly reviewed compatible
change, preserving every existing acknowledged checkpoint, heartbeat, fsync and
bounded replay quantum. No speculative checkpoint-format overhaul.

## Integration, final validation and adoption

Integrate only reviewed files, preserving unrelated dirty work. Run focused tests
per component, then the affected catalog/query/startup/HTTP/recovery suite and
relevant package/import checks once. Existing test failures are distinguished from
introduced failures; no golden/policy weakening. Inspect actual worker exits,
denials, checks and patches. Final High reviewer checks source and measurement
claims; Codex resolves disagreements and independently reruns necessary checks.

The existing live catalog generation stays pinned. Once serving acceptance passes,
prepare a source-hashed rollback capsule and private successor derived generation;
validate old/new request parity and unchanged personal data. First run a detached
successor service on an owned temporary loopback port and qualify its actual startup,
HTTP requests and rollback readability before stopping the existing catalog process.
Conditional catalog-only
adoption is part of this plan: only when automation remains paused/no work is active,
perform one controlled catalog restart onto qualified source/generation, preserving
all historical shares, ports and runtime. Verify actual HTTP and restore the capsule
if qualification fails. Do not restart personal/Vite, rewrite live old policies,
or resume harvesting. Accelerator dispatch is ready for new versioned workspaces;
no new extraction campaign is implied. If active work appears, defer rollout.

Report actual changes, before/after timings, failed experiments, retained limitations,
worker contributions and next actions. Update factual handoff A–J. Run the global
completion notification only after all requested deliveries and required checks
are actually finished; no notification at the planning/approval gate.
