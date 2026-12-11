# Bedrock 26.70 Upgrade Independent Review (`GEMINI-REVIEW`)

**Date:** December 10, 2026  
**Worktree:** `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70` (branch `seed-search/bedrock-26.70`, uncommitted on `main` `c219719`)  
**Target:** `dynamic2048` (`dynamic-envelope-2048-v3`) personal seed search for Dec 19, 2026

---

## Verdict: `ready with fixes`

The **core Bedrock 26.70 predictor, fast Ice Caves scan, 25-point Ice Caves luxury scoring, C/Python parity, and compile-time profile separation (`26.52` vs `26.70`) are sound**, and running the direct single-machine CLI scan (`RESULTS.md` lines 356–358) from this worktree with `PYTHONPATH=src` and `SEED_SEARCH_BEDROCK_PROFILE=26.70` works at ~74–76k seeds/s.

However, the conversion is **not ready as-is for the documented multi-machine Dec 19 campaign** (`shard_campaign.py`, Linux workers `8Socket`/`gpubox`, or unattended runs): `scripts/shard_campaign.py` is broken under 26.70 (`tests/test_shard_campaign.py` was skipped rather than fixed), generated shard scripts omit `PYTHONPATH=src`, `SEED_SEARCH_BEDROCK_PROFILE=26.70`, and `--native-build` (which risks silently importing `main`'s 26.52 package or crashing with `--native-threads 34`), all changes remain uncommitted, and four scored optional structure types (`trail_ruins`, `ocean_ruin`, `igloo`, `swamp_hut`) plus `Y=160` biome points were never tested in the paired or verification BDS worlds.

---

## Findings (Most Severe First)

### 1. `[blocking]` Multi-machine sharding (`scripts/shard_campaign.py`) crashes by default and generates unsafe/broken `run_shard_*.sh` scripts

- **Where:** `scripts/shard_campaign.py:30-35`, `37-49`, `115-149`, `158`, `332-335`, `380-386`; `src/seed_search/realm/cli.py:341`; `src/seed_search/realm/native_batch.py:68-70,797`; `tests/conftest.py:18`.
- **What is wrong and observed evidence:**
  1. Running `scripts/shard_campaign.py --validate` or `--generate-scripts` without `--preset dynamic2048` crashes because `DEFAULT_CONFIG = "config/realm.yaml"` (`scripts/shard_campaign.py:31`) points to a checked-in 26.52 config rejected under 26.70 (`ValueError: Unsupported or unpinned game setting target_version: the configuration targets Bedrock '26.52' but this checkout's native build runs Bedrock '26.70'`).
  2. Even with `--preset dynamic2048`, generated `run_shard_<id>.sh` scripts (`scripts/shard_campaign.py:115-148`) omit `PYTHONPATH=src`, omit `SEED_SEARCH_BEDROCK_PROFILE=26.70`, look only for `.venv/bin/python` (which does not exist in `/Users/lucasraicu/Downloads/minecraft-seed-search-26.70`), and fall back to bare `python`. If an operator sets `PYTHON=/Users/lucasraicu/Downloads/minecraft-seed-searcher/.venv/bin/python` without also manually exporting `PYTHONPATH=src`, `run_shard_<id>.sh` **silently imports `main` and runs a 26.52 search** without error (verified: importing `seed_search` without `PYTHONPATH=src` loads `/Users/lucasraicu/Downloads/minecraft-seed-searcher/src/seed_search/__init__.py`).
  3. `shard_campaign.py` has no `--native-build` flag and `run_shard_<id>.sh` omits `--native-build` while passing `--native-threads 34`. `cli.py:341` leaves `native_build=None`, loading `seed_search._blueprint_batch` (`native_batch.py:69`). On any machine where `native/blueprint_build.py` builds portable serial by default (`native/blueprint_build.py:1`), `--native-threads 34` immediately raises `ValueError: Native threads above one need an explicitly built OpenMP extension` (`native_batch.py:797`). Even in this worktree (where packaged `_blueprint_batch.abi3.so` has OpenMP), omitting `--native-build` plus using the hardcoded `--native-batch-size 4096` (`scripts/shard_campaign.py:158`) ran at `38,394` seeds/s instead of `74,120–76,480` seeds/s with `--native-build runs/bedrock-26.70/native-openmp --native-batch-size 16384`.
  4. `build_merge_command` (`scripts/shard_campaign.py:381-386`) emits bare `python scripts/merge_runs.py`.
  5. `tests/conftest.py:18` skips the entire `tests/test_shard_campaign.py` under 26.70 instead of fixing `shard_campaign.py`, hiding these breakages.
- **Suggested fix:**
  - Make `shard_campaign.py` default to preset `dynamic2048` (or resolve active profile defaults when no `--config` is passed), add `--native-build` and default `--batch-size 16384`, and make `render_script()` set `export PYTHONPATH=src` and `export SEED_SEARCH_BEDROCK_PROFILE=<active>` (plus `--native-build` when supplied and OpenMP check/docs).
  - Un-skip `tests/test_shard_campaign.py` in `tests/conftest.py:18` using `--preset dynamic2048` (or explicit 26.70 assertions) and add assertions for `PYTHONPATH=src`, `SEED_SEARCH_BEDROCK_PROFILE=26.70`, and `--native-build`.

---

### 2. `[should fix]` Four scored optional Overworld structures (`trail_ruins`, `ocean_ruin`, `igloo`, `swamp_hut`) and `Y=160` biomes were never verified in BDS `1.26.70.3` worlds

- **Where:** `scripts/bedrock_26_70/make_cases.py:32-34,42`; `scripts/bedrock_26_70/make_verification.py:31-35`; vs `src/seed_search/realm/dynamic.py:33`, `src/seed_search/realm/blueprint.py:659-670`.
- **What is wrong and observed evidence:**
  - `dynamic_v3_score` scores `trail_ruins` (up to 50 pts; spawns in `taiga`/`snowy_taiga` above Ice Caves), `igloo` (up to 50 pts; snowy biomes above Ice Caves), `swamp_hut` (up to 50 pts), and `ocean_ruin` (up to 20 pts; ocean floor). Neither `make_cases.py` (`paired-check`) nor `make_verification.py` (`verification`) queried `trail_ruins` or `ocean_ruin`. `igloo` and `swamp_hut` were never checked individually either: `paired-check` used Bedrock's `/locate temple` (which returns only the single nearest structure among desert pyramid, jungle temple, igloo, and witch hut; `RESULTS.md:146` excluded 6 temple answers for this ambiguity), and `verification` only sampled `desert_pyramid` and `jungle_temple` in `CONTROLS` (`make_verification.py:44`).
  - Our own 400-seed predictor diff (`0..399`) between `26.52` and `26.70` confirms `ocean_ruin` **actually changes** between `btree264` (`MC_26_50`) and `btree266` (`MC_26_60`): seed `195` at `(1368, 168)` flips `biome(1368, 63, 168)` from `16` (`beach`) to `0` (`ocean`), adding a predicted `ocean_ruin` in `26.70`.
  - `paired-check` also sampled only `Y in [63, 0, -16, -32, -48]` (`make_cases.py:42`), never testing `Y = 160` (sampled by `dynamic2048` for `peaks`), `Y in 1..62`, or `Y < -48`. Note also that comparing `1.26.52.3` vs `1.26.70.3` on the 2 paired control seeds in `verification` (`-1835926627166167224`, `-427042152067281488`) shows 2 non-Ice-Caves biome diffs (`[-752, -48, 1760]` `taiga`->`mega_taiga`, `[1488, 160, 208]` `ice_plains`->`cold_taiga`), and `verification` itself recorded 16/48 boundary biome disagreements where `1.26.70.3` stayed with `MC_26_50` (`btree264`) instead of `MC_26_60` (`btree266`, including luxury `ice_spikes` -> `snowy_plains`).
- **Suggested fix:** When a new world-verification budget is approved for Dec 19 finalist candidates, extend `scripts/bedrock_26_70/` finalist verification to probe `trail_ruins`, `ocean_ruin`, `igloo` (via block/chunk inspection or nearby `/locate temple` disambiguation), `swamp_hut`, and `Y=160` points alongside monuments, shipwrecks, and Ice Caves.

---

### 3. `[should fix]` Multi-machine build instructions in `RESULTS.md` §10 are macOS-iMac-only and changes are uncommitted

- **Where:** `reviews/bedrock-26.70-upgrade-2026-12-10/RESULTS.md:345-360`; `native/build.py:28-48`; `runs/bedrock-26.70/native-openmp/identity.json:59,65`.
- **What is wrong and observed evidence:**
  - `RESULTS.md:349-351` hardcodes macOS flags (`ARCHFLAGS='-arch x86_64'`) and a `main`-checkout path (`SEED_SEARCH_OPENMP_PREFIX=/Users/lucasraicu/Downloads/minecraft-seed-searcher/...`). All three `.so` files built in this worktree (`src/seed_search/_native.abi3.so`, `src/seed_search/_blueprint_batch.abi3.so`, and `runs/bedrock-26.70/native-openmp/_blueprint_batch.cpython-313-darwin.so`) embed that `main` `LC_RPATH` (`/Users/lucasraicu/Downloads/minecraft-seed-searcher/runs/master-implementation-2026-10-10/openmp/install/lib`). On Linux workers (`8Socket`, `gpubox`), `ARCHFLAGS='-arch x86_64'` will break compilation, binaries cannot be copied from macOS, and building `native/blueprint_build.py` without `SEED_SEARCH_OPENMP_PREFIX` produces a serial module.
  - All 29 modified files and new `src/seed_search/profile.py` / `tests/` / `scripts/` / `fixtures/` remain uncommitted on `seed-search/bedrock-26.70`.
  - Also minor hardening: `scripts/merge_runs.py:54-62` intentionally omits machine paths/hashes from `native_id` so cross-host Linux+macOS shards merge cleanly (verified), but does not include `native.get('bedrock_profile')` in `native_id`—relying exclusively on `cfg['game']` inside `config_sha256` (our synthetic test confirmed two shards with identical `config_sha256` and differing `native['bedrock_profile']` merged without error).
- **Suggested fix:**
  - Document OS-neutral Linux vs macOS build steps in `RESULTS.md` §10 (no `-arch x86_64` on Linux; machine-local OpenMP prefix; always pass `--native-build`), include `native.get('bedrock_profile')` in `scripts/merge_runs.py:59-61`, and commit the clean branch before pulling onto other machines.

---

### 4. `[should fix]` Factual overclaims and verification caveats in `RESULTS.md`

- **Where:** `reviews/bedrock-26.70-upgrade-2026-12-10/RESULTS.md:53`, `66-67`, `88-89`, `130`, `178-179,188-199`, `209-221`.
- **What is wrong and observed evidence:**
  1. **Mineshafts & Strongholds claim (`RESULTS.md:66-67`):** Claims *"Through that code [MC_26_50 structure validity], trial chambers, mineshafts and strongholds treat Ice Caves as not Overworld, as the game does."* That is false for mineshafts and strongholds in the C code: in `vendor/cubiomes-bedrock/finders.c:1271`, **only `Trial_Chambers`** checks `isOverworld(mc, biomeID)`. At `vendor/cubiomes-bedrock/finders.c:1938-1940`, `case Mineshaft:` and `case Stronghold:` skip biome checks via `goto L_viable;`, and `native/bridge.c:603,619,651` skips `ss_viable` for `Mineshaft` and `Stronghold`. Strongholds reject Ice Caves only indirectly if their parent `Village` surface site hits `ice_caves` (`finders.c:939`), while mineshafts ignore `ice_caves` completely (and `fixtures/bedrock-26.70/physical-check/saved-chunks.json` actually shows a mineshaft generated at `Y = -32..-25` inside Ice Caves at `S6`).
  2. **BDS data-file claim (`RESULTS.md:53`):** Claims game data files across `1.26.52.3`, `1.26.60.6`, and `1.26.70.3` are *"byte-identical"*. Diffing the extracted `image-context/bds-1.26.52.3` vs `bds-1.26.70.3` shows `1.26.70.3` adds `behavior_packs/vanilla_1.26.60` and `vanilla_1.26.70` (`biomes.brarchive` adding `ice_caves.biome.json` plus `spawns_cold_variant_frogs` tags on 8 cold biomes, 5 Ice Caves underground `feature_rules`, `abandoned_camp` variants, blocks/items/loot tables) and updates 6 JSONs under `definitions/` (`disconnection_errors`, `sdl_layouts`). What IS byte-identical is `behavior_packs/vanilla_1.26.50/{biomes,feature_rules,worldgen/*.brarchive}` and `data/`.
  3. **In-sample shipwreck re-evaluation (`RESULTS.md:130`):** *"Shipwrecks under the final rule: 38 of 40 kept sites were found, and 24 of 32 vetoed sites were absent."* Those `verification` shipwrecks were pooled into `fixtures/bedrock-26.70/calibration/shipwreck-rule-sites.json` (`RESULTS.md:104-105`) to choose radius `20`, so `38/40` and `24/32` are **in-sample** (also 11 of the 72 verification shipwrecks lack `1.26.52.3` confirmation because no `1.26.52.3` world ran for those 6 seeds). Only `shipwreck-holdout` (100 sites across 2 seeds: `71/71` kept, `22/29` vetoed absent, `7/78` real wrecks dropped conservatively) is out-of-sample for the final shipwreck rule.
  4. **Partial physical shipwreck evidence:** Pre-registered shipwreck probes (`160–320` blocks near sea floor) missed `2/2` kept iceberg shipwrecks (`Y = 47–59` and `Y = 80–88`), so absence at dropped sites relies on post-hoc inspection of `4` saved LevelDB chunks across `3/4` dropped sites (`S1`, `S3`, `S6`, omitting `S5` and neighboring chunks). This conservative uncertainty (`0` false keeps across 241 total labelled sites; ~`9%` conservative wreck drop where `dynamic2048` requires `>= 4` shipwrecks) is **acceptable for the Dec 19 search**, provided Dec 19 finalists are verified in `1.26.70.3`.
  5. **`/locate` matching distance (`RESULTS.md:88-89`):** States *"The site exists if the game answers within 4 blocks"*, whereas `scripts/bedrock_26_70/make_verification.py:39-41` uses `MATCH_DISTANCE` of `4` blocks only for `monument` and `shipwreck`, and `12–64` blocks for the other 13 structure types.
  6. **§4 table (`RESULTS.md:209-221`):** Omits `ocean_ruin` (our 400-seed diff showed `1/400` seeds changing) and groups only 8 "no change" structures.
- **Suggested fix:** Correct the wording on `RESULTS.md:53`, `66-67`, `88-89`, and clearly mark line `130` as in-sample.

---

### 5. `[should fix]` Worktree test gaps: skipped `test_shard_campaign.py`, missing `web-ui/node_modules`, and hardcoded UI `1.26.52.3` strings

- **Where:** `tests/conftest.py:18`; `tests/test_dynamic_integration.py:129`; `tests/test_web_machine_contract.py:32`; `tests/test_blueprint_batch_prototype.py:27,102`; `web-ui/src/App.tsx:619`; `web-ui/src/components/TelemetryBar.tsx:108,342`.
- **What is wrong and observed evidence:**
  - Running our 19-file targeted `pytest` batch under `26.70` produced `224 passed, 2 skipped, 2 failed`:
    - The 2 failures (`test_website_rank_matches_four_level_tuple` and `test_ui_values_reach_actual_machine_and_resume`) fail with `Cannot find module './web-ui/node_modules/typescript'` because ignored `web-ui/node_modules` is absent from the worktree.
    - `test_parallel_state_isolation_repeated_uint64_max_and_record_order` skipped OpenMP (`SKIPPED`) because `runs/master-implementation-2026-10-10/openmp/install` in the worktree lacks `libomp.dylib`. Meanwhile, `test_v3_optimizations_parity.py:33-47` (`get_v3_prototype`) lists 4 old `26.52` paths (missing `runs/bedrock-26.70/native-openmp`), so it exercised OpenMP only accidentally via packaged `_blueprint_batch.abi3.so` instead of testing `runs/bedrock-26.70/native-openmp`.
    - `web-ui/src/App.tsx:619` and `web-ui/src/components/TelemetryBar.tsx:108,342` still display hardcoded `"1.26.52.3"` UI labels.
    - All other `LEGACY_ONLY` skips in `tests/conftest.py:15-98` (105 BDS adapter tests, 41 historical schema 3/4 tests, 19 static `config/*.yaml` tests, 5 catalog tests) are genuinely 26.52-only tools/files and justified—**except** `tests/test_shard_campaign.py` (line 18), which tests an active Dec 19 script.
- **Suggested fix:** Restore `test_shard_campaign.py` under 26.70, add `runs/bedrock-26.70/native-openmp` to `get_v3_prototype`, update `web-ui` strings if the web launcher is used, and symlink/install `web-ui/node_modules` if running JS/TS tests in the worktree.

---

### 6. `[minor]` Minor profile-isolation hygiene and stale `MC_26_50` prediction labels

- **Where:** `src/seed_search/realm/blueprint.py:73,678`; `src/seed_search/realm/dynamic.py:463-469`; `src/seed_search/realm/native_batch.py:165`; `src/seed_search/realm/native_records.py:92`.
- **What is wrong and observed evidence:**
  - `src/seed_search/realm/blueprint.py:73` and `native_records.py:92` emit `'source': 'MC_26_50 3D biome prediction at four fixed Y planes...'` even under 26.70 (`overworld_biome_table: MC_26_60`), and `compatibility.json` retains `"prediction_model": "MC_26_50"` alongside `"overworld_biome_table": "MC_26_60"` inside `cfg['game']`.
  - `PaletteIndex.luxuries` (`dynamic.py:468`) appends `'ice_caves'` whenever `window[23]` is nonzero regardless of `v2`/`v3` or profile, `native_batch.py:165` sets bit 10 (`ice_caves`) for `v2` too (native `blueprint_dynamic.inc` ignores bit 10 under 26.52 because `NB_V3_LUXURIES == 10`), and `dynamic_v3_score` (`blueprint.py:678`) loops `DYNAMIC_V3_LUXURIES + DYNAMIC_V3_CAVE_LUXURIES` unconditionally (safe in real runs since `MC_26_50` never returns `ice_caves`, and confirmed by our 120-seed 26.52 SHA-256 parity test).
- **Suggested fix:** Gate `ice_caves` luxury scoring/reporting explicitly on `v3` and `26.70`, and mention `overworld_biome_table` (`MC_26_60`) in prediction provenance strings when active.

---

## Architecture & Correctness Summary (Areas 0, 1, 5, 6)

### Area 0 — Completeness of `26.52 -> 26.70` Generator Audit
- **Confirmed:** Public Bedrock `26.60` / `26.70` ("The Deep Freeze") changelogs document Ice Caves underground generation matching `MC_26_60`'s Overworld biome table (`btree266.h`, labelled `preview 26.60.29`). Inspecting `btree264.h` vs `btree266.h` directly shows `7,776` leaves in each, adding `1` `ice_caves` (`189`) leaf (`idx=67`, `box=((-10000,-8000), (-10000,5000), (-10000,-1900), (-10000,10000), (2000,9000), (5000,11000))`) plus swapping 6 `desert` (`2`) leaves to 5 `shattered_savanna`/`windswept_savanna` (`163`) leaves.
- **Confirmed:** Nether generator/biomes and base Overworld structure placement stayed on `MC_26_50` (`native/bridge.c:71-78` only switches `ctx->overworld.bn.mc = MC_26_60`), avoiding the ~27 sites/20 seeds of unconfirmed `MC_26_60` structure-validity flips (`PLAN.md:45`).
- **Gap:** `trail_ruins`, `ocean_ruin`, `igloo`, `swamp_hut`, and `Y=160` require check coverage during Dec 19 finalist world verification (Finding #2).

### Area 1 — Exactness of Fast Ice Caves Scan, Rules, & C/Python Agreement
- **Fast scan (`native/bridge.c:236-329`) is mathematically sound and verified exact:**
  - `ss_climate_column` computes Y-independent climate parameters (`NP_SHIFT` XY, `NP_TEMPERATURE`, `NP_HUMIDITY`, splines, `NP_CONTINENTALNESS`, `NP_EROSION`, `NP_WEIRDNESS`) once per `(qx, qz)` quart column and varies only `d` (`NP_DEPTH`) with `qy`.
  - Witness pruning (`if (witness >= 0 && ss_np_dist(np, bt, witness) < ss_np_dist(np, bt, ice_leaf)) continue;`, `native/bridge.c:304`) is sound because our `btree266.h` parser verified **all 9,331 nodes are reachable**, **0 bounding-box enclosure violations** exist across internal nodes, and **exactly 1 `ice_caves` leaf (`idx=67`)** exists. Strict `<` ensures even distance ties fall through to full `ss_tree_leaf` search (`bridge.c:305`).
  - Empirical check: `2,000` random `(x, z)` scans (`y<=63`, `r in {20, 28}`) matched `ss_ice_caves_top_reference` (`0` mismatches, `84` Ice Caves hits), and `217,600` `ss_ice_caves_selfcheck` cells had `0` failures.
- **Vetoes (`native/bridge.c:352-383`):** Monument (`Y >= -4, r=28`), Shipwreck (`Y >= 4, r=20`), `SS_ICE_SCAN_TOP = 63` match `RESULTS.md` and pass frozen calibration/holdout tests (`test_bedrock_profiles.py`).
- **Scoring & Rescore:** `ice_caves` is 25 pts (`Y in {-48, 0}` only, never `Y=63`), increments distinct luxury count (`>=5 -> +10`, `>=7 -> +25`), and agrees bit-for-bit between `native/blueprint_dynamic.inc:129-170,459-472`, `src/seed_search/realm/blueprint.py:494-505,678-684`, and `src/seed_search/realm/reports.py` (`rescore`), verified across `20,000` seeds + golden survivor `-3336796033057908633` (`402 = 377 + 25`, center `[-624, -832]`).

### Area 5 — Isolation
- `git -C /Users/lucasraicu/Downloads/minecraft-seed-searcher status --short` is completely clean at `c219719`.
- `git -C /Users/lucasraicu/Downloads/central-town-imac-2026-12-05 status --short` shows only Central Town's own `CODEX_HANDOFF.md` and `docs/` files on `b566e7b`; `central-town`'s `native/blueprint_dynamic.inc` does not have any 26.70 code.
- Building the 26.70 branch under `SEED_SEARCH_BEDROCK_PROFILE=26.52` in an isolated scratch copy (`/tmp/review-2652-copy`) produced an exact 120-seed canonical SHA-256 match with `main` (`346d22bcc127abfaf4cc21119594ffac4bd88c540c6055efa11653c4b4d3189b`, length `430,968`, survivor score `377`, vs 26.70 `de934f6328686580e6decce0f4c57df8f9045d0f3c3831b051d57e47c92cf2b2`, score `402`).
- Cross-profile config (`config/realm.yaml`) and cross-profile `merge_runs` are rejected cleanly.

### Area 6 — Dec 19 Readiness Checklist
Before starting the Dec 19 search (especially across `8Socket`, `gpubox`, and the iMac Pro):
1. Fix `scripts/shard_campaign.py` (`PYTHONPATH=src`, `SEED_SEARCH_BEDROCK_PROFILE=26.70`, `--native-build`, `16384` batch size, `dynamic2048` default) and re-enable `tests/test_shard_campaign.py`.
2. Add OS-agnostic Linux/macOS build commands in `RESULTS.md` §10 and add `native['bedrock_profile']` to `scripts/merge_runs.py:59`.
3. Commit `seed-search/bedrock-26.70` cleanly, build packaged + `native-openmp` modules locally on each worker machine under `SEED_SEARCH_BEDROCK_PROFILE=26.70`, and test generated shard scripts + `merge_runs.py` on a tiny dry/10k run.
4. Plan a small new BDS `1.26.70.3` budget before Christmas to verify the final top candidate seeds in real worlds (including `trail_ruins`, `ocean_ruin`, `igloo`, `swamp_hut`, and `Y=160`).

---

## Claims: Verified Ourselves vs Only Read

| Claim | Status | Notes |
|---|---|---|
| `btree266.h` structural preconditions (1 `ice_caves` leaf, enclosing R-tree boxes) | **Verified directly** | Parsed all `9,331` nodes (`7,776` leaves, `0` box violations, `idx=67`) |
| Fast `ss_ice_caves_scan` == reference & `selfcheck` (`RESULTS.md` §5) | **Verified on bounded subset** | `2,000` scans (`y<=63`, `0` mismatches) + `217,600` selfcheck cells (`0` fails); `test_bedrock_profiles.py` also passed (`12 passed, 1 skipped`). Claimed `11,790` scans / `7.88M` cells read only |
| 26.52 build of branch byte-identical to `main` (`RESULTS.md` Answer/§5) | **Verified directly** | Built `/tmp/review-2652-copy`; exact 120-seed SHA-256 match with `main` `c219719` (`346d22bc...`, score `377`) |
| 20k native-OpenMP vs Python `evaluate_dynamic_seed` + `rescore` parity | **Verified directly** | `20,000` seeds (incl. survivor `-3336796033057908633` at score `402`), `rescore`, and `export` matched 100% |
| Golden score `377 -> 402` (`RESULTS.md` §5) | **Verified directly** | Observed `377` under `main`/26.52 and `402` (`+25` Ice Caves) under 26.70 |
| `1M`-seed CLI scan (`RESULTS.md` §6 & §10 command) | **Verified directly** | Ran `[0, 1_000_000)` to `/tmp/review-2670-1m` in `13.49 s` (`74,120` seeds/s, exit 0) |
| `paired-check`, `verification`, `shipwreck-holdout`, `physical-check`, `budget-ledger.json` counts (`RESULTS.md` §§1, 3, 8) | **Verified against JSON artifacts** | All fixture and ledger counts (`161/7`, `264/12`, `38/38` attempts, `1,021.78 s`, holdout `71/71`, monuments `4/4` & `3/3`, Ice Caves `48/48`) match saved files; identified in-sample & `temple`/optional caveats |
| BDS `1.26.52.3` vs `1.26.70.3` data-file diff (`RESULTS.md:53`) | **Verified directly (and found discrepancy)** | Diffed `image-context/bds-1.26.52.3` vs `bds-1.26.70.3`; `vanilla_1.26.70` & `definitions/` differ; `vanilla_1.26.50` worldgen/biomes `.brarchive` match |
| `404`-seed prediction impact (`RESULTS.md` §4) | **Checked on 400 independent seeds** | Verified direction/scale on `400` seeds (`0..399`); discovered `ocean_ruin` (`1/400`) also changes |
| `shard_campaign.py` & `merge_runs.py` (`RESULTS.md` §10) | **Verified directly (found blocking bugs)** | Reproduced `shard_campaign.py --validate` crash and bad `run_shard_0.sh`; verified `merge_runs.py` cross-host merge and cross-profile `config_sha256` rejection |
| `main` (`c219719`) & Central Town (`b566e7b`) isolation | **Verified directly** | Inspected `git status`/`log` in both repos |
| `20M`-seed rehearsal (`RESULTS.md` §7: `29` candidates, `11` boosted) | **Only read** | Prohibited by `<= 1M` search rule; not re-run |
| Full `2,400+` pytest suite run (`RESULTS.md` §5: `31` baseline failures, `174` skips) | **Only read (ran 20 targeted files)** | Ran `test_bedrock_profiles.py` (`12 passed, 1 skipped`) + 19 targeted suites (`224 passed, 2 failed` due to missing `web-ui/node_modules`, `2 skipped`) |
| Live BDS world generation | **Only read saved JSONs/chunks** | Prohibited (`38/38` budget exhausted; no BDS run started) |

---

## Commands Run and Results

1. `ps aux | grep -E 'seed_search|pytest|bedrock_server' | grep -v grep || true` -> verified idle before each heavy test/search.
2. `git -C /Users/lucasraicu/Downloads/minecraft-seed-searcher status --short` & `git -C /Users/lucasraicu/Downloads/central-town-imac-2026-12-05 status --short` -> `main` clean at `c219719`; Central Town clean of 26.70 changes on `b566e7b`.
3. Python parser over `vendor/cubiomes-bedrock/tables/{btree264,btree266}.h` -> `btree266.h` has `9,331/9,331` reachable nodes, `7,776` leaves, `0` bounding-box violations, `1` `ice_caves` (`189`) leaf (`idx=67`), plus 6 `desert` -> 5 `shattered_savanna` + 1 `ice_caves` swap vs `btree264.h`.
4. `/Users/lucasraicu/Downloads/minecraft-seed-searcher/.venv/bin/python -c "import seed_search, seed_search._native..."` (with vs without `PYTHONPATH=src` and `SEED_SEARCH_BEDROCK_PROFILE=26.70`) -> without `PYTHONPATH=src` silently imports `main`'s 26.52 module; with `PYTHONPATH=src`, loads `26.70` worktree `_native.abi3.so` (`bedrock-26.70`).
5. `otool -L` / `otool -l` on `src/seed_search/{_native,_blueprint_batch}.abi3.so` and `runs/bedrock-26.70/native-openmp/_blueprint_batch.cpython-313-darwin.so` -> all link `@rpath/libomp.dylib` with `LC_RPATH` pointing to `main`'s `openmp/install/lib`.
6. `PYTHONPATH=src SEED_SEARCH_BEDROCK_PROFILE=26.70 .../python -m pytest tests/test_bedrock_profiles.py -v` -> **`12 passed, 1 skipped in 5.02s`**.
7. `PYTHONPATH=src SEED_SEARCH_BEDROCK_PROFILE=26.70 .../python -m pytest -v` across 19 targeted suites (`test_biomes_fictitious.py`, `test_dynamic_v3_2048.py`, `test_dynamic_baseline.py`, `test_dynamic_integration.py`, `test_dynamic_v2_scoring.py`, `test_blueprint_batch_prototype.py`, `test_v3_optimizations_parity.py`, `test_native_refinement_parity.py`, `test_native_retention.py`, `test_native_build_hardening.py`, `test_native_runtime_guard.py`, `test_native_mansion_bound_and_recovery.py`, `test_native_throughput.py`, `test_merge_runs.py`, `test_realm_rescore_cli.py`, `test_realm_leaderboard.py`, `test_realm_workers.py`, `test_master_recovery.py`, `test_web_machine_contract.py`) -> **`224 passed, 2 skipped, 2 failed in 128.47s`** (both failures in `node -e` requiring missing `web-ui/node_modules/typescript`; skips: `test_default_yaml_and_web_metadata_are_generated_from_policy` and `test_parallel_state_isolation_repeated_uint64_max_and_record_order`).
8. `PYTHONPATH=src:. SEED_SEARCH_BEDROCK_PROFILE=26.70 .../python scripts/shard_campaign.py --validate` & `--generate-scripts` -> **crashed** (`ValueError: Unsupported or unpinned game setting target_version: ... '26.52' ... '26.70'`). With `--preset dynamic2048`, generated `run_shard_0.sh` without `PYTHONPATH=src`, `SEED_SEARCH_BEDROCK_PROFILE=26.70`, or `--native-build`, and with `--native-batch-size 4096`.
9. Bounded Ice Caves parity & `20,000`-seed sweep -> `ss_ice_caves_top == ss_ice_caves_top_reference` over `2,000` scans (`y<=63`, `0` mismatches, `84` hits), `ss_ice_caves_selfcheck == 0` over `217,600` cells (`0` fails), `20,000` OpenMP seeds + `-3336796033057908633` (`402`, `[-624, -832]`) matched `evaluate_dynamic_seed`, `rescore`, and `export_reports`.
10. CLI scan `PYTHONPATH=src SEED_SEARCH_BEDROCK_PROFILE=26.70 .../python -m seed_search --profile dynamic2048 scan --executor native --native-build runs/bedrock-26.70/native-openmp --native-threads 34 --native-batch-size 16384 --retention survivors --max-misses 0 --prediction-scale --start-index 0 --count 1000000 --output /tmp/review-2670-1m` + `status` + `results --export` -> **`13.49 s`, `74,120` seeds/s**, exit 0, clean `realm.sqlite`, `compatibility.json`, and exports (while omitting `--prediction-scale` on `100,001` seeds cleanly failed with the scale-gate error).
11. `scripts/merge_runs.py` CLI on two `1,000`-seed shards -> merged (`2,000` scanned), cross-host differing `native_build`/`.so` merged (`2,000`), cross-profile (`config_sha256`) rejected cleanly (`ValueError`), whereas artificial matching `config_sha256` with different `native.bedrock_profile` was accepted.
12. `/tmp/review-2652-copy` build (`SEED_SEARCH_BEDROCK_PROFILE=26.52` via `native/build.py` + `native/blueprint_build.py` + `scripts/build_blueprint_batch.py`) -> `test_bedrock_profiles.py` + `test_shard_campaign.py` **`22 passed, 3 skipped in 10.62s`**; 120-seed canonical SHA-256 identical to `main` (`346d22bcc127abfaf4cc21119594ffac4bd88c540c6055efa11653c4b4d3189b`); `400`-seed `Backend` comparison confirmed `trial_chamber` (`147/400`), `shipwreck` (`119/400`), `monument` (`47/400`), `buried_treasure` (`20/400`), `village` (`9/400`), `outpost` (`3/400`), `stronghold` (`1/400`), plus `ocean_ruin` (`1/400`).

---

## Out-of-Scope Note: Pending Mansion-Check Speed-Up

- **Not implemented (per instructions).** Inspecting the current path (`native/blueprint_dynamic.inc:968-983` and `vendor/cubiomes-bedrock/biomenoise.c:970-991`) shows `nb_dynamic_raw_preflight` splits `applySeedPhase1_ShiftHumidity` (`isMansionDarkForestHumidityPossible`, `(int64_t)(10000.0F * h) >= 3000`) before `applySeedPhase1_Temperature` (`isMansionDarkForestPossible`, `T in [-1500, 2000]`).
- **Risks to watch when designing any further mansion-check optimization:**
  1. Any early-out / octave truncation / bounding shortcut on `NP_SHIFT` (`shift[0]*4, shift[1]*4`), `NP_HUMIDITY`, or `NP_TEMPERATURE` must preserve exact float truncation (`(int64_t)(10000.0F * val)`) across the 4×4 Voronoi shift `voronoiAccess3D`, or else true 1-mansion seeds (`mansion_goal=1`) can become silent false negatives.
  2. Unlike 26.52, any future shortcut touching `climateToBiome` lookup or biome assumptions must also respect the `SS_BEDROCK_2670` (`MC_26_60`) biome table (`dark_forest` is far from `ice_caves` at `T in [-10000, -8000]`, `W in [5000, 11000]`, so climate thresholds stay independent unless dark forest rules change later).
