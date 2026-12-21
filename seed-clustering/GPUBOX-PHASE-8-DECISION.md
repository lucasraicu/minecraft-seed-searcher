# Bedrock 26.70 ranked-family search | Phase 8 decision

**Stop at Phase 8. Recommend Strategy 1, broad structural ranking from the existing inventory, subject to one matched breadth-versus-depth test.** The ranked pilot paid for its ranking cost. The learning rule lost to structural rank on fresh upper ranges. The evidence does not establish the best depth or the probability of beating 765. Do not buy another inventory or commit to the 42.95-billion horizon.

The final independent audit closed on December 20, 2026 Central time. No production work, reservation, fallback or automatic continuation is authorized or queued.

## Discoveries and verified coverage

**Best score 761. No verified, pending or failed candidates at 766 or above.** The best seed came from a family all three policies selected. The runner-up scored 740 in a randomly sampled family all three passed over. The next two scored 739 in the ranked pilot and the 7B middle-rank prefixes. Raw and polished scores and centers agree for all four. Their signed seeds and coordinates are in the private leaderboard and the checkpoint message.

| Fresh stage | Full seeds | Qualifiers | ≥500 | ≥550 | ≥600 | ≥650 | ≥700 | ≥766 | Best |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Pilot uniform | 67,108,864 | 154 | 46 | 17 | 3 | 1 | 0 | 0 | 658 |
| Pilot ranked | 67,108,864 | 418 | 247 | 137 | 56 | 8 | 1 | 0 | 739 |
| 7A bands and controls | 314,572,800 | 1,240 | 562 | 264 | 84 | 22 | 3 | 0 | 731 |
| 7B prefixes | 222,298,112 | 1,162 | 640 | 331 | 108 | 24 | 5 | 0 | 739 |
| 7B extensions only | 503,316,480 | 2,559 | 1,428 | 728 | 243 | 59 | 12 | 0 | 761 |
| **Total** | **1,174,405,120** | **5,533** | **2,923** | **1,477** | **494** | **114** | **21** | **0** | **761** |

These are cumulative raw thresholds on distinct full seeds. Every qualifier passed independent stock singleton replay. The five campaigns also replayed 24 zero-qualifier receipts each, for 1,572,864 additional inputs. Total stock checks were 1,578,397. In table order the charges were 196,762 and 197,026 against 210,000 each, then 394,456, 394,378 and 395,775 against 420,000 each. Each campaign polished 100 once. The post-polish maxima were unchanged. No fresh allowance remains.

The [closeout receipt](26.70/ranked-evidence/closeout.json) reconciles five campaign databases with 25,088 learning rows, 22,006 of them with zero qualifiers, and 529 CPU windows with no missing links. A separate query of the restored data found 24,576 distinct families and zero overlapping committed intervals within a family. The 512 extended families are counted once. All 100 leaderboard entries were verified. Every other qualifier remains in the source databases, including controls and dropped families.

## What changed and what passed

The [consolidated plan](GPUBOX-RANKED-FAMILY-PLAN.md) incorporates the [review decision](learning-review/final/DECISION.md). [Contract v1](RANKED-CONTRACT.md) freezes the numerical model. The lower half of a seed selects a family. A cheap structural score screens families, then a detailed score ranks survivors. Only the unchanged full 64-bit v3 predictor determines discovery scores. It retains Ocean Ruins, strongholds, Nether features and all other terms. Neither the ranker nor the stock predictor certifies a world in a running Bedrock game.

Three isolated Gemini Hydrogen High coding workers ran with verified `gemini-4-hydrogen-high --effort high`. Each produced a patch and passed its acceptance commands with exit 0 and no denied actions. The independent plan critique was job `fe5baa66b591`.

| Job | Contribution | Worker checks |
|---|---|---:|
| `26f06c91e0b1` | Native C ranker, scalar and AVX2 paths, deterministic keys and native fixtures | 7 |
| `4d35b8f8e0d2` | Durable inventory, campaign isolation, reservations, SQLite recovery and accounting | 7 |
| `fa939340faf9` | Independent Python scoring, paired analysis and exposure-adjusted challenger | 14 |

