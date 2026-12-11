# Mansion rule and Mansion speed-up (Bedrock 26.70): plan

December 10, 2026 · branch `seed-search/bedrock-26.70` at release `a7b632f` · author Claude · reviewer Codex
(read-only)

## Goal

1. **Rule (decided by the user, 2026-12-10):** under 26.70 a Woodland Mansion counts when the game's own
   viability rule accepts it. That rule allows Dark Forest and Pale Garden. This replaces the search's extra
   requirement of Dark Forest at the start, Y=63, which also wrongly dropped Dark Forest Mansions on hills
   (Y=63 is a cave there).
2. **Speed:** make the Mansion work and the first filter (about 62% of CPU, see the profile below) as fast as
   possible without changing any result of the new rule.
3. **26.52 does not change:** the 120-seed digest, the scores and the suite stay identical to `main`.

## Facts this plan relies on (checked in the code)

| Fact | Where |
|---|---|
| Game rule: `isViableStructurePos(Mansion)` checks a 32-block area around the chunk centre at quart Y `(approx height + 23 − 32) >> 2`: 4 corners, then a 17×17 grid, all of it Dark Forest, Dark Forest Hills or (MC ≥ 1.21.60) Pale Garden | `vendor/cubiomes-bedrock/finders.c:1860-1884`, `areBiomesViable` at `:786-844` |
| The search's extra rule (Dark Forest at the start, Y=63) is applied in 9 places | native: count `blueprint_dynamic.inc:85-88`, centroid `:291`, radial `:303`, refinement `:779,:817`, audit `:1049-1075`, batch `blueprint_batch.inc:193`; Python: `blueprint.py:95-107`, `native_records.py:41-47` |
| First filter: Mansion positions, then humidity noise setup and `H ≥ 3000`, then temperature setup and `T ∈ [−1500, 2000]`, all at the Voronoi cell of (start, 63); only then the integer Nether and structure-bound checks | `blueprint_dynamic.inc:966-1033`, `biomenoise.c:948-991` |
| Temperature and humidity are sampled at y = 0, so they don't depend on height | `biomenoise.c:957-966` |
| Every biome lookup computes the shift noise through `sampleDoublePerlin_4x`: 4 scalar calls, of which 2 sample (0,0,0) and are discarded | `noise.c:616-623`, `biomenoise.c:1219-1226` and 2 more places |
| Profile of `a7b632f`, 20M seeds (Codex, step 0): first filter 1,509 s (22%), Mansion audit 299 s (4.4%), Mansion check 2,477 s (36%, of which 71% of entrants fail inside); total about 6,858 worker CPU-seconds | `minecraft-seed-search-26.70-codex/runs/bedrock-26.70/speedup-profile/` |
| Leaderboard publishing starves the native workers 4.28% of elapsed time | Codex speed-up trace |

## Order: two tracks in parallel

- **Track C (Claude):** M0 proofs → M1 rule → M2 new baseline → M3c/M3d (the speed-ups that depend on the rule).
- **Track X (Codex):** the speed-ups that don't depend on the Mansion rule: M3a, M3b, M3e and M3f, on
  `seed-search/bedrock-26.70-speedup`. Each is exact against today's release `a7b632f`, so they can be verified
  now against Claude's acceptance outputs in `runs/bedrock-26.70/acceptance-c6-2026-12-10/`.
- **Merge:** Claude merges track X into track C. M4 then requires the combined build to reproduce M2's output
  exactly.
- **Shared file:** `native/blueprint_dynamic.inc` is edited by both tracks:
  - track C: the Mansion predicate, the first filter and the audit;
  - track X: one call moved, for the Stronghold step.
  
  The hunks don't overlap. Any merge conflict stops for review.

### M0. Proofs before code (about 1 h)

1. **Leaf scan:** list every leaf of the 26.70 Overworld table (`MC_26_60`) that is Dark Forest, Dark Forest
   Hills or Pale Garden. Confirm that each one lies inside `T ∈ [−1500, 2000]` and `H ≥ 3000`.
2. **Nearest-leaf argument:** the game picks the nearest leaf. Confirm that the surface leaves cover the whole
   parameter space at surface depth, so a point outside that box always has a closer, containing leaf of
   another biome.
   - If either 1 or 2 fails, the temperature/humidity pre-filter (M1, M3c) must be widened or dropped; nothing
     is guessed.
