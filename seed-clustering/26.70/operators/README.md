# Ranked-family experiment operators

These are the historical operators for the December 2026 experiments. **The approved exposure budget is exhausted.** There is no production entry point here. Keep the original experiments closed. An interrupted calculation must be reconciled against its actual receipts, charges and remaining allowance before any further work.

## Release boundary

Use the [26.70 runbook](../RUNBOOK.md) for the pinned Linux release and the [frozen contract](../../RANKED-CONTRACT.md) for lower-only checks. The sibling operators call the same manifest-checked package from its own private interpreter. Their hashes are tracked separately from the already-qualified evaluator. The fixture namespace is under the experiment directory. All live campaign directories share the existing 26.70 reservation root. Using a fresh root to avoid reservations would invalidate the experiments.

The pilot checks the build, qualification ledgers, ranking choice, recovery thresholds, CPU affinity and disk capacity. Use the Python interpreter from the sibling release with isolated imports, bytecode disabled, CPU count 48, taskset 0–47, OpenMP dynamic teams off and single-threaded BLAS. Full sweeps use eight concurrent calls of six OpenMP threads. Lower ranking uses 48 native threads. The archived replays and independent stock and polish work are sequential at the campaign level.

## Evidence chain

| Evidence | Operator and independent check |
|---|---|
| Paired pilot | `pilot.py` writes the eligible block cursors, survivor keys and global summaries in its inventory mode. `check_inventory.py` recovers control draws and independently orders the persisted keys. The sweep and finish modes are separate. `audit_pilot.py` checks schedules, commits, singleton coverage, threshold totals, timing and paired confidence bounds. |
| Rank bands | `trial.py` draws the four fixed bands and uniform controls. It meters contiguous sets of families and stock calls. `audit_bands.py` checks exact coverage, updates derived learning and freezes the Poisson model. `scan_decision.py` computes the two economic comparisons and cannot launch a scan. |
| Promotion | `pools.py` binds the model, residual pilot pool, ordered choices and analysis hashes. `audit_prefix.py` checks prefixes. Each chosen family has one parent-bound extension. `audit_extension.py` checks the freeze before opening held-out records, then computes policy, intersection and passed-over results. |
| Closeout | `verify_closeout.py` makes on-SSD SQLite backups and restores disposable copies. It verifies counts, digest chains, database integrity, window coverage and ledger identity. This protects against a bad copy. It does not protect against loss of the SSD array. |

The three standalone fixture checks are `check_pilot.py`, `check_trial.py` and `check_pools.py`. They create no real campaigns. From the source directory run each with `python3 -IB ../operators/<filename>` in an environment with the package dependencies. The pilot check exercises fresh creation, a repeated sweep, repeated finish and an independent replay of the pilot accounting. The other two check metering and a fully overlapping policy fixture.

## Recovery and cost conventions

Keep the private experiment tree, every campaign directory including WAL sidecars, the matching release, and the operator versions together. The private paths and interrupted preflight details are in the [handoff](../../../CODEX_HANDOFF.md). Check the job exit receipt first. A started marker, an unclosed timing window or a prior finish attempt must be investigated. Do not discard an old database to repeat an arm. The authoritative sources are SQLite schedules, coverage, commits, verdicts and records. JSON projections and the learning database are derived. A stock receipt covers all raw qualifiers and 24 evenly spaced zero-hit chunks. Refined results are separate. Verification describes the predictor and is not an in-game certification.

The process receipts record elapsed seconds, user CPU seconds, system CPU seconds and peak resident KiB. Process totals include startup and shutdown. Charge each experiment once. Split genuinely shared overhead across equal pilot arms or by family count within a later stage. Charge the pilot pool once to ranked selection. For the later stages, measure groups with identical band or policy membership, add stock time to the originating group, and allocate the remaining stage overhead by family count. Group CPU is observable. Family CPU inside a shared sweep remains null. Counterfactual policies each pay for every shared pick they use, while the actual experiment total includes that work only once. The whole-policy comparison includes all ranked screening prefixes in that pool. Published aggregate evidence excludes raw seeds, schedules, coordinates, logs and databases.

## Local configuration for the December 21–22 operators

On the Linux host, keep the three expected values in a private file outside Git, such as `~/.config/seed-operator.env` with mode 600. Replace the examples with independently verified values. Never derive the expected account or host from the current session. The path is the existing canonical **parent** of `seed-clustering-26.70` and must match `CLUSTERING_DATA` in the pinned environment.

```sh
export SEED_USERNAME='expected-account'
export SEED_HOSTNAME='expected-short-hostname'
export SEED_STORAGE_PATH='/absolute/path/to/cluster-data'
```

Set `SEED_SSH_TARGET` locally to a private SSH config alias before using the status examples. Stage changed scripts only in a fresh, verified bundle with a new SHA256SUMS. Keep the actual release, hardware checks, data and historical receipts paired. Old bundle paths below identify the historical runs. These notes grant no authorization to launch, resume or replace a job.

## Full-domain 10% lower inventory · December 21, 2026

This is the separate [lower-only assignment](../../LOWER-10PCT-SCAN-PLAN.md) approved after Phase 8. No upper-half budget is attached. The new bundle on the configured host is `~/seed-clustering-releases/ranked-c5f1f1d-v1/lower10-ops-r1`. The sibling source and previous campaign directories are unchanged. The four source files for that bundle are `lower10.sh`, `lower10.py`, `lower10_audit.py` and `check_lower10.py`. The private SSD destination is `$SEED_STORAGE_PATH/seed-clustering-26.70/lower10-v1`.

