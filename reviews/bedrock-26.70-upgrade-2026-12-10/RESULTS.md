# Personal seed search on Bedrock 26.70.3: results

December 10, 2026 · branch `seed-search/bedrock-26.70` (worktree
`/Users/lucasraicu/Downloads/minecraft-seed-search-26.70`, from `main` at `c219719`) ·
plan: [PLAN.md](PLAN.md)

## Answer

The personal search (`dynamic-envelope-2048-v3`) now has a separate **Bedrock 26.70 profile**
for BDS **1.26.70.3** (normal world, no experiments). It was checked in 23 real 1.26.70.3
worlds across 22 distinct seeds. The frozen 120-seed 26.52 prediction digest matches `main`. Known limits
are in section 9.

- **What changed in the game:** 1.26.70.3 generates **Ice Caves**, an underground biome below cold
  regions; 1.26.52.3 does not.
  - Mojang's 26.60 changelog introduced Ice Caves, and the name is already in the 1.26.60.6
    server program. Normal 26.60 worlds were never tested here.
  - Some ocean monuments, shipwrecks and trial chambers that exist in 1.26.52.3 are missing in
    1.26.70.3, on the same seeds.
  - The missing sites have Ice Caves near or below them. Mojang's notes do not mention these
    losses, so the drop rules below are reconstructed from the world checks.
- **What the 26.70 profile does:** it uses the newer biome table, which adds Ice Caves. It drops
  monuments and shipwrecks that have Ice Caves close below, using two rules fitted on labelled
  worlds and then tested on held-out worlds. It scores Ice Caves as a 25-point luxury biome.
- **Evidence:** 37 real worlds in 5 batches. Each batch's queries were frozen before its
  worlds ran. Where the two predictors disagree, the game followed 26.70 every time for trial
  chambers (26/26), monuments (10/10), villages (6/6), strongholds (3/3), outposts and buried
  treasure. The final shipwreck rule wrongly kept 2 of 40 sites in the reused verification data.
  All 71 kept sites were found on the two independent holdout seeds, where the rule dropped 7 of 78 real wrecks.
- **Blocks read in the last world:**
  - Monuments: at 4 sites that 1.26.70.3 drops, the probes found no monument blocks. They detected monument blocks at all 3 kept controls.
  - Ice Caves: present as predicted at all 8 dropped sites (48/48 reads).
  - Shipwrecks: only partly confirmed. The probe missed both kept wrecks, which rest on
    icebergs far above the sea floor. The saved world shows no wreck blocks, at any height, in
    the 4 chunks it kept from 3 dropped sites.
- **Effect on the search:** over the same 20M seeds, both profiles find the same 29
  candidates. Under 26.70, 11 of them score higher because of Ice Caves, and the top-10 order
  changes.
- **Speed:** about 5% slower than 26.52 (75.3k vs 79.6k seeds/s on 1M seeds, 34 threads).

## 1. What changed between 1.26.52.3 and 1.26.70.3

Paired check: the same frozen queries on fresh normal worlds in both versions, 6 seeds
([paired-check/](../../fixtures/bedrock-26.70/paired-check/)).

| Measured | Identical | Different |
|---|---|---|
| `/locate` answers (12 Overworld and 2 Nether types, 2 origins, 6 seeds) | 161 | 7 (4 monument, 3 shipwreck) |
| Biome and block at 46 points × 6 seeds | 264 | 12 (all became `ice_caves`) |

- All 12 changed points are at Y 0 to −48 under cold biomes.
- Compared the endpoint ZIPs `downloads/bedrock-server-1.26.52.3.zip` and
  `downloads/bedrock-server-1.26.70.3.zip` in the seedcheck runtime directory (§8).
  Under `behavior_packs/vanilla_1.26.50/__brarchive/`, the members `biomes.brarchive`,
  `features.brarchive`, `feature_rules.brarchive`, `structures.brarchive` and all 40
  `structures/**/*.brarchive` files (recursive, including direct children) had identical
  names and bytes. The newer ZIP adds versioned vanilla packs, including Ice Caves biome
  and feature-rule data. This comparison covers the named ZIP members only.
- The cubiomes preview model `MC_26_60` matched 274 of 276 points in 1.26.70.3. It got all 12
  Ice Caves points right and 2 Nether points wrong, because the real Nether did not change.
  The current model `MC_26_50` matches 1.26.52.3 on 276/276.
- Conclusion: take only the Overworld biome table from `MC_26_60`; keep everything else as
  `MC_26_50`.

## 2. What the 26.70 profile does

1. **Overworld biomes:** the `MC_26_60` biome table (adds Ice Caves). Nether biomes, structure
   placement and structure validity stay on the verified `MC_26_50` code. Of trial chambers, mineshafts and strongholds, only trial chambers use this biome viability check.
   A change in the biome table alone does not establish a corresponding mineshaft or stronghold rule.
   **Woodland Mansion (Mansion plan, 2026-12-10):** a Mansion counts when the game's own viability rule
   accepts it: Dark Forest or Pale Garden over the 32-block area around the chunk centre
   (`structures.mansion_rule: game_viability`, set only in the 26.70 v3 preset). The search's former extra
   requirement, Dark Forest at the start at Y=63, is gone under 26.70. It wrongly dropped hillside Dark Forest
   Mansions, where Y=63 is a cave, and Pale Garden Mansions. Under 26.52 and every historical preset the key
   is absent and the old rule applies. The Y=63 biome is still recorded, as information only. See section 13.
2. **Ice Caves rules for monuments and shipwrecks** (`native/bridge.c`). The scan covers every
   4-block biome cell inside the radius, up to Y 63.
   - Monument: dropped when Ice Caves reach **Y ≥ −4 within 28 blocks** of its site.
   - Shipwreck: dropped when Ice Caves reach **Y ≥ 4 within 20 blocks** of its site.
3. **Scoring:** Ice Caves is a v3 luxury biome worth **25 points**, the same as Ice Spikes.
   - It is witnessed on the Y 0 and Y −48 cave planes inside the window, never on Y 63.
   - Like every luxury, it counts toward the variety bonus: +10 at 5 distinct luxuries, +25 at 7.
   - Python (`realm/blueprint.py`) and native (`blueprint_dynamic.inc`, bit 10) score it the same.
   - Under 26.52 no Ice Caves exist, so 26.52 scores do not change.