3. **Empirical check:** on 1M seeds, compare the pre-filter with the full game check at the same grid point for
   every Mansion. The pre-filter must never reject a Mansion the full check accepts.
- **Order:** native work on the pre-filter starts once 1 and 2 pass, which are the proof. Check 3 runs in a
  shared slot in the background and must pass before the M1 commit.
- **Why not check only the leaderboard:** a Mansion the pre-filter wrongly rejects never reaches the
  leaderboard, so a leaderboard-only check would always pass.

### M1. The rule (about 3–4 h, one commit)

- **Configuration:** a new policy field, `structures.mansion_rule`:
  - `"game_viability"`: default for the 26.70 v3 preset;
  - `"dark_forest_y63"`: default under 26.52 and for every historical preset.
  
  It is part of the configuration identity, so older 26.70 runs can't be resumed. They need a fresh scan
  anyway since C4. `require_supported_policy` accepts only `game_viability` under 26.70.
- **Native:** one predicate, `nb_mansion_counts(policy, id)`, replaces the 9 `mansion_ids[i] != dark_id` tests.
  Under the game rule it is always true; under the old rule it is the old test.
- **First filter and audit, game rule only:**
  - Keep the cheap pre-filter, but take temperature and humidity at a quart the game check itself samples
    (the chunk-centre quart), instead of at the Voronoi cell of (start, 63). It stays a necessary condition
    by M0.
  - The audit's Y=63 biome lookup is dropped.
- **Python reference (`blueprint.py`) and records (`native_records.py`):**
  - Under the game rule, `predicted_viable` is no longer filtered.
  - `anchor_biome_policy` says "Game Mansion viability: Dark Forest or Pale Garden".
  - The Y=63 witness stays as information only.
- **Scores and bounds:** the Mansion bonus counts all viable Mansions. The C3 ceiling (625) already covers
  the maximum Mansion bonus; a test re-derives it.
- **Docs:** `MASTER_SEED_BLUEPRINT.md` (Mansion row) and `RESULTS.md` §2 and §9.

### M2. New baseline (about 20 min; rehearsal exclusive, the rest shared)

- 20M rehearsal, 1M window [1M, 2M) and the 120-seed digest under 26.70 with the new rule. These become the
  baseline for M3.
- **Report against `a7b632f`:**
  - candidates gained and lost;
  - every old candidate's score and centre before and after;
  - how many Mansions per candidate are Pale Garden or hillside Dark Forest.
- **Early report:** before the 20M run finishes, rescore the 29 current leaderboard seeds under the new rule
  (score and centre before and after). This only covers old candidates; new ones need the 20M scan, which is
  also the reference M4 must reproduce over every seed.
- **Expected:** every old candidate survives with a score at least as high (the new rule only adds
  Mansions), and new candidates appear. Any old candidate that drops out or loses score is explained
  before M3.

### M3. Speed-ups (each exact, committed separately)

Each step:
- **Exactness:** the 1M window (15 s) after every step. The 5M timed runs below double as the exactness check:
  each run on the new code must be identical to its paired run on the reference (`a7b632f` for track X, M2 for
  track C), covering all fields except timing metrics, receipts included. Both digests are unchanged. The
  top-5 run (cutoff active) is also identical for M3e and M3f. The 20M check happens once, in M4, on the
  final build.
- **Timing:** 4 alternating paired 5M runs per track (about 75 s each, about 10 min a set): one set for track
  X's combined steps against `a7b632f`, and one for track C's against M2. Report the per-pair gains in wall
  time, native compute time and seeds per second, with their median and range.
  - **Adoption:** adopt if every pair is faster in both wall time and native time. A single compute step is
    judged on native time, and M3e on publishing stall time. The changes are exact, so there is no 5% minimum.
    `a7b632f`'s Stronghold trial is the reason: its 3 wall-time gains were 1.60%, 2.68% and 4.46% (median 2.68%,
    spread 2.86 points, so "median above spread" would have refused it), while native time fell 2.9–3.8% in every
    pair. The wall-time noise comes from publishing.
  - 5M is noisier than 20M; these sets only need to show the direction and rough size. The number reported
    to the user comes from the final 20M test in M4. Measure steps one at a time only if a combined result
    disappoints.
