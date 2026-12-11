# Workstream C (Claude): baseline, cave gate, search engine fixes, integration

Part of [FIX-PLAN.md](FIX-PLAN.md). Read that first for the shared rules, the identity contract, file ownership and
the heavy-job lock.

- **Worktree:** `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70`
- **Branch:** `seed-search/bedrock-26.70`
- **Scratch:** the Claude session scratchpad

## C0. Baseline (before the split; part of the plan commit)

1. **Local commit** of the current 26.70 work plus all reviews and plans. This is the branch point for workstream X.
2. **Keep the current build** as a matched baseline set at `runs/bedrock-26.70/baseline-2026-12-10/` (ignored):
   - the packaged modules
   - the private build and its sidecars
   - the source commit
3. **Record baselines with that set** (heavy lock), into
   `runs/bedrock-26.70/baseline-2026-12-10/results/`, which is read-only for workstream X:
   - the 120-seed digests under both profiles
   - the 20M rehearsal range: full records for all 29 seeds, `top50.json`, reserves, `.selection.json`, ordered SQL
     rows, receipts and timing
   - a nonempty 1M window containing index 1,416,783

## C1. Lush vs. Dripstone gate (#3, read-only analysis, about 2–3 h)

**Owned files:**
- new `scripts/bedrock_26_70/cave_gate.py`
- new `fixtures/bedrock-26.70/cave-gate/`

**Steps:**
1. **Inventory** every saved Overworld chunk and explicit sample in the 1.26.70.3 and 1.26.52.3 worlds, by distinct
   seed and neighborhood. Count the reused calibration world once.
   - Check biome IDs, negative section coordinates and axis order against the stored Script API points.
   - Mark missing chunks, unknown sections and skipped records.
2. **Compare** each saved cave cell (Y −64 to 0) with the prediction for the same seed-selected 4×4×4 cell, using
   the game's block selector. Record that cell's own humidity and depth.
3. **Predeclared bands:**
   - very humid: humidity ≥ 3000
   - control: < 1000
   - sensitivity: also reported at ≥ 2000 and ≥ 5000
4. **Transition table:** old → new game at matched coordinates against both predictions, covering Dripstone,
   Sulfur and Lush in both directions, plus the controls. New-game-only cells are reported separately.
5. **Modelled search impact:** the real 64-block lattice at Y −48 and 0, with both witnesses. Sample a
   reproducible set including structure-qualified windows that just failed the cave requirement.
6. **Decision rule.**
   - **Pass** requires: paired very-humid cells where Dripstone and Lush compete, on at least 3 distinct seeds; no
     unexplained error that would change whether a seed qualifies; and no systematic Dripstone→Lush disagreement.
   - **Otherwise** the result is inconclusive or failed, and it goes to the user for a decision.
   - Nothing else waits on this gate.

## C2. Leaderboard publishing: A1 (#16 + rescore rebuild)

**Owned files:** `realm/top_tracker.py`, `realm/native_batch.py`, `realm/reports.py`, new
`tests/test_2670_leaderboard.py`.

**Refresh on change:**
- A `dirty` flag is set when a committed `observe()` returns True. That includes a reserve-only replacement and a
  better record for the same seed. Equal-key, detail-only records stay ignored.
- Start dirty, so the first publish repairs stale SQL and JSON.
- Clear the flag only after all three files and the SQL rows are written.
- The progress line and the per-batch checkpoint are unchanged.
- The final publish on stop is forced, and a failure there is reported instead of swallowed.

**Rescore rebuild:**
- Use the saved winner limit, reserve capacity and policy, and respect top-K 0.
- Rebuild the scan's record wrapper, reading in bounded batches.
- Write all three files plus SQL.

**Scan cutoff vs. reporting rank:** document which fields drive each. Prove a rescore cannot raise the scan cutoff
on a later resume, or recompute the scan rank before dispatch.

**Tests** (small K, full tracker):
- reserve-only change, eviction, a better duplicate, an equal key
- no change across several progress ticks
- a partial publish
- rescore then resume

