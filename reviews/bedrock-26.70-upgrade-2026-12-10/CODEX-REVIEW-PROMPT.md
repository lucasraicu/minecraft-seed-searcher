Review the Bedrock 26.70 conversion of the personal seed search, read-only, and report whether it is ready to use for the Dec 19 search.

## Where the work is

- Worktree: `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70`, branch `seed-search/bedrock-26.70`, based on `main` at `c219719`.
- Everything is uncommitted: 29 modified files plus the untracked `fixtures/bedrock-26.70/`, `reviews/bedrock-26.70-upgrade-2026-12-10/`, `scripts/bedrock_26_70/`, `src/seed_search/profile.py` and `tests/test_bedrock_profiles.py`.
- Run `git status` and `git diff` there to see the full change.
- Start with these:
  - `reviews/bedrock-26.70-upgrade-2026-12-10/PLAN.md`: the approved plan.
  - `reviews/bedrock-26.70-upgrade-2026-12-10/RESULTS.md`: claimed results, evidence, limits, build and run commands.
  - `fixtures/bedrock-26.70/README.md`: real-world evidence (calibration, verification, shipwreck holdout, paired check, physical check).
  - `CODEX_HANDOFF.md` in the worktree.

## What was meant to change

The 26.70 change applies only to the personal search, preset `dynamic2048` (dynamic-envelope-2048-v3). The public catalog and the Central Town add-ons stay on 26.52.

- Profile selection: compile flag `SS_BEDROCK_2670`, env `SEED_SEARCH_BEDROCK_PROFILE=26.70`. Mixed 26.52/26.70 builds and the 26.52 `config/realm*.yaml` files are refused under 26.70.
- Ice Caves rules, fitted against real BDS 1.26.70.3 worlds:
  - A monument is vetoed if Ice Caves sits at Y ≥ −4 within 28 blocks.
  - A shipwreck is vetoed if Ice Caves sits at Y ≥ 4 within 20 blocks.
- Ice Caves is a 25-point luxury on the cave planes Y 0 and −48, and it counts toward the variety bonus.
- A fast Ice Caves scan with a per-cell reference scan kept for tests.
- The 26.52 build of this branch should be byte-identical to `main`.

## What to check

Review all of the 26.70 work, not only the code: what changed in the game, the rules, the code,
the tests, the evidence, the speed and rehearsal results, and the run instructions.

0. **Did we find every generation change?** RESULTS.md section 1 concludes that Ice Caves is the
   only 26.52 → 26.70 difference that matters to the search. The evidence for that:
   - a paired check on 6 seeds
   - byte-identical game data files
   - the cubiomes `MC_26_60` model
   
   Judge whether that evidence is enough. Specifically:
   - Which structure types the search scores (required, optional, luxury, Nether) were never
     compared between versions? Check the paired-check queries against the `dynamic2048`
     config and `dynamic_v3_score`.
   - Could a change outside Y 0 to −48 or outside cold biomes have been missed?
   - Is anything else in 26.70 that affects world generation missing? Public changelogs are
     fine to read.
1. **Correctness of the native and Python changes.** Look for bugs, profile leaks (26.70 behavior reaching a 26.52 build, or the reverse), and places where C and Python disagree. Check whether the fast Ice Caves scan is really exact. Check whether the vetoes, the luxury and the variety bonus are wired the same way in the native engine and in `realm/blueprint.py` / `realm/dynamic.py`.
2. **Evidence versus claims.** This covers every section of RESULTS.md, including the
   prediction impact (section 4), speed (section 6), the 20M-seed rehearsal (section 7) and
   the budget and provenance (section 8). Does each number in RESULTS.md trace to a fixture, script or test? Look for overclaims, rules fitted and then tested on the same data, or gaps in what the holdout and physical checks actually show. Shipwrecks are only partly confirmed; RESULTS.md says so. Judge whether that is acceptable.
3. **Tests.** Is anything weakened? Check the 26.70 skips in `tests/conftest.py` (170 tests of 26.52-only tools), the per-profile golden score, and the changed test fixtures. Is the skip list justified?
4. **Run path.** Does the CLI command in RESULTS.md section 10 really run the 26.70 code and build? Does `shard_campaign.py` produce correct per-machine scripts? Can anything silently fall back to `main`'s 26.52 code (the shared venv imports `main` unless `PYTHONPATH=src`)?
5. **Isolation.** Confirm that nothing touched `main` (`/Users/lucasraicu/Downloads/minecraft-seed-searcher`, at `c219719`) or the Central Town repository.
6. **Anything that should block starting the search on Dec 19.**

## Rules

- **Read-only.** Do not edit, commit, stash, reset, clean or push anything in the worktree, in `main` or in Central Town.
- **Do not rebuild in the worktree.** Rebuilding there would replace the verified build. If you need a rebuild, copy the worktree to a scratch directory and build there.
- **Do not start any BDS server or world.** The approved world budget is used up; a new world run needs the user's approval.
- **Do this review yourself.** Do not dispatch Antigravity/Gemini workers; they are paused for quota.
- **Run the code the right way.** Use `PYTHONPATH=src` with `/Users/lucasraicu/Downloads/minecraft-seed-searcher/.venv/bin/python`, `SEED_SEARCH_BEDROCK_PROFILE=26.70`, and the commands in RESULTS.md section 10.
- **Tests you may run:**
  - `tests/test_bedrock_profiles.py` and other targeted tests.
  - Small searches (≤1M seeds) writing to a scratch directory.
  - Only one heavy job at a time.
  - Skip the full suite unless you have a specific reason to rerun it.

## Report

Write `reviews/bedrock-26.70-upgrade-2026-12-10/CODEX-REVIEW.md` (this one new file is allowed) containing:

- **Verdict:** ready, ready with fixes, or not ready.
- **Findings, most severe first.** For each finding give:
  - severity: blocking / should fix / minor
  - file:line
  - what is wrong, and the evidence or the command you ran
  - suggested fix
- **Claims you verified yourself**, separate from claims you only read.
- **Commands run** and their results, in brief.

Also tell the user the verdict and the blocking findings in chat.

Out of scope: a speed-up plan for the mansion check is pending but not approved. Do not implement it. You may add brief comments on it at the end if you see a risk.
