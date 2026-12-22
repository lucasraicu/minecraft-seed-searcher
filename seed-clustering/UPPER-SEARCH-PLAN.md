# Bedrock 26.70 upper-half search on the configured host

**For approval · December 21, 2026 · No search or reservation made**

Start with **2,000,000,000 fresh full seeds** from the completed [lower-half inventory](LOWER-10PCT-SCAN-PLAN.md). Use those discoveries to decide where to spend the remaining search time. Preserve every qualifying record. The previous best predictor score is 761. Flag every score of 766 or higher and keep searching.

Approval would cover the small operator, isolated tests, one detached Phase A, a read-only optimization review and automatic Phase B under the rules below. The proposed limits are **24 billion additional seeds or Wednesday, December 23 at 02:00 Chicago time, whichever comes first**. The seed ceiling comes from the upper end of the earlier proposal. The time limit applies to both phases. Leave until 08:00 for final checks. No second machine, evaluator changes, replay of old searches, Git publication or live-world changes are included.

## 1. Confirm the inputs and launch conditions

Codex owns implementation, launch, independent checks and reporting. Connect with `ssh "$SEED_SSH_TARGET"` and verify the remote user is `$SEED_USERNAME`. Keep the verified release at `~/seed-clustering-releases/ranked-c5f1f1d-v1/` unchanged. All private paths below are relative to `$SEED_STORAGE_PATH/seed-clustering-26.70/`.

- Recheck `lower10-v1/SUCCESS.json`, export hashes, all 4,096 distinct lower IDs and their original rank order. The observed SHA-256 of `top4096.csv` is `85f552ac88337c78ba980fb2131f4e439f238aa354fba13cc0400f59a31ffb53`.
- Verify the release manifest, v3 predictor, upper and stock binary identities and all six qualification ledgers against `ranked-20261220/logs/qa-verified.json`. Require the original search idle, no duplicate job, working SQLite locks, adequate storage for projected results and backups, and at least 10 GiB free throughout. Stop on drift.
- Use the qualified **8 concurrent sweeps × 6 OpenMP threads**, pinned to CPUs 0–47, one thread per physical core. Disable dynamic OpenMP teams and set BLAS to one thread. Confirm actual affinity, thread counts, CPU time and wall time. Stock verification uses the established six-thread path. Other users were running roughly 48 CPU-equivalents of work at inspection. Do not displace them or assume exclusive capacity.
- Use a dedicated detached tmux session, one job lock and the existing shared `runs/` writer lock. Test logout and duplicate-start refusal first. Confirm from a fresh SSH connection that the job has zero attached clients, holds the lock and is advancing committed coverage before declaring the Mac safe to close.

## 2. Phase A allocation

Keep original ranks even when a family is excluded. The inventory flags 256 pilot families and one archived exclusion. For example, ranks 27, 28, 29 and 32 are reserved. Respect whole-family reservations. Recheck every scheduled range before use.

| Original rank | Share | New full seeds | Unflagged families now | Upper halves per family if unchanged | Families getting one extra |
|---|---:|---:|---:|---:|---:|
| 1–32 | 20% | 400,000,000 | 28 | 14,285,714 | 8 |
| 33–128 | 30% | 600,000,000 | 89 | 6,741,573 | 3 |
| 129–512 | 25% | 500,000,000 | 362 | 1,381,215 | 170 |
| 513–4,096 | 25% | 500,000,000 | 3,360 | 148,809 | 1,760 |
| **Total** | **100%** | **2,000,000,000** | **3,839** | | |