- **Lock use:** a two-level lock, `lock.sh` in this folder.
  - **Exclusive:** timing runs only (M2's rehearsal, the paired sets, M4's speed test). Nothing else heavy runs
    while one is held.
  - **Shared:** everything else, at most 2 jobs per track. The tracks' correctness work overlaps; results don't
    depend on load. No time is ever read from a shared run.
  - Full suites run only in M4.

Track X: rule-independent, verified against `a7b632f`.

| Step | Change | Why it is exact | Estimate |
|---|---|---|---|
| a | Shift noise: 2 scalar calls instead of `sampleDoublePerlin_4x` (wherever the last two results are unused) | the dropped calls are pure and their results unused | 5–8% |
| b | `areBiomesViable` sample order: corners, centre, edge midpoints, stride 4, stride 2, rest | every point must match, so order can't change the answer; errors still return "not viable" | 5–15% (also speeds up Monuments) |
| e | Leaderboard publishing: periodic publishes at most every 60 s (startup and completion still forced) | the final files are identical; only in-progress updates are less frequent | about 4% |
| f | Stronghold move: in the v3 survivor path, `nb_dynamic_discovery` runs right after the Ancient City floor passes instead of right after the Mansion check (Codex's preserved patch). Full retention keeps it early. | already measured exact on `a7b632f`: identical receipts in 6 runs of 20M, identical 1M window and top-5 cutoff path | 3.94% measured; likely more under the new rule, since about 25% more seeds pass the Mansion stage |

Track C: after M2, verified against M2.

| Step | Change | Why it is exact | Estimate |
|---|---|---|---|
| c | First filter: run the integer checks (Nether pairs, structure bounds and counts) before the noise setup, using all Mansion positions; re-check with the filtered Mansions after the noise | exact only if the bounds check can never fail with more Mansions; a test proves this over random inputs, and the code is reviewed for it | 2–8% |
| d | Mansion check: the cheap temperature/humidity test at the chunk-centre quart before the full grid | a necessary condition by M0 | measure |

**Not in this plan:**
- a temperature/humidity-first sampler that would skip the other noises inside the biome lookup (the
  nearest-leaf risk near edges);
- SIMD across the grid;
- compiler flags.

Reconsider only if M3 falls short.

The other ideas Codex tested are dropped:
- the Y=63 Mansion reuse is obsolete under the new rule;
- moving the Nether check earlier gains nothing (it rejects 4.2% of its entrants, 2.4 CPU-seconds in total);
- compiler flags gain nothing and risk results that differ between machines.

### M4. One final build and acceptance (about 1 h; speed test exclusive, the rest shared)

The steps stay as separate commits for review, but they are built and accepted together:
1. **One build** of the merged tree, with every speed-up and the rule: the packaged modules, the private
   OpenMP build, and a 26.52 build from a git checkout.
2. **Consistency across files:** the native code, the Python reference (`blueprint.py`), the record builder
   (`native_records.py`), the config and the docs describe the same Mansion rule.
   - The native/Python parity tests enforce it.
   - A grep confirms no `dark_id` Mansion test remains outside the old-rule branch.
3. **Total speed, final build against today's release `a7b632f`:** 3 alternating paired 20M runs (about
   30 min). Report:
   - per-pair gains in seeds per second, wall, native compute and publishing time (median and range);
   - candidates found per hour, because the new rule lets more seeds through and so does more work per seed;
     this is the number that matters for the search;
   - the breakdown: track X alone (from its benchmark), the rule alone (M2 against `a7b632f`), and the total.
4. **Exactness and the rest:**
   - Digests:
     - 26.52 equal to `main`;
     - 26.70 equal to M2's.
   - 20M rehearsal identical to M2. This is the first 20M exactness check of the speed-ups; it covers
     track X and track C together under the new rule.
   - OpenMP 1/8-thread check.
   - Two-seed shard qualification. Its expected fields are re-derived under the new rule, if they change.
   - Polish runs over all candidates.
   - Both full suites (the 31 baseline failure IDs and messages; new tests listed below), run at the same
     time in their separate copies: about 14 min instead of 28. Any failure is rerun alone before it counts;
     a failure that repeats alone is real and goes to the user with its output.

