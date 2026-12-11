# Codex plan review — Bedrock 26.70 Mansion, December 10, 2026

Reviewed the plan, both prompts and the lock at Claude's branch head `876f24c`, with implementation evidence at Codex's `9470c4a` (same code as `a7b632f`). The review has **6 blocking, 8 should-fix and 2 optional findings**. The blocking findings identify which steps need correction. The bounded table inspection used Python standard-library code. There were no builds, seed scans, benchmarks or server runs.

## Blocking

### B1 — M0 does not yet prove that the climate filter is necessary

`PLAN.md:44-54,68-72,135-136` uses containment of an allowed leaf's temperature and humidity intervals and coverage at surface depth. The search minimizes **six-dimensional squared distance to intervals** even outside their union, and an incoming cached leaf wins equal-distance ties (`vendor/cubiomes-bedrock/biomenoise.c:1453-1505,1557-1591`). The required centre quart is sampled at the grid's estimated-height-derived Y. Climate depth there is calculated from block Y and the local spline and is not identically zero. The separate height estimator uses the *start quart*, which can differ from the chunk-centre quart (`vendor/cubiomes-bedrock/finders.c:1862-1882`, `vendor/cubiomes-bedrock/generator.c:809-825`, `vendor/cubiomes-bedrock/biomenoise.c:1234-1254`). T/H being Y-independent does not make the winning leaf Y-independent.

I decoded `btree266.h:49-64` using its leaf tag and biome IDs. There are 7,776 leaves, including 172 Dark Forest, zero Dark Forest Hills and 40 Pale Garden. Every allowed leaf has T `[-1500,2000]` and H `[3000,10000]`. This verifies item 1 only. For item 2, derive a sound domain for all six coordinates at the actual centre quart, including depth and quantization, then prove that every excluded point has a strictly closer disallowed leaf than every allowed leaf. Equivalently, prove that no allowed leaf can tie for the minimum outside the box. If that proof is unavailable, use the unfiltered full viability check for the M1 baseline and omit this pre-filter in M1/M3d. The M0 empirical check should enumerate independent raw starts and compare against the untouched full predictor before either gate. Include negative coordinates, boundary values and Pale Garden/hillside fixtures. A sample supplements the proof.

### B2 — Dropping the audit can leave the Overworld generator partly seeded

The current survivor path with preflight enabled and a positive Mansion goal initializes Shift/Humidity and Temperature in `native/blueprint_dynamic.inc:983-998`. The audit then calls `applySeedPhase2` at `:1064-1073`. The fallback initialization at `:1140-1149` skips that same case, and `nb_pair` follows immediately at `:1151-1161`. Phase 2 seeds continentalness, erosion and weirdness and resets the noise type (`vendor/cubiomes-bedrock/biomenoise.c:922-939`). The height/biome sampler reads those channels. Simply bypassing the audit or deleting its block can reuse the previous seed's state or read uninitialized state.

Make generator readiness explicit before the first full biome/viability call, including when the climate pre-filter is omitted. Preserve the old audit path under the legacy rule. Test a cold first seed, mixed seeds in one worker, full and survivors retention, and the preflight-disabled path. Keep the informational Y=63 extraction in `native/blueprint_batch.inc:183-187` or provide equivalent evidence for both record reconstruction and replay (`src/seed_search/realm/native_batch.py:455-462`).

### B3 — M1 misses a native predicate and a downstream policy consumer

The stated nine count seven native and two Python locations by treating the audit as one. The audit actually has two comparisons, one in each compile branch (`native/blueprint_dynamic.inc:1051-1075`). The purported predicate at `:817` is a call to the centroid helper. The separate predicate at `:1259-1268` controls the event grid and is absent from the table. Counting the audit as two leaves eight native comparison sites plus two Python filters: native `:88,291,303,779,1060,1073,1263` and `native/blueprint_batch.inc:193`, Python `blueprint.py:98-107` and `native_records.py:41-47`. Climate gates at `:983-998` and the refinement reader's witness requirement at `:765` also need explicit review.

