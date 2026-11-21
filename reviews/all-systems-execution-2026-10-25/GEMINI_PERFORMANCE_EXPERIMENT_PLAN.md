# Gemini execution plan: fastest verified COW persistence combination

Date: 2026-10-26
Owner: Gemini executes in isolated snapshots; Codex independently reviews results before integration.
Status: PLANNING HANDOFF. No experiments or implementation authorized merely by reading this file. The user will supply this plan to Gemini. This document does not change the bank/economy product rules, approve live deployment, or grant a larger native-test budget.

## 1. Objective and exact deliverable

Find the fastest **correct, reproducible combination among the variants actually tested** of the five optimizations below. Produce the winning patch, complete correctness evidence, raw native timing samples, a comparison table, and a deployment-independent recommendation. Do not promise that a passing combination exists or claim an untested global optimum.

Required native transaction limits remain:
- Synchronous transaction p95 <=25ms for EACH population, EACH confirmation run.
- Synchronous transaction max <=50ms for EACH population, EACH confirmation run.
- Notification p95 <=10ms.
- Zero watchdog timeouts, zero accounting/custody violations, zero unexplained readback/recovery failures.
- Full 16-,64-,256-account qualification, all11 workflows,5 samples/workflow =55 samples/population/run. Preserve165 samples per complete three-population series.

If the fastest safe candidate misses these limits, report BEST_SAFE_BUT_GATE_FAILED, its measured shortfall, and a concrete architectural alternative. Do not raise the limits, shrink the fixture or silently proceed with production financial implementation.

## 2. Starting evidence and source authority

Read these first:
1. `reviews/all-systems-execution-2026-10-25/ARGON_REVIEW_TAKEAWAYS.md`
2. `reviews/all-systems-execution-2026-10-25/ARGON_COLD_CACHE_REPRODUCTION.json`
3. `reviews/all-systems-execution-2026-10-25/ARGON_WORKFLOW_TIMINGS.json`
4. `reviews/all-systems-execution-2026-10-25/cow16_native_prefix_root.json`
5. `reviews/all-systems-execution-2026-10-25/PERSISTENCE_ARCHITECTURE_AMENDMENT.md`
6. `reviews/all-systems-execution-2026-10-25/STORAGE_AMENDMENT_APPROVAL.md`
7. Repository `AGENTS.md` and current `CODEX_HANDOFF.md`; reconcile their historical entries with actual files, Git state and worker state.

Latest native16 evidence:55 samples, median34ms,p95 74.6ms,max82ms; no reported accounting errors in those samples. Return-manifest updates cost median76ms,max82ms. The latest candidate has NOT been qualified at64/256. Earlier complete-series results belong to older bundles.

The existing accounting result misses a reproduced cold-cache case: an actual segmented job holding10coins with a root declaring0 passes the cold conservation check, then fails after loading the same job. A correctly declared10coin hold can fail cold and pass warm. Fix this before ranking ANY candidate.

The previous98.22% saving concerns checksum code units on repeated large-record prefixes, not total transaction latency. Argon's28–33ms and<0.1ms estimates are hypotheses, not acceptance evidence. Its2400*2+120<4096 arithmetic is false. UTF16 string length is not UTF8 byte length.

Relevant prototype source is under `server-addons/economy/tools/qualification/cow/`:
- `gateway.mjs`: staging, logical cache, conservation, intent/final commits.
- `tree.mjs`: verified page cache, boot builder, leaf/index packing and path copying.
- `segmentation.mjs`: checkpoint hashes, chunk sizing/encoding and segment reuse.
- `publication.mjs`: immutable encoded roots, ordered publication and recovery.
- `gc.mjs`: current/previous/audit/in-flight pinning and incremental collection.
- `staging.mjs`, `workflows.mjs`: fixture and mutation workload.
- `../persistence_envelope.mjs`: checksum/UTF8 functions and fixture ceilings.
- `server-addons/economy/tools/bedrock/cow_persistence_probe.js`: native measurement.
- `reviews/all-systems-execution-2026-10-25/run_native_probe.py`: disposable runner and aggregate validation.

