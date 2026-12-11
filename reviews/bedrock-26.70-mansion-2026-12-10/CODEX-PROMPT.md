The user approves track X of the Mansion plan. Implement the four speed-ups that don't depend on the Mansion rule,
working in parallel with Claude, who is doing track C (the Pale Garden Mansion rule and the Mansion-side
speed-ups) in the original 26.70 worktree.

## Read first

1. `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70/reviews/bedrock-26.70-mansion-2026-12-10/PLAN.md`:
   the whole plan. Your part is track X, M3a, M3b, M3e and M3f. Read the "Each step" rules under M3.
2. Your own step-0 profile, `runs/bedrock-26.70/speedup-profile/`, and the preserved Stronghold patch,
   `runs/bedrock-26.70/speedup-acceptance/candidate.patch`, both in your worktree.

## Before you start

Your speed trial is done and committed: `9470c4a` ("Document 26.70 filter speed trial and publish stalls",
RESULTS.md §12). Track X continues on the same branch from there. Don't redo any of it.

Your trial's 5% threshold no longer applies. Under this plan, M3f is adopted: its native time fell 2.9–3.8% in
every pair. The adoption rule is below.

## Where you work

- Worktree `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70-codex`, branch
  `seed-search/bedrock-26.70-speedup`, built on the release `a7b632f`.
- One local commit per step, M3a, M3b, M3e, M3f, plus a notes commit at the end.
- **Files you own:**
  - `vendor/cubiomes-bedrock/noise.c`, `vendor/cubiomes-bedrock/biomenoise.c`, `vendor/cubiomes-bedrock/finders.c`;
  - in `native/blueprint_dynamic.inc`, only the Stronghold call (`nb_dynamic_discovery`) for M3f. Claude
    edits the Mansion predicate, the first filter and the audit in the same file. Keep your hunk small.
  - in `src/seed_search/realm/native_batch.py`, only the publish interval for M3e. This is Claude's C2 code,
    so Claude reviews it.
  - new test files `tests/test_2670_speedup_*.py`;
  - your notes file, `reviews/bedrock-26.70-mansion-2026-12-10/CODEX-TRACK-X-NOTES.md`, in your worktree;
  - your own track X results go in your notes file, not RESULTS.md; Claude writes §13 at the end;
  - run output under `runs/bedrock-26.70/mansion-track-x/`.
- Need a change anywhere else? Write it in your notes file as a request to Claude and move on.

## The steps

| Step | Change | Required proof |
|---|---|---|
| M3a | Shift noise: 2 scalar calls instead of `sampleDoublePerlin_4x`, wherever the last two results are unused (`biomenoise.c:1219-1226` and the other places). Find every caller first. | List every call site you changed and why its last two results were unused. |
| M3b | `areBiomesViable` sample order: corners, centre, edge midpoints, stride 4, stride 2, the rest. Errors still return "not viable". | Test: the new order gives the same answer as the old one on a fixed sample of Mansion and Monument sites, including failures, under both 26.70 and 26.52. List every structure type that calls the function. |
| M3e | Leaderboard publishing: periodic publishes at most every 60 s. Startup and completion are still forced. | Test: the final `top50.json`, `reserves.json` and selection are identical with a 10 s and a 60 s interval. |
| M3f | Stronghold move: your preserved patch. In the v3 survivor path, `nb_dynamic_discovery` runs right after the Ancient City floor passes. Full retention keeps it early. | The top-5 run (cutoff active) is identical to its control, as you already showed on `a7b632f`. |

These are exact changes. They must not change any result in either profile, and that includes 26.52, because
the vendored code is shared.

## Checks

The control is always a build of `a7b632f`. You already have one, in
`runs/bedrock-26.70/speedup-acceptance/native-control`. Reuse your paired scripts and checkers
(`paired.sh`, `check_runs.py`) where they fit.

1. **After each step:** the targeted tests for that step, plus the 1M window `[1M, 2M)`. The window must be
   identical to Claude's C6 reference,
   `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70/runs/bedrock-26.70/acceptance-c6-2026-12-10/window-1m-1000000`
   (read only): the same 3 candidates and every field except timing metrics.
2. **After all four steps:** one combined set. The digests run in shared slots; the paired runs and the top-5
   pair run in one exclusive hold:
   - both 120-seed digests:
     - 26.70: `132911622e63907aae61aa2bbaadb204cc8f04cb7d10aa9db1d702f3db03bb1c`;
     - 26.52: `c7a613e693cf10e8a0cd5ff98108e03f9785e6ac2cfed1b485dc3c763990fb9c`, with the same 31 failure
       IDs and messages as `main`;
   - 4 alternating paired 5M runs, `--start-index 0 --count 5000000`, control against candidate, using the
     same profile and default thread count as the C6 acceptance (`--profile dynamic2048`).
     - **Exactness:** every candidate run is identical to its paired control in every field except timing
       metrics, receipts included.
     - **Timing:** report the per-pair gains in wall time, native compute time, publishing stall time and
       seeds per second, with their median and range.
   - one top-5 pair (cutoff active): identical.
3. **Adoption:** adopt the combined set if every pair is faster in both wall time and native time. There is
   no 5% minimum.
   - If the combined result disappoints, measure steps one at a time, with one paired 5M set per step.
   - A compute step (M3a, M3b, M3f) is judged on native time; M3e on publishing stall time.
   - Wall time alone is too noisy. Your Stronghold pairs ranged 1.60–4.46% in wall time while native time
     fell 2.9–3.8% in every pair.

