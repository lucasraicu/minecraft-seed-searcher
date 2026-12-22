# Bedrock 26.70 family learning review

## 1. Verdict and three most important changes

**Revise the pilot contract. Hold Phase 6.** Uniform families remain the operational choice. Preserve the full 64-bit v3 evaluator, including Ocean Ruins (`26.70/source/src/seed_search/realm/blueprint.py:620–705`).

1. Separate selection yield from inventory payback. Amortize only over unused families of comparable rank.
2. Default to compact storage. Give the 16-byte candidate the same regeneration budget and test losses among the ten leaders separately.
3. Learn **which measured families to extend** first. Test competing choices and randomly sampled alternatives on fresh uppers before reranking untouched IDs.

## 2. Evidence audit

Paths start at `seed-clustering/`. Plan and Review denote `COMPUTE-RANKED-FAMILY-PLAN.md` and `COMPUTE-RANKED-FAMILY-REVIEW.md`. Python basenames below refer to `26.70/source/src/seed_search/clustering/`.

I grouped `26.70/evidence/campaigns.json` by arm and block, summed `scheduled` and `cpu_seconds`, and counted `scores` at or above each threshold. Each arm covered 24 × 8,192,000 inputs. A family shares one lower 32-bit ID across different upper halves.

| Arm | CPU hours | Qualifiers | ≥550 | ≥600 | ≥650 | Max | ≥550/CPU hour |
|---|---:|---:|---:|---:|---:|---:|---:|
| Uniform B | 17.220 | 403 | 45 | 11 | 2 | 667 | 2.613 |
| Weighted W10 | 20.808 | 553 | 54 | 11 | 4 | 690 | 2.595 |
| Structural R10 | 20.757 | 512 | 68 | 14 | 3 | 684 | 3.276 |

R10’s 68/45 = 1.511× becomes **1.254× per CPU-hour** and **1.056× at 600**. Omitting individual block pairs moves the latter through 0.905–1.290. I drew 24 shared block indices with replacement 100,000 times (one Python `Random(267003)` stream, `randrange(24)`), recomputing ratios of aggregate rates. R10 and W10 2.5th percentiles were 0.886 and 0.625 versus NumPy’s 0.885 and 0.622 (`26.70/evidence/analysis.json` → `comparisons`, `phase3_analysis.py:175–205,249–262`). Neither passed.

Ranking may mainly lift ordinary qualifications. R10 gained 14.41 mean structure points among qualifiers but only 9.42 total points. Just 14/68 versus 11/45 reached 600 given 550. No arm reached 700. Nine observed hits divided by a **simulated** 390 families × 8,192 assumed trials gives 12.31× against B. The reported 13.6× depends on the reference rate (Plan 42–43). Aggregate rows cannot establish family recurrence, ordinal dependence or a comparable 60-billion exposure for the separate 765 replay (`26.70/README.md:13–29`, Review 30–41).

**Costs.** Identical 65,536-deep cohorts gave 188,717 versus 194,513 seeds/s at 8,192 versus 16,384 per call (+3.07%). This isolates batching. Historical R10 ran at 999,988/39.802 = 25,124 IDs/s (`COMPUTE-RANK-AND-DEPTH-BENCHMARK.md:7–26,32–42`). At the proposed 100,000/s floor, pilot ranking costs 2,684 seconds versus 356 per arm sweeping. Equal CPU occupancy and sweep speed, ignoring finish, imply one-use break-even of **8.55×**. At that floor a full 2³² scan takes 11.93 hours, equivalent to 8.35 billion evaluations at 194,513/s. Measure CPU directly.

## 3. Model and pre-scan storage

Maximize `P(at least one verified score ≥766 by budget C)`. For fixed allocations and conditionally independent trials this is `1 − E[∏ᵢ(1−pᵢ)^nᵢ]` for uncertain family rates. Clustering can concentrate expected hits in fewer successful campaigns. Use verified pre-polish ≥550 per CPU-hour for screening, ≥600 for harm monitoring, and report ≥650/700/766 separately. No calibrated record probability follows.

**Use frozen structural rank as the baseline.** R10 maximizes over 62² windows (`phase3_rank.py:122–188`). The proposed 31² log-mean-exp rewards several good centers. Adjacent windows overlap heavily. Their combined weight does not measure independent chances. Respect half-open windows, scaled Nether coordinates, shared slots and basement eligibility (`policy.py:110–115`, `26.70/source/native/clustering/cl_core.c:376–386,507–524`).

