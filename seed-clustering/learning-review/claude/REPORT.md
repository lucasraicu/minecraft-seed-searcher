# Learning review · Claude team

Labels: **[M]** measured, **[D]** mathematical deduction, **[S]** simulation, **[X]** extrapolation or speculation. "Hit" means a verified score ≥550 unless stated. "Lift" means hits per seed relative to uniform families. PLAN line numbers refer to the version with SHA-256 prefix `d068dd53a592`.

## 1. Verdict and three most important changes

**Revise, then go.** Ranking is worth testing, but the pilot gate would reject good rankers, and the plan scans before it learns.

1. **Replace the pilot gates.** A ranker with a true 3× lift fails the 60-hit gate 97% of the time [D].
2. **Learn before scanning.** Spend about 22 core-hours measuring how yield changes with rank inside the pilot's 268M families. Only then decide on the 573 core-hour scan.
3. **Drop the 16-byte summary.** Keep the compact files, add a second key to the existing 64-byte records, and store a small uniform sample.

## 2. Evidence audit

**What the archive shows** ([campaigns.json](../../26.70/evidence/campaigns.json), [analysis.json](../../26.70/evidence/analysis.json)), 196,608,000 seeds per arm [M]:

| Arm | Qualifiers | ≥500 | ≥550 | ≥600 | ≥650 | ≥700 | CPU-h |
|---|---:|---:|---:|---:|---:|---:|---:|
| B, uniform | 403 | 120 | 45 | 11 | 2 | 0 | 17.22 |
| R10, ranked | 512 | 185 | 68 | 14 | 3 | 0 | 20.76 |

