# Workstream C notes (Claude)

Progress, commits, test results and requests for workstream C of [FIX-PLAN.md](FIX-PLAN.md)
([PLAN-CLAUDE.md](PLAN-CLAUDE.md)). Branch `seed-search/bedrock-26.70`, worktree
`/Users/lucasraicu/Downloads/minecraft-seed-search-26.70`. Local commits only.

## Status

| Item | Status |
|---|---|
| C0 baseline | **done** (2026-12-10 17:27) |
| C1 cave gate | **done, verdict inconclusive** (`9d7110d`); **user decided 2026-12-10: keep the Lush + Dripstone requirement** (no policy change) |
| C2 leaderboard | **done** (`0ef0300`) |
| C3 ceiling | **done** (`7747728`, with C4) |
| C4 OpenMP and rebuild | **done** (`7747728`) |
| C5 core guards | **done** (`e3ee8af`) |
| C6 integration | **done**: X `65e104c` merged (`ff38230`), integration edits and acceptance in the release commit; results in RESULTS.md §11 |

## C0. Baseline

Set: `runs/bedrock-26.70/baseline-2026-12-10/` (ignored by Git). Its `README.md` has the commands and the
comparison rules; `MANIFEST.json` the hashes, versions and rpaths.

- 120-seed digests: 26.70 `132911622e63907aae61aa2bbaadb204cc8f04cb7d10aa9db1d702f3db03bb1c`;
  26.52 `c7a613e693cf10e8a0cd5ff98108e03f9785e6ac2cfed1b485dc3c763990fb9c`, identical from a 26.52 build of
  this branch and from `main`.
- 20M rehearsal (26.70): 300.81 s, 29 candidates, 1,221 complete ranges; same candidates as the earlier
  rehearsal once timing fields are removed.
- 1M window [1M, 2M): 14.41 s, 3 candidates.
- Suites (count-pilot modules ignored, as in the archived baselines):

  | Profile | Failed | Passed | Skipped |
  |---|---|---|---|
  | 26.52 build of this branch | 31 | 2,415 | 6 |
  | 26.70 | 31 | 2,247 | 174 |

  Same 31 failure IDs in both (`results/suite-*.ids.json`); totals equal the archived ones.
- **Comparison rule:** store digest v2 hashes raw seed rows including timing fields, so digests of ranges
  holding candidates differ between identical runs. Compare receipts, range bounds and status, empty-range
  digests and records without `native_batch.METRICS` (`results/../scripts/summarize_run.py`).

## Requests for files owned by nobody or by workstream X

- **`src/seed_search/realm/reserve.py` (read-only for both):** `resume_policy` and
  `compatible_resume_identity` open the checkpoint with `sqlite3 …?mode=ro`. That leaves `realm.sqlite-wal`
  and `realm.sqlite-shm` files behind, so a refused resume would not leave the folder byte-identical. C5
  avoids calling them before validation (it derives the same answer from an immutable read; the legacy
  identity translation is skipped unless the `Prototype` AST matches its pin, which it already does not at
  `4884fa8`). Suggested follow-up at integration: open with `?mode=ro&immutable=1` when no `-wal` exists, as
  `store.inspect_checkpoint` does.
  Codex confirmed it in the cross-review of `9d7110d`: called directly, `resume_policy` creates `-wal` and
  `-shm` on a clean checkpoint. No launch path calls it now. The fix needs a decision from the user, since
  the file belongs to neither workstream. The fix could use `store._read_checkpoint_meta`, or the private
  WAL snapshot `inspect_checkpoint` now uses for checkpoints with a live WAL.

## Review of workstream X (C6 step 1; `261022d`, read-only)

Reviewed `git diff 4884fa8 261022d` in the X worktree without running or writing anything there: campaign
manifest and launcher, shard scripts, merge checks, finalist polish, catalog/count-pilot/web guards, cave
label, the evidence scripts and the new tests. **No blocking findings.**

Checked against workstream C:
- Generated shard commands put `--profile` after `scan`; C5 reads both positions (before C5 the global position
  was the broken one). The frozen campaign config passed with `--config` is v3 dynamic2048 with the 2048/1024
  deployment, so the C5 policy guard accepts it.
- `polish.population` reads `top50.json`, `reserves.json` and the selection file; C2 still writes all three
  (forced final publish), and `Top50Tracker.observe`/`top_records` keep their API.
- The launcher's threaded preflight requires exactly one loaded OpenMP runtime equal to the build identity's;
  after C4 all three modules load the worktree's own copy, so the set has one element.