Production `server-addons/economy/src/core/` remains read-only throughout this campaign. Do not implement the production ledger, change fees/lottery rules, edit the unrelated combat plan, or remodel a live world.

## 3. Execution preparation and ownership

Before starting, capture HEAD, dirty-file hashes, source-bundle SHA256, dependency-manifest SHA256, BDS image digest, host resource allocation and native budget. Preserve all user changes and other workers' files. Use isolated snapshots containing relevant uncommitted changes; never reset/stash/clean the primary repository.

Use Gemini High. At most4 workers concurrently, with disjoint writable ownership and exact command allowlists. Model completion is not proof of execution: inspect process exit, actual changed files, permission failures and acceptance output. Stop on authentication/quota errors; do not switch accounts or bypass permissions.

Suggested waves:
- Preparation owner: mandatory correctness/instrumentation baseline and experiment driver. Complete and freeze this baseline before optimization workers fork it.
- Worker S: segment memoization A; owns `segmentation.mjs` and its new focused tests.
- Worker G: owned structural sharing B and aggregates E; owns `gateway.mjs` and separate new tests. Implement B and E as independently selectable options, not an inseparable patch.
- Worker T: verified boot cache C and encoded node reuse D; owns `tree.mjs` and separate new tests. C and D must be independently selectable.
- Coordinator: integration, shared constants/publication changes if needed, probe/runner/config manifests, native scheduling and evidence. Only coordinator builds the combined bundle after integration to avoid stale competing bundle writes.

Do not overlap modifications to shared existing tests. New test files should be discovered by the actual runner. If a worker needs another owner's source, request a bounded follow-up assignment instead of editing it.

Before each coding dispatch, verify native file reads, an owned-file write, dependency availability, and an allowed acceptance command in that exact snapshot. Preflight commands must also be in permitted_commands. Do not send implementation workers with read-only grants or interactive permission dependence.

## 4. P0: mandatory correctness baseline, excluded from optional factors

P0 is common to every experimental variant, including the reference baseline. The old buggy candidate remains historical evidence only and cannot win.

### P0.1 Logical cache hydration
- Logical account/job/lottery cache values must be verified records, never unrecognized segmented descriptors silently skipped by a direct scan.
- Either hydrate records during bounded boot or use a single verified accessor in all logical scans. Measure initialization cost and memory; do not create an unbounded synchronous startup task.
- Resolve and verify referenced segments, exact lengths, checksums and record identity before treating their balances as authoritative.
- Missing/corrupt segments must fence or reject; never substitute zero balances or zero liabilities.
- Reproduce both cold/warm job cases from ARGON_COLD_CACHE_REPRODUCTION.json, then prove identical correct results before and after hydration.
- Add equivalent segmented accounts and lottery claim/round cases, including records crossing4KiB,16KiB and configured segmentation boundaries.

### P0.2 Preserve established recovery safeguards
Test current and previous roots after restart with all caches cleared, then run GC. Both roots and all referenced pages/segments must survive. Test missing/incorrect embedded root identity, stale descriptors, current/previous/audit pins added during sweep, unfinished intent, ambiguous writes and rolled-back world snapshots.

Ordinary draft cancellation discards only the in-memory draft. It must not erase published INTENT or rewind authoritative metadata. Explicit recovery requires proof appropriate to custody effects. Do not infer that an incomplete transaction is safe to refund or roll back.

### P0.3 Correct timing instrumentation
Use identical boundaries in baseline and candidates:
1. Start timer before transaction draft creation and required validation.
2. Stage intent.
3. Write/read back intent children and root; publish/read back intent metadata LAST.
4. Execute the required post-intent conservation verification.
5. Stage final mutation and any required native custody work represented by the fixture.
6. Write/read back final children and root; publish/read back final metadata LAST.
7. Execute the existing notification claim/write/readback work inside its established span.
8. End timer only where the approved original end-to-end span ended.

No yields inside this business span. Do not move existing safety work outside it to produce a passing number.

Record nonoverlapping elapsed intervals for intent drafting, intent publication, post-intent validation, final drafting, final publication and notification. Nested profiles may split encoding, UTF8 measurement, checksums, tree traversal, readback and cache promotion, but label them inclusive/exclusive. Never sum a nested interval with its parent. Do not label all drafting as cloning. Compute residual only from genuinely disjoint intervals.