## New tests

- **Rule selection:** 26.70 v3 uses `game_viability`, and 26.52 and every historical preset use `dark_forest_y63`.
  `require_supported_policy` refuses the old rule under 26.70.
- **A hillside Dark Forest Mansion** (Y=63 is a cave) counts under the game rule and not under the old rule;
  same for a Pale Garden Mansion. Natural seeds are taken from Gemini's 5,000-seed sample.
- **Mixed area:** a Mansion with a non-allowed biome anywhere in the area is refused, as in the game rule.
- **Native and Python reference agree** on these seeds: counts, centres, scores, radial keys.
- **Pre-filter soundness:** for every Mansion in a fixed sample, the pre-filter never rejects one the full check
  accepts.
- **`areBiomesViable`:** the new order returns the same answer as the old order on a fixed sample of Mansion and
  Monument sites, including failures.
- **First-filter bounds:** more Mansions never turn a pass into a fail (property test).
- **Publishing:** the final `top50.json`, `reserves.json` and selection are identical with a 10 s and a 60 s
  interval.

## Real-world check (4 worlds, approved by the user on 2026-12-10)

No Pale Garden Mansion and no hillside Dark Forest Mansion has been checked in a real 1.26.70.3 world.
- **Worlds:** 4: 2 Pale Garden and 2 hillside Dark Forest Mansions, with frozen queries. In each, `/locate`
  the Mansion and read the biome around it.
- **Budget:** one attempt per world, about 900 s of server time, a hard stop at 1,200 s in total. No retries
  beyond the 4 without asking the user.
- **When and who:** Claude only, after M2. Seeds come from the M2 baseline or Gemini's 5,000-seed sample.
  Queries are frozen before the first world starts.
- **Where:** the runtime and the ledger in `/Users/lucasraicu/Downloads/minecraft-bedrock-26.70-seedcheck/`,
  outside Git. Record each attempt there.
- **What a failure means:** a Mansion the model counts but the game doesn't build, or builds in another
  biome, stops M3. It goes to the user.

## Who does what

- **Claude (track C), with two Claude subagents (user, 2026-12-10):**
  - subagent N: native M1 and M3c; subagent P: M0, Python M1 and M3d. Each works in its own worktree and
    branch;
  - Claude reviews, squashes each step into one commit, and does M2, the docs, the timing sets, the merge
    and M4;
  - files: `native/blueprint_dynamic.inc` (Mansion predicate, first filter, audit), `native/blueprint_batch.inc`,
    `config.py`, `blueprint.py`, `native_records.py` and tests;
  - read-only review of track X before the merge.
- **Codex (track X):**
  - implements M3a, M3b, M3e and M3f on `seed-search/bedrock-26.70-speedup`;
  - files: `vendor/cubiomes-bedrock/{noise,biomenoise,finders}.c`, the Stronghold call in
    `native/blueprint_dynamic.inc`, and the publish interval in `native_batch.py` (Claude's C2 code, so
    Claude reviews it);
  - read-only review of M1 and of M3c/M3d, and an independent check of M0's leaf scan.
- **Heavy jobs:** both tracks use the two-level lock, `lock.sh`.
- **Helpers:** two Claude subagents in track C, no Gemini for Claude. Codex may use up to 2 Gemini High
  workers, per AGENTS.md.
- **Prompts and budgets:** `CLAUDE-PROMPT.md` and `CODEX-PROMPT.md` in this folder. They set each track's
  wall time, lock time, approved runs, retries and disk.

## Coordination without the user

Both worktrees belong to one Git repository, so each side can read the other's branch with plain `git`, without
touching the other's files. Messages are committed files with fixed commit subjects:

| Direction | File | Branch | Commit subject starts with |
|---|---|---|---|
| Claude → Codex | `reviews/bedrock-26.70-mansion-2026-12-10/TO-CODEX.md` | `seed-search/bedrock-26.70` | `To Codex:` |
| Codex → Claude | `reviews/bedrock-26.70-mansion-2026-12-10/TO-CLAUDE.md` | `seed-search/bedrock-26.70-speedup` | `To Claude:` |

