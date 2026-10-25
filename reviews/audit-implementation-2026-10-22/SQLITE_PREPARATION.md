# SQLite runtime preparation

Isolated verification only; live services have not adopted this runtime.

Candidate directory: `/Users/lucasraicu/.local/share/antigravity-worker-mcp/pre-gpu-readiness-approved-20261022/sqlite-fixed/runtime`. The existing CPython3.13/macOS adapter loads its private libsqlite3.0.dylib in the parent directory. It is not a Linux deployment artifact. Source/library/module hashes and build inputs are preserved in `reviews/pre-gpu-implementation-2026-10-22/SQLITE_PRIVATE_RUNTIME.json`.

Harness: `p4_verify.py`. Run with the existing project `.venv/bin/python`, `PYTHONPATH` set to that candidate directory, an unused absolute `--output` path, `--old-python` set to the existing ordinary project Python, and `--project-root` set to a disposable verification checkout. It refuses an existing output directory and touches only that new directory. The old runtime probe operates only on the restored backup. Fresh receipt: `/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/p4-isolated/p4_verification_receipt.json`.

Before later live adoption: obtain an approved service window and exact process list; drain only named approved jobs, take a SQLite backup API backup and verify restore; launch each named service with the explicit candidate environment; probe actual service/child SQLite source IDs and module/library hashes; run health/recovery checks. Rollback stops only those approved replacement processes and restores the verified backup under the old environment. Never copy only an open WAL main file. Never use broad pkill commands. No live adoption, dependency replacement or restart is authorized by this preparation.

Fresh harness success is finite evidence. Existing application recovery tests under the candidate runtime remain a separate completion requirement; check the final report for their actual results.

Verified application-test environment: `/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/sqlite-runtime-venv/bin/python`. Its `.pth` pins the private adapter and disposable checkout source paths, including for children that replace `PYTHONPATH`. Exact probe/hashes: `SQLITE_RUNTIME_ENVIRONMENT.json` in that evidence directory. Do not reuse this checkout-bound test environment for a live deployment. The broad run and corrected subprocess modules, plus the final 45-test regression set, exercised this environment; see REPORT.md.
