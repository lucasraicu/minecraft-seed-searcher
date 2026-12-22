# Bedrock 26.70 | Full lower-half scan at 10% retention

**Proposal for review · December 21, 2026 · No launch yet**

The requested result is a ranked list of **4,096 lower halves for later upper-half testing**. Scan the full domain once with the cheap model and score the best tenth of each block with the detailed model. Keep the list on the configured host, along with enough evidence to reproduce it. The Mac can shut down after the remote launch is confirmed.

Approval would cover implementation, isolated qualification, one lower-only scan, the bounded audits below and export. It would supersede the [Phase 8 recommendation](COMPUTE-PHASE-8-DECISION.md) to defer a domain scan for this specific inventory objective. No upper-half evaluations, production reservations, changes to earlier campaigns, fallback run, automatic restart or Git publication are included.

## Decision and evidence

The prior 5% pilot skipped 7,336 excluded IDs and its block boundaries shifted. Its compressed preliminary codes cannot safely determine every exact 10% boundary tie. For a clean, auditable result use a new uninterrupted permutation from index zero with no exclusions. Reuse the qualified software and reference data. Preserve all historical inventories unchanged.

| Check | First 8,388,608-family reference | Second reference |
|---|---:|---:|
| Detailed top 8 retained | 8/8 | 8/8 |
| Detailed top 10 retained | 10/10 | 10/10 |
| Detailed top 256 retained | 255/256 | 255/256 |
| Detailed top 4,096 retained within that block | 3,878/4,096 | 3,852/4,096 |

These are read-only recalculations over the two archived unfiltered score arrays. I verified the file and ordered ID hashes against the [benchmark evidence](26.70/ranked-evidence/lower-qualification.json) and used original signed keys, breaking ties by ascending unsigned lower ID. The new check of the second block measures selection only. It supplies no new timing. The earlier 5% run recovered 252/256 on each block.

The global target selects about eight families per block on average. There is no eight-per-block quota. Even one block may supply all 4,096. Results will be exact among survivors of the screen. A rejected family might have scored highly under the detailed model. Structural rank cannot establish a final world score.

## Run size and resources

| Item | Proposed setting |
|---|---|
| Domain | All 4,294,967,296 unsigned IDs, including zero and 4,294,967,295 |
| Ordering | Existing keyed-mix32-v1 permutation, key 267020261220, indices [0, 2³²) |
| Model | ranked-v1 base, origin −976, θ = 0.03, original lookup tables |
| Selection | 512 blocks × 8,388,608 IDs, retain 838,861 per block by rounding up |
| Detailed pass | 429,496,832 survivors. Fail on any block shortfall |
| Checkpoints | 256 groups of two blocks, each covering 16,777,216 IDs |
| Processing | One native scorer with 48 threads pinned as a process to CPUs 0–47, 24 physical cores per socket |
| Storage | About 12.03 GB of permanent arrays, up to 1.07 GB of temporary group summaries, plus receipts, logs and exports. Require 50 GiB free at launch |
| Stop | Complete this inventory and its audits once. No follow-on seed search |

The 10% [write-inclusive benchmark](26.70/ranked-evidence/lower-qualification.json) measured 162,798 original IDs/s and 2,117.69 process CPU seconds for one block. Linear scaling gives **7 h 20 min of scan time and about 301 CPU-hours**. At 100,000 IDs/s it takes 11 h 56 min. At 90,000/s it takes 13 h 15 min. The last two are scenarios, not measured 10% throughput on the busy machine. Setup, qualification and final audits take additional time. Update the ETA from completed groups and report audit time separately. Do not stop or change retention simply because the machine is busy.

The read-only server check found 48 physical cores in the requested CPU set, about 286 GiB available RAM, 3.7 TiB free on the SSD, load near 48, and no running scan under the configured account. Keep other processes and GPUs untouched. Recheck these facts immediately before launch. Affinity allows all 48 cores. Sorting, writes and competing processes can reduce observed utilization.

## Implementation sequence after approval

