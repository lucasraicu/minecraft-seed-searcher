The user approves track C of the Mansion plan. Implement the Pale Garden Mansion rule and the Mansion-side
speed-ups, then merge Codex's track X and run one final acceptance. Codex does track X in parallel in its own
worktree.

## Read first

1. `reviews/bedrock-26.70-mansion-2026-12-10/PLAN.md`: the whole plan. Your part is M0, M1, M2, M3c, M3d, the
   merge and M4.
2. `reviews/bedrock-26.70-upgrade-2026-12-10/RESULTS.md` §10 (build and run) and §11 (the C6 acceptance this
   work is measured against).

## Team: you plus two Claude subagents (the user asked for them)

You orchestrate, review, integrate and commit to `seed-search/bedrock-26.70`. The subagents implement in their own
worktrees and commit only to their own branches. They never take the exclusive lock, never merge, and never touch
another worktree.

Before starting them, create their worktrees from the current head of `seed-search/bedrock-26.70`:

```sh
cd /Users/lucasraicu/Downloads/minecraft-seed-search-26.70
git worktree add -b mansion/c-native /Users/lucasraicu/Downloads/minecraft-seed-search-26.70-c-native HEAD
git worktree add -b mansion/c-python /Users/lucasraicu/Downloads/minecraft-seed-search-26.70-c-python HEAD
```

Each subagent builds its own packaged modules in a shared slot, with `SEED_SEARCH_OPENMP_PREFIX` pointing at
`/Users/lucasraicu/Downloads/minecraft-seed-search-26.70/runs/bedrock-26.70/openmp/install` (read only).

| | Subagent N (native) | Subagent P (proofs and Python) |
|---|---|---|
| Worktree, branch | `minecraft-seed-search-26.70-c-native`, `mansion/c-native` | `minecraft-seed-search-26.70-c-python`, `mansion/c-python` |
| M0 | | leaf scan, nearest-leaf argument, 1M-seed empirical check; results to `runs/bedrock-26.70/mansion-track-c/m0/` and a write-up you paste into `NOTES-CLAUDE.md` |
| M1 | `nb_mansion_counts` in all 9 native places; the first filter's pre-filter at the chunk-centre quart (once P's leaf scan and nearest-leaf argument pass); the audit's Y=63 lookup; `blueprint_batch.inc`; native tests | `structures.mansion_rule` in `config.py`; `blueprint.py`; `native_records.py`; the rule-selection, hillside, Pale Garden and mixed-area tests; the score ceiling re-derivation |
| M3 | M3c (first filter order) and its bounds property test | M3d (the pre-test before the full grid in the Mansion check) and its soundness test |
| Owns in `blueprint_dynamic.inc` | the Mansion predicate sites, the first filter (`:966-1033`), the audit | only the Mansion check's grid call site, for M3d |

- **Both:** start at once. N does the predicate first; it starts the pre-filter once P's leaf scan and
  nearest-leaf argument pass. P's 1M-seed check runs in a shared slot in the background and must pass before
  the M1 commit.
- **Each brief gives:** PLAN.md, this prompt's rules, the owned files, the exact acceptance tests and the
  lock script.
- **Each subagent reports:** its branch head, the tests run with results, and open questions.
- **You:**
  - review every diff;
  - squash both M1 branches into one M1 commit (`git merge --squash`) and run the native/Python parity tests;
  - do the same for M3c and M3d, one commit each;
  - do M2, the docs, the M3 timing set, the track X merge and M4 yourself.
- **Never rerun a subagent's mismatch away.** Check it yourself.

## Talking to Codex

Follow "Coordination without the user" in PLAN.md.
- **Writing:** post requests in `TO-CODEX.md` on your branch, committed as `To Codex: ...`.
- **Reading:** read Codex's `TO-CLAUDE.md` with `git show seed-search/bedrock-26.70-speedup:...`.
- **Waiting:** keep one background watcher running on Codex's branch (new `To Claude:` commits), so you are
  woken without the user.