Codex integrated the components, inspected patches, added qualification, operational and independent audit scripts, and checked the outputs against original receipts. The random-family path remains available. Ordinary resume and polish commands reject dedicated ranked presets. The reservation checks cover both creation orders, including paused and finished campaigns. The child continuation binds the parent, committed cursor, offset and odd stride. Unknown overlaps remain excluded.

Corrections during integration included village region order, binary32 prototype header, random-number upper bound, native build isolation, unsafe output replacement, global selection under skew, and receipt timing. A one-ULP bootstrap mismatch and a test that assumed an empty build directory were resolved with accurate CPU sums and before/after digest checks. No recall or performance gate changed.

- Independent native and Python checks matched 12 placement fixtures, four lookup variants, all 102,514 archived prototype scores and 4,096 families on both grids. Checks included scalar, AVX2, threaded and pruning paths. The origin −976 grid captured 53 of 145 distinct historical positive families versus 50 on −960. The paired lower difference was −7. Keep −976.
- The Linux release passed 253 tests and 33 subtests. All 174 manifest entries matched locally. Synthetic pilot, grouped verification and overlapping pool checks passed again at closeout.
- Changed binary hashes triggered all six archived suites. The audit reconciled 13,939,790 evaluations and 100 polish calls, including 1,055 history cases, against the archived evidence. Historical cases consumed 10,045.71 of 10,801.48 elapsed seconds. This work is outside the fresh count. See [qualification](26.70/ranked-evidence/replay.json).

## Ranking and compact storage

On the historical 999,988 inputs the old [R10 ranker](GPUBOX-RANK-AND-DEPTH-BENCHMARK.md) processed 25,124 families/s. At 5% retention the new path measured 224,293/s in memory and 223,222/s including compact writes, about 8.9 times the historical throughput. At 10% the corresponding rates were 170,002 and 169,602/s. These algorithms score different heuristics.

| Independent 8,388,608-family block | Retain | Original families/s with writes | Full top 256 recovered | Top ten |
|---|---:|---:|---:|---:|
| Selection | 5% | 227,798 | 252 | 10 |
| Selection | 10% | 162,798 | 255 | 10 |
| Frozen validation | 5% | 226,807 | 252 | 10 |

The faster passing choice cleared 100,000/s and 244/256 twice. Across changes A, B and C, rescoring 83,887 IDs per block recovered 251, 252 and 249 of 256 on **each** block, with all ten finalists each time. Unchanged ordering recovered 206/225/178 and 219/228/190 respectively. All 5/4/7 losses per block occurred at the first pass. None arose at the 1% cutoff among survivors. Keep compact storage. Recomputing the tested variants from the entire domain's top 1% would take roughly 39 minutes at the measured small-block rate. Global top-ten recovery remains unknown. See [lower-only receipts](26.70/ranked-evidence/lower-qualification.json).

**Predictive limits.** Historical development data contain 146 high-scoring seeds against a 100,000-family background. The archived mean-over-centers score captured 54 at the top decile, peak 38 and the version without strongholds 45. The revised detailed model captured 52. The 5% cheap pass retained 20 positives, 17 also in the detailed top decile. At 10% these counts were 32 and 21. High recall of the most extreme structural keys can coexist with substantial losses of genuine positives. No infeasibility claim follows from rejection.

**Pilot inventory.** The 32 blocks contained 268,435,456 eligible families after skipping 7,336 exclusions. The complete process took 1,344.62 s at 199,637/s, including writes, startup and shutdown. Independently checking all blocks took 236.39 s more. The [inventory audit](26.70/ranked-evidence/inventory.json) found 13,421,792 survivors, 2,684,355 top summaries, zero clipped counts and zero replacements. Payload was 816,043,968 bytes, about 3.04 bytes per eligible family. Compact codes support regeneration of selected candidates. They cannot recover detailed scores for discarded families without fresh computation.

