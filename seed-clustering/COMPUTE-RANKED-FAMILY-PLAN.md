# Bedrock 26.70 · Ranked-family implementation plan

**Approved December 20, 2026 through Phase 8 only.** The user approved this plan as amended by the [cross-team decision](learning-review/final/DECISION.md), including the conditional inventory and both Git checkpoints. The memo governs experimental conflicts. The 42,949,672,960-evaluation equivalent is a planning horizon only. No production reservation, fallback launch or automatic continuation. A failed gate skips its dependents. Record the evidence at Phase 8 even if no fresh evaluation qualifies to run.

**Objective.** Find a verified v3 prediction of at least 766. First establish whether ranking improves discoveries per CPU-hour on fresh seeds. The pilot uses ≥550 as a measurable proxy and checks higher thresholds. It cannot estimate the probability of a record.

| Phase | Deliverable |
|---|---|
| 1 | Three isolated Hydrogen High assignments and one frozen experiment contract |
| 2 | Two-pass native ranker and independent scoring reference |
| 3 | Compact recovery, resumable campaigns and separate learning records |
| 4 | Linux qualification, recovery tests and write-inclusive performance |
| 5 | Paired pilot, cost comparison and recommendation |
| 7A | Rank-band learning on unused pilot families after the fresh screen |
| 6 | Conditional full lower-32 inventory and recall audit |
| 7B | Held-out promotion and depth comparison on a supported inventory |
| **8** | **Decision report, second Git commit and push, then mandatory pause before production** |

### Evidence and outstanding questions

Read the [verification of Claude’s eleven findings](COMPUTE-RANKED-FAMILY-REVIEW.md) alongside the [frozen comparison](26.70/evidence/analysis.json). R10 found 68 versus 45 scores ≥550 on equal exposure. The CPU-adjusted ratio was 1.254 with a lower bound of 0.885. At ≥600 the gain was only 5.6% per CPU-hour. Neither challenger passed. The [batching benchmark](COMPUTE-RANK-AND-DEPTH-BENCHMARK.md) measured speed on identical seeds. It cannot select the best depth.

Uniform selection remains the baseline. Compare broad ranked search first if it earns its cost. The [brief](learning-review/BRIEF.md) and [Claude](learning-review/claude/REPORT.md), [Hydrogen](learning-review/hydrogen/REPORT.md) and [Codex](learning-review/codex/REPORT.md) reviews are complete. They share development evidence. No credible 60-billion denominator, tail exponent or probability of a record is established.

### Two user-authorized Git checkpoints

Codex owns both commits and pushes from the local repository to `origin/main`. Workers never publish. Each checkpoint gets one commit and one normal push.

1. **After research consolidation, before Phase 1.** Research reconciliation and independent High critique precede publication. Commit and push all project changes since the previous push, including the existing distance correction, regression test, release manifest, benchmarks, research documents, plan and handoff.
2. **At the Phase 8 hard stop.** Finalize the decision report and handoff, then commit and push all project changes since checkpoint 1, including new source files, scripts, tests, configuration, reproducibility manifests and documentation. Do this even if the recommendation is to hold or skip production.

At each checkpoint, check the upstream history, inspect tracked and untracked files, stage project files explicitly, review the staged diff and run relevant checks. Leave unrelated work, secrets, generated builds, raw logs, seed inventories, campaign and learning databases, checkpoints and seed exports out of Git. Keep individual seed IDs and coordinates in the compute-host log and private chat. Use aggregate results and reproducible references in published reports.

**Preserve existing functionality.** Before each commit, compare the proposed snapshot with the previous published tree. Require all paths outside `seed-clustering/` and `CODEX_HANDOFF.md` to remain unchanged by this work, including `server-framework/`, `server-addons/`, packaged add-ons, `src/`, `native/` and `web-ui/`. Review deletions and renames inside the package. Keep the prior full-64-bit search and random-family baseline available alongside ranked search. Run relevant compatibility checks when shared code changes. Stop on an unexpected difference or regression and preserve other contributors’ work.

Verify the remote branch tip against the commit and report the SHA, checks and exclusions in chat. If checks fail, history diverges or publication fails, report the blocker and preserve the work. Never force-push. A failed push leaves the existing commit ready for recovery. Neither checkpoint authorizes a search.

## Phase 1 · Assign three Hydrogen High workers

Use `antigravity-workers` coding tasks with `gemini-4-hydrogen-high --effort high`. Give each worker a private snapshot of the same working tree, including the distance correction. Paths below are relative to `seed-clustering/26.70/`.

| Owner | Scope | Deliverable |
|---|---|---|
| Hydrogen 1 | `source/native/clustering/{cl.h,cl_core.c}`, clustering `native.py` and native rank tests | Bounded batch interface for both passes, deterministic keys, diagnostics and timing. Reuse placement, count planes and native threading. |
| Hydrogen 2 | Inventory, learning SQLite, batch, fresh, campaign, stage drivers and recovery tests | Block selection, schedule validation, cost records, reservations and restart through the existing SQLite engine. |
| Hydrogen 3 | Python reference, lookup tables, paired analysis and their tests | Independent score calculations, comparisons, decision tests and reproducible commands after integration. |
| Codex | Coordination, review, integration and supervised execution | Freeze contracts, challenge results at three checkpoints and independently verify the decision. Return routine fixes to the owner. Code only for a demonstrated integration problem beyond the workers, documenting why. |