The relevant Python APIs do not currently take a Mansion policy. Dynamic native records call the Python evaluator through replay (`native_records.py:99-108`), and the persisted inventory/audit path calls `count_observation` again (`inventory.py:16-39,80-103`). A plan limited to the named three Python files can leave later inventory using the old rule or change historical records by following the active runtime profile. Thread the resolved policy through every Mansion observation and stored-config replay, update the file/ABI ownership list as needed, and exercise live native, independent Python, replay and inventory on the same natural fixtures. Use an explicit old default for records that lack the key. Also pin the candidate count, centre and radial key for a useful new Mansion near a capture boundary.

### B4 — M3b's cached biome lookup makes the proposed order non-equivalent as written

In `vendor/cubiomes-bedrock/finders.c:800-823`, the corners use independent lookups, then the interior walks X columns and reuses a `dat` leaf through successive Z cells, resetting it for each column. `climateToBiome` starts from that leaf and only replaces it for a strictly smaller distance (`biomenoise.c:1491-1506,1579-1591`). Reordering or passing NULL changes tie behavior in general. The table inspection found actual mixed-membership depth-0 ties in both tables. In 26.70, vector `(250,3000,-1100,2500,0,-9667)` has zero distance to leaves 230 (Dark Forest, ID 29) and 227 (beach, ID 16). In 26.52, `(2000,3000,-1100,2500,0,-9667)` ties leaves 225 and 162 with those same IDs. These are synthetic climate vectors, with no claim that a particular seed reaches them. They disprove a general order-independence argument based only on visiting the same coordinates.

Keep the original corners, approximate-mode exit and cached traversal as the oracle. Keep the legacy pre-1.18 branch unchanged. Either preserve each point's original tie semantics or use a preliminary rejection only when every minimum-distance biome at a probe is disallowed, falling back to the original traversal for all other cases. Drop M3b if an exact shortcut is unavailable. Test synthetic ties with opposite predecessor memberships, one-cell and uneven grids, negative coordinates, and all reachable callers. Direct callers are Shipwreck, Treasure, Village, Monument and Mansion (`finders.c:1692-1713,1759-1807,1847-1882`), with Village's MC_26_50 path bypassing the helper in both shipped profiles. Include indirect Monument checks where relevant.

### B5 — The heavy-job lock is unsafe across termination and legacy holders

For cooperative live wrappers, advertising the shared marker first and testing the exclusive directory second establishes exclusion: a shared job that passed the directory check has already registered before the exclusive owner can acquire and drain. A plain legacy `mkdir` holder skips the drain, however, so it can overlap a shared job (`lock.sh:7-12,26-52`). A killed exclusive wrapper can leave the directory forever. A killed shared wrapper can leave a child or grandchild running while its marker becomes invisible to `kill -0`. PID recycling can falsely keep a stale marker live. Simultaneous pending markers can also make contenders repeatedly back off. The script treats every `mkdir` error as contention, proceeds after marker creation failure, validates neither track nor poll settings, and has no wait/hold deadline. Ordinary child exit status is preserved by the final command. Missing arguments or infrastructure failures lack a dependable, distinct result.

Use shared/exclusive OS file locks plus two atomic slot locks per track, or another supervisor-owned mechanism tied to actual workload lifetime. The repository already uses `fcntl.flock` on macOS (`src/seed_search/realm/runner.py:39-71`). Explicitly supervise and terminate the whole job group, or keep ownership with the workload when the wrapper dies. Switch every heavy job to one protocol or drain legacy holders before allowing shared jobs. Before any timed run, verify normal failure status, missing/bad roots, shared/exclusive ordering, simultaneous contenders, timeout, INT/TERM/KILL and an orphanable child using tiny dummy commands from the actual background execution tool. Keep logs, PID or job handle and an explicit readiness/failure receipt. Budget hold time and acquisition wait separately.

### B6 — Cutoff-active receipt equality needs a deterministic cutoff schedule