4. **Separation:**
   - The profile is fixed when the native modules are built, and is recorded in every private
     build's `identity.json`.
   - Configs, builds and runs from the other profile are refused.
   - The 26.70 config pins BDS 1.26.70.3.
   - The public catalog and the in-search BDS adapter refuse to run under 26.70.
   - Evidence lives in `fixtures/bedrock-26.70/` and tools in `scripts/bedrock_26_70/`;
     `fixtures/bedrock-26.52/` keeps its original meaning.

## 3. Real-world checks

For the verification batch, a site matched when the greater absolute X or Z offset from the
query origin was within its frozen tolerance. The tolerance was 4 blocks for monuments and
wrecks, 12 for treasure and mineshafts, 32 for desert pyramids and jungle temples, 64 for
trial chambers and mansions, and 48 for villages, outposts, ruined portals, ancient cities,
strongholds, fortresses and bastions. Generic `temple` answers cannot identify the subtype.

| Coverage | What the completed worlds measured |
|---|---|
| Overworld Y 160 | Absent from the first paired survey. Later verification includes 15 points on eight seeds. |
| Ocean ruins, igloos, swamp huts, trail ruins | No subtype-specific in-game validation. |
| Treasure bastions | Bastion locates did not establish the treasure subtype. |
| Structure footprints | Selected probes and saved chunks cover parts of buildings. Full footprints remain unmeasured. |
| Early search filters | Finalist checks cannot count good seeds rejected upstream. The false-negative rate is unmeasured. |

| Batch | Worlds (1.26.52.3 + 1.26.70.3) | Purpose | Frozen cases (SHA-256) |
|---|---|---|---|
| Paired check | 6 + 6 | Did generation change? | `paired-check/cases.json` (`e8f2077a…`) |
| Calibration | 6 + 6 | Label monuments and shipwrecks near Ice Caves; fit the rules | `calibration/cases.json` |
| Verification | 2 + 8 | Held-out test of every kind of predictor disagreement, plus controls | `verification/cases.json` (`97b1a539…`) |
| Shipwreck holdout | 0 + 2 | Held-out test of the final shipwreck rule | `shipwreck-holdout/cases.json` (`10d73678…`) |
| Physical check | 0 + 1 | Read the blocks at dropped and kept monument and shipwreck sites | `physical-check/cases.json` (`e7bad055…`) |

### Calibration (rules fitted here)

- **Monuments:** 31 found in both versions and 13 found only in 26.52.3. The rule Y ≥ −4 within
  28 blocks separates all 44. Another 4 were missing in both versions, so they say nothing
  about the rule.
- **Shipwrecks:** 141 labelled sites from calibration and verification, frozen in
  [shipwreck-rule-sites.json](../../fixtures/bedrock-26.70/calibration/shipwreck-rule-sites.json).
  There were 38 lost sites and 103 present ones.

  | Shipwreck rule | Lost sites vetoed | False keeps | Real wrecks dropped |
  |---|---|---|---|
  | Y ≥ 4 within 12 (first rule) | 36/38 | 2 | 11/103 |
  | **Y ≥ 4 within 20 (final)** | **38/38** | **0** | 16/103 |
  | Y ≥ 4 within 28 | 38/38 | 0 | 25/103 |

### Verification (537 sites, 196 biome points)

Sites where the 26.52 and 26.70 predictors disagree:

| Type | Sites | Game followed 26.70 |
|---|---|---|
| Trial chamber | 26 | 26 |
| Monument | 10 | 10 |
| Village | 6 | 6 |
| Stronghold | 3 | 3 |
| Outpost | 1 | 1 |
| Buried treasure | 1 | 1 |
| Shipwreck (first rule) | 29 | 22 lost; 7 real wrecks dropped |

- Kept sites with Ice Caves nearby were all found: trial chamber 26/26, village 8/8, buried
  treasure 6/6 and monument 4/4.
- **Shipwrecks under the final rule on the reused data:** 38 of 40 kept sites were found, and 24 of 32 vetoed sites
  were absent.
  - The 2 kept sites that were not found have no Ice Caves within 32 blocks. One is also absent
    in 26.52.3; the other's seed had no 26.52.3 world.
  - The first rule's 2 false keeps are vetoed by the final rule.
- **Biome points:**
  - Ice-group points: 128/128 matched the 26.70 prediction. The prediction was Ice Caves at 107 and another biome at 21.
  - Ice Caves reaching Y 63: 4/4.
  - Next to Ice Caves: 16/16.
  - Rare boundary points where the two tables disagree on a non-Ice biome: 32/48 (the 26.52
    table got 16).
- **Paired controls (2 seeds also run in 1.26.52.3):**
  - The 26.52 predictor matched 1.26.52.3 on 156 of 159 sites.
  - 12 trial chambers, 6 monuments and 15 shipwrecks there exist in 1.26.52.3 and are missing
    in 1.26.70.3. The final 26.70 profile predicts all of them as missing. For 2 of the
    shipwrecks, that takes the final rule.
- 6 temple answers were excluded, because a shared temple start may hold another temple kind.
- Among the jointly viable controls, 2 of 15 monuments, 2 of 14 strongholds and
  2 shipwrecks went unlocated. The separate four monument controls selected for nearby Ice Caves
  were all found. The 2 that also have a 1.26.52.3 world are missing there too. These look like
  older predictor misses, not 26.70 changes.

### Shipwreck holdout (final rule, 2 new seeds, 100 sites)

| Group (chosen before the worlds ran) | Sites | Found in 1.26.70.3 |
|---|---|---|
| Kept, with Ice Caves within 20 blocks at Y 0 or −4 | 18 | 18 |
| Kept, with Ice Caves within 32 blocks | 49 | 49 |
| Kept, though a floor-height rule would veto them | 4 | 4 |
| Vetoed; the floor-height rule would keep them | 8 | 6 |
| Vetoed by both rules | 21 | 1 |