Verify local space, dependencies, actual High model, read/search access, an owned write and a working acceptance command before dispatch. Give exact permitted commands, dependency preflights and private output directories. Workers get no deployment credentials or live search access. Review real exits, denials, usage, patches and test artifacts at checkpoints. Between them, monitor status only unless a reproducible failure, resource limit or data risk requires action. On quota or authentication failure retain work and stop dispatch.

## Phase 2 · Build and independently verify the native ranker

Use [the corrected distance1 release](COMPUTE-48-CORE-RESULTS.md), [matched timings](COMPUTE-RANK-AND-DEPTH-BENCHMARK.md) and [frozen comparison](26.70/evidence/analysis.json). Preserve the full-seed evaluator, game settings, scoring, refinement, SQLite schema and archived results. Stage candidate changes separately.

**Evidence checked on the Mac.** The two private archives in `~/Downloads/seed2670-ranking-evidence.0d8xhgzi/` contain the original review and the follow-up arrays and sources. Use the data as development fixtures. Inspect sources before use and keep scratch executables and absolute paths out of the release.

- In `claude-followup.zip`, the 64-block grid captured 54 of 146 historical 550+ seeds in the top decile by averaging, 38 by best center and 45 without the stronghold term. Paired disagreements were 25 versus 9. The earlier 56/146 used a different reference sample. Keep each result tied to its own inputs.
- The R10 cross-check found nine 550+ seeds at the top 0.3% cutoff. Its estimate of 390 qualifying families came from simulating R10 selection. Against B, (9 / (390 × 8,192)) / (45 / 196,608,000) gives 12.31× conditional on this simulated denominator. Use an exact roster if recoverable. The [original R10 result](26.70/evidence/analysis.json) was 1.254× at 550+ per CPU-hour with a lower bound of 0.885.
- Freeze the formula, grid, candidate pass fractions, recall test, benchmarks, sampling keys, cost accounting and decision rule before testing. Freeze the selected fraction, lookup bytes, build identities, exclusions, ordered schedules, budgets and run IDs before evaluating a pilot seed. Hash canonical inputs. Any outcome-driven tuning needs a fresh comparison.

**Freeze before validation.** Codex owns the integrated manifest, release and cross-component checks. Worker 1 and 3 share a numerical contract and implement it independently. Worker 2 develops against synthetic keys. Freeze the production-candidate grid, formulas and feature classifications before opening reference-block outcomes.