Use the supported native clock with disclosed resolution. Zero milliseconds may mean below resolution; an unavailable clock must not be represented as measured zero. Record both UTF16 code units and actual UTF8 bytes for microbenchmarks. Use matching inputs and iteration counts, warmups, alternating order and raw samples; no assumed per-KiB cost.

Keep pre/post full reference audits at their established positions. An optional incremental checker must satisfy the same in-span safety obligation; the independent full oracle is additional validation, not a substitute for removing checks.

## 5. Five independently selectable optimization factors

Each factor is OFF in corrected baseline B0. Existing exact-parity checksum and prefix-checkpoint optimizations already present in the input remain common baseline features. Every variant must log the exact five-bit factor mask.

| Factor | Change | Proof required | Primary files |
|---|---|---|---|
| A | Memoize verified unchanged segment encodings, offsets and byte lengths; skip splitting/re-encoding unchanged chunks when exact content and metadata permit | Exact segment content/readback, totalSegments/index/recordKey consistency, tail growth/shrink, cache isolation/eviction and all escape/Unicode cases | segmentation.mjs |
| B | Share gateway-owned deeply immutable subtrees while cloning untrusted mutable input | Caller objects remain unchanged; shallow-frozen parents with mutable children cannot bypass isolation; staged raw and logical record stay identical | gateway.mjs |
| C | Promote boot-created pages to the verified page cache after exact successful readback | Never cache unverified/unpublished pages as authoritative; store/root identity, bounded eviction, cold restart and corruption remain correct | tree.mjs |
| D | Reuse canonical encoded entry/node fragments and exact byte metadata | Byte-for-byte equivalence with the reference serializer for supported schema; correct escaping/property ordering/omitted values and hard ceilings | tree.mjs |
| E | Maintain revision-bound verified financial aggregates and validate touched-record deltas | Independent full-scan oracle agrees at every phase; all update/delete/recovery paths covered, safe sums and stale-cache rejection | gateway.mjs |

### A details
Reuse only when allocator/store context, existing descriptor, record key, chunk index, total segment count and exact chunk content agree. Retain required storage existence/content readback. Tail length changes can alter chunk count or wrapper metadata and must invalidate affected cached encodings. Cache entries must be bounded in records AND retained bytes, scoped to the correct store/lifetime, and discarded safely on restart/eviction. No WeakRef dependency is necessary.

If replacing trial serialization with calculated JSON size, count exact UTF8 plus JSON escaping, key escaping, control characters, surrogate treatment and numeric metadata digit lengths. Preserve a final exact serialized-byte ceiling assertion until equivalence is thoroughly proven. Do not assume2400characters fit4096bytes.

### B details
Object.isFrozen is shallow and is NOT proof of trusted deep immutability. Use an internal ownership/immutability mechanism or verified gateway-produced objects. Clone untrusted input; never freeze the caller's original object merely to save copying. Cover getters, toJSON behavior and unsupported data by either strict schema rejection or reference-equivalent handling. Do not let staged records differ from their persisted pre-encoded representation.

### C details
Do not prewarm selected benchmark records differently across variants. C may change normal boot cache population; measure that startup/memory tradeoff separately. Run both normal initialized and deliberately cold-cache regimes. A boot-cache win must not hide slower or unsafe recovery.

### D details
Cache metadata must not become trusted user-controlled record fields. Avoid leaking helper fields into authoritative JSON. Encode keys/categories with canonical JSON escaping, never raw interpolation. Validate both leaf and index nodes, split/merge/root-depth changes, segmented descriptors and corrupt cached lengths. Keep default4KiB target,16KiB hard page ceiling, strict<30000-byte property guard,fanout16/depth4 for this experiment. Page-size tuning is a separate proposed factor requiring a revised matrix and envelope proof.

