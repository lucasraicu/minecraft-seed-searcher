# Mathematical audit and normal-world BDS 1.26.60.6 migration plan

October 30, 2026 — addendum to the [repository audit](REPORT.md).

**User-confirmed target:** normal Bedrock Dedicated Server **1.26.60.6**, with the Ice Caves experiment disabled. The user explicitly answered the settings question. This confirmation selects the target; it is not approval of the implementation or game-execution budgets proposed below.

**Status:** concrete plan prepared, source-inspected and self-critiqued; implementation not started. Required independent Gemini High critique remains pending: live bridge status is zero running workers, dispatch paused for `quota_exhausted` on task `9253bd6a978c`. The three earlier Codex audit subagents also failed on their account usage limit. Neither review requirement is represented as satisfied. No account resume or additional worker dispatch occurred.

## 1. Answer to the mathematical-soundness question

**We cannot currently claim the algorithm is fully mathematically sound for all Minecraft seeds, or fully equivalent to Minecraft generation.** The earlier audit established two algorithmic defects:

- **S1, High:** default personal refinement skips its local 8-block search when there is only one qualifying coarse peak. Native synthetic evidence gives score65 at(0,0) versus score90 at(8,0). This is an algorithmic correctness error, not a speculative performance concern. [Evidence](refinement-reproduction.json).
- **S2, Medium:** a mixed-tier tracker exports a scalar cutoff800 from PENDING records even though PREDICTED score100 ranks ahead of them. A score-only native cut cannot represent that ordering. Scope is the mixed-tier contract; a natural strict-survivor personal failure was not demonstrated. [Evidence](python-reproductions.json).

The audit also established unsupported or misleading claims: unmeasured GPU-throughput forecasts, UI wording calling unknown/predicted features verified, and inconsistent historical/current policy descriptions. It did **not** establish that every generator equation is fabricated. “Hallucination” should identify a particular unsupported statement, invented fact, incorrect implementation or false verification claim, rather than serve as a blanket label for the algorithm.

The two score groupings845/265/140 and600/250/265/135 are consistent representations of1250. The earlier contrary statement was corrected; it must not become a spurious bug fix.

The current implementation performs **forward prediction/search**: deterministic candidate seeds → placement attempts → viability/biome predictions → personal floor checks → center selection/refinement → exact ranking and durable retention. It is not a complete reverse seed-recovery solver. Forward search is the recommended scope for finding a new personal world. Recovering an unknown existing world's seed from observations would require a separate objective, constraint model and validation suite.

## 2. Authority, unchanged requirements and unresolved facts

1. Engine target is1.26.60.6 with normal/default generation and Ice Caves disabled. Normal generation must be verified from the actual fresh-world settings, not inferred from a version string. Verification instrumentation must not change generation settings.
2. Personal objective remains the approved2048×2048 Overworld window,1024×1024 Nether window, current dynamic center domain, floors,1250-point scoring and Top50+50reserve policy. New version support is not authorization to change weights, add a mandatory biome, require a globally optimal8-block center or turn the personal search into catalog search.
3. Old26.52/BDS1.26.52.3/MC_26_50 evidence retains its original meaning. Preserve old runs and build identities. No relabeling old results as26.60.6-verified.
4. Shared catalog code needs compatibility and profile-isolation tests wherever the predictor changes. Public snapshot migration/re-extraction, public deployment and server add-on changes are separate projects. Personal timing claims remain specific to the personal2048 workload.
5. No claim that December release timing or final Ice Caves generation is fixed. Mojang's26.60 release notes list Ice Caves under experimental game-drop features. This normal-world task does not enable them. [Official release notes](https://www.minecraft.net/en-us/article/minecraft--bedrock-edition-26-60-changelog).

Questions that require evidence rather than assumptions:

- Does the existing vendor code contain an exact stable normal26.60.6 generation path, or only the preview/experimental table? Which old/new algorithms actually differ?
- Which structure predicates and low32 simplifications remain valid on this build? Which enumerators are complete over the required region?
- Does the oracle harness work on the exact engine/API without experimental generation changes? Can it read exact block-biome samples and obtain independent structure references?
- Which stored personal results were affected by S1/S2 or version changes, and which must be reevaluated?

If an answer cannot be established, record it as unknown/unsupported and stop the dependent adoption step. Do not fabricate a zero, successful verification or equivalence.

## 3. Migration architecture and file ownership

