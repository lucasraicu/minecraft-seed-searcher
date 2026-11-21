# Repository audit: seed search, public catalog, server and add-ons

**Report date:** October 30, 2026, America/Los_Angeles. **Status:** reporting task complete; findings are not fixed. Author: primary Codex reviewer.

**Requested follow-up:** the [mathematical audit and BDS1.26.60.6 migration plan](MATHEMATICAL_AUDIT_AND_1_26_60_6_PLAN.md) targets the user's explicitly confirmed **normal worlds, Ice Caves experiment disabled**. It covers arithmetic, placement, biome calculation, coordinate boundaries, pruning, independent game comparisons, versioned migration and subsequent personal-only optimization. It is a plan, not an executed upgrade or mathematical certification; independent critique and implementation approval remain pending.

The most consequential confirmed defect is in personal center refinement: a single qualifying coarse peak receives no local 8-block search, allowing a better nearby center to be missed. The public catalog has reproducible detail-identity and UI-state defects. The current server has a reproducible gazebo-host recovery problem after a temporary availability failure. Existing regression suites largely pass, but do not cover these cases.

The user requested three subagents. All three were launched (`audit_seed_search`, `audit_public_catalog`, `audit_server_addons`) and all terminated with the account usage-limit error before completing a review. Only the seed agent returned preliminary GPU/tracker leads. Codex independently reproduced those leads and continued all three domains. **This is a consolidated primary-reviewer audit, not three completed independent reviews.** No other model/account was used to bypass the limit.

## Scope, baseline and interpretation

- Audited working-tree baseline: branch `main`, HEAD `1e317c7b0d355ef423a5a959ca8ad6903e9a30f0`, with **425 preexisting dirty/untracked entries**. Current uncommitted source was included.
- Seed-search authority: root `src/seed_search/realm`, `native`, seed/backend functions, GPU scaffold and associated tests/configuration. Personal optimization recommendations below apply only to the current **2048 × 2048 personal search and its existing dynamic-center/refinement policy**.
- Catalog authority: root `src/seed_search/catalog`, HTTP/web integration, `web-ui/src/catalog`, current tests and versioned contracts. Its independent admission, border sizes, anchors and evidence rules must remain separate from personal search.
- Server authority: **`server-framework/1.26.60.6/source/server-addons/`**, its runtime/source handoff and verification records. Root `server-addons/` and `1.26.52.3/` are older copies and were not treated as the current deployed-source authority.
- Preservation check: [BASELINE.json](BASELINE.json) records selected source/config hashes; [SOURCE_PRESERVATION.json](SOURCE_PRESERVATION.json) confirms all **776 fingerprinted files unchanged**. That is a preservation count, not a claim to have manually reviewed every file.
- No live-world changes, server restart, database migration, new native game campaign, GPU execution, commit or push. Offline tests generated their normal test outputs. Audit scripts/reports were added, and one false discrepancy statement in the preceding GPU plan was corrected.

Severity meanings: **Critical** = established broad compromise or catastrophic loss; **High** = wrong search outcome or serious correctness failure in a relevant path; **Medium** = bounded correctness, availability or integrity defect, including an explicit latent scaffold risk; **Low** = misleading evidence, documentation or test-maintenance inconsistency. No Critical issue was established by this audit. That is not a guarantee that none exists.

## Findings by severity