### E details
Initialize aggregates from a verified full state. Maintain C(account available+pending), J(actual funded job liabilities), and all components of L, B and R with checked integer arithmetic. Tie aggregate versions to committed roots/drafts; handle repeated changes to one record, deletions, cancellation, expiry, refunds, winner claims, failed publication, intent-only restart and explicit recovery. Intent checks use the actual intent snapshot, not future final draft values. Validate all touched record fields and headroom. A stale or invalid aggregate must trigger a full verified rebuild/fence, never a guessed total.

Run the slow independent oracle alongside the candidate for correctness comparison outside the timed production-style check, while retaining the complete candidate safety check inside the same end-to-end span. Clearly report this distinction. Do not simply disable the original audit without an equivalent validated replacement.

## 6. Required correctness and adversarial matrix

Run the full current discovered qualification suite, not a hardcoded old test count, for each build. Verify discovery includes every new file. Also run actual host collector Python tests. Baseline suite counts in prior reports are historical, not a target to preserve by skipping cases.

For EACH of32 factor masks run at16/64/256 in deterministic Node tests:
- All11 workflows x5 repetitions and exact C+J+L+B=10R at every required phase.
- Exact-once job rewards, pickup with no extra money movement, ticket cap/replay/closed round, offline winner claim, tax carry and fee routing.
- Full162-item manifest; beginning/middle/end edits, no-op update, longer/shorter tail, segment-count changes, Unicode/quotes/backslashes/control characters/lone surrogates, long escaped keys and boundary metadata digits.
- Cold startup and cache warmup produce identical logical values and invariant outcomes.
- Cache eviction, reset, interleaved store instances, aborted candidates, alias mutation and stale-revision rejection.
- Differential final logical state against B0; byte-identical serialization where promised. Where physical page layout differs, prove equivalent logical state and exact checksums rather than claiming identical bytes.
- Dropped writes, throw-before-write, write-then-throw, mismatched readback and corrupted JSON/checksum at child/root/meta boundaries of both commits.
- Cold restart after each boundary and GC with current/previous/audit/in-flight pins. No deleted live records, lost unresolved evidence, duplicated payments or recreated items.
- Positive and negative integer limits; malformed records, missing segments and incompatible schema fail closed.
- Multiple operations queued in the same tick are serialized correctly; input replay cannot cause additional mutation.

An optimization that fails any relevant correctness case is disqualified regardless of speed. Preserve the failure artifact, fix it in isolation and rerun all affected masks. Do not weaken an assertion merely because an optimization fails it.

## 7. Reproducible experiment matrix and controls

Use32 masks00000 through11111 for A/B/C/D/E. This is a full factorial experiment over these five concrete implementations, not every possible architecture.

Mandatory controls:
- Corrected baseline00000 and every candidate start from the SAME pinned source/dependency/fixture version except their declared factor mask.
- Freeze generated bundle hash after integration. No rebuilds during a series. A changed source or bundle invalidates that series and requires a new ID.
- Same BDS image digest, CPU/memory limits, host setup, world seed/level.dat, fixture sizes, player-free state and scheduler timing.
- Native runs sequential under the existing global BDS lock. No concurrent Node builds, other benchmark containers or heavy local jobs while timing. Record unavoidable host interference and rerun affected comparisons.
- Never delete the lock or restart unrelated/live processes.
- Use a fresh marked disposable fixture per run. Keep source world and user assets immutable.
- Keep warmup procedure identical and outside the timed samples. Record initialization and cold first-use separately; no selective warmup of candidate-only caches.
- Record clock source, actual bytes, code units, cache limits/occupancy, peak memory, checksum/encode counts, read/write calls, GC work and fixture creation time.

### Screening
1. Complete P0 and record corrected baseline B0. Historical74.6ms is context only; do not compare a fixed candidate to a buggy baseline as the release decision.
2. Test all32 masks in Node at all3 populations, including the differential correctness matrix. Collect multiple identical repetitions for operation counts and local timings; use Node only to diagnose work and reject unsafe variants.
3. Run one native55-sample screening run for EACH safe mask at EACH population: up to96 runs. Randomize candidate order using a recorded seed; balance baseline placement across blocks so environmental drift is visible. Do not eliminate a safe mask solely because Node timings look slower: native runtime behavior is authoritative.
4. Record all raw samples by workflow, population and mask, including failed/slow runs. Keep cold first-use samples identified, never silently drop them from the established55-sample gate.

