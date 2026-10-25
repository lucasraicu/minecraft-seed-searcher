# Plan review and resolution

All three tasks explicitly used `gemini-3.8-flash-high --effort high`, returned SUCCESS/process exit0, no denied actions, no file changes and no executed checks. They supplied analysis, not test evidence.

- `6f8b046442b9`: CPU/storage source-based design proposal.
- `ec1150ce1299`: public boundary, runtime and GPU/capacity proposal.
- `c5e1ee8d75ca`: independent critique of the integrated plan.

Codex inspected the actual source and local services. Raw worker responses and preflight receipts are retained under `/Users/lucasraicu/Downloads/minecraft-remaining-audit-20261023/`.

| Review issue | Resolution and evidence |
|---|---|
| Linux proxy backend cannot use the macOS SQLite adapter | Accepted. Section D now requires its own verified Linux extension/runtime before container tests. Rejected the suggested unverified Docker-to-host-loopback shortcut; private backend networking is retained. |
| Reviewer recommends skipping warm source/payload hashing | Rejected. Existing `read_views.py` deliberately rehashes on every warm request, including nonmatching rows; corruption-after-warmup is required coverage. Profiling identifies JSON decode as the leading cost, not proof that hashing must be removed. Performance must be demonstrated with integrity preserved. |
| Spread deadlines could invalidate fixed work | Clarified explicit `_spread` step/visit order and allowances. `realm_evaluation.py` has deadlines both at candidate admission and inside predicate work. Actual traces and results, not counts alone, gate benchmark validity. |
| Nested payloads need explicit GC retention | Already required; retained. `store.py` cleanup explicitly walks `summary_artifacts`; it is not generic recursive GC. Rejected adding arbitrary binary keys to that dict because the snapshot validator requires exactly 2048/4096/8192 keys. A versioned envelope exposes validated nested references to cleanup/backup. |
| Proposed native benchmarks replay recorded backend answers | Rejected from the initial draft. Real native calculations are required; fixed observation derivation is measured separately. |
| Proposed int16 Y with int32 sentinel, numeric layout IDs and arbitrary 15% improvement | Rejected. Exact identifiers, int32 XYZ and explicit presence masks preserve source semantics; complete-path repeatability is the gate. |
| Existing summary dispatch only accepts one current pin | Source inspection confirmed `automation.py` validates against `derivation_pin()`; the final plan explicitly preserves that pin and adds opt-in successor dispatch without changing old roots. |

Remaining execution risks: the fully verified typed path may fail its latency target; full-scope size and Linux setup must fit approved caps; real live rollback must reproduce launch/native identities; no GPU hardware evidence exists. These are explicit acceptance gates, not assumed successes. User approval of this reviewed implementation and conditional idle-service restarts remains required by AGENTS.md.