- All 71 kept sites exist: no false keeps.
- 7 of the 29 vetoed sites were found. Across the two holdout seeds the rule lost 7 of 78 real wrecks.
- The alternative floor-height rule would have kept 2 sites that do not exist.

### Physical block check (1 world, calibration seed 8461863610616213128)

`/locate` only says whether the game reports a structure. This check read the blocks at 14 of
the seed's calibration sites, in one fresh 1.26.70.3 world (the last approved attempt). The
probes, presence rules and expectations were frozen in
[physical-check/cases.json](../../fixtures/bedrock-26.70/physical-check/cases.json) before the
world ran. Scored results:
[physical-check/results.json](../../fixtures/bedrock-26.70/physical-check/results.json).

| Sites | `/locate` | Structure blocks among the probe blocks | Built? |
|---|---|---|---|
| 4 monuments dropped by 1.26.70.3 (present in 1.26.52.3) | not found | 0 of 40 at each | Absent in sampled columns (4/4) |
| 3 kept monuments | found | 10, 23 and 24 of 40 | Yes (3/3) |
| 4 shipwrecks dropped by 1.26.70.3 (present in 1.26.52.3) | not found | 0 of 160–320 at each | Inconclusive |
| 2 kept shipwrecks | found | 0 of 320 at each | Probe missed them |
| 1 monument both predictors keep but neither version has | not found | 0 of 40 | Absent in sampled column |

- **Monuments:** each probe read every block of the column at the site from Y 39 to 62, and
  Y 39 to 54 five blocks off it. The dropped sites held only water, natural stone, gravel,
  seagrass and packed ice. All four dropped sites had zero monument-marker hits within these columns.
- **Ice Caves:** at all 8 dropped sites, the predicted Ice Caves blocks inside the volume that
  makes the rule veto the site read `ice_caves` (32/32). The blocks above them read the
  predicted ocean biome (16/16).
- **Shipwrecks:** the pre-registered probe detected 0/2 positive controls. The six zero-hit classifications, including the four dropped wrecks, are inconclusive. The probe read heights near the
  estimated sea floor and found neither kept wreck.
- **Saved world (post-hoc, not pre-registered):** the run saved 10 chunks in full. They were
  read offline with `scripts/bedrock_26_70/read_saved_world.py`; results are in
  [saved-chunks.json](../../fixtures/bedrock-26.70/physical-check/saved-chunks.json).
  - Both kept wrecks are inside the probed chunks, but they rest on icebergs. The wreck at
    (−1848, 184) is at Y 47–59, partly on underwater packed ice, over a sea bed at Y 34–36. The
    wreck at (−168, 1368) is at Y 80–88, on an iceberg above sea level. The probe never reached
    those heights.
  - The 4 saved probe chunks of 3 dropped shipwreck sites have no wreck blocks at any height.
    One holds a mineshaft at Y −32 to −25. The other chunks of those sites were not saved, so
    this supports the shipwreck rule but does not prove it.
  - The saved monument chunks agree with the probes: 2,442 monument blocks at a kept site
    (Y 39–60), and none at a dropped one.
  - The monument that both predictors keep but neither version has, at (648, 1160): no
    monument blocks; a trial chamber fills that chunk at Y −34 to −8. This is an older
    predictor miss, not a 26.70 change. The trial chamber is a lead; it was not tested as a cause.
- **Timing:** each one-chunk request took 1.9–3.4 s, including repeat requests to chunks that
  were already generated. To stop cleanly within 180 s, the harness skipped the last
  4 requests (second-pass shipwreck probes). It ran 60 of 64.

## 4. Effect on predictions (404 seeds, 26.52 → 26.70 predictor)

| Type | Change |
|---|---|
| Shipwreck | 284 of 8,465 dropped (3.35%, 126 seeds) |
| Monument | 77 of 2,075 dropped (3.71%, 51 seeds) |
| Trial chamber | 355 of 21,857 dropped (1.62%, 166 seeds) |
| Village | 18 of 5,814 dropped (0.31%, 17 seeds) |
| Stronghold | 11 lost, 4 gained (5 seeds); 37 of 20,000 seeds changed in a wider scan |
| Buried treasure | 17 lost, 1 gained of 50,421 |
| Outpost | 2 of 1,178 |
| Mansion, desert pyramid, jungle temple, ancient city, ruined portal, mineshaft, fortress, bastion | no change |

The [400-seed review comparison](GEMINI-REVIEW.md) included ocean ruins. Seed 195
gained a predicted ruin at (1368, 168), where the new table changes the biome at
Y 63 from beach to ocean. Leaf labels alone cannot identify the winning tree path
at that site. The 404-seed archive above omitted ocean ruins.

## 5. Exactness and regression

The Ice Caves scan computes each column's climate once, which is exact because only depth
depends on Y. It skips biome-tree searches only where a proven-nearer non-Ice leaf rules Ice
Caves out. A per-cell reference scan is kept for tests.

- The fast and reference scans agreed on all 11,790 tested scans and reproduced all 1,976 stored
  tops.
- The per-cell self-check had 0 mismatches over 7.88M cells, including the mirrored biome tree.
- A 20,000-seed full-retention run with the fast scan gave the same records as the reference
  scan.
- The serialized 26.52 predictions match `main` byte for byte in the 120-seed digest. Its Ice
  Caves functions are inert.
- `tests/test_bedrock_profiles.py`: 12 passed and 1 skipped under 26.70. The skipped test is
  26.52-only.
  - It covers profile isolation, the per-cell self-check, fast vs reference scan and the stored
    rule tops.
  - It reproduces all 100 frozen holdout shipwreck predictions and the frozen monument
    predictions.
  - It covers Ice Caves scoring wiring and rescoring, the private-build profile default and the
    26.52-only test list.