Check live status from the Mac using

```sh
ssh "$SEED_SSH_TARGET" 'bash ~/seed-clustering-releases/ranked-c5f1f1d-v1/lower10-ops-r1/lower10.sh status'
```

The helper checks bundle hashes and reports the last progress record, lock and process state. The detached tmux socket and session are both named `lower10-v1`. No SSH connection or client process needs to stay open. The process exits after audit and export. The success conditions are a zero exit receipt, `SUCCESS.json`, matching hashes and reconciled counts. Check `review_required` and `rejects.json` for diagnostic exceptions. The legacy internal filename `inventory/top1pct.bin` stores exactly 65,536 summaries in this run. The verified reserve is exported as `top65536.bin`. The global `top4096.json` and `top4096.csv` include reservation annotations, which must be rechecked against the intended range before any future upper search.

For an interrupted job, inspect the last attempt log, exit and resource receipts, PID, lock and tmux session before acting. Do not run a second start. Preserve all receipts. Check bundle hash, identity, scan parameters and committed group integrity. Compare any interrupted audit marker to the matching receipt and reconcile debits before recovery. Only with the initial process stopped, no completion receipt and recovery authorized, the remote helper's `resume` operation can continue the same inventory. It rechecks the first group, skips committed groups and refuses ambiguous audit replays. Corrupted committed data needs separate review. There is no automatic restart.

## Upper-half Phase A · December 21, 2026

The [upper search plan](../../UPPER-SEARCH-PLAN.md) has approval for Phase A and the read-only pruning review only. The three files `upper_ab.sh`, `upper_ab.py` and `check_upper_ab.py` form a separate operator bundle on the configured host. The installed bundle also verifies the original release's pilot, trial and closeout helpers. It uses the existing ranked prefix storage format. Its private manifest identifies these campaigns as Phase A. There is no Phase B launch path.

For read-only status use

```sh
ssh -x "$SEED_SSH_TARGET" '. ~/.config/seed-operator.env && bash ~/seed-clustering-releases/ranked-c5f1f1d-v1/upper-ab-ops-r1/upper_ab.sh status'
```

The detached tmux socket and session are both `upper-ab-v1`. Under the private 26.70 SSD root, `upper-ab-v1/status.json` updates at window boundaries. During a sweep the active `runs/upper-ab-v1-a*/campaign.sqlite` has more recent committed coverage. Read it in read-only mode. The initial duplicate-exposure audit and reservation checks are single-threaded. Full sweeps use 8 × 6. Each finished cohort undergoes stock replay and polish. A candidate file means in-game confirmation remains pending.

Check the exit receipt, `SUCCESS.json`, backups and all cohort finish receipts before accepting completion. If interrupted, inspect the PID, lock, session, immutable identity, WAL, active window and any final-attempt debits before an explicit recovery. A stale or ambiguous finish must be reconciled first. Do not restart a completed or live job, change the data root or discard the original runs.

## Automatic Phase B handoff on the configured host

The owner approved a detached Phase B continuation after verified Phase A. The separate `upper-b-ops-r3` bundle waits for a clean Phase A exit, verifies the eight finished parents, and freezes the allocation from the Phase A bootstrap decision. A failed or incomplete A blocks B. The 24-billion additional-seed cap and Wednesday 02:00 Chicago cutoff still apply. Group sizes use measured cost and a deadline margin. Independent stock replay, candidate priority checks and verified backups continue in B.

```sh
ssh -x "$SEED_SSH_TARGET" '. ~/.config/seed-operator.env && bash ~/seed-clustering-releases/ranked-c5f1f1d-v1/upper-b-ops-r3/upper_b.sh status'
```

Read `upper-b-v1/allocation.json`, `status.json`, `finished-*.json` and `attempt-*.rc` under the private SSD root. The original Phase A receipt describes Phase A only. Active coverage is in the corresponding campaign database. An interrupted continuation needs explicit recovery from its saved cohort, SQLite coverage and verification receipts.

## Corrected Phase B allocation · December 22, 2026

Phase A's original CPU accounting counted some completed windows repeatedly. The corrected operator independently sums each sealed timing receipt once and verifies coverage and total CPU. The corrected decision is top, using 47.044646% / 42.955354% / 5% / 5% of the remaining search budget. Original manifests, completed cohorts and stock verification are preserved.

The owner approved switching allocation at a verified boundary. A detached process in the separate `upper-b-correct-ops-r1` bundle waits for the active original B cohort to finish stock replay and polish, requests a pause during its backup, and waits for the old process to exit. It reconciles any intervening reservations before scheduling fresh continuations from unused A families. It debits prior completed B exposures against the existing cap and retains the deadline. The original B pause marker remains in place.

```sh
ssh -x "$SEED_SSH_TARGET" '. ~/.config/seed-operator.env && bash ~/seed-clustering-releases/ranked-c5f1f1d-v1/upper-b-correct-ops-r1/upper_b_correct.sh status'
```

Corrected logs, allocation, status, candidates and receipts are under `upper-b-corrected-v1/` in the private SSD root. Use both B roots when producing the combined leaderboard. No rerun of a completed family or automatic recovery of an ambiguous verification debit.
