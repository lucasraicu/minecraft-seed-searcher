# Bedrock 26.70 | Cross-team decision on family ranking and learning

20 December 2026 · Reviewed at `a321950` · **Recommended amendments only. No execution approved.**

**Test ranking, learn from the pilot inventory first, and make a full scan earn its cost.** Keep uniform sampling as the operational baseline. If ranking passes, broad ranked search is the first alternative to compare. Test whether early results improve the next choice of families. Neither exhaustive ten-family search nor repeated narrowing has earned production use.

The goal is at least one independently verified v3 prediction ≥766 within a fixed CPU budget. Measure **verified, pre-polish ≥550 per CPU-hour** as a screening outcome. Track ≥600 for harm, report ≥650/700/766 separately and retain polished improvements separately. Even at equal expected counts, concentrating work in a few uncertain families can change the probability of at least one success. No record probability or production speedup is established.

## Review scope and disagreements

I reviewed the [shared brief](../BRIEF.md), [current plan](../../COMPUTE-RANKED-FAMILY-PLAN.md) and all three substantive compilations. Their provenance sections report nine completed assignments. Claude lists three inherited-model specialists at max effort without IDs. Hydrogen lists three IDs at Extra High. Codex lists three named GPT-6.3-Astra roles at Extra High. These are lead attestations. I did not independently inspect their private sessions. The three reviews share an archive and are not independent experimental replications.

| Question | [Claude](../claude/REPORT.md) | [Hydrogen](../hydrogen/REPORT.md) | [Codex](../codex/REPORT.md) | Decision |
|---|---|---|---|---|
| Pilot | Pool historical controls, drop 60 | Keep a high hurdle | Keep 60 and 2× | Drop the count veto. Retain fresh pairing and a higher hurdle for full spending. |
| Learning | Fit ≥500, shrink family rates | Multiple outcomes, costs and boosting | Shrink ≥550, compare with rank | One simple ≥500 challenger. Judge on later ≥550 per CPU-hour. |
| Storage | Compact plus second key and uniform sample | Compact, possibly 24-byte survivors | Compare compact and 16 bytes fairly | Start compact. Require measured recovery gains before adding fields. |
| Timing | Learn across bands before scan | More controls after scan | Paired pools with untouched families | Use both band learning and a fresh comparison within the existing ceiling. |
| Deployment | Favor progressive, accept residual variation as evidence | Require measured promotion gain | Require evidence at each narrowing | Validate decisions on later ranges. No default progressive or fixed ten. |
| Updates | Multiple looks, no uniform control | Minimum 250M trials per test | Separate surveillance and confirmation | Preserve uniform sampling, budget one frozen comparison per attempt, retain incumbent on uncertainty. |

## Independent checks

I regrouped the 72 [campaign rows](../../26.70/evidence/campaigns.json) by arm and matched block number. Each arm has 24 blocks and 196,608,000 scheduled evaluations. CPU hours are summed seconds divided by 3,600.

| Arm | CPU h | Qualifiers | ≥500 | ≥550 | ≥600 | ≥650 | Max | ≥550/CPU h |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Uniform B | 17.220 | 403 | 120 | 45 | 11 | 2 | 667 | 2.613 |
| Weighted W10 | 20.808 | 553 | 161 | 54 | 11 | 4 | 690 | 2.595 |
| Structural R10 | 20.757 | 512 | 185 | 68 | 14 | 3 | 684 | 3.276 |