## What the paired experiments establish

All intervals below use the prespecified 100,000 paired bootstrap resamples of 32 blocks or pools, seed 267003, with empirical 2.5th and 97.5th percentiles. Costs include actual search and finish work. The full pilot ranking cost is charged once where indicated. The separate independent audits appear in the resource accounting. Counts are before polish.

### Phase 5 passed on fresh controls

The [paired pilot](26.70/ranked-evidence/pilot.json) tested 8,192 families per arm at 8,192 uppers each. At ≥550 the ranked arm found 137 hits across 135 families, against 17 across 17 controls. The first 32 per block contributed 21 versus one. Ranked yield was 21.66 per search-and-finish CPU-hour against 3.76, a **5.76×** ratio (3.62–10.09). Dropping one pair at a time gave 5.41–6.94. No bootstrap draw had a zero denominator at 550. Charging all 13.86 CPU-hours of ranking reduces the ratio to **1.80×** (1.13–3.16). The control already paid its 8.68 CPU seconds of sampling. The top batch paid for itself, but those exact ranks are spent.

At ≥600 there were 56 versus three. The CPU ratio was 13.33, with 4,404 zero-denominator draws and a conservative lower bound of zero. A record probability cannot be inferred from this sparse tail. For comparison, on 196,608,000 archived evaluations each, B, R10 and W10 produced 45, 68 and 54 hits ≥550 and 11, 14 and 11 ≥600. R10's historical CPU ratio of 1.254 had a lower bound of 0.885. Historical observations were excluded from the fresh test.

### Phase 7A supports rank bands

Each stratum tested 960 previously unused families at 65,536 uppers. Ranks refer to positions within the original pilot blocks.

| Rank band | ≥500 | ≥550 | ≥600 | ≥650 | ≥700 | ≥766 | CPU-h | ≥550/CPU-h |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 257–838 | 161 | 90 | 35 | 9 | 1 | 0 | 5.60 | 16.08 |
| 839–8,388 | 180 | 85 | 24 | 8 | 2 | 0 | 5.52 | 15.39 |
| 8,389–83,886 | 128 | 51 | 17 | 3 | 0 | 0 | 5.44 | 9.37 |
| 83,887–419,430 | 49 | 19 | 3 | 2 | 0 | 0 | 5.21 | 3.64 |
| Uniform | 44 | 19 | 5 | 0 | 0 | 0 | 4.10 | 4.64 |

The top two bands beat the bottom two by **2.396×** (1.832–3.259) at ≥550 per CPU-hour, 175 hits versus 70. The weakest ranked band underperformed uniform on the point estimate. The first roster check rejected no-mass keys before reservation. The original draws were retained, and all 32 such keys were bottom-coded to −6,245,468 for fitting only. The failed check cost 9.87 s and is included. See [band results](26.70/ranked-evidence/bands.json).

### Phase 6 deferred on economics

At 42,949,672,960 evaluations, the fresh control gives a planning budget B of 2,891.18 CPU-hours including finish, or 2,796.54 in the depth sensitivity. Scaling the observed inventory by 16 and allowing 0.051 CPU-hours for a 100,000-reject diagnostic gives R of 221.83 CPU-hours, approximately six wall hours for ranking alone. The required gain B/(B−R) is **1.0831×**. The capped lower gain against uniform was 2.170×, breaking even at 411.4 CPU-hours.

The relevant alternative was the paid pilot inventory. It still had 17,664 unused families in the best observed band at this decision. For 16,384 families at 2,621,440 uppers, the supported gain over that inventory is 1.00× with no finite break-even. A different allocation of 655,360 short prefixes gives 1.344× (1.102–1.642) versus pilot, breaking even at 2,403 CPU-hours under the band assumptions. That sensitivity cannot establish a premium at depth. **No exhaustive scan or reject diagnostic ran.** The [economic calculation](26.70/ranked-evidence/economics.json) used the original signed outcome after restoring numeric map keys on JSON reload and verifying the digest. No draws changed.

