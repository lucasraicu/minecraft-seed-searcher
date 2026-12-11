Review a fix plan for the Bedrock 26.70 personal seed search before anyone implements it. Read-only.

## What to review

- The plan: `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70/reviews/bedrock-26.70-upgrade-2026-12-10/FIX-PLAN.md`
- What it responds to (same folder):
  - `CODEX-REVIEW.md`: your earlier review, findings 1–11 and the follow-up section
  - `GEMINI-REVIEW.md`
  - your leaderboard-refresh measurement: 2.46 s per refresh, every 10 s, at `src/seed_search/realm/native_batch.py:721`
- Worktree `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70`, branch `seed-search/bedrock-26.70`, uncommitted,
  based on `main` at `c219719`.

## Questions to answer

1. **Coverage.** Does every finding in both reviews, and the refresh issue, map to a plan item that actually fixes
   it? List anything dropped, merged wrongly or fixed only on paper.
2. **Correctness of each fix**, checked against the code:
   - #16 (refresh only on change): does the change counter catch every way the leaderboard can change, including
     reserve and selection files?
   - #17 (resume leaderboard): is the suspected bug real? Check `native_batch.py:598-602`, `top_tracker.py` and
     `reports.py:568`. Is "seed the tracker from stored candidates" the right fix, and does it change the cutoff
     or results?
   - #6 (ceiling 625 under 26.70): is it the right bound? Is a per-profile constant safe in all three places?
   - #5 (guards and labels): do they cover every 26.52-only entry point? Does validating before writing
     `compatibility.json` break any resume path?
   - #1 (shard launch check): can a shard still run the wrong code or build in any way the check misses (another
     machine, Linux, a different Python)?
   - #13 (polish): is a separate output the right design? Does Python vs native evaluation matter?
   - #15 (own OpenMP): any risk to the verified results?
3. **Phase 1 (Lush vs. Dripstone).** Is the method sound? Can saved Data3D biomes in the 23 completed 1.26.70.3
   worlds really settle it? Is the decision rule right? What would you add?
4. **Order and gates.** Is the phase order right? Is anything risky done before it is safe? Is a commit missing?
   Is the go/no-go before the speed-up enough?
5. **Verification.** Is each Phase 4 check strong enough to catch a regression in its fix? Is anything changed that
   no check covers? The rule is that 26.52 must stay byte-identical to `main`, and 26.70 must give identical
   output except where a fix says so.
6. **Risks and time.** Anything missing or underestimated? Is about 9–10 hours realistic?
7. **Simpler alternatives** for any item, if they are just as safe.

## Rules

- Read-only. Do not edit, build, commit, stash, reset or push anything.
- Do not start any search, test run or BDS world. Reading code and running quick read-only Python (for example
  importing a module to check a value) is fine.
- Do not implement any part of the plan.

## Report

Write only `reviews/bedrock-26.70-upgrade-2026-12-10/CODEX-PLAN-REVIEW.md` containing:

- **Verdict:** approve / approve with changes / rework.
- **Required changes,** most important first. For each: the plan item, what is wrong or missing, the evidence
  (file:line), and the change you want.
- **Optional suggestions.**
- **Points where you agree** with a choice the plan makes that the reviews didn't spell out (for example #17 and
  the polish design), so the record shows what you checked.

Give the verdict and the required changes in chat.
