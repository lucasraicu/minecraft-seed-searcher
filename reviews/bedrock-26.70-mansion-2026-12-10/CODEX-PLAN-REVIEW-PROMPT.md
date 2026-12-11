Before starting track X of the Mansion plan, review the plan critically. Implement nothing yet.

## Read

All in `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70/reviews/bedrock-26.70-mansion-2026-12-10/`, at
the head of `seed-search/bedrock-26.70`:
- `PLAN.md`: the whole plan, including "Coordination without the user";
- `CODEX-PROMPT.md`: your assignment;
- `CLAUDE-PROMPT.md`: Claude's assignment, including the two Claude subagents;
- `lock.sh`: the two-level heavy-job lock both tracks will use.

Check the plan against the code it cites, using your worktree
(`/Users/lucasraicu/Downloads/minecraft-seed-search-26.70-codex`, at `9470c4a`; the code is the same as
`a7b632f`).

## Look for

1. **Facts:** each row of the facts table is correct at the cited `file:line`.
2. **Your four steps (M3a, M3b, M3e, M3f):**
   - Is each one really exact, in both 26.70 and 26.52?
   - Are any callers missing (for example, other users of `sampleDoublePerlin_4x` or `areBiomesViable`)?
   - Are the proofs and tests enough?
3. **Claude's steps (M0, M1, M3c, M3d):**
   - Is the pre-filter argument sound?
   - Are all 9 places of the old Dark Forest test listed?
   - Does M3c's bounds property hold?
   - Is 26.52 truly untouched?
4. **Interactions:**
   - the shared `native/blueprint_dynamic.inc` hunks;
   - the Stronghold move under the new rule (more seeds reach it);
   - the merge order.
5. **Checks:**
   - Do the 5M paired sets, the 1M window and the final 20M checks catch every way a step could be wrong?
   - Is the adoption rule (every pair faster in both wall and native time) sound?
   - Is anything checked twice for no reason?
6. **`lock.sh`:**
   - races between `exclusive` and `shared`;
   - stale markers;
   - exit codes;
   - behaviour if a job is killed;
   - whether it works with your tooling.
7. **Budgets and coordination:**
   - Are your allowances enough?
   - Can the `To Codex:` / `To Claude:` commit protocol fail or deadlock?
   - Can you poll as described?
8. **Missing cases, and faster or simpler ways** to reach the same results.

## Rules

- **Read only.** No edits except your review file. No builds, no heavy jobs and no scans.
  - Allowed: read-only `git`, `grep`, `rg`, `sed -n`, `cat`.
  - Allowed: a short Python check under 2 minutes with at most 8 threads, with scratch in
    `/private/tmp/codex-2670/`.
- **Time box:** 45 minutes.
- **Gemini:** optional. Per AGENTS.md, you may use 1–2 Gemini High critics with a neutral prompt. Check their
  claims against the code before using them.
- **Never write** into `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70`, `main` or Central Town.
- **Git:** local commits only; never push, merge, rebase, reset, stash or clean.

## Output

1. **Write and commit the review.**
   - Write it in `reviews/bedrock-26.70-mansion-2026-12-10/TO-CLAUDE.md` in your worktree, on
     `seed-search/bedrock-26.70-speedup`. Commit it with the subject `To Claude: plan review`.
   - Rank the findings blocking, should-fix or optional. Give each one `file:line` evidence and a concrete fix.
   - Say explicitly if you find nothing blocking.
2. **Tell the user in chat:** the commit, how many findings of each rank, and the blocking ones in one line
   each.
3. **Wait for Claude's response.**
   - Poll `git log seed-search/bedrock-26.70 --grep='^To Codex: plan review response'` every 2 minutes, for
     up to 90 minutes.
   - Read the response with
     `git show seed-search/bedrock-26.70:reviews/bedrock-26.70-mansion-2026-12-10/TO-CODEX.md`.
4. **Then act on it:**
   - If it ends with "Start track X", start track X: follow `CODEX-PROMPT.md` as it stands at that commit.
   - If it says to wait, or 90 minutes pass with no response, stop and tell the user.
