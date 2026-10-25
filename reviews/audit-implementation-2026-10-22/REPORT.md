# Audit implementation delivery — 2026-10-22

P1–P3 and P4 preparation are complete in the working tree based on `a5374ea3d2a2b21729fc9adbd7309dad8c761ee1`. P5 completed its bounded measurement and follow-up-design branch. No system-wide speed target was achieved. The NumPy candidate was rejected and removed from the repository; its experiment sources and receipts remain in the external evidence directory. Changes are uncommitted.

Scope and acceptance come from the approved [implementation plan](/Users/lucasraicu/Downloads/minecraft-audit-a5374ea-20261022/IMPLEMENTATION_PLAN.md). P6 public deployment, P7 GPU implementation and P8 fleet/database migration remain excluded. Live SQLite adoption was preparation-only.

| Delivery / finding | Implemented result | Evidence |
|---|---|---|
| P1 / M1 | Seven vendor final hashes reconciled to Git and the retained source freeze; historical patch stages preserved. No vendor C/H changes. | [Provenance](PROVENANCE.md), `vendor/backend.json` |
| P1 / M3 | Restored exact 108-observation/116-metadata fixtures with manifest verification, retained eight disjoint controls, tracked sweep YAML, corrected fixed recovery golden. | `fixtures/bedrock-26.52/spawn-reference/`, `tests/fixtures/sweep.yaml`, [golden components](GOLDEN_SCORE.json) |
| P1 / M4 | Build-directory-only contract staging and managed `importlib.resources` lifetime; installed wheel and sdist-wheel load all contracts with unchanged identities. | `setup.py`, `MANIFEST.in`, `catalog/registry.py`, `tests/test_installed_contracts.py`; [package receipt](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/PACKAGE_VERIFICATION.json) |
| P2 / M2 | Missing legacy metadata preserves primary pagination and empty reserve; malformed modern policy or missing required reserve table produces HTTP 503. | `web/server.py`, `tests/test_web_server_hardening.py` |
| P2 / M5 | Zero is authoritative for score/radial/origin selection; selected booleans rejected, existing `int()` compatibility retained. SQL persistence now preserves zero too. | `realm/top_tracker.py`, `tests/test_personal_reserve.py` |
| P2 / L2 | Documented 13 mandatory floors, optional Jungle Temple, current score weights, Top-50 retention of 100 and explicit private native launch. | `README.md`, `MASTER_SEED_BLUEPRINT.md`, `realm/native_batch.py` display text |
| P3 / L1 | Warm matching projections reuse request-local verified bytes, removing the second read/hash; nonmatching artifacts still verified. | `catalog/artifacts.py`, `read_views.py`, `store.py`, `tests/catalog/test_guarded_read_views.py` |
| P4 / H1 | Fixed SQLite 3.54.1 isolated runtime and recovery/rollback preparation verified. Live runtime remains unchanged. | [Runbook](SQLITE_PREPARATION.md), [recovery receipt](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/p4-isolated/p4_verification_receipt.json) |
| P5 | Serving/derivation measurements, experimental qualification and explicit rejection; larger changes specified below. | Performance receipts below |
| H2 / P6–P8 | Deferred; public-serving boundary, GPU and fleet/database work were not implemented. | Original plan gates remain in force |

The fixed golden is 377: `95 + 70 + 125 + 37 + 25 + 25`, plus zero Nether/treasure components, for seed `-3336796033057908633` at `[-624,-784]`. Fresh scalar components and existing native/SQL/resume comparisons support this expectation. Historical provenance for the old 336 breakdown is unavailable; no exact causal explanation for its 41-point difference is claimed.

Tracker input remains root-first and the SQL writer remains anchor-first where those formats originally differed. The fix preserves each precedence while replacing truthiness with first-not-None selection. P3's private handoff trusts bytes verified earlier in the same request; public `get_json` still verifies every read. It is not an API for accepting caller-supplied verified data. Decompression, JSON, schema and identity checks remain.

Verification

Both native builds exited zero. The broad Python run reported **870 passed, 9 failed, 1 skipped and 15 subtests**, taking 384.44 seconds. All nine failures were child imports missing the disposable checkout from the isolated venv. Adding its source paths to `.pth`, without application/test changes, made all three affected modules pass: **30 passed in 15.36 seconds**, including every failed case. This is combined verification, not a single all-green 879-test invocation. An existing fork warning remains.

The final zero-persistence regression set passed **45 tests in 54.41 seconds** in the disposable checkout under the fixed runtime. Its red reproduction persisted SQL score 10 when the authoritative score was 0. The guarded-read set passed 10 tests, including the two-world/164-row single-read case, nonmatching verification and concurrent isolation. The web set passed 15 tests. Exact commands and outcomes are in [acceptance](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/FIRST_BATCH_ACCEPTANCE.json), [corrected modules](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/environment-correction.log) and [final regression log](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/final-zero-clean-export.log).

All 15 side-check commands passed: 12 Node scripts, frontend build, 75 **CPU** GPU-contract vectors/malformed-frame checks, and the variant archive's 137 members/48 static checks. See [side checks](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/SIDE_CHECKS.json). OpenMP determinism was skipped on the serial build.

Direct and sdist-derived wheels were installed outside source checkouts: all 15 contract byte hashes, registry revisions, v2/v3 policy identities and CLI imports/help matched. The final rebuilt sdist also contains the exact YAML fixture and 15 contract JSON files: [receipt](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/FINAL_SDIST_VERIFICATION.json).