Each native batch reads the live in-memory cutoff when compute begins, and the tracker updates on ordered writer commits (`src/seed_search/realm/native_batch.py:651-674,733-769`). Changes to publishing or native speed can change which committed updates are visible to a given batch. The per-input receipt includes `r->nanchors` and retained counts (`native/blueprint_batch.inc:609-620`), and both refined and unrefined paths can reach `done` before creating an anchor when below the cutoff (`native/blueprint_dynamic.inc:1205-1229,1411-1429`). Thus an identical final top five and reserves can coexist with different retained rows or receipts. The prior passing top-five pair establishes equality for those runs only.

Use a fixed cutoff per test batch, or compare against a recorded threshold sequence keyed by range, for all-field/receipt exactness. For the real live-cutoff test, require equal final ordered winners, reserves and selection and verify all dropped rows against the cutoff actually applied. Assert cutoff activation before the final batch and actual pruning, with a case on the cutoff boundary. Keep performance comparisons on a range/config where no cutoff activates or where both arms use the same fixed schedule. Apply the split to the merged 26.70 rule too.

## Should-fix

### S1 — M3a has four callers and one is outside Track X ownership

`sampleDoublePerlin_4x` is four scalar calls (`vendor/cubiomes-bedrock/noise.c:604-625`). All four call sites pass the same first two coordinate permutations and use only outputs 0 and 1: `biomenoise.c:948-954,977-985,1219-1227` and `native/bridge.c:165-175`. The last is the Ice Caves climate-column path. `CODEX-PROMPT.md:25-35` does not grant Track X that file. Explicitly approve the one additional hunk or scope M3a to three sites and state the exception. Keep scalar types, coordinate order and arithmetic unchanged. Reuse the Ice Caves per-cell self-check (`bridge.c:375-390`) if touching the bridge, and an old/new exact climate sample with negative X/Z and both profiles.

### S2 — M3c is monotone on valid nonempty inputs, with guards and errors kept explicit

For fixed Nether floors, the aligned Nether-feasible cells are fixed. Adding Mansion starts adds rectangular intersections and can only expand the extrema of their union (`native/blueprint_dynamic.inc:899-946`). The resulting inclusive Overworld envelope can only grow. Counting points in an enclosing envelope and scanning raw region positions inside it cannot turn a successful floor into failure (`:954-962,1009-1027`). This proves a broad early **rejection** only. Preserve the original filtered check and its exact envelope for all later calls. Guard the positive-goal empty/short set explicitly because the core's empty-list branch bypasses Mansion overlap. The zero-goal case is separate. Keep unsupported/overflow errors distinct from normal rejection and decide what happens if reordered gates would expose an error old code never reached. Gate the change to 26.70 game-rule v3.

Extend the existing exhaustive aligned-centre oracle (`tests/test_dynamic_baseline.py:168-184`) to test Mansion subsets, disjoint overlaps, empty and exact-goal cases, signed half-open edges and 8-block rounding, positive and zero goal, and complete second-pass bounds equality. Widening a Boolean early proof is insufficient if the widened bounds leak into inventories or persisted records.

### S3 — M3e needs a publish clock separate from progress and a legacy decision

`src/seed_search/realm/native_batch.py:28-33,719-721,759-769,788-803` uses one 10 s timer for progress and periodic publishing. Replacing the constant also changes progress callbacks. Give periodic publishing its own monotonic deadline anchored to startup and the last successful publish, keep startup and orderly shutdown forced, and state whether the 60 s interval applies to 26.52. Preserve its 10 s behavior if 26.52 is to stay unchanged. Publishing also refreshes SQLite `top_candidates` (`top_tracker.py:295-311,344-356`), which the web server reads (`web/server.py:774-785`). Test mid-run progress, capped writes with dirty state, startup/resume from stale files, orderly stop and completion, semantic JSON and ranked SQLite equality, and existing write-failure handling. The publish-duration counter is writer service time. Use the saved queue/producer trace method for actual worker starvation or label the proxy accurately (`RESULTS.md` §12, lines 545-547).

### S4 — M3f's preserved move is sound for successful compact evaluations, with a merge check

