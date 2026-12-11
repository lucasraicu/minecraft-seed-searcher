The user approves track C of the Mansion plan. Implement the Pale Garden Mansion rule and the Mansion-side
speed-ups, then merge Codex's track X and run one final acceptance. Codex does track X in parallel in its own
worktree.

## Read first

1. `reviews/bedrock-26.70-mansion-2026-12-10/PLAN.md`: the whole plan. Your part is M0, M1, M2, M3c, M3d, the
   merge and M4.
2. `reviews/bedrock-26.70-upgrade-2026-12-10/RESULTS.md` §10 (build and run) and §11 (the C6 acceptance this
   work is measured against).

## Where you work

- Worktree `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70`, branch `seed-search/bedrock-26.70`, on
  top of the release `a7b632f`.
- One local commit per step: M1, M2 (the baseline record), M3c, M3d, the merge of track X (`--no-ff`), and the
  M4 release commit.
- **Files you own:**
  - `native/blueprint_dynamic.inc`: the Mansion predicate, the first filter and the audit. The Stronghold
    call is Codex's.
  - `native/blueprint_batch.inc`;
  - `src/seed_search/realm/config.py`, `src/seed_search/realm/blueprint.py`,
    `src/seed_search/realm/native_records.py`;
  - tests: new `tests/test_2670_mansion_*.py`, plus the existing tests the rule changes;
  - `MASTER_SEED_BLUEPRINT.md` (the Mansion row), and `RESULTS.md` §2, §9 and a new §12;
  - your notes, `reviews/bedrock-26.70-mansion-2026-12-10/NOTES-CLAUDE.md`;
  - run output under `runs/bedrock-26.70/mansion-track-c/`.
- **Codex's files:**
  - the vendored cubiomes files (`noise.c`, `biomenoise.c`, `finders.c`);
  - the Stronghold call;
  - the publish interval in `native_batch.py`;
  - `tests/test_2670_speedup_*.py`.

  These reach you only through the merge.

## Steps and stop points

1. **M0, the proofs.**
   - Run the leaf scan, the nearest-leaf argument and the 1M-seed empirical check. Write all three to
     `NOTES-CLAUDE.md` so Codex can check the leaf scan.
   - **Stop point:** if any of the three fails, widen or drop the temperature/humidity pre-filter, exactly as
     the evidence shows. Tell the user before going on.
2. **M1, the rule.**
   - Add `structures.mansion_rule`, the `nb_mansion_counts` predicate in all 9 places, the pre-filter at the
     chunk-centre quart, the Python reference and record changes, the score ceiling re-derivation, the docs,
     and the new tests in PLAN.md.
   - Run 26.52's targeted tests to show it is unchanged.
   - Commit, then ask Codex to review the commit.
3. **M2, the new baseline.**
   - Run, in one hold of the heavy lock: the 20M rehearsal, the 1M window `[1M, 2M)` and the 26.70 120-seed
     digest under the new rule.
   - Also run 4 control runs of `[0, 5M)` on the M2 build. These are the reference for M3's paired runs.
   - Report against `a7b632f`: candidates gained and lost, every old candidate's score and centre, and the
     Mansions per candidate that are Pale Garden or hillside Dark Forest.
   - **Stop point:** any old candidate that drops out or loses score is explained to the user before M3.
4. **M3c and M3d.**
   - After each step, run the targeted tests and the 1M window, which must be identical to M2.
   - Then run one combined set: 4 alternating paired 5M runs against the M2 build. Each candidate run must be
     identical to its paired control in every field except timing metrics. Report the median gain and the
     spread.
   - Adopt the set if the median gain is larger than the spread.
   - Commit each step, then ask Codex to review.
5. **Merge track X** after Codex reports done and you have reviewed its branch read-only.
   - `git merge --no-ff seed-search/bedrock-26.70-speedup`.
   - Any conflict stops for review; the expected one is the `blueprint_dynamic.inc` Stronghold hunk.