| ID | Severity | Area | Finding | Evidence / reach |
|---|---|---|---|---|
| S1 | **High** | Personal search | Single coarse peak skips local refinement and can lose a better center | Native synthetic reproduction; current personal refinement routine |
| S2 | **Medium** | Seed ranking | Score cutoff can be invalid when the heap contains lower qualification tiers | Tracker reproduction plus pipeline call chain; mixed-tier modes, not demonstrated on strict personal survivor stream |
| G1 | **Medium** | GPU scaffold | Valid output from another job is accepted and acknowledges the submitted job | End-to-end adapter reproduction; GPU scaffold is not deployed |
| G2 | **Medium** | GPU scaffold | Cancelled work can still continue and acknowledge completion | Concurrent adapter reproduction; latent device integration risk |
| C1 | **Medium** | Catalog API | Unknown layout ID silently resolves to another layout | Real temporary CAS/snapshot/service reproduction |
| C2 | **Medium** | Catalog UI | Blocked storage can crash the catalog even while roll modal is closed | Component render reproduction with throwing storage |
| C3 | **Medium** | Catalog UI | Roll selection survives a changed result pool and shows an obsolete seed | Deterministic component-state reproduction |
| V1 | **Medium** | Server/add-ons | Transient gazebo unavailability becomes a persistent manual-recovery state | Current module with existing Minecraft mock; no live game claim |
| C4 | **Low** | Catalog evidence | Roll modal labels unknown/predicted contributions “Verified Features” | Direct source proof |
| T1 | **Low** | Catalog tests | Documented test invocation has hidden environment dependencies and stale startup mock | Full suite failures plus targeted rerun |
| D1 | **Low** | Documentation | Current/historical hardware, floor-count and performance statements are not consistently distinguished | Source/document comparison; see exact distinctions below |

### S1 — Single qualifying coarse peak skips the advertised local 8-block refinement