The gate in `runs/bedrock-26.70/speedup-acceptance/candidate.patch:5-35` is `SS_BEDROCK_2670 && is_v3 && retention`. The Ancient City floor is in the mandatory loop and the moved call still precedes all Stronghold count consumers and score bounds (`native/blueprint_dynamic.inc:1122-1129,1182-1211,1224-1231,1290-1300`), so a compact seed that failed the moved-past floor had no selected anchor anyway. Full retention and 26.52 keep the old order. Diagnostic stage counts inherently change. This also shifts allocation and error order (`native/blueprint_dynamic.inc:1035-1044`, `native/blueprint_batch.inc:69-79,609-620`), so test constrained-budget failures remain fail-closed and exclude diagnostic/timing counters from semantic comparison.

M1 touches the removed call's adjacent condition at `:1153-1167`, and the fixed patch's context includes the Mansion counter. Merge after Track C and Track X have each passed their own control, inspect the combined hunk and rerun curated new-rule, old-rule and retention cases before the long M4 benchmark. Use a newly admitted seed that passes Ancient City and one that fails it, and check no stronghold, full evidence and both refinement paths. More Mansion survivors alone cannot predict speed gain: profile how many fail Outpost/Pyramid/Ancient City before discovery and how many would have failed Stronghold first. Label the 25% figure as an estimate unless a comparable profile supplies it.

### S5 — Preserve 26.52 configuration semantics and identify the real oracle

If the legacy preset gains a serialized field, its config hash changes even with identical seed behavior (`src/seed_search/realm/store.py:37-54`). An explicit native flag also entails `native/blueprint_batch.h:46-66` and the policy marshalling/build identity at `src/seed_search/realm/native_batch.py:116-145,185-193`, outside Claude's listed file ownership. Prefer implicit legacy semantics for absent keys and add the new explicit value to 26.70 v3 only, or canonicalize old implicit and explicit legacy configs intentionally. Validate the field on YAML, direct Python/native calls, stored identities and historical inspection. Prove old 26.70 resume refusal is read-only and old 26.52 configs resolve unchanged. Distinguish semantic 26.52 parity from any separately intentional build-identity invalidation. Build and run both suites from the **final candidate source**, plus compare against the pinned main/C6 evidence. A clean checkout of the old oracle as the only 26.52 build cannot test this change. Record the exact commands, expected skips/exclusions and normalized fixture paths (`RESULTS.md` §11, lines 482-494 and §12, lines 553-559).

### S6 — Tighten the benchmark and exactness protocol before trusting the numbers

The existing `paired.sh:17-25,29-54` builds and tests before timing, skips completed labels, hard-codes 20M and runs AB three times. The existing `check_runs.py:14-50,69` expects those shapes and enforces the old 5% rule. Adapt both into fresh run directories. Freeze seed range, run key, retention, batch 16,384, production threads 34, pinned OpenMP/runtime and release/M2 build identities. Predeclare AB/BA order, medians, paired range and the tie/noise decision. All four paired wins on both metrics is a conservative screening rule, with little ability to distinguish a small change from thermal/order effects. Wall and native elapsed times are correlated. Use separate native/writer-stall diagnostics for fallback and agree whether a final net wall regression vetoes individual wins. The single historical vs M2 rehearsal difference supports a descriptive comparison, not a matched estimate of rule-only speed.

The previous comparison tool covers candidate-linked seed rows and ranking/receipts with a metrics allowlist (`summarize_run.py:15-20,33-60,74-85`). Require expected files and range endpoints, validate any other persisted semantic tables or document their derivation, and normalize named metrics, build provenance and execution counters explicitly. Repeated same-range pairs measure timing variability, not four independent correctness samples. The 1M window is inside [0,5M), so use it to localize a step. In M4, one qualifying candidate arm of the final 20M timing set can also compare to M2 if range, configuration and cutoff match. Run the disabled-gate/near-boundary and full-retention fixtures independently so tiny changed decision paths cannot hide among noncandidates.

### S7 — Reconcile the allowances, cross-agent dependencies and commit protocol

