# Workstream X implementation

Local branch `seed-search/bedrock-26.70-codex` starts at `4884fa8`. Codex implemented X directly. The user later requested three Antigravity Gemini 4 Hydrogen (High) reviewers. Scratch output is under `/private/tmp/codex-2670`. Every native build and multi-file test command took the shared heavy-job lock. All scan results here are predictions.

## X1 • Distributed launch and merge

Commit `faa266a`.

- Built both packaged extensions and `runs/bedrock-26.70/native-openmp` with 26.70 pins, the shared venv, exported x86_64 ARCHFLAGS and the existing host OpenMP prefix. The compiler warned that the host libomp was built for a newer deployment target. The threaded local scan passed.
- Generated scripts carry a sibling versioned campaign manifest. Each host resolves CHECKOUT, PYTHON, NATIVE_BUILD, OUTPUT, THREADS and BATCH_SIZE. A fresh launch verifies source, ABI, local binaries, runtime and assignment before invoking the scan. Merge requires the launch receipt and exactly one completed copy of every nonempty interval. An existing manifest-bound aggregate accepts repeats from the same source set. Historical unbound 26.52 aggregates retain their original compatibility behavior.
- `python -m pytest -q --noconftest tests/test_shard_campaign.py tests/test_2670_campaign.py tests/test_merge_runs.py` passed 20 tests. The explicit invocation exercises all 12 existing shard cases before C removes the old skip. In normal collection 8 passed and those 12 were skipped. The two-shard boundary at 1,416,783 matched the single run in coverage and the candidate seed, center (−56, −640), score 393 and radial key 830461648. The independent K=1 comparison included the two known hits in [16,520,635, 16,527,340) and a nonempty reserve.
- Built an actual private serial extension with `build_blueprint_batch.py --bedrock-profile 26.70`. Setting NATIVE_BUILD to that folder with THREADS=2 refused before creating the output directory. Manifest profile, ABI, source, checkout, missing assignment and duplicate assignment refusals are covered.
- Integration request for Claude: remove the existing shard-file skip after merging. Remote hosts still need their own comparison.
- C0 comparison used its normalization helper. Six local candidate appearances across single and partitioned runs matched the corresponding C0 records byte for byte after removing runtime fields. Six pairs of repeated intervals had identical receipt texts, range bounds and status, and empty-range digests.

- A separate scratch checkout with the matched 26.52 packaged modules passed `test_generated_campaign_resolves_v2_and_historical_budget`, including the v2 default and CLI dry-run budget.
- Final X1 tests also checked a Python wrapper which dispatched a different executable, a tampered profile in a completed shard and missing/overlapping receipts within an assigned interval. The threaded preflight checks the process loader's actual OpenMP paths against the sidecar. `tests/test_2670_campaign.py` passed all four cases with these checks. After review, the full shard and merge selection passed 21 tests. The packaged-only launch and a print-only merge command also passed.

## X2 • Finalist polish

Commit `7c74706`.

- The standalone script reads the published winners and reserves of a run or the ordered, deduplicated aggregate population up to the persisted selection capacity and the 100-seed limit. It uses the run's resolved policy and the Python exhaustive 8-block evaluator. The output records raw rank, center, score, radial key and source and evaluator identities.
- `python -m pytest -q tests/test_2670_polish.py` passed both original-run and aggregate cases, including unchanged input hashes. A rehearsal script run polished all 29 published seeds and produced the expected two score gains and three radial-only improvements. The 29 raw and polished score, center and radial tuples match the independent archived `/private/tmp/bedrock-codex-review.SXApqrU8/grid8-finalists.json` entry by entry. Repeated the rehearsal under the heavy lock. All 29 ranks, qualifications, centers, scores, radial keys and ranking components matched the first run. SHA-256 checks confirmed unchanged input DB, WAL and JSON files.

## X3 • Frozen evidence

Commit `5bc1845`.

- Replayed the four scorers against their hash-selected raw reports and the archived MC_26_50 and MC_26_60 probe binaries. The verification and separate holdout results, and both paired results, reproduced byte for byte. The paired results retain 161 identical and 7 changed locates, and 264 identical and 12 changed biome/block points.
- The physical fixture changes only six wreck sites' `physically` (absent → inconclusive) and `as_expected` (boolean → null), the wreck `missing_absent` denominator (4/4 → 0/0), new `missing_inconclusive` IDs S1, S3, S5, S6, and new `skipped_tail` metadata for requests 60–63 (zero-based). Compared all other physical-site fields against the plan commit, including 2,080 raw probes, zero probe errors, 57 hits, and the individual hit-block inventories.
- `python -m pytest -q tests/test_2670_evidence.py` passed five cases covering unsampled controls, null biomes, keyed temple occurrences, reordered and truncated replies, duplicate and mismatched report identities, dimensional checks, unknown denominators and model-probe length.

