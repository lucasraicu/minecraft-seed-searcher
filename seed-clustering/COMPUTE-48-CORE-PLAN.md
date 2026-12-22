# Bedrock 26.70 on compute-host · 48 physical CPU cores

**Approved through benchmarking, December 19, 2026.** See the [verified results and production options](COMPUTE-48-CORE-RESULTS.md) for the corrected release, active data path and measured rates. Production awaits selection. The original plan follows.

Use the standalone [release](26.70/README.md) at `a321950` and the commands in the [Linux runbook](26.70/RUNBOOK.md). This plan replaces the example CPU counts in that runbook. Codex will operate the host. No GPU work, dashboard, game server, scheduler changes or changes to the scoring code are needed.

## Host and coexistence

The December 19 SSH check found two Xeon Platinum 8160 sockets. CPUs 0–23 and 24–47 cover one thread per physical core on NUMA nodes 0 and 1. CPUs 48–95 are their SMT siblings. The session allowed 0–95 with no observed CPU quota. About 325 GiB RAM was available and local XFS at `/ssd` had 4.3 TiB free. Another user's `bitcoind` averaged about 1.6 logical CPUs since startup. These are observations, not reservations.

Recheck topology, affinity, cgroups, memory, free space, active searches and locks before each phase. Other processes may compete for cores. Never stop, signal, renice, pin or reconfigure them. Apply affinity only to our launcher and children. If an existing seed search or lock conflicts, defer our job and preserve the guard. If health or storage deteriorates, pause our work only. Confirm SSD retention before storing production history.

## 1. Stage and build

1. From the local checkout, write `git archive --format=tar a321950 -- seed-clustering/26.70/ > "$stage/release.tar"` to a new private staging directory outside Git. The local archive check found 34,027,520 bytes and all 150 manifest hashes matched. Transfer the archive and compare SHA-256 at both ends. Extract with `--strip-components=2` into a new private `~/seed-clustering-releases/a321950/` directory. Keep the evidence files beside `source/`. Never copy a Mac virtual environment or compiled library.
2. In parallel with staging, provision a user-owned toolchain under `~/.local/seed-tools/2670/`. Use verified Linux x86-64 packages for CPython 3.13 with headers, pip and venv, Clang, matching LLVM libomp and headers, libffi and xz development files. Reuse system Git, binutils, patch, tmux, taskset and numactl after checking them. No sudo or system package upgrades. If pinned wheels or a compatible runtime are unavailable, stop and report the missing item.
3. Run in a dedicated tmux session as `operator-local`. Set `CLUSTERING_DATA=${STORAGE_ROOT}/clustering-data`, `OPENBLAS_NUM_THREADS=1`, `OMP_DYNAMIC=FALSE` and the matching `OMP_PREFIX`. Verify that `realpath` matches the configured paths and no path component is a symlink. Keep logs and run data under `$CLUSTERING_DATA/seed-clustering-26.70`, outside Git. Check private permissions, local locking, SQLite WAL and atomic rename with a disposable file.
4. Confirm the pinned CPython 3.13 wheels are available and compile and import a disposable C extension with Clang and the selected Python linker configuration. The build clears custom compiler flags. From the clean release's `source/`, follow runbook §1 to install `requirements.lock` in its own Python 3.13 venv and run `bash build.sh "$OMP_PREFIX"`. Require pip check, the 26.70 profile, serial, OpenMP and upper builds, and `batch check` with the expected data path. Inspect linkage with ldd. Both threaded builds must resolve the same LLVM runtime. Record revision, tool versions, source digests and Linux build identities.

## 2. Prove parity before measuring speed

Use one writer at a time. Run the isolated pytest suite, including interruption and recovery tests, then the cache probe. Require all tests to pass and `prepared=1055`. Run the six archived suites in runbook §2 sequentially with unique IDs, six native threads and `taskset -c 0-47`. The suite limits are exact.