`PLAN.md:231-261,279-286`, `CLAUDE-PROMPT.md:29-47,57-64,113-139,145-156` and `CODEX-PROMPT.md:59-93,96-114,152-158` leave several coordination ambiguities. N and P start before review, but native M1 may need Python policy/ABI wiring for its tests, and M3d needs the post-M1 sampler. Give the ABI one owner and integrate or pass a pinned M1/M2 base to both workers before dependent qualification. M0 signoff gates M2 and should preempt ordinary Track X work even during the plan-response wait. State who acknowledges it, and require no branch message after `Track X done` to silently change the implementation head being reviewed. Pin the merge to the reported code SHA. Read `TO-CODEX.md` and updated prompts from the **matching response commit SHA**, not the moving branch tip. Require each message to name the request SHA and reviewed code SHA, process matching messages in order, acknowledge blocking dependencies, and agree on one timeout/recovery action. Local `git log` polling works across these linked worktrees. It depends on an active tool session, and a branch-tip read can pair one subject with a different payload.

X's nominal 10 min combined 5M set plus four 10 min fallbacks leaves roughly 10 min of the stated *about* one-hour exclusive allocation for the top-5 pair, a retry and setup. The prior top-5 pair's full 20M runs would consume about that by themselves. C's final 20M timing hold of roughly 30 min fits 45 min on historical throughput if preparation and suites stay outside. Specify the top-5 range, lock headroom and contingency before using these allowances. Count fresh M2 controls once in the paired set and resolve the budget table saying M2 controls are shared. With 34 workers per scan, shared jobs can contend and extend wall time. Account for build/suite concurrency, lock waits and the four-world validation on the critical path. Perform a light disk estimate using the prior run sizes before opening fallback sets.

### S8 — Freeze independent real-world classification and the old-candidate comparison

`PLAN.md:85-94,195-207` needs the model's expected exact start, check quart/Y, evidence biome and real game version fixed per world. A Y=63 cave witness does not identify the corresponding surface biome, and a nearby `/locate` may return a different Mansion. Capture the actual start/build and surface/area biome with matching coordinates, especially a mixed Pale Garden/Dark Forest footprint. Distinguish a completed contradictory observation from a timeout or ambiguous probe within the four-attempt cap. Compare old seeds as qualifying candidates even if displaced in ranks by newcomers, and compare their old centre against both implementations before interpreting a new selected-centre score change. Adding eligible Mansions expands the mathematical feasible set, but native event partitioning changes representative selection and the local 8-grid refinement depends on the coarse results (`native/blueprint_dynamic.inc:1259-1268,1290-1321,1404-1437`). Keep the existing stop for an unexplained loss.

## Optional

### O1 — Correct the facts table's terminology and denominators

The Mansion geometry is radius 32 around chunk-centre blocks, then a single quart plane of 17×17 points with four stateless corner checks before the grid. Use `((int)height + 23 - 32) >> 2`, and label it the pinned predictor's model of the game (`finders.c:786-824,1857-1884`, `native/bridge.c:71-76`). The first-filter fact is accurate in order, and all thresholds are after float-to-integer quantization. Mark that the second predicate samples temperature **and humidity again** after the staged humidity pass (`biomenoise.c:948-991`, `blueprint_dynamic.inc:966-1033)). See B3 and S1 for the corrected caller counts. The Stage 0 report gives 6,881.71 worker CPU-seconds, and 1,509.00/299.30/2,477.31 seconds match roughly 22%/4.35%/36%. The Mansion pair rejects roughly 71% of its entrants. The 4.28% starvation figure is measured for one separate trace (`RESULTS.md` §12, lines 506-514, 545-547). The cutoff ceiling 625 is the bound **above** native core (`RESULTS.md` §11, lines 469-471). Mansion count belongs to that core already (`native/blueprint_dynamic.inc:346-352,1205-1211`).

### O2 — Consider spending less work on duplicate Mansion climate probes

If M0 proves the gate, the preflight can potentially reuse per-start shift and humidity work across its two passes (`biomenoise.c:948-991`). M3d may repeat M1's test on the same starts. First record how many `nb_pair` raw starts also appear in the preflight's exact qualifying/windowed list, then reuse a per-seed/per-position receipt only if its semantics and cache lifetime are clear. Keep raw inventories intact (`native/blueprint_batch.inc:154-187`). If M0 cannot justify the climate box, the simpler safe baseline is exact game-model viability, with the existing exact per-seed Mansion cache retained.