Source inspection found the old model hard-coded in native generator setup, structure/variant calls, biome naming/catalogs and model metadata, as well as Python target configuration. The vendor contains `MC_26_60`, `ice_caves` and `btree266`, explicitly labeled **preview26.60.29**. `biomenoise.c` selects that tree for `mc >= MC_26_60`. That code is not evidence that the tree matches experiment-disabled stable worlds.

Use a single immutable execution-profile definition containing edition, exact engine build/digest, generation settings digest, predictor algorithm/table revision, source/patch digest, compiler flags and native binary digests. A supported profile must select verified generation behavior; changing display labels alone fails acceptance. A stable normal profile may reuse an older algorithm only after equivalence evidence, with accurate algorithm provenance. It may need a new explicit normal-world table/branch. Do not guess by globally replacing `MC_26_50` with `MC_26_60`.

Proposed new `docs/seed-math/PROFILE_CONTRACT.md` and machine-readable profile manifest freeze this interface. Proposed `config/realm_2048_26_60.yaml` selects the new personal profile only after qualification. Existing profile remains loadable in its preserved environment. Keep different native build/profile processes separate until a tested multi-profile interface exists; do not mutate global model state in a running search.

| Owner / package | Existing files to inspect/change after approval | Deliverable |
|---|---|---|
| Codex, shared contract/integration | `vendor/backend.json`, `src/seed_search/__init__.py`, `backend.py`, `realm/config.py`, `realm/native_identity.py`, `realm/capabilities.py` | Profile/identity rules, proof registry, compatibility and release decision |
| Numerical implementation | `native/bridge.c/.h`, `filters.inc`, `blueprint_batch.inc/.h`, `blueprint_dynamic.inc`, relevant vendor RNG/generator/finder/biome code | Model routing, reviewed corrections, source-linked proof obligations |
| Oracle and evidence | `scripts/predictor_targeted_bds.py`, storage/biome probes, `realm/bds_tools/`, existing accuracy/diagnostic modules | Exact1.26.60.6 disposable-world harness and portable evidence bundles |
| Independent validation | Relevant `tests/test_*` and `tests/catalog/` | Adversarial arithmetic/geometry/pruning/parity/regression cases; no shared writable source ownership |
| GPU later | Existing `docs/gpu/PERSONAL_2048_V100_EXECUTION_PLAN.md` and GPU frame code | Adopt only the corrected, qualified personal numerical contract |

These are proposed work packages, not active worker assignments. Native/vendor shared files have one writable owner. Oracle preparation can run independently of arithmetic test design after the profile contract is frozen. Integrating findings and adjudicating disagreements stays with Codex.

The existing [engine download lock](../../server-framework/1.26.60.6/runtime/DOWNLOAD_LOCK.json) identifies the cached1.26.60.6 distribution and SHA256. Rehash before reuse. Reuse the binary provenance, not the live server's world or its add-on-loaded runtime as an oracle for vanilla generation.

## 4. Evidence and proof levels

Every audited claim gets one of these explicit labels:

| Label | What it establishes | What it does not establish |
|---|---|---|
| Algebraic proof within stated domain | A derived property of a specified formula and integer/coordinate domain | Correctness of a different implementation or Minecraft's undocumented behavior |
| Independent implementation parity | Exact agreement with a separately expressed oracle on listed inputs | Universal all-seed/game equivalence |
| Version/settings-bound game observation | What an exact executable generated or reported at recorded locations | Exhaustive absence or global recall outside the observed region |
| Reproduced defect | A concrete input and failure against the intended contract | Population-wide frequency without representative sampling |
| Unverified claim / unsupported capability | A statement still lacking sufficient evidence | A passing result |

The new audit should contain a claim ledger: ID, formula/claim, source location, input domain, reference/provenance, evidence level, counterexample, disposition and remaining limits. Keep passing and failing raw observations. A reference implementation must not call the optimized helper it is supposed to verify.

## 5. Arithmetic and seed-domain audit

**Files:** `seeds.py`, `realm/native_batch.py`, native filters, `vendor/cubiomes-bedrock/rng.h`, `mt.c/.h`, finder region-seed arithmetic.

