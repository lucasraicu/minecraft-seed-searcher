# Central Town · 50 bots over NetherNet

**6 of 10 accepted**. Each row represents one trial. These measurements predate the [device archives](RELEASE-CANDIDATE.md). Slot 9 stopped the historical sequence on an identity mismatch (code 37). The other three Build 58 controls did not run over NetherNet.

| Slot | Server | Status | Joined | Dropped | Join wave (s) | Median join (s) | Steady TPS | Tick CPU (ms) | Private MiB | Coverage |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 3 | 1.26.71.1 stock | Pass | 50 | 0 | 24.77 | 5.90 | 19.685 | 43.68 | 580.1 | 96.7% |
| 4 | 1.26.71.1 Endstone 0.11.18 | Pass | 50 | 0 | 17.89 | 3.11 | 19.926 | 33.49 | 814.6 | 96.6% |
| 5 | 1.26.71.1 Endstone + heads | Pass | 50 | 0 | 17.92 | 3.08 | 19.996 | 30.90 | 812.6 | 96.6% |
| 6 | 1.26.71.1 Endstone + heads | Pass | 50 | 0 | 18.00 | 3.12 | 19.995 | 30.96 | 815.0 | 96.6% |
| 7 | 1.26.71.1 Endstone 0.11.18 | Pass | 50 | 0 | 17.84 | 3.11 | 19.808 | 33.23 | 809.8 | 96.7% |
| 8 | 1.26.71.1 stock | Pass | 50 | 0 | 20.78 | 5.87 | 19.996 | 40.32 | 583.3 | 96.6% |
| 9 | Build 58 Endstone 0.11.15 | Rejected · identity (37) | — | — | — | — | — | — | — | — |
| 10 | Build 58 stock | Unmeasured | — | — | — | — | — | — | — | — |
| 1 | Build 58 stock | Unmeasured | — | — | — | — | — | — | — | — |
| 2 | Build 58 Endstone 0.11.15 | Unmeasured | — | — | — | — | — | — | — | — |

## Method and limits

Build 58 uses 1.26.60.6. Each local trial uses an isolated copy of the comparison save, 50 moving bots, view 8, simulation 4 and 75 steady seconds with at least 80% coverage. The upstream harness flags the copied world. Local checks allow that single reason. Other failures stay excluded.

Each server gets three logical CPUs and the bot runner shares one with the harness. The runner recommends four bot CPUs. See the [recorded evidence](nethernet-50.json) for coverage, bot CPU, host load, movement and errors. The first stock run used the isolated interface for signaling. Subsequent trials use loopback for signaling to avoid shared-address throttling. Endstone settings remain unchanged. These measurements cannot establish internet latency, physical device performance or NAT behavior.

Build 58 RakNet trials oldStock-1 and oldEndstone-2 each admitted 50/50. Both are excluded for the transport mismatch. The 1.26.71.1 stock RakNet attempt plainStock-3-170448 admitted 0/50. One early Endstone launch lacked a platform record. The first Endstone shared-address trial returned 49 HTTP 429 responses. The accepted trials used loopback, which bypasses the per-address throttle. They do not measure simultaneous joins over a shared external address. With two trials per variant, no speedup from heads is established.

## Attempt log

- `oldStock-1-165219` · Excluded · earlier RakNet trial
- `oldEndstone-2-165815` · Excluded · earlier RakNet trial
- `plainStock-3-170448` · Excluded · earlier RakNet trial
- `plainStock-3-171103` · Accepted
- `plainEndstone-4-171648` · No measurement · see launcher log
- `plainEndstone-4-171710` · Rejected · only_expected_copied_world_flag, all_50_joined, all_50_in_distinct_cells, negotiated_radii
- `plainEndstone-4-172203` · Accepted
- `headsEndstone-5-173046` · Accepted
- `headsEndstone-6-173625` · Accepted
- `plainEndstone-7-174202` · Accepted
- `plainStock-8-174739` · Accepted
- `oldEndstone-9-175322` · Rejected · only_expected_copied_world_flag, full_steady_window, tps_coverage, tick_cpu_sampled, all_50_joined, all_50_in_distinct_cells, negotiated_radii

## Completed pairs

| Server | Mean TPS | TPS spread | Mean CPU ms/tick | Mean MiB |
|---|---:|---:|---:|---:|
| 1.26.71.1 stock | 19.840 | 0.312 | 42.00 | 581.7 |
| 1.26.71.1 Endstone 0.11.18 | 19.867 | 0.118 | 33.36 | 812.2 |
| 1.26.71.1 Endstone + heads | 19.995 | 0.001 | 30.93 | 813.8 |
