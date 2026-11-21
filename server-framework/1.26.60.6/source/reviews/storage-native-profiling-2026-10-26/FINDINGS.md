# Native storage profiling results

Completed 2026-10-26 by Codex after the user explicitly switched this assignment to direct Codex execution. **A+C (`10100`) is the fastest of the three tested candidates. No candidate passes the existing performance gate; production financial integration remains gated.** This is not a claim that every possible optimization combination was tested or that an interpreter floor was established.

## Measured result

All 31 planned native attempts completed: one five-transaction smoke, three 55-transaction detailed diagnostics, and 27 minimally instrumented main runs. Main comparison: baseline/C/A+C x16/64/256 accounts x3 independent repeats = **1,485 transactions**. Including diagnostics and smoke: **1,655 measured transactions**. Every main/diagnostic run passed the required accounting, readback, envelope, GC and receipt-identity checks in its fixture. Performance failures were preserved as `GATE_FAILED`, not retried or discarded. The smoke explicitly does not claim full-workflow/ticket-negative coverage.

Selection follows the approved rule: S is the maximum p95 across all nine population/repeat runs for each candidate; M is the maximum individual transaction. Notification N is the maximum per-run notification p95.

| Candidate | Main runs | Per-run p95 range | S: worst p95 | M: worst transaction | N: worst notification p95 | Result |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Baseline `00000` | 9 | 85.3–91.9 ms | 91.9 ms | 106 ms | 1 ms | GATE_FAILED |
| Boot cache C `00100` | 9 | 87.3–97.3 ms | 97.3 ms | 109 ms | 1 ms | GATE_FAILED |
| Segment memoization + C `10100` | 9 | 69.3–79 ms | **79 ms** | **100 ms** | 1 ms | **Fastest tested; GATE_FAILED** |

Targets remain S<=25 ms, M<=50 ms, N<=10 ms. A+C lowers S by **14.0%** versus baseline and **18.8%** versus C-only. In all nine matched population/repeat comparisons, its p95 was lower than baseline, by **6.3–17.6 ms** (median paired improvement14.3 ms). These are matched observed differences, not a confidence interval or a universal hardware promise. Ordinary run medians changed much less: baseline46–51 ms, C46–54 ms, A+C47–54 ms. The main benefit is reduced expensive-workflow tails.

| Population | Baseline worst p95 over3 runs | C-only worst p95 | A+C worst p95 |
| --- | ---: | ---: | ---: |
| 16 | 91.9 ms | 93.9 ms | 75.3 ms |
| 64 | 87.3 ms | 93.8 ms | 79 ms |
| 256 | 87.9 ms | 97.3 ms | 74.6 ms |

C alone has no demonstrated main-transaction speed benefit here. The C versus A+C comparison supports the value of A in C's presence. A-only was not part of this approved matrix, so the data does not establish whether C is necessary in the fastest attainable design.

## What consumes time

Three independent detailed runs at64 accounts measured actual per-transaction top-level phases and overlapping inclusive subcosts. Detailed/profile runs are excluded from main candidate ranking.

- **Large return manifests dominate the tail.** For `return_162_manifest`, diagnostic median total was89 ms for baseline/C and76 ms for A+C. Median segmentation was36/35/21 ms respectively. This supports segment memoization as a useful targeted optimization. In the main A+C runs, this workflow still had a pooled supplemental median75 ms and maximum100 ms.
- **Checksums remain material.** Diagnostic median measured checksum time was15 ms per transaction, about11 calls, for each candidate. This metric excludes any custom checkpoint hashing that does not call the instrumented checksum entrypoint; it is not total hashing/segmentation cost.
- **Full aggregate rebuilding still runs with E off.** The actual FINAL cache-promotion path calls `_recomputeAggregates()` after every successful final commit whenever aggregate state exists. Diagnostic median was7 ms once per transaction. This is an identified cost, not permission to remove validation or adopt the defective E path.
- **JSON/native API calls do not explain the entire tail.** Median diagnostic JSON encode was1 ms over22 calls. Individual native read/write calls summed to approximately0–1 ms at the native clock's1 ms resolution. Quantized zero is below measurement resolution; it is not proof of free API calls, cheap disk flushes or crash durability.
- **Phase reconciliation is consistent at this resolution.** Absolute signed top-level residual was at most1 ms in each detailed run. Nested segmentation, checksum, cache promotion, aggregate rebuild and native-call spans overlap; they must not be added together as disjoint percentages.