1. Under the existing reservation rules, reconcile archived exposures and every planned, paused or completed campaign. Use `family_schedule` with proposed key 26701221 and its odd stride. Sort each tier by `control_hash(26701222, low32)`, breaking ties by unsigned lower ID. Freeze the order before seeing any outcomes.
2. Divide each budget by its eligible family count. Give the first remainder families one additional upper half. Use up to two uniform-depth prefix campaigns per tier. Check each entire proposed interval against archived permutations. Remove conflicts, recompute within that tier and repeat to stability. Refuse an empty tier, impossible depth, changed inventory or stale reservation. Record every exclusion and recheck at creation under lock.
3. Rotate through the four tiers in 20 passes of 20M, 30M, 25M and 25M seeds respectively. Rotate the starting tier each pass. Use bounded calls to the existing runner, crossing cohort boundaries as needed. Finalize each cohort with its last call unrestricted by a seed limit once its remaining scheduled size fits. Keep the deadline guard active. Reconcile exact committed counts after each window.
4. Use the unchanged [full evaluator](26.70/source/src/seed_search/clustering/campaign.py) with survivor retention, zero misses, score cutoff zero and center refinement enabled. Keep the existing 16,384-input chunks and atomic commits. Record measured sweep rate, CPU time, elapsed time, verification cost and projected finish after the first 100M and each subsequent pass. Label unmeasured costs as estimates.

