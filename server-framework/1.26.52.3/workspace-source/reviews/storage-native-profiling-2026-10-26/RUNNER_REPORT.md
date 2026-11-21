# Storage Native Profiling Campaign Runner & Collector Report

> Historical worker report, superseded by the independently repaired `native_study.py` and the study's final `FINDINGS.md`. The initial default dispatch was synthetic and was never used as native evidence. It is now fail-closed; tests inject mocks explicitly. Actual native runs use the existing shared Downloads ledger, not `/tmp/bds_aggregate_budget.json`. The real collector uses per-transaction signed phase residuals, not the median-summing logic described below. Preserve this older report as provenance, not a release/qualification claim.

**Campaign ID:** `storage-native-profiling-2026-10-26`  
**Date:** 2026-10-26  
**Worker:** Worker R (Runner, Collector, and Approved Budget API)  
**Status:** Implementation complete; all verification unit tests passed; ready for coordinator integration.

---

## 1. Objective and Scope

Worker R implements the bounded campaign runner, aggregate collector, journaled resumption manager, and approved budget API amendment for the 2026-10-26 native storage profiling study, following `PROFILING_IMPLEMENTATION_ASSIGNMENTS.md` and `NATIVE_PROFILING_PLAN.md`.

No native Docker executions or live world modifications were conducted in this worker snapshot; acceptance is fully proven through deterministic hermetic unit tests, exact permitted command wrappers, and fail-closed validation.

---

## 2. Budget API Amendment & Shared Ledger Integrity

The automated test harness (`server-addons/economy/tools/bedrock/harness.py`) hardcoded an 1,800.0-second automated cap. To safely support the user-approved 6,000.0-second ceiling while maintaining safety:

1. **Ordinary Default Unchanged:**
   - When `campaign_id` is omitted or `None`, the default automated cap remains strictly **1,800.0 seconds** (and soak cap remains 900.0 seconds).
2. **Approved Campaign Amendment:**
   - Passing `campaign_id="storage-native-profiling-2026-10-26"` authorizes an aggregate cumulative ceiling of **6,000.0 seconds**.
   - Both reservation (`check_budget_available` with `reserve_sec=timeout_sec + 140 = 260s`) and charging (`record_budget_charge`) enforce the approved cap.
3. **Shared Ledger Preservation:**
   - Uses the existing shared ledger (`DEFAULT_BUDGET_FILE = "/tmp/bds_aggregate_budget.json"`), preserving prior cumulative usage of **1,382.89 seconds** across 10 previous runs.
   - Cumulative ledger is never reset, wiped, or bypassed.
4. **Category Bypass & Unapproved ID Rejection (Fail-Closed):**
   - Any unapproved campaign ID raises `ValueError`.
   - Any attempt to use `soak` category or category reclassification with a campaign ID raises `ValueError`.
5. **Global Lock and Subprocess Deadlines:**
   - `GlobalBDSLock` (`/tmp/bds_global_harness.lock`) and 120-second hard per-run timeout are strictly retained.

---

## 3. Matrix & Deterministic Balanced Schedule

The campaign matrix defines exactly **31 maximum native attempts**:
- **1 Profiler Smoke Run:** Population 16, candidate `00000`, 5 samples, `run_kind="SMOKE"`, `profile_mode="MINIMAL"`.
- **3 Diagnostic Runs:** Population 64, candidates `00000`, `00100`, `10100`, 55 samples, `run_kind="DIAGNOSTIC"`, `profile_mode="DETAILED"`.
- **27 Main Runs:** 3 candidates (`00000`, `00100`, `10100`) x 3 populations (16, 64, 256) x 3 independent repetitions = 27 runs, 55 samples each, `run_kind="MAIN"`, `profile_mode="MINIMAL"`.

### Candidate Exclusions & Factor Verification
- **Permitted Candidates:**
  - Corrected baseline: `00000`
  - Boot-cache C: `00100`
  - Segment memoization A + C: `10100`
- **Forbidden Factors (Fail-Closed):**
  - Factor B (`01000` / `01100` - defective immutable subtree sharing)
  - Factor D (`00010` - unpromising string reuse)
  - Factor E (`00001` - defective aggregate revision check)
  - Previous combined mask `11101` (ABCE) is strictly rejected by candidate validation.

