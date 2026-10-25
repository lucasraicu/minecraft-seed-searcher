# Catalog native OpenMP and refinement batching

Status: APPROVED by user “Yes go ahead” after reviewed plan/caps were presented.
GeminiHigh acbde3258a66 succeeded/exit0/denied[]; resolution in REVIEW.md.
User requests progressing catalog ingestion to more native OpenMP threads, as in
personal search. Prior steps1–3 are complete; prior Step4/database capacity remains
excluded. User authorized progressing this direction, but AGENTS.md requires the
concrete significant plan to be critiqued and approved before implementation.

## Objective and evidence

Reduce full-world catalog ingestion latency using actual native OpenMP, with exact
sample/tile/observation/summary/product results and preserved durable recovery.
Avoid conflating personal seed-screening throughput with full enriched worlds.

Live preflight: HEADa5374ea, extensive inherited dirty work. Personal8918 completed,
catalog36961 paused, Vite17880 unchanged. No active Gemini workers/account pause.
Machine18physical/36logical CPUs. Existing _native extension is already OpenMP:
SHA c18610aa8008a27eb130808b18d69099d023771182b55b8c731054883d765f63,
libomp SHA af4f16ce7fb34f8e444d328b105adead0b655768e32aadbf438972d8e79f92f6.
Current catalog has no accelerators/derivation option; historical config stays so.

Measured candidate diagnostic21.43s/world: refinement8.15s, checkpoint4.42s (nested,
not additive), summaries2.52s, fresh-root publication1.52s. Latest full fixed-work
medians26.07/27.71s include trace overhead. Existing exact serving improvements
are independent and must remain untouched.

Source facts:
- backend.configure_native_threads() sets defaults for new native handles and
  rejects parallel use without an OpenMP binary. Backend methods hold a Python
  process lock; native loop threads execute inside a single bulk call.
- bridge.c ss_biome_points already parallelizes n>=256 via static scheduling and
  ctx->threads. Its dimension initialization is before the parallel loop. Existing
  _native source/binary need not change for the first implementation.
- harvest_native._child forces OpenMP/numerical env1, configure_native_threads(1).
- refinement_worker.execute_one -> sample_tile -> NativeProvider.sample makes
  up to4096 scalar CFFI biome calls per tile. It cannot use point-loop OpenMP.
- The private Realm prototype distributes seeds among native workers. Its catalog
  sweep receives ONE seed; increasing sweep threads alone wastes worker setup.
- save_checkpoint already hashes/embeds one canonical encoding and fsyncs through
  atomic_bytes. extract callbacks still deepcopy observations. Checkpoint timings
  include Python construction/encoding, not demonstrated SQLite commit dominance.

## Architecture and owned paths — medium/high complexity

Codex implements/integrates/validates. One Gemini High worker critiques this plan;
final independent High source/evidence review before integration/adoption. No
implementation workers unless useful later, at most two with disjoint ownership.

Primary paths: catalog/refinement_worker.py (new pinned bulk worker implementation
or additive refinement_worker_fast.py to preserve historical source), additive
catalog/native_execution.py for source-bound execution profile, narrow dispatch
and strict options changes in catalog/automation.py and catalog/harvest_native.py.
backend.py adds optional explicit per-handle native threads; omitted arguments keep
the existing default behavior. The new profile passes its setting explicitly into
every extraction/refinement/extension Backend handle without mutating defaults. Additive tests in
catalog and native parity tests. New bounded benchmark harnesses under this review.
Original refinement.py scalar oracle, frozen policy/summary/Realm/extract modules,
native kernels/vendor/binaries remain unchanged unless a demonstrated blocker
requires a revised plan. Never rebuild/overwrite the active native binary.

1. Checkpoint relevant current dirty source and tests in isolated reference and
   candidate trees. Reuse prior saved cohort/traces/catalog-copy only after their
   source/config/native identities match. No baseline rewrites or ledger reuse.
2. Add a strictly validated, explicitly versioned catalog execution option for
   native thread count and bulk refinement revision. Pin actual native binary,
   libomp, Python/backend/refinement implementation dependencies and quantum.
   Update allowed-option validation, configure/new policy identity, parent/child
   propagation, runtime preflight, durable job/resume binding and settings receipt
   together. Existing old/v1 pins retain meanings and old roots retain dispatch.
   New versioned private roots select qualified accelerators plus execution profile;
   never repin the live root or label old observations as a new generation.