SQLite preparation verified identical parent/subprocess/spawn-pool source IDs, overlapping writers/checkpoints over 200 rows, crash recovery retaining 50 committed rows and rolling back uncommitted work, backup/restore integrity, and an old-3.50.4 restored-backup read with identical logical hashes. Application recovery suites and the final regression set used the isolated fixed environment. This adapter is macOS/Python-3.13-specific; it is not a Linux deployment binary.

Measured performance

Three counterbalanced pairs used a copied 222-world catalog, fixed runtime and one query process, with full ordered rows, witnesses, pending/unknown semantics, cursor traversal and products compared. These are warm-filesystem measurements with controlled process caches, not cold-disk results.

| Query | a5374ea → P3 service median, seconds | Current → experimental NumPy warm median, seconds |
|---|---:|---:|
| Origin | 2.396 → 2.589 | 2.439 → 1.486 |
| Broad recommended | 5.194 → 5.485 | 5.445 → 4.601 |
| Mixed variants | 0.524 → 0.488 | 0.550 → 0.403 |
| Biome OR | 5.054 → 5.154 | 5.174 → 3.419 |
| Selective | 0.218 → 0.240 | 0.225 → 0.223 |

P3 establishes the eliminated read/hash, not a broad latency improvement. Both baseline and P3 returned four HTTP 503 timeouts out of six concurrent benchmark requests at the unchanged ten-second limit. This one-process benchmark does not establish live worker-pool timeout rates. The initial failed HTTP attempt plus completed retry consumed 460.12 seconds of the 600-second experiment allowance. [Serving receipt](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/p5/SERVING_MEASURED.json).

JSON decoding consumed 3.623 of 8.432 profiled seconds, justifying one NumPy experiment. Qualification covered 492 source projection rows across sides/modes, rank/unknown/witness semantics, zero/None/count-200000/negative-coordinate cases, corruption and concurrency. Three service pairs matched exactly. Only two of three candidate HTTP trials completed before the cumulative 600-second cap; both completed trials preserved full results. The initial wrong-side prebuild attempt consumed 119.27 seconds of that allowance.

NumPy preparation took **38.5–40.2 seconds**, excluded from warm timings, and produced 201,050,318 bytes of derived disk data. Preparation cannot fit the current startup/query bounds, and trusted derived hashes were only retained in memory. **Not adopted.** No production import, dependency or storage format was added. [Qualification](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/p5/NUMPY_QUALIFICATION.json), [measurements](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/p5/NUMPY_MEASURED.json), [archived experiment source](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/experiment-sources/p5_mmap_prototype.py).

Fixed-observation derivation preserved all 246 rows/digests and protocol-2 checkpoint roundtrips over three pairs. Summary medians were 2.4954→2.4815 seconds; checkpoint 0.05782→0.06244 seconds. Duplicate validation cost 1.45 of 5.12 profiled seconds. No extraction speedup is claimed. [Receipt](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/p5/derivation-v2/benchmark_receipt.json).

Six known-world record replays completed in 25.664–27.151 seconds, median 26.089. Base native facts matched exactly: 102,515 Overworld/400 Nether points, 3,200 extension points and 246 summary rows. Realm 8192 candidates varied from 530 to 552 under the existing wall budget. These full-record times are diagnostic, not a fixed-work before/after comparison. [Work assessment](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/p5/record-replays/RECORD_WORK_ASSESSMENT.json).

Next deliveries — design only

1. **Durable typed projections:** define a versioned derived artifact alongside the existing CAS projection, publish it offline and bind its source digest, format, exact integer types and payload digest in immutable generations. Add restart verification, atomic publication, missing/corrupt-artifact rebuild, retention/GC and rollback coverage. Serving must stay within existing startup/query/RSS/disk limits without hidden prebuild work. Keep SQLite as control plane. Owner: serving/storage; medium complexity. Review lifecycle changes before implementation.
2. **Fixed-work Realm replay:** add a benchmark-only versioned manifest of candidate IDs, ordered evaluation points and completion dispositions. Prove identical actual work before comparing optimization timings; preserve production wall budgets and unknown/budgeted semantics. Owner: extraction/benchmark; small-to-medium complexity. This is prerequisite to full-record speed claims.
3. **Versioned summary optimization:** after fixed-work profiling, introduce a new source-bound summary implementation only if duplicate validation remains material. Preserve both existing summary modules and identities; write to new private roots. Require exact rows/digests, checkpoint/resume and recovery parity. Owner: extraction; medium complexity.

For each candidate, require three complete counterbalanced service/HTTP pairs, explicit cold/restart and warm costs, and bounded recovery checks. A cap hit remains partial evidence. No new database engine or GPU port follows from these measurements.

Gemini High supplied scoped implementations, proposed benchmark code and independent reviews. Codex corrected guessed APIs/provenance IDs, rejected the unsupported full-record determinism claim and independently ran verification. Final source reviews `99eb63686710` and `191970a0b0d8` exited zero with no accepted blocker; the report draft `1c0d5dfe26bc` required factual/link corrections before integration. Timed-out or denied attempts were not counted as successful checks. No quota/authentication pause occurred.

[Preservation receipt](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/PRESERVATION.json): all 2,372 baseline files remain; 49 protected native/vendor/identity files are unchanged. Existing service PIDs remain present. No live restart/adoption, new seed campaign, fresh BDS run, GPU execution, commit or push occurred. Linux/V100, OpenMP-enabled determinism and interactive browser coverage remain untested.

Final acceptance index: [requirement matrix](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/COMPLETION_MATRIX.json), [file/evidence hashes](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/DELIVERY_MANIFEST.json), [review terminal states](/Users/lucasraicu/Downloads/minecraft-implementation-a5374ea-20261022/FINAL_REVIEW_STATUS.json).