- The proposed 31 positions from −976 at stride 64 end at **+944**. The [existing grid](26.70/source/src/seed_search/clustering/policy.py#L50) ends at +976. Two [parent centers](26.70/evidence/parents.json) touch that edge. Hydrogen's 32 positions from −960 end at +1,024 and remain asymmetric. Compare the original with **31 points from −960 to +960** on the same 4,096 reference families and reflected boundary fixtures. Recompute positions for the shifted grid. Keep the original absent a measured advantage. Freeze the divisor and grid before the pilot.
- Preserve exclusive shared-slot allocation and basement eligibility. Derive table bounds from [actual native capacities](26.70/source/native/clustering/cl_core.c#L252). Reject silent clipping. A placement or a maximum score does not establish that viability or the selected center is invariant across uppers. Trace the actual evaluator and compare fixed-center features across already available upper-half fixtures before calling any Nether term exact. No unsupported low-bit point partition or extra cache.

Use the original grid for reproduction. For the comparison use the same saved positive and background definitions, top-decile capture with a positive lower bound on paired capture difference (2.5th percentile, 100,000 whole-family draws, seed 267003) required to change grids, no reflected edge regression and identical parity obligations. Keep the original if the comparison is uninformative.

### Checkpoint 1 · Reproduce the score and test the shortcut

Hydrogen 1 and 3 implement independently against the same specification. Hydrogen 2 uses synthetic keys in parallel.

**Reference and candidate.** Reproduce the original ten-group `rank4.c` column zero with `model.py` and the saved `v64` inputs. Use 31 × 31 centers per family at coordinates `−976 + 64i` on each axis for `i = 0…30`. Preserve half-open offsets [−1,024, 1,024) in the Overworld and [−4,096, 4,096) after multiplying Nether coordinates by eight. Leave the evaluator's finer search unchanged.

1. Use 13 of the 14 [original structure types](26.70/source/src/seed_search/clustering/policy.py) for ranking. Nine original groups represent mansions, outposts, monuments, villages, ancient cities, bastions, fortresses, ruined portals and shipwrecks. The shared group covers desert pyramids, swamp huts, igloos and jungle temples. At each center combine log expected values of `I(floors met) × exp(0.03 × surplus points)`. Preserve the prototype's independent slot approximation for reproduction, then test its error against mutually exclusive allocation with basement eligibility. Freeze probabilities and table precision.
2. Require static strongholds and 48 deterministic village-stronghold simulations per family, seeded by family and replicate. Require fortress and bastion positions, viability estimates, treasure variants, proximity bonuses and Nether palette opportunity. Compare with the stock path across upper halves. Document exact versus estimated inputs. A missing required feature blocks launch. No whole-palette caching or permanent family rejection from a heuristic.
3. For center log weights `s`, compute **`log(sum(exp(s)) / 961)`** using stable arithmetic. Infeasible centers add zero mass and stay in the divisor. Assign a deterministic last-place key for zero total mass. Freeze rounding and overflow handling. Order by descending key then ascending unsigned lower half. Test ties, all-zero mass, negative edges and a family with several good centers versus a single peak.

**Ocean Ruins stay in full scoring.** Omit a dedicated Ocean Ruins term from both ranking passes. In the archived history and polish records, 1,136 of 1,137 distinct qualifiers already earned the maximum 20 points. Preserve the [v3 optional bonus](26.70/source/src/seed_search/realm/blueprint.py#L680), all existing policy entries and parity checks. Revisit the term only if independent results show useful discrimination.

**Full 64-bit scoring stays unchanged.** Once an upper half is selected, evaluate the combined seed under the existing 19-type v3 rules, including strongholds, trial chambers, mineshafts, trail ruins and buried treasure alongside the original 14. Keep all biome, viability, proximity and bonus checks. Family ranking contributes no points to the final score.

**Cheap pass.** Score every candidate using a reduced version of the same calculation, initially omitting village simulations while retaining useful Nether features. Compare retaining the best 5% and 10% per block, rounding up. Fully rescore only retained families and select by full key. On Claude’s 100,000-family sample, omitting the entire stronghold term kept 99/100 of the full top 0.1% at 5% retention. Dropping both strongholds and Nether terms kept 88/100. These are different approximations and a looser cutoff than the pilot.

**Codex checks.** Compare independent positions, components and final keys on 12 placement fixtures and 4,096 deterministic families. Reproduce the archived capture counts from the saved arrays. Require exact selected order after quantization across supported scalar/AVX2 paths, batch sizes and thread counts. Explain every reference discrepancy. Perturb individual features and verify the outputs respond. Check positives, duplicate families, shared slots and finer-grid-only opportunities. Do not treat a matching historical count as proof of native parity.

## Phase 3 · Store reusable features, schedules and results

**Schedule and storage.** Design and test the following on fixtures first. Launch the **268,435,456-candidate** pilot only after passing Linux qualification and the two-pass benchmark below. Add one versioned pilot preset with an arm field. Keep the original random preset valid. Bind the model, release, exclusions, keys, ordered units, block boundaries and budgets to the experiment digest. Recompute upper offsets and odd strides with `family_schedule`. Reject arbitrary offsets, unknown presets, altered inputs and generic resume or polish attempts. Reuse the existing SQLite tables and batch checks.

- Generate **32 disjoint blocks of 8,388,608 eligible lower halves** from a keyed permutation without replacement. Exclude historical and reserved families. Reserve 256 uniform controls per block in independent score-blind order. Run pass one on the entire block and choose 256 eligible non-control families from the fully rescored shortlist. Check proposed upper schedules against archived permutation intervals using the bounded filter. Refill from the same arm's frozen order or stop on shortfall. Never expand every candidate into upper halves.
- Persist each completed block's input range, keys, shortlist digest, selected IDs, replacements and CPU charges atomically. Reconstruct and check on restart. Preserve enough candidates to audit ties and cutoff spread. The nominal block cutoff is 1 in 32,768 (0.003052%). The proposed broad strategy at 1 in 262,144 would still be eight times more selective.
- Under the shared root writer lock, recheck exclusions including paused and planned campaigns. Validate both disjoint schedules before creating either real campaign. If interrupted after creating one, verify its identity and every unit, recheck external reservations and create only the missing counterpart. Keep existing locks and data intact.
- Run one campaign per arm. Alternate which arm runs first across blocks, 16 each way. Drain to a clean pause at each boundary using the remaining unit count. Let the last block complete normally. Resume from committed receipts, retaining the cost of retries. Keep one global leaderboard per arm.

### Storage and recovery

**Storage decision.** Start compact. Test an extra field only after observing a recovery failure it could resolve. Keep the 16-byte example below as a conditional design. Survivor-only fields cannot recover first-pass rejects. Estimate regeneration using measured full-model throughput. Before freezing, pack and round-trip the 64-byte record with separate shared and basement slots, stronghold and Nether terms, center counts, peak, coordinates, component counts and flags. A widened 12-byte survivor brings compact payload to 13.92–16.49 GB.

Keep bulk seed data on compute-host under `${SEED_STORAGE_PATH}/seed-clustering-26.70/`. Set `CLUSTERING_DATA` to its parent. Keep `runs/` for the existing live reservations. Keep inventories, learning data, logs, temporary files and bulk exports outside `runs/` on that SSD. Use a separate remote fixture root for qualification. Local plans, code, small fixtures, reports and compact exports are fine. Preserve existing archives.

**Ranking files.** Create an immutable directory per ranker version and scan. Record formula, source and lookup digests, feature definitions, encoding, byte order, scan permutation, exclusions and tie rules. Store the following binary arrays. Sizes are decimal GB per completed full scan, excluding SQLite, temporary space, backups and metadata.

| Layer | Contents | Estimated payload |
|---|---|---:|
| All 2³² families | 2-byte preliminary score in reproducible scan order | 8.59 GB |
| All pass-two survivors | 4-byte lower ID and 4-byte detailed key for the retained 5–10% | 1.72–3.44 GB |
| Best 1% of the original domain by detailed key among survivors | 42,949,673 records of 64 bytes including ID, component values and selected center summaries | 2.75 GB |
| **Compact baseline** | All three layers | **13.06–14.77 GB** |
| Feature option | Add 16 bytes for every family, including first-pass rejects | **81.78–83.49 GB total** |

- Keep the 2²³-family selection blocks. Package two blocks per 2²⁴-family file group, giving 16 groups in the pilot and 256 in the full scan. For ID-free arrays prove position-to-ID recovery after restart, including skipped pilot exclusions. Save the immutable exclusion set and block input cursors or use explicit IDs where necessary. Full-domain ranking visits every lower ID exactly once. Apply live search eligibility separately.
- Select with the original deterministic keys before compression. Reserve a code for unavailable or zero modeled mass. No stored code proves impossibility. For new cutoffs, regenerate exact keys for the entire boundary bin, including clipped ties. Widen detailed keys if 32 bits cannot reproduce exact ordering. Check bit widths, clipping, ties, unsigned boundaries and selected IDs against an uncompressed reference.
- Use bounded top-K selection across blocks without a global sort. Keep temporary survivor details until global top-1% membership is verified or price a second visit to the finalists. For the pilot, test the file format and global selection on the side while preserving the original blockwise 256 picks per arm. Write on the same filesystem, flush, checksum and atomically publish a completion manifest last. Skip only verified groups. On a partial write or corruption, rebuild the affected group and dependent selection. Verify disjoint coverage and the same shortlist after restart.

### Recovery test and conditional feature option

**Feature contract.** Each pass computes normalized center weights proportional to exp(s) using its own available terms. Use those weights across all 961 centers, including zero mass for infeasible centers. The all-family summary must be available from the cheap pass. Store richer full-model summaries only for detailed candidates. The saved prototype’s weighted **counts** recovered 59/60 under a village/monument change, against 47/60 for the best center. A rounded approximation recovered 58/60. These used full-model data. Recheck with the actual cheap pass and serialization.

| Byte offsets | Proposed encoding, independent of the 2-byte score |
|---|---|
| 0–9 | Ten weighted mean counts in order of mansion, outpost, village, monument, ancient city, shared slot, shipwreck, portal, fortress and bastion. Unsigned quarter units, 255 unavailable. |
| 10 | Weighted mean stronghold log term in 1/32 units with offset 128, 255 unavailable. Mark missing when skipped by pass one. |
| 11 | Weighted mean Nether bonus contribution in 1/128 units, 255 unavailable. |
| 12–13 | Little-endian unsigned 16-bit count of feasible centers, 0–961. |
| 14 | Effective center count (1 / sum of squared normalized weights), rounded in four-center units. Reserve 255 for unavailable. |
| 15 | Flags for zero mass, missing terms and clipped values. |

Round consistently, report clipping by field and recompute ambiguous candidates before final selection. Encode zero-mass summaries explicitly. Freeze the lookup tables and the mapping between fields and score terms. Never interpret a missing feature as an observed zero.

**Matched experiment.** On the 999,988 saved inputs compare writes disabled and compact files, adding a feature variant only on demonstrated need. Measure writing, reading, exact rescoring, RAM and peak SSD use. Then use the same two independent Phase 4 blocks for the following tests. Freeze the budget and definitions before results are visible.

1. Freeze three independent changes from the θ = 0.03 baseline. (A) Set θ to 0.04. (B) Halve the village log term while multiplying the monument log term by 1.5. (C) Set θ to 0.05 with the mansion log term multiplied by 1.5. On 60,000 saved families the unchanged ranking recovered 48, 55 and 44 of the new top 60 respectively. Retire the two earlier tests that changed no members.
2. Compute each changed model exactly for the full reference block from transient inputs. Separately use only the saved files to predict the new order. Compare the unchanged ranking, exact rescoring of the old top 1%, and, if needed, feature-guided selection at the same exact-rescoring allowance of 1% of the block. Log every regenerated family. Keep reference calculations out of timed search paths.
3. Freeze the proposed storage choice on block one and validate on block two without retuning. For each change and block require at least 244 of the exact top 256 after rescoring. Record top-10 losses, new entrants outside the prior top 1%, rejected-family losses and CPU cost separately. A test where the original order already matches is inconclusive. Require an improvement over the old order on informative cases. Require 10/10 separately for finalist claims. No local test establishes global top-ten recall. If compact fails on block one, test the smallest relevant feature at equal regeneration cost, first on survivors alone if all missed leaders survived before freezing. Keep compact on a pass. A failure on block two holds broader reranking without retuning. Report storage gaps and defer any scan that depends on unsupported recovery.

**Campaign and learning records.** Keep every [campaign SQLite database](26.70/source/src/seed_search/clustering/campaign.py), schedules, coverage, compressed verdicts, receipts, complete qualifying records, promotion decisions and polished top 100. Reconstruct rejected inputs from schedules. Preserve the campaign schema. Hydrogen 2 owns ranking files and timing capture. Hydrogen 2 also owns a separate `learning.sqlite`. Hydrogen 3 owns the analysis.

- Link by campaign ID and unit position, with stage and committed range for incremental measurements. Store lower ID, assignment, model version, rank and its scope, score components, counts at selected centers, depth, CPU, qualifiers, best seed, score, coordinates and counts ≥500/550/600/650/700/766. Include zero-hit and dropped families. Import archives only with known coverage and results. Mark missing fields unknown.
- Capture CPU during execution, including zero-hit work. Concurrent OpenMP teams share a process. Never sum overlapping process-clock deltas. Record family CPU only when independently attributable, otherwise keep it null and use measured block costs. Reconcile retries and shared charges once. Rebuild derived rows idempotently from committed receipts and a durable timing log. Record the last reconciled receipt per campaign with the scan manifest digest. On restart, reject mismatched identities, reconcile from the campaign database and flag any missing timing samples. Simulate a crash between the two databases.
- Treat 1 KB per family as a sizing target. Measure actual database, index, WAL and temporary growth. The two historical 4,194,304-input databases at 16,384 per call were 396 and 428 KiB with six and seven qualifiers. Richer families could generate much more data. Forecast space before every stage and pause our job if it cannot fit. The pilot payload is 0.82–0.92 GB compact or 5.11–5.22 GB with features. Forecast full-scan working space from actual pilot growth.
- At completed checkpoints, verify consistent SQLite snapshots and a restore test. Back up the learning data, campaign databases, timing and version logs and final shortlist to a user-designated off-host destination once authorized. Keep bulk ranking arrays on compute-host. Preserve live WAL and sidecars. No automatic bulk copy to the Mac.

**Experimental discoveries.** From the first fresh full-seed evaluation, retain every qualifying 64-bit seed in its campaign database, including random controls and families that never advance. Exclude historical replays, synthetic fixtures and lower-half ranking estimates from new discoveries.

- At each checkpoint, privately rebuild `experimental-best.json` in the compute-host data directory from committed results. Show the top 100 distinct full seeds by the existing campaign ordering plus every candidate scoring ≥766 before or after polishing. Keep all source campaigns, phases and arms for repeated finds.
- Record the signed decimal seed as text, score, center coordinates, structure highlights and verification status (pending, verified or failed). Keep polished scores and centers separate. Independently check ≥766 candidates within the verification budget. Flag any still pending. Failed checks stay in the audit trail and cannot count as records.
- Test that a restart preserves control and dropped-family finds without duplicates. Seal held-out rows and exports until the model, choices and analysis are frozen. Only independent record verification may inspect blinded candidates. Logging must never change sampling, expose held-out results early, extend a run or trigger production.

## Phase 4 · Checkpoint 2 · Qualify the build, speed and recovery

**Codex failure tests** — Use fixtures to interrupt creation, mid-block work, a boundary, stock verification and polish. Compare resumed coverage, receipts, rankings and exports with an uninterrupted run. Test concurrent reservation, changed keys, duplicate families, historical overlap, stale hashes, missing CPU charges, budget exhaustion and legacy CLI bypass. Require SQLite integrity and refusal of every invalid case. An interrupted finish consumes its recorded allowance. Re-export committed results without repeating polish. Halt if remaining allowance cannot cover the required checks.

**Fallback acceptance test.** The [old launcher](26.70/source/src/seed_search/clustering/batch.py#L35) rejects an unfamiliar live preset. In an isolated disposable root exercise real reservation logic with synthetic inputs in planned, paused and finished pilot states. In each case the new release must create, pause, resume, verify and finish a fresh strategy 0 campaign without reusing a reserved family. Also test old random reservations followed by pilot creation. Keep the allowlist narrow, reject unknown presets, verify identities, and leave old runs resumable only under their matching release. Never clear reservations or change roots to force fallback.

**Linux qualification and timing.** Connect with `ssh compute-host`. Stage a new sibling of `~/seed-clustering-releases/a321950-distance1/` with its own manifest and launcher using the private Python 3.13, Clang and LLVM OpenMP toolchain. Verify resolved paths to avoid loading the old binary. Use separate fixture storage. Real arms share the existing reservation root at `${SEED_STORAGE_PATH}/seed-clustering-26.70/runs/`.

- Restrict all compute to `taskset -c 0-47`, Python `-X cpu_count=48`, dynamic OpenMP off and single-threaded BLAS. Use 8 × 6 for full evaluations. Keep default NUMA policy, sample both sockets, RSS, CPU and competing load including `bitcoind`. Leave GPUs and all existing workloads untouched.
- Recheck topology, free space, active jobs and locks before compute. Pause only our own work on conflict. Run the complete package test suite, 1,055 cache probes and the five non-history [qualification suites](26.70/RUNBOOK.md) with exact Mac parity. These cover 6,489,550 evaluations and 100 polish calls, previously about 13 minutes of replay.
- **Conditional history reuse.** The ranker is built separately. Compare the qualified Linux predictor, stock and upper binaries by SHA-256, evaluator and replay code, source/configuration digests, dependencies, flags, profile, loaded runtime and frozen inputs. Require a verified prior history ledger and prove changed paths are outside history execution. If identical, document the prior manifest and history receipt in a separate reuse record under the approved revised protocol. Never mark it as freshly replayed or relax release checks. If evidence is missing, any relevant input differs or the launcher requires same-manifest qualification, rerun history (7,450,240 more evaluations, 13,939,790 total). Both pilot arms always use fresh seeds.

**Two-pass acceptance.** Reuse the four saved timing blocks (999,988 candidates) against the R10 baseline of 25,124/s. Measure each pass separately and the entire pipeline, including selection, startup, persistence and shutdown. Check historical 550+ capture and report lost families at each gate compared with full scoring and the prior best-center approach on matched inputs.

1. Use two separate, predetermined non-pilot blocks of 8,388,608 candidates each for ranking only. Compute the unfiltered full ranking as the reference. On block one choose the fastest of 5% and 10% retention that recovers at least **244 of the full top 256** (≥95%) and clears the speed floor. Break speed ties in favor of higher recall. Freeze the choice and require both thresholds on block two. Run the timed two-pass path from raw inputs without cached full scores, including the selected storage format. Keep reference timing separate. No full-seed search in this test.
2. Require **≥100,000 original candidates/sec** end to end on both blocks. At that floor the pilot ranking takes 44.7 minutes and a full domain projects to 11.9 hours. Reaching 25–35 minutes requires about 128,000–179,000/s. Record wall time, total CPU, peak memory, retained counts, digest and contention. Report actual pilot throughput again before starting upper evaluations. Time the storage option being proposed. If both formats qualify, freeze the selection before pilot launch.
3. If speed or two-pass selection recall fails, preserve diagnostics and stop. Do not silently drop features, weaken recall, switch pools or spend extra search budget. Recall measures agreement with the full heuristic. Only the fresh control comparison tests discovery yield.

## Phase 5 · Checkpoint 3 · Run the controlled pilot

| Pilot quantity | Ranked | Uniform control |
|---|---:|---:|
| Families | 8,192 | 8,192 |
| Upper halves per family | 8,192 | 8,192 |
| Full evaluations | 67,108,864 | 67,108,864 |
| Stock verification cap | 210,000 | 210,000 |
| Final polish cap | 100 | 100 |

The sweep totals **134,217,728 fresh evaluations**. At the prior 188,717/s it would take about 12 minutes, excluding ranking and finishing. Selected families can cost more. Independently replay all qualifiers and 24 evenly spaced zero-qualifier receipts per arm with the stock evaluator. Those receipts cost 196,608 per arm, leaving room for 13,392 qualifiers each. Stop on mismatch, insufficient receipts or inadequate allowance. Polish each arm's best 100 once. Keep raw and polished results separate.

**Report three costs.** Measure parent and child CPU once. Charge each arm its own selection from available inventory, scheduling, evaluation, commits, retries, verification and polish. Split genuinely shared pilot overhead equally. Spread arm-wide finish costs evenly across its 32 equal blocks. Account for generating and scoring the large candidate pool, building tables and storing the reusable inventory as a separate ranked cost. Count the equivalent direct uniform draw in the control. Report development, qualification and benchmark costs separately.

| Question | Required result |
|---|---|
| Does selection work? | Stock-verified pre-polish scores ≥550 per search-and-finish CPU-hour for each arm, plus ratio and paired interval. |
| Did this pilot pay for ranking? | Same rates with all inventory costs charged once to the ranked arm. Also report elapsed wall time. |
| Could reuse pay? | If ranked hits per comparable batch are `H`, ranked search and finish CPU-hours `C`, one-time inventory CPU-hours `R`, and uniform hits per CPU-hour `u`, require `n × (H/u − C) > R` to beat uniform. Show the smallest integer `n` or no break-even. |

Treat reuse as a scenario. Verify the inventory contains enough **unused** families of comparable rank. The pilot spends its top slice. Lower-ranked slices, deeper upper schedules and the full-domain inventory can have different yields. Never multiply pilot yield across hypothetical batches without labeling that assumption.

**Screen for 7A.** Complete all 32 pairs without interim winner selection. Use fresh controls only. Require a paired 2.5th percentile above one for verified pre-polish ≥550 per search-and-finish CPU-hour, complete integrity and no unresolved material ≥600 warning. Review every ≥600 decline and report sparse uncertainty. Structure shift, absolute counts, top 32 per block, concentration, leave-one-pair sensitivity and archived controls are diagnostics. Drop the 60-hit veto. Reserve the 2× point hurdle for the scan decision. Failure or inconclusive evidence takes the work to Phase 8 with strategy 0 or hold.

Resample whole block pairs 100,000 times with seed 267003. Compute ratios from summed counts and costs, with and without ranking. Treat an observed zero control as inconclusive. Count zero-control bootstrap draws and conservatively assign them zero for the lower-bound test. Test ties, sparse outcomes, unequal costs, missing pairs and hand-calculated cases. Preserve the old three-arm analysis.

Report 500, 550, 600, 650, 700 and 766 thresholds, maxima, qualifiers per million, distinct successful families, concentration and sensitivity to dropping the strongest block. Show polished results separately. The pilot cannot establish the probability of beating 765. No projected 766 hit rate is an acceptance criterion.

**Independent decision.** Reconcile all receipts, scores, costs, exports, coverage and gate arithmetic before proceeding. Use the same bootstrap convention for paired blocks and paired pools below, summing hits and disjoint CPU within each draw. Missing charges, unstable denominators or incomplete pairs invalidate advancement.

## Phase 7A before Phase 6 | Learn from the pilot pool

Move 314,572,800 evaluations forward from Phase 7. In each of 32 pilot blocks draw 30 untouched families uniformly first, then 30 without replacement from each of four original detailed rank bands **257–838, 839–8,388, 8,389–83,886 and 83,887–419,430**. Use the retained shortlist order before outcomes. Exclude prior exposures, reservations and overlaps, maintain fixed boundaries and record eligible counts and joint selection probabilities. The last band ends within 5% retention. Stop on shortfall. An ID considered by the ranker has no upper-half exposure merely from being scored.

This gives 960 families per group × 65,536 fresh uppers. At uniform rates that is 72 expected ≥550 hits overall, about 27 sweep minutes or 21.6 occupied core-hours before finishing. Use the pilot's already observed extreme ranks as development evidence. These bands cannot measure yield at the full domain's very top. For the predeclared direction check compare the two highest ranked bands together with the two lowest ranked bands together. Require their verified ≥550 CPU-rate ratio's paired 2.5th percentile above one before funding the scan. Show each band and uniform controls separately. This check cannot by itself justify extrapolation.

**One challenger.** Fit an exposure-offset Poisson trend on fresh ranked development prefixes including zeros, with log mean rate `a + b × detailed_key` and nonnegative slope. Fit the 7A ranked prefixes only. Use the 8,192-deep pilot extremes as a separate development diagnostic because their depth and finishing costs differ. Report the fraction clamped at either end. Use the same centered key scale across blocks and cap extrapolation at observed support. Train on verified ≥500 for density, compare predicted and observed ≥550 separately. Fit conditional rates unweighted and use inclusion weights only for supported population estimates. Use measured training-stratum incremental CPU per upper including replay. Freeze before opening test outcomes.

For a visited family with expected ≥500 rate μ, h observed ≥500 and n distinct uppers, test **(h + k) / (n + k/μ)** divided by incremental unit cost. Use k = 3 as a prespecified challenger assumption, not a measured dispersion. Break ties by structural rank then unsigned ID. At B rates a 65,536 prefix has 0.04 expected ≥500 and 0.015 ≥550. Only about 3.84 and 0.54 within-family hit pairs respectively are expected across 4,800 homogeneous families. Do not infer precise dispersion, fit boosting, or promote on a record score alone. An unstable fit leaves structural rank in place.

## Phase 6 | Conditional inventory decision

Require the pilot screen, **≥2×** pilot point yield per search-and-finish CPU-hour as a spending safeguard, positive supporting band evidence, technical gates, storage capacity and a conservative economic case. Compare the full scan with **both** uniform search and the best remaining pilot inventory. For budget B and incremental scan cost R in the same CPU units, require B > R and a defensible lower estimate of relative search yield above **B/(B−R)** against each alternative, including finishing and attainable unused ranks. Resample paired blocks, charge new ranking costs once, and cap projected yield at the highest observed band supported by the available fresh inventory. Show the break-even budget R × g/(g−1) for each conservative gain g > 1. When B is 2,944 occupied core-hours and R is 573, the threshold is 1.24×. This illustrates a 42.95-billion sweep at 194,513/s, not an authorized budget. Convert 42,949,672,960 uniform evaluations to B with measured search and finish CPU, including replay. Use measured write-inclusive ranking and reject-audit CPU for R, and include each strategy’s own observed verification burden in g. The sweep-only example cannot pass the gate. If the case needs unmeasured extreme-rank lift, defer the scan.

If justified and authorized, cap at one 2³²-ID pass plus exact full scoring of 100,000 uniformly sampled first-pass rejects for diagnostics. With zero exceedances above a frozen shortlist threshold, the approximate one-sided 95% upper miss fraction among rejects is 0.003%. Across billions of rejects that still permits over 100,000 misses. Keep the two fully scored reference blocks. A reject audit cannot establish global top-ten recall. If scanning is deferred, run the next test on unused pilot inventory only when the screen and approved budget support it. Label the inventory explicitly.

## Phase 7B | Does promotion improve future yield?

Freeze the roster and model before exposure. Use 32 disjoint test pools. Each gets ten fresh uniform controls, then 96 fresh ranked families. Randomly distribute the first 512 eligible ranks 16 per pool and sample another 80 per pool without replacement from eligible ranks 513–16,384. Keep controls and development families disjoint. Record all probabilities, including observed pass-one rejects in controls.

| Work | Arithmetic | New full evaluations |
|---|---|---:|
| 7A training | 4,800 × 65,536 | 314,572,800 |
| 7B unseen prefixes | 3,392 × 65,536 | 222,298,112 |
| 7B continuations | 512 × 983,040 | 503,316,480 |
| **Total ceiling** | **8,192 prefixes and 512 continuations** | **1,040,187,392** |

In each pool pick four ranked families each by structural rank, the frozen challenger and [existing best-score order](26.70/source/src/seed_search/clustering/campaign.py#L406). Extend the union U once, plus 14−U uniformly sampled passed-over ranked families and two uniform controls. This guarantees ≥2 passed-over checks per pool. Their conditional inclusion probability is (14−U)/(96−U). Use only fresh ordinals [65,536, 1,048,576) for the promotion comparison. Score each policy on all its picks, including shared picks. Charge shared work once in the experiment and fairly in each hypothetical policy. Resample paired pools. Report disagreement counts, incremental and whole-policy CPU yield, concentration and sensitivity to removing a pool.

At matched archived rates, the whole ceiling is 89.1 sweep minutes plus 8.5 minutes for expected B-rate singleton replay at [350.27/1,468 seconds each](COMPUTE-48-CORE-RESULTS.md). Add 1,179,648 negative checks across these stages, measured singleton time scaled by actual qualifiers, retries and polish. Actual selected costs are unknown. Enforce **three separate verification caps of 420,000** for 7A, 7B prefixes and 7B extensions, each covering 24 evenly spaced zero-qualifier work-unit receipts × 16,384 inputs plus up to 26,784 qualifiers. Allow ≤100 polish calls per stage. Charge retries. Stop on shortage, mismatch or cap exhaustion. No automatic expansion. Together with Phase 5 the new search ceiling is **1,174,405,120** full seeds, excluding qualification, verification and polish.

Require writer-locked parent identity, offset, odd stride, exact committed cursor and unspent budget. Test against [whole-family reservations](26.70/source/src/seed_search/clustering/batch.py#L21) and [permutation checks](26.70/source/src/seed_search/clustering/fresh.py#L84). Use explicit bounded stages without automatic continuation. Unknown overlaps remain excluded. Prove crash recovery, legacy fallback, holdout blinding and the Phase 8 stop before live work.

**Stage boundaries.** Precheck the full potential continuation interval for 7B families. Create no extension until prefix verification and the pick manifest are complete. Use a single versioned parent-bound continuation per selected family. Do not let ordinary resume, finish or automatic rounds bypass a stage. Use the same ranking, eligibility and tie rules for the pilot-only alternative, merging surviving pilot keys into one ordered population. Label those ranks as residual after Phase 5 and 7A, distinct from global ranks. Sample controls first without reference to their rank. Preserve exact probabilities and any uncertainty about unsupported strata. Reject overlaps and shortfalls instead of moving boundaries. Record actual disjoint CPU by group and policy membership, including shared work, and preserve zero outcomes. Stop on integrity or resource failure. No unscheduled retries or additions to the caps.

## Phase 8 · Recommend a strategy and stop

Use saved evidence to compare rates at equal CPU budgets, including ranking, controls, verification and polish. Compare the same seed count as a secondary check. For example 16,384 × 2,621,440 and 10 × 2³² both equal 42,949,672,960. These are comparison examples only.

Each policy has only 128 held-out picks, about **28.8** expected ≥550 hits at B rates on extensions. A 20% gain needs roughly 472 events per arm by the independent Poisson approximation 2(1.96+0.842)²/log²(1.2), about 4.13 billion B-rate trials combined. Clustering, overlap and unequal costs change this. Phase 7 screens a first cut. It cannot validate the entire progression.

| Strategy | Evidence required for recommendation |
|---|---|
| 0 · Uniform | Use as fallback on failed gates or uncertain payback. A verified record supports stopping. |
| 1 · Broad ranked | First ranked option if cost-inclusive advantage survives fresh controls and breadth is supported. Test a matched additional breadth versus depth tranche before committing to 16,384 × 2,621,440. |
| 2 · Fixed ten | Hold until independent deep, interleaved top-ten versus breadth comparisons favor sustained depth, eligibility and exact coverage are proven, and sensitivity to missed finalists is acceptable. |
| 3 · Progressive | Advance only to another bounded test if the challenger beats rank alone on held-out ≥550 CPU yield, paired lower bound >1, with no unresolved ≥600 harm. Confirm independently at actual cuts including 512→32 and 32→10. |

These experiments screen the first cut only. A non-significant difference cannot establish the best depth. Report the strongest alternative and what further evidence would change the decision.

**Coverage and costs.** Include pilot and research families in continuation tests. Bind a child to the original reservation, identity, offset, odd stride and committed cursor under the writer lock. For isolated known historical overlaps, reconcile verified compatible coverage and skip precisely those inputs. Until that path is tested, preserve the existing rejection guard. Never double count work. Measure actual singleton replay time and budget all qualifiers. Sampling below 600 would leave the primary 550+ metric partly unverified. Any alternative needs separate validation and approval and must verify all primary hits, finalists and record candidates.

### Required checkpoint report

Save `seed-clustering/COMPUTE-PHASE-8-DECISION.md` at the checkpoint and summarize it in chat.

1. Recap Phases 1–7, including completed and skipped work, changes, failed tests and verification. Give the compute-host path to the discovery log, best verified scores, count of pending record candidates and whether any verified score reached 766. Share the best seeds and coordinates in chat, with pending candidates listed separately, even if ranking fails.
2. Compare all four strategies. Separate measurements from projections. Include unique coverage, verified yields at 500, 550, 600, 650, 700 and 766, ranking recall, reranking recovery, learning effectiveness, worker contributions, uncertainty, CPU and wall time, storage, ranking costs and the value of deeper exploration.
3. Recommend one strategy or a hold. Explain the strongest alternative, remaining risks and what evidence could change the recommendation. If the goal is met, recommend stopping.
4. State exactly what a launch would do. Identify the model version, families, depth, completed prefixes, remaining new evaluations, resource and verification budgets, projected duration, recovery paths and stop conditions.

**Publish and wait here.** Checkpoint all completed work, leave no production work queued and perform Git checkpoint 2 above. Report the push outcome alongside the recommendation. The hard stop applies even if publication fails. Do not reserve production families, extend upper ranges, launch a fallback, schedule an automatic restart or begin Phases 9–10 until the user explicitly authorizes the proposed production run after seeing this report. A passing result or elapsed time is never that signal.
