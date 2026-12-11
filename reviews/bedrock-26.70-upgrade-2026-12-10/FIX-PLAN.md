# Bedrock 26.70 personal search: fix plan before Dec 19 (v3, split for parallel work)

Status: **proposed, not approved for implementation.** Only the plan commit (C0 step 1) has been made.

The work is split into two workstreams that can run side by side without touching each other's files:

| Workstream | Who | Plan | Worktree / branch |
|---|---|---|---|
| **C**: baseline, cave gate, search engine fixes, integration | Claude | [PLAN-CLAUDE.md](PLAN-CLAUDE.md) | `minecraft-seed-search-26.70` / `seed-search/bedrock-26.70` |
| **X**: multi-machine launch, polish, evidence scripts, remaining guards, write-up | Codex | [PLAN-CODEX.md](PLAN-CODEX.md) | `minecraft-seed-search-26.70-codex` / `seed-search/bedrock-26.70-codex` |

Sources:
- [CODEX-REVIEW.md](CODEX-REVIEW.md)
- [GEMINI-REVIEW.md](GEMINI-REVIEW.md)
- Codex's leaderboard-refresh measurement
- [CODEX-PLAN-REVIEW.md](CODEX-PLAN-REVIEW.md) (v1: approve with changes; all required changes are folded in here)
- Claude's checks of these against the code

## Objective

- Make the 26.70 personal search (`dynamic2048`) safe to run from Dec 19, on the iMac and on any host that passes
  its own launch check.
- Settle, or explicitly accept, the Lush vs. Dripstone question.
- Make the write-up match the evidence.
- Remove the leaderboard slowdown.

## Rules for both workstreams

- **Locations:**
  - Nothing changes on `main` (`/Users/lucasraicu/Downloads/minecraft-seed-searcher`, `c219719`) or in the Central
    Town repository.
  - Each workstream edits only its own worktree and the files it owns (below). It never writes into the other
    worktree; reading is fine.
- **Git:**
  - Commits are local only.
  - No push. No merge except Claude's integration merge (C6). No rebase, reset, stash or clean.
- **No new Minecraft world runs.** The budget is used up (38/38).
- **Antigravity workers** (the user confirmed quota on 2026-12-10). Codex may use Gemini High workers through
  `antigravity-workers` for workstream X, per AGENTS.md.
  - Workers run in isolated snapshots of the X worktree, with explicit owned paths limited to X files and exact
    permitted commands.
  - Codex reviews each result before committing it to its branch.
  - A worker's heavy commands also take the heavy-job lock.
  - Workers never write to the C worktree, `main` or Central Town.
  - On a quota or auth failure, Codex stops dispatching and records the interruption in its notes.
  - Claude uses no workers.
- **26.70 commands** use `PYTHONPATH=src` from that worktree, `SEED_SEARCH_BEDROCK_PROFILE=26.70`, and
  `/Users/lucasraicu/Downloads/minecraft-seed-searcher/.venv/bin/python`.
- **26.52 comparisons** run in a separate clean process, from a scratch copy built with 26.52 pins.
- **Heavy-job lock.** One heavy job at a time on this iMac. Heavy means any of:
  - a native build
  - a full or multi-file test suite run
  - any scan over 100k seeds
  - anything using more than 8 threads or expected to take over 2 minutes

  To take the lock, atomically create a directory, and wait while it exists:

  ```sh
  LOCK=/Users/lucasraicu/Downloads/.seed-search-2670-heavy.lock
  mkdir "$LOCK" 2>/dev/null && echo "<C|X> $(date '+%F %T') <job>" > "$LOCK/owner"   # fails = someone holds it: wait and retry
  # ... heavy job ...
  rm -rf "$LOCK"
  ```

  Release the lock even on failure. If it has been held for over 2 hours, check its `owner` file and `ps` before
  doing anything. Never delete the other side's lock.

## File ownership

| Workstream C (Claude) owns | Workstream X (Codex) owns |
|---|---|
| `native/**`, `scripts/build_blueprint_batch.py` | `scripts/shard_campaign.py`, `scripts/merge_runs.py` |
| `realm/top_tracker.py`, `native_batch.py`, `reports.py` | new `realm/campaign_manifest.py` |
| `realm/cli.py`, `config.py`, `runner.py`, `store.py` | new `realm/polish.py`, new `scripts/polish_finalists.py` |
| `realm/blueprint.py`, `dynamic.py`, `native_records.py`, `native_identity.py` | `realm/caves.py`, `realm/verification.py` |
| `src/seed_search/profile.py`, `backend.py` | `src/seed_search/catalog/**`, `web/server.py`, `web-ui/**` |
| new `scripts/bedrock_26_70/cave_gate.py`, `fixtures/bedrock-26.70/cave-gate/` | `scripts/count_pilot_api.py`, `scripts/build_count_pilot.py` |
| `tests/conftest.py`, `test_bedrock_profiles.py`, `test_blueprint_batch_prototype.py`, `test_v3_optimizations_parity.py`, `test_native_*.py` | `scripts/bedrock_26_70/score_*.py`, `compare.py`, `compare_models.py`, and `fixtures/bedrock-26.70/{verification,physical-check,paired-check}/` |
| new `tests/test_2670_{leaderboard,cutoff,guards_core}.py` | `tests/test_shard_campaign.py`, `test_merge_runs.py`, new `tests/test_2670_{campaign,polish,evidence,guards_rest}.py` |
| `CODEX_HANDOFF.md`, `FIX-PLAN.md`, `PLAN-*.md`, `NOTES-CLAUDE.md`, RESULTS.md §10 and the C-side sections at integration | RESULTS.md (all other sections), `fixtures/bedrock-26.70/README.md`, `CODEX-WORKSTREAM-NOTES.md` |

