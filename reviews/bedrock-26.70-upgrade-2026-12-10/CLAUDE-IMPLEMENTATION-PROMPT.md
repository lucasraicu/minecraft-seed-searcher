I approve workstream C of the Bedrock 26.70 fix plan. Implement it, working in parallel with Codex, which is doing
workstream X in its own worktree.

## Read first

All in `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70/reviews/bedrock-26.70-upgrade-2026-12-10/`:

1. `FIX-PLAN.md`: shared rules, file ownership, the heavy-job lock, the identity contract and acceptance.
2. `PLAN-CLAUDE.md`: your items C0–C6, in full.
3. `CODEX-PLAN-REVIEW.md`, `CODEX-REVIEW.md` and `GEMINI-REVIEW.md`, for the evidence behind each item.
4. The latest entry in `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70/CODEX_HANDOFF.md`, and `RESULTS.md`
   §10 for build and run commands.

## Where things are

- **Your worktree:** `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70`, branch `seed-search/bedrock-26.70`.
  - The plan commits are `067300d` and `4884fa8`.
  - Codex branches from `4884fa8` into `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70-codex` (branch
    `seed-search/bedrock-26.70-codex`).
- **Run everything with:**
  - `PYTHONPATH=src` from the worktree (the shared venv otherwise imports `main`'s 26.52 code)
  - `SEED_SEARCH_BEDROCK_PROFILE=26.70`
  - `/Users/lucasraicu/Downloads/minecraft-seed-searcher/.venv/bin/python`
- **Real-world evidence** (saved worlds and reports for C1) is in `/Users/lucasraicu/Downloads/minecraft-bedrock-26.70-seedcheck/`.
- **The 20M rehearsal run** is in `/private/tmp/claude-502/s/218874244484/scratchpad/rehearsal/`, if it still
  exists. Otherwise regenerate it during C0.

## Order

1. **C0:** keep the matched baseline build set, and record the baseline results. Do this first, because Codex needs
   them for its acceptance checks.
2. **C2, C3 + C4, C5:** commit each separately once its tests pass. Run C1 alongside them, whenever the heavy lock
   is free.
3. **C1 gate:** if the result is inconclusive or failed, tell me the numbers and the options in chat, and keep going
   with the other items. Don't change the search policy without my decision.
4. **When C2–C5 are done:** report, then wait for Codex's result. C6 starts when I say Codex has finished.

## Rules

- **Edit only the files `FIX-PLAN.md` assigns to workstream C.**
  - Never write into the Codex worktree, `main` (`/Users/lucasraicu/Downloads/minecraft-seed-searcher`) or the
    Central Town repository.
  - If you need a change in a Codex-owned file, write it in `NOTES-CLAUDE.md` for integration.
- **Heavy jobs** (native builds, multi-file test runs, scans over 100k seeds, more than 8 threads or over 2 minutes)
  only while holding `/Users/lucasraicu/Downloads/.seed-search-2670-heavy.lock`, exactly as `FIX-PLAN.md` shows.
  - Release it even on failure.
  - Never remove Codex's lock.
  - To wait for the lock, use a background wait or a Monitor until-loop, not a foreground sleep.
- **Git:**
  - Local commits only on `seed-search/bedrock-26.70`.
  - No push. No merge before C6. No rebase, reset, stash or clean.
- **No BDS worlds** (budget used up). No subagents or Gemini workers for this work.
- **Tests:**
  - Do not weaken or skip tests.
  - 31 known baseline failures.
  - Show me any new failure with its output.
- **Out of scope:** the mansion-check speed-up. It needs its own approval later.
- **Keep updated:** `NOTES-CLAUDE.md` (progress, commits, tests and commands with results, RESULTS.md text for C6)
  and the `CODEX_HANDOFF.md` entry, after each item.

## Report in chat

- after C0
- at the C1 gate result
- when C2–C5 are done

Each report gives: the commits, what passed and what failed (with output), and anything that needs my decision.
