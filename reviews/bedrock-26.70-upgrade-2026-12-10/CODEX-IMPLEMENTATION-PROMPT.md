The user approves workstream X of the Bedrock 26.70 fix plan. Implement it, working in parallel with Claude, who is
doing workstream C in the original 26.70 worktree.

Antigravity quota is available again (user, 2026-12-10). You may use Gemini High workers through `antigravity-workers`
for X1–X4, per AGENTS.md and the worker rules in `FIX-PLAN.md`. You stay the orchestrator, reviewer and the only one
who commits to your branch.

## Read first

All in `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70/reviews/bedrock-26.70-upgrade-2026-12-10/`:

1. `FIX-PLAN.md`: shared rules, file ownership, the heavy-job lock, the identity contract and acceptance.
2. `PLAN-CODEX.md`: your items X1–X5, in full.
3. `CODEX-PLAN-REVIEW.md`: your own plan review. Its required changes are folded into the plan.

## Set up your worktree

Run this once, from the original worktree:

```sh
cd /Users/lucasraicu/Downloads/minecraft-seed-search-26.70
git worktree add -b seed-search/bedrock-26.70-codex /Users/lucasraicu/Downloads/minecraft-seed-search-26.70-codex <PLAN_COMMIT>
```

`<PLAN_COMMIT>` is the commit whose subject is "Allow Antigravity workers for workstream X" on
`seed-search/bedrock-26.70`. Find it with:

```sh
git log seed-search/bedrock-26.70 --format=%H -1 --grep='Allow Antigravity workers for workstream X'
```

Do not branch from a later head; later commits there are workstream C's work in progress.

Then work only in `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70-codex`. Build that worktree's own
packaged modules and private OpenMP build, per RESULTS.md §10, under the heavy-job lock.

## Rules

- **Edit only the files `FIX-PLAN.md` assigns to workstream X**, and only in your worktree. Never write into
  `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70` after creating the worktree, and never into `main` or
  Central Town.
- **Need a change in a Claude-owned file?** Write the request in `CODEX-WORKSTREAM-NOTES.md` and move on.
- **Git:**
  - Local commits only, on `seed-search/bedrock-26.70-codex`: one per item, X1 to X5.
  - Never push, merge, rebase, reset, stash or clean.
  - Do not edit `CODEX_HANDOFF.md`.
- **Heavy jobs** (builds, multi-file test runs, scans over 100k seeds, more than 8 threads or over 2 minutes) only
  while holding `/Users/lucasraicu/Downloads/.seed-search-2670-heavy.lock`, exactly as `FIX-PLAN.md` shows.
  - Release it even on failure.
  - Never remove a lock you don't own.
- **No BDS worlds.**
- **Workers:**
  - Give each worker an isolated snapshot of your worktree, owned paths limited to workstream X files, exact
    permitted commands (including the lock commands for anything heavy) and the item's acceptance criteria from
    `PLAN-CODEX.md`.
  - Review every result yourself before committing.
  - On a quota or auth failure, stop dispatching, keep the results and note it.
- **Environment:**
  - Always use `PYTHONPATH=src` from your worktree.
  - Use `SEED_SEARCH_BEDROCK_PROFILE=26.70` and `/Users/lucasraicu/Downloads/minecraft-seed-searcher/.venv/bin/python`.
  - Scratch goes in `/private/tmp/codex-2670/`.
- **Tests:**
  - Do not weaken or skip existing tests.
  - Treat the 31 known baseline failures as baseline.
  - Report any new failure with its output.

## Report

- Keep `reviews/bedrock-26.70-upgrade-2026-12-10/CODEX-WORKSTREAM-NOTES.md`, in your worktree, current. It holds:
  - per item: status, commits, the tests and commands run with results, and any open questions
  - requests to workstream C
  - at the end, the RESULTS.md §10 build and launch text and an X1–X4 summary for Claude to merge
- **When all items are done or blocked**, say in chat:
  - your branch head commit
  - what passed and what didn't
  - anything Claude must do at integration

  Then stop. Claude reviews and merges your branch; you will be asked to review Claude's branch read-only.