3. Implement provider-specific native bulk sampling via Backend.biome_points for
   exact row-major tile coordinates. Keep the generic scalar/game-backed provider
   contract and oracle unchanged. Explicitly choose the native bulk implementation
   by the new revision; unsupported capabilities/corrupt outputs fail, no silent
   fallback. Bounded initial quantum256 or1024 (select by measured deadline latency),
   max4096 logical samples/tile. Check wall/CPU/deadline around each quantum; retain
   all tile names, unknown values, checksums, coordinate order and queue fencing.
   Preserve all acknowledged tile/checkpoint boundaries and flush/fsync behavior.
   Reuse the job's native thread setting for every provider-created handle, coarse
   and extension point batch. Numerical BLAS/OpenBLAS/MKL/Accelerate threads stay1.
   Keep one catalog extraction process and the single-seed private sweep at1;
   prevent nested OpenMP teams. This is not multiprocessing or multiwriter scaling.
   Reuse an already-open backend within the same seed/dimension/runtime only when
   measurements justify it and ownership/close/error paths are explicit. Borrowed
   handles are not closed by tile providers; owned handles close exactly once.
   Existing queue claims intentionally recover by fenced lease expiration after
   interruption. Preserve that contract; never cancel/requeue another claimant or
   silently add unfenced immediate lease release. Test pre/post-completion crashes.
4. Tune actual point-loop native threads1/2/4/8, keeping scalar baseline, bulk1
   and bulkN separate so batching and parallel gains are independently measured.
   Preserve all existing policy budgets, coverage, refinement tile order and
   completeness semantics. Do not reduce coverage to manufacture a speedup. Inspect fresh wall-limited runs for
   changed quality/work separately from identical finite-work comparisons.
5. Reprofile checkpoint work after batching. A narrowly compatible removal of
   demonstrably redundant construction in new owned code is allowed, preserving
   each callback/acknowledgement. Existing frozen extract.py stays unchanged; a
   delta checkpoint format, fewer fsyncs or changed replay quantum are excluded.
   If serialization remains dominant, report that residual rather than force a
   speculative format rewrite into this OpenMP task.

## Dependencies, independence and resource ownership

Configuration/identity and bulk-provider implementation must agree before any
pipeline experiment. Native point parity and pure profile validation tests can run
independently; comparable performance runs are serialized. Integration only after
file preimage checks and independent review. Isolated imports must explicitly
prepend source because fixed-runtime sitecustomize overrides PYTHONPATH.

Use the fixed Python3.13.15/SQLite3.54.1 runtime and current verified OpenMP binary.
External evidence: /Users/lucasraicu/Downloads/minecraft-catalog-openmp-20261023/.
Persistent new cumulative experiment ledgers (failures/setup charged, no resets):
- qualification+tuning900s: source/corpus preparation, real native scalar/bulk/thread
  checks, reproducible component and full-pipeline pilots, trace adaptation.
- full-path+coexistence900s: complete paired extraction/publication and personal
  coexistence controls; cost pilot reserves complete pairs before optional runs.
4GiB aggregate owned RSS,6GiB new scratch,4MiB per-process output; externally
supervised process-group deadlines <=150s per production record, bounded tests
<=240s/command. Do not run competing timing trials. Stop/report before an approved
allocation cannot fit; no automatic increase. Model execution has no time cutoff
per bridge policy; acceptance commands and experiments keep their explicit bounds.

## Correctness and acceptance

- Native scalar vs bulk1 vs2/4/8: exact raw IDs and complete tile bytes/digests,
  duplicate/unsorted inputs, negative/quart edges, seed extremes, Overworld/Nether,
  allowed Y extremes, empty/sub256/256/1024/4096 batches, cold and repeated handles,
  prior seed history. End remains outside the catalog product and is not activated.
  Inspect upstream const/mutable generator paths; do not assume shared generators
  are safe solely because an OpenMP pragma already exists. If race/ownership fails,
  stop that candidate rather than accept nondeterministic outputs or unplanned C
  changes. Source audit + repeated stress checks are required; successful parity
  alone is not proof of race freedom. Use the pinned binary with supported system
  native-thread CPU observation during sustained bounded bulk calls. Infer neither
  exact team size from total process threads nor OpenMP activity from requestedN.
  If actual native parallel activity cannot be established, report the missing gate
  and stop OpenMP adoption; no unapproved C ABI/getter/rebuild workaround.
  Actual emitted/observed team evidence must prove native parallel execution;
  a requested thread number alone is insufficient evidence.