| Suite | Evaluations | Polish calls |
| --- | ---: | ---: |
| Parents | 18 | 0 |
| History | 7,450,240 | 0 |
| Routine | 5,898,240 | 0 |
| Rejects | 589,824 | 0 |
| Positives | 1,468 | 0 |
| Polish | 0 | 100 |
| **Total** | **13,939,790** | **100** |

Require exit zero and a matching `finished.json` for every suite. Check the historical 1,037 distinct positives, both evaluation paths, verdicts, records and policy against frozen Mac evidence. Compare semantics across platforms and build identities within Linux. On any mismatch or interruption, retain stderr, receipts and the ledger. No automatic rerun or reused ID.

## 3. Benchmark the three layouts

Use the existing Python coordinator and its native teams. Each run gets a new ID. Use the same 48 archived B receipts per run, each with 8,192 inputs. This gives all layouts a whole number of worker waves. Launch with `taskset -c 0-47` and verify allowed CPUs for the actual threads. Use the default NUMA policy for every run. Sample per-node utilization and memory placement where available. The coordinator does not pin individual teams to sockets.

| Pass | Workers × native threads, in order | Evaluations |
| --- | --- | ---: |
| 1 | 8 × 6, 6 × 8, 12 × 4 | 1,179,648 |
| 2 | 12 × 4, 6 × 8, 8 × 6 | 1,179,648 |

Use the runbook's Bash `batch` array with a unique lowercase ID for each row and layout. For example, the proposed first run is

```bash
/usr/bin/time -v taskset -c 0-47 "${batch[@]}" bench gpu48-b-p1-w8-t6 \
  --arm b --batches 48 --budget 393216 --workers 8 --threads 6
```

Require exit zero and a matching `finished.json` with exact receipt, verdict and qualifier checks before comparing throughput. Use the launcher's `seeds_per_second` for ranking and keep process wall time separately. Six runs cost **2,359,296 archived evaluations**. Together with qualification this requests **16,299,086 archived evaluations and 100 polish calls**, plus the separate tests and cache probe. No random search is included.

Record verified seeds per second including SQLite commits and full receipt checks, verification time, CPU seconds, peak RSS, database growth, host load and concurrent CPU/I/O activity including bitcoind where visible. Compare both passes. Select a layout only if it passes all checks and wins both passes under comparable load. If results disagree, are too close to distinguish from variation, or show NUMA imbalance, report the measurements and propose a separately capped repeat or interleaved-memory comparison. Do not extrapolate from core count.

## 4. Production and recovery

**Separate launch decision.** Bring back the benchmark results, measured runtime and storage estimates, proposed window, unique run ID, unsigned 64-bit key, family count, depth (proposed 8,192), total evaluations, worker layout, stock verification allowance, rejection receipt count and up to 100 final polish calls. Obtain approval before reserving any new family.

Use one random-family B campaign for one global top 100. Keep a single durable data root for all reservations. Run `create` once with total budget equal to families × depth. Start with `resume` under the winning affinity and layout. Log `status`, committed count and free space. For a planned stop, request `pause` and let current batches drain. After disconnect, reattach to tmux. Check processes and the holder of `runs/.clustering-writer.lock` separately because `batch status` reports only state and committed count. Reconcile uncommitted work before resuming with the original total budget. Preserve SQLite, WAL, sidecars and locks together. Never force-unlock or start a second writer.

Require `complete` and exact committed coverage. Use `finish` once to verify all receipts, replay every qualifier and the selected rejection receipts on stock, and polish up to 100 finalists. Check the stock cap against the actual replay lengths first. Preserve `finished.json`, `polished.json`, logs and a consistent backup of the closed data root. After a failed finish, inspect `final-*.json` and the database polish state. Retrying `finish` repeats stock verification. Committed polish can be exported again, while uncommitted calls count against the budget. Reconcile both allowances before retrying. A record claim still requires an in-game check.