- **Full test suites:** same command and exclusions as the `main` baseline, which has 31 known
  failures.

  | Run | Failed | Passed | Skipped |
  |---|---|---|---|
  | 26.52 build of this branch | 31 (the same 31) | 2,415 | 6 |
  | 26.70 | 31 (the same 31) | 2,247 | 174 |

  - 170 of the 26.70 skips are tests of 26.52-only tools, listed with reasons in
    `tests/conftest.py`. They still run unchanged under 26.52.

    | 26.52-only tool | Tests skipped |
    |---|---|
    | In-search BDS adapter | 105 |
    | Historical schema 3/4 configs | 41 |
    | Checked-in 26.52 config files | 19 |
    | Public catalog | 5 |

  - Other tests now run under 26.70 as well. Fixed in the process:
    - Private builds defaulted to 26.52 and are now profile-aware.
    - Three test fixtures had 26.52 pins hard-coded.
    - One golden score is now per profile. Seed −3336796033057908633 scores 402 under 26.70,
      which is 377 plus 25 for Ice Caves, and the native engine and the Python evaluator agree.

## 6. Speed

1M seeds, 34 threads, batch 16,384, survivors retention, iMac Pro (Xeon W-2191B, 18 cores):

| Build | Wall per 1M seeds | Seeds/s |
|---|---|---|
| 26.52 | 12.49–12.65 s | ≈ 79.6k |
| 26.70, first version of the Ice Caves scan | 18.42–18.88 s | ≈ 53.6k |
| 26.70, final | 13.27–13.29 s | ≈ 75.3k |

## 7. Search rehearsal (20M seeds, both profiles)

Indices 0–20M, private OpenMP builds, 34 threads, same settings:

- **26.70 run:** exit 0, 293.6 s wall, 29 predicted candidates.
- **26.52 run:** the final code built for 26.52, with game checks off; also 29 candidates.
- **Candidates:**
  - Both profiles find **the same 29 seeds**.
  - Eleven net scores rose. Eight gained 25, two gained 40 and one gained 35. The last
    seed gained 40 luxury/variety points and lost five shipwreck points.
  - Other differences include:
    - One seed loses 1 of 28 buried treasures, with no score change.
    - One seed picks a different center.
  - 9 of the top 10 are the same seeds, in a different order.
- **Rescore parity:** Python rescoring (`_candidate_rescore`) reproduced the native score, every
  ranking component and the radial key for all 29 candidates of the 26.70 run. The only
  difference is that one field is a list in JSON and a tuple in Python.
- **Independent default Python grid:** all 29 seeds qualified. Seven centers differed from
  native production and one score differed. Seed `-7149491891033172604` scored 440 at
  (928, −960) on the default Python grid and 444 at (936, −960) in production.
- **Exhaustive Python 8-block grid:** of these same 29 published finalists, 27 retained their
  raw score and 24 retained their raw center. Seed `-8282482395026432135` rose from 393
  to 396, and `836108021475490257` rose from 370 to 374. Three further seeds improved
  the radial tie-break at equal score. This comparison covers the published population.

## 8. Budget and provenance

| Batch | 1.26.52.3 | 1.26.70.3 | Wall |
|---|---|---|---|
| Paired check | 6 | 6, plus 1 failed start (harness bug, fixed) | 399.7 s |
| Calibration | 6 | 6 | 73.8 s |
| Verification | 2 | 8 | 363.5 s |
| Shipwreck holdout | — | 2 | 19.1 s |
| Physical check | — | 1 | 165.6 s |
| **Total** | **14** | **24 attempts** | **1,021.8 of 6,840 s** |

- The approved budget is 38 attempts, 180 s each, 6,840 s in total, one BDS at a time and
  8 GiB of disk. All 38 attempts are used; **none remain**.
- Official zips:
  - 1.26.52.3 `f6348d84…1c6` (the copy the predictor was validated against).
  - 1.26.70.3 `495b0440…0fb`.
  - Both images come from one Dockerfile; only the BDS folder differs.
- Runtime, worlds, reports, logs and the ledger (839 MB) are in
  `/Users/lucasraicu/Downloads/minecraft-bedrock-26.70-seedcheck/`, outside Git.
- The flat live test worlds were never used as evidence.

## 9. Limits

- Mojang documents Ice Caves but not the monument, shipwreck or trial chamber losses, so the
  game's exact rule is unknown. "Missing" means the game's own `/locate` no longer reports the
  site. Block reads found no monument markers in the sampled columns at four dropped sites. For
  shipwrecks the block check was only partial (section 3, physical block check).
- The rules are empirical thresholds, not the game's code.
  - The monument rule was fitted on 44 labelled sites and held out on 14.
  - The shipwreck rule was fitted on 141 sites and held out on 100.
  - The final wreck rule had two false keeps on the reused verification data and lost seven real wrecks on the two holdout seeds.
- At rare biome-table boundary points the game matched the 26.70 table at 32 of 48 points.
  At such a point, a surface biome or luxury can be wrong.
- Older predictor misses remain: in the verification worlds, 6 sites predicted by both
  profiles were unlocated within their frozen tolerances.
- `/locate` shows that a structure exists at a site. It does not check the structure's full
  layout.
- Shipwrecks in frozen oceans can rest on icebergs, well above the sea floor and sometimes
  above sea level. The search does not score wreck height.
- In-search automatic game checks (the BDS adapter) are 26.52-only and are off under 26.70.
  Check the final top seeds in real 1.26.70.3 worlds with `scripts/bedrock_26_70/` before
  choosing the Christmas seed. That needs new approval: 1 attempt per seed, and the approved
  budget is used up.
- The Mansion rule follows the cubiomes model of the game's viability check (`isViableStructurePos`). At
  rare biome boundaries the model and the game can disagree. No Pale Garden or hillside Dark Forest Mansion
  had been checked in a real 1.26.70.3 world before section 13's check.
- Predictions are not certification. The final world should still be checked in game.

## 10. Build and run (26.70 worktree only)

The two packaged extensions and the private OpenMP prototype must be built from the campaign checkout on each
machine, with that machine's interpreter and OpenMP installation. The OpenMP prefix has `include/omp.h` and the
host runtime at `lib/libomp.dylib` (macOS) or `lib/libomp.so` (Linux). Keep one OpenMP runtime in the worker
process. On the iMac, build under the shared heavy-job lock.