- Paths under `realm/`, `catalog/` and `web/` are in `src/seed_search/`.
- **Everything else is read-only for both.** If a fix needs a file the other side owns, write the request in your
  notes file and continue with other work. Don't edit that file.

## Order and dependencies

1. **C0 (Claude):** plan commit (done), then the matched baseline set and baseline results. X starts right after
   the plan commit; it needs the baselines only for acceptance.
2. **In parallel:**
   - C1 cave gate, C2 leaderboard, C3 ceiling, C4 OpenMP and rebuild, C5 core guards
   - X1 launch, X2 polish, X3 evidence, X4 guards and UI, X5 write-up
3. **No cross-dependencies during the parallel phase.**
   - X1 reads build identity generically, so C4's rebuild doesn't break it.
   - X builds its own modules in its own worktree.
4. **C6 integration (Claude):**
   1. Cross-review: each side reviews the other's branch diff, read-only.
   2. Merge X into C locally.
   3. Un-skip the shard tests and merge the RESULTS.md notes.
   4. Rebuild once.
   5. Run the acceptance below.
   6. Make the release commit.
5. **The mansion speed-up comes afterwards, outside the Dec 19 gate.** It needs its own approval of the exact
   shortcut and its test before coding, and gets its own commit.

## Identity contract

**26.52:** prediction and record bytes must match `main`. Concretely:
- the 120-seed canonical digest
- the golden scores
- the full suite's failure and skip IDs, with reasons

Compiled binaries are not compared byte for byte; they already differ because the native fingerprint embeds
source.

**26.70:** output must match the C0 baseline byte for byte, except for these listed field changes:
- the prediction source label (C5)
- the new `polished.json` (X2)
- the derived evidence labels listed by X3

Everything else is compared, including:
- signed seeds, centers and component scores
- radial keys and ranking order
- `top50.json`, `reserves.json`, `.selection.json`
- the ordered `top_candidates` rows
- range receipts

## Acceptance (C6, on the merged tree)

| Area | Must show |
|---|---|
| New tests | supported CLI/API paths, guards in both `--profile` positions, valid resume, profile-specific scores, cutoff edges, UI availability, unchanged 26.52 defaults |
| Full suites, both profiles | failure and skip IDs **and reasons** match the baseline; an old failure may be fixed; no new failures, no newly hidden shared tests, no fallback to the wrong build. The OpenMP-only prototype test and the shard suite run again. |
| Identity | per the contract: both 120-seed digests; 20M: the same 29 signed seeds, centers, component scores, radial keys, order and receipts; nonempty 1M window identical |
| Leaderboard | the C2 small-K cases equal an uninterrupted reference; cutoff and coverage observed; writes counted |
| Speed | repeated comparable jobs with a populated leaderboard; compute time and publish time reported separately |
| Shards | the X1 known-hit, small-K and refusal cases (local); remote hosts certified one by one |
| Polish | all 29 seeds per X2, raw inputs unchanged |
| Evidence | raw totals exact; only the listed derived labels change; malformed cases rejected |
| OpenMP | loader, paths, identity and a threaded smoke test on each OS used |
| Cave gate | C1 result recorded; if inconclusive, the user's decision recorded |

## Risks

- **C1 is likely to be inconclusive.** It then becomes the user's risk decision.
- **C4's rebuild** changes the build identity, so old runs need a fresh scan, not a resume.
- **C5's write ordering** could break the scale gate or resume; its case list covers this.
- **Builds in both worktrees** need the heavy lock. Waiting on the lock is expected and adds elapsed time.
- **X may need a change in a C-owned file.** That goes through the notes file and is applied by C, which may delay
  that item.
- **Remote hosts** may lack toolchains, and each must pass its own check.
- **Tier B (X2–X4) may slip past Dec 19.** It does not change search results; X2 and X3 are needed only before
  finalist checks.

## Effort

| Part | Time |
|---|---|
| Workstream C before integration (C0–C5) | about 10–13 h |
| Workstream X (X1–X5) | about 10–13 h |
| Integration and acceptance (C6) | about 3–4 h |
| **Elapsed, with both in parallel** | **about 13–17 h**, plus lock waits |