### Confirmation
5. Select up to3 safe native finalists by the rule in section9, plus B0 as control. Run2 additional independent repetitions for each at16/64/256: up to24 additional runs. Including screening, each finalist has3 runs x55 samples per population.
6. Alternate control/finalist order across repeat blocks. Report each run separately and pooled values only as supplements. Bootstrap confidence intervals by independent run/workflow blocks where feasible; do not pretend165 serially related samples are165 independent experiments. If order/noise changes the winner, collect another balanced repeat within approved budget or report INCONCLUSIVE.
7. For the selected candidate, run a sustained mixed-load qualification in five <=120sec disposable slices, each with a <=60sec measured load phase, retaining state within its OWN resumable fixture and checking restart integrity. Use deterministic mixed-workflow ordering, repeated return/recovery work, bounded offered load/backpressure, cache pressure and GC. Report throughput, latency, queue length, memory and errors. This is headless load evidence, not real-player concurrency certification.
8. Run up to6 focused native fault/restart/GC probes for the winner. Use the actual storage API fault adapter and preserved fixture; document which process-kill/disk-flush behaviors remain unproven. Do not corrupt a live world.

No pass may be inferred from one16-account run or from pooled medians. If a mask is invalid, state why and omit its unsafe native execution; do not quietly substitute a different mask.

## 8. Resource limits and existing commands

Existing shared native budget file:
`/Users/lucasraicu/Downloads/minecraft-all-systems-qualification-20261025/budget.json`
At plan preparation:1153.39 of1800seconds used;646.61seconds remain. Re-read before execution. That remaining allowance is INSUFFICIENT for this full factorial and confirmation campaign.

Proposed full campaign ceiling for review:19,800seconds TOTAL cumulative native budget, including existing usage. This is a proposed resource amendment, NOT an approval and NOT permission to edit/reset the budget file automatically. Worst-case planned131runs (96screen+24confirmation+5load+6fault) reserving130charged-seconds each is17,030seconds, plus existing1153.39 =18,183.39seconds, leaving1616.61seconds for repeat/overhead contingency under19,800. Per-run execution hard limit stays120seconds;130 is a scheduling reservation for observed startup/shutdown accounting overhead, not permission to extend a run. Stop early enough to preserve the remaining reservation.

Gemini must obtain the user's resource authorization before expanding that existing cap. If authorization is unavailable, deliver implemented/verified Node candidates and a clearly INCOMPLETE native campaign; do not call it the final best combination. Do not reset the budget to pretend prior usage did not occur. No dollar-price or elapsed-time promise is implied by this ceiling.

Existing repository-root commands to reuse after inspection:
```text
python3 reviews/all-systems-execution-2026-10-25/worker_check.py smoke
python3 reviews/all-systems-execution-2026-10-25/worker_check.py qualification-js
python3 reviews/all-systems-execution-2026-10-25/worker_check.py cow-runner-tests
python3 reviews/all-systems-execution-2026-10-25/worker_check.py build-cow-probe
```
Existing native runner entry points, coordinator only, sequentially:
```text
COW_SERIES_ID=<unique-variant-repeat-series> python3 reviews/all-systems-execution-2026-10-25/run_native_probe.py cow16
COW_SERIES_ID=<same-series> python3 reviews/all-systems-execution-2026-10-25/run_native_probe.py cow64
COW_SERIES_ID=<same-series> python3 reviews/all-systems-execution-2026-10-25/run_native_probe.py cow256
COW_SERIES_ID=<same-series> python3 reviews/all-systems-execution-2026-10-25/run_native_probe.py cow-aggregate
```
The placeholders above must be replaced with an actual safe series ID. These are existing interfaces, not a claim that the32-mask driver or sustained-load/fault modes already exist. Implement and test those campaign additions first, with exact owned paths and bounded command wrappers.

Archive each completed three-population series and its exact bundle before the next series overwrites the runner's current filenames. The collector validates against the expected current bundle; aggregate BEFORE swapping bundles. Historical revalidation must supply explicit archived bundle/level hashes, not bypass mismatch checks.

## 9. Winner-selection rule

