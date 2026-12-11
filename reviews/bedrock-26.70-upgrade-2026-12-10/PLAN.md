# Personal seed search: Bedrock 26.52 → 26.70.3 check and upgrade

December 10, 2026. Branch `seed-search/bedrock-26.70` (worktree
`/Users/lucasraicu/Downloads/minecraft-seed-search-26.70`), branched from `main` at `c219719`.

## Goal and scope

The Christmas server will run stock **BDS 1.26.70.3**, a normal world, no experimental toggles.
The personal search (`dynamic-envelope-2048-v3`) is locked to **Bedrock 26.52 / BDS 1.26.52.3 /
predictor model MC_26_50** (`src/seed_search/realm/config.py`, `src/seed_search/config.py`).
This work decides whether that predictor is still valid for 26.70.3. If it is, it moves the
personal search to a separate 26.70 profile.

Personal search only. The public catalog, its saved worlds and the server add-ons stay on their
current versions and are not changed here. The GPU plan is separate and unchanged.

User approval (December 10): write this plan, download the official 1.26.70.3 server and run up
to 14 test worlds in Docker on the iMac; update the personal search if the check passes.

## How old and new versions stay separate

| What | 26.52 (unchanged) | 26.70 (new) |
|---|---|---|
| Code | `main` branch, both existing checkouts | `seed-search/bedrock-26.70` branch only |
| Config | existing `game` block, MC_26_50 | new separate 26.70 profile, added only after the check passes |
| Fixtures/evidence | `fixtures/bedrock-26.52/` | `fixtures/bedrock-26.70/` |
| Scripts | existing BDS tools | `scripts/bedrock_26_70/` |
| Server binaries, test worlds | `bedrock-verification-setup/` | `/Users/lucasraicu/Downloads/minecraft-bedrock-26.70-seedcheck/` (outside Git) |
| Search runs | existing run roots | a new run root; never resumes a 26.52 run |

Old results keep their 26.52 meaning. Nothing is relabeled as 26.70-verified.

## Evidence so far (no game time used)

- Official zips downloaded and hashed:
  1.26.70.3 `495b0440…0fb`, 1.26.52.3 `f6348d84…1c6`. The fresh 1.26.52.3 download is
  identical to the cached copy the predictor was validated against (same zip and binary hash).
- **Data-file diff, 26.52.3 → 26.60.6 → 26.70.3:** every vanilla world-generation data file
  (structures, worldgen, features, feature rules, biomes, spawn groups) is byte-identical across
  all three versions. The only additions are newer *abandoned camp* building templates
  (337 files in 26.60, 28 in 26.70). The personal search does not score abandoned camps.
- Limit: biome noise, terrain and structure placement are compiled into the server binary, not
  data files. The data diff cannot rule out a change there, so the game check below is required.
- The Mojang changelog pages timed out; the BDS `release-notes.txt` is boilerplate only.

## Paired game check

Run the same frozen queries on fresh normal worlds in **both** 1.26.52.3 and 1.26.70.3, then
compare the two games directly. If they agree, the predictor's existing 26.52 accuracy carries
over unchanged; if they differ, the differences show exactly which features changed.

- Frozen cases: `fixtures/bedrock-26.70/paired-check/cases.json`, SHA-256 `e8f2077a…137`,
  written by `scripts/bedrock_26_70/make_cases.py` before any world ran.
- 6 seeds: two from the earlier BDS audit, seed 12345, three held-out seeds from SHA-256 labels.
- Per world: `/locate` from two origins for all 12 Overworld structure types the personal policy
  uses (village, mansion, monument, stronghold, temple, ancient city, trial chambers, ruined
  portal, shipwreck, mineshaft, outpost, buried treasure) and both Nether types (fortress,
  bastion) = 28 queries; biome id and block at 46 points: 8 Overworld columns at y 63, 0, −16,
  −32, −48 (surface plus the four cave planes the search samples) and 2 Nether columns.
- Harness: `scripts/bedrock_26_70/paired_worlds.py` (image build, one world per run, budget
  ledger) and `compare.py`. Same Ubuntu base image for both versions; only the BDS folder differs.

### Budget (as approved)

At most 14 world attempts, 180 s each, 2,520 s total, one BDS process at a time, 8 GiB new
disk. Plan: 6 seeds × 2 versions = 12 worlds, 2 spare for a failed start. Failed attempts count.
The ledger is `budget-ledger.json` in the runtime folder.

## Decision rule

- **All answered queries identical:** the predictor is as valid for 26.70.3 as it was for
  26.52.3 on everything measured. Add a separate 26.70 personal profile that reuses the MC_26_50
  algorithm, with this evidence recorded as its provenance. Keep the known 26.52 limitations.
- **Any difference in a feature the personal search uses:** do not switch. Record the
  differences. Fallback for Christmas: search with the current predictor and check the top seeds
  directly in real 26.70.3 worlds before choosing one.
- Unanswered queries are *unknown*, never counted as matching.

## Limits of this check

Six seeds and a fixed set of points are a strong sample, not a proof for every seed. The
locate command reports the nearest structure, not every structure. Predicted results are not
game certification. Players and the eventual Christmas world itself should still be checked
in-game.