All of these must equal an uninterrupted reference, with writes counted.

## C3. Score ceiling: A2 (#6)

**Owned files:** `native/blueprint_dynamic.inc`, new `tests/test_2670_cutoff.py`.

- One compile-time v3 bound per profile: 600 under 26.52, 625 under 26.70.
- Keep strict less-than; v2 and the later checks stay unchanged.
- **Tests on the unrefined path**, comparing against the no-cutoff output filtered at the cutoff:
  - cutoff equal to a score, and one point either side
  - constructed high-bonus states in the 600–625 gap at all three exits
- Check the compiled value separately.

## C4. Own OpenMP and rebuild: A3 (#15)

**Owned files:** `native/build.py`, `native/blueprint_build.py`, `scripts/build_blueprint_batch.py`,
`tests/test_blueprint_batch_prototype.py`, `tests/test_v3_optimizations_parity.py`, and an ignored
`runs/bedrock-26.70/openmp/`.

- Copy the OpenMP install into the worktree, with the steps recorded. Rebuild all three modules once, together with
  C3 (heavy lock).
- **Checks:**
  - linked libraries, rpaths and resolved runtime paths and hashes
  - load the modules in a fresh process and run a threaded smoke test
  - no path into `main`
- Point the prototype and parity tests at the 26.70 private build, so the OpenMP-only test runs again.

## C5. Core version guards: A4 (#5, core part)

**Owned files:** `realm/cli.py`, `realm/config.py`, `realm/runner.py`, `realm/store.py`, `realm/blueprint.py`,
`realm/dynamic.py`, `realm/native_records.py`, `realm/native_identity.py`, `src/seed_search/profile.py`,
`backend.py`, `tests/conftest.py`, `tests/test_bedrock_profiles.py`, new `tests/test_2670_guards_core.py`.

**No writes before validation:**
- Validate options and any existing checkpoint read-only, under the run lock. Opening `RealmStore` counts as a
  write.
- Then atomically write `compatibility.json` before the scale gate, which reads it.

**Only v3 `dynamic2048` under 26.70:**
- Applies after aliases, YAML and stored configs are resolved.
- `--profile` is checked in both the global and the subcommand position.
- Old records stay inspectable, and the shared blueprint validator is not blanket-guarded.

**Labels and gating:**
- The prediction source records the actual Overworld table, with the base structure model kept separate.
- Gate the Python Ice Caves luxury on v3 + 26.70.
- Add tests for cave sampling, scoring and rescore, palette luxuries and native membership, including synthetic
  Ice under 26.52.

**Cases to cover:**
- a fresh path and an empty folder
- a valid above-pilot scan and resume
- a wrong pin, build or preset
- an existing non-resume database, an aggregate, and a missing or stale report

For refused launches, the files and database must be byte-identical before and after.

**conftest:** tests that use other presets under 26.70 become 26.52-only, with a reason.

## C6. Integration and acceptance (after both workstreams finish)

1. **Cross-review.** Claude reviews workstream X's branch diff read-only, and Codex reviews workstream C's.
2. **Merge.** Claude merges `seed-search/bedrock-26.70-codex` into `seed-search/bedrock-26.70` locally
   (`--no-ff`). Owned files are disjoint, so no conflicts are expected; any conflict stops for a decision.
3. **Integration edits:**
   - Remove `tests/test_shard_campaign.py` from the 26.70 skip list in `tests/conftest.py`.
   - Add the C-side sections from `NOTES-CLAUDE.md` to RESULTS.md: C1 result and decision, C2–C5 notes, the build
     steps.
4. **Rebuild once** on the merged tree and run the full acceptance in [FIX-PLAN.md](FIX-PLAN.md) (heavy lock).
5. **Local release commit** and `CODEX_HANDOFF.md` update. No push.

## Commits

One local commit per item: C2, C3+C4, C5, then C1's fixtures. Each must leave the tests passing.
