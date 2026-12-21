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