## X4 • Profile guards and web status

Commit `cf5c03a`.

- Real scalar and bulk catalog providers check the active profile before the queue leases work and again before they open the model. Automation checks before dispatching a native extractor or using native enrichment, and direct enrichment checks before staging or publication. Injected providers and replay-only automation remain usable for model-independent checks.
- Count-pilot loader checks the 26.52 host profile, the sidecar profile, the in-directory extension hash and the loaded extension profile. The builder refuses 26.70 before it creates output. Cave labels use the active Overworld biome-table pin. The web status endpoint exposes adapter availability and an available version. Under 26.70 BDS controls are disabled and the API refuses before creating a point request.
- `python -m pytest -q tests/test_2670_guards_rest.py` passed both tests under 26.70. `node web-ui/scripts/test_bds_availability.cjs` passed both availability cases and `node tests/test_telemetry_render.cjs` passed four existing rendering cases.
- A focused 26.52 run in a separate scratch checkout with C0's matched packaged extensions ended with 80 passed, one expected 26.70-only refusal-test skip, and the two C0 checkpoint-profile failures. Their error text exactly matched C0 (pinned OpenMP environment). This run included the legacy successful mocked BDS launch and the guarded catalog providers. Built the private 26.52 count pilot in that scratch checkout and passed all nine native count-pilot tests.
- `npm ci` used local dependencies. `npm run build` passed, `npm run lint` returned success with 25 warnings, and both BDS and telemetry rendering checks passed.
- The focused 26.70 run ended with 51 passed and 23 failed. Two failures match C0's existing checkpoint profile failures. The other 21 came from the new required profile refusals in `tests/catalog/test_native_execution.py` (9), `tests/catalog/test_serial_costs.py` (11), and `tests/catalog/test_automation_runtime.py` (1). Errors were `Catalog refinement is pinned to Bedrock 26.52; this checkout runs the bedrock-26.70 build` or the same wording for catalog enrichment. The independent mocked web test also fails its expected legacy success assertion when the 26.70 endpoint correctly returns unavailable.
- Integration decision: Claude will mark the 22 legacy-provider cases as 26.52-only with explicit catalog or BDS reasons. They continue to run under 26.52, and the separate 26.70 refusal tests remain in the suite. See `/private/tmp/codex-2670/x4.log`, `x4-web-contract.log`, and `x-legacy.log` for exact IDs, tracebacks, and results. The merged release suite remains gated on this work.
- The count-pilot parity tests import the historical binary at collection. A fresh 26.70 baseline checkout already got two collection errors because that sidecar was absent. C should run the experimental count and diversity suites with their built 26.52 dependencies and use `test_2670_guards_rest.py` for the supported 26.70 boundary.

## Antigravity review

The installed MCP coordinator was pinned to the main checkout and the older Flash
model. Verified Hydrogen High at explicit High effort and checked the same shared
account's quota. The job-specific bridge under `/private/tmp/codex-2670/agy-x` takes
bounded source snapshots from the X worktree. It keeps the command allowlist and
Seatbelt, grants no writable project paths, and copies no primary project edits back.

| Assignment | Task |
|---|---|
| X1 launch and merge | `7d3355e9289a` |
| X2 polish and X3 evidence | `5743c3e6bab4` |
| X4 guards and web provider | `44b1262e5065` |

All three model calls returned reviews at `gemini-4-hydrogen-high --effort high`.
The bridge marked their tasks failed because the response omitted a configured
literal marker. Their command wrappers also encountered macOS's nested sandbox
restriction. No worker check result is used as acceptance evidence.

- X1 review found a discarded host build override under 26.52, a null runtime
  pointer edge and missing or malformed merge receipts. Codex corrected them
  and confirmed that configured 26.70 sources cannot fall under the legacy
  manifest exemption. The two packaged builds remain a release prerequisite.
- X2/X3 review identified a false-positive reading for a site with no usable
  probes and a null biome decode. Codex corrected both and added the regression
  case. The archived physical fixture reproduced byte for byte after the fix.
- X4 review identified two additional C-owned tests for integration.
  `test_web_bds_job_owns_exact_candidate_and_never_fabricates` should retain the
  successful mocked legacy path under 26.52 and assert refusal under 26.70.
  `test_runtime_overrides_cannot_be_ignored` should check the specific pin error
  so the 26.70 adapter refusal cannot make the assertion vacuous. Keep both
  test contracts exercised. The extraction-only lifecycle suggestions were
  outside the approved native refinement and automation-enrichment change.