1. **Freeze inputs and isolate the run.** Codex will add a small driver, independent verifier, fixture tests and launch/status helpers under [26.70/operators](26.70/operators/README.md). Keep them outside the immutable source tree and separately hash them. Use the existing operator release at `~/seed-clustering-releases/ranked-c5f1f1d-v1/`. Validate the [release and native identities](26.70/ranked-evidence/manifest.json), compiler/runtime, tables, lookup and operator hashes. Refuse drift. Use a private SSD root at `$SEED_STORAGE_PATH/seed-clustering-26.70/lower10-v1/` outside the campaign registry. Reject symlinked path components. Require an empty new destination for start. Resume is a separate explicit operation.
2. **Exercise the actual workflow.** Use [rank_inventory.build_inventory](26.70/source/src/seed_search/clustering/rank_inventory.py) with `pass_fraction=0.10`, `top_fraction=65536/2**32`, `threads=48`, no exclusions or dense feature layer. Use the frozen [native scorer](26.70/source/src/seed_search/clustering/rank_native.py) and [storage checks](26.70/source/src/seed_search/clustering/rank_storage.py). The legacy internal filename `top1pct.bin` will hold exactly 65,536 summaries. Record its actual count and fraction in metadata. Preserve the 2-byte preliminary codes and all 8-byte survivor ID/key pairs. This avoids maintaining 42.95 million full summaries when only 4,096 finalists are requested.
3. **Test before scale.** Use disposable synthetic fixtures for unsigned extremes, the last interval ending at 2³², tie order, one-block dominance, empty scores, duplicate launches, low disk, corrupt receipts, wrong keys and manifest mismatch. Interrupt during a group write and global publication. Confirm resumed outputs match an uninterrupted build byte for byte. Require both archived 10% reconstructions to recover at least 244/256 and 10/10. Before advancing past group one, apply [rank_recall.compare](26.70/source/scripts/rank_recall.py) with base and A/B/C arrays to both live survivor lists. Compare the two complete preliminary code arrays against encoded reference keys. Stop on any discrepancy. Do not repeat their work as a separate benchmark.
4. **Run and checkpoint remotely.** Use the disconnect procedure below. Validate every group before moving forward. Store atomic progress, timing, original and survivor counts, hashes, free space, and CPU utilization. Hold a single nonblocking server-side flock on a stable file outside the inventory subdirectory for the whole operation, including audit and export.
5. **Verify independently and export.** Require an empty exclusions list and inventory completion receipt. Check all 256 group identities, contiguous scan intervals, exact per-block counts, file sizes, checksums, unique IDs, and survivor order. Validate the global merge by independently merging the sorted block lists using descending signed detailed key then ascending unsigned ID. Compare all 65,536 positions and check the boundary at 4,096. Validate each finalist’s ID against its scan position and independently replay the 4,096 retained detailed keys and diagnostics. Reconcile all existing campaign history read-only, keeping prior exposure separate from rank.
6. **Audit the filter and stop.** Freeze the 4,096th key before sampling. Use the existing reject audit with fixed seed 267006 to check 100,000 distinct, uniformly sampled first-pass rejects from the 3,865,470,464 rejected IDs. Report any that meet or exceed the cutoff for review, without replacing finalists or expanding the sample. A clean sample cannot prove perfect recall. These checks and the 4,096 finalist replays are lower-only. Publish a final receipt and exit without starting a campaign.

## SSH launch and Mac independence

The launch helpers below are proposed interfaces. They will be installed and tested after approval.

- Use `ssh "$SEED_SSH_TARGET"` as `$SEED_USERNAME` to stage and verify the small operator bundle and start a detached, uniquely named tmux session on the configured host. The server has tmux and flock installed. Its current logout policy reports `KillUserProcesses=false` and user lingering is disabled. Use a dedicated tmux socket, no client-side keepalive or mounted Mac paths.
- The server wrapper sets a private umask, sources the pinned environment in Bash, explicitly enters the ranked release and uses its absolute interpreter path, isolated imports, bytecode disabled, CPU count 48, `taskset -c 0-47`, 48 native scoring threads, dynamic OpenMP teams off, and OMP_NUM_THREADS, OPENBLAS_NUM_THREADS and MKL_NUM_THREADS set to one. The scorer creates its own 48 pthreads. Validate the actual loaded library. No nested 48-worker pool. The entire scan, audit, export, logs and exit receipt reside on the SSD.
- **Prove detachment before the real launch.** Start a short disposable heartbeat in the identical detached environment, close the launching SSH connection, and verify through a fresh connection that the same process progressed and wrote a completion receipt. Test duplicate-start refusal. After starting the real job, disconnect and reconnect again to verify its PID, lock, affinity, CPU activity on both sockets, and durable progress. Confirm when the Mac can be turned off. No active Codex or SSH session is needed thereafter.
- On reconnect, the proposed command `ssh -x "$SEED_SSH_TARGET" '. ~/.config/seed-operator.env && cat "$SEED_STORAGE_PATH/seed-clustering-26.70/lower10-v1/status.json"'` reports stage, last completed group, rate, ETA and last update. The status helper also checks the live PID and lock. A stale status or vanished tmux session alone never means success.
- Mac sleep, shutdown or loss of SSH does not end a confirmed detached job. A host reboot, power loss, disk failure or killed process can interrupt it. There is no automatic restart. After inspection, verify the same identity and all committed groups, preserve questionable files, and resume only missing or interrupted work. Never silently accept a corrupt committed group. If only the audit or export failed, resume that step without rescanning. Preserve failed receipts and charge partial work.

## Deliverables and approval boundary

The run directory will contain `top4096.csv` and `top4096.json` with unsigned IDs, ordinal rank, exact keys, model version, scan index, center and summary features, plus prior exposure and reservation flags. Keep the global ranking intact even if a family has already been sampled. Provide `top65536.bin` as a reserve list, the complete compact inventory, `status.json`, timing and audit receipts, SHA-256 manifest and a completion marker written last. Record the history snapshot time. Actual eligibility requires a new check against the intended upper range before any future reservation.

## Independent review

Gemini Hydrogen High review `59c316bad8f7` confirmed the bounded 65,536-row merge fits the unchanged release. The plan incorporates its recommendations on external locking, space, disconnection and independent checks of preliminary codes and diagnostic fields. I verified the native pthread launcher and the inventory verifier in source. The reviewer suggested leaving cores idle under contention. The user's 48-core requirement takes precedence. Keep all 48 available and limit nested thread pools. If the survival test fails, stop before the scan and report the blocker. No system policy changes.

The operator work is moderate in scope. The main compute cost is the scan. Codex owns implementation, SSH execution, verification and reporting. Independent review is read-only. No changes to predictor semantics or the shared campaign registry are planned. This proposal does not authorize any execution by itself.
