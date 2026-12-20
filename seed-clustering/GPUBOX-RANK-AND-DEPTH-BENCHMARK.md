# Lower-half ranking and upper-half depth on gpubox

December 20, 2026. Both approved benchmarks finished in 3 minutes 19 seconds, including setup and verification. The existing qualified `a321950-distance1` release was used on physical CPUs 0–47. No production family was reserved.

## Lower-half ranking

We timed the actual historical R10 ranker (`phase3_rank.structure_score`) with native raw positions from `native.Context.positions` using AVX2, 48 single-threaded processes and a fixed keyed permutation. The dummy calibration table has no effect on position enumeration or the R10 score. All 12 frozen reference fixtures matched exactly, including the full placement lists. The remaining 999,988 sample inputs were distinct. The timed path includes native position enumeration, Python scoring, local ranking of each block, and saving score arrays.

| Block | Inputs | Wall seconds | Lower halves/s |
|---|---:|---:|---:|
| 1 | 249,997 | 10.047 | 24,883 |
| 2 | 249,997 | 9.818 | 25,463 |
| 3 | 249,997 | 9.787 | 25,544 |
| 4 | 249,997 | 9.801 | 25,507 |
| **Total including pool setup and shutdown** | **999,988** | **39.802** | **25,124** |

| Lower halves ranked | Projected wall time |
|---|---:|
| 1 million | 40 seconds |
| 10 million | 6.6 minutes |
| 100 million | 66.3 minutes |
| 4,294,967,296 | **47.5 hours** |

The individual block rates project to 46.7–47.9 hours for the full domain under these conditions. That range describes observed short-run variation. Sustained contention, global selection and any additional storage work are unmeasured. An exhaustive rank would consume approximately the time needed for 32 billion full-seed evaluations at the matched 8,192-batch rate below.

Native position generation consumed 378.2 CPU seconds; the Python structure scoring consumed 1,377.6 CPU seconds (78.5% of the two operations). This identifies the existing scoring computation as the largest cost if exhaustive ranking becomes justified.

907,805 samples (90.78%) received a finite R10 score. The remainder failed that ranker's 32-block-grid feasibility checks. The finite estimates had median 131.08, 90th percentile 147.80, 99th percentile 161.58 and maximum 194.70 on the historical expected structure score scale. Its coarse center grid and heuristic viability probabilities cannot certify that a family is incapable of beating 765.

## Upper-half batching

Each pass used 64 randomly selected archived B families with exactly 65,536 upper halves per family. The two passes used disjoint cohorts, each of 4,194,304 distinct full seeds. Within each pass all three configurations evaluated identical seeds with the exact same ordinal schedules, 8 workers × 6 native threads, and the existing campaign coordinator and SQLite writer. The matched ordering was 1,024 → 8,192 → 16,384, followed by 16,384 → 8,192 → 1,024. A fixture harness varied the process-local scheduler chunk size only. The production scheduler caps native calls at 16,384 inputs, so one 65,536-depth family consists of four such calls.

| Effective native batch | Pass 1 seeds/s | Pass 2 seeds/s | Pooled seeds/s | Projected minutes for 1,006,632,960 evaluations |
|---|---:|---:|---:|---:|
| 1,024 | 118,087 | 120,927 | 119,490 | 140.4 |
| 8,192 | 187,551 | 189,898 | 188,717 | 88.9 |
| 16,384 (65,536 family depth) | 192,285 | 196,794 | 194,513 | 86.3 |

Increasing native batches from 1,024 to 8,192 improved pooled throughput by 57.9%. The next step to 16,384 improved it by 3.1%. Keeping the same families isolates caching, scheduling and receipt overhead. The effects of changing breadth and choosing promising families remain open. Distinct real campaigns will have different structure distributions, qualification rates and storage costs. These estimates exclude production family selection and final stock verification and polish.

All six fixture databases passed integrity checks and exact coverage validation. The independent audit reconstructed every receipt digest, matched the first archived 8,192 inputs for every family to Mac verdicts and records, and verified exact aggregate verdicts and records across chunk sizes. The first and second cohorts returned seven and six qualifiers respectively at every chunk size. Extended upper halves were compared between chunk sizes, with no new independent stock replay claimed. Total full evaluations were 25,165,824.

## Consequences for production design

- The existing exhaustive R10 ranking path costs roughly two days. A 10-million-family ranking pool costs about seven minutes and may be practical if ranking quality warrants it.
- 8,192-input batches capture most of the observed throughput benefit. Extending each family to 65,536 adds only the modest batch-size gain unless the choice of family itself improves qualification yield.
- The prior comparison does not establish which breadth, depth or selection approach maximizes the chance of exceeding 765. Examine the independent reviews before choosing a production strategy.

The remote results and harness are in `/ssd/lraicu/clustering-data-distance1/seed-clustering-26.70/logs/rank-depth-dec20/` and the six `runs/depth-rank-p*-c*` fixture directories. The verified build identity is unchanged. The independent local evidence copy and audit are in `~/Downloads/seed2670-depth-rank.Ejq392F6/`. Existing processes, including bitcoind and the other Python job, remained running throughout. The 199-second window had about one additional CPU second charged to bitcoind and 198 to the other Python process at the precision of the process snapshots.