- Specify signed external64-bit seeds and unsigned bit patterns; bool/float/malformed text validation; no JS Number transport. Audit C casts, integer promotions, signed overflow, shift widths, right-shift sign behavior and modulo semantics independently of compiler accident.
- Verify permutation sequence bounds including the final legal index, empty ranges, and the endpoint2^64; no wrap, lost last item or overlapping resumed ranges. Verify strided domain0..2^32−1 and preservation of all upper32 siblings for a fixed low32.
- The formula in `seed_from_index` admits a narrow algebraic argument: addition by a fixed integer modulo2^64 is invertible; both multiplication constants are odd and hence invertible modulo2^64; each fixed-width xor-right-shift is invertible. Their composition is a permutation of64-bit patterns. Formalize the inverse and test Python/NumPy/C implementations on boundaries and a fixed independent corpus. This argument does not prove uniform benchmark workloads, good-world yield or that an actual campaign visits every seed.
- Verify exact MT/LCG/other RNG variants per structure. Compare specialized first-output/SIMD helpers with a straightforward independent generator, including reseeding, save/restore, repeated contexts and UINT64_MAX. Trace each claim that only low32 bits affect placement; never apply it to full-seed biome viability by implication.
- Audit score caps, thresholds, all maximum component sums, radial rounding and distance intermediates. Prove range bounds before choosing int32/int64. Python big integers must not conceal native overflow. Compile private diagnostic builds with appropriate undefined-behavior/integer checks; exclude intentionally unsigned wrap from false alarms.

**Acceptance:** exact integer/vector equality for all claimed arithmetic; executable edge-case corpus; written proof assumptions; malformed inputs fail before allocation/acknowledgement. No arithmetic discrepancy may be explained away by widening tolerances.

## 6. Structure placement and enumeration audit

Build a per-feature table covering every personal hard-floor and scoring structure, plus variants used by the scorer: RNG, seed bits, salt, region dimensions/separation, candidate offset law, generation order, biome/dimension checks, coordinate convention, supported versions, bounds and completeness.

Trace raw candidate → viable prediction → generated structure reference separately. A raw attempt count is only an upper bound if its enumeration is complete for the target version/domain. A locate coordinate may refer to a different anchor than the predictor's start; document that convention using independent evidence before applying an offset.

Audit negative region division, inclusive iteration endpoints, duplicate starts, region padding, fixed-capacity arrays, early count saturation and explicit overflow signaling. A buffer reaching capacity must not silently mean complete inventory. Check that structure viability and biome selector use the same profile as placement.

Treat strongholds as a separate completeness investigation: bound the existing discovery path, retain known independent controls and inspect any village-dependency/finite-search shortcuts. Existing `capabilities.py` declares incomplete stronghold enumeration and some known disagreements; reconcile those declarations with newer fixes/tests rather than assuming they are either current defects or resolved. Unknown structure coverage cannot prove failure of a mandatory requirement.

**Acceptance:** exact CPU/reference placement equality over frozen seed/region cases; version-bound game positives and independently found structures; explicit missing/extra/reference-offset classification. If enumeration completeness is unproved, state the search's recall limit and prevent a “no false negatives” claim. User floors remain requirements even when the implementation cannot yet certify them.

## 7. Biome calculation audit

**Files:** vendor noise/generator/biome-tree code, `native/bridge.c`, `backend.py`, `realm/biomes.py`, `sampling.py`, `dynamic.py`, cave helpers and storage decoder.

Audit seed initialization, climate parameters, tree selection and thresholds, exact-Y versus quart-Y sampling, coordinate scale, Bedrock jitter/Voronoi selection and alias normalization. Preserve the existing reviewed exact-Y and Bedrock selector corrections; an upstream update must not silently remove them. Use per-patch provenance rather than replacing the vendor tree wholesale.

For normal1.26.60.6, require actual experiment-off world evidence at predeclared cold-cave controls where the preview table differs, alongside warm/surface/Nether controls. Merely observing no Ice Caves at a few random points cannot prove the table correct. Do not force preview Ice Cave outputs to another guessed biome; determine the correct normal-profile mapping from source/evidence.

Compare raw biome IDs and canonical names at **identical XYZ**. Record runtime and persisted-data observations separately; missing records, unloaded points, repeat sections and vertical extrapolation must follow validated decoder semantics. Restrict the oracle to its calibrated capabilities. A generation biome, raw climate classification and visible surface block are different observations.

Audit every early mansion humidity/temperature rejection against the correct full classifier and version-specific bounds. If the necessary-condition proof fails for the selected table, disable that optimization for the new profile until corrected, with the performance consequence recorded.

Sparse biome sampling proves positive witnesses at sampled points. No witness remains unknown; do not infer exhaustive absence over the whole2048window. Four sampled heights do not prove all cave heights. Any new exhaustive requirement needs its own bounded coverage design.