**iMac** (this worktree; its own OpenMP copy from C4, LLVM OpenMP 17.0.6, see
`runs/bedrock-26.70/openmp/PROVENANCE.md`)

```sh
cd /Users/lucasraicu/Downloads/minecraft-seed-search-26.70
export PYTHONPATH=src SEED_SEARCH_BEDROCK_PROFILE=26.70
export PYTHON=/Users/lucasraicu/Downloads/minecraft-seed-searcher/.venv/bin/python
export SEED_SEARCH_OPENMP_PREFIX="$PWD/runs/bedrock-26.70/openmp/install"
export ARCHFLAGS="-arch $(uname -m)"
"$PYTHON" native/build.py
"$PYTHON" native/blueprint_build.py
"$PYTHON" scripts/build_blueprint_batch.py --output runs/bedrock-26.70/native-openmp \
  --openmp-prefix "$SEED_SEARCH_OPENMP_PREFIX" --bedrock-profile 26.70
# one-machine search: the dynamic2048 (v3) preset follows the loaded build (game 26.70, BDS 1.26.70.3, adapter off)
"$PYTHON" -m seed_search --profile dynamic2048 scan --count N --start-index I \
  --output /path/to/new-run --executor native --native-build runs/bedrock-26.70/native-openmp \
  --native-threads 34 --native-batch-size 16384 --retention survivors --prediction-scale
```

**Other macOS machines:** the same, with `PYTHON` and `SEED_SEARCH_OPENMP_PREFIX` set to absolute host-local paths.

**Linux**

```sh
export PYTHONPATH=src SEED_SEARCH_BEDROCK_PROFILE=26.70
export PYTHON=/absolute/path/to/venv/bin/python
export SEED_SEARCH_OPENMP_PREFIX=/absolute/host/local/openmp
unset ARCHFLAGS
export CC=clang
"$PYTHON" native/build.py
"$PYTHON" native/blueprint_build.py
"$PYTHON" scripts/build_blueprint_batch.py --output runs/bedrock-26.70/native-openmp \
  --openmp-prefix "$SEED_SEARCH_OPENMP_PREFIX" --bedrock-profile 26.70
```

**Several machines: generate, qualify and run.** Use the release checkout and host-local interpreter. The local
two-seed qualification uses a partition boundary immediately before 1,416,783.

```sh
"$PYTHON" scripts/shard_campaign.py --start-index 1416782 --total-seeds 2 \
  --nodes 2 --chunk-size 1 --threads 2 --generate-scripts --merge-command \
  --scripts-dir runs/qualification/scripts --output-dir 'runs/qualification/shard_{node_id}' \
  --master-output runs/qualification/merged
bash runs/qualification/scripts/run_shard_0.sh
bash runs/qualification/scripts/run_shard_1.sh
"$PYTHON" scripts/merge_runs.py --manifest runs/qualification/scripts/campaign.json \
  --inputs runs/qualification/shard_0/realm.sqlite runs/qualification/shard_1/realm.sqlite \
  --output runs/qualification/merged
```

- The expected seed is `-8282482395026432135`, center `[-56,-640]`, raw score 393 and radial key 830461648.
  Before enrolling a host, match these fields and exact coverage against a one-shard run on it.
- The iMac uses a default batch size of 16,384, and the active 26.70 default is `dynamic2048`.
- Keep the manifest beside every script or set `MANIFEST` to its local path. Use `CHECKOUT`, `PYTHON`,
  `NATIVE_BUILD`, `OUTPUT`, `THREADS` and `BATCH_SIZE` for host overrides.
- Copy the completed databases and their sibling launch receipts to the merge host. Every 26.70 merge requires a
  campaign manifest and matching launch receipts, even when one host scanned the entire campaign.
- Use a fresh output for a new campaign or a changed build identity. The C4 rebuild changed the build identity,
  so runs made before it need a fresh scan, not a resume.
- `"$PYTHON" scripts/polish_finalists.py RUN_OR_AGGREGATE` writes the exhaustive 8-block `polished.json` for its
  published population.

- **Always run from the worktree with `PYTHONPATH=src`.** The shared virtual environment imports
  `seed_search` from `main`, which is the 26.52 code. Without `PYTHONPATH=src`, commands run the
  old version.
- The private build (`build_blueprint_batch.py`) picks its profile in this order: `--bedrock-profile`, then
  `SEED_SEARCH_BEDROCK_PROFILE`, then the profile of the checkout's packaged module. `build_count_pilot.py`
  builds for 26.52 only.
- Mixed builds are refused. A packaged module built without the profile exported is a 26.52
  module, and the search will not pair it with a 26.70 module or config. To work on 26.52, use
  `main`.
- The checked-in `config/realm*.yaml` files are 26.52 configurations. Under 26.70 they are refused,
  and the error names both versions. Use the presets instead: `--profile dynamic2048` for scans and
  `--preset dynamic2048` for `shard_campaign.py`.
- Each other machine needs this branch, with both packaged modules built under
  `SEED_SEARCH_BEDROCK_PROFILE=26.70`. Its private build is checked against that profile.
- Under 26.70 only the v3 `dynamic2048` policy may generate. Other presets, YAML files and stored runs of
  another policy are refused before anything is written; `status`, `results`, `calibration` and `rescore` still
  read them. Catalog refinement, enrichment and the web BDS job stay on 26.52.

## 11. Fix plan, workstream C (2026-12-10)

Plan: [FIX-PLAN.md](FIX-PLAN.md), [PLAN-CLAUDE.md](PLAN-CLAUDE.md). Progress log and test numbers:
[NOTES-CLAUDE.md](NOTES-CLAUDE.md). Workstream X: [CODEX-WORKSTREAM-NOTES.md](CODEX-WORKSTREAM-NOTES.md).

**C1 cave gate (Lush vs. Dripstone).** Mojang's 26.60 notes say very humid caves now favour Lush over Dripstone
or Sulfur, and the search requires both a Lush and a Dripstone witness. The saved worlds contain no very humid cell
where the two compete (the rule needed 3 seeds), so the result is **inconclusive**. Where data exists, the
26.70 table made no Lush or Dripstone error in 3,412 cells of 1.26.70.3 worlds. Modelled on 1,000 natural windows
and on the 29 windows a 20M scan finds with the cave requirement removed, the new table loses or gains no window,
and removing the requirement leaves the same 29 seeds. **The user decided to keep the requirement.** Fixtures:
`fixtures/bedrock-26.70/cave-gate/`.