6. **M4, one final build and acceptance**, exactly as PLAN.md lists:
   - **Build:** one build of the merged tree.
   - **Consistency:** the parity tests, plus a grep showing no `dark_id` Mansion test remains outside the
     old-rule branch.
   - **Total speed:** 3 alternating paired 20M runs against `a7b632f`. Report seeds per second, candidates
     per hour and the breakdown.
   - **Digests:** 26.52 equal to `main`; 26.70 equal to M2's.
   - **Rehearsal:** the 20M rehearsal identical to M2.
   - **OpenMP:** the 1-thread and 8-thread check.
   - **Shard:** the two-seed shard qualification.
   - **Polish:** runs over all candidates.
   - **Full suites:** both, run at the same time in separate copies. Rerun any failure alone before it counts.
7. **Write up and report.** Write `RESULTS.md` §12, update `CODEX_HANDOFF.md` (uncommitted, per AGENTS.md) and
   the memory file, then report to the user.

**Any exactness mismatch stops the step.** Don't rerun to get a match. Report the differing fields.

## Budget allowance

| Resource | Allowance |
|---|---|
| Wall time | Target about 5 h. Allowed up to 7 h. Before you exceed it, stop, commit what is verified, and report. |
| Heavy lock | Each hold at most 45 min, except M4, which may hold it up to 90 min. Release between holds so Codex can run. Wait for the lock with a background job, never a foreground sleep. |
| Approved runs | **M0:** one 1M-seed empirical check. **M2:** one 20M rehearsal, one window, one 26.70 digest, 4 control runs of 5M. **M3:** one window per step; one combined set of 4 paired 5M runs; if it disappoints, up to 2 more paired 5M sets, one per step. **M4:** the full list in PLAN.md, including 3 paired 20M runs and both full suites once. Targeted test files at every step. |
| Retries | One rerun of a run that failed for an infrastructure reason (crash, disk, lock). Never rerun to clear a result mismatch. A suite failure is rerun alone once, to rule out load. |
| Threads | Inside the lock, the default thread count. Outside it, at most 8 threads and under 2 minutes. |
| Disk | New output under `runs/bedrock-26.70/mansion-track-c/`, at most 15 GB. About 211 GB is free now. Don't delete anything that isn't yours. |
| Helpers | No subagents and no Gemini workers. |
| BDS worlds | None, unless the user separately approves the 4-world real-world Mansion check in PLAN.md. If approved, use exactly 4 worlds with frozen queries, and stop at 4. |

## Rules

- Never write into Codex's worktree (`/Users/lucasraicu/Downloads/minecraft-seed-search-26.70-codex`), `main`
  (`/Users/lucasraicu/Downloads/minecraft-seed-searcher`) or the Central Town repository.
- **Git:**
  - local commits only;
  - never push, rebase, reset, stash or clean;
  - the only merge is track X's, at step 5;
  - don't commit `CODEX_HANDOFF.md`.
- **Heavy jobs:**
  - Heavy means builds, multi-file test runs, scans over 100k seeds, more than 8 threads, or over 2 minutes.
  - Run them only while holding `/Users/lucasraicu/Downloads/.seed-search-2670-heavy.lock`:
    `mkdir`, write `C <date> <job>` to `owner`, run, then `rm -rf`.
  - Release the lock even on failure. Never remove Codex's lock.
- **Environment:**
  - `PYTHONPATH=src`, `SEED_SEARCH_BEDROCK_PROFILE=26.70` (26.52 where a check says so) and
    `/Users/lucasraicu/Downloads/minecraft-seed-searcher/.venv/bin/python`.
  - pytest always imports this worktree's own `src` (`pythonpath` in pyproject). To test old code, swap files
    temporarily and restore them.
  - The 26.52 checks run from a git checkout.
- **26.52 does not change:**
  - its 120-seed digest `c7a613e693cf10e8a0cd5ff98108e03f9785e6ac2cfed1b485dc3c763990fb9c`;
  - the same 31 failure IDs and messages as `main`.
- **Tests:** don't weaken or skip tests. Show the user any new failure with its output.