**One challenger.** Fit a Gamma–Poisson regression on ranked training families’ common prefixes, including zeros. Let `Yᵢ` count verified ≥550 among `nᵢ` unique uppers, `Yᵢ|λᵢ ~ Poisson(nᵢλᵢ)`, `λᵢ ~ Gamma(k, rate=k/μᵢ)` and `log μᵢ = a − b log(rankᵢ)` with `b ≥ 0` and fixed inventory ranks. Estimate parameters by marginal likelihood. Promote by `(Yᵢ+k)/(nᵢ+k/μᵢ)` divided by training-stratum incremental CPU per upper including replay. Break ties by rank then unsigned ID.

At B rates, 65,536 draws yield 0.015 expected hits. Homogeneous Poisson sampling predicts 98.5% zeros and `3,072×0.015²/2 ≈ 0.35` same-family hit pairs across ranked training families. If dispersion is unstable, retain rank. Odd strides ensure uniqueness. Dependence remains possible. Defer zero-inflated models, boosting and unrestricted interactions. Check held-out calibration and deviance. Treat qualifier frequency as exploratory until it predicts later ≥550.

**Minimum inventory** (Plan 79–113). Keep two bytes per preliminary key in reversible scan order, eight per survivor (5–10%, four each for ID and detailed key), and 64 per original top-1% family for ID, components and center summaries. Preserve formula, lookup, grid, build, permutation, exclusion snapshot, cursors, clipping, missing codes, ties and checksummed manifests. Select before compression, regenerate whole boundary bins and widen keys if ordering changes. Compact costs 13.06–14.77 GB. Exact top-1% regeneration takes `42,949,673 / full-model IDs/s` seconds. Historical R10 speed would imply 28.5 minutes. Time the actual model.

The 16-byte option totals 81.78–83.49 GB. Its extra 68.72 GB adds 1.6 MB/s of writes at the floor, plus feature computation and subsequent reads. Test ten quarter-unit weighted counts, stronghold and Nether terms, feasible and effective center counts and flags. With `w ∝ exp(s)`, the derivative for a log-term multiplier is `Σwℓ(count)`, generally different from `ℓ(Σw count)`. Cheap weights omit village simulations. Encode missing terms separately from zero. Marginals lose co-location. Test village–monument covariance on regenerated finalists before storing more.

Review 9–21 reports packed full-model approximations recovering 55, 58 and 53 of 60 under three changes. The original top 1% contained all 60 each time. Benchmark both formats against writes disabled, including reads and regeneration. Freeze on block one. Validate against exact changed rankings on block two at equal 1% regeneration. Require ≥244/256 for each change. Enhanced storage must beat compact recall at matched cost or tie it more cheaply. Hold on uninformative tests. Require 10/10 separately for finalist use. Even perfect local recall cannot certify global extremes or recover arbitrary changes outside the saved subset.

## 4. Phase 7 experiment

Use 32 disjoint pools of previously unevaluated families. Draw 64 eligible uniform controls per pool first, then randomly distribute 6,144 families sampled without replacement from the first 16,384 remaining eligible ranks, 192 per pool. Record cheap rejects inside controls. Commit `[0,65536)` for all. Freeze 16 development pools and 16 untouched test pools before outcomes.

- In each development pool extend 14 random ranked and two random controls. Fit only on prefixes. Check calibration on extensions before freezing the challenger.
- In each test pool take four ranked families apiece by structural rank, shrinkage and best-score-first (`campaign.py:406–432`). Extend their union of size `U` plus `14−U` random passed-over ranked families and two random controls. Evaluate shared picks once, crediting hits and costs to each policy. Time batches by policy membership. Use only `[65536,1048576)` for future yield.

Log selection probabilities at both stages, including `(14−U)/(192−U)` for bypassed candidates. Fit conditional rates unweighted. Use inverse inclusion probabilities for population estimates on supported strata. Resample whole test pools with policies paired. Report disagreement yield, distinct winners, concentration and leave-one-pool sensitivity.

Total `8,192×65,536 + 512×983,040 = 1,040,187,392`, about 89 sweep minutes plus 8.5 minutes of singleton replay at B yield and 350.27/1,468 seconds each (`COMPUTE-48-CORE-RESULTS.md:11–19`). Budget negatives, retries and polish separately. At 16,384 per receipt, 24 negatives alone require 393,216 checks, exceeding Phase 5’s 210,000 cap.