**C2 leaderboard.** `top50.json` is published at startup and at orderly completion. In between, it is rewritten
at a progress tick (every 10 s) only when the rankings changed. The rescore rebuild uses the run's saved selection. Writes and publish time are counted in the run status.

**C3 cutoff ceiling.** The bound for scores above the native core is 625 under 26.70 (Ice Caves adds 25) and
600 under 26.52, so a 26.70 seed can no longer be pruned while it could still reach the leaderboard. A score
equal to the cutoff survives. v2 keeps 389.

**C4 OpenMP.** The worktree has its own LLVM OpenMP 17.0.6 at `runs/bedrock-26.70/openmp/install`; all three
modules load it from there. The rebuild changes the build identity, so earlier runs need a fresh scan.

**C5 version guards.** Described in section 10. A launch refused by the preflight checks leaves its output
byte-identical, including for a checkpoint whose writer was killed (live WAL). Those checks cover the policy, pins,
an existing or incompatible checkpoint, the stored range, Top-K, a held lock and the scale gate. Prediction records name the biome table actually used:
"MC_26_60 Overworld biome table (structures and Nether: MC_26_50) …". The Ice Caves luxury counts only for v3
under 26.70.

**Acceptance on the merged tree (2026-12-10).** Results are in `runs/bedrock-26.70/acceptance-c6-2026-12-10/`
(ignored by Git). The baseline is C0, `runs/bedrock-26.70/baseline-2026-12-10/`.

| Check | Result |
|---|---|
| 120-seed digests | 26.70 `132911…` and 26.52 `c7a613…`, both equal to C0 (26.52 equal to `main`) |
| 20M rehearsal (26.70) | same 29 signed seeds, centers, scores, radial keys and order; 1,221 ranges with identical bounds; only `biomes/source` differs (the C5 label); 306 s (C0: 301 s); 18 leaderboard publishes |
| 1M window [1M, 2M) | same 3 candidates; only `biomes/source` differs |
| Full suite 26.70 | the 31 C0 failures (same IDs and messages) plus 3 intended X refusals not in X's list, since moved to the 26.52-only list; those files and the guard module rerun with no failures (127 passed, 5 skipped) |
| Full suite 26.52 | the 31 C0 failures, same IDs and messages. 3 `test_shard_campaign.py` cases failed only because the test copy was not a git checkout (the manifest records the commit); they pass in a git checkout of the same tree (targeted rerun: 93 passed, 39 skipped as 26.70-only) |
| OpenMP | all three modules load `runs/bedrock-26.70/openmp/install/lib/libomp.dylib` only; 259-seed threaded smoke test equal at 1 and 8 threads; bound 625 |
| Polish | 29 published seeds polished; `realm.sqlite` and `top50.json` unchanged |
| Shards | the two-seed qualification merges to seed `-8282482395026432135`, center `[-56,-640]`, score 393, radial key 830461648, with coverage equal to a one-shard run |
| Cave gate | inconclusive; the user kept the requirement |

**Cross-review.** Codex reviewed C read-only in two rounds. It found two missing guards: `resume` ignored an
explicit profile or config, and the Python scan API accepted a v3 config pinned to 26.52. It also found four
refusals that wrote before refusing. All six are fixed, each with a test that fails on the reviewed code. Claude
reviewed X read-only and found no blocking issue; Codex addressed its three suggestions.

## 12. Top-50 native filter experiment (2026-12-10)

**Keep the release ordering.** Deferring full Stronghold discovery until immediately after the Ancient City floor in the 26.70 v3 survivor path preserved the measured results. Its median throughput gain missed the 5% adoption threshold. The experimental patch and build are retained in the Codex worktree’s local artifacts.

### Stage profile

The instrumented release processed [0, 20M) in 288.51 s at 34 threads and batches of 16,384. Native batches accounted for 269.64 s elapsed and 6,881.71 worker CPU seconds. Python record reconstruction took 3.15 s, range preparation took 1.52 s, and leaderboard publishing took 25.30 s. Pipeline timings overlap. Entry and pass counts are exact. CPU for preflight through Outpost is extrapolated from 1-in-16 samples. All later calls were timed.

| Stage | Entered | Passed | Worker CPU s |
|---|---:|---:|---:|
| Raw preflight | 20,000,000 | 5,549,243 | 1,509.00 |
| Mansion dark audit | 5,549,243 | 2,851,372 | 299.30 |
| Mansion pair | 2,851,372 | 822,513 | 2,477.31 |
| Stronghold | 822,513 | 695,445 | 504.16 |
| Outpost | 695,445 | 537,143 | 101.10 |
| Desert Pyramid | 537,143 | 105,338 | 269.84 |
| Ancient City | 105,338 | 47,688 | 119.70 |
| Jungle Temple | 47,688 | 47,688 | 27.72 |
| Ocean Monument | 47,688 | 33,847 | 320.11 |
| Nether | 33,847 | 32,417 | 2.38 |
| Village | 32,417 | 28,751 | 54.05 |
| Shipwreck | 28,751 | 27,914 | 516.57 |
| Trial Chamber | 27,914 | 27,914 | 17.26 |
| Ruined Portal | 27,914 | 27,914 | 1.29 |
| Mineshaft | 27,914 | 27,914 | 582.71 |
| Center search | 27,914 | 29 | 54.95 |
| Center refinement and cutoff | 29 | 29 | 0.15 |
| Native record build | 29 | 29 | <0.01 |
| Pre-mineshaft, macro, and cell coarse prunes | 0 each | 0 each | 0 |

