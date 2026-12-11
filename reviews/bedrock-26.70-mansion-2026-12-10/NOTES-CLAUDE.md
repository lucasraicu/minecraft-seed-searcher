# Track C notes (Claude)

Progress log for track C of [PLAN.md](PLAN.md), per [CLAUDE-PROMPT.md](CLAUDE-PROMPT.md). Branch
`seed-search/bedrock-26.70`, worktree `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70`. Local commits only.
Run output: `runs/bedrock-26.70/mansion-track-c/` (ignored by Git).

## Status

| Step | Status |
|---|---|
| M0 proofs | **passed**: items 1, 2 and 4 (`a6ecac9`, `68b4e0e`); Codex reviewed 1 and 2 |
| M1 rule | **committed**: code in `eb7196b` (swept in by mistake under a `To Codex:` subject), tests, fixes and docs in the M1 commit |
| M2 baseline | running at handoff (see TO-CODEX.md, HANDOFF entry) |
| M3c / M3d | WIP on mansion/m3c, mansion/m3d (subagents stopped) |
| Track X merge | Track X done (171dba0); not merged |
| M4 | not started; Codex takes over (user, 2026-12-10 23:25) |

## Log

- 2026-12-10 22:3x: go from the user. `caffeinate -i` and a watcher on `seed-search/bedrock-26.70-speedup`
  (`^To Claude:`) started. Subagent worktrees `-c-native` (`mansion/c-native`) and `-c-python`
  (`mansion/c-python`) already existed, clean, at `8b7ffbb`; the later commits on this branch touch only the
  review docs, so they were left there. Subagents N and P started with the briefs in
  `runs/bedrock-26.70/mansion-track-c/BRIEF-COMMON.md` and their prompts.
- Ownership detail not in the prompt: the new `NBPolicy.mansion_rule` field needs `native/blueprint_batch.h`,
  `scripts/sanitize_blueprint_batch.py` and the one policy line in `native_batch.py` (`:185`); these go to N.
  Codex's part of `native_batch.py` is only the publish interval, a separate hunk.
- Rule contract given to both subagents: `structures.mansion_rule` set to `game_viability` only in the 26.70
  v3 preset; absent elsewhere, meaning `dark_forest_y63`, so the identity of 26.52 and historical configs does not
  change.
- Control tree for M4's paired runs: detached worktree `minecraft-seed-search-26.70-c-control` at `a7b632f`,
  built in a shared slot (a private build records its absolute path, so a copy would not do).

## M0 (subagent P, reviewed by Claude)

Items 1 and 2 below are P's report, copied unchanged from `mansion/c-python` `a6ecac9` run output
(`runs/bedrock-26.70/mansion-track-c/m0/LEAF-REPORT.md` in the `-c-python` worktree). The script is
`scripts/bedrock_26_70/mansion_m0_leaf_scan.py` on that branch; it comes here with the M1 squash.
Claude's review: Lemma A (exact search, including the warm start and the root/plains column start) and Lemma B
(strict inequality within the same depth slice, with clamping) hold, so ties and depth cannot select an allowed
leaf outside the box. Item 4 (1M seeds) is added when it finishes.

### M0 leaf report: Bedrock 26.70 Mansion pre-filter (subagent P, track C)

Date 2026-12-10. Worktree `minecraft-seed-search-26.70-c-python`, branch `mansion/c-python` (base 8b7ffbb).
Script: `scripts/bedrock_26_70/mansion_m0_leaf_scan.py` (committed). Output:
`runs/bedrock-26.70/mansion-track-c/m0/leaf-scan.json` (full leaf list with boxes) and `leaf-scan.out`.

| Item | Verdict |
|---|---|
| 1. Leaf scan: every allowed leaf inside T in [-1500, 2000], H >= 3000 | **PASS** |
| 2. Nearest-leaf argument: a point with T outside [-1500, 2000] or H < 3000 never resolves to an allowed biome | **PASS** |
| 4. Empirical 1M-seed check | see the end of this file (filled in when the run finishes) |

**Box for the pre-filter: T in [-1500, 2000] and H >= 3000 (integer units, x10000), i.e. exactly
the existing `isDarkForestPossible` test.** It must be evaluated at the chunk-centre quart
(qx, qz) = (((x>>4)*16+8)>>2, ((z>>4)*16+8)>>2), not at the Voronoi cell of (x, 63, z).

#### Setup facts checked in the code

