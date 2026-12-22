# Bedrock seed search and Central Town server packs

- **Bedrock 26.70 seed search.** Use Python 3.13 and build the 26.70 native extensions on each search machine. The [release build and launch instructions](reviews/bedrock-26.70-upgrade-2026-12-10/RESULTS.md) include the host-local OpenMP setup. The [seed-search handoff](CODEX_HANDOFF_SEED_SEARCH.md) records the latest Mansion and shortlist checks.
- **Central Town 1.26.71.1 RC1.** [Server framework and add-ons](server-framework/1.26.71.1/README.md) · [Public checkpoint and verification](docs/PUBLIC-CHECKPOINT.md) · [Seed operator setup](seed-clustering/26.70/operators/README.md#local-configuration-for-the-december-2122-operators)
- **Central Town Build 58.** The [server framework](server-framework/1.26.60.6/README.md) contains the pack sources for Bedrock 1.26.60.6. Start the port from the [26.70 pack upgrade plan](docs/central-town-device-findings/BUILD58-BEDROCK-26.70-PACK-AUDIT.md) and [pack inventory](docs/central-town-device-findings/BUILD58-PACK-INVENTORY.json). The [reproduction guide](docs/central-town-device-findings/BUILD58-REPRODUCTION.md) lists the private files needed for an exact server restore.

## Coastal Continent seed search

Start with the [repository map](docs/REPOSITORY_MAP.md),
[test navigation](tests/README.md) and [scripts index](scripts/README.md).
For a new machine, follow [clone and continuation setup](docs/CONTINUE_ON_ANOTHER_COMPUTER.md).
The latest completed work is the [CPU/catalog readiness report](reviews/pre-gpu-implementation-2026-10-22/REPORT.md):
versioned extraction improvements, guarded query views, a [GPU contract](docs/gpu/GPU_CONTRACT_V1.md)
and a [database comparison](docs/catalog/DATABASE_COMPARISON.md). No GPU kernel or
new database engine has been deployed; preserved live services require controlled
adoption of the validated source/runtime. Independent reviewers can use the
[Claude/Gemini audit prompt](docs/audits/INDEPENDENT_REPOSITORY_AUDIT_PROMPT.md).

Throughput units matter: about 67,000 **personal input seeds screened/sec** was
measured alongside one catalog extraction worker and two query clients. A complete
catalog record took about 25 seconds alone and 45 seconds under that load, on
repeated known-world trials. These are distinct measurements, not 67,000 complete
catalog records/sec or a new unique-world discovery rate. See the report for
hardware, cache conditions, cohort and coverage limits.

Implemented capabilities and proposed features are separated in
[the project status map](docs/PROJECT_STATUS.md). Phase 1/2 stabilization and bounded
CPU measurement evidence are recorded in
[the October 20 report](reviews/phase12-2026-10-20/REPORT.md). The new
[CPU catalog reference](src/seed_search/catalog/README.md) implements bounded
extraction, coverage, SQLite/artifact persistence and saved-layout queries.
Its [100-world validation](reviews/catalog-validation-2026-10-20/REPORT.md) adds
bounded ingestion, fixed retention, cached query views and recovery measurements.
The [local four-pillar catalog automation](docs/catalog/v2/README.md) is implemented in the existing UI; [release evidence](reviews/public-automation-scope-2026-10-21/RELEASE_REPORT.md) covers222 refreshed worlds, calibrated Realm sizes, recovery, retention and query load. CUDA/fleet work, a custom engine, public hosting and payments remain separate proposals.

The [spawn correction and migration](reviews/accuracy-advanced-products-2026-10-21/RELEASE_REPORT.md)
is live locally:124world-reference controls matched,222catalog worlds migrated
without new terrain extraction, and personal scoring/old snapshots preserved.

The October 16 framework corrections and verification are recorded in
[the implementation report](reviews/framework-fixes-2026-10-16/IMPLEMENTATION.md).
Center-weight decisions and reproducible sensitivity experiments are tracked in
[CENTER_WEIGHT_RESEARCH.md](CENTER_WEIGHT_RESEARCH.md).
Native builds are checked against their source inputs and an embedded compiled
fingerprint before use. Rebuild after C/vendor changes; stale private artifacts
are rejected before scanning. Portable builds use scalar noise; `--avx2` and
`--cpu-native` builds explicitly require the corresponding host instructions.
Active v3 runs enable a durable Top-50 tracker by default (`search.top_k: 50`).
Strided streams contain at most `2^32` upper-bit siblings for a fixed low32;
normal permutation streams retain their full64 domain.

Finalists can be reevaluated independently on the CPU over every chunk-aligned
center, using the saved run policy:

```sh
.venv/bin/python scripts/refine_candidate_centers.py --seed <seed> \
  --config <run>/policy.yaml --grid-step 16 --output <fresh-output>.json
```

This searches all 15,129 chunk-aligned centers under the pinned predictor.
`--grid-step 8` searches all 60,025 integer-Nether-center positions and can split
Overworld chunks. The output preserves the original result and labels the new
selection separately; it does not rewrite a sweep checkpoint or certify actual
generation. Native v3 production scanning now automatically refines floor- and
palette-qualified candidates before checkpoint admission and Top-K updates. It
searches every 16-block center, then deduplicated local 8-block windows around
multiple coarse peaks within two score points. The original representative is
retained if it ranks better. This is exhaustive on the 16-block grid; local
8-block refinement does not establish the global 8-block optimum.

Candidate JSON retains `sweep_centroid`, `centroid_unrefined`, `refined_center`,
`refinement_gain`, `grid_step`, and versioned `center_selection` provenance.
Existing checkpoints retain their computation identity and require a separate
run after this native change. Rebuild both extensions and restart the web server;
current private OpenMP builds are selected only if their source manifests match.
See [Pillar 3 implementation evidence](reviews/native-refinement-2026-10-16/IMPLEMENTATION.md).

The active CLI, web control plane, and search configurations implement the explicit `dynamic-envelope-2048-v3` contract from [MASTER_SEED_BLUEPRINT.md](MASTER_SEED_BLUEPRINT.md) (Revision 6.0). The supported runtime remains pinned to Bedrock **26.52 / BDS 1.26.52.3** and predictor **MC_26_50**.

The active screening revision is **`dynamic-envelope-2048-v3`**. Instead of a fixed origin, the realm operates on a sliding-window coordinate system that places a $2048 \times 2048$ Playable Overworld window ($128 \times 128$ chunks, radius 1024m) around a dynamic center $(C_X, C_Z) \in [-976, 976]^2$ within a $4000 \times 4000$ Overworld macro-envelope ($[-2000, 2000)^2$), and a $1024 \times 1024$ Playable Nether window ($64 \times 64$ chunks, radius 512m) around scaled center $(C_X/8, C_Z/8) \in [-122, 122]^2$ within a $1268 \times 1268$ Nether preflight ($[-634, 634)^2$).

The fast sweep proposes candidate centers using a three-defense geometric architecture: (1) 2D event-slab intersection over half-open intervals $[lo, hi)$, (2) weighted centroid magnet pull (with zeroed Ruined Portal and Shipwreck pull weights to focus strictly on human settlements and dungeons), and (3) chunk-grid alignment snapping to multiples of 16 (with fallback to 8) within the feasible safe zone $\mathcal{S}_{\text{safe}}$. Strict 64-block lattice invariance guarantees that cell boundaries match biome palette membership. Candidate centers adhere to the pure additive baseline where all 13 Mandatory Hard Floors (Jungle Temple is optional) are non-negotiable entry tickets (Pillager Outpost hard floor is $\ge 1$; hard floors are fatal; zero deficit penalties, Miss Budget $B = 0$). Automatic terrain and coastal screening are retired for v3.

Latest [October22 current-framework benchmark](reviews/current-framework-benchmark-2026-10-22/REPORT.md):
34threads,Top50/100candidate capacity;75,666seeds/sec personal-only paired median,
69,058with full current catalog extraction plus two queries,9.70%median elapsed
increase. Full public records took34.51–35.66seconds/world. These are bounded
screening trials (one predicted survivor), not sustained/full-heap throughput.

[Current storage/query profiling](reviews/storage-query-profile-2026-10-22/REPORT.md)
finds substantial checkpoint/JSON/manifest work. SQLite control state remains;
serving read-index prototypes justify a follow-up, with no production engine change.

### Historical measured screening throughput (Intel Xeon W-2191B, 30–34 threads)

Following low-32 PRNG preflight, short-circuit `nb_raw_atleast` filters, strict equivalence cell lattice invariance, single-pass argmin selection, Clang Profile-Guided Optimization (PGO), Link-Time Optimization (LTO), zero-copy vectorized batch dispatch, and pruned kernel teardown:
- **Active v3 Native OpenMP Pipeline (34 Threads):** **~55,000–58,000 seeds/sec** ($\sim 17.5\text{s}$ per million seeds, $\sim 29.5\text{ mins}$ for a complete 100M-seed shard) across the full $2048 \times 2048$ Overworld envelope, $1024 \times 1024$ Nether window, the recorded hard-floor configuration, 4-plane Overworld biomes, and 5-biome Nether check.
- **Historical v2 Native OpenMP Kernel (PGO+LTO, 34 Threads, 1664×1664):** **~215,000 seeds/sec** ($\sim 4.6\text{s}$ per million seeds).
- **Historical v2 Durable Compact Pipeline (`retention='survivors'`, 30–34 Threads):** **220,000 – 229,000 seeds/sec** ($\sim 4.4\text{s}$ per million seeds, $\sim 7.4\text{ mins}$ for a complete 100M-seed shard).
- **Historical v2 Durable Full Pipeline (`retention='full'`):** **32,500 – 38,000 seeds/sec** ($\sim 26\text{s}$ per million seeds, $\sim 44\text{ mins}$ for a complete 100M-seed shard).
- **Control Baseline Speedup:** **$40\times$ faster** in compact mode ($8.8\times$ in full mode) than the pre-audit control pipeline ($\sim 5,400\text{ seeds/sec}$).

The active v3 score operates on a **1,250-point pure additive architecture** (zero deficit penalties; fatal hard floors):
- **Core Surplus Schedule (600 max across 13 categories):** 2nd Mansion (+45, 3rd+ +25; max +70), 2nd Stronghold (+30, 3rd+ +20; max +50), 2nd Monument (+25, 3rd +15, 4th+ +10; max +50), Village surplus (floor 6; 7th..11th+ = +10/ea; max +50), Trial Chamber surplus (floor 8; 9th: +10, 10th: +10, 11th: +10, 12th: +8, 13th+: +7; max +45), Ancient City surplus (floor 2; 3rd: +20, 4th: +20, 5th: +15, 6th+: +10; max +65), Desert Pyramid surplus (floor 1; 2nd: +25, 3rd: +20, 4th+: +15; max +60), Pillager Outpost surplus (floor 1; 2nd: +20, 3rd: +20, 4th+: +10; max +50), Nether Fortress surplus (floor 1; 2nd: +20, 3rd: +15, 4th+: +15; max +50), Bastion Remnant surplus (floor 2; 3rd: +20, 4th: +15, 5th+: +15; max +50), Ruined Portal surplus (floor 8; 9th..12th+: +5/ea; max +20), Shipwreck surplus (floor 4; 5th..8th+: +5/ea; max +20), Mineshafts (>10: +2/ea up to 20; max +20).
- **Optional Structure Schedule (250 max across 6 categories):** Jungle Temple (1st: +20, 2nd: +20, 3rd+: +10; max +50), Swamp Hut (1st: +25, 2nd: +15, 3rd+: +10; max +50), Trail Ruins (1st: +25, 2nd: +15, 3rd+: +10; max +50), Basement Igloo (1st: +30, 2nd+: +20; max +50), Buried Treasure (1st: +10, 2nd: +10, 3rd: +5, 4th+: +5; max +30), Ocean Ruin (1st: +10, 2nd+: +10; max +20).
- **Luxury Biomes (265 max across 10 categories + Jackpot):** Mushroom Fields (+40), Pale Garden (+35), Badlands (+35), Cherry Grove (+25), Ice Spikes (+25), Warm Ocean (+20), Old Growth Taiga (+20), Flower Forest (+15), Windswept Savanna / Plateau including ordinary Savanna (+15), Bamboo Jungle (+10), plus Tiered Diversity Jackpot (+10 at $\ge 5$, +25 at $\ge 7$; max +25).
- **Spatial, Layout & Nether Core Bonuses (135 max):**
  - Starter Hub Proximity (+45 max): Village within 256m (+15) or 512m (+10); other hub structures within 512m (Desert Pyramid, Jungle Temple, Outpost, Ancient City at +6/ea; Ruined Portal at +4/ea; non-village cap +30).
  - Nether 256m Portal Core & Treasure Bastion (+40 max): Treasure Bastion variant (+20), Fortress within 256m of portal (+10), Bastion within 256m of portal (+10).
  - Scenic River Pairing Bonus (+25 max): Y=63 surface scenic biome within 192m paired with River within 128m.
  - Village Quadrant Spread Bonus (+25 max): $\ge 3$ distinct captured villages located in $\ge 3$ separate quadrants, separated pairwise by $\ge 256\text{m}$.
Historical configurations (v2 1664×1664 with 719-point ceiling and deficit penalties; v1 1664×1664) retain their original thresholds and formulas.

Campaign scripts default to `config/realm.yaml` (v2) and derive the deficit budget from the selected profile. `scripts/shard_campaign.py --config config/realm_1664.yaml` explicitly selects historical v1; `--max-misses` is an optional override. Dashboard results use bounded SQLite pages (`/api/candidates?limit=100&offset=0`), with the complete saved count and Previous/Next controls.

V2 rescoring reconstructs spatial bonuses and Bastion awards from retained evidence. Missing surface samples or variant evidence stop rescoring with a specific error; re-evaluate the affected seed to restore that evidence. Correcting the score of a saved window cannot recover a different center discarded by an older selection implementation. Community spawn suggestions remain biome predictions, and optional End, portal-link, and snow/ice inspections remain separate from scoring.


## System Architecture & Engineering Framework

The search framework operates on three tiers for predictor screening, durability and scoped evidence reporting. Predictor agreement does not establish actual-world false-positive or recall rates:

```
┌────────────────────────────────────────────────────────────────────────┐
│                        Web Control Plane & UI                          │
│  React 19 + TypeScript + Vite + Tailwind CSS + HTML5 Canvas (web-ui/)  │
│  FastAPI/HTTP Daemon (src/seed_search/web/server.py)                   │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ HTTP / REST / JSON
┌───────────────────────────────────▼────────────────────────────────────┐
│                  Python Orchestration & Storage Layer                  │
│  Bounded In-Flight Batch Dispatch (src/seed_search/realm/native_batch) │
│  WAL-Mode SQLite Persistence (src/seed_search/realm/store.py)          │
│  Ground-Truth Reference Oracle (src/seed_search/realm/blueprint.py)    │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ CFFI Zero-Copy In-Memory Pointers
┌───────────────────────────────────▼────────────────────────────────────┐
│                    Native High-Throughput C11 Engine                   │
│  Low-32 Mersenne Twister Preflight (native/blueprint_dynamic.inc)      │
│  2D Half-Open Event-Slab Sliding Window Solver (C11 + OpenMP)          │
│  Cubiomes Bedrock 1.21+ Generator (MC_26_50 / BDS 1.26.52.3)          │
│  Clang Profile-Guided Optimization (PGO) + Link-Time Optimization (LTO)│
└────────────────────────────────────────────────────────────────────────┘
```

1. **Tier 1 — Native C11 Engine (`native/`):**
   - Direct OpenMP multi-threading over batch sizes of up to 16,384 seeds across 34 cores.
   - Low-32 Mersenne Twister PRNG preflight short-circuits ~99.8% of non-viable seeds before biome sampling.
   - 2D event-slab geometric solver evaluates half-open Overworld and Nether window containment with exact integer entry asymmetry (`X - 1023`, `8X - 4095` for active v3; `X - 831`, `8X - 3327` for historical v2) and strict 64-block lattice invariance.
   - Profile-Guided Optimization (PGO) and Link-Time Optimization (LTO) compiled via Clang with `-O3 -march=native`.
2. **Tier 2 — Python Durable Pipeline (`src/seed_search/realm/`):**
   - Zero-copy CFFI memory buffer sharing passes verdicts and coordinate arrays between native memory and Python.
   - Multi-stage pipeline with bounded memory reservation (`max_buffer_bytes`), preventing process runaway.
   - Multi-process and SQLite WAL-mode storage (`RealmStore`) with transactional lease-based checkpoints and automatic failure recovery.
3. **Tier 3 — Web Control Plane & Real-Time Dashboard (`web-ui/`):**
   - High-speed interactive 2D HTML5 canvas renderer visualizing 2048×2048 (and historical 1664×1664) biome palettes, structure footprints, and elevation rasters.
   - Real-time telemetry monitoring throughput, hardware resource utilization, and candidate discovery rates.

Saved highway evidence can be inspected directly:

```sql
SELECT seed,
       json_extract(result,'$.ranking.score') AS smart_score,
       json_extract(result,'$.ranking.bonuses.river_highway') AS river_bonus,
       json_extract(result,'$.terrain_score_metrics.river_highway_connected') AS predicted_highway
FROM candidates
WHERE json_extract(result,'$.screening_revision')='dynamic-envelope-1664-v1';
```

The biome gate uses a world-aligned 64-block lattice at **Y=63, -48, 0 and 160**. The ten surface predicates (nine resource families with peaks and stony shore required separately) use Y=63/160; Lush Caves, Dripstone Caves and Deep Dark use Y=-48/0. Pale Garden does not substitute for Dark Forest, and a broad mountain family does not substitute for Jagged/Stony Peaks. Under Bedrock 26.52 the Mansion start additionally needs a Dark Forest predictor witness at Y=63; under 26.70 a Mansion counts when the game's viability rule accepts it (Dark Forest or Pale Garden over its area, `structures.mansion_rule`). These fixed-Y samples establish model witnesses, not exposed surface biomes, actual cave generation, packed/blue ice quantities or absence of unseen biomes.

**V1 Coastal Continent** evaluates the connected primary landmass against **75–85% of the entire border area**, a connected ocean strip at least **250 blocks wide** touching a continuous border sector at least **1024 blocks long**, and monument containment in coastal water. The half-edge sector is the explicit operational interpretation of the blueprint's “edge or coastal quadrant”; 400 blocks is a preference, not a mandatory upper limit. The ±80-block box around a predicted monument start is an engineering screening envelope, not a known structure footprint. Whole-world certification also requires actual terrain, resource and structure evidence. V2 mountain enclosure has been retired from active scheduling; `terrain --variant all` uses only the profile's active variants. Historical island V1 and V2 saved configurations retain their original meaning and remain readable and reproducible.

```sh
.venv/bin/python -m seed_search doctor
.venv/bin/python -m seed_search baseline --count 1000 --output runs/my-blueprint
.venv/bin/python -m seed_search status --run runs/my-blueprint
.venv/bin/python -m seed_search terrain --run runs/my-blueprint --variant all --limit 1
.venv/bin/python -m seed_search results --run runs/my-blueprint --variant v1 --export
.venv/bin/python -m seed_search verify-terrain --run runs/my-blueprint --variant v1 --top 1
```

Place `--config config/realm.yaml` before the command to select the profile explicitly. Use fresh run directories when changing the contract or computation identity. Above 1000 inputs the existing `--prediction-scale` gate and persisted compatibility report remain required. Baseline survivors already have their scoring inventory; historical deferred inventory commands remain available for older runs. `inventory --all-starts --candidate ...` can retain a separate explicit predictor audit.

Production builds include the count kernel directly through `native/bridge.h` and `native/filters.inc`; no ignored pilot library is loaded. `native/build.py` builds a portable serial extension by default. Optional OpenMP requires an explicitly supplied runtime prefix and, on macOS, an explicit matching host `ARCHFLAGS`. Baseline uses multiple spawned processes with one native/numeric thread each; terrain native threads are configured separately. Concurrent workloads need their own measured resource profile. The existing backend lock serializes shared Python-process handle access while OpenMP parallelizes immutable native column/point work.

The React dashboard in `web-ui/` connects to `seed_search.web.server`, launches explicit native sweeps, and reads durable SQLite progress and paginated candidates. Every editable search setting is sent to the machine: policy, structure targets, selected Overworld biome families (v2), seed count, exact full64 starting index, deficit budget, native threads, and batch size. The v2 palette defaults to all 13 blueprint families; deselecting families creates a custom relaxed palette, recorded in the saved policy and restored on resume. Structure viability, Nether biome requirements, and biome bonuses are unchanged. The probability panel is an uncalibrated historical planning estimate, not a measured campaign success rate. Fixed policy rules are read-only; map and result-view controls affect the display. The **Machine command** card previews the resolved command and policy YAML before launch, then retains the actual command, working directory, and policy used for scan/resume. A preview contains a `<new-run>` placeholder; launch saves the real `policy.yaml` and `launch.json`. Search settings lock while running, paused, or verifying; resume restores the saved settings. See the [UI-to-machine verification ledger](reviews/ui-machine-parity-2026-10-15/IMPLEMENTATION.md) for the tested contract. Initial demo records are labeled illustrative; prediction, terrain screening and actual BDS evidence remain distinct. Existing computation-identity checks still apply when resuming; the dashboard does not certify actual worlds or exhaustive CPU optimality.

See [ENGINE_AUDIT_RESULTS.md](docs/historical_reports/ENGINE_AUDIT_RESULTS.md) for implementation and correctness findings, [BLUEPRINT_FEASIBILITY_ANALYSIS.md](docs/historical_reports/BLUEPRINT_FEASIBILITY_ANALYSIS.md) for requirement feasibility, and [BLUEPRINT_BENCHMARK_RESULTS.md](docs/historical_reports/BLUEPRINT_BENCHMARK_RESULTS.md) for measured throughput, stage costs, cleanup and conditional runtime scenarios. The 30,000-input pilot measured 1,238.23 baseline inputs/second; full-blueprint success probability and verified-world runtime remain unknown.

The following throughput numbers describe the **historical 1536/896 policy**, before the locked-border revision. The original isolated prototype is retained in [NATIVE_BASELINE_PROTOTYPE_RESULTS.md](docs/historical_reports/NATIVE_BASELINE_PROTOTYPE_RESULTS.md). Its 19,835.87/sec C-only rate was not persisted throughput. The implementation and fresh comparisons are recorded in [NATIVE_THROUGHPUT_RESULTS.md](docs/historical_reports/NATIVE_THROUGHPUT_RESULTS.md): full evidence measured 3,061.70 persisted inputs/sec on the repeated 30,000-input cohorts and 2,793.36/sec on the repeated 100,000-input held-out cohort, versus 1,164.12 and 996.41/sec for the fresh Python controls. The final actual CLI held-out comparison measured **3,730.73 full-evidence persisted inputs/sec** versus **1,174.71/sec** for Python. Compact scanning with up to two misses measured **12,226.51 checkpointed inputs/sec**; strict survivors measured **17,252.74/sec**. Each is a three-trial median on 100,000 inputs. The compact cohort saved no natural candidates, so accepted-record cost remains supported by positive fixtures. The 5,000/sec full-evidence target remains unmet.

Native execution is an explicit option for the audited blueprint eligibility profile. The Python route remains the default and the replay adapter remains an oracle. Build a separate native batch extension without replacing the existing generator:

```sh
.venv/bin/python scripts/build_blueprint_batch.py \
  --output runs/my-native-build \
  --openmp-prefix runs/master-implementation-2026-10-10/openmp/install
.venv/bin/python -m seed_search baseline --count 10000 --prediction-scale \
  --executor native --native-build runs/my-native-build \
  --native-threads 16 --native-batch-size 4096 --output runs/my-native-full
```

Omit `--openmp-prefix` for a portable serial build and use `--native-threads 1`. Standard package builds also include `seed_search._blueprint_batch`; `native/blueprint_build.py` builds just that extension. Serial is the default, with the same explicit OpenMP prefix/architecture rules as `native/build.py`. There is no silent fallback if the selected extension or profile is incompatible. Each invocation is bounded to 100,000 inputs; native batches are bounded to 16,384. The pipeline reserves two CPU slots for preparation/writing, limits outstanding batches and bytes, monitors process-tree memory, and preserves WAL with FULL synchronization and disk reserves.

For new v3 dashboard processes, the server first selects `runs/dynamic-baseline-2048/native-corrected-openmp-2026-10-21` when its source hashes and binary identity match this checkout, then checks historical fallbacks. `SEED_SEARCH_NATIVE_BUILD` still overrides selection. The corrected OpenMP build was tested against the corrected serial runtime with exact fixture results at 1, 2, 4 and 34 threads. The personal server was explicitly restarted on2026-10-21 to adopt that selection, preserving its saved run; replacing artifacts alone does not hot-refresh a process. Rebuild after native source changes into a **fresh directory**, using `scripts/build_blueprint_batch.py --output <fresh-directory> --openmp-prefix runs/master-implementation-2026-10-10/openmp/install`, then verify its identity before selection. The bounds optimization intersects Nether-feasible centers with the union of all possible Dark Forest Mansion windows. Saved runs retain their recorded native build identity on resume. Compact Top-K recovers from committed SQLite candidates, so an absent or stale `top50.json` cannot erase a previously committed leader.

The standalone catalog preview (`python -m seed_search.catalog.http_server --root <catalog> --port 3001`) defaults to two owned CPU query processes. `--query-processes 0` retains the reference in-process path; `1` selects a single isolated worker. Admission stays four requests, execution stays two, and the total query allowance stays ten seconds. Warm cache affinity never waits behind a busy worker. Deadlines bound IPC reads and writes; failed jobs return explicit errors, with bounded worker replacement and no automatic replay. Each process has a 64 MiB serialized cache allowance, plus Python overhead. Query children limit their own OpenMP/BLAS threads to one. A simultaneous 34-thread personal sweep can compete for CPU; the isolated query measurements do not establish latency under that combined load. See [query and OpenMP verification](reviews/catalog-query-processes-2026-10-21/REPORT.md).

Private builds accept `--work-chunk 16`, `64` or `128` for measured atomic scheduling experiments. The default remains 16: larger chunks slowed the current compact workload. Reproduce the same-policy comparison with `scripts/benchmark_native_chunks.py --output <fresh-directory> --openmp-prefix <runtime-prefix>`. See [GEMINI_PIPELINE_REVIEW_RESULTS.md](docs/historical_reports/GEMINI_PIPELINE_REVIEW_RESULTS.md) for retained measurements and review findings. Process-tree monitoring failures stop new dispatch; current-process peak RSS cannot replace live parent-and-worker memory.

For compact storage, save predicted survivors and near misses instead of individual rejected inputs:

```sh
.venv/bin/python -m seed_search baseline --count 10000 --prediction-scale \
  --executor native --native-build runs/my-native-build \
  --native-threads 32 --native-batch-size 4096 \
  --retention survivors --max-misses 1 --output runs/my-native-near-misses
.venv/bin/python -m seed_search resume --run runs/my-native-near-misses
.venv/bin/python -m seed_search results --run runs/my-native-near-misses --export
```

`--retention full` saves every processed seed and discovered anchor with all original tasks. `--retention survivors` defaults to one allowed miss under the locked revision (two for historical configurations); specify `--max-misses 0` for strict survivors. A miss is one unmet core structure-count requirement (11 in total) or one missing biome family (13 in total) **at the same evaluation center**. Three villages when six are required is one miss. This allowance applies to baseline predictor requirements; terrain/V1 requirements are evaluated afterward. Near misses stay `PENDING`; all-24 core baseline survivors stay `PREDICTED`. Both retain exact missing requirements, predictor counts, witnesses and uncertainty. SQL stores the near-miss label in `result.retention.classification`, also exported in JSONL/CSV. For example:

```sql
SELECT seed, json_extract(result,'$.retention.unmet_requirements') AS misses
FROM candidates
WHERE json_extract(result,'$.retention.classification')='NEAR_MISS';
```

In compact mode C stops when an anchor already exceeds the allowance and drops its evidence before Python record construction. Accepted near misses receive complete core predictor inventories. Deferred marine requirements do not count against the baseline miss allowance and are not silently certified. Only retained seeds/anchors receive evidence rows and discovery/V1 tasks. Saved near misses remain pending and do not enter automatic terrain evaluation unless `terrain.include_pending` is explicitly enabled in the run configuration. SQLite still atomically commits a completed range, a decision digest and counts with the retained records. These checkpoints permit reliable resume; discarded inputs have no individual evidence and cannot later be reconsidered without rescanning. Status distinguishes processed range coverage from saved row counts. Retention mode and miss allowance cannot change on resume; use a fresh run. Compact scan rates are **checkpointed scanned inputs/sec**, a different storage contract from full-evidence persisted inputs/sec. Neither rate measures actual-game verification or world-discovery time.

The 2048 border has 4,096 defined biome samples (32×32×4), using the same dispersed order and four-Y roles. A missing rare family in the first 64–128 samples does **not** justify rejection: valid late witnesses are regression-tested. Retained origin candidates use the complete lattice for optional biome bonuses; missing families are never inferred from sparse negative samples.

The baseline leaderboard is now an indexed SQLite view. `results --run ... --limit 20`
reads a consistent live snapshot and returns `smart_score`, `leaderboard_rank`,
`unmet_requirements` and the score's `ranking_view`. Verified candidates precede
complete predicted baseline survivors, then near misses, then other pending records.
Near misses with fewer unmet requirements come first; within each group, scores
descend, with candidate ID breaking ties. Active origin-policy runs have at most one
evaluation-center candidate per input seed; historical runs can have several Stronghold anchors.

`smart_score` uses the selected revision's baseline bonus formula. Near misses use the observed
partial predictor score, while deferred full-evidence inventories retain their
provisional interval-midpoint ranking. Missing requirements are not silently waived
or treated as complete scores. JSONL/CSV exports include `smart_score`. Index entries
update in the same transaction as saved candidates and subsequent score/evidence
updates; candidate JSON, coverage and retry digests remain authoritative. Existing
databases acquire the additive view/index when opened through `RealmStore`. The SQL
view hides results during an incomplete rescore revision, and the CLI explains that
the rescore must finish.

For a dashboard or read-only SQLite client:

```sql
SELECT seed, qualification, retention_classification, unmet_requirements, smart_score
FROM candidate_leaderboard_view
ORDER BY ranking_tier, unmet_requirements, smart_score DESC, id
LIMIT 20;
```

Stage profiling is a separate diagnostic build, preserving production performance
and the selected compact miss allowance. Run it on bounded inputs:

```sh
.venv/bin/python scripts/build_blueprint_batch.py \
  --output runs/my-profile-build --profile \
  --openmp-prefix runs/master-implementation-2026-10-10/openmp/install
.venv/bin/python scripts/profile_native_stages.py \
  --native runs/my-native-build --profile-native runs/my-profile-build \
  --locked --output runs/my-stage-profile --count 10000 --diagnostic-count 128 \
  --threads 32 --diagnostic-threads 8 --trials 3
```

Omit the OpenMP prefix and use both thread arguments equal to one for serial builds.
Profiles retain count, total, mean, min/max, worst seed/coordinate and bounded p99
histogram intervals for entered structure stages, all four Y levels, generated biome
IDs and each of the 13 biome-family predicates. Query timings grouped by a family
describe shared generator queries returning that family, rather than independent
family searches. Locked one-miss execution (`--locked`), historical two-miss execution and forced complete diagnostics are
reported separately. Fortress/Bastion share their production scan; separate forced
inventory probes are labeled. Diagnostic timings survive rejected-record discard.
Timing buffers are capped at 64 MiB per call, in addition to the existing native
output/scratch cap. The profiler checks full-record/control parity and measures its
own overhead; these C-only measurements are not persisted throughput.

Historical locked geometry, regressions and measured comparisons are documented in [NATIVE_LOCKED_GEOMETRY_RESULTS.md](docs/historical_reports/NATIVE_LOCKED_GEOMETRY_RESULTS.md). Rebuild private or packaged batch extensions for the revised native policy ABI; previously compiled batch extensions fail with an explicit rebuild message. Use fresh checkpoints when changing geometry or screening identity. `blueprint_config()`, `locked_blueprint_config()`, `river_blueprint_config()` and `outpost_blueprint_config()` preserve historical policies; `origin_blueprint_config()` supplies the active CLI default.

The preceding locked v1 policy (2 Bastions / 4 Shipwrecks, without the river gate) measured **10,192.81 checkpointed inputs/sec** with one-miss compact retention, **5,783.05/sec** with two misses, and **1,281.97 full-evidence persisted inputs/sec** versus **961.98/sec** for the comparable Python control. C-only one-miss screening is 12,646.71/sec. These are three-trial medians; terrain and BDS are separate. The full-evidence 5,000/sec target remains unmet.

Terrain already uses a bounded coarse-to-fine cascade with exact point reuse. The measured 128/32/4 alternative improved the three-control cohort by only 1.76%, so the existing six-level schedule remains. Coarse nomination cannot safely prove a fine-resolution rejection. Complete 4-block density still takes seconds per anchor.

Official BDS verification stays outside screening and retains its persistent 20-attempt budget. `verify-terrain --top 20` selects only eligible finalists within the remaining budget; use `--top 1` for a small first check. Headless execution, exact request caching, same-world tile batching and copied LevelDB inspection already exist. The 16-tile default cap cannot certify all 64 tiles of a 2048 border: oversized or incomplete requests remain PARTIAL. View-distance 5 versus 8 measured about 11 seconds for a tiny region, with partial coverage and block-state differences; no production property change was adopted. Full-world verification time remains unestablished. See the linked locked-geometry report for bounded reproduction commands and retained evidence.

The earlier 1536/896 ranking/profile changes and bounded Mansion reuse are documented in
[NATIVE_RANKING_PROFILE_RESULTS.md](docs/historical_reports/NATIVE_RANKING_PROFILE_RESULTS.md). The longer
matched C controls measured about 2.9% improvement; fresh two-miss CLI trials measured
about 1.9%. These modest scan gains are separate from the much larger leaderboard
query improvement. Rebuild the extension for Mansion reuse; a build with
`--disable-mansion-cache` provides the uncached control. Use a fresh run after a
computation-identity change.

Original controls and raw evidence remain under `runs/native-throughput-2026-10-12/`; no retained prototype runs or source dependencies were removed. The implementation plan is [NATIVE_THROUGHPUT_IMPLEMENTATION_PLAN.md](docs/historical_reports/NATIVE_THROUGHPUT_IMPLEMENTATION_PLAN.md).

## Historical schema 5 island and mountain profiles

The remainder of this section records the prior schema-5 contracts. Statements about defaults, mandatory families, V1 islands and V2 apply only to saved legacy configurations, not the active blueprint profile.

Historical target: **4000×4000 discovery in each dimension, 1536×1536 Overworld, 896×896 Nether**. The [compact search implementation plan](docs/historical_reports/COMPACT_SEARCH_IMPLEMENTATION_PLAN.md) is implemented; measured results and remaining prediction limits are in [COMPACT_SEARCH_IMPLEMENTATION_RESULTS.md](docs/historical_reports/COMPACT_SEARCH_IMPLEMENTATION_RESULTS.md). Older benchmark results retain their original geometry. Use fresh run directories for changed computation identities.

The default `search`, `doctor`, and `benchmark` commands now use the new Realm contract. Explicit schema 3/4 configurations and existing historical checkpoints retain their legacy interfaces. New results are predictions until actual Bedrock evidence establishes otherwise.

The new universal baseline discovers Strongholds in `[-2000,2000)` on both axes and records each anchor separately. Its mandatory Overworld region and Realm border are 1536×1536, centered on that Stronghold and allowed beyond discovery bounds. Village, Trial Chamber, Ancient City and Mineshaft are mandatory, together with the anchor, a broad initial Nether Fortress and at least two of five wooded families. Missing unvalidated predictions remain pending. Savanna is neutral and caves are manual-only.

V1 finds islands with connected surrounding water; V2 finds mountain basins and accepts jagged or steep interiors. Both independently consume the same saved provisionally qualified baseline pool. The former combined variant is retired. Formation-fit status stays separate; promising outside/uncertain footprints remain recorded. Final Nether bounds are 896×896 around exact Stronghold/8, requiring Fortress and Bastion. Exact generated structure enumeration and complete natural-ground validation remain unsupported/unverified; no fully verified Realm candidate is claimed.

The active terrain preferences now require **250,000 square blocks of one connected main island**, favor about **650,000**, and permit area-equivalent diameters up to **1300 blocks**. Disconnected islets do not add to the main island's area; irregular outlines are allowed and border fit uses the sampled footprint. V2 uses an inclusive **surrounding mountains** policy: substantial elevated terrain on at least **16 of 32 directions**, at least **24 blocks** above the sampled interior, at **150–700 blocks**, with no empty angular gap above **135°**. Separate mountains, open passes, rough interiors and water interiors are allowed; strict connected-arc shape is an optional historical policy. These are nomination preferences, with actual geometry verification separate. See [terrain preference update](docs/historical_reports/TERRAIN_PREFERENCE_UPDATE.md). Existing results retain their old policy and need a fresh matching computation identity for further work.

```sh
.venv/bin/python -m seed_search compatibility --output runs/compatibility.json
.venv/bin/python -m seed_search baseline --count 1000 --output runs/my-realm
.venv/bin/python -m seed_search status --run runs/my-realm
.venv/bin/python -m seed_search inventory --run runs/my-realm --limit 20
.venv/bin/python -m seed_search inventory --run runs/my-realm --candidate='<seed>:<sx>:<sz>' --all-starts
.venv/bin/python -m seed_search resume --run runs/my-realm --workers 24
.venv/bin/python -m seed_search terrain --run runs/my-realm --variant all --limit 1
.venv/bin/python -m seed_search results --run runs/my-realm --variant v2 --export
.venv/bin/python -m seed_search verify-terrain --run runs/my-realm --variant v2 --top 1
.venv/bin/python -m seed_search verify-biomes --run runs/my-realm --candidate='<seed>:<sx>:<sz>' --points points.json
.venv/bin/python -m seed_search verify-realm --run runs/my-realm --candidate='<seed>:<sx>:<sz>'
.venv/bin/python -m seed_search verify-caves --seed 12345 --stronghold-x 0 --stronghold-z 0 --provider predictor --output runs/manual-caves.json
```

Use `--config config/realm.yaml` before the command for the explicit profile. Above 1000 inputs, scans need `--prediction-scale`; the persisted compatibility report records that scale is prediction-only. Benchmarks explicitly exercise this mode. `rescore --run <run> --policy <profile.yaml>` changes recorded bonus/score weights without world-generation queries. An interrupted revision resumes with `rescore --run <run> --resume`, using its persisted policy; status remains available while ranking/generation are guarded. JSONL, CSV and readable summaries export every candidate pair, independent of shortlist limits. Export sets publish atomically through `results/current`; resolve that generation once when reading multiple files.

The default eligibility pass records one viable structure-start witness where presence is enough, and visits biome points in small batches until two wooded families are found. It retains incomplete scores and durable inventory tasks. `inventory` completes family-presence bonuses and the canonical biome sample; it does not imply complete start counts or actual generation. `--all-starts --candidate` saves a separate complete bounded predictor start audit. Terrain and verification nominations complete their candidate's scoring inventory before use. `search.inventory_mode: complete` remains available for complete baseline scans.

Biome sampling uses a versioned world-aligned lattice, caches exact full-seed points, and preserves in-border positive witnesses across overlapping borders. A bounded 128-point refinement can resolve additional wooded positives; misses remain pending. Nether and End samples are supplemental; End biome IDs are predictor classes, with actual Bedrock names unverified. All 22 exposed regional/start structure families are available, including buried treasure and the correctly initialized End dimension. Monster rooms and special terrain/decorator features still require separate support.

Docker runs only for explicitly selected verification requests, including optional random low-ranking audits to detect predictor misses. It does not run per baseline seed or automatically check cave diversity. Use `verify-terrain --top N --borderline N --unusual N --random N` to select observations under the persisted budget. The pinned runtime is BDS 1.26.52.3; the native MC_26_50 predictor is separately labeled approximate. The initial verifier limits one server and 16 tiles per request; larger footprints return partial status until their budget is explicitly expanded. Verified-generation ground masking, full-sized formation controls and rare-event recall remain gates, not inferred from the small extraction tests.

Verification skips cached observations by default. `--include-cached` explicitly reviews them without charging new-attempt slots; `--retry-failed` retries failures within the remaining budget. `calibration --run <run>` reports independent V1/V2 formation diagnostics only when complete actual geometry evidence is available. Partial results never become negative truth, and selected-cohort metrics are not population accuracy estimates.

Terrain work uses a fixed saved membership revision for both variants and durable center/resolution/halo queues. Repeated limited invocations advance a rotating pool cursor, retain lower-ranked and failed work, and reuse exact prediction rasters across variants. `--pool-revision pool-00000001` selects a saved membership; `--new-pool-revision` explicitly includes later baseline arrivals. Automatic halo expansion has a resource cap; `--continue-deferred-halos` permits one additional queued expansion per center. Status separates queued pending/deferred units from pool members whose work has not been initialized. Raw terrain storage cost and retention limits still need measurement and policy.

`verify-biomes` explicitly loads up to 16 points in one BDS world. `points.json` is an array such as `[[100,200],[-300,400]]`; every point must be inside the candidate's Stronghold-centered Realm. Stable observed names can establish two wooded families, while absent or unsupported samples stay unknown. Actual surface evidence and bonus intervals are saved separately from prediction scores and exposed in exports. This command never certifies the required structures, exhaustive biome coverage, or whole terrain geometry, and never invokes cave scanning.

Measured performance and exact supported/unverified scope are in [PERFORMANCE_BASELINE.md](docs/historical_reports/PERFORMANCE_BASELINE.md), [REALM_IMPLEMENTATION_RESULTS.md](docs/historical_reports/REALM_IMPLEMENTATION_RESULTS.md) and `runs/realm-implementation-2026-10-10/`.

The completed [master implementation](docs/historical_reports/MASTER_IMPLEMENTATION_PLAN.md) adds mandatory final-square Fortress/Bastion prediction checks, exact eight-Y noise reuse and native quart deduplication. `config/realm.yaml` selects 18 OpenMP threads for its single-process terrain scheduler running alone; baseline remains 30 processes with one native/numerical thread each. Concurrent discovery/terrain/BDS needs a separately measured smaller profile. The code defaults retain serial compatibility. `terrain.scheduler: priority` enables the experimental durable 3:1 ranked/oldest dispatcher; rotation remains the measured default. Native thread counts and numerical-library limits are separate.

`native/build.py` builds a portable serial extension by default. On this Intel Mac, its optional host-only OpenMP build is:

```sh
ARCHFLAGS='-arch x86_64' SEED_SEARCH_OPENMP_PREFIX="$PWD/runs/master-implementation-2026-10-10/openmp/install" .venv/bin/python native/build.py
```

Keep that local runtime prefix while using the OpenMP extension. Its library hash is included in computation identity. Rebuild serial before moving to a machine without that runtime; unsupported multi-thread requests fail explicitly. No AVX ISA flag is shipped by default.

The bounded lower32 experiment has its own checkpoint and explicit raw-only ranking policy:

```sh
.venv/bin/python -m seed_search.realm.raw scan --count 4096 --threads 4 --output runs/raw-diagnostic
.venv/bin/python -m seed_search.realm.raw siblings --selection runs/raw-diagnostic/raw-selection.json --limit 128 --output runs/raw-siblings
.venv/bin/python -m seed_search raw-scan --count 4096 --mode presence --threads 18 --output runs/raw-presence
.venv/bin/python -m seed_search raw-scan --count 4096 --mode capped --ranking geometry --output runs/raw-geometry
.venv/bin/python -m seed_search raw-adaptive --selection runs/raw-geometry/geometry-selection.json --budget 4096 --output runs/adaptive-siblings
```

Use `--resume` with the original range/selection to finish interrupted chunks. Chunk/thread sizes may change while the selection identity stays fixed. Raw counts cover conservative envelopes for all permitted Stronghold centers; they cannot establish joint-center feasibility or generated-world absence. Full64 siblings pass the same required-structure baseline before terrain/verification. Scanner and terrain writes check physical workspace growth/free space as well as the existing logical raster cap. BDS checks host evidence and Docker filesystem headroom before generation. No automatic evidence deletion is performed.

Raw `presence`, `capped`, `complete`, and `reference` modes have different explicit contracts. Only capped/reference counts support the legacy density score. Geometry ranking and adaptive 1/4/16 sibling rounds are bounded experiments with an exploration reserve; independent full64 remains the default because the held-out CPU comparison did not meet the adoption gate. A full32 sweep is not justified by native throughput alone.

## Historical schema 3/4 profiles

The following sections document the preserved earlier profiles and their results. Their boundaries, categories, and defaults apply when an explicit historical configuration is supplied.

> **8 October implementation:** 2304 × 2304 Overworld / 928 × 928 Nether; four categories; mandatory Stronghold and Fortress; separate weighted biome bonus; bounded lower32/upper32 mode. Implementation and bounded verification are complete. Reference search is recommended after the two-key comparison; staged search remains available. The older sweep package is historical. No production sweep has started.

Local full signed-64-bit search for **Bedrock 26.52**, explicitly mapped to the pinned Bedrock fork's **MC_26_50** model. Matching-version Chunkbase is the external prediction reference. Actual Minecraft observations remain separate and optional. The Overworld square is 2304 × 2304; the Nether square is 928 × 928 at the Overworld center divided exactly by eight.

The pipeline searches structures-only locations, enclosed inner islands, ocean islands, and dry flat mountain basins. Bastion is optional and contributes at most two of the ten Nether proximity points. The default fast mode screens joint Stronghold/Fortress center windows before expensive terrain work. Missing predictions and incompatible nomination envelopes are saved in `stronghold-deferred.json` and `stronghold-deferred-seeds.txt`; they are not proof of absence. Recover those cases in a new bounded rank run with `config/review-all.yaml`. Known Stronghold misses mean fast mode can overlook worthy worlds. It then refines density coast connectivity, scores terrain and structures, ranks distinct seeds, and checkpoints completed indices in SQLite. This is a bounded heuristic search, not exhaustive coverage. The pinned density model excludes caves, aquifers, decoration and actual chunk interpolation; woodland is a surface-biome proxy.

Large sweeps require a readiness record matching configuration, source/native identity and verified evidence artifacts. Changing `large_search_enabled` cannot open the gate. Work status and finite pilot budgets are in [PROGRESS.md](docs/historical_reports/PROGRESS.md); current results and commands are in [IMPLEMENTATION_RESULTS.md](docs/historical_reports/IMPLEMENTATION_RESULTS.md) and [SWEEP_COMMANDS.md](docs/historical_reports/SWEEP_COMMANDS.md). The production sweep remains unstarted.

## Commands

From this project directory, with the existing `.venv`:

```sh
.venv/bin/python -m seed_search doctor
.venv/bin/python -m seed_search regression --output runs/sweep-readiness/regression
.venv/bin/python -m pytest -q
.venv/bin/python -m seed_search search --count 10 --workers 4 --output runs/new-pilot
.venv/bin/python -m seed_search rank --seeds seeds.txt --output runs/new-ranking
.venv/bin/python -m seed_search resume --run runs/new-pilot
```

Specify `--config path.yaml` **before** the command. Automatic enumeration applies the SplitMix64 finalizer to `(index + run_key) mod 2^64`; indices never wrap in a run. Supplied seeds are one signed decimal integer per line. JSON/CSV/SQLite seeds are decimal text. Worker scheduling does not affect predictions or ranking.

`search --dry-run` validates the finite workload and readiness gate without starting it. `--stop-after N` saves a partial bounded run for resume verification. Resume checks the original configuration, complete backend/source identity and seed sequence; incompatible resumes fail. Each completed seed is committed independently, so interrupted or out-of-order work is rerun without skipping an unfinished index.

Outputs include all center metrics and explicit rejection/deferred reasons, separate numeric rankings and interval review lists, and shortlist folders with `candidate.json`, Overworld/Nether PNGs and `inspection.md`. Required disputed raw starts remain available for Chunkbase review; they cannot be presented as website-confirmed eligible first. Marker/start border membership is separate from accessible structure footprints.

Optimization details and controlled measurements are in [FILTER_OPTIMIZATION.md](docs/historical_reports/FILTER_OPTIMIZATION.md). Raw MT structure layouts alone can share lower32-bit cache keys; full seeds still determine biome/terrain/viability, and the seed sequence is unchanged. The prior readiness records do not validate this changed algorithm; use the current command and record in [SWEEP_READINESS.md](docs/historical_reports/SWEEP_READINESS.md).

Fresh actual website reviews can be recorded in the schema implemented by `review.py`, then imported:

```sh
.venv/bin/python -m seed_search review --run runs/new-pilot --evidence path/to/fresh-review.json
```

`chunkbase_checked` never becomes an actual-game observation. [Frozen external regression](fixtures/bedrock-26.52/chunkbase-accuracy-audit.json) contains 159 coordinate and 880 structure rows. Six structure discrepancies remain explicitly reviewable. Exact local baseline comparisons detect new drift even within per-type empirical marker conventions. Capped positive lists do not establish complete recall or a false-positive rate.

Diagnostic `benchmark`, `probe` and actual-phone `compare` commands remain available. Their historical artifacts are preserved; stage microbenchmarks alone do not establish end-to-end throughput. The user-skipped Overworld point is not requested again.

## Native build and provenance

The supported install/rebuild path is:

```sh
.venv/bin/python -m pip install --require-hashes -r requirements.lock
.venv/bin/python -m pip install --no-build-isolation --no-deps -e .
.venv/bin/python -m seed_search doctor
```

The dependency lock targets Intel macOS/Python 3.13. The vendored Bedrock backend commit is `294c72ab0392dd818a91d293dbd5774d4874d64b`. [vendor/backend.json](vendor/backend.json) records 33 source/license hashes. Compile flags are `-O3 -std=c11 -fwrapv`, without fast-math. The direct `native/build.py` compilation entry point now changes to the repository root before compiling; its standalone CFFI target is `_native.abi3.so`, matching the Python loader. Prefer the supported editable-install path.

Current implementation verification artifacts are under `runs/implementation-2026-10-08`; `runs/filter-optimization` contains historical measurements; earlier sweep/expansion/preflight/phone/audit evidence remains preserved. [SEARCH_TARGETS.md](docs/historical_reports/SEARCH_TARGETS.md) defines distances and eligibility; [CHUNKBASE_WORKFLOW.md](docs/historical_reports/CHUNKBASE_WORKFLOW.md) defines external review; [GOAL.md](docs/historical_reports/GOAL.md) records the implementation goal and history.

## Distributed sweeps

See [DISTRIBUTED_README.md](docs/historical_reports/DISTRIBUTED_README.md) for disjoint index ranges under a shared run key, per-machine native validation, safe SQLite backups and a read-only aggregate leaderboard. Production execution currently supports up to 34 native threads and 16,384 inputs per batch. The tuner reports bounded native-kernel comparisons; throughput on other machines and complete actual-world certification require their own evidence.

## Sweep verification

The prior `runs/filter-optimization/readiness.json` is incompatible with the new geometry and prediction identity. Final tests, two run keys with 256 inputs per search mode, three 20-seed quart comparisons, worker/resume tests and new-border external reviews are being sealed under `runs/implementation-2026-10-08`. Do not reuse the historical 2000-seed command. [SWEEP_READINESS.md](docs/historical_reports/SWEEP_READINESS.md) tracks the gate.

## Enumeration and biome ranking

`full_64_bit_reference` is the default. `lower32_staged` examines 10,000 distinct raw low32 layouts, keeps 48 by raw cluster proximity plus 16 deterministic exploration selections, and evaluates four unique high32 siblings per layout. Raw placement is shared only for eight audited families. Strongholds, Trial Chambers, Mineshafts, terrain, biomes and final viability are evaluated for each complete seed. The strategy is biased; per-category useful yield must justify any default promotion.

All four categories keep the same mandatory structures. Structures-only retains a base score out of 30; terrain categories retain a base out of 100. A separate sampled resource-family bonus adds at most five points. Surface, Nether and unmeasured cave coverage are labeled separately; biome variety never repairs failed eligibility. Weights and sampling are documented in [BIOME_DIVERSITY_PLAN.md](docs/historical_reports/BIOME_DIVERSITY_PLAN.md). Exact quart reuse shares raw-land booleans only; height and biome sample coordinates remain independent.

## Current landscape and structure policy

`search.example.yaml` enables four categories. The three terrain types share a finite eight-refinement budget; structures-only has its own two-center budget and skips terrain qualification. `enclosed_island` preserves separation, surrounding water/mountains and external woodland; `ocean_island` requires predicted separation plus majority ocean biomes and density water over a 1400-square window and counts woodland on the island; `mountain_basin` checks a 192-block-wide dry/gentle core and a mountain ring within 800 blocks that is connected to the floor without an inner island/moat. Defaults are tunable preferences, with finite raster/sampling uncertainty exposed. Each type has a separate distinct-seed shortlist.

Fortress and Stronghold markers must be eligible inside their respective exact squares. Missing local Strongholds remain unresolved because the enumerator is incomplete. A missing Bastion cannot veto a candidate. Website review must include Stronghold and Fortress; required checks depend on landscape type. Nothing promotes website evidence to actual Minecraft evidence.

A bounded 64 MiB exact per-seed cache separates seeds, operations and height strides. Analysis persists the sampled candidate terrain under `terrain-cache`; report generation verifies its identity and content hash before reuse. Completed-map cache reuse is invalidated by prediction/configuration/renderer/review changes. The original baseline configuration is retained at `runs/sweep-readiness/config/sweep.yaml` for regression.

Web sweeps use compact (`--retention survivors`) storage: surviving candidates and durable range receipts are retained, while rejected inputs have no individual evidence. Billion-seed counts are supported. Whole-run disk projections are advisory for compact scans because output depends on survivors; the 128 GiB default run cap and 16 GiB free-space reserve still guard actual usage and each prepared write. Full-evidence scans continue enforcing whole-run projections.

### Fresh private native setup

Build a compatible private extension from the current source with
`.venv/bin/python scripts/build_blueprint_batch.py --output /absolute/private/native-build`.
For an OpenMP build, pass the installed compatible `--openmp-prefix`; record its
compiler/runtime identity. Launch the local service with
`SEED_SEARCH_NATIVE_BUILD=/absolute/private/native-build` explicitly set in its
environment. Source and compiled-build guards fail closed; missing historical
ignored build directories do not select an automatic serial fallback. Building
is separate from restarting an existing service or resuming an old run.

New Top-50 runs retain 100 distinct candidates (50 primary plus 50 reserve).
The pruning cutoff activates only after all 100 retained slots are filled;
historical 50-capacity runs keep their recorded policy.