JSON instrumentation temporarily wraps `JSON.stringify/parse` only during DETAILED synchronous transactions, restores them immediately afterward, and preserves return/throw behavior. Checksum/native/aggregate observations are disabled outside diagnostic collection; minimal mode still contains lightweight existing commit/publication bookkeeping. It is a freshly matched baseline, not a comparable speedup against the old ABCE bundle. Fixed-input calibration used64 iterations of4KiB input in MINIMAL/DETAILED/DETAILED/MINIMAL order; observed burst durations were171–180 ms across all three diagnostics. That calibration finds no large observer penalty in this particular burst, but **does not quantify full transaction profiler overhead** or replace independent main runs.

## Profiler and environment limitations

Real `script profiler start` and `script profiler stop` calls were attempted in the owned disposable processes. Calls returned without throwing, but no valid `.cpuprofile` file was found under the copied BDS runtime directory. The logs/capture attempts are preserved. The report therefore relies on actual phase instrumentation, **not a claimed CPU flamegraph**. Missing CPU-profile coverage limits causal attribution beyond the measured spans.

Native clock: `Date.now` fallback, non-monotonic wall-clock,1 ms resolution. Elapsed spans retain established nonnegative timing conventions; top-level reconciliation residual stays signed. No claim that native storage readback is a physical fsync or guarantees crash-to-disk durability.

The local Docker host is x86_64/Linux with4 CPUs and about8.3 GB total memory; probes use4 CPUs/4 GiB and the fixed BDS image `cf479afd0ab8…`. The existing live test server remained running concurrently and was not reconfigured or stopped. Native probes were serialized under the global lock, with balanced candidate order and fresh fixture state. Shared-host variability remains a limitation. No real clients were attached; these timings do not certify phone/iPad UI, player-network latency, sustained player concurrency, or all-device behavior.

## Reproducibility and verification

Frozen source/bundle/config identities, planned order, original shared-budget history and fixture SHA are in [manifest.json](evidence-v1/manifest.json). Tested bundle SHA-256:

`767c133de78af2fb329a97df07baa4f00ed8b8b2c99cad1dcddcf1876b91dc12`

- [SUMMARY.json](evidence-v1/SUMMARY.json): every run's raw-validation outcome and worst-run ranking.
- [SAMPLES.csv](evidence-v1/SAMPLES.csv): all measured transaction rows with workflow identity; `MAIN` rows alone drive ranking.
- [COMPARISON.csv](evidence-v1/COMPARISON.csv): per-population repeated comparison.
- [DIAGNOSTICS.json](evidence-v1/DIAGNOSTICS.json): actual per-transaction top-level/nested/inclusive timings.
- [ANALYSIS.json](evidence-v1/ANALYSIS.json): paired differences, diagnostic summaries and supplemental workflow statistics.
- Per-run directories contain immutable requests, raw native results/receipts, complete BDS logs and profiler capture attempts. Raw errors and slow samples are retained.

Pre-native checks passed:152 JavaScript qualification tests including actual bundled-probe execution;26 legacy/campaign runner tests. Direct-study tests validate raw identities, errors, array lengths/types, no synthetic default, immutable output and per-sample residuals. The direct collector revalidates raw receipts against the frozen schedule; the old worker collector's median-summing algorithm is not used for conclusions.

Budget: prior1,382.89 seconds + **1,817.14 seconds charged for this study** = **3,200.03 /6,000 cumulative seconds**. No cap increase beyond approval, ledger reset, artificial category transfer or extra native retry. An initial Git-local staging preflight was rejected before native dispatch; it is separately archived as zero native attempts/zero charge. The existing guard was retained and staging moved to the established disposable scratch outside Git.

## Recommendation

Use A+C as the current candidate for further work, with B/E excluded. **Do not deploy this storage engine or relax the25/50 ms gate based on this report.** The best tested worst-run p95 is79 ms, not proof of a79/75 ms plateau. Further speed improvements require new measured changes and qualification.

The strongest next optimization targets are large-manifest segmentation/checkpoint work, repeated checksum/byte passes, and unconditional aggregate rebuilding. Preserve source-of-truth validation, immutable ownership, both durable publication phases, readback ambiguity handling and recovery. Any revised incremental aggregate scheme must first pass independent per-record/full-state validation, including the offsetting-negative escrow counterexample. A-only ablation and full CPU-profile collection could resolve remaining uncertainty; they were not run outside the31-attempt approved study.

This completes the requested comparative profiling study and provides its measured outcome. Sustained-load/fault/native custody/client qualification and the larger bank/economy implementation remain separate unfinished work; no live deployment was performed.