**Acceptance:** exact identity/XYZ/name correspondence for the observation semantics claimed; zero unexplained mismatches in a frozen qualification set; held-out results reported separately; inaccessible/error samples excluded from match counts and explicitly retained as unknown. This remains finite validation rather than universal generation proof.

## 8. Coordinate boundaries and center calculations

- Freeze personal Overworld macro-envelope `[-2000,2000)` and window side2048; legal center domain `[-976,976]` on the defined grids. Freeze Nether side1024 and floor division by8. Do not import historical fractional-center conventions into the current personal mode.
- Derive half-open integer membership exactly. For integer/fractional limits `[lo,hi)`, the native inclusive integer interval is `[ceil(lo),ceil(hi)-1]`. Test all adapters for empty intervals and off-by-one conversion.
- Test negative blocks, chunks, regions and Nether mapping: `-1//8=-1`, coordinate pairs around every relevant grid boundary, translations across zero, corners, touching edges and radius equality. Distinguish a start point inside the border from an entire structure footprint inside it.
- Independently brute-force small geometries to verify event slabs, feasible-center intersections, centroid snap/clamp, prefix tables and difference-array raster counts. Expand to the real fixed center grid with synthetic inventories and an independent count/score oracle.
- Verify canonical sort keys across C, Python, serialized records and resume: tier, score, deficits, radial key, origin distance, center coordinates, identifier. Document the intended rounding; do not rely on language default rounding for negative values or ties.
- Fix S1 with one-peak, multi-peak, no-peak and boundary-truncated fine neighborhoods. Compare the optimized local search against explicit enumeration of the intended neighborhoods, not against a helper that repeats the same `peaks>1` condition.

**Acceptance:** exact counts/witnesses/selected center under the declared search policy. Exhaustive16-grid plus local8-grid remains its actual contract; changing to a global8-grid optimum is a separate performance/policy decision.

## 9. Pruning and ranking audit

For every reject path, document the necessary condition or upper bound, its validity domain and all inputs it depends on. Assign a reason code and enough provenance to reproduce the decision. Include raw floors, mansion climate gates, feasible geometry, incomplete discovery, biome gates, score cutoffs and output/memory errors.

1. Establish S2 eligibility: no scalar cutoff from worse qualification tiers; capacity100 distinct comparable worlds before a personal Top50+reserve50 score threshold is active. Check ties and duplicate-seed representative replacement.
2. Run a bounded unpruned reference and the pruned implementation on **the same fixed population**. Compare complete ordered Top100, best centers and all falsely rejected eligible candidates. Equal wall time is not equal work.
3. A score bound must cover every center the approved refinement can reach. Add all remaining optional/biome/spatial/Nether maxima. Reject only when a valid bound is strictly below cutoff unless the entire tie order is safely bounded. A coarse-center score is not a seed-wide upper bound.
4. Test empty/full heaps, mixed tiers, stale thresholds, thread counts, batch sizes, out-of-order completion, restart and candidate invalidation. Stale lower thresholds may cost work; an invalid or later-decreased threshold can require replay of affected ranges.
5. Trace the independent catalog admission branch before any personal rejection. Shared predictor changes cannot silently narrow public evaluated populations using personal requirements.

**Acceptance:** zero false rejections relative to the independently defined finite oracle in the declared model/center domain, plus a reviewed derivation for each claimed conservative predicate. Separate this from actual-game recall: an unpruned but inaccurate predictor is not a game oracle. Errors/overflow/unsupported evidence remain pending or take a qualified fallback, never successful rejection.

## 10. Comparing predictions with actual1.26.60.6 worlds

### Freeze before observation

Create proposed `fixtures/bedrock-1.26.60.6-normal/` and `reviews/seed-math-1.26.60.6/` namespaces. Record exact binary/container/probe hashes, seed string and bit pattern, generator/dimension, all experiment flags, relevant properties, API/probe version, query coordinates, predictor outputs and reason codes. Use newly generated isolated normal terrain; a reused world can contain chunks from older generators. Never copy the active flat add-on test world as natural-generation evidence.

First verify the harness with two smoke worlds, then freeze four diagnostic seeds and eight held-out seeds before tuning. Diagnostic seeds deliberately cover boundary/extreme, old known disagreement, qualifying and rejection cases. Held-out seeds must come from a reproducible independently declared selection, not only current survivors. Retain their full64 identities. Rejected-seed coverage is essential to investigate missed valid worlds.