### Phase 7B rejects the learning rule for promotion

The [frozen fit](26.70/ranked-evidence/fit.json) used 3,840 ranked 7A families, 251,658,240 uppers and 518 hits ≥500, of which 245 reached 550. The exposure-adjusted Poisson slope was 0.570 per million key units (SE 0.071). The challenger used (hits + 3)/(exposure + 3/expected rate) per unit cost. Three is a prior assumption. On [fresh prefixes](26.70/ranked-evidence/prefix.json) it predicted 284.72 hits ≥550 for the ranked families and observed 325. The 53 upper-clamped keys were 1.73% of the 3,072 ranked prefixes. A positive structural slope does not demonstrate that noisy prefix hits improve promotion.

From the remaining pilot inventory, 320 uniform controls were drawn first, including 306 first-pass rejects. The ranked set used the best 512 residual keys and 2,560 sampled from ranks 513–16,384. Each of 32 pools had 96 ranked families and ten controls, with 65,536 uppers each. The fit, ordered choices, analysis digest and parent schedules were checked before opening the holdout.

Each rule chose four per pool. Across the pools the union contained 312 families, plus 136 passed-over families drawn with conditional probability (14−U)/(96−U) for union size U, and 64 controls. The extension covered only ordinals [65,536, 1,048,576). The [held-out audit](26.70/ranked-evidence/extension.json) checked membership and independently recomputed the paired bounds.

| Extension group | Families | ≥500 | ≥550 | ≥600 | ≥650 | ≥700 | ≥766 | CPU-h | ≥550/CPU-h |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Structural rank | 128 | 410 | 223 | 81 | 16 | 6 | 0 | 17.04 | 13.09 |
| Learning challenger | 128 | 366 | 185 | 58 | 12 | 4 | 0 | 17.03 | 10.87 |
| Best prefix score | 128 | 394 | 202 | 64 | 20 | 4 | 0 | 16.83 | 12.00 |
| Union, counted once | 312 | 971 | 506 | 167 | 39 | 9 | 0 | 41.31 | 12.25 |
| Passed over | 136 | 418 | 204 | 71 | 20 | 3 | 0 | 17.82 | 11.45 |
| Uniform | 64 | 39 | 18 | 5 | 0 | 0 | 0 | 5.91 | 3.05 |

The first three rows overlap. Only the last three sum to actual cost. Each hypothetical rule pays for all its own choices. Including all ranked screening prefixes adds 325 hits at 550 and 25.53 CPU-hours to each policy. Whole-policy rates were 12.87, 11.98 and 12.44 respectively. All policies produced hits in all 32 pools. The largest pool contributed 6.7%, 7.6% and 7.4% respectively. Passed-over inverse-probability weighting gives 1.521 hits ≥550 per million eligible uppers, a conditional estimate for this sampling frame.

| Numerator / denominator | Incremental ≥550 ratio (interval) | Drop one pool | Whole policy ≥550 (interval) | Incremental ≥600 (interval) |
|---|---:|---:|---:|---:|
| Learning / rank | 0.830 (0.694–0.991) | 0.804–0.862 | 0.931 (0.865–0.997) | 0.717 (0.543–0.951) |
| Best score / rank | 0.917 (0.770–1.095) | 0.885–0.952 | 0.966 (0.899–1.036) | 0.800 (0.577–1.114) |
| Learning / best score | 0.905 (0.801–1.013) | 0.888–0.925 | 0.963 (0.921–1.004) | 0.896 (0.696–1.145) |

Learning and rank disagreed on 192 memberships, 96 unique to each. The unique selections yielded 142 versus 180 hits ≥550 at 12.79 versus 12.81 CPU-hours. Best score and rank differed on 236 memberships. The challenger failed the paired superiority test and showed a decline at 600. Best-score superiority is also unsupported. Only the first promotion cut was tested. The independent Poisson approximation for a 20% gain requires roughly 472 events per arm, before allowing for clustering or overlap.