The profile projected 5.44% higher throughput after Ancient City and about 4.6% after Monument or Nether. The wall-time pairs below supersede the model. Nether rejected 1,430 of 33,847 entrants and cost 2.38 worker CPU seconds at its current position. A separate 100k-seed probe projected 4.2–4.5% end-to-end improvement for reusing exact Mansion Y=63 checks and deferring other viability. Of 73,228 starts whose exact Y=63 witness was outside Dark Forest, 155 were viable Mansions under the structure predicate, so a shortcut must still account for their inventory evidence. The experiment changed only Stronghold ordering. The builds used portable O3 with identical flags and OpenMP runtime.

### Three alternating 20M pairs

Both arms used the same top-50 configuration, including 50 reserves. The releases ran in control/candidate order within each pair. The median throughput gain is the ratio of arm medians. Per-arm spread is the full range of runs.

| Arm | Elapsed runs (s) | Median elapsed (s) | Elapsed spread (s) | Median native (s) | Median publish (s) | Median seeds/s |
|---|---|---:|---:|---:|---:|---:|
| Control | 295.41, 304.27, 302.21 | 302.21 | 8.86 | 281.44 | 28.78 | 66,179 |
| Candidate | 290.75, 296.33, 289.31 | 290.75 | 7.02 | 270.63 | 28.82 | 68,787 |

Median throughput increased **3.94%**. Pair gains were 1.60%, 2.68%, 4.46%, a spread of 2.86 percentage points. Control and candidate throughput spreads were 2.98% and 2.38% of their medians. The median improvement exceeded those spreads and fell below 5%. External process timing gave the same decision, with medians of 303.01 s for the release and 291.57 s for the trial.

### Publishing and pipeline waits

A separate release-control run traced the existing writer and producer. Total elapsed time was 310.88 s and native batches took 288.42 s. The writer spent 30.81 s across 18 publishes, including 27.67 s on periodic publishes. During periodic publishing there was a ready batch waiting for the writer for 24.04 s. Across individual ready batches, those overlapping waits summed to 56.59 batch-seconds. The native team exhausted its queued work with undispatched seeds remaining for **13.31 s (4.28% of elapsed time)**. This crossed the 3% threshold. Forced startup and final publishes took less than 0.01 s and 3.14 s on the elapsed path, respectively. Counting those separately identified costs and the observed worker idle time gives 5.29% of elapsed time. This tracing ran outside the timed pairs.

### Exactness evidence

| Check | Result |
|---|---|
| 26.70 top-50, six 20M runs and release reference | Same 29 candidates, centers, score components, radial keys, ordered leaderboard, complete coverage and all 1,221 receipt texts per run. |
| 26.70 1M window [1M, 2M) | Same three candidates and same receipt texts as the release. |
| Top-5 cutoff run | Same ordered five winners and five reserves, same retained records and receipt texts. Final cutoff 464. Natural real-score tests passed one point below, at, and one point above the cutoff in survivor mode, with and without center refinement. |
| 120-seed digests | 26.70 `132911622e63907aae61aa2bbaadb204cc8f04cb7d10aa9db1d702f3db03bb1c` and 26.52 `c7a613e693cf10e8a0cd5ff98108e03f9785e6ac2cfed1b485dc3c763990fb9c`. |
| Full suites | 26.70 had 2,324 passes and 225 skips. 26.52 had 2,497 passes and 52 skips. Both reproduced all 31 baseline failure IDs and messages, with absolute checkout paths normalized. Both excluded the two count-pilot test files. The first 26.70 pass lacked the scratch private-build fixture. The full rerun used the matching fixture. |
| OpenMP | All three modules loaded the Codex worktree’s runtime. The 259-input smoke test matched at 1 and 8 threads, including receipts. |
| Shard qualification | Seed `-8282482395026432135`, center `[-56,-640]`, score 393, radial key 830461648. Two shards and one combined scan had equal coverage and candidate semantics. |

The v3 receipt records selected evaluation anchors, so `discovered_anchors` and `input_decisions_sha256` stayed identical. Raw database range digests differed only where stored records include runtime metrics. Local artifacts are under `runs/bedrock-26.70/speedup-profile/` and `runs/bedrock-26.70/speedup-acceptance/` in the Codex worktree. The experimental artifacts are `experimental-checkout/`, `candidate.patch`, and `native-candidate/identity.json` under the acceptance directory. The review branch keeps the release implementation.

## 13. Mansion viability and exact speed-ups (Dec 10–11, 2026)

The 26.70 v3 `dynamic2048` rule counts each Woodland Mansion start accepted by the game-viability
predictor. Dark Forest and Pale Garden qualify under that predicate. The start’s Y=63 biome is
recorded as evidence. The 26.52 and historical presets keep the Dark Forest-at-Y=63 rule.
Records, replay, inventory and finalist polish follow the stored policy. Pre-change 26.70
checkpoints remain readable. Moving a pre-change 26.70 search to the new rule requires a fresh
scan. Native resume and distributed execution require compatible build identities.

### Mansion rule alone (M2)

On [0, 20M), the M2 rehearsal kept 47 candidates versus 29 on release `a7b632f`. All 29
release candidates kept their score, centre and radial key, also verified by separate rescores.
The 18 added candidates supplied ranks 6, 8 and 9 with scores 543, 535 and 533. The historical
wall times were 379.57 s and 306.45 s, respectively. Candidate yield rose from 340.7 to 445.8
per hour (+30.85%). The leaderboard cutoff remained inactive in both arms.