**Timing from launch.** At 200–250K full seeds/s the sweep alone takes 2h13m–2h47m. [Earlier operator sweeps](COMPUTE-PHASE-8-DECISION.md#resources-and-recovery) measured 87,824–160,401/s, giving about **3h28m–6h20m** at those rates. Planning, range checks, independent replay and polish add time. The previous 503.3M extension took another 1,194 seconds to finish after sweeping. Reforecast from actual throughput and verification timings. No fixed Phase B volume is promised.

## 3. Verify and decide once

For every completed campaign, reconcile scheduled intervals, coverage, receipt digests, qualifying rows and unique full seeds. Replay **every qualifier** using the independent stock predictor and 24 evenly spaced zero-hit receipts. Set its replay allowance to the actual qualifier count plus 24 × 16,384, with a single recorded finish attempt. Polish up to 100 leaders per campaign. Keep discovery scores separate from polish. Any disagreement, missing receipt or ambiguous debit blocks promotion. Phase B requires exact verified totals in all four rows above.

Count each full seed once at each raw threshold ≥550, ≥600, ≥650, ≥700, ≥750 and ≥766. Report hits per million fresh seeds and per CPU-hour including verification. Charge each tier its measured sweep and finish CPU plus its share of common setup CPU proportional to seed count. Report the best scores, contributing families, concentration and first-half versus second-half rates by ordinal. A measures the performance of these allocations. The different depths and lack of a uniform control limit conclusions about rank alone.

**Proposed automatic rule.** Compare ranks 1–128 with 129–4,096, one billion exposures each. For ≥600, divide the first group's rate by the second's. Use 10,000 family bootstrap draws with replacement within each tier, proposed seed 26701223, preserving the original tier weights. Resample whole families with their counts and exposures, using the original number of draws per tier. Include zero-hit families. Use the 2.5th and 97.5th percentiles. Repeat at ≥650. Treat undefined ratios, conflicting evidence or a reversal in the ≥600 CPU-hour comparison as inconclusive. Freeze this decision before opening B.

| Verified outcome | Phase B share of new seeds |
|---|---|
| ≥600 lower confidence limit above 1 and observed ≥650 rate no lower in the top group | 90% to ranks 1–128, split between its two tiers in proportion to their ≥600 rates. Give 5% to each remaining tier. |
| ≥600 upper confidence limit below 1 and observed ≥650 rate no higher in the top group | 90% to the stronger of the two lower tiers by ≥600 rate, 10% to the other. Break ties by ≥650 rate, then better original tier. |
| All other outcomes | Equal additional depth per eligible family in ranks 1–512. |

The ≥650 check is directional. Rare ≥700 results trigger candidate review and do not determine allocation. An inconclusive result does not establish equal tier quality.

## 4. Run Phase B until the approved limit

- Use [parent-bound continuations](26.70/source/src/seed_search/clustering/rank_campaign.py) only from finished A campaigns. Preserve parent identity, evaluator, offset, stride and exact ending cursor. Check each proposed extension against the full reservation history except its own parent. Never wrap past 2³², overlap, or extend a family twice.
- Convert the remaining time into a seed estimate using measured elapsed seconds per verified seed by tier, including range checks, sweep and finish. Allocate by the frozen shares. Round down to whole equal-depth cohorts and record the rounding difference. Divide each parent into disjoint groups in its frozen order, targeting at most 500M new seeds per group. If an extension conflicts with an archived interval, drop the conflicting family from B and recalculate within its tier. Stop if a funded tier has no eligible family before scheduling. Run the tier furthest behind its target share first. Recalculate depth for unused groups from remaining time and measured costs after each finish. Keep the cumulative 24B ceiling. If no eligible group remains, stop.
- Admit a group only when its projected checks, sweep and verification fit with a 20% time margin before 02:00 Central (08:00 UTC). Reduce its depth if needed. Check the deadline before dispatching new work, drain in-flight calls and preserve committed coverage. A paused campaign stays incomplete. Report partial discoveries separately and never fabricate a completion receipt.
- In both phases inspect committed records at each window boundary, at most 30M seeds apart in A and 25M in B. Queue every ≥766 immediately upon detection for priority stock replay, independent polish and Bedrock checks. Track priority replay costs separately and still run mandatory end-of-campaign verification. Keep searching after a hit. Save signed seed, original rank, scores, coordinates, version and evidence privately. A predictor match remains provisional until separately confirmed in-game. No unattended device access is assumed.

## 5. Investigate pruning during A without delaying search

Use local source and archived reports only. Review [mansion and biome preflight](26.70/source/native/clustering/upper/cache.inc), [score bounds](26.70/source/native/blueprint_dynamic.inc) and existing rejection evidence. Report which checks already run, which failure counts and timings were actually recorded, and the cheapest plausible improvement. Mark missing stage data unknown. No new profiling jobs, source edits or benchmarks on the search host.

The existing score bounds require a positive cutoff and disabled center refinement. A 766 cutoff would lose learning records. Parent continuations also require identical evaluator identity. **Keep the qualified evaluator for A and B.** A future change needs separate approval, proof that no valid result is lost, identical historical verdicts, scores and centers, all six qualification suites and repeated same-host 48-core timings showing a net gain after validation cost. Never swap a binary under an active campaign.

## 6. Small implementation and acceptance checks

| Proposed file under `26.70/operators/` | Responsibility |
|---|---|
| `upper_ab.py` | Build and freeze rosters, use existing campaign APIs, meter windows, apply the allocation rule and report results. |
| `upper_ab.sh` | Reuse the detached launch pattern, environment, lock, status and explicit recovery controls. |
| `check_upper_ab.py` | Isolated synthetic tests and independent reconciliation of schedules, decisions and totals. |

Use the existing prefix and extension storage formats with unique run IDs and an A/B manifest. Bypass the old policy-specific roster builders and fixed pilot caps. No new scheduler, database schema, native build, dependency or dashboard. The operator and recovery tests are the main development work. Native optimization is outside this launch. Report at detached launch, Phase A verification and allocation, optimization review and final closeout. Also flag any ≥766 candidate, integrity failure or deadline risk as soon as observed.

Before production, test exact counts and remainders, exclusion drift, permutation collisions, duplicate and off-by-one extensions, all decision branches, zero hits, changed hashes, stock mismatch, interrupted commit, interrupted finish, duplicate starts, deadline drain and continued searching after a synthetic 766. Compare resumed and uninterrupted synthetic results. Abort on any failure.

Store private manifests, status, timing, decision, leaderboard, validation queue and final receipts under `upper-ab-v1/`. Keep authoritative campaign databases and WAL files under the existing `runs/` root. On interruption, reconcile the lock, process, identity, cursors and verification debits before explicit resume. Never recreate a campaign to clear a cap. At closeout verify SQLite backups by restoring disposable copies and checking counts and digests. Report verified totals, actual shares, throughputs, best candidates, pending game checks and stop reason.

**Review outcome.** Gemini High identified the cohort, verification-cost and scheduling constraints. Retain the exact remainder cohorts despite extra verification cost. Source inspection confirmed the range check uses the larger of the requested depth and 2²⁰ in the old planner. It does not truncate deeper ranges. Use measured finish costs and the admission margin above instead of assuming a fixed replay duration.