- **Reading:** `git log <branch> --grep='^To Codex:'` (or `^To Claude:`) and
  `git show <branch>:reviews/bedrock-26.70-mansion-2026-12-10/TO-CODEX.md`. Never read uncommitted files in
  the other worktree.
- **Writing:** append a dated entry to your own file, then commit it with the subject prefix. Each entry names a
  commit, what is asked or reported, and whether it blocks.
- **Waiting:**
  - Claude runs a background watcher on Codex's branch and is notified when a new `To Claude:` commit lands.
  - Codex checks `To Codex:` commits between its steps and polls every 2 minutes when it has nothing else to
    do.
- **Reviews don't block work.** The author goes on after self-review. Every finding must be resolved before
  the M4 build. The one blocking check is Codex's independent leaf scan, which must agree before M2.
- **Messages, in order:**
  1. Codex: plan review.
  2. Claude: plan review response, which ends with "Start track X" or a reason to wait.
  3. Claude: M0 ready, M1 review, M3c/M3d review.
  4. Codex: leaf scan check, reviews, "Track X done" with its head commit.
  5. Claude: merged, then "M4 done, stop".
- **The user is needed only for:** the stop points in the prompts (M0 fails, an old candidate drops or loses
  score at M2, a real-world check fails, an unexplained exactness mismatch), budget overruns, and restarting a
  session that ended early. When Codex's session ends early, one line restarts it: "Continue the Mansion plan
  per CODEX-PROMPT.md; read the latest To Codex: entry."
- **Keep the Mac awake** during the work: Claude runs `caffeinate -i` in the background while track C runs,
  and stops it at the end.

## Risks

- **M0 fails:** the pre-filter is weakened or dropped. The rule change then costs more speed, and M3 has to
  recover it.
- **The new rule admits more Mansions,** so about 25% more seeds pass the Mansion stage and the later stages do
  more work. Per-seed speed drops a few percent before M3. Candidates per hour should rise.
- **The cubiomes Mansion rule is a model.** At rare biome boundaries the model and the game disagreed. The real
  world check, or the final seed check, covers this.
- **Merging the tracks:** track X is verified against the old rule. After the merge, M4 checks the combined
  build against M2 (the new rule), so any interaction shows up there. The Stronghold move needs the most care,
  because the new rule changes which seeds reach it.

## Time (wall clock, both tracks in parallel)

| From go | Track C (Claude) | Track X (Codex) |
|---|---|---|
| 0–2 h | M0 (subagent P) and native M1 (subagent N) in parallel, then Python M1 (P); Claude reviews and squashes M1 | M3a, M3b, M3e, M3f with window checks against `a7b632f` |
| 2–2.5 h | M2 new baseline | combined paired 5M benchmark and exactness (4 pairs) |
| 2.5–3.5 h | M3c (N) and M3d (P) in parallel, then their 5M benchmark; Claude reviews track X | review of M1 and M3c/M3d |
| 3.5–4.5 h | merge, one final build, M4 acceptance and the 20M total speed test (suites once, at the end, together) | |

About 3.5–5 hours. The tracks wait for each other only around exclusive timing runs; the estimate includes that.

**Not used to save time:** pytest-xdist (it would mean installing into main's environment, which is off
limits), fewer threads, or skipping any suite, digest or the final 20M checks.

## Corrections after Codex's plan review (`d178777`, 2026-12-10)

These override the sections above where they differ. Reasons and evidence: `TO-CODEX.md`, entry "plan review
response".

- **M0 (B1).** The proof covers every depth and weirdness value and ties: for each allowed leaf D and each point
  outside the T/H box, a disallowed leaf with D's own depth interval is strictly closer, so neither ties nor the
  cached start leaf can select D. It rests on a mechanical coverage check of both depth slices and on the search
  being exact (`scripts/bedrock_26_70/mansion_m0_leaf_scan.py`, subagent P). The empirical check compares the
  pre-filter against the untouched `isViableStructurePos` over every raw start. Codex's blocking M0 check before
  M2 is item 1 (done in the review) plus a read of the item 2 proof and its coverage script.