Four Bedrock 1.26.70.3 worlds reproduced the model’s Mansion X/Z and all 35 frozen biome
probes per world, two Pale Garden and two hillside Dark Forest cases. Both hillside sites had
lush caves at Y=63 and Dark Forest above. The four disposable worlds used 44.72 seconds of
server time. The block samples gave spot evidence of built materials in three worlds. Verification
covered locations and sampled biomes. The per-candidate breakdown and coordinates are in the
[M2 notes](../bedrock-26.70-mansion-2026-12-10/NOTES-CLAUDE.md#m2-baseline-and-real-world-validation-codex-continuation).

### Speed-up adoption (M3)

Track X kept the two-result shift sampling, 60-second periodic publishing and survivor-only
Stronghold deferral. The alternate viability probe order was dropped because visiting points in
a new order can change cached-leaf tie resolution. On the old rule, the four paired 5M runs
were exact and improved median wall time by 15.08%, native time by 14.66% and throughput by
17.76%. The live top-five qualification preserved the ordered winners and reserves and held
the rejected rows below the cutoff in force. The evidence and per-pair results are in the
[Track X notes](../bedrock-26.70-mansion-2026-12-10/CODEX-TRACK-X-NOTES.md).

Track C kept the early rejection using raw structure bounds and the Mansion centre climate pre-filter.
All four alternating [0, 5M) pairs matched M2’s 13 candidates and 306 receipts and improved
both wall and native times. Wall reductions were 0.93%, 1.04%, 2.01% and 0.86%
(median 0.99%, range 0.86–2.01%). Native time fell by a median 0.83% (range 0.38–2.11%).
Median throughput rose 1.00% (range 0.86–2.05%). Each step also matched the canonical 1M
window’s five candidates and 62 receipts.

Track X was merged locally at `801e129` from its pinned head `171dba0`. Final source
`dfe94af` adds the standalone polish policy guard and regression checks for the combined
Stronghold paths. The 47 focused tests covered old and new Mansion rules, full and survivor
retention, centre refinement, and admitted cases that pass or fail the Ancient City floor.

### Final 20M benchmark (M4)

Three control-then-candidate pairs scanned [0, 20M) with 34 threads, 16,384 seeds per batch,
fresh run directories, the same portable compiler settings and the same OpenMP runtime.
The baseline was release `a7b632f`. Every control kept 29 candidates and every final run kept 47.
All six runs stayed below the cutoff. Timing uses external wall time and the pipeline’s
native and publishing service times, which can overlap.

| Pair | Wall s, old → final | Seeds/s, old → final | Native s, old → final | Publish s, old → final | Candidates/h, old → final |
|---|---:|---:|---:|---:|---:|
| 1 | 300.36 → 307.93 | 66,587 → 64,950 | 279.78 → 293.01 | 27.72 → 15.31 | 347.6 → 549.5 |
| 2 | 306.39 → 302.21 | 65,276 → 66,179 | 284.25 → 286.99 | 29.68 → 15.69 | 340.7 → 559.9 |
| 3 | 300.52 → 322.70 | 66,551 → 61,977 | 280.89 → 304.37 | 26.45 → 19.53 | 347.4 → 524.3 |

| Metric change | Pair 1 | Pair 2 | Pair 3 | Median | Min to max |
|---|---:|---:|---:|---:|---:|
| Wall time reduction | -2.52% | +1.36% | -7.38% | -2.52% | -7.38% to +1.36% |
| Seed throughput gain | -2.46% | +1.38% | -6.87% | -2.46% | -6.87% to +1.38% |
| Native time reduction | -4.73% | -0.96% | -8.36% | -4.73% | -8.36% to -0.96% |
| Publishing time reduction | +44.78% | +47.13% | +26.19% | +44.78% | +26.19% to +47.13% |
| Candidate yield gain | +58.08% | +64.31% | +50.93% | +58.08% | +50.93% to +64.31% |

Wall time rose by a median 2.52%. Candidate yield improved by a median 58.08% across the paired runs, with arm medians of 347.4 and 549.5 candidates per hour.

Each final run matched M2’s candidate and seed rows, complete range coverage, all 1,221
receipt texts, ordered leaderboard, reserves and selection. Runtime metrics and range digests
that incorporate those metrics are expected to differ.

### Final qualification

| Check | Result |
|---|---|
| 26.52 120-seed digest | Matched pinned main, `c7a613e693cf10e8a0cd5ff98108e03f9785e6ac2cfed1b485dc3c763990fb9c`. |
| 26.70 120-seed digest | Matched M2, `132911622e63907aae61aa2bbaadb204cc8f04cb7d10aa9db1d702f3db03bb1c`. |
| OpenMP | The packaged bridge, packaged batch and private batch modules loaded the same pinned runtime. The 259-input check matched at 1 and 8 threads, including receipts. |
| Two-seed shard qualification | The merged shards and single scan matched coverage and candidate fields. Seed `-8282482395026432135` retained centre `[-56,-640]`, score 393 and radial key 830461648. |
| Polish tests | The focused suite checked standalone and aggregate polish, input preservation, and checkpoint refusal paths. The user waived the full 47-seed rerank. |
| 26.52 full suite | 2,563 passed, 128 skipped and the same 31 baseline failure IDs and messages. |
| 26.70 full suite | 2,465 passed, 226 skipped and the same 31 baseline failure IDs and messages. |

The suites excluded the same two count-pilot files as the baseline and normalized absolute
checkout paths in failure messages. Build identities, run databases, leaderboard files, timing
reports and qualification logs are under `runs/bedrock-26.70/mansion-track-c/`. The BDS attempt
ledger is in the separate seedcheck runtime.

### Release audit and applicability to M4

Astra’s read-only audit of `dfe94af` found no new defect in the Mansion predicate and flagged
broader release issues. These remain open for release sign-off. The M4 evidence is scoped to the
pinned builds and workflows below.

| Audit area | Applicability to M4 |
|---|---|
| Cutoff dropping anchors in full retention | All six timed scans use survivor retention and the 100-slot tracker stays below capacity. |
| Cross-profile Python API | The timed scans use the native CLI with the 26.70 configuration and binary. The 26.52 digest uses the 26.52 build. |
| Overridable marine-rule macros missing from portable identity | Both timed builds used the same recorded compiler, flags and OpenMP runtime with default override values. Local shard qualification used one identical build for both shards. A heterogeneous build campaign still needs a dedicated mismatch check. |
| Stale shortlist after interruption | The first final run’s exported shortlist independently matched all 47 committed candidates. The full rerank was waived. The stale-publication issue is open. |
| Merge, dashboard, rescore and raw selection failure paths | Timed scans are fresh standalone runs. The local shard qualification covers clean, complete sources. |
| Incomplete probe classification and obsolete cave and Mansion labels | The timed predictor scans and BDS checks have separate evidence. All four 1.26.70.3 Mansion checks completed their frozen probes. |