- Preserve existing process aggregate RLIMIT_CPU=ceil(remaining world seconds),
  the120s maximum world wall allowance and600s campaign allowance; thread count
  does not multiply them. Report summed CPU and elapsed seconds separately. Test
  CPU-exhausted interruption and exact durable recovery. Do not reinterpret a
  successful shorter wall time as reduced CPU consumption.
- Deadline/cancellation, allocation/error/truncated batch, absent OpenMP runtime,
  invalid profile/pin/source, worker crash before/after checkpoint/tile completion,
  expired lease/fencing, resume duplicates, numerical-thread separation and
  shutdown/no orphan tests. Budget outcomes and incomplete states remain explicit.
- Reuse eight-world saved observations for component coverage. For full performance,
  two frozen known worlds x three counterbalanced baseline/candidate pairs =12
  actual complete records, including extraction/native work, refinement, original
  checkpoints, summaries, offers/retention and durable publication. Baseline is
  the latest qualified CPU implementation with scalar refinement/native1, not the
  slower pre-optimization source. Fresh roots on both arms; no live seed discovery.
- Bulk calls change CFFI grouping, so old exact call-boundary traces are not silently
  accepted or weakened. Verify expanded logical XYZ/dimension/native results and
  total ordered work; retain every search/completion/unknown/budget output. Original
  traces/oracles retained. Benchmark-only decision-clock adaptation must prove its
  work/clock meaning; elapsed times remain real and no native answers are cached.
  If complete comparable fixed-work cannot be established, no full speedup claim.
- Separate scalar baseline, bulk1 and bulk2/4/8 measurements. Run all inexpensive
  bounded component team sizes first; component speed is not full-path evidence.
  Full-path bulk1 vs proposedN pilots must establish repeatable incremental gains
  beyond observed variation before selectingN. If no multithreaded team shows
  >=5% repeatable full-path gain over bulk1, select bulk1 and report OpenMP no-go.
  A poor2thread result alone must not eliminate a potentially better4/8 team.
- Choose the smallest team within5% of the fastest measured full-path median.
  Adopt only a reproducible >=10% full-path improvement with exact outputs and no
  added deadline/recovery failures; otherwise keep a qualified narrow batching win
  and report unmet OpenMP/full-path gates explicitly. Do not promise a speedup now.
- Dedicated catalog profile (personal idle) may use the measured2/4/8 winner. Shared
  mode retains explicit1thread unless coexistence qualifies a higher fixed profile.
  No automatic profile changes inside a job; profile is pinned on job start/resume.
  No unsupported profile silently downgrades. Users explicitly select a dedicated
  profile; do not infer global CPU admission from a PID existence check.
- Coexistence uses short finite, previously benchmarked personal input cohorts in
  private roots: three counterbalanced triples of personal-only, personal+catalog1
  and personal+chosenN (nine short personal runs). Reuse the previously benchmarked
 262144-input cohorts; no new discovery. Benchmark-only barriers align these
 intervals with actual native parallel batch activity, not just process startup;
 record overlap of timed personal work, native batch phases and HTTP requests.
 Stop/report if meaningful overlap cannot be achieved within fixed allowances.
  Gate shared activation at <=5% incremental personal-throughput loss relative to
  catalog1, with exact retained records. This is a replay of known inputs, not a
  discovery campaign or a restart/modification of the live personal run. If it
  cannot fit, shared profile stays1 and the dedicated profile is labeled idle-only.
  Existing live query HTTP allowance10s/startup5s remain; bounded shared-load query
  checks detect oversubscription but do not reopen serving-format work.

## Integration and scope limits

Run focused native/tile/config/runtime/recovery checks, then affected tests once;
independent High final review and Codex verification. Preserve all inherited dirty
work, saved seeds, SQLite files, published shares/snapshots and existing serving
speedups. Produce commands, source/runtime/profile receipts, component vs full-path
vs wall-limited quality comparisons, failed attempts, resource usage and handoff.

No live harvesting resume/new campaign, changed active experiments, process restart,
new public deployment, database engine/capacity experiments (prior Step4), GPU,
new OpenMP library/compiler installation, commits/pushes or UI changes. Deliver
qualified code/profile and new private versioned configuration; live activation
needs an explicitly selected new harvesting workspace/campaign after qualification.
If existing OpenMP kernels suffice, use them; changing kernel/numerical policy or
adding many extraction processes requires revising the plan before implementation.
