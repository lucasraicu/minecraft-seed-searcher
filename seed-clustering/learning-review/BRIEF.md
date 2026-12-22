# Bedrock 26.70 learning review · shared brief

**Question.** What is the simplest defensible way to learn which lower-32 families deserve more upper-half evaluations, improve the ranking between campaigns, and minimize repeat scans? Recommend what to store **before Phase 6** and how to use it in **Phases 7 and 9**. The ultimate goal is a verified v3 prediction ≥766. Do not change the 64-bit v3 scoring rules.

## Conduct

Work in `${HOME}/Downloads/minecraft-seed-searcher`. This is an independent research assignment. Each team has one lead and exactly three specialists. The lead assigns roles once, passes this brief and the relevant evidence to each specialist, checks their results and writes one synthesis. Specialists work independently, return concise findings privately to their lead and never delegate. No team may read another team's prompt, notes or report before all three reports are complete. Avoid directory-wide searches that might reveal them.

- Read the repository instructions and handoff as applicable, then the relevant plan and evidence below. Phases 1–5 are a proposal. The later roadmap is provisional. Independently challenge the revised assumptions.
- Only the lead may create its assigned `REPORT.md`. Use the exact path in the team prompt. Do not overwrite an existing report. No other file changes, scripts, generated datasets, scratch files, code edits, plan or handoff edits, installs, commits, pushes, SSH, deployments, seed evaluations, worker permission changes or external sharing. No actions on compute-host.
- Use local read-only file tools. Equivalent inspection commands may use `git status -sb`, `git rev-parse --short HEAD`, `cat`, `head`, `sed -n` and `rg -n` on the named inputs only. For simple recalculation, use in-memory arithmetic or a non-writing `python3 -IB` standard-library calculation reading the named JSON inputs. No execution of repository or prototype code. Where a worker requires exact shell grants, give it named context files and no shell access instead. Keep each specialist to one focused review, about 500 words and at most one targeted clarification. No additional model calls for routine proofreading.
- If three genuine specialists of the requested family cannot be started, disclose the limitation and which roles are missing. Return any completed work as partial in chat. Do not simulate multiple agents, silently substitute a model or mark the report complete. If file writing is unavailable, return the complete Markdown in chat with its intended path and say it was not saved.

## Common inputs

Read these paths relative to the repository root. Use the plan as a proposal to challenge. Treat past comparisons as development evidence.

- `seed-clustering/COMPUTE-RANKED-FAMILY-PLAN.md` and `seed-clustering/COMPUTE-RANKED-FAMILY-REVIEW.md` — the revised pilot, post-pilot options and verification notes. The notes summarize development data, not a fresh holdout.
- `seed-clustering/COMPUTE-48-CORE-RESULTS.md` and `seed-clustering/COMPUTE-RANK-AND-DEPTH-BENCHMARK.md` — measured costs, controls and limits.
- `seed-clustering/26.70/README.md`, `seed-clustering/26.70/evidence/analysis.json` and `seed-clustering/26.70/evidence/campaigns.json` — historical results. Verify what can be inferred from block aggregates and what would require individual exposure data.
- As needed under `seed-clustering/26.70/source/`, inspect `src/seed_search/clustering/{policy,phase3_rank,phase3_analysis,campaign,batch,fresh}.py`, `src/seed_search/realm/blueprint.py` and `native/clustering/{cl.h,cl_core.c}`. Read relevant sections only. Cite repository paths with line numbers or JSON keys in the report.

## Decisions every team must address

1. **Target and model.** Distinguish the chance of at least one record from expected verified counts per CPU-hour. Audit the use of 550+, 600+ and higher thresholds. Give a simple baseline and one recommended challenger or explain why the baseline should stay. Specify the training unit, outcome, exposure, costs and handling of sparse or zero-hit families. No invented 766 probabilities.
2. **Pre-scan data.** Check the 16-byte candidate against the compact baseline and exact rescoring of the old top 1%. Distinguish weighted counts from log contributions, the cheap pass from full-model features, and high overall recall from preserving top-10 candidates. Quantify write, storage and regeneration costs. Propose a larger layout only for a specific demonstrated failure.
3. **Phase 7.** Audit the proposed combined 8,192 → 512 experiment, including controls and passed-over families within its budget. Specify a promotion rule, disjoint evaluation ranges, exposure, population weighting versus model fitting, holdouts, sample size, rare-event uncertainty and the additional cost of independent confirmation. Distinguish pilot pool membership from actual prior exposure. Give the smallest practical fix.
4. **Production and Phase 9.** Explain how to choose between random, broad ranked, fixed 10 and progressive 10. Give concrete update triggers, controls, acceptance and rollback rules. Check whether a 5% control budget can answer the question at each depth, and how to preserve eligibility and checkpoints. Compare alternatives at matched CPU cost.
5. **What would change your mind?** Name the strongest opposing explanation, the cheapest decisive experiment, a failure condition and a fallback. Separate observations, calculations, assumptions and recommendations. Challenge the plan even if your preferred approach matches it.

## Report contract

Keep one self-contained synthesis of approximately 1,200–1,800 words. The lead should reconcile disagreements and check arithmetic directly. Avoid concatenating specialist transcripts. Include these sections in order.

1. **Verdict and three most important changes** with a go, revise or hold recommendation for the current plan.
2. **Evidence audit** with verifiable references, reproducible calculations and gaps.
3. **Model and pre-scan storage** with the minimum field layout, reranking limits and alternatives rejected.
4. **Phase 7 experiment** with counts, cost, splits, uncertainty and adoption test.
5. **Production decision and Phase 9 loop** with an explicit rule for each strategy, promotion, monitoring and rollback.
6. **Disagreements and proposed plan edits** with concise replacement text or precise edits by phase. State which results are still unknown.
7. **Provenance** listing the lead, three actual specialists, role and completion status, model and effort where exposed, and any inaccessible evidence. Never invent IDs or usage.

End with a short chat response giving the saved report path, completion status and main objection. Stop after your own synthesis. The later cross-team review belongs to Codex in the original conversation.
