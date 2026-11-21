# Audit collection — October 30, 2026

Start here for the seed-search, mathematical, GPU, database, public-catalog and server/add-on review material discussed in this session.

## Main reports and plans

| Read | Document | Status |
|---|---|---|
| 1 | [Complete repository audit](REPORT.md) | Severity-ranked findings across seed search, public catalog and current server/add-ons; verification, limitations and nine optimization proposals |
| 2 | [Mathematical audit and BDS 1.26.60.6 upgrade plan](MATHEMATICAL_AUDIT_AND_1_26_60_6_PLAN.md) | Normal worlds, Ice Caves experiment disabled; arithmetic, structures, biomes, boundaries, pruning and game comparison; implementation not started |
| 3 | [Personal 2048 GPU and durable-storage workflow](gpu/PERSONAL_2048_V100_EXECUTION_PLAN.md) | Reported 16-V100 fleet, CPU continuation, Top-50/reserves, storage, recovery and scaling plan; no measured GPU throughput |
| 4 | [Database comparison and decision](database/DATABASE_COMPARISON.md) | Supporting October 22 measurements of SQLite, DuckDB, Parquet and mmap; not a new October 30 benchmark |
| 5 | [Later database/GPU decision](database/DATABASE_GPU_DECISION_20261024.md) | Supporting October 24 assessment; read its original scope and status |

The repository audit contains separate findings and optimization recommendations for all three areas. No production bug fixes or version upgrade were performed. Independent reviews remain incomplete because of usage/quota limits; plans are not implementation approval or mathematical certification.

## GPU contracts and hardware

- [Reported hardware and readiness](gpu/HOST_READINESS.md)
- [GPU numerical/handoff contract v1](gpu/GPU_CONTRACT_V1.md)
- [Machine-readable contract](gpu/gpu_contract_v1.json)
- [Original read-only host inventory script](../../docs/gpu/host_inventory.py)

Hardware specifications are reported, not verified remote inventory. Personal GPU performance scope is the current personal 2048 × 2048 search; it does not generalize to public catalog workloads.

## Database evidence

- [Experiment design](database/DATABASE_EXPERIMENT.md)
- [Measured comparison data](database/DATABASE_COMPARISON.json)
- [Recovery results](database/DATABASE_RECOVERY.json)
- [Private SQLite runtime evidence](database/SQLITE_PRIVATE_RUNTIME.json)

These are earlier supporting experiments brought together for convenient review. The new personal storage architecture is described in the GPU/storage workflow above. A custom database engine has not been implemented or selected by this organization task.

## Supporting readiness and performance reports

- [Pre-GPU readiness plan](references/PRE_GPU_READINESS_PLAN.md)
- [Readiness execution report — October 22](references/READINESS_EXECUTION_REPORT_20261022.md)
- [CPU benchmark — October 22](references/CPU_BENCHMARK_20261022.md)
- [Storage/query profiling — October 22](references/STORAGE_QUERY_PROFILE_20261022.md)

Historical measurements retain their original workload, source version and limitations. They are not current 1.26.60.6 or GPU qualification.

## Audit reproductions and verification

| Evidence | Results | Reproduction |
|---|---|---|
| Personal center-refinement defect | [Native result](refinement-reproduction.json) | [Python/native witness](reproduce_refinement.py) |
| GPU identity/cancellation, ranking and catalog layout defects | [Results](python-reproductions.json) | [Python witnesses](reproduce_python_findings.py) |
| Browser storage and stale roll selection | [Results](ui-storage-reproduction.json) | [Component witnesses](reproduce_storage_ui.cjs) |
| Gazebo recovery defect | [Results](server-reproduction.json) | [Source witness](server-reproduction.ts), [frozen runnable bundle](server-reproduction.cjs) |

The [report](REPORT.md) supplies run commands, interpretation and scope. Reproduction scripts remain in their original directory so their repository-relative imports work. The server bundle records the reviewed source/mock snapshot; it must be rebuilt after source changes before testing a fix.

Test logs: [seed tests](seed-tests.log), [catalog suite](catalog-tests.log), [catalog targeted rerun](catalog-targeted-rerun.log), [UI/network checks](ui-contract-tests.log), [server tests](server-tests.log), [compatibility tests](compatibility-tests.log).

Metadata: [summary](SUMMARY.json), [mathematical-plan verification](MATHEMATICAL_PLAN_VERIFICATION.json), [source baseline](BASELINE.json), [source preservation](SOURCE_PRESERVATION.json), [copy provenance](ORGANIZATION_MANIFEST.json), [artifact hashes](ARTIFACT_HASHES.json).

## Folder layout and maintenance

```text
repo-audit-2026-10-30/
  README.md                              ← start here
  REPORT.md                              ← all three domains
  MATHEMATICAL_AUDIT_AND_1_26_60_6_PLAN.md
  gpu/                                   ← GPU plan, hardware, contracts
  database/                              ← database decisions and measurements
  references/                            ← earlier readiness/profiling evidence
  *.log / *reproduction* / *.json         ← audit evidence and provenance
```

The main October 30 reports/evidence were already here. GPU/database/reference documents are dated review copies with links to their original sources; those original paths remain intact. They are snapshots, not automatically synchronized duplicates. If an original changes, refresh its review copy and manifest together. Links to source code and evidence outside this collection continue to resolve within the repository; this folder is not a standalone export of the entire codebase.