- 26.70 Overworld: `ss_create` (native/bridge.c:66-81) does `setupGenerator(MC_26_50)`, then under
  `SS_BEDROCK_2670` sets `overworld.bn.mc = MC_26_60` before `applySeed`. `climateToBiome`
  (biomenoise.c:1518-1592) selects `btree266` when `mc >= MC_26_60`. Table: `tables/btree266.h`
  (order 6, steps {1555, 259, 43, 7, 1, 0}, 9331 nodes, 7776 leaves, 150 parameter pairs).
- Game Mansion check (finders.c:1860-1884): `g->mc = MC_26_50 (29) >= MC_1_21_60 (25)`, so the allowed
  set is dark_forest (29), dark_forest_hills (157), pale_garden (186). Confirmed. `isViableStructurePos`
  sets `approx = 0` (finders.c:1584), so the full grid is always checked.
- `areBiomesViable(g, sampleX, height+23, sampleZ, 32, ...)` with sampleX = (x>>4)*16+8: quart range
  x1 = (sampleX-32)>>2 = 4*(x>>4)-6 .. x2 = (sampleX+32)>>2 = 4*(x>>4)+10; the chunk-centre quart
  sampleX>>2 = 4*(x>>4)+2 is in the range (same for z), so it is one of the 17x17 grid points, which are
  sampled by `sampleBiomeNoise(&g->bn, NULL, qx, y, qz, &dat, 0)` (finders.c:812-821).
- T and H do not depend on y: `sampleBiomeNoiseCore` (biomenoise.c:1206-1260) takes the shift from
  `sampleDoublePerlin_4x(NP_SHIFT)` at (x,0,z) and (z,x,0), px = x + 4*shift0, pz = z + 4*shift1, then
  `t = sampleDoublePerlin(T, px, 0, pz)`, `h = sampleDoublePerlin(H, px, 0, pz)`, stored as
  `(int64_t)(10000.0F*t)` with t a float. y enters only the depth parameter. `isDarkForestPossible`
  (biomenoise.c:948-968) performs the identical shift, float conversion and integer truncation at
  (qx, qz). So `isDarkForestPossible(bn, qx, qz)` sees exactly the T and H the full check uses at the
  chunk-centre grid point, for any quart y.
- Distance (`get_np_dist`, biomenoise.c:1453-1469): 6 dimensions (T, H, C, E, depth, W; no offset
  dimension in this table), per-dimension distance to the closed interval, squared, summed, in
  uint64. Parameter values here are bounded far below 2^30 (noise amplitude ~1-2, depth from quart y
  in the hundreds), so no overflow.

#### Item 1: leaf scan (PASS)

Agrees with Codex's independent decode (7,776 leaves; 172 Dark Forest, 0 Dark Forest Hills, 40 Pale
Garden; all T in [-1500, 2000], H in [3000, 10000]).

212 allowed leaves: dark_forest 172, pale_garden 40, dark_forest_hills 0 (no Hills leaf exists in the
table). Every one has T = [-1500, 2000] and H = [3000, 10000] exactly. Depth intervals: [0,0] (86 dark
forest + 20 pale garden) and [10000,10000] (86 + 20). Tightest box containing all of them:
T [-1500, 2000], H [3000, 10000], C [-1900, 10000], E [-10000, 10000], depth [0, 10000],
W [-10000, 10000]. The full list with all six intervals is in `leaf-scan.json` (`item1.allowed_leaves`).

#### Item 2: nearest-leaf argument (PASS)

Mechanical premises (all from `mansion_m0_leaf_scan.py`, output in `leaf-scan.json`):