The extra depth found the best seed. That single result cannot tell us how an equal amount of new breadth would have performed. At ≥550 structural extensions gave 1.772 hits per million, against 1.614 for all ranked prefixes. The extension selected just 128 of those 3,072 families. Equal-rank, equal-budget assignments are needed to separate depth from selection.

## Resources and recovery

| Measured work | Wall seconds | Process CPU-hours |
|---|---:|---:|
| Lower qualification, 16 commands | 849.41 | 10.432 |
| Archived release replays | 10,801.48 | 7.274 |
| Pilot including inventory, both arms and finish | 2,708.46 | 24.704 |
| 7A including failed roster check | 2,768.69 | 25.871 |
| 7B prefixes | 3,350.54 | 27.510 |
| 7B extensions | 6,631.85 | 65.044 |
| Inventory check, independent stage audits and restore | 726.04 | 0.234 |

The listed commands total 7.73 elapsed hours and about 161.07 process CPU-hours. These sums omit coding, test setup, orchestration, idle gaps and unmetered read-only inspections. In the pilot, search and finish accounted for 6.325 ranked and 4.517 control CPU-hours, with 791 and 583 attributed wall seconds respectively. Inventory adds about 1,335 wall seconds after separating selection. The one-batch break-even calculation is specific to the spent ranks.

Gpubox used Clang 18.1.3, LLVM OpenMP, physical CPUs 0–47 and 8 workers × 6 threads in every full sweep commit. The last sweep used 230,174.5 CPU seconds over 5,434.43 wall seconds, averaging 42.35 busy cores. Stock checks ran sequentially with six threads per call. Pilot and 7A sweeps achieved 159,627 and 160,401 full seeds/s. With competing work, prefixes and extensions achieved 87,824 and 92,616/s. Archived uniform timing was 188,717–194,513/s. Mix, singleton volume and contention changed. CPU and elapsed time must be considered separately. See [measured process costs](26.70/ranked-evidence/resources.json).

The private root on gpubox is `/ssd/lraicu/clustering-data-distance1/seed-clustering-26.70/`.

- `ranked-20261220/extension/experimental-best.json` is the final discovery log. The private roster supplies policy and control provenance. Campaigns under `runs/rank2670-*` occupy about 256 MB together.
- `ranked-20261220/pilot/` uses 850.3 MB including the 25.3 MB learning database. The three later evidence directories add 6.7 MB and the technical benchmark uses 423 MB. The SSD had 3.7 TiB free at closeout.
- `ranked-20261220/closeout/` holds about 280.5 MB of consistent SQLite backups and the receipt. Each database passed integrity and signature checks on a disposable restore. These copies share the SSD array. Losing that array would also lose the backups. Preserve the original campaigns, WAL files, private inventories and the sibling `ranked-c5f1f1d-v1` release. Reconcile receipts before recovery. Never repeat a completed exposure or silently reset a debit.
- The [operator notes](26.70/operators/README.md) and [hash manifest](26.70/ranked-evidence/manifest.json) identify reproducible inputs. Public summaries omit per-pair arrays where redundant. Private decision digests refer to the original evidence. Git excludes discoveries, schedules, databases, logs and build products.

## Strategy decision and proposed budget

| Strategy | Decision | Evidence that could change it |
|---|---|---|
| 0 · Uniform | Strongest established fallback. Always eligible to sample rejects, inexpensive per evaluation and independently measured. Fresh pilot yield was 3.76 ≥550 per CPU-hour. | Prefer it if unused rank slices fail to pay for selection and finishing, or if the upper tail reverses the proxy advantage. |
| 1 · Broad ranked | **Preferred.** Reuse the compact inventory. Fresh ranked yield including the entire ranking charge was 6.79 ≥550 per CPU-hour. The top 7A bands still produced 15–16 per CPU-hour before any new inventory charge. | More depth within the same structural ranks is the strongest competing allocation. Compare it directly before choosing a production depth. |
| 2 · Fixed ten | Hold. Ten complete upper domains use the whole comparison horizon. Neither the global top ten nor sustained yield through 2³² uppers has been established. | Require interleaved independent deep tests, exact eligibility and support for concentrating that much budget in ten families. |
| 3 · Progressive | Reject this challenger. Rank alone won on the holdout. The deeper cuts of 512 to 32 and 32 to ten remain untested. | A versioned rule would need independent paired superiority without unresolved ≥600 harm at the actual cuts. |