**Location:** [native/blueprint_dynamic.inc:827](../../native/blueprint_dynamic.inc#L827), specifically `if(peaks>1)` at line 830; production v3 calls this routine with `step=0` after coarse evaluation.

**Trigger:** exactly one coarse center is found within two score points of the best score. The code enters the fine-grid loop only when there are two or more such centers. A single peak still has neighboring 8-block centers worth evaluating.

**Observed:** a complete synthetic inventory constrains the qualifying coarse center to `(0,0)`. Default refinement returns score **65**, `fine_points=0`. An 8-block evaluation finds `(8,0)` with score **90**; that point lies within the local neighborhood the code would search if the peak-count condition admitted it. Both 16-block and default modes retain 65. See [reproduction](reproduce_refinement.py) and [results](refinement-reproduction.json).

**Impact:** the chosen personal center can be worse than the documented refinement policy allows. A cutoff between 65 and 90 can also discard this seed after refinement. This is a finite synthetic correctness witness, not a measured natural-world frequency.

**Recommendation:** permit local search for at least one qualifying peak, add the one-peak regression, and compare default refinement against an independent enumeration of the intended neighborhood. Retain the stated limit: local 8-block refinement does not promise the global 8-block optimum. Reevaluate affected stored candidates/ranges according to their computation identity; silently reinterpreting old checkpoints is insufficient.

### S2 — A scalar cutoff does not preserve tier-first ranking

**Locations:** [top_tracker.py:113](../../src/seed_search/realm/top_tracker.py#L113), [cutoff_score:214](../../src/seed_search/realm/top_tracker.py#L214), [native_batch.py:617](../../src/seed_search/realm/native_batch.py#L617), [store.py:375](../../src/seed_search/realm/store.py#L375).

**Trigger:** a full tracker includes PENDING or FAILED records. The sort order puts PREDICTED/VERIFIED above PENDING regardless of score, but `cutoff_score()` exports only the root's score. The pipeline sends it to native score pruning without a tier guard; the full store permits all four qualification states.

**Observed:** a capacity-two heap with PENDING scores 900 and 800 exports cutoff **800**. A PREDICTED score **100** correctly displaces a pending record when offered directly, yet score-only pruning would reject it. [Python reproduction/results](python-reproductions.json).

**Impact and limit:** concrete inconsistency between tracker ordering and cutoff contract in mixed-tier use. This audit did not produce a natural current-personal survivor campaign exhibiting it; strict survivor streams containing only equally eligible predictions are a narrower case.

**Recommendation:** export a cutoff only when the qualifying tier has the required distinct-world capacity, or carry a conservative full-rank bound with explicit tier semantics. Add mixed-tier/full-retention/resume tests. Keep equality for exact tie comparison.

### G1 — Device response is not bound to the submitted work

**Location:** [frame_adapter.py:857](../../src/seed_search/gpu/frame_adapter.py#L857) through continuation and acknowledgement at lines 887–899.

The parser verifies a frame internally, but the adapter does not compare its job/range/source identity against the request. A device returning a valid output for `different-run`, batch `7`, start `400` is passed to the continuation while `submitted`, batch `0` is acknowledged. This was reproduced with the actual fake-device encoder/parser, not malformed bytes. [Results](python-reproductions.json).

**Impact:** a future device/transport mix-up can mark the wrong range complete and persist unrelated facts. No CUDA implementation or existing CPU campaign is claimed affected.

**Recommendation:** compare run, batch, input mapping/range, operation, policy/contract/provider/build identities and allowed output capacity before continuation. Bind idempotency to an immutable request digest: current acknowledged IDs alone also cannot distinguish an altered request reusing the same ID. Require a persistent downstream receipt for durable resume.

### G2 — Cancellation drops bookkeeping but does not fence the outstanding call

**Location:** [frame_adapter.py:812](../../src/seed_search/gpu/frame_adapter.py#L812), continuation at 892 and acknowledgement at 899.

**Observed:** pause device execution, call `cancel_batch` (returns true), then let execution return. The continuation still runs and the cancelled batch is acknowledged. Existing cancellation tests insert/delete leases manually and do not exercise this outstanding-call sequence. [Reproduction/results](python-reproductions.json).

**Related source concern:** `_inflight` is keyed by `batch_id` alone while acknowledgements are per run. Concurrent jobs with the same batch ID can overwrite one another's lease/accounting. This collision was source-inspected, not separately stress-tested.

**Recommendation:** use `(run_id,batch_id,attempt)` ownership, cancellation/fencing generations, and an explicit rule for cancellation after durable continuation begins. Check ownership before continuation and acknowledgement; release capacity only when outstanding memory/work actually stops. Add cancel/complete races, duplicate submissions and cross-run collision tests.

### C1 — Unknown layout IDs silently become a different layout

**Locations:** [automation_query.py:149](../../src/seed_search/catalog/automation_query.py#L149); public detail validation [service.py:450](../../src/seed_search/catalog/service.py#L450).

The `summary is None` branch tests `lid==wid or lid not in known_layouts`. The latter is true for every unknown ID, so any syntactically valid unknown layout gets a recommended/default 2048 layout rather than an error.

**Observed:** a query against a temporary real saved catalog followed by a detail request for `'d'*64` succeeds and returns layout `8f07296c…40fe1c`. [Results](python-reproductions.json). Malformed IDs are rejected correctly; the defect requires a valid-shaped unknown ID.

**Impact:** a stale or incorrect link can silently change center/border context, breaking the expectation that displayed evidence corresponds to the requested saved layout. It does not expose a different world's data in this reproduction.

**Recommendation:** keep the explicit world-ID alias if it is required by product cards; reject other unknown layout IDs. Return a canonical resolved identity for supported aliases, and test incorrect-but-valid hashes alongside valid snapshot/world/layout tuples.

### C2 — Unavailable browser storage can prevent catalog rendering

**Locations:** [SeedRollModal.tsx:27](../../web-ui/src/catalog/SeedRollModal.tsx#L27), writes at 44–45; unconditionally mounted by [CatalogWorkspace.tsx:687](../../web-ui/src/catalog/CatalogWorkspace.tsx#L687).

The state initializer reads `localStorage` without a guard before the `!isOpen` return. A browser policy/security exception therefore throws even with the modal closed. Writes are also unguarded after `isRolling` becomes true.

**Observed:** rendering the closed component with a storage implementation that throws `SecurityError` fails. The existing public-UI Node test also fails because `localStorage` is absent in its VM; that test failure alone would not establish browser impact, which is why the throwing-storage case was reproduced separately. [Script](reproduce_storage_ui.cjs), [results](ui-storage-reproduction.json).

**Recommendation:** isolate guarded persistence with validated numeric values and an in-memory fallback; handle write failure before entering an unrecoverable rolling state. Test missing, blocked and quota-exhausted storage. Local roll counters remain a UI convenience, not a payment/access enforcement boundary.

### C3 — Roll modal retains a seed outside the current result pool

**Location:** [SeedRollModal.tsx:57](../../web-ui/src/catalog/SeedRollModal.tsx#L57); delayed callback at 50.

Selection is initialized only when `selectedCandidate` is empty. Closing the persistent modal, changing filters/results, and reopening does not clear an old selection. A pending timeout also captures its earlier candidate pool.

**Observed:** a deterministic hook-state harness selects seed `111`, closes the modal, changes the only candidate to `222`, and reopens. Selection remains **111**. [Results](ui-storage-reproduction.json). This is a component-state reproduction, not browser automation.

**Impact:** “matching your active criteria” can show a seed from an earlier query/snapshot, and the inspect action uses that stale candidate.

**Recommendation:** bind selection to query/snapshot identity and pool membership; invalidate it when that identity changes. Cancel timers or compare a generation before applying their result. Preserve selection across harmless rerenders only when its identity remains eligible.

### V1 — Temporary gazebo availability failure does not automatically recover

**Locations:** [gazebo_host.ts:40](../../server-framework/1.26.60.6/source/server-addons/economy/src/runtime/gazebo_host.ts#L40), error transition at 62, service gate at 79 and timer at 88.

Every reconciliation exception persists `HELD`, including unavailable/unloaded support blocks. The timer processes only READY and INTENT, and service lookup requires READY.

**Observed:** create one verified host, make its floor temporarily unavailable, run the installed timer, restore the same blocks, and tick again. State remains **HELD**, service unavailable, actor count **1**. Explicit reconciliation restores READY with that same actor. [Evidence](server-reproduction.json), [isolated mock reproduction](server-reproduction.ts).

**Impact:** a transient chunk/floor availability condition can leave the gazebo NPC unavailable until operator intervention. The registered backup service block may still provide another route. The currently empty test world has no configured host, so this is not a claim of an observed live outage.

**Recommendation:** distinguish transient unavailability from integrity/identity conflicts. Retry only proof-bound, non-creating recovery after blocks and the exact existing actor become available; keep duplicate/mismatched actors in manual review. Do not solve this by automatically spawning a replacement.

### C4 — Predicted and unknown features are labeled verified

**Location:** [SeedRollModal.tsx:188](../../web-ui/src/catalog/SeedRollModal.tsx#L188).

All first-six contributions are displayed beneath “Verified Features,” without checking `status`, witness presence or utility. Existing UI fixtures include an unknown cherry-grove contribution with zero utility. Even a positive predictor witness is not generated-game verification.

**Recommendation:** use accurate prediction/evidence wording and show only positive supported highlights; display unknown requirements explicitly. Add a rendered test containing known, unknown and game-verified evidence so their labels cannot be conflated.

### T1 — Catalog test suite is not self-contained under its documented command

**Evidence:** [full log](catalog-tests.log), [targeted rerun](catalog-targeted-rerun.log), [UI contract results](ui-contract-results.json).

- `test_bounded_worlds.py:112` requires `CATALOG_TEST_SOURCE`; its subprocess exits with `KeyError` without it.
- Two cases in `test_native_execution.py:124` reach the OpenMP environment guard before the expected checkpoint-mismatch exception unless `KMP_BLOCKTIME=0` and `OMP_MAX_ACTIVE_LEVELS=1` are supplied before native loading.
- `test_verified_query_index.py:55` constructs a `Broken` service mock with the old `snapshots()` API but without `query_workers`; current startup accesses `query_workers`, so the test never reaches its intended corruption/cleanup assertion. This is evidence of stale testing, not proof that the production service leaks workers. The production `finally` still calls `close()`.
- `test_catalog_public_ui.cjs` omits storage from its VM environment; see C2 for the separate real robustness issue.

The first three failing cases passed on a targeted rerun with the required environment; a fifth scoring-budget check passed too. Do not report that as a clean rerun of the entire 850-test suite. Recommended fix: a documented runner/fixtures that set environment before imports, and a startup-failure double matching the actual service API.

### D1 — Documentation authority and claim inconsistencies

- `MASTER_SEED_BLUEPRINT.md` contains both current **13 mandatory** category wording and historical “14 hard floors” prose near the throughput section. Jungle Temple is optional in the current v3 specification. Tie prose to the exact policy revision.
- `GPU_CONTRACT_V1.md` says no target host was selected, while `docs/gpu/HOST_READINESS.md` records the two reported V100 hosts. Distinguish **reported hardware** from **verified inventory**, rather than saying the specs do not exist.
- Historical v2 rates, current v3 bounded raw-input rates, catalog full-record costs and speculative GPU rates have different work units. They cannot be used interchangeably or extrapolated to all centers/public search.
- The earlier personal GPU plan incorrectly called **845/265/140** versus **600/250/265/135** a score conflict. They are valid regroupings of the same 1,250 total. Codex corrected that statement during this audit; `test_realm_score_budgets.py` passed. Do not change executable scoring to “fix” it.
- Root server source, archived 1.26.52.3, current 1.26.60.6 and historical installation receipts intentionally differ. That duplication is not itself a runtime bug. Make the current version-local handoff the entry point; preserve old evidence as historical.

## Optimization and better-calculation opportunities

These are concrete proposals supported by inspected costs/control flow. **No new speedup benchmark was run**, and benefit levels are priorities to measure rather than promised gains. Fix correctness first. Every optimization must preserve the applicable workload's exact results, evidence and durability.

| Priority | Area / change | Expected benefit | Risk / effort | Required proof |
|---|---|---|---|---|
| 1 | Personal: conservative bounds before center refinement | Potentially high when Top-100 is full and many expensive seeds cannot improve it | High correctness risk; medium/high effort | Exact Top-100 versus unpruned fixed work, including all eligible centers, ties and mixed tiers |
| 2 | Catalog: select winners before constructing all result payloads | Medium/high on broad queries with many matching worlds | Medium | Full ordering, match/pending counts, witnesses and cursor parity |
| 3 | Server: aggregate funded-request wealth once per ledger generation | Medium at larger account/request counts | Low/medium | Exact wealth and cutoff snapshots across every request lifecycle transition |
| 4 | Catalog: reduce repeat decompression/materialization within bounded cache | Medium if profiler confirms it remains dominant | Medium | RSS/byte bounds plus unchanged corruption/source-binding checks |
| 5 | Server: avoid cloning every financial collection twice per transaction | Potentially high as ledger grows | High; defer behind measured baseline | Conservation, crash/restart, storage-failure and generation/fence equivalence |
| 6 | Personal GPU: cheap exact predicates, compact range protocol, bounded CPU continuation | Potentially high raw-input screening gain; end-to-end gain unknown | High/new subsystem | CPU parity, real V100 measurements, sustained durable throughput and recovery |
| 7 | Catalog: reuse per-anchor distance work across three border sizes | Medium on summary derivation, cohort dependent | Medium | Exact counts/nearest witnesses at clipped circles and half-open borders |
| 8 | Server: bound polling work and reuse per-tick player/request snapshots | Low/medium tick-cost reduction | Low/medium | Same availability, fairness and current-state checks at mutation boundaries |
| 9 | Personal: reuse bounded scratch and profile conditional filter ordering | Cohort dependent | Medium | Same admission/rank outputs and preserved true peak-memory limits |

### Personal search calculation design

The current refined path deliberately disables early scalar score branches with `!refine_centers`, then compares the final score against the cutoff after refinement. Re-enabling those branches without a proof can discard a better center. After S1/S2 are addressed, use an upper bound on **every permitted center**: macro-envelope counts can bound monotone capped structure bonuses; add maximum remaining biome/optional/spatial/Nether bonuses. Reject only if the bound is strictly below a valid committed Top-100 cutoff. Start with a loose proof on CPU, tighten only when measured rejection savings justify it, then port integer portions to GPU.

Keep the existing 2D difference-array/prefix raster in `nb_refine_counts`; the code already avoids rescanning all structure points for every center. A useful next calculation improvement is to filter center cells with safe score bounds before expensive spatial bonuses, then process only surviving cells. Preserve exact tie keys and the one-peak fine neighborhood.

Profile filter cost and conditional pass rates on the same personal input population. The so-called raw preflight includes mansion climate predicates; do not assume the entire routine is an integer kernel. Compare cheap raw checks earlier only where they are necessary conditions for this personal policy. The GPU plan's staged integer kernels, range descriptors, compaction and separate CPU intake budgets remain appropriate; no rate applies to the catalog or other center policies.

Native scratch uses a monotonic allocation reservation even after some scratch is freed. A reusable per-worker arena may reduce allocation overhead and excessive conservative exhaustion, but replacing cumulative accounting with real peak ownership requires careful lifetime/error-path tests. Do not simply increase caps or remove accounting.

### Public catalog calculation design

`query_fast.rank_v3` chooses one best summary per world, then calls `_rank_features` for all winners; the latter constructs payloads and fully sorts matches before slicing to 1,000. A second exact selection step can retain the best 1,000 rank tuples with a bounded heap, count all matches, and materialize only selected results. Preserve one best anchor per world, complete ordering and separate unresolved-world accounting. Complexity for the final selection can become O(W log K) rather than O(W log W), but payload reduction may matter more than sorting at today's size. Measure both.

Do not replace exact integer/Decimal rank calculations with binary floats. If Decimal context is changed for performance, make precision explicit across total calculation, negation and serialization and prove tie behavior against a pinned reference; the optimized scorer currently intentionally mirrors the oracle's context behavior.

Cached projections currently decompress and unmarshal verified packed data per reuse. Compare a bounded immutable typed decoded cache against the current compressed cache, accounting for real resident memory rather than serialized size alone. Continue source checksum checks and snapshot binding. An mmap/columnar experiment is justified only by measured decode/scan pressure; a custom engine is not automatically faster than improving the current read representation.

Summary generation loops anchors → three sizes → features. Compute relative coordinates/squared distances once per anchor/feature, reuse them for all three borders/radii, and optionally use spatial indexes for sparse points. Some accelerator paths already exist; first measure which path actually serves the target workload so this does not duplicate prior work. Preserve overlapping biome groups, eligible heights, unknown coverage, Nether floor division and deterministic nearest-witness tie order.

### Server calculation and scheduling design

`computeRankedWealthEntries` asks for funded request holds once per account. The installed adapter calls `SpecialRequests.heldRewards`, which scans/decodes the request list each time. Build one validated `Map<accountId,heldCoins>` per ranking/generation, then add available + pending + held in O(A+R), rather than repeated O(A×R) work. For the daily richest-player notice, a one-pass maximum/tie collection suffices; retain a full sort when the complete leaderboard is requested. Health/fence changes must invalidate any cached result even when ledger generation is unchanged.

`FinancialDraft` clones lots, stalls, accounts and holds on construction; transaction publication clones them again and compares all accounts. The storage backend already has separate copy-on-write work, so this is specifically the **in-memory draft layer**. Measure touched records, clone/JSON cost and save cost separately. A transaction overlay tracking changed entries can reduce cost, but must prevent aliasing into live state, preserve synchronous atomic admission and validate monetary aggregates. Keep a full-validation oracle and fault-injection comparisons before considering incremental validation.

The listing-shelf tick scans stalls and repeatedly calls `getAllPlayers()` inside that loop; restock checks can repeatedly retrieve buffers. Capture immutable per-tick snapshots once, use a bounded round-robin cursor and simple squared-distance checks where appropriate, then revalidate current ownership/stock at actual mutation. The gazebo timer also re-teleports and rewrites READY state periodically; skip unchanged writes after successful checks while retaining identity validation and retry semantics. Measure native tick duration and worst-case tails on the target server before claiming a practical gain.

## Test results and what they establish

| Check | Actual result | Scope |
|---|---|---|
| Focused seed/native/GPU/reference/reserve tests | **117 passed**, 85.13 s | Existing tests, including synthetic/native parity; [log](seed-tests.log) |
| Full catalog Python suite | **846 passed, 4 failed**, 351.86 s | [log](catalog-tests.log); failures classified under T1 |
| Targeted catalog environment rerun + score grouping | **5 passed**, 3.28 s | [log](catalog-targeted-rerun.log); not a full-suite green result |
| Catalog/network Node contract scripts | **12 of 13 scripts passed** | Public-UI script fails on missing storage; [results](ui-contract-results.json), [log](ui-contract-tests.log) |
| Current server core | **793/793 passed** | Strict checking and offline core fixtures |
| Current server runtime/bank/gameplay Node sub-suites | **1,147 tests passed**, including **644 gameplay** | Sum of emitted sub-suite test counts, not “29 runtime suites”; [log](server-tests.log) |
| Server qualification/packaging Python | **18 + 32 passed** | Source/evidence/packaging checks |
| Server packaging JS | **21/21 passed** | Existing archive/manifest/integrity checks |
| Current compatibility/vendor overlay checks | **261 passed** | [log](compatibility-tests.log) |
| Added audit reproductions | All assertions pass, exposing documented defects | [Python](reproduce_python_findings.py), [refinement](reproduce_refinement.py), [UI](reproduce_storage_ui.cjs), [server bundle](server-reproduction.cjs) |
| Source preservation | **776 unchanged / 0 missing** | Selected baseline fingerprints |

Existing test commands used `.venv/bin/python -m pytest -q -p no:cacheprovider`, `node tools/check.mjs test` in current economy source, and `node check.mjs` in current compatibility source. `PYTHONDONTWRITEBYTECODE=1` was used for Python. Targeted catalog rerun added `CATALOG_TEST_SOURCE=<repo>`, `KMP_BLOCKTIME=0`, `OMP_MAX_ACTIVE_LEVELS=1` before process start. Generated test files and temporary fixture data are expected outputs; live data was not used for repro writes.

To rerun the audit witnesses from repository root:

```sh
PYTHONDONTWRITEBYTECODE=1 .venv/bin/python reviews/repo-audit-2026-10-30/reproduce_python_findings.py
PYTHONDONTWRITEBYTECODE=1 .venv/bin/python reviews/repo-audit-2026-10-30/reproduce_refinement.py
node reviews/repo-audit-2026-10-30/reproduce_storage_ui.cjs
node reviews/repo-audit-2026-10-30/server-reproduction.cjs
```

The server bundle contains the source/mock snapshot used for the witness; after changing production source, rebuild the audit bundle or add a permanent source-importing regression before claiming the defect fixed. The Python witnesses load current source/native artifacts and existing fixture helpers.

## Remaining risks and coverage boundaries

This report addresses all three requested areas, but a finite audit cannot certify every line or all execution paths as bug-free. Coverage included source tracing, substantial existing regressions, boundary and concurrency reproductions, current-vs-archive authority, and algorithm-cost inspection. It did not exhaustively review every vendored generator function, all 19 add-on behaviors, every browser/device, OS/driver combination, or every historical script/export.

- **Search:** synthetic predictor parity does not certify actual Bedrock structure generation, stronghold recall, landing safety or biome absence. Existing predictor limitations remain separate from S1/S2. No natural-world failure rate, full-heap campaign benchmark or GPU speed was measured.
- **Catalog:** no new public deployment/security penetration test, browser interaction sweep, load test or cold-storage scale benchmark. Storage failure and stale-pool UI cases were exercised in local harnesses. Public accounts/billing enforcement is not established by local tier buttons/counters.
- **Server:** offline mocks/qualification-file checks do not replace new BDS execution or phone/iPad acceptance. Current version-local handoff still records final town/map/Day-0/client gates. An empty newly created world is not a commissioned bank or completed gameplay setup.
- **Template shop recovery:** source has delivered-item reconciliation and deliberately holds ambiguous purchases. No matching proven-undelivered operator refund path was found in the inspected template-specific code. This is an operational recovery gap to design, not evidence of a safe automatic refund or a coin-duplication exploit. Do not weaken ambiguous-transfer holds.
- **Independent review:** the three requested subagent reviews remain incomplete due to their usage-limit failures. The findings above were verified by the primary reviewer; further independent scrutiny could find additional defects or challenge conclusions.

## Recommended order of work

1. Correct S1 and prove local-neighborhood refinement parity; make S2's cutoff eligibility explicit before any early-pruning optimization.
2. Fix C1–C3 and accurate feature labels, then repair the test fixtures/runner so the full catalog suite has a trustworthy baseline.
3. Introduce a narrowly bounded transient recovery path for V1 and test unload/reload, duplicate actor, changed floor and saved-state failure cases. Retain explicit review for integrity failures.
4. Resolve G1/G2 before connecting any real GPU device or distributed intake.
5. Benchmark the three highest-value calculation improvements: personal refinement-safe bounds, catalog rank-first materialization, and server one-pass wealth aggregation. Keep their results workload-specific.
6. Consider the higher-risk financial draft optimization and deeper GPU/noise ports only after measured profiles and correctness/recovery gates justify them.

No implementation was performed by this audit. These recommendations are a reviewable work order; significant implementation still requires the repository's applicable plan/review/approval workflow.