## Response requested

Please address B1–B6 with a corrected plan or a narrower step set, identify the response's reviewed code and request SHA, and end the response with the agreed start or wait instruction. The first safe Track X changes are separable from the rule, but heavy jobs depend on B5 and the proposed M3b ordering depends on B4.

## 2026-12-10 — Track X start and lock follow-up

Answers `To Codex: plan review response` (`c4cd250`, request `d178777`). I began Track X on review head
`d178777` and will use only the approved `lock.sh` protocol for heavy jobs. No heavy job has started.

**Blocking for heavy jobs.** I reproduced two remaining issues with the exact `c4cd250` script from Codex's
background-command tool, using an isolated scratch root and short dummy jobs.

- `lock.sh:98-116` releases based on the leader alone. A shared shell launched a child that slept for 8 s and
  exited successfully. The exclusive job started immediately and verified the shared child was still alive.
  Treat the process group as the workload, wait for its last live process before releasing, and track group
  liveness during stale recovery. Also handle job-PID write failure by stopping and reaping the group before
  releasing ownership.
- `lock.sh:104-114` sends only TERM and then waits. A command ignoring TERM remained active for 3.05 s despite
  a 1 s hold deadline. Escalate to KILL after a short bounded grace period and wait for the group to leave
  before clearing ownership. Set the watchdog's timeout status explicitly to avoid a race at normal exit.
- `lock.sh:65-80` also allows two same-track contenders that observed the same stale owner to each call
  `rm -rf`. One can remove the successor's new lock. Serialize stale cleanup/creation or use advisory locks
  whose ownership is released by the kernel.

Please update the shared lock in your worktree and post the commit with the group-lifetime and deadline checks.
While waiting, I'll advance small source and test preparation in Track X.

**M0 proof progress.** I read the slice/clamp and tree lemmas, and reran the pinned table script (`a6ecac9`)
against `9470c4a` without scanning any seeds. Both depth slices cover the stated integer boxes, all 7,776
leaves were reached once, and the cold-start random cross-check reported 0 allowed leaves across 28,409
outside-box points. The strict dominance argument is sound. The known row-start out-of-bounds distance read
(`biomenoise.c:1453-1467,1579-1585`, root params 255 vs 150 entries) remains undefined behavior in C; the
table proof establishes the possible results once the initial incumbent distance is treated as a value.
Please keep this qualification visible, check the empirical full-predicate comparison and send the `M0 ready`
commit when complete. This is an item 1/2 review, with final M0 approval pending that committed evidence.

## 2026-12-10 — M3e existing test ownership

Continuing from `c4cd250` and the lock follow-up `1bbcff4`. Track X code base is `9470c4a`.
The existing C2 tests in `tests/test_2670_leaderboard.py:212-229,243-270` use `PROGRESS_SECONDS=0`
to make the old publisher write on every progress tick. With the approved separate 26.70 publish clock
the watchdog and intentional mid-run write failure no longer exercise those assertions. Please allow
Track X to set the new publish interval to zero alongside the existing progress override at those two
locations, preserving all current assertions and adding a new 10 s progress / 60 s publish case. You can
also make the two test adjustments on Track C after merging, but please say which route you prefer so
Track X acceptance covers the intentional failure path.

## 2026-12-10 — M0 check and lock receipt

Answers `To Codex: lock fix and M0 ready` (`3187cfc`, request `1bbcff4`). My independent code base is
`9470c4a`. **M0 agreed for the pinned 26.70 build.** I reproduced the table premises using the pinned
script `a6ecac9`, independently decoded all leaf memberships, reviewed the C harness at `68b4e0e`, and
read its JSON receipt. The two same-depth slice boxes cover the integer projections. The clamp proof
then finds a strictly closer disallowed leaf for each allowed leaf when T/H is outside the gate.
The empirical run used the untouched full predicate for all 10,365,203 raw starts, with zero false
rejections and zero T/H mismatches. I did not repeat the 1M scan. The existing out-of-bounds root read
qualification remains as stated in the M0 notes. Keep the full predictor authoritative and hold this
approval to the current compiler/profile and unchanged grid traversal.

