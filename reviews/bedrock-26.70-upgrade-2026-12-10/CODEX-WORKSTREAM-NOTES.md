# Workstream X implementation

Local branch `seed-search/bedrock-26.70-codex` starts at `4884fa8`. Codex implemented X directly. Scratch output is under `/private/tmp/codex-2670`. Every native build and multi-file test command took the shared heavy-job lock. All scan results here are predictions.

## X1 • Distributed launch and merge

- Built both packaged extensions and `runs/bedrock-26.70/native-openmp` with 26.70 pins, the shared venv, exported x86_64 ARCHFLAGS and the existing host OpenMP prefix. The compiler warned that the host libomp was built for a newer deployment target. The threaded local scan passed.
- Generated scripts carry a sibling versioned campaign manifest. Each host resolves CHECKOUT, PYTHON, NATIVE_BUILD, OUTPUT, THREADS and BATCH_SIZE. A fresh launch verifies source, ABI, local binaries, runtime and assignment before invoking the scan. Merge requires the launch receipt and exactly one completed copy of every nonempty interval. An existing manifest-bound aggregate accepts repeats from the same source set. Historical unbound 26.52 aggregates retain their original compatibility behavior.
- `python -m pytest -q --noconftest tests/test_shard_campaign.py tests/test_2670_campaign.py tests/test_merge_runs.py` passed 20 tests. The explicit invocation exercises all 12 existing shard cases before C removes the old skip. In normal collection 8 passed and those 12 were skipped. The two-shard boundary at 1,416,783 matched the single run in coverage and the candidate seed, center (−56, −640), score 393 and radial key 830461648. The independent K=1 comparison included the two known hits in [16,520,635, 16,527,340) and a nonempty reserve.
- Built an actual private serial extension with `build_blueprint_batch.py --bedrock-profile 26.70`. Setting NATIVE_BUILD to that folder with THREADS=2 refused before creating the output directory. Manifest profile, ABI, source, checkout, missing assignment and duplicate assignment refusals are covered.
- Integration request for Claude: remove the existing shard-file skip after merging. Remote hosts still need their own comparison.

- Final X1 tests also checked a Python wrapper which dispatched a different executable, a tampered profile in a completed shard and missing/overlapping receipts within an assigned interval. The threaded preflight checks the process loader's actual OpenMP paths against the sidecar. `tests/test_2670_campaign.py` passed all four cases with these checks.

## X2 • Finalist polish

- The standalone script reads the published winners and reserves of a run or the ordered, deduplicated aggregate population up to the persisted selection capacity and the 100-seed limit. It uses the run's resolved policy and the Python exhaustive 8-block evaluator. The output records raw rank, center, score, radial key and source and evaluator identities.
- `python -m pytest -q tests/test_2670_polish.py` passed both original-run and aggregate cases, including unchanged input hashes. A rehearsal script run polished all 29 published seeds and produced the expected two score gains and three radial-only improvements. A repeat with raw-file hashing is queued under the heavy lock.

## X3 • Frozen evidence

- Replayed the four scorers against their hash-selected raw reports and the archived MC_26_50 and MC_26_60 probe binaries. The verification result and both paired results reproduced byte for byte. The paired results retain 161 identical and 7 changed locates, and 264 identical and 12 changed biome/block points.
- The physical fixture changes only six wreck sites' `physically` (absent → inconclusive) and `as_expected` (boolean → null), the wreck `missing_absent` denominator (4/4 → 0/0), new `missing_inconclusive` IDs S1, S3, S5, S6, and new `skipped_tail` metadata for requests 60–63 (zero-based). Compared all other physical-site fields against the plan commit, including 2,080 raw probes, zero probe errors, 57 hits, and the individual hit-block inventories.
- `python -m pytest -q tests/test_2670_evidence.py` passed four cases covering keyed temple occurrences, reordered and truncated replies, duplicate and mismatched report identities, dimensional checks, unknown denominators and model-probe length.