- (S) Structure: walking the nodes with get_resulting_node's exact child rule (`do { step =
  steps[depth]; depth++; } while (idx+step >= len)`, children `inner, inner+step, ...` up to `order`,
  stop when `>= len`, leaf when `steps[depth] == 0`): every walk leaf is a 0xFF node, every one of
  the 7776 0xFF nodes is reached exactly once, and each of the 1554 non-root inner nodes' box contains
  each child's box in all 6 dimensions. No problems reported.
- (C) Coverage: for each depth interval Z of an allowed leaf (Z = [0,0] and [10000,10000]; the table
  has no offset dimension, so (depth interval, offset) pairs are just these two), the slice of leaves
  with exactly depth interval Z (3795 and 3976 leaves; the slice "depth interval contains Z" is the
  same set and was checked too) covers every integer point of its
  bounding box R = T[-10000,10000] x H[-10000,10000] x C[-12000,10000] x E[-10000,10000] x
  W[-10000,10000] (exact recursive split on box boundaries, integer closed intervals).
- (M) Margins: R_T.lo = -10000 < -1500, R_T.hi = 10000 > 2000, R_H.lo = -10000 < 3000; every allowed
  leaf lies inside its slice's R.

**Lemma A (exact search).** `get_resulting_node(np, bt, idx, alt, ds, depth)` returns a leaf of
minimum distance among the leaves under idx whose distance is < ds, or `alt` if there is none. Proof
by induction over the walk: a child is skipped only if its box distance >= the current best ds; by (S)
its box contains every descendant leaf box, so every leaf below it has distance >= ds and cannot be
strictly better. Otherwise the recursive result (passed the current best as alt) replaces the best only
when strictly closer. Hence:
- cold start (`dat == NULL`; `get_resulting_node(np, bt, 0, 0, UINT64_MAX, 0)`): a minimum-distance
  leaf (ties go to the first in walk order);
- warm start (`dat != NULL`, alt = *dat, ds = dist(alt)): if alt is a leaf, the result is a
  minimum-distance leaf (alt kept on ties). If alt = 0 (the root; `areBiomesViable` starts each column
  with `dat = 0`), the result is either a minimum-distance leaf or index 0, whose biome byte is
  `(0x0001FFFFFFFFFFFF >> 48) & 0xFF = 1 = plains`. (Observation, not used by the proof: node 0's
  parameter indices are 0xFF, beyond the 150-entry parameter array, so `get_np_dist(np, bt, 0)` reads
  out of bounds. This is upstream cubiomes behaviour; whatever value it reads, the result is either a
  minimum-distance leaf or plains.)

Ties exist (Codex: (250,3000,-1100,2500,0,-9667) is at distance 0 from leaf 230, dark forest, and leaf
227, beach), so the argument below uses only strict inequalities; it holds for every value of C, E,
depth and W, whatever block Y and the local spline give for depth.

**Lemma B.** Let P be any integer point with P_T outside [-1500, 2000] or P_H < 3000, and D any allowed
leaf. Then there is a non-allowed leaf L with dist(P, L) < dist(P, D).

Proof. Let Z be D's depth interval and R its slice box. Let Q = clamp of (P_T, P_H, P_C, P_E, P_W) to
R. By (C) some leaf L of the slice contains Q. Per dimension:
- depth: L's interval contains Z, so dist_depth(P, L) <= dist_depth(P, D).
- k in {T, H, C, E, W}: if P_k is in R_k, L contains P_k, distance 0. If P_k > R_k.hi, L contains
  R_k.hi, so dist_k(P, L) <= P_k - R_k.hi <= P_k - D_k.hi = dist_k(P, D) (D inside R by (M)); same
  below R_k.lo. So dist_k(P, L) <= dist_k(P, D).
- strictness, case P_T > 2000: D_T.hi <= 2000 (item 1), so dist_T(P, D) = P_T - D_T.hi > 0. If
  P_T <= R_T.hi, dist_T(P, L) = 0. Otherwise dist_T(P, L) <= P_T - R_T.hi < P_T - 2000 <=
  dist_T(P, D) since R_T.hi > 2000 by (M). The cases P_T < -1500 and P_H < 3000 are symmetric
  (D_T.lo >= -1500 > R_T.lo; D_H.lo >= 3000 > R_H.lo).
Summing the squares, dist(P, L) < dist(P, D). L is not allowed: Q_T = clamp(P_T) is outside
[-1500, 2000] when P_T is (R_T strictly contains [-1500, 2000]), or Q_H < 3000 when P_H < 3000
(R_H.lo < 3000), and L contains Q, so L's T interval is not inside [-1500, 2000] or its H.lo < 3000,
while by item 1 every allowed leaf has T inside [-1500, 2000] and H.lo >= 3000. QED.

**Theorem.** If T or H at a quart (qx, qz) is outside the box, `climateToBiome` returns a non-allowed
biome there for every depth value, cold or warm start. By Lemma B no allowed leaf has minimum
distance, so by Lemma A the result is a non-allowed leaf or plains. Consequently: if
`isDarkForestPossible(bn, qx, qz)` fails at the chunk-centre quart, the Mansion's 17x17 grid contains a
non-allowed point and `isViableStructurePos(Mansion)` returns 0 (it may fail even earlier, at a
corner). **The pre-filter is a necessary condition for the game rule.**

Randomised cross-check (same script, Python port of get_resulting_node, cold start): 28,409 random
points outside the box (depth biased to 0 and 10000): 0 resolve to an allowed biome.

#### Item 4: empirical 1M-seed check

**PASS** (`scripts/bedrock_26_70/mansion_m0_check.c`, `mansion/c-python` `68b4e0e`; output copied to
`runs/bedrock-26.70/mansion-track-c/m0/check-1m.json`). Seeds are indices [0, 1M) with run key 0, mapped as
`seed_from_index` does. Each seed is fully seeded with `applySeed`, as in `nb_eval`. Every raw Mansion start
in [−2000, 1999]² is checked: the pre-filter at the chunk-centre quart against the untouched
`isViableStructurePos(Mansion, …)`. 34 threads, one shared slot. The first attempt failed to link
(infrastructure) and was rerun once.

| Count | Value |
|---|---:|
| Mansion starts | 10,365,203 |
| accepted by the full check | 62,608 (seeds with one or more: 60,577) |
| passed by the pre-filter | 400,236 |
| **pre-filter rejects, full check accepts** | **0** |
| T/H of the pre-filter differing from `sampleBiomeNoise` at the same quart | 0 |
| centre T/H exactly on a box edge | 5,492 |
| full accepts with Dark Forest at (start, 63) | 50,215 |
| full accepts with Pale Garden at (start, 63) | 1,599 |
| full accepts with another biome at (start, 63) (hillside: a cave or other biome at Y=63) | 10,794 |

So about 20% of the Mansions the game model accepts (12,393 of 62,608) were dropped by the old rule.

**Qualification (Codex, `1bbcff4`).** At each column start `areBiomesViable` passes `dat = 0`, and
`get_np_dist` then reads node 0's parameter indices (255) beyond the 150-entry array. This is undefined
behaviour in C, inherited from upstream cubiomes and present before this plan. The proof covers every value
that read can return: the result is then a minimum-distance leaf or plains. It does not cover what a compiler
might make of the undefined read itself. The empirical check ran the same compiled code as the search.

Codex reviewed items 1 and 2 (`1bbcff4`): the slice and clamp lemma and the tree lemma are sound, and a rerun of
the table script reproduced the coverage results.

## M1 (rule)

- **Squash:** `mansion/c-native` `c9aecf3` with `git merge --squash`, then `mansion/c-python` `f2ac610`
  applied as a diff to the index. Every staged file was checked byte for byte against its branch; the
  branches share no file.
- **Commit mistake:** `git commit` for the `To Codex: vendor/backend.json approved` message (`eb7196b`)
  also took the staged M1 code. The content is exactly the reviewed squash. It was left in place, with no
  amend, reset or rebase, because Codex may already have read that SHA. M1 is therefore the range
  `4812b37..<M1 commit>`. Message files are now committed by path.
- **Review:** N added the predicate at every site Codex listed, kept the old rule bit-identical, and seeds the
  generator fully before `nb_pair` under the game rule. The pre-filter is at the chunk-centre quart.
  P takes the rule from the run's stored configuration in `blueprint.py`, `native_records.py` (live records and
  replay) and `inventory.py`. The key is absent for 26.52 and historical presets, so their config hashes are
  unchanged.
- **N's finding:** the pre-filter narrows the first filter's envelope. Without it (phase 1), 3 of the 29
  leaders had a different coarse centroid (`centroid_unrefined`, `sweep_score`). Their refined centres, scores
  and radial keys were identical. M2 is taken from M1, with the pre-filter. M3c keeps the filtered envelope
  for every later use (Codex S2).
- **P's early data:** the 29 C6 leaders, re-evaluated by the Python reference under both rules, have the
  same centres, scores and radial keys. Each has one Dark Forest Mansion.
- **Targeted tests on the combined tree** (26.70, build of the squash, `runs/.../m1/targeted-2670.*`):
  406 passed, 3 failed, 6 skipped. All three are explained and fixed or cleared:
  - `test_policy_marshalling[None-0]` (N's new test) assumed the preset had no key; P's side adds it. The
    test now removes the key for its "absent" case.
  - `test_native_refinement_parity.py::test_count_raster_respects_filtered_mansions_and_custom_goals`
    encodes the old rule, where a Pale Garden Y=63 witness is filtered out. It now pins the old rule
    explicitly and has a game-rule twin, in which the Pale Garden Mansion counts and native equals the Python
    rank with the full inventory. Both pass.
  - `test_2670_campaign.py::test_partition_matches_single[16520635-6705-1]`: "Wrong checkout or stale
    campaign sources". The shard launcher refuses a checkout whose sources differ from the commit, and M1 was
    uncommitted during the run. It is rerun on the clean commit (result below).
- **Docs:** `MASTER_SEED_BLUEPRINT.md` (Mansion row), `README.md` (biome gate paragraph), `RESULTS.md` §2
  and §9, and the `dynamic.py` docstring.