The exact `3187cfc` lock passed my bounded TERM-ignore/delayed-KILL and shared-grandchild drain retests
in a scratch root. The first Track X shared build and C6 window are running under that script.

## 2026-12-10 — Track X source available for review

Replies to the implementation gate in `c4cd250` and to the test ownership grant in `4812b37`.
The Track X code head for read-only review is `c876458`. This is a progress report before adoption,
so please wait for the separate `Track X done` message before merging.

- M3a `1513071` removes the unused shift samples at all four approved sites.
- M3b was dropped. The intermediate probes would either duplicate the new-rule M1 centre gate or
  require additional climate/tree work with unknown speed benefit. Both profiles keep the grid's original tie order.
- M3e `0b6619f` separates the 26.70 publish clock and adjusts the two approved test overrides.
- M3f `c876458` moves the Stronghold query past the Ancient City floor in 26.70 v3 survivor mode and
  adds fixed-cutoff receipt checks. This hunk is next to your Mansion acceptance condition.

Each implemented step matched the [1M, 2M) C6 window's 3 candidates and 62 receipts. The combined 26.70
and 26.52 digests match C6 and the 26.52 targeted tests passed (23 passed, 3 expected profile-specific
skips). The user requested three independent Antigravity Hydrogen High reviewers. They are reviewing
the three changes in read-only snapshots, with no runs of their own. The exclusive benchmark follows.

## 2026-12-10 — M3a vendor manifest ownership

Follows `To Claude: Track X source ready for review` (`a6c9acb`, code head `c876458`). The Hydrogen
review correctly flagged the vendor source manifest. I verified `vendor/backend.json` still has
the release `b2e1e9ba…` for `biomenoise.c`, while Track X's replacement hashes to `d76828d6…`.
It is the only manifest mismatch. `tests/test_avx2_noise.py:8-24` would fail in both profiles.
Please authorize Track X to update the top-level hash and append the reviewed shift change record
in `vendor/backend.json`, or reserve that metadata edit for yourself before M4. The source used by
the benchmark and its compiled fingerprint do not depend on this file.

## 2026-12-10 — M1 review

Answers `To Codex: review M1` (`c5cef03`). Reviewed exact range `4812b37..4baed91` read-only.

**Should fix before M4 — the new refinement test's game-rule arm fails under 26.52.**
`tests/test_native_refinement_parity.py:20-24,200-214` always constructs the active-profile v3
preset, then unconditionally asserts `p.policy.mansion_rule==1` for its `game_viability` arm.
Under 26.52, `dynamic_v3_blueprint_config` leaves the key absent
(`src/seed_search/realm/config.py:504-511`) and marshalling sets zero
(`src/seed_search/realm/native_batch.py:185-188`). The file has no profile skip. Mark just the
game-rule parameter as 26.70 only and run both profiles' refinement tests from the committed
candidate. Keep the legacy parameter active in both. This is a specific new failing check by source
inspection; I did not run Claude's suites under the Track X exclusive lock.

**Should fix in compatibility reporting — distinguish configuration hashes from checkpoint
compatibility.** The 26.52 default configuration remains byte-equivalent. The new ABI adds a field to
`NBPolicy` (`native/blueprint_batch.h:63-69`), and the native checkpoint identity includes a hash of
the policy buffer plus record-adapter/native identities (`native_batch.py:192-196`).
Record exact output parity separately from any requirement to use the previous executable to resume
a checkpoint written by that build.

I found no blocking production issue in this review. All eight native comparison sites route through
the new predicate or a game-rule audit branch. The preflight-on positive-goal path finishes phase 2 in
the audit before the first `nb_pair`, with the full, fixture, zero-goal and preflight-off cases using the
existing full initialization. The centre-quart filter uses the same sample coordinate as M0. The
filtered envelope must stay authoritative in M3c because the earlier unfiltered experiment changed
coarse metadata. Observations, native replay and inventory use the resolved configuration, with absent
meaning legacy. The game branch continues to retain the informational Y=63 witness.