**Any mismatch stops that step.** Don't rerun to get a match. Report it with the differing fields, and keep
the step out of the branch until it is explained.

## Budget allowance

| Resource | Allowance |
|---|---|
| Wall time | Target about 3.5 h. Allowed up to 5 h. Before you exceed it, stop, commit what is verified, and report. |
| Exclusive lock (timing runs) | Each hold at most 45 min; in total about 1 h for track X. Wait in the background, never in a foreground sleep. |
| Shared slots | Up to 2 shared heavy jobs at once for track X (Codex and its workers together); no time cap beyond the wall-time allowance. |
| Approved runs | 4 windows (one per step); one combined set: both digests, 4 paired 5M runs and a top-5 pair. Only if the combined result disappoints: up to 4 more paired 5M sets, one per step. Targeted test files. No full suites: they run once, in Claude's final acceptance (M4). |
| Retries | One rerun of a run that failed for an infrastructure reason (crash, disk, lock). Never rerun to clear a result mismatch. |
| Threads | Scans use their default thread count (34), in a shared slot or the exclusive lock. Jobs outside both: at most 8 threads and under 2 minutes. |
| Disk | New output under `runs/bedrock-26.70/mansion-track-x/`, at most 15 GB. About 211 GB is free now. Don't delete anything that isn't yours. |
| Gemini | Optional: up to 2 Gemini High workers, per AGENTS.md, for the M3b sample test or the leaf-scan review. Shared Google quota. On a quota or auth failure, stop dispatching and note it. Workers use shared slots only, never the exclusive lock, and never commit. |
| BDS worlds | None. |

## Talking to Claude

Follow "Coordination without the user" in PLAN.md. Your messages go in
`reviews/bedrock-26.70-mansion-2026-12-10/TO-CLAUDE.md` on your branch, committed with subjects that start
with `To Claude:`. Claude's go in `TO-CODEX.md` on `seed-search/bedrock-26.70`, with subjects that start with
`To Codex:`. Check for new `To Codex:` commits between steps. When you have nothing else to do, poll every 2
minutes.

## Reviews you owe Claude (read only)

- **M0 leaf scan (blocking for Claude's M2):** when a `To Codex: M0 ready` entry appears, read the M0 notes
  with `git show seed-search/bedrock-26.70:reviews/bedrock-26.70-mansion-2026-12-10/NOTES-CLAUDE.md` and
  check them independently. Do this before your next step. Every Dark Forest, Dark Forest Hills and Pale Garden leaf of the 26.70 Overworld
  table (`MC_26_60`) must lie inside `T ∈ [−1500, 2000]` and `H ≥ 3000`. Also check the nearest-leaf
  argument.
- **M1, M3c and M3d:** review each commit named in a `To Codex:` entry. Look for correctness, exactness,
  26.52 identity and missed call sites of the old Dark Forest test. These reviews don't block Claude, but
  answer each one before your next step.
- Post findings in `TO-CLAUDE.md`, ranked blocking, should-fix or optional, with `file:line` evidence. Never
  write into Claude's worktree.

## Rules

- Never write into `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70`, `main`
  (`/Users/lucasraicu/Downloads/minecraft-seed-searcher`) or Central Town.
- **Git:**
  - local commits only;
  - never push, merge, rebase, reset, stash or clean;
  - don't edit `CODEX_HANDOFF.md`.
- **Heavy jobs** (builds, multi-file test runs, scans over 100k seeds, more than 8 threads, or over 2 minutes)
  go through the two-level lock script,
  `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70/reviews/bedrock-26.70-mansion-2026-12-10/lock.sh`
  (run it from there, don't copy or edit it), as a background job:
  - `lock.sh exclusive X "<job>" -- <command>` for **timing runs only**: the paired 5M runs and their top-5
    pair. Nothing else heavy runs while it is held.
  - `lock.sh shared X "<job>" -- <command>` for everything else: builds, windows, digests, targeted tests.
    These may overlap Claude's shared jobs; at most 2 per track at once.
  - Correctness doesn't depend on load, but never read a time from a shared run.
  - The script releases on exit, failure included. Never remove a lock or marker you don't own.
- **Environment:** `PYTHONPATH=src` from your worktree, `SEED_SEARCH_BEDROCK_PROFILE=26.70` (26.52 where a
  26.52 check says so) and `/Users/lucasraicu/Downloads/minecraft-seed-searcher/.venv/bin/python`. pytest
  imports your worktree's own `src` (`pythonpath` in pyproject). Scratch goes in `/private/tmp/codex-2670/`.
- **Tests:** don't weaken or skip existing tests. Report any new failure with its output.

## Report

- Keep `CODEX-TRACK-X-NOTES.md` current. For each step, record:
  - status and commit;
  - the call sites changed;
  - the tests and commands run, with results;
  - the window check.
- After the combined set, add:
  - the paired table: each pair's control and candidate wall, native and publishing seconds and seeds per
    second, with the median and range of the gains;
  - the exactness evidence;
  - the 26.52 digest result.
- When all four steps are done or blocked, commit a `To Claude: Track X done` entry and say the same in chat:
  - your branch head and the commit for each step;
  - the per-pair gains (wall, native, publishing stall), with median and range;
  - what passed and what didn't;
  - anything Claude must know for the merge, especially the `blueprint_dynamic.inc` hunk.
- Then keep answering `To Codex:` review requests until Claude posts `To Codex: M4 done, stop`, or until your
  5-hour wall-time allowance ends. Claude reviews your branch and merges it into track C.