Eligibility first: all correctness/differential/recovery cases pass, complete native receipts with correct mask/series/bundle/config/fixture identity exist, and no hidden unsupported capability or skipped test is represented as success.

For each eligible candidate, compute:
- S = maximum p95 across all populations and independent confirmation runs.
- M = maximum observed transaction latency across those runs.
- N = maximum notification p95 across those runs.
- Per-workflow tails, cold first-use cost, startup cost, memory, GC budget and sustained-load behavior.

A passing candidate must have S<=25,M<=50,N<=10 and pass the additional load/fault checks. Among passing candidates, choose the lowest S; then lower M. If differences are within measurement uncertainty, prefer fewer optimization factors, lower retained memory and simpler recovery. Reject material per-workflow or cold/restart regressions even if a pooled average improves; quantify and explicitly review any tradeoff.

If no candidate passes, still identify the fastest eligible safe combination as BEST_SAFE_BUT_GATE_FAILED. Give the measured remaining bottleneck and a specific proposed architectural change. Production financial implementation stays blocked. If a potentially winning combination was not tested or results are too noisy, label the selection provisional.

For each factor in the winner, provide an ablation result comparing the winner with that factor OFF. The full matrix should supply the screening evidence; confirm uncertain interactions within the approved repeat budget. This prevents selecting unnecessary complexity based only on individual-factor wins.

## 10. Required artifacts and acceptance checklist

Create an isolated campaign directory such as `reviews/storage-performance-campaign-2026-10-26/` containing:
- `EXECUTION_MANIFEST.json`: source/dependency/image/world hashes, actual approved budget, machine/runtime setup, factor definitions, deterministic seeds and ownership.
- `P0_CORRECTNESS_RESULTS.json`: cold-cache reproduction before/after, fault/restart evidence and corrected instrumentation definition.
- `variants/<mask>/`: patch, exact changed-source hashes, options, build hash, Node correctness and operation-count results.
- `native/<mask>/<repeat>/<population>/`: immutable host result, raw receipt, raw timing samples, logs and resource usage.
- `COMPARISON.csv`: mask/population/run/workflow/sample counts/p50/p95/max/notification/startup/memory/read-write-byte metrics and eligibility status.
- `COMBINATION_EFFECTS.md`: individual factors, interactions, ablations and justified rejections.
- `WINNER.json`: exact mask, source/bundle hashes, scoreS/M/N, all gates, uncertainty and status PASS/BEST_SAFE_BUT_GATE_FAILED/INCONCLUSIVE.
- `FINAL_REPORT.md`: concise findings, actual tests run, failures, fastest safe tested combination, limitations and next action.
- `winning.patch`: only the selected source changes and necessary regression tests, reviewed independently before integration.

Required before declaring finished:
[ ] P0 cold/warm accounting bug fixed and tested for all monetary record categories.
[ ] Every planned safe factor mask tested or explicitly accounted for as incomplete/disqualified.
[ ] Required phase checks stay inside unchanged transaction boundaries; timing attribution is honest.
[ ] Full fixture capacity and byte/depth limits preserved.
[ ] Actual runner discovers and executes every added test; no silent zero-test success.
[ ] Complete matching native evidence for all populations and confirmation runs.
[ ] Failure receipts preserved; no stale PASS artifact or omitted outlier.
[ ] Selected combination passes safety, restart, GC, memory and sustained-load checks.
[ ] Threshold outcome stated accurately; no forecast substituted for a measured pass.
[ ] No live deployment, financial-core implementation, unsolicited push or original-asset overwrite.

## 11. Prompt to give Gemini with this plan

“Execute this persistence performance plan in isolated, explicitly scoped Gemini High worker waves. First verify the repository state, reproduce and fix the mandatory cold-cache correctness issue, and freeze the corrected measurement baseline. Implement the five independently selectable factors and run the full correctness/differential matrix. Honor the existing native budget and request the explicit resource amendment before the larger campaign. Run native experiments sequentially with immutable evidence, select the fastest safe combination using section9, and return the winning patch plus complete results. Do not claim the25ms gate passes unless all required native runs prove it. Keep production financial source, live worlds and unrelated combat-plan work untouched.”