- **Ranked seeds cost more.** R10 used 1.205× the CPU per seed [M], so lift must exceed cost.
- **The tail thins.** The exponent that best suits a threshold is its local tail slope [D]: 0.028 at 550 and 0.035 at 600 [M], then roughly 0.05 at 700 and 0.06 at 766 [X]. The plan's θ = 0.03 is therefore a 550-tuned key.
- **Leftover family variation is unsettled.** Let φ be the squared coefficient of variation of family rates that rank does not explain. Same-family pairs were 13 against 3.4 expected in B, and 4 against 5.5 in R10 (families × depth inferred as 24,000 × 8,192). The [review's](../../COMPUTE-RANKED-FAMILY-REVIEW.md) 25 against 18.59 gives φ ≈ 0.34, with a 95% range of −0.13 to 0.99.

**Gaps.** Block aggregates contain no family IDs, so they cannot estimate φ or calibrate rank. No arm reached 700, so nothing here measures yield at 766.

## 3. Model and pre-scan storage

**Objective.** Rank families by expected ≥766 hits per CPU-second. With known rates, P(at least one) = 1 − exp(−Σ nλ), so maximizing expected count also maximizes the chance of a record [D]. They differ only when one uncertain family dominates the budget. The unknown 766 base rate cancels when ordering families.

**Does targeting 550+ hurt 700+?** Mildly. In a toy model, the θ = 0.03 key kept about 97% of the best achievable 766 yield [S]. The larger risk is the adoption rule: a 766-tuned key looked 5% *worse* at ≥550 there and would be rejected.

**Baseline.** One row per family and new upper range:

`hits ~ Poisson(n · exp(a + b·x))`, where `x` = detailed key minus log mean exp(key) over the pool, and `n` = distinct uppers evaluated.

Fit `a` and `b` only, with prior b ~ N(1, 0.5²). Train on **≥500** (2.7× the events of ≥550, with similar lift: 1.54 against 1.51 [M]). Judge on fresh verified **≥550 per CPU-hour**. Keep every zero-hit family in the fit; at least 98% of B families had no qualifier. Fit unweighted, and use inverse inclusion probabilities only for population totals. Give no extra credit for keys above the highest tested.

**Challenger.** Add each visited family's own results:

`rate = μ · (k + h) / (k + n·μ)`, with `μ = exp(a + b·x)`, `k = 1/φ`, starting at k = 3.

The plan's formula (PLAN:222) holds prior exposure constant, which silently assumes less variation in better-ranked families [D]. Fix `k` instead. The practical difference is small: within 3% [S].

**Rejected.** Component reweighting would need about 5,600 events to detect a halved village weight; Phase 7 yields 238 at the uniform rate. Gradient boosting cannot extrapolate to the top ranks. A full hierarchical model gives nearly the same answer.

**Storage.** If old and new keys are roughly jointly normal, the plan's stress tests imply correlations ≥0.98. New top-8,192 families then essentially never fall outside the old top 1% [D, assumption]. Even at 0.85 the expected loss is 0.06%. All 60 new leaders stayed inside it in every test [M].

| Layer | Contents | Size |
|---|---|---:|
| All families | 2-byte first-pass score | 8.59 GB |
| Survivors | 4-byte ID, 4-byte detailed key | 1.72–3.44 GB |
| Top 1% | 64 bytes: ID, θ = 0.03 key, **θ = 0.05 key**, first-pass score, flags, ten mean counts, stronghold and Nether terms, feasible and effective centers, two best centers with counts | 2.75 GB |
| **Uniform sample, new** | 2²⁰ families, including rejects, same 64-byte record plus inclusion probability | 0.07 GB |

- **Counts are not log contributions.** Use stored counts for diagnosis and exact keys for ordering.
- **Rescoring is cheap.** At the 100,000/s floor with 5% retention, pass two must handle ≥5,000 families/s, so rescoring the top 1% takes ≤2.4 hours. The 16-byte option adds 68.7 GB plus encoding and validation work, for no demonstrated gain.
- **High recall does not prove top-10 recall.** The first pass omits strongholds, so losses may be systematic. Record the worst first-pass percentile among the full top 256 in both reference blocks.

## 4. Phase 7 experiment

**Pilot gate first.** The uniform rate is a constant of a deterministic evaluator, so pool the archived 45 hits with the fresh control. If the fresh control is ≤6 or ≥26 (1.4% chance), investigate instead of pooling. Take CPU cost from fresh arms only. Pass if the one-sided 95% lower bound on the CPU-adjusted ratio exceeds 1.0.

| True lift | 1 | 1.5 | 2 | 3 | 4 |
|---|---:|---:|---:|---:|---:|
| Current 60-hit gate | 0 | 0 | 0 | 0.03 | 0.59 |
| Proposed, cost 1.2× | 0 | 0.21 | 0.74 | 1.00 | 1.00 |
| Proposed, cost 1.5× | 0 | 0.03 | 0.35 | 0.97 | 1.00 |

**Then split Phase 7 around the scan.** The total equals the plan's ceiling.

| Step | Families × new uppers | Evaluations | Role |
|---|---|---:|---|
| 7A, before scan | 5 groups of 960 × 65,536: uniform, and pilot-pool bands 10⁻²–10⁻¹, 10⁻³–10⁻², 10⁻⁴–10⁻³, 3×10⁻⁵–10⁻⁴ | 314,572,800 | Train `a`, `b` |
| 7B, stage one | 3,072 × 65,536: ranks 1–512 plus 2,560 sampled from 513–16,384 | 201,326,592 | Update |
| 7B, stage two | 512 × 983,040, ordinals from 65,536 | 503,316,480 | Confirm promotion, measure φ |
| 7B, top ten | 10 × 2,097,152, ordinals from 1,048,576 | 20,971,520 | Test the extreme ranks |
| **Total** | | **1,040,187,392** | About 73 core-hours at uniform cost |

- **7A is decisive.** Mostly-top-rank sampling cannot identify a slope. These bands estimate it to about ±0.03 per normal unit of rank [D].
- **Scan rule.** Scan only if the lower bound on projected gain exceeds B/(B − 573), where B is the approved production budget in core-hours. At 42.95B evaluations (3,035 core-hours, 63 hours) that is 1.23, which needs a slope of about 0.36. Development data suggest 0.95 [X]. At 1,500 core-hours the bar is 1.62. If it fails, run 7B and production on the pilot pool.
- **Stage two picks.** Union of the top 256 by rank and the top 256 by the challenger. Fill remaining slots with random passed-over families.
- **Validity.** Fresh uppers in a selected family validly test *continuing that family*. Rules for choosing *new* families need families whose outcomes were never used. Pool membership is not exposure: only 16,384 of 268M pilot families will have outcomes.
- **Uncertainty.** Cluster by family; repeated hits inflate variance by 1 + φ × hits per family.
- **Limit.** At lift 3 and φ = 0.35, promotion by hits beats rank alone by only 6%, and the test detects it 45% of the time [S]. At lift 12 the gain is 15% and detection near-certain. Decide on the φ estimate (standard error 0.03–0.06), not this head-to-head.
- **Confirming a new ranker** at 1.3× costs about 0.6B further evaluations. Do it in Phase 9 as productive search.

## 5. Production decision and Phase 9 loop

Depth has no diminishing return while a family's rate is constant [D]. Breadth buys information and insurance against a wrong top rank. Compare at equal CPU, with ranking, verification and polish included.

| Strategy | Choose when (95% limits) |
|---|---|
| 0 · Uniform | Ranked yield per CPU-hour, ranking included, is not shown above uniform |
| 3 · Progressive | Default once ranking is validated |
| 2 · Fixed ten | φ upper limit <0.15, slope lower limit >0, and ranks 1–10 reach ≥0.8× predicted ≥500 yield |
| 1 · Broad | φ upper limit <0.15, but the slope or ranks 1–10 fall short |

Progressive is the default because its downside was small: about 3% below fixed ten at φ = 0, and well ahead at φ = 0.35 [S; lifts at extreme ranks are X].

**Promotion.** Use the challenger index at each cut, never best score first; that simulated at 129 against 338 for the index [S]. Always carry ranks 1–10 into stage two. Every 2²⁸ uppers, pause a finalist whose updated rate is below 0.9× the best reserve and keep its cursor.

**Phase 9.**

- **Refit** `a`, `b` and φ at stage boundaries or after 500 new ≥500 hits. Apply to future picks only.
- **Exploration, 5% of CPU:** 4% on incumbent-versus-challenger disagreements, 1% on passed-over families, **0% uniform**. A deterministic evaluator cannot drift, and ranker comparisons do not use the uniform rate.
- **Disagreements only** is valid and efficient because shared picks cancel. Report the portfolio ratio with them included, corrected for unequal CPU.
- **Reorder stored candidates:** look at 100, 200 and 400 disagreement hits, and adopt at ≥59, 111 and 214 challenger hits. A truly 0.8× ranker passes 0.3% of the time, an equal one 13% (harmless), a 1.3× one 91%. At lift 3, 400 hits cost about 0.5B evaluations.
- **New scan:** look at 250, 500 and 1,000 with ≥145, 278 and 539, *and* clear the B/(B − 573) test.
- **≥600 guard:** block adoption only when the 95% upper bound is below 1. The current wording is unresolvable at these counts.
- **First candidate:** the θ = 0.05 key. Its expected advantage lies above 700, so require only non-inferiority at ≥550 (lower bound ≥0.9).
- **Roll back** when observed/predicted hits leave 0.8–1.25 with at least 100 events. Never alter committed schedules.

**What would change our minds.** The strongest opposing explanation is that rank explains everything (φ ≈ 0) and ≥550 skill does not carry to 766. The cheapest decisive experiment is 7A: 28 minutes of evaluation. Failure means yield does not rise across bands. The fallback is strategy 0.

## 6. Disagreements and proposed plan edits

| Disagreement | Resolution |
|---|---|
| Uniform control after Phase 7: 1% or none | None. It informs no remaining decision |
| Is leftover family variation real? | Unknown, between 0 and 1. Measure φ in stage two |
| Role of ≥600 | Monitor and harm veto, not a pass requirement |
| Fixed ten only if φ <0.05 | Not achievable with a standard error of 0.03–0.06. Use 0.15 |

**Edits.**

- **Phase 3 (PLAN:91, 124–128).** Replace the 16-byte experiment with: "Rescore the compact top 1% under θ = 0.05 and recover ≥244 of the exact top 256 on both reference blocks." Add the θ = 0.05 key and the 2²⁰ uniform sample.
- **Phase 5 (PLAN:185–186).** Replace both gates with: "One-sided 95% lower bound above 1.0 on the CPU-adjusted ≥550 ratio, pooling archived B counts with the fresh control." Drop the structure-shift gate; W10 passed it at a ratio of 0.993.
- **Phase 6 (PLAN:207).** Prepend: "Run 7A first. Scan only if the projected-gain lower bound exceeds B/(B − scan core-hours)."
- **Phase 7 (PLAN:209).** Replace "mostly top ranks" with the table in section 4.
- **Phases 7–8 code.** [batch.py](../../26.70/source/src/seed_search/clustering/batch.py#L21) excludes every reserved family, so continuation needs a tested parent-to-child exemption. Campaigns open their next round automatically; use one campaign per stage to preserve the Phase 8 pause.
- **Discovery log (PLAN:139).** Withhold held-out results below 766 until analysis is frozen.
- **Phase 9 (PLAN:241).** Replace the 5% control and adoption rule with section 5.

**Still unknown:** the lift of the new ranker, the slope beyond the top 0.3%, φ, whether early ≥500 hits predict ≥600 or 766, real pass-two speed, and the CPU cost of highly ranked families.

## 7. Provenance

| Role | Model and effort | Status |
|---|---|---|
| Lead, synthesis and checks | Claude Opus 5.5 | Complete |
| Specialist 1, modeling | Claude subagent, inherited model, max effort | Complete |
| Specialist 2, experimental design | Claude subagent, inherited model, max effort | Complete |
| Specialist 3, exploration and promotion | Claude subagent, inherited model, max effort | Complete |

- The lead recomputed the tail slopes, gate pass rates, sample sizes, sequential rules, scan gain, ledger and stage-two simulation. The toy model (97%, 5%) and strategy simulation (338, 195, 190, 129) come from single specialists and were not reproduced. The toy model guessed some structure parameters; trust direction, not magnitude.
- PLAN changed during the review. Findings were reconciled to the cited version.
- Not accessed: `positives.jsonl.gz` (not a named input), the private archives, compute-host and other teams' reports. No seeds were evaluated and no repository code was run. Calculations were in memory; the tool harness kept output logs outside the repository.
