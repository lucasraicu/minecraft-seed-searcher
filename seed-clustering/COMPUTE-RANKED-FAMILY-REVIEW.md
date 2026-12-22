# Ranked-family review · evidence checked December 20, 2026

This note records the checks behind the [revised plan](COMPUTE-RANKED-FAMILY-PLAN.md). Calculations used local archives, source inspection and Claude’s saved arrays. No new seeds were evaluated. Array checks reproduce statistics from the supplied outputs. They do not establish that the prototype generates correct worlds.

## Findings 1–4 · before the pilot

**1. Ocean Ruins.** Count `anchors[0].optional_structures.ocean_ruin.predicted_viable` in both singleton and batched records in [history](26.70/evidence/history.jsonl.xz) and [polish](26.70/evidence/polish.jsonl.xz). The 1,037 historical and 100 polished seeds are distinct. Of these, 1,136 earn 20 points and one earns 10. All counts agree with Claude’s extract. This selected sample supports omitting a separate ranking term. It does not prove saturation for every world. Preserve [v3 scoring](26.70/source/src/seed_search/realm/blueprint.py#L680) and the original clustering policy.

**2–3. Stress tests and storage.** Recomputed stable descending top-60 sets for six arrays, one baseline and five changes, over the same 60,000 distinct IDs. Each top-60 boundary had one value at the cutoff. Each column below counts hits among the changed model’s top 60.

| Change | Old top 60 | Weighted means | Best center | Packed approximation | Old top 600 |
|---|---:|---:|---:|---:|---:|
| Ancient City log term ×1.2 | 60 | 60 | 56 | — | 60 |
| Mansion probability ×0.8 | 60 | 60 | 60 | — | 60 |
| θ 0.03 → 0.04 | 48 | 56 | 51 | 55 | 60 |
| Village log term ×0.5 and Monument ×1.5 | 55 | 59 | 47 | 58 | 60 |
| θ 0.05 and Mansion log term ×1.5 | 44 | 53 | 46 | 53 | 60 |

Claude’s interpolation used **weighted mean counts** from the full prototype, columns 25–34 of `st.npy`, plus terms 11–12. It evaluated the changed and original log tables at those counts and added the difference and first-order bonus adjustment to the old score. Best-center counts use columns 35–44 and terms 45–46. For the packed sensitivity check, round counts to quarters, stronghold and Nether terms to 1/32 and 1/128 and scores to 1/1,024. These rounded full-model inputs are more informative than the cheap pass may be. The 59/60 result cannot certify the packed implementation or its much tighter production cutoff.

The old top 1% contains all 60 leaders after each change. Test the cost of exact rescoring that subset as a real alternative. Require gains on changed membership and equal recomputation budgets before paying for broader summaries. The saved nine [parent seeds](26.70/evidence/parents.json) all score ≥725. Using the saved `U3` values against the 400,000-score `bigS` reference, three fall in the top decile and none in the top 1%. Treat that small selected set as a warning, not a base rate.

**4. Fallback.** [The launcher](26.70/source/src/seed_search/clustering/batch.py#L35) rejects unfamiliar live presets when reconstructing reservations. Resume and finish also check the preset and release. The candidate launcher needs an explicit compatibility test in both directions. The old executable cannot serve as the fallback creator in a root containing pilot runs.

## Findings 5–11 · decisions after the pilot

| Finding | Independent check and disposition |
|---|---|
| 5 · Equal spending | 10 × 2³² = 16,384 × 2,621,440 = 42,949,672,960 full seeds. The broad alternative can use the same seed budget. Compare at matched CPU cost including ranking, learning, finish and control work. |
| 6 · Promotion | [Current ordering](26.70/source/src/seed_search/clustering/campaign.py#L406) starts with best score. Counts of unordered same-family qualifier pairs are 13, 8 and 4 in B, historical B and R10. Claude’s fitted rate model implies about 18.59 combined. A Poisson upper tail at 25 is about 0.089 under that assumption. Test a rank-adjusted hit rate against rank-only and best-score choices. |
| 7 · Reuse exposure | Original 7A+B cost 1,027,604,480. The first two progressive stages cost 8,192 × 65,536 + 512 × (1,048,576 − 65,536) = 1,040,187,392. Reuse schedules, controls and observations. Nominally 90–95% of uniform draws fall outside the cheap shortlist. Measure actual overlap and audit rejects separately for ranker accuracy. |
| 8 · Learning | The old top five bands span 10 million IDs, about 0.233% of 2³². The quoted 0.116% comes from normalizing against two population totals when adding the separate uniform cohort. Use defensible sampling weights for population estimates. An unweighted conditional fit is a baseline to test. With independent Poisson counts, 80% power and two-sided 5% significance, 2 × (1.96 + 0.842)² / log(1.2)² ≈ 472 events per arm. Clustering, costs and overlap change this estimate. |
| 9 · Stop at goal | The [archive](26.70/README.md) verifies 589,824,000 comparison seeds and a separate 765 replay control. The reviewed evidence does not document 60 billion independent uniform trials under identical rules. Exclude the quoted 2% chance, 16× gain and 7-hour prediction from decisions. Pause record production for immediate independent verification. Keep the fixed pilot intact. |
| 10 · Verification | [Stock checks](26.70/source/src/seed_search/clustering/shadow.py#L184) replay all qualifying seeds individually. The [Linux positives suite](COMPUTE-48-CORE-RESULTS.md) took 350.27 s for 1,468 inputs. At 2.5× the historical B qualifying rate, 42.95 billion seeds would yield about 220,092 qualifiers and 14.6 hours at that cost. This is a scenario. Measure actual cost. Retain all checks unless a separately validated protocol is approved. |
| 11 · Overlap | [Fresh scheduling](26.70/source/src/seed_search/clustering/fresh.py#L84) rejects an entire proposed family on any known permutation collision. The archive has 295.8 million scheduled permutation entries. A uniform approximation gives 1 − exp(−10 × 295.8M / 2³²) ≈ 49.8% for any collision among 10 exhaustive families. Use exact checks and reconcile prior coverage. The pilot pool’s approximate 47.6% chance of containing a top-10 ID is different from actually evaluating that family. |

[Campaign creation](26.70/source/src/seed_search/clustering/campaign.py#L282) allows contiguous rounds with a nonzero initial ordinal. This alone does not authorize a second reservation or import a prior result. Continuation must bind the parent identity, schedule, checked coverage and unspent budget under the writer lock.

**Simulation check for finding 6.** I independently reproduced the comparison using Claude’s assumptions, seed 5 and 40 trials per setting. With residual family variation (squared coefficient of variation 0.35 or 1), ranking by the adjusted hit rate achieved 1.78–2.05× the simulated yield of promotion by best score. With no residual variation the range was 1.00–1.46× and fixed top 10 matched or beat both. The simulation imposes a relationship between qualifier counts and exceptional scores. It cannot prove that relationship exists in the search.

**Provenance for finding 9.** [Parents](26.70/evidence/parents.json) attributes the 765 to `web-sweep-20261211-022113-a33da770/half-2/top50.json`. The original run manifest and coverage logs were unavailable in the checked local sources. Replaying this seed confirms the result under the archived evaluator. It cannot establish the sampling policy, unique trial count or settings of all earlier sweeps.

## Reproduction references

The original external scratch outputs are temporary. Input SHA-256 prefixes were `8ef3b33c7430` for `st.npy`, `6fdea17e75a9` for `st.u32`, `00432ebd0035` for `stress.py` and `ef1b63bf147c` for `rank5.c`. Existing private Mac archives contain the earlier review and follow-up data. No scratch executables were run.