### Per-world observations

- Predicted candidate-directed probes test whether claimed starts/biomes can be confirmed.
- Independent bounded structure discovery tests whether game-observed structures were missed by candidate generation or viability. Freeze origins/regions before examining predictions.
- Exact XYZ biome controls span positive/negative X/Z, cold/surface/cave conditions, vertical boundaries and relevant Nether points. Cross-check API names against persisted samples where supported.
- Observe structures using declared references, structure-specific evidence and actual location/volume when feasible. A nearest `/locate` result elsewhere does not prove a predicted structure absent. A failed locate command or incomplete chunk capture is unknown.
- Verify observation lifecycle: requested chunks available, evidence saved, clean shutdown and a checksummed stopped-world copy where storage extraction is required. Do not read/mutate the live world's database.

### Comparison output

Produce per-feature/per-world exact biome matches, coordinate/anchor matches, unexplained disagreements, timeouts and unknowns. For structures, count false positives or false negatives only where the game reference and surveyed domain support that classification; report precision/recall denominators and their coverage explicitly. Do not treat unsurveyed space as a true negative. Distinguish observations of many correlated points in one world from independent seed samples; twelve qualification worlds do not establish universal or high-confidence population accuracy.

For each mismatch, retain old/new predictor outputs and stages: seed mapping → raw placement → viability → biome selector → boundary inclusion → score/refinement → serialization. Fix the earliest demonstrated cause and rerun affected controls plus untouched held-out cases. Never tune aliases/offsets only to make a report pass. An unexplained mismatch remains open.

**Acceptance:** exact build/settings provenance, functioning controls, no unexplained mismatch in capabilities proposed as exact for the frozen cohort, no new regression in preserved older profiles, and an explicit limitations matrix. If stronghold or cave completeness is unresolved, adoption must carry that limitation; do not label the whole system fully game-exact.

## 11. Versioned data and migration

Keep algorithm revision separate from engine build: fixing S1 changes computation even without a game update. Save the precise seed-generation, scoring, center-selection, pruning, sample-profile, provider and world-settings identities in every new run/checkpoint/evidence record.

Create a new run root for the qualified normal26.60.6 profile. Reject resume against incompatible old identities. Carry old candidates forward as **seeds to reevaluate**, not verified scores/facts. Replay ranges that may have been incorrectly score-pruned if recovery of their candidates is required. Do not claim a Top100 result is repaired simply by rescoring the retained100 when previously discarded seeds might outrank them.

Catalog old snapshots/cursors retain historical identities. Add normal-profile capability metadata and unsupported experimental-feature state where shared APIs require it; do not append Ice Caves as an enabled normal biome. Validate independent public rules and snapshot isolation without launching a catalog migration. The server/add-on project remains outside this implementation's ownership.

## 12. Execution order, proposed budgets and release gates

| Stage | Work | Dependency | Relative complexity / acceptance |
|---|---|---|---|
| A | Freeze dirty-source/build/policy baseline, current failures, claims and target settings | Target confirmed | Medium; restorable source, hashes, evidence ledger |
| B | Resolve normal26.60.6 model route and oracle capability | A | High/uncertain; no guessed preview equivalence |
| C | Arithmetic/RNG/coordinates/scoring proofs and independent test corpus | A; profile-independent work can parallel B | Medium/high; exact boundaries and explicit proof domains |
| D | Correct S1/S2; audit all reject paths and version-sensitive preflight | B/C as relevant | High correctness priority; unpruned/refined/Top100 parity |
| E | Build isolated profile-specific native artifacts and compare implementations | B/C/D | High; exact integers, defined floating behavior, old-profile compatibility |
| F | Actual-engine smoke → diagnostic → held-out controls | B/E; separately approved game budget | High; recorded normal settings and independent evidence |
| G | Versioned run/data integration and regression | E/F | Medium/high; resume isolation, new-source results, honest capability labels |
| H | Personal-only performance profiling and bounded optimization | G | Medium/high; correctness unchanged and gains beyond variability |
| I | GPU plan update and one-device proposal | H plus GPU host readiness | Separate implementation; corrected numerical contract, durable throughput |

**Proposed finite limits, not spent or granted by this document:**

