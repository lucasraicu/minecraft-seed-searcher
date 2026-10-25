# Fixed-work benchmark status

## Executive summary

Deliveries B (finite fixed-work manifest and runner) and C (conditional summary
optimization evaluation) are complete.

- All 12 benchmark harness tests pass in 5.84s under `.venv/bin/python -m pytest`:
  - `reviews/remaining-audit-work-2026-10-23/test_fixed_realm_work.py` (4 passed)
  - `reviews/remaining-audit-work-2026-10-23/test_fixed_work_runner.py` (8 passed)
- Production files (`extract.py`, `realm_evaluation.py`) remain completely untouched.
- All benchmark tooling is isolated under `reviews/remaining-audit-work-2026-10-23/`.
- Exact work replay uses real native computations (never cached or prerecorded backend answers).
- Hard outer process wall and RSS limits are strictly enforced (aborts rather than silently shortening work).
- Delivery C conclusion based on empirical evidence: **MEASURED NO-GO** (summary validation consumes only 1.1% of complete durable-record time; optimizing it is immaterial).

---

## Delivery B: Fixed-work manifest and runner

### 1. Identity binding and environment drift prevention
`fixed_work_manifest.py` binds:
- Signed 64-bit seed (`seed` string and `seed_int` int).
- Native build identity: extension SHA256, model metadata, source fingerprint, OpenMP status, runtime SHA256.
- Config identity: blueprint dynamic V3 config digest, candidate policy (`grid81-plus-coordinate-events-v1`), derivation pin.
- Calibration identity: calibration artifact revision, digest, score budgets.
- Registry identity: registry revision, digest, feature count.
- Dependency identities: source file hashes for `extract.py`, `realm_evaluation.py`, `models.py`, `registry.py`, `geometry.py`, and `fixed_realm_work.py`.

Any source drift or binary mismatch raises `FixedWorkIdentityMismatch` or `ValueError` during manifest validation and replay.

### 2. Ordered native requests and lattice points
`FixedWorkBackendInstrumenter` and `FixedWorkReplayBackend`:
- Capture each native call during manifest creation (`structures` and `biome_points`), recording feature name, bounds, viable flag, dimension, point count, and exact lattice coordinates `[x, y, z]`.
- Replay executes each call against real `Backend(seed)`.
- If native call order, operation, bounds, or lattice points deviate, replay immediately aborts with `FixedWorkOrderMismatch`.
- If extraction completes prematurely or attempts extra calls, replay immediately aborts.

### 3. Enforced nested predicate work
- Integrates with checked expression instrumentation in `fixed_realm_work.py`.
- Enforces ordered pair evaluations, triangle edges, triangle member visits, and candidate centers across both sides (4096 and 8192, 162 total centers).
- Enforces spread step/work allowance (`spread_work_cap = 100000`).
- Replay verifies that event trace SHA256 and realm output match manifest expectations bit-for-bit, raising `FixedWorkOutputMismatch` on any discrepancy.

### 4. Completed and pending extraction dispositions
- Captures `extraction_disposition`: per-feature status (`complete`, `partial`, `failed`), survey bounds, method IDs, and error mappings.
- Captures pending scopes (`pending_scopes`) and resource stop flags.
- Replay verifies identical disposition structure and deterministic observation content SHA256.

### 5. Outer process wall and RSS enforcement
- Supports in-process limit checks and child subprocess monitoring.
- Outer wall deadline: raises `FixedWorkTimeout` (aborts trial immediately; never returns partial or truncated results).
- Outer RSS cap: monitors process tree RSS via aggregate ps/rusage metrics; raises `FixedWorkMemoryLimit` immediately if RSS reaches the limit.
- Subprocess supervisor kills child process group with `SIGKILL` upon limit violation.

---

## Delivery C: Summary validation bottleneck evaluation

### Measured stage breakdown (Paired Complete Durable-Record Trials)
Evaluated across paired complete trials on production envelope bounds (`overworld`: [-5120, -5120, 5120, 5120], `nether`: [-1024, -1024, 1024, 1024], 162 candidate centers):

| Stage | Mean Duration (s) | % of Total Time | Description |
|---|---|---|---|
| **Native C Execution** | 0.5390s | 10.8% | Pure C library execution (`ss_scan`, `ss_biome_points`) |
| **Native Extraction Total** | 1.5767s | 31.6% | Full survey extraction (structures + biome lattice) |
| **Realm Candidate Evaluation** | 1.5316s | 30.7% | 162 centers + nested spread pairs/triangles |
| **Summary Derivation** | 1.3453s | 27.0% | Multi-anchor border summary derivation |
| **Summary Validation** | 0.0548s | **1.1%** | Per-summary schema and value verification (`validate_summary_v2`) |
| **Canonical Encoding** | 0.0471s | 0.9% | Deterministic JSON serialization (`canonical_json`) |
| **Compression** | 0.1300s | 2.6% | Gzip compression (level 9, mtime=0) |
| **Fsync / CAS Storage** | 0.0020s | 0.04% | Temp write, file fsync, directory fsync |
| **Complete Durable Record** | **4.9880s** | **100.0%** | Full pipeline end-to-end |
| **Peak RSS** | 261.0 MB | — | Peak aggregate memory consumption |

### Empirical Finding and Recommendation
- **Finding**: Summary validation consumes **0.0548s out of 4.9880s (1.10%)** of total durable-record time.
- **Materiality Threshold**: A proposed optimization must address a stage representing >= 10.0% of total latency to warrant production architectural changes and new versioned modules.
- **Decision**: **MEASURED NO-GO**.
  Summary validation overhead is immaterial. Rewriting or bypassing duplicate summary validation in a new module would produce negligible benefit (< 1.1% theoretical maximum gain) while introducing unnecessary code churn, version pins, and maintenance overhead.
- As directed by `PLAN.md` line 56: *"If no meaningful end-to-end benefit appears, retain the benchmark and report the measured no-go."* The benchmark suite is retained, and no summary code modification is required.

---

## Verification receipts

- Test execution command:
  ```bash
  .venv/bin/python -m pytest reviews/remaining-audit-work-2026-10-23/test_fixed_realm_work.py reviews/remaining-audit-work-2026-10-23/test_fixed_work_runner.py -v
  ```
- Result: 12 passed in 5.84s (0 failures, 0 warnings).
- Files created/owned:
  - `reviews/remaining-audit-work-2026-10-23/fixed_work_manifest.py`
  - `reviews/remaining-audit-work-2026-10-23/fixed_work_runner.py`
  - `reviews/remaining-audit-work-2026-10-23/test_fixed_work_runner.py`
  - `reviews/remaining-audit-work-2026-10-23/FIXED_WORK_STATUS.md`