- C2 and C5 change `native_batch.py` and so the record adapter hash: campaign manifests and shard runs must be
  made from the integrated release checkout (fresh outputs), which the X notes already require.
- The X cave label (`caves.py`) is unchanged under 26.52 ("MC_26_50 predictor for target Bedrock 26.52").

Integration items (C side, at C6):
1. 22 tests fail under 26.70 on the X branch alone because of X's correct refusals: 21 catalog tests
   (`tests/catalog/test_native_execution.py` 9, `test_serial_costs.py` 11, `test_automation_runtime.py` 1) and
   one mocked web test that expects a legacy BDS success. Plan: list them in `tests/conftest.py` `LEGACY_ONLY`
   with the catalog/BDS reasons (they run unchanged under 26.52, as the 170 existing entries do), while
   `test_2670_guards_rest.py` keeps the 26.70 refusal assertions. Codex suggested a 26.52 subprocess harness
   instead; the skip list is the existing pattern and needs no 26.52 build inside a 26.70 run.
2. Remove `tests/test_shard_campaign.py` from the 26.70 skip list (planned).
3. RESULTS.md §10: use X's text, with the iMac's OpenMP prefix set to `runs/bedrock-26.70/openmp/install`.

Non-blocking suggestions for X (no change needed before the merge):
- `campaign_manifest.launch` creates the output folder and launch receipt before the scan validates; a refused
  scan removes the receipt but leaves an empty folder. C5 itself writes nothing before validation.
- `polish.population` trusts the published JSON of a single run. If a run's final publish failed (C2 records the
  error in `native_pipeline` and the next resume repairs it), polish could read a stale board; refusing when
  `native_pipeline.error` is set would close that.
- `merge_runs` requires a manifest for every non-26.52 merge, including runs that were never sharded; worth one
  sentence in §10.

Follow-up: Codex addressed all three suggestions in `65e104c` (launch removes an output folder it created if it
stays empty; polish refuses a run whose `native_pipeline` records an error; §10 notes state the manifest
requirement). Reviewed read-only: correct. **Merge head for C6: `65e104c`.**

## User decisions (2026-12-10)

The user answered "yes to all 3":
1. **C1:** keep the Lush + Dripstone requirement unchanged.
2. **X's 22 failing legacy-provider tests:** add them to the 26.52-only skip list in `tests/conftest.py` at C6, as with
   C5's 39.
3. **`reserve.py`:** the user authorized Claude to change it at C6 so its read-only opens leave no `-wal` or
   `-shm` files. It reuses the store's read-only reader.

## Codex cross-review of `9d7110d` and fixes

Codex reviewed `9d7110d` read-only and recommended holding the merge. All four findings were real; the
fixes are in a separate commit on top.

| # | Finding | Fix |
|---|---|---|
| 1 | `resume` ignored an explicit `--profile` (either position), an unknown profile, or a missing `--config`, and changed run files | `cli.main`: every generation command with `--run` first reads the checkpoint read-only (`inspect_checkpoint`), compares an explicit configuration with it, runs the version guard, and only then opens `RealmStore` (never for resume). Inspection commands (`status`, `results`, `calibration`, `rescore`) keep reading the live checkpoint directly, so a running scan's status is unaffected |
| 2 | The Python scan API under 26.70 accepted a v3 configuration pinned to 26.52 | `require_supported_policy` also runs `validate_config` under 26.70 (no-op under 26.52, so the 26.52 contract is unchanged) |
| 3a | A refused `terrain` migrated an older old-policy checkpoint first | same change as 1: the guard runs before `RealmStore` |
| 3b | A resume with conflicting stored range bounds rewrote `compatibility.json` and created the lock file before refusing | new `store.require_resume_range`, checked in the locked preflight of both the Python and native runners; the Python batch size is validated before the lock |
| 4 | `inspect_checkpoint` recreated a missing `-shm` for a checkpoint with a live WAL | a checkpoint with a WAL is read from a private copy (APFS clone where possible) of the database and WAL; refusal is byte-identical. `reserve.py` part: see Requests |

New tests in `tests/test_2670_guards_core.py` (13): explicit profile and config on resume (4 cases) and a
matching profile accepted; pinned configuration through the Python and native API; three refused commands on
a pre-migration old-policy checkpoint; conflicting range through the CLI and the Python API; live-WAL
checkpoint read from the WAL and left unchanged; plus `status` on a checkpoint whose writer is live. The 11
refusal tests fail on `9d7110d` and pass with the fixes; the module passes 84/84 under 26.70.

### Codex recheck of `da301c5`