Each held-out policy expects only `64×983,040×45/196,608,000 = 14.4` incremental ≥550 hits at B rates. **Screen only.** For 20% lift, independent Poisson planning gives `2(1.96+0.842)²/log²(1.2) ≈ 472` events per arm at 80% power, roughly 4.12 billion additional B-rate inputs combined, 5.9 sweep hours at nominal two-sided 5% significance. Resize independent confirmation for clustering, overlap, repeated tests and measured costs.

## 5. Production decision and Phase 9 loop

Compare equal CPU budgets including inventory, controls, filtering, learning, retries, commits and finish. Count shared process CPU once. Show one-use and attainable reuse separately (Plan 151–159). Broad and fixed share a 42,949,672,960-evaluation ceiling. A full scan alone adds 19.45% in sweep-equivalent time at the assumed rates.

| Strategy | Decision |
|---|---|
| Uniform | Retain on failed gates, uncertainty or uneconomic ranking. |
| Broad ranked | Choose if selection repays costs and independent depth tests favor breadth. Its cutoff is eight times tighter than the pilot’s. |
| Fixed ten | Require replicated deep superiority over breadth at extreme ranks. Interleave chunks explicitly. Current dispatch drains families sequentially (`campaign.py:651–657`). |
| Progressive ten | Require early evidence to beat rank alone on fresh ranges at each narrowing, including 512→32→10. Keep sampling passed-over families. |

At equal unit costs, 5% of Phase 7 yields about 11.9/2.9 B hits at 550/600. Across 8,192 → 512 → 32 → 10 it buys 410 → 26 → 1.6 → 0.5 equivalent families per stage. Even 492 expected control hits cannot replace independent deep families. Pool surveillance across blocks. Fund independent comparisons separately.

Refit after each complete new training cohort. Freeze one challenger, feature and training digests, costs, schedules and decision before fresh confirmation. For attempt `j≥1` spend one-sided `0.025/2ʲ` on paired ≥550 superiority, requiring a lower ratio bound above one. Also require ≥600 point ratio ≥1 and one-sided 95% lower bound >0.8 (proposed 20% harm margin). Sparse or zero denominators defer adoption. Track costs and ≥600 yield by depth. Revert on confirmed harm (≥600 upper bound below 0.8). Halt on integrity failure. Preserve committed schedules and version every rollback. Pause production at ≥766 for independent replay and polish. Stop on verification. In-game confirmation remains separate.

## 6. Disagreements and proposed plan edits

- **Phases 1–5.** Complete all 32 pairs. Require ≥60 ranked hits at 550, ≥2× search-and-finish CPU yield, paired 2.5th percentile >1, positive qualifier structure shift and resolved ≥600 concerns (Plan 161–169). Report the top 32 per ranked block separately to probe broad selectivity without extra evaluations. Hold if payback depends on repeating spent ranks.
- **Phases 6–8.** Fully rescore sampled rejects. Report miss intervals. A pilot pool covers roughly 1/16 of IDs. Under uniform sampling, `1−(15/16)¹⁰ ≈ 47.6%` describes including a top-ten ID. Distinguish reservations from committed exposure. Under the writer lock check reservations and permutation overlap. Continue only verified parent schedules with identical offset, odd stride and committed cursor. Otherwise exclude. Keep continuations outside fresh holdouts (`batch.py:21–44`, `fresh.py:84–106`, `campaign.py:62–66`).
- **Phase 9.** Pair policies within pools to save shared evaluations. Compare a frozen winner against rank alone on independent pools before adoption. Rebuild learning rows without duplicates by campaign identity and receipt sequence/digest, retaining ranges, decisions, zeros and timing logs. Crash-test reconciliation and block decisions on missing charges (`campaign.py:664–726`). Update measured families first. Require an independent win to rerank untouched families and new economic approval to rescan. Whether improvements persist above 700 remains unknown.

## 7. Provenance

Codex lead `/root` completed synthesis and independent checks. Three GPT-6.3-Astra specialists completed their reviews at Extra High effort — `/root/evidence` (mathematics), `/root/learning` (model and storage), `/root/adversarial` (failure analysis). Lead effort was not exposed. Private prototype arrays, original sweep logs and remote databases were outside the permitted inputs. No seed evaluations or implementation.