- **Start of work:** don't wait for Codex's plan review.
  1. Start `caffeinate -i` and the watcher in the background. Stop `caffeinate` at the end.
  2. Start subagents N and P at once: P on M0, N on the predicate in the 9 places.
  3. When the `To Claude: plan review` commit lands, handle it right away:
     - resolve each finding with evidence;
     - update the plan, the prompts and the subagents' briefs if needed;
     - post `To Codex: plan review response`, ending with "Start track X", so Codex isn't left idle.
  4. Findings that need a user decision go to the user first. All findings must be resolved before the M1
     commit.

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
  - `MASTER_SEED_BLUEPRINT.md` (the Mansion row), and `RESULTS.md` §2, §9 and a new §13 (§12 is Codex's speed trial);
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
     `NOTES-CLAUDE.md`, commit it, and post `To Codex: M0 ready`. Codex's independent leaf-scan check must
     agree before M2.
   - Tell N as soon as the leaf scan and the nearest-leaf argument pass. The 1M-seed check must pass before the
     M1 commit.
   - **Stop point:** if any of the three fails, widen or drop the temperature/humidity pre-filter, exactly as
     the evidence shows. Tell the user before going on.
2. **M1, the rule.**
   - Add `structures.mansion_rule`, the `nb_mansion_counts` predicate in all 9 places, the pre-filter at the
     chunk-centre quart, the Python reference and record changes, the score ceiling re-derivation, the docs,
     and the new tests in PLAN.md.
   - Run 26.52's targeted tests to show it is unchanged.
   - Commit, then post `To Codex: review M1 <commit>`. Don't wait for the review; resolve its findings before
     the M4 build.
3. **M2, the new baseline.**
   - First, a quick early report: rescore the 29 seeds of the C6 leaderboard under the new rule (score and
     centre before and after). It covers only old candidates.
   - Run the 20M rehearsal in an exclusive hold. Its time is the rule-alone speed figure.
   - In shared slots, run the 1M window `[1M, 2M)` and the 26.70 120-seed digest under the new rule.
   - The M3 paired set runs fresh M2 controls alongside its candidates.
   - Report against `a7b632f`: candidates gained and lost, every old candidate's score and centre, and the
     Mansions per candidate that are Pale Garden or hillside Dark Forest.
   - **Stop point:** any old candidate that drops out or loses score is explained to the user before M3.
4. **M3c and M3d.**
   - After each step, run the targeted tests and the 1M window, which must be identical to M2.
   - Then run one combined set: 4 alternating paired 5M runs against the M2 build. Each candidate run must be
     identical to its paired control in every field except timing metrics. Report the per-pair gains in wall
     time, native time and seeds per second, with their median and range.
   - Adopt the set if every pair is faster in both wall time and native time. A single step is judged on
     native time; see PLAN.md M3 for why.
   - Commit each step, then post a `To Codex:` review request. Resolve the findings before the M4 build.
5. **Merge track X** after Codex's `To Claude: Track X done` entry and your read-only review of its branch.
   Post `To Codex: merged <commit>`, and post `To Codex: M4 done, stop` at the end.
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
   - **Full suites:** both, run at the same time in separate copies, in shared slots. Rerun any failure alone
     before it counts.
7. **Write up and report.** Write `RESULTS.md` §13, update `CODEX_HANDOFF.md` (uncommitted, per AGENTS.md) and
   the memory file, then report to the user.

**Any exactness mismatch stops the step.** Don't rerun to get a match. Report the differing fields.

## Budget allowance (the whole track: you and both subagents)

| Resource | Allowance |
|---|---|
| Wall time | Target about 4 h with the subagents. Allowed up to 6 h. Before you exceed it, stop, commit what is verified, and report. |
| Exclusive lock (timing runs) | M2's 20M rehearsal, the M3 paired set, and M4's 3 paired 20M runs. Each hold at most 45 min. Only you take it, never a subagent. |
| Shared slots | Up to 2 shared heavy jobs at once for the whole track (you and both subagents together). Everything that isn't timed: builds, windows, digests, the M0 check, M2's 5M control runs, tests, M4's suites and checks. |
| Subagents | Exactly 2 (N and P), each started once, as general-purpose agents with `model: opus` and `effort: medium` (the user's choice, 2026-12-10). One follow-up message each for review fixes per step; a third round goes to the user. |
| Approved runs | **M0:** one 1M-seed empirical check. **M2:** one 20M rehearsal, one window, one 26.70 digest, 4 control runs of 5M. **M3:** one window per step; one combined set of 4 paired 5M runs; if it disappoints, up to 2 more paired 5M sets, one per step. **M4:** the full list in PLAN.md, including 3 paired 20M runs and both full suites once. Targeted test files at every step. |
| Retries | One rerun of a run that failed for an infrastructure reason (crash, disk, lock). Never rerun to clear a result mismatch. A suite failure is rerun alone once, to rule out load. |
| Threads | Scans use their default thread count (34), in a shared slot or the exclusive lock. Jobs outside both: at most 8 threads and under 2 minutes. |
| Disk | New output under `runs/bedrock-26.70/mansion-track-c/`, at most 15 GB. About 211 GB is free now. Don't delete anything that isn't yours. |
| Gemini | None. |
| BDS worlds | 4, approved by the user on 2026-12-10, for the real-world Mansion check in PLAN.md: one attempt each, a hard stop at 1,200 s of server time, after M2, by you only (never a subagent). Record each attempt in the ledger in `/Users/lucasraicu/Downloads/minecraft-bedrock-26.70-seedcheck/`. |

## Rules

- Never write into Codex's worktree (`/Users/lucasraicu/Downloads/minecraft-seed-search-26.70-codex`), `main`
  (`/Users/lucasraicu/Downloads/minecraft-seed-searcher`) or the Central Town repository.
- **Git:**
  - local commits only;
  - never push, rebase, reset, stash or clean;
  - merges: the subagent branches (squashed, per step) and track X (`--no-ff`, step 5). Nothing else;
  - don't commit `CODEX_HANDOFF.md`.
- **Heavy jobs** (builds, multi-file test runs, scans over 100k seeds, more than 8 threads, or over 2 minutes)
  go through `reviews/bedrock-26.70-mansion-2026-12-10/lock.sh`, run as a background job:
  - `lock.sh exclusive C "<job>" -- <command>` for timing runs only;
  - `lock.sh shared C "<job>" -- <command>` for everything else.
  - Never read a time from a shared run.
  - The script releases on exit, failure included. Never remove Codex's lock or markers.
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