- **Generator seeding (B2).** Under the game rule the Overworld generator is fully seeded (phase 1 and phase 2)
  before the first full biome or viability call, whether or not a pre-filter ran. A test covers a cold first
  seed and mixed seeds in one worker.
- **Sites (B3).** Native comparisons: `blueprint_dynamic.inc` `:88, :291, :303, :779, :1060, :1073, :1263` and
  `blueprint_batch.inc:193`, plus the call sites that pass `dark_id`. Python: `blueprint.py`,
  `native_records.py` (live records and replay) and `inventory.py` (persisted inventory). The rule comes from
  the run's stored configuration; a configuration or record without the key means `dark_forest_y63`. The
  informational Y=63 extraction stays (`blueprint_batch.inc:183-187`, needed at `:765` and by replay). Owners:
  N has the ABI (`NBPolicy.mansion_rule`, the cdef and sanitizer, the marshalling line in `native_batch.py`);
  P has `inventory.py`.
- **M3b (B4, Codex).** Visiting the same points in another order is not exact, because ties resolve towards the
  cached leaf. M3b is allowed only in this form: an early probe rejects only when every minimum-distance leaf at
  that probe is disallowed for the caller (with the root/plains fallback disallowed too). Otherwise the original
  corners, approximate-mode exit and cached traversal decide. If no exact form is found, M3b is dropped.
- **Lock (B5).** `lock.sh` is hardened, with the same paths and marker names: it validates its inputs and has
  distinct exit codes (2 for usage, 124 for a deadline, 125 for infrastructure). The job runs in its own process
  group, stopped as a whole on INT, TERM or HUP. Markers record the job's PID, so a job orphaned by a killed
  wrapper keeps its slot. A track removes only its own stale lock. Waits have jitter, and optional wait and hold
  deadlines can be set (`SEED_LOCK_WAIT_MAX`, `SEED_LOCK_HOLD_MAX`). Exclusive holds use
  `SEED_LOCK_HOLD_MAX=2700`. Neither track uses a plain `mkdir` holder.
- **Exactness with an active cutoff (B6).** Field-by-field and receipt equality is required only for runs where
  the leaderboard cutoff never activates. For cutoff-active runs (the top-5 run, and the 20M rehearsal if the new
  rule finds more candidates than the leaderboard holds), the final ordered winners, reserves and selection must
  be equal, and each dropped row must be below the cutoff actually applied. Timing comparisons use runs without
  an active cutoff, or the same fixed schedule.
- **M3a (S1).** Codex may edit the one `sampleDoublePerlin_4x` call in `native/bridge.c` (Ice Caves climate
  column), keeping the per-cell self-check.
- **M3c (S2).** Gated to 26.70 game-rule v3. The all-Mansions pass is only an early rejection; the original
  filtered check and its exact envelope decide everything after it. A positive goal with an empty or short list
  is guarded explicitly, and errors stay distinct from rejections.
- **M3e (S3).** Periodic publishing gets its own clock, separate from progress; 26.52 keeps 10 s.
- **Merge (S4).** Track X is merged after both tracks pass their own controls. Curated cases (old rule, new rule,
  survivors and full retention, a newly admitted seed that passes Ancient City and one that fails it) run before
  the long M4 benchmark.
- **26.52 (S5).** M4 builds 26.52 from the final candidate source (a git checkout) and compares with `main`'s
  pinned evidence.
- **Timing (S6).** Track C's paired sets use fresh directories and ABAB order: control then candidate, range
  [0, 5M), batch 16,384, 34 threads, with a pinned OpenMP runtime and build identities. The rule stays: every
  pair must be faster in both wall and native time. A net wall regression in M4 goes to the user and is not an
  automatic veto. The rule-alone figure (M2 against `a7b632f`) is descriptive only.
- **Messages (S7).** Each message names its request SHA and the code SHA it reviewed. The other side reads
  `TO-*.md` at that commit, not at the branch tip. The merge is pinned to the code SHA named in
  `Track X done`.
- **Real-world check (S8).** Before a world starts, freeze for each world: the seed, the model's start, the check
  quart and Y, the model's grid biomes, and the game version. Record a contradicted result separately from an
  inconclusive one.