- R10's **1.511× per seed becomes 1.254× per CPU-hour**. CPU per input rose 20.5%. At ≥600 the ratio is 1.056 and omitting one pair at a time gives 0.905–1.290. W10 gained 1.11 mean structure points yet yielded 0.993× at ≥550. Make structure shift diagnostic. A larger qualifying count alone is insufficient.
- I resampled 24 whole pairs with replacement 50,000 times per comparison, Python Random(20261220), choices, W10 then R10. The 2.5th percentiles were 0.627 and 0.888, consistent with [archived values](../../26.70/evidence/analysis.json) 0.622 and 0.885. Neither clears one. Aggregate rows lack family identities, so neither dispersion nor the claimed rank slope can be validated here.
- The nine-hit cross-check gives 12.31× against B **if** 390 families each received 8,192 trials. That denominator was simulated. The [765 replay](../../26.70/README.md) and historical examples cannot establish a comparable 60-billion denominator, a tail exponent or a chance of beating 765.
- At the B rate, 67,108,864 trials give 15.36 expected ≥550 hits. For a hypothetical 3× per-seed improvement, a Poisson count with mean 46.08 reaches 60 with probability **2.78%**. At 4× it reaches 60 only 59.0% of the time. These are count-gate sensitivities under independence. Family clustering changes them. Pooling old controls only after observing a convenient fresh count also changes the test. Keep the old controls for sensitivity analysis.
- [Measured rates](../../COMPUTE-RANK-AND-DEPTH-BENCHMARK.md) were 25,124 lower IDs/s for R10 and 188,717–194,513 full seeds/s for matched large batches. The latter difference is 3.07% and says nothing about which depth finds more records. At the proposed 100,000 IDs/s floor, pilot ranking takes 44.74 minutes and a full scan 11.93 hours, or 572.7 occupied core-hours at 48 cores. The floor is unproven. The pilot needs about 8.55× hit lift to repay ranking in one use at equal sweep speed and occupancy before finishing. Measure actual CPU and wall time separately.

## Proposed plan amendments

### Phases 1–2 | Freeze a small, testable ranker