The X5 commit includes independently checked review corrections on X1 and X3
alongside the write-up, preserving five local item commits.

## X5 • Text for RESULTS.md §10 at integration

The two packaged extensions and the private prototype must be built from the campaign
checkout on each machine. Use that machine's interpreter and OpenMP installation. The
OpenMP prefix has `include/omp.h` and the host runtime at `lib/libomp.dylib` on
macOS or `lib/libomp.so` on Linux. Keep one OpenMP runtime in the worker process.
Under the shared iMac heavy-job lock, run from the release checkout:

**macOS**

```sh
export PYTHONPATH=src SEED_SEARCH_BEDROCK_PROFILE=26.70
export PYTHON=/absolute/path/to/venv/bin/python
export SEED_SEARCH_OPENMP_PREFIX=/absolute/host/local/openmp
export ARCHFLAGS="-arch $(uname -m)"
"$PYTHON" native/build.py
"$PYTHON" native/blueprint_build.py
"$PYTHON" scripts/build_blueprint_batch.py --output runs/bedrock-26.70/native-openmp \
  --openmp-prefix "$SEED_SEARCH_OPENMP_PREFIX" --bedrock-profile 26.70
```

**Linux**

```sh
export PYTHONPATH=src SEED_SEARCH_BEDROCK_PROFILE=26.70
export PYTHON=/absolute/path/to/venv/bin/python
export SEED_SEARCH_OPENMP_PREFIX=/absolute/host/local/openmp
unset ARCHFLAGS
export CC=clang
"$PYTHON" native/build.py
"$PYTHON" native/blueprint_build.py
"$PYTHON" scripts/build_blueprint_batch.py --output runs/bedrock-26.70/native-openmp \
  --openmp-prefix "$SEED_SEARCH_OPENMP_PREFIX" --bedrock-profile 26.70
```

**Generate, qualify and run**

Use the release checkout and host-local interpreter. The local two-seed qualification
uses a partition boundary immediately before 1,416,783.

```sh
"$PYTHON" scripts/shard_campaign.py --start-index 1416782 --total-seeds 2 \
  --nodes 2 --chunk-size 1 --threads 2 --generate-scripts --merge-command \
  --scripts-dir runs/qualification/scripts --output-dir 'runs/qualification/shard_{node_id}' \
  --master-output runs/qualification/merged
bash runs/qualification/scripts/run_shard_0.sh
bash runs/qualification/scripts/run_shard_1.sh
"$PYTHON" scripts/merge_runs.py --manifest runs/qualification/scripts/campaign.json \
  --inputs runs/qualification/shard_0/realm.sqlite runs/qualification/shard_1/realm.sqlite \
  --output runs/qualification/merged
```

The expected seed is `-8282482395026432135`, center `[-56,-640]`, raw score
393 and radial key 830461648. Match these fields and exact coverage against
a one-shard run on each host before enrolling it. Compare the final integrated
build with the C0 baseline. The iMac uses a default batch size of 16,384 and
the active 26.70 default is `dynamic2048`. Keep the manifest beside every
script or set `MANIFEST` to its local path. Use `CHECKOUT`, `PYTHON`,
`NATIVE_BUILD`, `OUTPUT`, `THREADS` and `BATCH_SIZE` for host overrides.
Copy the completed databases and their sibling launch receipts to the merge
host. Every 26.70 merge requires a campaign manifest and matching launch receipts,
even when one host scanned the entire campaign. Use a fresh output for a new
campaign or a changed build identity.
Run `"$PYTHON" scripts/polish_finalists.py RUN_OR_AGGREGATE` to write the
exhaustive 8-block `polished.json` for its published population.

## X1–X4 integration summary

1. Generate and launch with a versioned manifest. Validate source, Python ABI, loaded
   native libraries and OpenMP before scan. Validate exact disjoint shard coverage at merge.
2. Publish exhaustive 8-block finalist re-ranking in a separate artifact, preserving the
   raw leaderboard and run database.
3. Validate frozen evidence reports by batch and request. Exclude unknowns from accuracy
   counts and mark zero-hit wreck probes inconclusive.
4. Guard catalog-native and count-pilot entry points and advertise the actual BDS adapter
   state in web telemetry. C owns the remaining test integration and the release rebuild.


## Cross-review follow-up

The launcher removes a newly created empty output directory after a pre-run refusal.
An existing directory or any diagnostics written by the scan are preserved. Polish
refuses a single run when its native pipeline records an error and directs the operator
to resume it first. The build and launch text above explains manifest requirements for
single-host merges. The three cleanup cases, the three polish cases, and the generated
known-hit shard comparison passed in focused runs.
