# Bedrock 26.70 on gpubox · December 19, 2026

**Ready for a production decision.** All six qualification suites and six CPU benchmarks passed. No production ID or family has been reserved. **8 workers × 6 threads** led both passes, with a pooled speed advantage of 0.77% over 12 × 4. Their ranges overlap. Treat 8 × 6 as a practical default, with no proven speed advantage under sustained load.

## Validation

The original Linux build stopped at historical case 688. Its origin distance differed from the Mac record by one floating-point step at grid center `[-728, 784]`. The [v3 calculation](26.70/source/src/seed_search/realm/blueprint.py) now takes the square root of the exact integer squared distance for both serialized copies. The [regression test](26.70/source/tests/clustering/test_release.py) checks the original seed, center, score and exact distance. The frozen evidence, scores, ranking keys and comparison rules are unchanged.

The corrected build passed 222 tests and 33 subtests, including interruption and recovery tests. The cache probe prepared all 1,055 cases. Both historical evaluator paths matched the Mac reference, including 1,037 distinct historical positives. Independent checks matched every start and finish in the ledgers to the same build and the following caps.

| Suite | Cases | Full evaluations | Polish calls | Replay seconds |
|---|---:|---:|---:|---:|
| Parents | 1 | 18 | 0 | 4.26 |
| History | 1,055 | 7,450,240 | 0 | 10,280.02 |
| Routine | 720 | 5,898,240 | 0 | 203.94 |
| Rejections | 72 | 589,824 | 0 | 30.29 |
| Positives | 1,468 | 1,468 | 0 | 350.27 |
| Polish | 100 | 0 | 100 | 172.90 |
| **Total** | **3,416** | **13,939,790** | **100** | **11,041.68** |

Benchmarks added 2,359,296 archived evaluations, bringing the corrected run to 16,299,086. The separate failed attempt and diagnostic charged at most 1,600,019 more, including the full reservation for the interrupted case. The original release and its failed ledger remain intact.

## CPU benchmarks

Every run replayed the first 48 archived B receipts, each with 8,192 inputs. Both passes used the same default memory policy. Pass 2 reversed the order. Rate includes creation, evaluation, SQLite commits and full verification. Process time also includes interpreter startup and preflight.

| Pass | Workers × threads | Seeds/s | Timed s | Verify ms | Process s | CPU s | Peak RSS MiB |
|---|---|---:|---:|---:|---:|---:|---:|
| 1 | 8 × 6 | 171,848 | 2.288 | 18.1 | 3.24 | 102.08 | 109.1 |
| 1 | 6 × 8 | 166,008 | 2.369 | 14.9 | 3.29 | 105.74 | 107.4 |
| 1 | 12 × 4 | 169,768 | 2.316 | 25.2 | 3.24 | 98.88 | 115.1 |
| 2 | 12 × 4 | 173,125 | 2.271 | 20.3 | 3.22 | 97.78 | 118.1 |
| 2 | 6 × 8 | 170,221 | 2.310 | 15.9 | 3.24 | 104.78 | 105.6 |
| 2 | 8 × 6 | 173,658 | 2.264 | 15.8 | 3.16 | 100.95 | 109.9 |

All six closed databases passed SQLite integrity checks. The independent audit matched all 288 schedules, coverage cursors, receipts and verdict lists against the local Mac archive. Each committed exactly 393,216 inputs and used the expected build and layout. These 48 receipts contained zero qualifiers. The much larger qualification suites exercised positive records and polish.

- All 20 affinity samples stayed on CPUs 0–47. Twelve samples captured 49 threads including the coordinator, split 24/25 across the two Xeon Platinum 8160 sockets. During those intervals both nodes were at least 98.9% busy across the selected CPUs. Peak sampled memory placement favored node 0 by about 90/10. No remote-memory traffic measurement was available.
- The same `bitcoind` process used about 0.09 CPU seconds over the roughly 23-second window, including gaps. Another Python process used 22.63 CPU seconds. One-minute load rose from 2.54 to 8.09. Activity on the SSD array ranged from 0.04 to 6.22 MiB read and 0.68 to 1.16 MiB written per run. No existing workload was stopped, signaled or reconfigured.
- One final sampler read occurred after the first 6 × 8 process had exited. Both full-team samples were already recorded and the job exited successfully. All runs were short and saw little competition from `bitcoind`. To resolve the close result before production, an optional separate comparison could use all 240 B receipts in 8 × 6, 12 × 4, 12 × 4, 8 × 6 order. That would require approval for 7,864,320 more archived evaluations. No repeat is queued.

## Proposed production choice

Use one resumable **B** campaign with 8 × 6 on CPUs 0–47. Select 122,880 fresh lower halves in keyed random order and evaluate 8,192 distinct upper halves per family. That covers **1,006,632,960 full 64-bit seeds**. This workflow skips prior exposures and does not rank all 4,294,967,296 lower halves. A full lower-half ranking would require a separate search design. The [frozen comparison](26.70/README.md#why-random-batching) tested limited candidate pools.

| Proposed setting | Value |
|---|---|
| Run ID and unsigned key | `b-2670-g48-001` and `13477668310724604731` |
| Sweep cap | 1,006,632,960 |
| Stock verification | All qualifiers plus 24 evenly spaced zero-qualifier receipts, capped at 210,000 evaluations |
| Final polish | Up to 100 across the single combined leaderboard |
| Planning window | Allow 3 hours with a progress check after 15 minutes. Pause cleanly if the window expires. |

At the pooled 8 × 6 rate of 172,748 seeds/s, the sweep alone projects to 97 minutes. At the historical B yield of 403 qualifiers per 196,608,000 seeds, roughly 2,060 qualifiers would add about eight minutes for stock singleton checks. The 24 rejection checks and 100 polish calls would add about three more minutes. These are planning estimates. Family selection, larger databases, actual qualifier yield and competing load can extend the run.

Each benchmark SQLite file was 100 KiB. Scaling that footprint by family count gives about 250 MiB, with roughly 65 MiB more for compressed records at historic yield. Keep at least 10 GiB free for WAL, exports, backup and variance. The last check showed 3.8 TiB free. Confirm the SSD retention policy before relying on it for long-term reservation history.

## Operator notes

Use the [approved plan](GPUBOX-48-CORE-PLAN.md) and [runbook](26.70/RUNBOOK.md) with these host-specific settings. The private environment includes CPython 3.13.18, Clang and LLVM OpenMP 18.1.3. No GPU or system package changes were needed.

```bash
source ~/.local/seed-tools/2670/distance1/env.sh
taskset -c 0-47 "${batch[@]}" check
```

This Bash environment selects `~/seed-clustering-releases/a321950-distance1/source` and includes Python's `-X cpu_count=48`. Keep the taskset prefix as well. Use the private data root `/ssd/lraicu/clustering-data-distance1/seed-clustering-26.70`. The approved archive SHA-256 is `aa86805e6cb842511f06c84897d74fdd5658a1663fa8c91ad97f5283f1f1d5fe`. The verified manifest SHA-256 is `fb2155c62bc9c00dce53005d0ce69f233dc365032dd2c663290ddcada22d6e24`. Full Linux identities are in `logs/check48.json`, `logs/verified-qa.json` and the twelve run receipts.

After approval, recheck storage, competing searches, writer lock and identity. Use `create` once, then `resume` with the original total cap in tmux. SQLite uses WAL and full synchronization. Preserve the entire root across pauses. Reconcile uncommitted work before retrying. Require complete coverage and sufficient stock allowance before a single `finish`. Keep the closed database, receipts and polished export together. In-game verification remains necessary for any record claim.