Codex confirmed all four original findings are fixed. It reran the guard module independently (84 passed) and
confirmed that both suites and digests match C0. One more refusal wrote before refusing: `terrain` and
`verify-terrain` on a v3 checkpoint that is missing an older table opened `RealmStore` and migrated it before the
"not applicable" refusal. Fix: that check depends only on `screening_revision`, so it now runs right after the
version guard, before the writable open. There are 3 new tests on a pre-migration v3 checkpoint; they fail on
`da301c5` and pass with the fix. The guard module passes 87/87.

Codex also reproduced a stale read: a writer that checkpoints between the database copy and the WAL copy. It
called this a robustness follow-up, because the locked scan preflight rechecks admission. Planned for C6, together
with the authorized `reserve.py` change: `store.read_checkpoint_meta` compares the database file's mtime and size
before and after the copies and retries up to 5 times. A WAL that disappears in the meantime falls back to the
immutable read. `reserve.py` reuses `read_checkpoint_meta`.

### Codex review of the C6 integration diff

No blocking findings. Codex ran 90 core guard tests, 2 provider guard tests and 12 shard tests. It also
reproduced a WAL disappearing between the copies and confirmed that the fallback returns the latest committed
value without leaving side files. Its three RESULTS.md wording fixes were applied.

Optional follow-up, not done: keep `tests/catalog/test_automation_runtime.py::test_idle_reclamation_receipt_prevents_repeated_work`
active under 26.70 by injecting a fail-if-called extractor into its second call; Codex verified that version
in scratch. The file is owned by neither workstream, so it needs the user's approval.

### C6 acceptance: three more X refusals and two follow-ups for X

The merged 26.70 suite had 34 failures: the 31 baseline failures plus 3 intended X refusals that were not in X's list
of 22. All 3 tests merge without a campaign manifest or build the count pilot:
`test_framework_fixes::test_merge_rejects_wrapped_strided_coverage`,
`test_remaining_audit_fixes::test_merge_v2_summary_uses_score_before_deficits` and
`test_count_pilot_build::test_fresh_count_pilot_build_preserves_positive_mineshaft_caps`. With the user's approval
(2026-12-10) they are on the 26.52-only list. The count-pilot refusal is already tested in
`test_2670_guards_rest.py`. The merge refusal was not tested under 26.70, so
`test_merging_2670_runs_without_a_campaign_manifest_is_refused` was added (guard module 91/91).

Follow-ups for `scripts/merge_runs.py` (X-owned), neither blocking:
1. It creates the destination's parent folder before a refusal such as "A campaign manifest is required", leaving
   an empty folder.
2. It reads each source with `sqlite3 …?mode=ro` inside `BEGIN`, which leaves `realm.sqlite-wal` and
   `realm.sqlite-shm` beside a cleanly closed source. Contents are unchanged. `store.read_checkpoint_meta` shows the
   immutable read for a clean source.

## Rule slips

- 2026-12-10 ~17:31: a `pytest -k` filter in the scratch copy also selected
  `test_2670_cutoff.py::test_compiled_bound_equals_the_derived_bound`, whose fixture compiled a private native
  module (serial, into a pytest temp folder, about 2 min) without the heavy-job lock. No shared file was touched.
  Tests are now selected by exact node ID; native builds run only under the lock.

## Commits

| Commit | Item | Tests before commit |
|---|---|---|
| `0ef0300` | C2 change-driven leaderboard publishing, rescore rebuild | affected files: 26.70 113 passed / 4 skipped; 26.52 114 / 3 |
| `7747728` | C3 profile ceiling (625 / 600) + C4 own OpenMP and rebuild | 26.70 138 passed / 1 skipped; 26.52 60 / 4; C4 fresh-process check passed |
| `e3ee8af` | C5 core version guards | 26.52 full suite: same 31 failures as C0; 26.70: 31 baseline + 39 intended preset refusals (now on the 26.52-only list in `tests/conftest.py`), targeted rerun 236 passed / 42 skipped |
| `9d7110d` | C1 cave gate script and fixtures | analysis only |
| `da301c5` | C5 review fixes (Codex cross-review of `9d7110d`) | guard module 84/84 (26.70); full suites 26.70 31/2,311/212 and 26.52 31/2,479/44, failure IDs and messages identical to C0; digests unchanged |
| `93d7faf` | Terrain refusal before the writable open (Codex recheck of `da301c5`) | guard module 87/87 (26.70); the 27 test files that drive terrain commands: 26.70 446 passed / 38 skipped, 26.52 444 / 40, no failures |

Digests after C2–C5: 26.70 `132911…` and 26.52 `c7a613…`, both unchanged from C0.