Retain the three existing owners, independent Python reference, native two-pass implementation, 48 deterministic village-stronghold simulations, static strongholds, Nether features and mean over centers in log space. Keep θ = 0.03 as the reference. Preserve the [full v3 scoring function](../../26.70/source/src/seed_search/realm/blueprint.py#L620), including Ocean Ruins. The [prior audit](../../COMPUTE-RANKED-FAMILY-REVIEW.md) reports 1,136 of 1,137 capped. Omit only its ranking term. Never prune a family as impossible from a heuristic.

- The proposed 31 positions from −976 at stride 64 end at **+944**. The [existing grid](../../26.70/source/src/seed_search/clustering/policy.py#L50) ends at +976. Two [parent centers](../../26.70/evidence/parents.json) touch that edge. Hydrogen's 32 positions from −960 end at +1,024 and remain asymmetric. Compare the original with **31 points from −960 to +960** on the same 4,096 reference families and reflected boundary fixtures. Recompute positions for the shifted grid. Keep the original absent a measured advantage. Freeze the divisor and grid before the pilot.
- Preserve exclusive shared-slot allocation and basement eligibility. Derive table bounds from [actual native capacities](../../26.70/source/native/clustering/cl_core.c#L252). Reject silent clipping. A placement or a maximum score does not establish that viability or the selected center is invariant across uppers. Trace the actual evaluator and compare fixed-center features across already available upper-half fixtures before calling any Nether term exact. No unsupported low-bit point partition or extra cache.
- Keep three independent checkpoints for parity, restart and experimental decisions. Preserve full-64 search, random fallback, 8 × 6 OpenMP for full evaluations, CPUs 0–47, and all other workloads. Benchmark the ranker separately.

### Phases 3–4 | Keep enough to recover and to learn

Use the existing versioned, checksummed groups of 2²⁴ IDs. Store scan permutation, exclusion snapshot, block cursors, formula, grid, build and table digests, rounding, missing codes and tie rules. Scan the entire domain once if approved. Apply live eligibility separately.

| Saved layer | Minimum contents | Decimal GB |
|---|---|---:|
| All IDs | 2-byte first-pass key in reversible order, unavailable code | 8.59 |
| Retained 5–10% | uint32 ID and reproducible 32-bit detailed key | 1.72–3.44 |
| Best 1% among survivors, sized against full domain | 42,949,673 × 64 bytes for ID, key, feature and center summaries | 2.75 |
| Total | 8-byte survivors, excluding overhead | **13.06–14.77** |
| With 12-byte survivors | Widen the key if required | **13.92–16.49** |
| With 16 extra bytes on every ID | Assuming 8-byte survivors | **81.78–83.49** |

The 64-byte record should distinguish shared and basement-eligible slots, stronghold and Nether contributions, feasible/effective centers, peak, selected center coordinates, counts and missing/clipping flags. Prove it packs before freezing. Retain aggregate diagnostics as approximations. Weighted counts cannot reconstruct nonlinear log terms, joint center effects or missing simulations. Order by original keys then unsigned ID. Regenerate entire ambiguous cutoff bins or widen the key. Require identical selected IDs on replay.

**Storage test.** Use the 999,988 saved inputs for I/O timing and the two 2²³-family reference blocks for the plan's three informative changes. Compare exact old-top-1% rescoring against unchanged ranking and, if needed, feature-guided regeneration at identical 1% budgets. Freeze on block one and validate on block two. Require ≥244/256 on each informative change in each block and separately 10/10 for any claim about finalists. Track misses by original pass and cutoff. Perfect local recall does not certify the global ten. Keep compact if it passes. If it fails, test the smallest feature that could recover the observed misses. A survivor-only layout cannot restore a rejected ID. Hold broader reranking if recovery remains inadequate.

The [60,000-family tests](../../COMPUTE-RANKED-FAMILY-REVIEW.md) found all 60 changed leaders in the original top 600, while packed approximations recovered 55, 58 and 53. These are development results. Time actual regeneration of 42,949,673 IDs by scaling a measured full-model pass. At 5,000/s it takes 143 minutes. Hydrogen's 7–14 minutes needs 50,000–100,000 **full scores** per second. Neither is established. A 24-byte survivor record with a 64-bit key and Hydrogen's proposed fields adds to 28 bytes. Repack or cost it at 17.35–23.36 GB total. Do not promise arbitrary future reranking without a rescan.

Keep campaign SQLite authoritative. In the separate learning database link campaign, family, stage, receipt digest, committed ordinal range and exposure. Save zero-hit and bypassed rows, eligibility, selection probabilities, versions, rank scope, features, verified threshold counts, discoveries, costs and status. Recover idempotently. [OpenMP workers share a process](../../26.70/source/src/seed_search/clustering/campaign.py#L729). Time disjoint windows, charge finishing, retries and shared overhead once, and leave unobservable family CPU null. Keep holdout outcomes blinded through analysis freeze except the independent record check.

**Technical stop.** Retain the existing qualification, failure injection, compatibility and history-reuse rules. Require ≥100,000 original IDs/s including persistence and ≥244/256 baseline recall on both blocks using the frozen 5% or 10% pass. Stop on failure. No slow full scan or weaker acceptance by default.

### Phase 5 | Separate evidence from spending

Keep all 32 paired blocks, 268,435,456 eligible lower IDs and 8,192 families × 8,192 uppers per arm. Complete all pairs without winner peeking. Verify every qualifier plus 24 zero-hit receipts per arm. The 210,000 checks per arm leave 13,392 singleton slots after 196,608 negatives. Polish at most 100 per arm. Retain every discovery. An independent ≥766 check takes priority within the cap.

1. **Screen for a bounded follow-up.** Freeze the paired block bootstrap, seed and missing-data rules beforehand. Require the fresh ≥550 search-and-finish CPU ratio's 2.5th percentile above 1, no integrity gaps and no unresolved material ≥600 warning. Report point ratio, raw counts, concentration, leave-one-pair sensitivity, structure shift and the top 32 per block separately. No automatic 60-hit veto. A zero control total or unstable denominator makes the result inconclusive. Any ≥600 decline requires review. Sparse data cannot certify safety.
2. **If inconclusive or failed**, skip dependent work and report Phase 8 with strategy 0 or hold. If the screen passes, permit only the bounded pre-scan test below within approved limits. Neither statistical significance nor a training slope pays for the scan.

### Phase 7A before Phase 6 | Learn from the pilot pool

Move 314,572,800 evaluations forward from Phase 7. In each of 32 pilot blocks draw 30 untouched families uniformly first, then 30 without replacement from each of four original detailed rank bands **257–838, 839–8,388, 8,389–83,886 and 83,887–419,430**. Use the retained shortlist order before outcomes. Exclude prior exposures, reservations and overlaps, maintain fixed boundaries and record eligible counts and joint selection probabilities. The last band ends within 5% retention. Stop on shortfall. An ID considered by the ranker has no upper-half exposure merely from being scored.

This gives 960 families per group × 65,536 fresh uppers. At uniform rates that is 72 expected ≥550 hits overall, about 27 sweep minutes or 21.6 occupied core-hours before finishing. Use the pilot's already observed extreme ranks as development evidence. These bands cannot measure yield at the full domain's very top. For the predeclared direction check compare the two highest ranked bands together with the two lowest ranked bands together. Require their verified ≥550 CPU-rate ratio's paired 2.5th percentile above one before funding the scan. Show each band and uniform controls separately. This check cannot by itself justify extrapolation.

**One challenger.** Fit an exposure-offset Poisson trend on fresh ranked development prefixes including zeros, with log mean rate `a + b × detailed_key` and nonnegative slope. Use the same centered key scale across blocks and cap extrapolation at observed support. Train on verified ≥500 for density, compare predicted and observed ≥550 separately. Fit conditional rates unweighted and use inclusion weights only for supported population estimates. Use measured training-stratum incremental CPU per upper including replay. Freeze before opening test outcomes.

For a visited family with expected ≥500 rate μ, h observed ≥500 and n distinct uppers, test **(h + k) / (n + k/μ)** divided by incremental unit cost. Use k = 3 as a prespecified challenger assumption, not a measured dispersion. Break ties by structural rank then unsigned ID. At B rates a 65,536 prefix has 0.04 expected ≥500 and 0.015 ≥550. Only about 3.84 and 0.54 within-family hit pairs respectively are expected across 4,800 homogeneous families. Do not infer precise dispersion, fit boosting, or promote on a record score alone. An unstable fit leaves structural rank in place.

### Phase 6 | Conditional inventory decision

Require the pilot screen, **≥2×** pilot point yield per search-and-finish CPU-hour as a proposed spending safeguard, positive supporting band evidence, technical gates, storage capacity and a conservative economic case. Compare the full scan with **both** uniform search and the best remaining pilot inventory. For budget B and incremental scan cost R in the same CPU units, require B > R and a defensible lower estimate of relative search yield above **B/(B−R)** against each alternative, including finishing and attainable unused ranks. Resample paired blocks, charge new ranking costs once, and cap projected yield at the highest observed band supported by the available fresh inventory. Show the break-even budget R × g/(g−1) for each conservative gain g > 1. When B is 2,944 occupied core-hours and R is 573, the threshold is 1.24×. This illustrates a 42.95-billion sweep at 194,513/s, not an authorized budget. If no planning horizon is approved or the case needs unmeasured extreme-rank lift, defer the scan.

If justified and authorized, cap at one 2³²-ID pass plus exact full scoring of 100,000 uniformly sampled first-pass rejects for diagnostics. With zero exceedances above a frozen shortlist threshold, the approximate one-sided 95% upper miss fraction among rejects is 0.003%. Across billions of rejects that still permits over 100,000 misses. Keep the two fully scored reference blocks. A reject audit cannot establish global top-ten recall. If scanning is deferred, run the next test on unused pilot inventory only when the screen and approved budget support it. Label the inventory explicitly.

### Phase 7B | Does promotion improve future yield?

Freeze the roster and model before exposure. Use 32 disjoint test pools. Each gets ten fresh uniform controls, then 96 fresh ranked families. Randomly distribute the first 512 eligible ranks 16 per pool and sample another 80 per pool without replacement from eligible ranks 513–16,384. Keep controls and development families disjoint. Record all probabilities, including observed pass-one rejects in controls.

| Work | Arithmetic | New full evaluations |
|---|---|---:|
| 7A training | 4,800 × 65,536 | 314,572,800 |
| 7B unseen prefixes | 3,392 × 65,536 | 222,298,112 |
| 7B continuations | 512 × 983,040 | 503,316,480 |
| **Total ceiling** | **8,192 prefixes and 512 continuations** | **1,040,187,392** |

In each pool pick four ranked families each by structural rank, the frozen challenger and [existing best-score order](../../26.70/source/src/seed_search/clustering/campaign.py#L406). Extend the union U once, plus 14−U uniformly sampled passed-over ranked families and two uniform controls. This guarantees ≥2 passed-over checks per pool. Their conditional inclusion probability is (14−U)/(96−U). Use only fresh ordinals [65,536, 1,048,576) for the promotion comparison. Score each policy on all its picks, including shared picks. Charge shared work once in the experiment and fairly in each hypothetical policy. Resample paired pools. Report disagreement counts, incremental and whole-policy CPU yield, concentration and sensitivity to removing a pool.

At matched archived rates, the whole ceiling is 89.1 sweep minutes plus 8.5 minutes for expected B-rate singleton replay at [350.27/1,468 seconds each](../../COMPUTE-48-CORE-RESULTS.md). Actual selected costs are unknown. Propose **three separate verification caps of 420,000** for 7A, 7B prefixes and 7B extensions, each covering 24 × 16,384 negatives plus up to 26,784 qualifiers. Allow ≤100 polish calls per stage. Charge retries. Stop on shortage, mismatch or cap exhaustion. No automatic expansion. Together with Phase 5 the new search ceiling is **1,174,405,120** full seeds, excluding qualification, verification and polish.

Require writer-locked parent identity, offset, odd stride, exact committed cursor and unspent budget. Test against [whole-family reservations](../../26.70/source/src/seed_search/clustering/batch.py#L21) and [permutation checks](../../26.70/source/src/seed_search/clustering/fresh.py#L84). Use explicit bounded stages without automatic continuation. Unknown overlaps remain excluded. Prove crash recovery, legacy fallback, holdout blinding and the Phase 8 stop before live work.

### Phase 8 | Decisions at matched total CPU cost

Each policy has only 128 held-out picks, about **28.8** expected ≥550 hits at B rates on extensions. A 20% gain needs roughly 472 events per arm by the independent Poisson approximation 2(1.96+0.842)²/log²(1.2), about 4.13 billion B-rate trials combined. Clustering, overlap and unequal costs change this. Phase 7 screens a first cut. It cannot validate the entire progression.

| Strategy | Evidence required for recommendation |
|---|---|
| 0 · Uniform | Use as fallback on failed gates or uncertain payback. A verified record supports stopping. |
| 1 · Broad ranked | First ranked option if cost-inclusive advantage survives fresh controls and breadth is supported. Test a matched additional breadth versus depth tranche before committing to 16,384 × 2,621,440. |
| 2 · Fixed ten | Hold until independent deep, interleaved top-ten versus breadth comparisons favor sustained depth, eligibility and exact coverage are proven, and sensitivity to missed finalists is acceptable. |
| 3 · Progressive | Advance only to another bounded test if the challenger beats rank alone on held-out ≥550 CPU yield, paired lower bound >1, with no unresolved ≥600 harm. Confirm independently at actual cuts including 512→32 and 32→10. |

Neither a non-significant promotion result nor a fitted variance proves breadth or depth superior. At Phase 8 report completed and skipped work, measured versus projected gains, verified discoveries and pending candidates, uncertainty, costs and next budget. Complete the second Git checkpoint per plan and **stop even if the push fails**. No production reservations, continuation, fallback launch or scheduled restart.

### Phase 9 | Future proposal only

- Reserve 5% of evaluation CPU initially for monitoring, provisionally 2% uniform, 2% disagreements and 1% bypassed families. Accumulate across blocks. At equal cost, 5% of Phase 7 buys only 11.9 expected uniform ≥550 hits. At ten equal-depth families it buys half a family equivalent. Do not treat it as confirmation or impose an unfunded 250M minimum.
- At a completed training cohort, version one challenger and freeze features, costs, holdouts and sample size. For a new ranking formula test untouched families. For continuations test new ranges with frozen decisions. Fund confirmation separately. Include shared picks in portfolio estimates. Rescore stored candidates first. A new domain scan needs a new economic case and approval.
- One final look per attempt j starting at 1. Allocate one-sided α = 0.025/2ʲ to paired ≥550 superiority. Require the corresponding lower CPU-rate ratio bound >1 and a one-sided 95% lower ≥600 bound >0.8 as a proposed material-harm margin. Require sufficient independent pools to estimate those bounds or defer. Claude's 59/111/214 wins at 100/200/400 looks cross with **14.1%** probability under equal independent arms by propagating binomial increments and removing prior crossings. Reject that adoption rule.
- Freeze monitoring windows before use. Halt on integrity failure. Investigate weak or sparse results without switching automatically. Roll back future assignments on confirmed harm, such as a prespecified ≥600 upper ratio bound below 0.8. Keep all version history, existing reservations, coverage and receipts intact. No further work after a verified record without review.

**Approval boundary.** This memo proposes edits to the plan. The thresholds, sample allocations and caps above are decisions for approval, not measured improvements. Finalize the plan and resolve material critique before Git checkpoint 1 and implementation. The Phase 8 stop and separate production approval remain mandatory.