- Offline math/repro batch: at most100,000 fixed seed/index cases plus separately bounded synthetic coordinate grids; no discovery campaign. At most30minutes aggregate test/compile wall time,4GiB owned host RSS and4GiB new outputs. Compile outside active artifacts; keep sanitizer builds separate.
- Actual engine pilot: at most14 disposable world attempts total (2smoke,4diagnostic,8held-out),180seconds each and2,520cumulative native wall seconds including retries/failed starts, one active BDS process, at most6GiB owned RSS and8GiB cumulative new disk including logs/world copies. Meter before each start; failed attempts consume the count/time, not an extra allowance. These are initial feasibility caps, not a promise that every desired survey fits.
- Per attempt: at most256 predefined biome observations and32 predefined structure-query origins. Query/load extent and retention are recorded; locate operations may cause additional engine work, so wall/RSS/disk watchdogs remain necessary. Do not describe query count as a hard chunk-generation limit. If a reliable bounded survey cannot fit, stop and revise the approved experiment rather than broadening it silently.
- Reuse old controls for regressions at zero new game cost, but label their original build. New allocations are independent of the server framework's already-consumed qualification ledger; do not borrow its remaining budget or launch against its running container.
- No long GPU run, public reharvest, production activation or permanent world creation in this plan. Those require concrete follow-on gates after measured correctness.

If these budgets cannot deliver enough coverage, the output is an incomplete capability matrix and a specific extension proposal. Resource pressure must not turn unknown evidence into success or justify weakening tests.

## 13. Performance improvements after correctness

Keep the [personal V100 workflow](../../docs/gpu/PERSONAL_2048_V100_EXECUTION_PLAN.md), but bind it to the new verified profile and corrected S1/S2 behavior before implementation. Priorities:

1. CPU bounds over all allowed refined centers, with an independent unpruned oracle. Preserve exact ranking and valid100-capacity threshold.
2. Profile conditional filter cost/pass rate; reorder only proven necessary conditions. Measure normal26.60.6 survivor-conditioned CPU cost, not historical raw-input throughput.
3. Reuse bounded prefix/raster/scratch work where safe; preserve the true memory lifetime/caps and error semantics.
4. Port proven integer stages to one real V100, using a versioned compact range/disposition protocol; correct G1/G2 identity/cancellation before adoption.
5. Measure durable completed-input throughput, CPU continuation, transfers, candidate serialization/fsync and backlog together. Preserve candidate history/range receipts and bounded backpressure from the existing storage plan.

A faster incorrect filter is a regression. No600M/800M or other fleet rate follows from this mathematical plan, and no personal throughput claim applies to public catalog layouts or other centers.

## 14. Self-critique, independent review and final deliverables

Self-critique resolutions:

- **Risk: preview table contaminates normal generation.** Resolve model selection before integration; test profile identity and discriminating game controls. An absent feature flag in vendor code is not proof experiments are handled.
- **Risk: both implementations share the same bug.** Independent reduced-domain oracle and actual-game observations complement parity; keep their claims separate.
- **Risk: only validating winners hides false negatives.** Freeze independently selected seeds and discovery regions, and compare every pruning stage with an unpruned reference.
- **Risk: inaccurate game observer appears authoritative.** Calibrate API/storage/structure-reference semantics, retain unknowns, and verify fresh normal-world metadata and output provenance.
- **Risk: optimizing during version migration obscures the cause of changed output.** Separate version-route changes, correctness fixes and performance changes in evidence/build identities; compare one change at a time where practical.
- **Risk: generic mathematical-certification language overstates finite tests.** Publish proof domains, sample denominators and unsupported features. The final claim is capability-specific, not “all Minecraft seeds proven correct.”

Required final artifacts after approved execution: `CLAIMS_AND_PROOFS.md`, version/profile manifest, arithmetic/boundary corpus, per-feature structure/biome capability matrix, unpruned/pruned comparison results, old/new normal-build comparison, checksummed game-observation bundles, mismatch ledger, performance report, recovery/migration instructions and a final adoption decision. Proposed filenames are deliverables, not existing evidence.

This planning addendum was checked against current source and existing audit artifacts. No new mathematical-certification suite or BDS experiment was executed in preparing it. The source audit's117 focused tests and finite reproductions remain historical evidence with their exact scope; they are not26.60.6 qualification.

The repository [AGENTS.md](../../AGENTS.md) requires independent High-reasoning plan critique and user approval before significant implementation. Quota pause currently blocks that critique. Do not represent this plan as approved or review-complete, and do not start implementation or consume the proposed game budget until the applicable gate is satisfied.