**Planning horizon only.** At equal seed count, 16,384 × 2,621,440 and 10 × 2³² both cost 42,949,672,960 evaluations. Historical uniform sweep timing projects 61–63 hours before finish. Scaling complete measured 7A and 7B command costs including replay, controls and polish gives a wide range of **105–180 wall hours and 3,532–5,550 CPU-hours** at that count. A fresh exhaustive inventory would add about 222 CPU-hours. At equal B of 2,891 CPU-hours, the measured ranked-stage mixes would instead buy roughly 22.4–35.2 billion evaluations without a new inventory. These are cost scenarios. Scaling short-run fixed charges is approximate, and no reliable yield or ETA exists for ten complete families or later promotion cuts.

### Exact next proposal, awaiting authorization

I recommend authorizing only a matched depth test as the first allocation under Strategy 1. This is a new proposal. No families have been selected or reserved for it.

1. Freeze `ranked-v1`, θ = 0.03, origin −976, 5% pass, compact detailed keys and the unchanged v3 evaluator. Reuse the existing pilot survivors, merge descending finite key then unsigned ID, and exclude all reserved families and historical overlaps. Check both potential lengths before assignment. Take the first 8,704 eligible unused families. At the Phase 6 decision 17,664 best-band families remained and subsequent prefixes used at most 3,392 of them. Recheck at authorization and stop on any shortfall.
2. Use 32 paired blocks of 272 adjacent ranks. Within each consecutive group of 17, choose one uniformly for depth and 16 for breadth. Use a fixed Python 3.13 random stream seeded with 267080 and the existing per-family upper permutation with slot key 267081. Alternate which arm runs first by block. All start at ordinal zero with **zero completed prefixes credited**. Do not update picks from interim scores.
3. Breadth uses 8,192 × 65,536. Depth uses 512 × 1,048,576. Each gets 536,870,912 full evaluations, **1,073,741,824 new in total**. Use 16,384-input receipts, 8 × 6 on CPUs 0–47, at least 10 GiB of free working space and a proposed 180 process CPU-hour ceiling including checks. Stop at the first binding limit. No new lower-domain scan.
4. Cap stock checks at 420,000 per arm, including 24 evenly spaced zero-hit receipts (393,216 inputs), leaving 26,784 singletons per arm. Check every qualifier, prioritize ≥766 review, preserve the top 100 and all underlying records, and polish up to 100 per arm. Stop for insufficient allowance, a verified record, pending record review, identity or coverage drift, failed replay, missing resources or a failed integrity check. Keep separate locked campaign directories under the existing runs root and a distinct receipt directory. After interruption reconcile committed cursors and all debits under the writer lock before resuming. No automatic restart.
5. At one final look compare paired ≥550 yield per total CPU-hour, with ≥600 harm review, concentration, higher thresholds and leave-one-block sensitivity. Require a lower confidence bound above one and no unresolved ≥600 decline before preferring either allocation. Hold on an inconclusive result. Even a clear result requires a separate decision before expanding.

**Projected duration.** Scaling 7B prefixes to the breadth arm gives 2.25 hours and 66.4 CPU-hours. Scaling extensions to the depth arm gives 1.96 hours and 69.4 CPU-hours. Together that is **about 4.2 hours and 136 CPU-hours** including proportional finish costs, before a separate audit. Allow roughly five wall hours under similar contention. Using the less-contended 7A mix for both gives 2.63 hours and 88.3 CPU-hours. These projections assume similar costs per seed and qualifier. CPU competition, verification volume and repeated fixed charges can shift them.

**Phase 8 ends here.** No production, fallback search, Phase 9 or Phase 10 may start without explicit authorization.
