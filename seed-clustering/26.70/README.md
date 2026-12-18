# Seed clustering for Bedrock 26.70

This directory contains a standalone copy of the predictor and the upper-half accelerator used in the frozen comparison. A family fixes the lower 32 bits of a Minecraft seed. Each evaluation still uses a full 64-bit seed. The supported record-hunt workflow samples families without weighting their structure scores, then visits a predictable sequence of distinct upper halves in each family.

**Start with [RUNBOOK.md](RUNBOOK.md)** for Linux setup, qualification, restart tests, NUMA benchmarking, production planning, final verification, and optional LTO. Nothing runs on checkout. Installation, data and operator commands are specific to this folder.

- `source/` contains the private Python package, C/CFFI sources, predictor dependencies, tests and pinned versions. Run from there using its own `.venv/bin/python -IB`. Do not add it to the enclosing project's Python path. The supported launcher is `-m seed_search.clustering.batch`. The older research CLI and its weighted preset are separate from this workflow.
- `evidence/manifest.json` records file hashes. The native build script, upper hooks, vendor sources and predictor/ranking modules are pinned to the reviewed worktree at base `31ad18b` plus its clustering additions. Vendor provenance and license are in [backend.json](source/vendor/backend.json) and [LICENSE](source/vendor/cubiomes-bedrock/LICENSE). Compiled artifacts are built on each host. Do not relocate a built environment.
- Generated campaigns go under `$CLUSTERING_DATA/seed-clustering-26.70/runs` outside Git. The default parent is `~/.local/share`. No original dashboard, leaderboard, production database or root package connection is required. This is a prediction workflow. A game check is still needed before claiming a record.

## Why random batching

The [frozen comparison](evidence/finished.json) covered 589,824,000 distinct full seeds in 72 campaigns. It used 6,489,532 verification replays and 1,468 polish calls. The [paired analysis](evidence/analysis.json) uses 24 blocks, with 196,608,000 scheduled seeds per method.

| Method | Predictions ≥550 | Per CPU hour | Ratio to B | Adjusted lower bound |
| --- | ---: | ---: | ---: | ---: |
| B, random families | 45 | 2.613 | 1 | — |
| W10, weighted selection | 54 | 2.595 | 0.993 | 0.622 |
| R10, structure selection | 68 | 3.276 | 1.254 | 0.885 |

Neither challenger cleared the prespecified advancement criteria. No new prediction reached 700. The historical 765 is a replay control. The comparison cannot establish which method is best at 766. The [performance summary](evidence/performance-summary.json) shows Mansion viability consumed about 44–45% of sampled dynamic evaluation time. The palette accounted for about 1.5–1.7%. Final polish is serial and runs once per completed campaign. No experimental Nether point cache, changed scoring, aggressive ISA flags or LTO are enabled.

## Evidence retained

The archive contains the nine parent identities and a digest of their full shared replay view, the [prior parity result](evidence/parity.json), the [schedule validation](evidence/schedule-validation.json) and all 72 analysis rows. Historical replay cases include 605 groups of repeated conventional positives, 425 positive family receipts and 25 negative family receipts. Repeated copies retain the original ordinal, and only validated per-copy indices are normalized. Family cases include schedules, verdicts and qualifying records. The 4 GiB reservation ceiling applies only to the dense 64-copy diagnostic and is restored afterwards.

The 720 routine cases use ten evenly spaced receipts per campaign. The rejection set contains each campaign's first zero-qualifier receipt. The 1,468 qualifying records are represented by signed seed, ordinal, score, center and SHA-256 of the complete semantic record. The polish set retains full results for the first 100 finalists ordered by original rank then campaign ID. Comparison omits the five runtime fields in `campaign.TELEMETRY` and, for polish, elapsed seconds under each native operation. Counts and scoring evidence remain part of the comparison.

The exposure file covers 78 prior non-synthetic campaign databases and all 72 comparison campaigns. Previously used families, historical low-32 exclusions, and conventional permutation intervals are retained. Unavailable full seed histories cannot be deduplicated exactly. Bulk databases, machine paths, logs, profiler dumps, obsolete diagnostics and transient build outputs stay out of Git.