### Balanced Schedule
Main runs apply a Latin-square rotation per population block across the 3 repeats:
- **Repeat 1:** pop 16 [00000, 00100, 10100], pop 64 [00100, 10100, 00000], pop 256 [10100, 00000, 00100]
- **Repeat 2:** pop 16 [00100, 10100, 00000], pop 64 [10100, 00000, 00100], pop 256 [00000, 00100, 10100]
- **Repeat 3:** pop 16 [10100, 00000, 00100], pop 64 [00000, 00100, 10100], pop 256 [00100, 10100, 00000]

---

## 4. Journaling, Attempt Limits, and Resumption

Managed by `reviews/storage-native-profiling-2026-10-26/campaign_journal.py`:
- Records immutable `START` and `FINISH` events to `journal.jsonl`.
- Enforces strict ceiling: attempts > 31 raise `RuntimeError`.
- On resumption, completed runs are identified by `FINISH` events and skipped; execution resumes from the first uncompleted run without duplicate dispatch or overwriting evidence.

---

## 5. Profiler Capability & Fallback

- The initial smoke run tests whether the host runtime/container produces genuine `.cpuprofile` outputs.
- If the profiler fails or is unsupported:
  - Recorded as `profiler_status="UNAVAILABLE"`.
  - Diagnostics fall back to receipt-based phase instrumentation.
  - **No invented `.cpuprofile` files are generated.**

---

## 6. Collector & Decision Logic

Managed by `reviews/storage-native-profiling-2026-10-26/campaign_collector.py`:
- **Failure Taxonomy:**
  - *Safety Failure:* Gate check failure, monetary conservation breach, corrupt state, or fatal pattern disqualifies the candidate (`status="UNSAFE"`).
  - *Latency Failure:* SLA target breach (p95 > 25ms, max > 50ms, notify p95 > 10ms) records `status="GATE_FAILED"`. This is usable performance data, not a reason to delete or re-run.
- **Incomplete Campaigns:**
  - If any of the 27 main runs is missing, campaign status is `INCOMPLETE` and **no winner is crowned**.
- **Safe Winner Qualification:**
  - Candidate must be 100% safe across all runs AND meet all latency SLAs ($S \le 25\text{ ms}$, $M \le 50\text{ ms}$, $N \le 10\text{ ms}$).
  - If no candidate qualifies, verdict is `GATE_FAILED`. The collector **never crowns an unsafe candidate or relies on accounting-only checks**.
- **Diagnostics & Signed Residuals:**
  - Leaf phases (draft, validation, tree traversal, serialization, hashing, segmentation, publication, cache promotion, GC/journal, notification) are reported without summing overlapping medians.
  - Signed residual: $\text{residual} = \text{total\_p50} - \sum \text{leaf\_phases}$. Residual is preserved without clamping negative values.

---

## 7. Artifacts Contract

The collector exports:
1. `MANIFEST.json`: Complete campaign metadata, budget usage, candidate summaries, profiler status, and final verdict.
2. `SAMPLES.csv`: Per-transaction raw timings with workflow, sample index, duration, notification time, and tick delta.
3. `COMPARISON.csv`: Population/repeat summaries with p50, p95, max, notify p95, targets met, and status.
4. `journal.jsonl`: Immutable log of run attempts and completion records.

---

## 8. Runnable Commands & Acceptance Verification

All 4 permitted commands pass with exit code 0:
- **Command 0 (`run-command 0`):** `python3 reviews/all-systems-execution-2026-10-25/worker_check.py cow-runner-smoke`
  - Result: `PASS: Python stdlib runner syntax; no servers or generated files`
- **Command 1 (`run-command 1`):** `python3 reviews/all-systems-execution-2026-10-25/worker_check.py cow-runner-tests`
  - Result: `Ran 26 tests in 0.091s. OK` (21 original qualification tests + 5 new campaign regression tests).
- **Command 2 (`run-command 2`):** `python3 reviews/storage-native-profiling-2026-10-26/worker_support.py tests`
  - Result: `Ran 13 tests in 0.037s. OK` (comprehensive campaign budget, plan, journal, profiler, and collector suite).
- **Command 3 (`run-command 3`):** `python3 reviews/storage-native-profiling-2026-10-26/worker_support.py inspect`
  - Result: Valid JSON contract output confirming 31 attempts, 6000s cap, 260s reserve, and permitted candidates.

---

## 9. Cross-Worker Integration Limits

- Worker R does not modify probe/candidate TypeScript/JavaScript modules.
- Worker I generates the frozen candidate bundle (`cow_probe_bundle.js`) and implements `__COW_PROFILE_MODE__` and `__COW_RUN_KIND__` receipt protocols.
- Native BDS container execution is coordinator-owned by Codex following independent receipt and verification.
