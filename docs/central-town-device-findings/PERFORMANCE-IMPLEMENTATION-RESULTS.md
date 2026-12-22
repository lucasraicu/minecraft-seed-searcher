# Central Town performance implementation results

December 5, 2026 · In progress. This record tracks the approved changes, the 50-bot check for each candidate, and what still needs qualification. [Implementation plan](PERFORMANCE-IMPLEMENTATION-PLAN.md) · [Pack review](PERFORMANCE-PACK-REVIEW.md)

## Selected server candidate

The Round 2 integration base is `54-grave-timer`. It carries the owner-selected `52-bank-labels` Economy bundle with all five first-round Claude fixes. The bundle matches the independent rebuild byte-for-byte, and all five focused logs pass. Its active and installed pack inventory excludes both Stalkers packs and Central Town Lite. Its world lists activate six behavior packs and eight resource packs in the same order as run 46. Lite remains an optional archive for a later client test. The private package contains the active stack, both activation lists, source inputs, checksums, and receipts. Exact-source release qualification remains pending. [Round 2 base ZIP](../../.central-town-private/performance-implementation/artifacts/central-town-round2-base.zip) · [Integration notes](../../.central-town-private/performance-implementation/artifacts/ROUND-2-BASE.md)

## Starting point and profiler coverage

* The owner approved the performance plan, a 50-bot check after every change, and direct Codex implementation. The same Antigravity account reported 0% weekly quota. Codex is reviewing correctness, integration and measurements directly.
* All 5,133 files in the stopped #374 fixture verified against the transfer seal. The matched stack manifest is `c1e07482c36b59b0484ea51048d9ea9632f7fa19848441f678a1556edfce71f6`. The historical timing, script and Spark files covered by the benchmark result checksum list also verified.
* The available profiler set contains two BDS script captures, one idle and one spread-50, plus three Spark native capture files under Endstone. Those cover one initial steady capture and the final join/terrain and steady phases. The Endstone timing arm has three profiler-free 50-bot runs. No standalone BDS-only native sampling file was found. Spark showed chunk ticking and allocation, and its heaviest frame remains unresolved. [Existing baseline and diagnostic receipts](../../.central-town-private/baseline-spread50.2J1UvS/)
* Both Apple devices are listed as unavailable. The owner confirmed the devices are unavailable for testing at present. Device frame times and visual acceptance remain pending while the server and archive checks proceed.

## Map surveyor and changed tiles

The wall tracks Overworld block placements, breaks and explosion damage as events. It maps the position to one of 64 tiles, skips the surface query if that tile is already dirty, and coalesces writes over 20 game ticks. A block change inside the tile currently being redrawn can still keep that tile dirty. The controller checks for work at `:00` and `:30`. By default the survey starts at 18 TPS and stops below 15 TPS on its rolling window. Each dirty tile takes nine waypoint visits, sometimes with a temporary ticking area. Missing archive slots also require a native map craft. [Change tracker and scheduler](../../.central-town-private/performance-implementation/successor/source/server-addons/economy/src/runtime/map_survey_controller.ts) · [Waypoint implementation](../../.central-town-private/performance-implementation/successor/source/server-addons/economy/src/runtime/map_tile_terrain.ts)

Rechecked the raw BDS script profiles using the exact installed bundle's source ranges and a 1,100 µs cap per sampled delta. The controller's TPS heartbeat accounted for about 0.002 sampled seconds idle and 0.001 at spread-50. Neither capture sampled the terrain redraw or native-craft orchestration. The loaded capture contained about 0.55 sampled seconds in Advancements' shared `isMapSurveyor` event filter. That is measured even during ordinary play and remains a separate Round 2 investigation. The profiler captures show little ordinary map work and do not quantify an active redraw or heavy surface edits.

Earlier native attempt 242 completed a two-tile redraw in 59.908 seconds with no lag abort. Its stopped-world audit found that only the two edited maps changed. Check redraw cost separately on a populated copy with a known dirty tile and enough starting TPS, comparing the same workload with the wall clean. The tracker covers specific events, so operator and scripted mass changes may need explicit marking or a manual redraw. [Changed-tile native receipt](../../.central-town-private/performance-implementation/successor/source/reviews/competitive-survival-2026-10-28/RESULT_map_surveyor_changed_tiles_operator-local_242.json) · [Bedrock block event reference](https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/worldafterevents?view=minecraft-bedrock-stable)

## Spread-50 results

Each implementation change gets its own fixture and receipt. A row records the build, 50-player acceptance, steady TPS, lowest five-second loading TPS, tick-thread CPU per tick, private memory, and terrain delivery p90. Source tests and physical device observations are tracked alongside the timing results.

| Candidate | Engine | 50-bot result | Steady TPS | Lowest loading TPS | CPU ms/tick | Private MiB | Terrain p90 |
|---|---|---|---:|---:|---:|---:|---:|
| #374 historical median, three runs | BDS | 50/50, clean exits | 11.4592 | 3.2605 | 87.2026 | 917.48 | 54.129 s |
| #374 historical median, three runs | Endstone | 50/50, clean exits | 13.2277 | 3.0739 | 75.4570 | 1163.54 | 51.852 s |
| #374 current control, run 41 | BDS | 50/50 in distinct cells, healthy Economy, clean exit | 11.4866 | 2.4186 | 86.9228 | 912.37 | 54.757 s |
| Bank guard skips empty ticks, run 42 | BDS | 50/50 in distinct cells, healthy Economy, clean exit | 11.5653 | 3.4378 | 86.4175 | 902.19 | 55.771 s |
| Bank guard caches validated registration, run 43 | BDS | 50/50 and clean exit, TPS coverage rejected | — | 3.3483 | 89.0204 | 910.45 | 58.431 s |
| Same guard build and workload, retry 53 | BDS | 50/50 in distinct cells, healthy Economy, clean exit | 11.3743 | 3.3920 | 87.8444 | 909.66 | 54.555 s |
| Exact UTF-8 counter, run 44 | BDS | 50/50 in distinct cells, healthy Economy, clean exit | 13.0046 | 4.9423 | 76.8410 | 908.49 | 42.556 s |
| Reuse validated ledger payloads for diagnostics, run 45 | BDS | 50/50 in distinct cells, healthy Economy, clean exit | 15.1645 | 8.5738 | 65.8869 | 912.90 | 34.237 s |
| Retire Stalkers, run 46 | BDS | 50/50 in distinct cells, healthy Economy, clean exit | 15.9508 | 8.3066 | 62.6355 | 837.41 | 34.555 s |
| WorldBorder Lite, run 47 | BDS | 50/50 and clean exit, TPS coverage rejected | — | 8.7285 | 61.9342 | 840.99 | 33.461 s |
| All five Claude fixes together, run 52 | BDS | 50/50 and clean exit, TPS coverage rejected | — | 8.6106 | 59.8313 | 840.25 | 32.441 s |

[Historical timing CSV](../../.central-town-private/baseline-spread50.2J1UvS/spread50-comparison.csv)

The current control reproduced the historical steady BDS range. Its loading trough was lower than in the historical runs, so retain all control runs when judging join performance. The upstream fresh-world check rejects the copied save by design. All Central Town acceptance checks passed. [Run 41 receipt](../../.central-town-private/baseline-spread50.2J1UvS/results/spread50-bds-41/20261205T193038Z-bds@1.26.60.6-r41-2bee/central-town-acceptance.json)

## Shorter future benchmarks

The full procedure takes about eight to nine minutes per arm. Run 44 took 89 seconds through boot, idle sampling and bot joins, 300 seconds to settle chunk delivery, 15 seconds before steady measurement and 90 seconds to measure it. An incomplete TPS window can require a fresh run even when every bot joins.

The screening preset keeps the same 50 bots, 50 cells, server settings and 60-second chunk-rate criterion. It lets steady preparation begin after 90 seconds of settling, caps that phase at 240 seconds, and measures 75 seconds of steady play. It probes every 2.5 seconds. The loader validated the preset and its inherited settings. Replaying 10 recorded chunk histories puts the shorter settle phase at 120–143 seconds, with no cap or incomplete views. Those histories project 5:00–5:32 through the end of steady play. A live short control is still needed before comparing candidates. Use the full protocol for confirmation and comparison with the historical runs. The in-flight benchmark sequence uses the full protocol. [Screening preset](../../.central-town-private/baseline-spread50.2J1UvS/harness/configs/central-town-spread50-screen.toml) · [Offline chunk replay](../../.central-town-private/performance-implementation/checks/screen-settle-replay.json)

### Run a comparison from Terminal

Run from the repository root after the current campaign and with Docker Desktop idle, configured for at least eight vCPUs. Use the names of staged fixtures under `performance-implementation/arms/`. The `374` control alias selects the recovered checkpoint. This example compares run 52's five fixes with run 46's Stalkers-free stack.

```bash
python3 .central-town-private/performance-implementation/run-comparison.py \
  --control 46-no-stalkers --candidate 52-bank-labels
```

The default is the short BDS preset. Supply `--mode full` for the original timing, `--engine endstone` for Endstone, or `--dry-run` to resolve the fixtures without starting Docker. The script measures each snapshot sequentially, checks both receipts, and writes a `comparison-*.json` in the private benchmark results folder. Raw logs stay in their run directories. The command needs Python and Docker. It uses no Codex session or model calls. [Terminal runner](../../.central-town-private/performance-implementation/run-comparison.py)

## Bank guard changes

* **Run 42.** The per-tick guard uses a single player list and returns before reading registration on an empty tick. A regression test counts zero empty-tick reads and checks that the first arriving trespasser is moved out on that tick. Strict TypeScript and all eight Bank test entries passed. The candidate script hash is `c6d82a545fc3d74d4daea060ff17098c4c5e7870dd25ba923384534cf27f5c33`. The other 5,132 fixture files verified against the #374 seal. [Test log](../../.central-town-private/performance-implementation/checks/42-bank-idle-tests.log)
  The loaded change was +0.0787 TPS and −0.5053 tick-thread CPU ms/tick against the fresh control. This single run cannot establish a loaded gain. The targeted idle invariant passed in the Bank suite. [Run 42 receipt](../../.central-town-private/baseline-spread50.2J1UvS/results/spread50-bds-42/20261205T193932Z-bds@1.26.60.6-r42-1891/central-town-acceptance.json)
* **Run 43.** The guard keeps its own validated registration snapshot. All production writers to the persisted registration invalidate it before attempting a write, including the presentation repair and rollback paths. Tests verify same-tick enforcement, no second read across unchanged occupied ticks, and a fresh read after a write with uncertain acknowledgement. Strict TypeScript and all eight Bank test entries passed. The candidate script hash is `654fc1367942f7f7a0aa9be8bd305e66fdf10745a393aa3c8b56c54dcd79a370`. [Test log](../../.central-town-private/performance-implementation/checks/43-bank-cache-tests.log)
  The 17 steady TPS replies spanned 80.009 seconds of the 90-second window, or 88.9% coverage. The harness requires 90%. The identical run 53 retry passed. Its 11.37 TPS was 0.11 below the current control and within the historical range. The test confirms fewer reads. The live comparison shows no isolated steady TPS improvement. [Run 43 rejection receipt](../../.central-town-private/baseline-spread50.2J1UvS/results/spread50-bds-43/20261205T194830Z-bds@1.26.60.6-r43-11b4/central-town-acceptance.json) · [Run 53 retry receipt](../../.central-town-private/baseline-spread50.2J1UvS/results/spread50-bds-53/20261205T195751Z-bds@1.26.60.6-r53-5fa1/central-town-acceptance.json)

The normal build on the recovered iMac workspace regenerated the historical competitive feature gates as unqualified, even before source changes. Its bundled script differed from #374 only in those generated flags. The isolated timing builds carry the original #374 flags so the comparison exercises the same features. Treat those bundles as benchmark artifacts. Release packaging requires the normal exact-source qualification workflow and fresh native proof for any affected gates.

## Ledger changes

* **Run 44.** UTF-8 byte accounting now walks UTF-16 code units and handles surrogate pairs explicitly. Six focused tests passed, including an exact 20,000-byte payload and a one-byte overflow. TypeScript passed. Candidate script SHA-256 `417884fc9e375b82ddb683968f7eeb8c8fe5c1351749cbbf285ece915f35d018`. [Test log](../../.central-town-private/performance-implementation/checks/44-financial-state.log)
  It measured 13.0046 TPS, up 1.6303 from the accepted predecessor, and 76.8410 CPU ms/tick, down 11.0034. Lite was disabled in both. Terrain also finished earlier. This single comparison shows a gain for the candidate run. Later measurements help judge how much of that gain persists. [Run 44 receipt](../../.central-town-private/baseline-spread50.2J1UvS/results/spread50-bds-44/20261205T200648Z-bds@1.26.60.6-r44-b8fd/central-town-acceptance.json)
* **Run 45.** Diagnostics reuse successful validation of an identical immutable payload string on the same hold object. The read-only validator still checks the hold identity, coins, state and ownership fields on every pass. Full invariant calls and financial persistence continue to use the strict path. Seven focused tests passed, including changed payloads, malformed values and a fresh audit. TypeScript passed. Candidate script SHA-256 `dd9c0dd2a85c3630cd7ac5dd9774cafa5457c7a2b9c63067b4368a41339b9692`. [Test log](../../.central-town-private/performance-implementation/checks/45-financial-state.log)
  With validation reuse added, steady TPS increased from 13.0046 to 15.1645 and CPU time declined from 76.8410 to 65.8869 ms/tick. The candidate recorded 32.0% more steady TPS and 24.2% less tick-thread CPU than the fresh #374 control. This is one accepted timing per build. Both had Lite disabled. [Run 45 receipt](../../.central-town-private/baseline-spread50.2J1UvS/results/spread50-bds-45/20261205T201531Z-bds@1.26.60.6-r45-dd82/central-town-acceptance.json)

## Stalkers withdrawal preparation

Read a disposable copy of the #374 LevelDB. The audit examined five player records and 73 actor records and found no pending Stalker proof marker, persisted Don't Blink ID in player data, or Stalkers actor identifier in the actor records. The candidate preserves the legacy ID and evidence handling for other saves. Its profiles count 15 current milestones. The first gameplay pass found the test for the percentage display still expected the old denominator. After updating the assertion, all 1,001 gameplay tests passed. The run 46 fixture has six behavior packs and eight resource packs in the original relative order. [Stopped-save audit](../../.central-town-private/performance-implementation/checks/374-stalkers-save.json) · [Full gameplay retest](../../.central-town-private/performance-implementation/checks/46-stalkers-gameplay-retest.log) · [Run 46 stack inventory](../../.central-town-private/performance-implementation/checks/46-no-stalkers-stack.json)

Run 46 passed at 15.9508 TPS, 62.6355 CPU ms/tick, and 837.41 private MiB. Against run 45, this single comparison gained 0.7863 TPS and used 75.49 MiB less private memory. Both arms had Lite disabled. [Run 46 receipt](../../.central-town-private/baseline-spread50.2J1UvS/results/spread50-bds-46/20261205T202416Z-bds@1.26.60.6-r46-0ff5/central-town-acceptance.json)

## Optional WorldBorder resource test

Run 47 adds the first Central Town Lite comparison to the run 46 stack. The archive is 37 KB and redirects 22 directional emitters to eleven separate texture paths. Each texture dropped from 256 × 6144 to 128 × 3072, with matching UV scaling. The eleven PNGs total 76,587 bytes, down from 910,668 for the originals. That is an asset-size measurement. The original WorldBorder pack is still present on the client and device timing is pending. The offline audit found zero duplicate paths or IDs inside the new archive and zero unexplained overlaps with active packs. The only 22 intentional overlaps are the WorldBorder particle definitions. [Prototype archive](../../.central-town-private/performance-implementation/client-candidates/border-half/Central-Town-Lite.mcpack) · [Compatibility receipt](../../.central-town-private/performance-implementation/checks/47-lite-border-compatibility.json)

Run 47 recorded 17 steady probe replies, with coverage below the 90% requirement. All other checks passed. Claude reported intermittent host-side test work overlapping runs 46 and 47. Tick CPU, process core use and terrain were close across those arms, but the partial row is insufficient to establish Lite's server impact. The 52 launcher initially stopped at the failed dependency. It was restarted independently because its control is the accepted run 46. [Run 47 receipt](../../.central-town-private/baseline-spread50.2J1UvS/results/spread50-bds-47/20261205T203259Z-bds@1.26.60.6-r47-c633/central-town-acceptance.json)

## Claude patch integration

The owner switched these five fixes to one combined server benchmark. Run 52 compares against run 46, with the same server stack and Lite inactive in both. Run 47 remains the independent Lite resource comparison. The intermediate builds are retained as snapshots for diagnosis, with no separate 50-bot result for runs 48–51. The original Claude patches and test report are in the scratch work area. The following counts are independent tests on the integration copy.

| Build | Source review decision | Independent focused tests | Candidate script SHA-256 |
|---|---|---:|---|
| 48 | Applied the inventory-first token check. Kept the interval and spawn/inventory event handlers. | 4 | `cea4413e97d2f743d4df001e8a2daaee729ee4f84173a709c6c93494fe48ed70` |
| 49 | Adapted the proposed milestone optimizations. Audit only when evidence supports an unconfirmed award. Skipped the proposed shared ledger verdict because the engine exposes mutable state and a generation check cannot prove every callback left it unchanged. | 4 | `37f39403449537d06adcb268cd8d356208f22b388814e765bd648584160f04f6` |
| 50 | Applied the shelf viewer gate before maintenance and storage readiness. Kept the proximity recheck after moving through asynchronous refreshes. | 6 | `c47477cfb023556e461087482105313fe17570bcf817f89f0c1897d31160197f` |
| 51 | Applied the durable sale precheck. Preserved the financial path during Bank maintenance and for pending announcements. | 8 | `1753f1cf40c264dd1775e1c4b0a805d215d5cb36b4633d740d552081604679f1` |
| 52 | Applied the label viewer gate before checksumming the registry. Kept label cleanup for departing viewers. | 4 | `707a4facd231f99ad88123e900f428a9e34c1733e96536804a55de4dd4a299f2` |

Strict TypeScript passed for all five candidates. [Claude's report and original patches](../../.central-town-private/performance-implementation/claude-work/) · [Integration test logs](../../.central-town-private/performance-implementation/checks/)

Run 52 completed the 50-bot load with a healthy Economy and clean exit. Its tick-thread CPU was 59.8313 ms/tick versus 62.6355 in run 46, but steady TPS did not meet the sampling coverage requirement. A fresh matched comparison with 2.5-second probes can qualify both builds under the shorter procedure. [Run 52 receipt](../../.central-town-private/baseline-spread50.2J1UvS/results/spread50-bds-52/20261205T205435Z-bds@1.26.60.6-r52-093c/central-town-acceptance.json)

## Combined verification

* All 1,024 gameplay tests, all 33 runtime suites and all eight Bank test entries passed on the integrated source. The Bank suite also covers a surveyor-only tick, an operator and a player in another dimension. [Gameplay log](../../.central-town-private/performance-implementation/checks/combined-gameplay.log) · [Runtime log](../../.central-town-private/performance-implementation/checks/combined-runtime.log) · [Bank log](../../.central-town-private/performance-implementation/checks/combined-bank.log)
* The core suite passed 890 of 891 tests. Its arena queue test expected an entrance-consent error where the server reported an unresolved arena/combat obligation. The same case failed on the sealed #374 source with the same error. This remains part of the baseline test debt. [Integrated core log](../../.central-town-private/performance-implementation/checks/combined-local-tests.log) · [Sealed-source reproduction](../../.central-town-private/performance-implementation/checks/original-arena-queue.log)
* The 29-file source and test patch passed a dry application against the original #374 Economy tree. It accompanies the disposable candidate and requires the separate Stalkers pack-list change for a matching fixture. [Candidate source patch](../../.central-town-private/performance-implementation/artifacts/central-town-performance-source.patch)

The owner requested a Claude coding prompt for five follow-on fixes while the benchmarks run. The linked assignment uses separate patches and scratch scope. Codex staged each patch for review and retained one 50-bot timing run for the combined fixes at the owner's direction. [Claude prompt](CLAUDE-PERFORMANCE-IMPLEMENTATION-PROMPT.md)

## Round 2 review and run order

Patches 06–11 apply cleanly in a dry run against the staged Economy source. The Advancements and Grave script patches apply cleanly to their staged pack copies. Claude's reported suite totals belong to Claude's scratch tree. The review below records integration decisions and the checks still needed on this stack. [Claude's report and patches](../../.central-town-private/performance-implementation/claude-work/round2/)

| Patch | Review disposition | Qualification |
|---|---|---|
| 06, financial heartbeat | Stage the no-work predicates. The reported five-to-two count is an estimate from production call sites. The scratch mock measured four to two. | Verify the same auction opening, lottery draw, arena advance, refunds and evening recovery across scheduled and boundary cases. Count actual audits separately from timing. |
| 07, team bases | Withdrawn in Claude's addendum. It could extend revocation for an unflagged ledger failure from 10 to 40 ticks while a published grant remains active. | |
| 08, combat heartbeat | Stage the empty-town change once its quiescent and first-join cases pass. The boundary guard consumes the last readiness verdict. | Measure zero-player CPU. Verify that pending match outcomes, cleanup, temporary permissions and the first join after a ledger fault take the full path. |
| 09, restock | Withdrawn in Claude's addendum. The cursor advance during an unflagged ledger failure could change which template refills first after recovery. | |
| 10, combat-log reconciliation | Stage the read-only pending-binding check. The authoritative recovery loop remains responsible for classification and action. | Cover READY, COMPLETE, EXEMPT, invalid record and reconnect with no ledger readiness. |
| 11, civic zones | Stage the frozen view for read-only callers. Cache invalidation still follows the saved raw property on each read. | Verify a zone edit, a malformed registry, damage denial, notices and spawn handling. |
| 12a, Advancements | Candidate for the surveyor identity and piglin event-order changes. Codex applied it alone to a fresh copy of the selected pack. Both supplied surveyor tests and the piglin script syntax check passed. | Qualify real piglin bartering awards and native departed-player dispatch. The departed-player mock covers an `isValid` getter that returns false and a `name` getter that can throw. |
| 12b, Advancements biome cache | Held. Stationary players could see operator biome edits later. Independently verified that 12a followed by 12b reproduces the original patch byte-for-byte. | |
| 13a, Grave script | Keep the self-teleport optimization independent of the timer. Its 1 mm tolerance needs an in-world displacement check. | Verify correction after movement, label repair, inventory custody and collection. |
| 13b, Grave timer | Owner approved one second. `54-grave-timer` is a single-entity-file change on run 52, with the second block-repair trigger and the original immobility handler retained. | Native BDS emitted at ticks 20, 40 and 60. The displaced grave returned, its label repaired, and its seeded item stack survived. Run 101 passed the matched 50-bot timing. |

The timer overlay builder only adds the Grave vendor's `entities/grave_inventory.json` to its existing allowed assets. All 19 Python builder tests passed. Independent archive builds were byte-identical, contained exactly one changed member versus the control build, and matched the single changed file across the 4,930-file run 52 fixture. [Grave candidate archive](../../.central-town-private/performance-implementation/round2-integration/grave-timer-archive/Gravestones%20V2.0.8.mcaddon) · [Static acceptance](../../.central-town-private/performance-implementation/checks/54-grave-timer-static.json) · [Builder tests](../../.central-town-private/performance-implementation/checks/54-grave-builder-tests.log)

The cold rollback boot passed with the exact checkpoint, binary, and pack list. The original NetherNet startup stalled at its services check in the isolated container. A fresh copy with the benchmark's local-only RakNet settings passed readiness, Economy health, and clean stop. The post-boot seal check verified all 4,773 static stack files and the original checkpoint still matched all 5,133 transfer hashes. Docker Desktop returned to four vCPUs before the native probe. The probe then passed on a separate private copy with the same isolated network settings. [Offline rollback receipt](../../.central-town-private/performance-implementation/checks/restored-374-local.json) · [Native grave timer receipt](../../.central-town-private/performance-implementation/checks/grave-timer-probe.json)

The `55-round2-review` fixture contains patches 06, 08, 10, 11 and 13a. It uses the per-tick Grave event so run 54 can measure the timer separately. The Economy bundle SHA-256 is `434167c715f09bf4c986121ce76f8de20ef2580fe6b0bb358f459a349da67f07`. Both strict TypeScript configurations, nine focused core tests, 85 gameplay tests and five Grave script tests passed on the staged copy. The Economy checks ran after run 52 finished. [Core tests](../../.central-town-private/performance-implementation/checks/55-round2-core.log) · [Gameplay tests](../../.central-town-private/performance-implementation/checks/55-round2-gameplay.log) · [Grave script tests](../../.central-town-private/performance-implementation/checks/55-grave-immovable-tests.log)

### Grave timer comparison and package

| BDS 50-bot screen | Steady TPS | CPU ms/tick | Private MiB | Lowest loading TPS | Terrain p90 | Probe coverage |
|---|---:|---:|---:|---:|---:|---:|
| Per-tick control, run 100 | 15.3515 | 65.0702 | 832.46 | 7.7428 | 33.534 s | 96.75% |
| One-second timer, run 101 | 16.9254 | 59.0508 | 827.94 | 9.6565 | 29.953 s | 93.35% |

Both arms passed with 50 bots in 50 cells, complete terrain settling, and a healthy Economy. The timer arm measured 1.5739 more TPS and 6.0194 less CPU ms/tick in this pair. The byte-identical saves had six persisted grave actors. The run did not count which graves were ticking, and one comparison gives no repeatability estimate. The selected timer build also passed the independent native behavior probe. Docker returned to its original four vCPUs. [Matched comparison receipt](../../.central-town-private/baseline-spread50.2J1UvS/results/comparison-screen-bds-100.json) · [Save inventory](../../.central-town-private/performance-implementation/checks/grave-timer-matched-save-inventory.json)

The archive SHA-256 is `3a3120a77451e751993ca78ba7fc922bf31e5cbc8b11f2bcc936b0d3444f2227`.

### Measurements from Claude's addendum

Prepare 06, 08, 10, 11, 12a and 13a on the selected 54 base, which already includes 13b. The older 55 review fixture predates the timer and 12a. Use Claude's 18–19 TPS estimate as a prediction only. Run 101 measured 16.93 TPS with the timer, and the actual effect of the other Round 2 changes has yet to be measured. [Claude's addendum](../../.central-town-private/performance-implementation/claude-work/round2/REPORT.md#addendum-before-the-round-2-runs-december-5-2026)

* Compare matching 50-bot spread and clustered workloads. Keep the clustered terrain and bot activity consistent, and use targeted actions to verify the affected gameplay.
* Capture several minutes of zero-player TPS and tick CPU on the matched builds to test whether the old 18.5 TPS idle result still applies.
* Measure active grave counts and `grave:immovable` event rates in a diagnostic run. The completed timer comparison established six saved graves, with their active count unmeasured.
* Collect one separate capped BDS script profile after the timing runs to locate the remaining script cost.

### Proposed Round 2 run schedule

Use `54-grave-timer` as the control. Assemble the candidate by applying 06, 08, 10, 11, 12a and 13a to that stack, then run the focused patch checks before starting Docker. Both configurations include the first-round fixes and the one-second grave timer, with Stalkers removed and Lite off. The schedule uses one disposable BDS instance at a time.

| Order | Build and workload | Timing and purpose |
|---|---|---|
| 1 | Control, 50 bots spread across the world | Short preset. Measure 75 seconds after terrain settles. |
| 2 | Round 2 candidate, 50 bots spread across the world | Same short preset and coordinates. Measure what the six patches add as a bundle. |
| 3 | Control, 50 bots clustered in the plaza | Use the staged plaza grid with the short timing settings and 2.5-second probes. |
| 4 | Round 2 candidate, 50 bots clustered in the plaza | Match run 3 to see how the bundle behaves when players share chunks. |
| 5 | Control, zero players | After 30 seconds of warmup, collect 180 seconds of TPS and tick CPU. |
| 6 | Round 2 candidate, zero players | Same warmup and 180-second window. Check the idle heartbeat benefit and the old 18.5 TPS observation. |
| 7 | Round 2 candidate, 50 spread bots, BDS diagnostics | Capture one 90-second script profile after settling, then count distinct graves emitting `grave:immovable` and their event rate in a separate diagnostic window. Record an available loaded-grave census outside measured windows in runs 1–4. |

The four unprofiled load runs report steady TPS, tick CPU per tick, memory, terrain time, and probe coverage. Both spread and plaza pairs use a minimum 90-second settle and wait for the chunk-rate criterion. Validate the short plaza preset and the empty-server sampler before launch. Repeat a rejected arm only as needed to obtain a matched receipt. Budget about 35–45 minutes for these seven sessions, with timing dependent on terrain settling and retries. After the benchmark series, run targeted gameplay checks for the affected financial, combat, civic, Advancements, and Grave paths.

### Authorized Round 2 Docker queue

The owner approved all seven sessions and an 80% minimum TPS probe span for this campaign. The short workloads retain 2.5-second sampling. The pinned Docker preflight checked the zero-player workload, plaza and profile presets, and verified that 80% passes and 79% is rejected. Earlier results retain their published thresholds. Timing sessions use one network-isolated Docker container at a time.

The assembled `56-round2` candidate includes 06, 08, 10, 11, 12a and 13a on `54-grave-timer`. Strict TypeScript, the compatibility builder's 19 tests, and both 12a surveyor tests passed. Comparing the exact fixtures checked 4,930 files and found four expected script changes. The patched 56 Economy bundle differs from the 55 test build only in one generated source path comment. The campaign uses private copies of those verified bytes. Its diagnostic fixture adds a separate post-profile counter for active graves and events. [Claude review handoff](CLAUDE-ROUND-2-CANDIDATE-REVIEW.md) · [Fixture verification](../../.central-town-private/performance-implementation/checks/56-round2-fixture.json)

The detached queue records phase and run status, raw console and sampling series, TPS probe coverage, tick CPU, memory, Economy checks, bot and terrain state, census replies, and Docker shutdown status. Each completed job writes a diagnostics receipt and leaves the raw files in the benchmark results directory. The queue also keeps the script profile and grave event receipt from session 7. Docker returns to four vCPUs after the queue. The owner will signal when to analyze the collected results. [Queue status](../../.central-town-private/performance-implementation/round2-campaign/queue.json) · [Campaign log](../../.central-town-private/performance-implementation/round2-campaign/campaign.log)

Claude's independent `56-round2` review matched the integrator's fixture inventory and reported no blockers for timing. Claude reported 100 gameplay tests, 35 core tests, and seven pack tests passing, with both typechecks passing. The source review traced the fresh readiness check at arena activation and identified two esbuild-only helper renames. Patch 08's empty-town heartbeat is assessed in the idle pair. Piglin award behavior, the combined grave timer and handler, and the other targeted live checks remain part of gameplay qualification. [Claude's review](../../.central-town-private/performance-implementation/claude-work/round2/REVIEW-56.md)

### Round 2 results

All seven BDS sessions passed. The campaign finished at 4:07 p.m. Pacific on December 5 and restored Docker to four vCPUs. Each timing pair used the same workload hash and server binary. All loaded arms had 50 bots and completed terrain settling. Probe coverage was 96.7–98.6% across the timing arms, above both the authorized 80% cutoff and the previous 90% cutoff. Economy was healthy and each server exited cleanly. [Queue and per-run receipts](../../.central-town-private/performance-implementation/round2-campaign/)

| Workload | Control TPS | Round 2 TPS | TPS change | Control CPU ms/tick | Round 2 CPU ms/tick | CPU change |
|---|---:|---:|---:|---:|---:|---:|
| Spread 50, runs 120–121 | 16.5076 | 16.7492 | +0.2416 | 60.5324 | 59.5989 | −1.5% |
| Plaza 50, runs 122–123 | 19.2955 | 19.6104 | +0.3149 | 34.6198 | 33.5217 | −3.2% |
| Zero players, runs 124–125 | 20.0011 | 19.9999 | Effectively flat | 3.4978 | 3.1428 | −10.1% |

These are single matched pairs. The spread result fell short of the 18–19 TPS prediction. The earlier 16.93 timer result came from a separate pair. This campaign's matched timer control was 16.51. The spread candidate's private memory rose 8.35 MiB and terrain p90 improved 0.29 s. In the plaza, private memory rose 0.33 MiB and terrain p90 improved 0.44 s. The lowest five-second loading TPS was essentially flat in spread and rose by 0.18 in plaza. The plaza workload uses closer spacing and stationary bots, so its higher TPS describes that workload. Both current builds reached the 20 TPS idle ceiling. The full patch bundle reduced idle CPU, and this pair cannot assign that saving to patch 08 alone.

### Script profile and graves

The profiled run recorded 15.31 TPS and one scripting watchdog high-memory warning. It finished cleanly, with zero scripting errors. None of the six unprofiled timing arms logged a watchdog warning. All seven arms logged the same expected RakNet transport banner under the isolated bot setup. The profile's TPS belongs to the instrumented workload. [Profile run receipt](../../.central-town-private/performance-implementation/round2-campaign/round2-07-script-profile/diagnostics.json)

* **Advancements is the largest remaining measured script stack.** Its per-player scheduler accounts for 8.63–9.97 capped seconds out of 19.97, or 43–50%. Location criteria account for 1.83–3.49 capped seconds within that work. The range reflects the two adjacent-delta attribution conventions, and inclusive stacks overlap. The audit's small inventory capacity hoists and session gates are worth testing in isolation. The longer biome cache is still held. [Capped profile](../../.central-town-private/performance-implementation/round2-campaign/round2-capped-bds-profile.txt) · [Add-on audit](ADDON-PERFORMANCE-AUDIT.md)
* **Ledger audits are a smaller share of the current profile.** `getDiagnostics` dropped from 25.78–26.18 capped seconds on the historical #374 profile to 0.65–0.82 on 56. UTF-8 counting dropped from 23.70–23.82 to 0.007–0.016. This compares two stacks and reflects cumulative changes. It gives no per-patch timing for Round 2. Economy's portable inventory scan and Grave's protected-item scan together account for about 1.58 capped seconds in the current run. [Capped profile](../../.central-town-private/performance-implementation/round2-campaign/round2-capped-bds-profile.txt)
* **All six loaded graves emitted timer events in the diagnostic window.** The run counted 360 `grave:immovable` events over 1,200 game ticks and 73.98 wall seconds. That is one event per 20 game ticks per grave, or about 4.87 events per wall-clock second across the six graves. The four unprofiled load arms confirmed grave presence with `Test passed` and returned no numeric census. This confirms timer cadence on 56 without measuring each grave's native ticking cost. [Grave diagnostics](../../.central-town-private/performance-implementation/round2-campaign/round2-07-script-profile/diagnostics.json)

Keep `56-round2` as the candidate for targeted gameplay and release qualification. The evidence shows modest server improvement in both 50-bot workloads and lower CPU use at idle. Targeted live award, combat, financial, civic and grave checks, and exact-source release qualification, remain outstanding.

The civic guard accounted for 1.19–1.22 capped seconds in the spread-50 BDS profile, about 6% of the 19.97 capped script seconds. The recurring entry and exit checks were about 0.75–0.76 s, and the hostile sweep about 0.36–0.37 s. These figures cover the civic guard across all registered zones. The 19.61 TPS plaza result includes civic protection, and there is no isolated zone comparison. Patch 11 already reuses the parsed registry. A remaining candidate is to read each player's dimension and location once per notice pass, then check that snapshot against the zone bounds. [Civic guard source](../../.central-town-private/performance-implementation/round2-integration/candidate-source/server-addons/economy/src/gameplay/civic_guard.ts#L52) · [Capped profile](../../.central-town-private/performance-implementation/round2-campaign/round2-capped-bds-profile.txt)

## Round 3 integration and timing

Integrated Claude's eight patch files on `56-round2` to produce `57-round3`. The patches cover Advancements scheduling and biome reuse, inventory scan capacity in three packs, Economy bounty-compass cleanup, Land Claim saves and lookup, and Grave chunk loading. The combined candidate preserves the pack order, civic guard, WorldBorder, and the grave timer for loaded graves. The fixture comparison recorded 11 intended runtime differences across the 4,930-file base and 4,931-file candidate, including the new Advancements helper. Both TypeScript configurations passed. Independent checks passed 21 focused gameplay tests, 53 tracker tests, and 11 pack tests. The compatibility builder produced three overlay archives. [Claude's handoff](../../.central-town-private/performance-implementation/claude-work/round3/REPORT.md) · [Fixture inventory and patch digests](../../.central-town-private/performance-implementation/checks/57-round3-fixture.json)

All three archives passed a byte comparison for every changed pack payload. The native loaded-grave probe passed the timer cadence, displacement, label repair, and inventory checks. [Native probe receipt](../../.central-town-private/performance-implementation/checks/round3-grave-validation.json)

The local queue started at 4:37 p.m. Pacific. It compares the matched spread-50, plaza-50 and zero-player pairs, then captures a separate script profile and grave-event census. The minimum accepted probe span is 90%, with a 2.5-second cadence. The one-shot report is scheduled for 6:00 p.m. Pacific and will show the benchmark receipts available at that time. The timing pairs measure the combined candidate. Separate lifecycle qualification is needed for claims, bounty cleanup, and recovery from unloaded grave chunks. Probe averages and sampled thread CPU do not provide an exact per-tick p99. [Round 3 queue](../../.central-town-private/performance-implementation/round3-campaign/queue.json) · [Campaign log](../../.central-town-private/performance-implementation/round3-campaign/campaign.log)

### Round 3 results

All seven runs passed and Docker returned to four vCPUs at 5:13 p.m. Pacific on December 5. Rechecked the three matched workload hashes, all 11 recorded fixture changes, and clean server teardown. TPS coverage ranged from 96.6% to 100.0% for the six timing arms and was 94.4% for the separate profile arm. The scheduled 6:00 p.m. job started and stalled while Python was opening a file. I generated the report from the receipts on December 6 and cleared the stalled job. [Detailed report](../../.central-town-private/performance-implementation/round3-campaign/scheduled-analysis-1800.md)

| Workload | Round 2 control TPS | Round 3 TPS | TPS change | Control CPU ms/tick | Round 3 CPU ms/tick | CPU change |
|---|---:|---:|---:|---:|---:|---:|
| Spread 50, runs 130–131 | 18.5275 | 18.6905 | +0.1630 | 53.9166 | 53.4404 | −0.9% |
| Plaza 50, runs 132–133 | 19.8469 | 19.7804 | −0.0665 | 30.9838 | 31.6277 | +2.1% |
| Zero players, runs 134–135 | 19.9994 | 19.9963 | Effectively flat | 3.1584 | 2.0854 | −34.0% |

The clearest observed improvement was idle CPU. Loaded changes were small in both directions. The Round 3 spread control is the same build that measured 16.75 TPS in the prior campaign. It reached 18.53 TPS here, so the same-campaign comparison attributes only the 0.16 TPS difference to the candidate pair. Each workload had one matched pair, so its repeatability is unknown. Bounty cleanup and claim-save hitch reductions were not isolated in these runs.

Advancements remains the largest captured script stack. The location criteria still account for 2.00–3.88 capped seconds out of 21.20. The separate profile arm logged one high-memory watchdog warning and shut down cleanly, as its Round 2 counterpart did. All six unprofiled arms had no scripting errors or watchdog warnings. After profiling, four graves emitted 61 immobility events over 1,200 ticks, and five graves were loaded at the final census. Round 2 had six active graves and 360 events. These captures describe different builds and observed grave activity. They leave patch 17's isolated native cost and unloaded-grave recovery unqualified. [Capped profile](../../.central-town-private/performance-implementation/round3-campaign/scheduled-capped-bds-profile.txt) · [Diagnostic receipt](../../.central-town-private/performance-implementation/round3-campaign/round3-07-script-profile/diagnostics.json)

The grave timer comparison runs serially with eight Docker vCPUs.

```bash
runner=.central-town-private/performance-implementation/run-comparison.py
python3 "$runner" --control 52-bank-labels --candidate 54-grave-timer
```

## Round 3 follow-up results

The reduced queue used build `57-round3` and BDS 1.26.60.6. Standalone native profiling, Lite delivery, warm grave recovery and the cold grave/claim restart finished. The native diagnostic used the isolated 50-cell spread-50 workload. The gameplay checks used a separate disposable copy and joining test clients. Docker returned to four vCPUs and the test servers stopped. [Approved plan](PERFORMANCE-IMPLEMENTATION-PLAN.md#round-3-follow-up--december-6-2026) · [Queue and receipts](../../.central-town-private/performance-implementation/round3-followup/queue.json)

### Standalone native BDS · run 05

Linux `perf` sampled user CPU on `MC_SERVER` at 97 Hz with DWARF unwinding. The run captured **8,691 samples over 89.99 seconds** with median stack depth 17 and no lost-event markers. All 50 bots joined, occupied 50 cells, and finished terrain settling. Probe span was 97.26% over the 90-second window. The diagnostic recorded **17.1131 TPS**, **58.3825 tick-thread CPU ms/tick**, and **835.37 MiB** private memory. It logged zero script errors or watchdog warnings. The upstream harness flagged the intentionally populated world, as on the earlier campaigns. The copied-world diagnostic checks all passed. Read these numbers as an instrumented observation, separate from the unprofiled Round 3 result of 18.6905 TPS. [Diagnostic receipt](../../.central-town-private/performance-implementation/round3-followup/05-diagnostics.json) · [Raw profile](../../.central-town-private/baseline-spread50.2J1UvS/results/round3-followup-05-native/20261206T085634Z-bds@1.26.60.6-r140-89bb/private-profiles/native-perf.data)

The BDS ELF is stripped. The analysis tied addresses to unwind ranges from the exact ELF, then attributed callchains using exact function anchors from the matching Endstone symbol map and separately labeled hints from the earlier Spark record of the same binary. These are weighted stack categories and CPU estimates for run 05. The raw leaf was unnamed in 96.39% of samples. The table assigns additional samples only when there is usable ancestry.

| Callchain category | Samples | CPU share | Estimated ms/tick |
|---|---:|---:|---:|
| Scripting and its native calls | 1,506 | 17.33% | 10.12 |
| Chunk ticking and terrain | 1,498 | 17.24% | 10.06 |
| Entities/AI | 243 | 2.80% | 1.63 |
| Networking | 118 | 1.36% | 0.79 |
| Other identifiable | 15 | 0.17% | 0.10 |
| Unassigned | 5,311 | 61.11% | 35.68 |

The strongest named engine frame is `LevelChunk::tickImpl`, present in 1,492 samples. The 61.11% unassigned share leaves the exact engine/script split uncertain. Run 05 gives insufficient evidence to assign 47–50 ms/tick to engine work outside scripting or to blame a particular add-on for chunk cost. **Next performance target is chunk residency.** Inventory permanent ticking areas and quantify the chunks kept ticking outside player coverage on the fixed spread-50 route. If a removable or oversized always-loaded area is confirmed, isolate its owner and test that one change against build 57 with the same 50 cells and gameplay checks. A concrete add-on candidate requires that evidence first. [Native attribution](../../.central-town-private/performance-implementation/round3-followup/05-native-analysis.json)

### Lite delivery and gameplay results

| Run | Result | Verified evidence |
|---|---|---|
| Lite | Delivery passed. Device acceptance pending. | The joining client received Lite v0.1.0 in the active resource stack. It downloaded 38,527 bytes and matched hashes for all 34 expected files, including the manifest, 22 particle definitions and 11 textures. The wire archive is repackaged by BDS. No timing arms were run. |
| 07 | Warm unload and collection passed. | The player moved away, and both the chunk and actor became unavailable. The in-game card message retained the direction while it was unloaded. Return restored the original actor and owner and yielded all 14 items. The stack count, name, lore, sword damage and dynamic property matched. A repeated stale collection was rejected. The second grave was left unloaded. |
| 08 | Cold grave and Land Claim checks passed. | The second grave remained unloaded on cold boot and the same client identity received its recorded direction. Return restored the original actor and owner, transferred all 20 items with exact metadata, and rejected a repeat. The position corrected in two ticks in both observations. The new player record and edited claim were read back before that player rejoined. Lookup chose the smallest nested claim and the first equal-area claim, resolved the Nether claim and returned no End claim. |

The early retries exposed probe setup problems. A closer site stayed loaded in the first run, initial offline clients got different player IDs, one seed ran before the chunk was ticking, and early claim assertions compared fields before normalization or assumed the generation number was stable on boot. The last pair used stable client identity fields, confirmed the grave's original owner without remapping, and checked persisted records independently of the alternating generation. The probes seeded records on the disposable world and exercised the production card formatter, native recovery and claim-save paths. Physical-device UI and normal menu interactions remain separate from these local checks. [Lite receipt](../../.central-town-private/performance-implementation/round3-followup/attempt-1/lite-receipt.json) · [Warm receipt](../../.central-town-private/performance-implementation/round3-followup/attempt-6/07-receipt.json) · [Cold receipt](../../.central-town-private/performance-implementation/round3-followup/attempt-6/08-receipt.json)

### Advancements decision

Reused the Round 3 script capture. Claude’s offline harness ran against the installed Advancements scripts from 56 and 57. It reproduced the same awards at the same ticks with zero errors in both, and measured **240 → 82 block-type reads, 106 → 12 biome reads, and 514 → 464 location reads** across its scripted sequence. Those counts verify the existing changes, without establishing more TPS upside. Keep build 57 for these checked paths. Defer a new scheduler change and a Grave Card load test pending a new measured hotspot. Lite stays off until device qualification. [Existing script diagnostic](../../.central-town-private/performance-implementation/round3-campaign/round3-07-script-profile/diagnostics.json) · [Offline build 56](../../.central-town-private/performance-implementation/round3-followup/adv-read-count-56.json) · [Offline build 57](../../.central-town-private/performance-implementation/round3-followup/adv-read-count-57.json)

## Patch 18 review · December 6, 2026

Independently checked Claude’s Patch 18 against the exact build 57 Advancements pack and the compatibility source overlay, using disposable copies. The six changed files agree byte for byte across the two patched copies, including the new `scripts/core/identity.js`. All eight Patch 18 tests passed against build 57. All four legacy scheduler tests passed against their original pre-Round-3 reference. In the six-player fixture, name reads fell **709 → 11**, ID reads **271 → 50** and position reads **464 → 120**. The 12 awards occurred at the same ticks. The targeted fixture preserved serialized progress byte for byte and covered reconnect under a changed gamertag, cold reload, and a mid-check teleport. [Claude’s report](../../.central-town-private/performance-implementation/claude-work/round4/REPORT.md) · [Independent receipts](../../.central-town-private/performance-implementation/round4-patch18-review/)

A private BDS 1.26.60.6 smoke boot of 57+18 confirmed that the joining player's `Player` reference compared equal across repeated queries on one tick, one tick later and another 20 ticks later. The patch returned the same cached identity, with the actual Bedrock ID and name. The server also reported no ticking areas in any dimension after boot. That corroborates Claude's saved-world inspection and removes the old grave ticking areas as a reason to change pack code. The 57 fixture sets `tick-distance=4`, the minimum stated in the pinned server properties. Read-count reductions and the smoke test establish candidate readiness. The proposed **1–1.5 ms/tick** saving and **+0.3–0.5 TPS** remain estimates. The largest unassigned share of the native profile limits absolute script-cost extrapolation. [Native identity and ticking-area receipt](../../.central-town-private/performance-implementation/round4-patch18-review/smoke/identity-receipt.json)

The proposed qualification is one freshly matched spread-50 pair with Lite off and one separate candidate script profile. The profile can establish attribution. A single timing pair should be read alongside the larger campaign-to-campaign variation.

## Patch 18 benchmark · December 6, 2026

The owner approved one fresh 50-bot spread pair with Lite off and one separate candidate script profile. The 4,931-file control and 4,932-file candidate differ only in the six verified Patch 18 paths. The unprofiled runs used the same saved world, BDS 1.26.60.6 executable, image, workload digest, eight Docker vCPUs, and 8 GiB container limit. Both completed terrain settling and all 50 clients occupied distinct cells. Each timing window lasted 75 seconds, with 2.5-second probes and a 90% required span. No script errors or watchdog warnings occurred in either timing arm. [Fixture and queue receipts](../../.central-town-private/performance-implementation/round4-patch18-campaign/) · [Matched timing data](../../.central-town-private/performance-implementation/round4-patch18-campaign/matched-timing.json)

| Metric | Build 57 control, run 150 | Build 57 + Patch 18, run 151 | Candidate change |
|---|---:|---:|---:|
| Steady TPS | 16.7689 | 15.5969 | −1.1720 (−7.0%) |
| Tick-thread CPU ms/tick | 59.5872 | 64.0753 | +4.4881 (+7.5%) |
| Private server memory | 839.89 MiB | 838.22 MiB | −1.67 MiB |
| Join-to-terrain p90 | 29.26 s | 32.41 s | +3.15 s |
| Lowest five-second loading TPS | 10.28 | 8.42 | −1.86 |
| TPS probe span | 96.69% | 96.60% | Both accepted |

The candidate was slower in all three 25-second subdivisions, with the largest gap in the last third (about 14.26 TPS against 16.79). The earlier unprofiled build 57 run reached 18.69 TPS. This campaign establishes one adverse matched observation with a 1.17 TPS gap, and leaves repeatability and the cause of the gap open.

### Candidate script profile and decision

Run 152 captured 2.14 million script samples with all 50 bots settled and 97.25% probe coverage. The earlier build 57 capture used the same workload digest. Both profilers logged one high-memory watchdog warning and both stopped cleanly. The candidate processed fewer game ticks during a similar capture span (about 1,579 versus 1,896 estimated from probes), so totals per capture can overstate the improvement per tick. The timing pair above is the server performance comparison. [Candidate diagnostic receipt](../../.central-town-private/performance-implementation/round4-patch18-campaign/round4-patch18-03-profile/diagnostics.json) · [Profile comparison](../../.central-town-private/performance-implementation/round4-patch18-campaign/profile-comparison.json)

The targeted Advancements name reads nearly disappeared, dropping from 1.71–2.57 capped seconds to 0.008–0.011 across the two attribution conventions. Location and dimension read stacks appeared much less often. Overall scheduler attribution, expressed as capped milliseconds per estimated game tick, was **4.93–5.78 on build 57 and 5.24–6.11 on 57+18**. Individual block and dimension timings varied with the attribution convention. The profile confirms fewer targeted reads and cannot explain the whole-server TPS drop on its own.

**Keep build 57 as the selected server build.** Patch 18 remains a verified experimental candidate. The one matched observation missed the expected gain and measured higher CPU per tick, with a worse loading trough and slower terrain delivery. More comparisons would be needed to attribute a repeatable regression to the patch. Docker returned to four vCPUs, and all three campaign containers stopped.

## Chunk residency diagnostics · December 6, 2026

The owner approved a local chunk diagnostic. BDS 1.26.60.6 profiled fresh instances of the same sealed build 57 world with Lite off, 50 walking bots, view distance 10, simulation distance 4, and 90 seconds of steady sampling. The wide grid used 224-block spacing and origin −784. The compact grid used 32-block spacing and origin −384. The changed coordinates also change which terrain and actors the bots encounter. Two test-only files added a census hook to a disposable fixture identical across workloads. The census ran afterward using `Dimension.isChunkLoaded` at each of 21,025 Overworld chunk centers over 54 ticks. Counts describe chunks observed loaded in that region and window. The API does not enumerate which chunks the engine actually ticked. [Fixture and workload receipt](../../.central-town-private/performance-implementation/chunk-residency-campaign/fixture-receipt-verified.json) · [Queue and raw receipts](../../.central-town-private/performance-implementation/chunk-residency-campaign/queue-verified.json)

| Metric | Wide · run 162 | Compact · run 163 | Compact repeat · run 173 |
|---|---:|---:|---:|
| Steady TPS, with native profiler | 17.75 | 19.86 | 19.90 |
| Measured tick-thread CPU ms/tick | 56.23 | 36.35 | 34.40 |
| Overworld chunks observed loaded | 2,854 | 519 | 492 |
| Loaded chunks farther than four chunks from the nearest bot at census start, square distance | 69 | 8 | 3 |
| Estimated CPU ms/tick in identified chunk/terrain stacks | 9.75 | 1.67 | 1.65 |
| Estimated CPU ms/tick in scripting and associated native calls | 10.15 | 9.71 | 9.62 |
| Estimated CPU ms/tick in unassigned stacks | 33.93 | 22.81 | 21.10 |
| Private server memory | 832.13 MiB | 644.50 MiB | 640.89 MiB |

The compact layout had about **82–83% fewer loaded chunks** and used **19.88–21.83 less CPU ms/tick**. Named chunk and terrain stacks explain about **8.1 ms/tick** of that difference, chiefly `LevelChunk::tickImpl`. Scripting moved by only **0.44–0.53 ms/tick**. Most of the remaining difference was in unassigned stacks. One anonymous callchain alone went from **20.48** to **9.57–10.40 ms/tick**. Its association with player placement is repeatable across the compact captures, and its function remains unnamed in this stripped BDS binary. At least **21 ms/tick** stayed unassigned even in the compact workload. Attribution estimates scale weighted native samples by the measured tick-thread CPU for each run. [Native analysis and branch offsets](../../.central-town-private/performance-implementation/chunk-residency-campaign/analysis.json)

All three diagnostic runs had 50 healthy joins, settled terrain, about 97.2% TPS probe coverage, zero lost sample markers, zero scripting errors or watchdog warnings, and clean shutdowns. The stock harness rejected both compact runs because walking bots sometimes shared planned placement cells. Both still had all 50 bots inside the compact Overworld region at both census snapshots. The comparison uses them as compact diagnostics and retains the raw rejected statuses. An earlier wide attempt was rejected because the diagnostic module lacked its Script API import. The corrected probe passed a separate disposable boot before the accepted run.

BDS listed zero ticking areas in all three diagnostic runs. The comparison points to player distribution and the associated simulation workload as the large observed factor. The small census count outside a four-chunk square is insufficient to assign a cost to permanent residency. There is no evidence here for removing a ticking area or changing a pack. Build 57 stays selected. Docker returned to four vCPUs, and all campaign containers stopped.

### Why Patch 18 missed its TPS estimate

Rechecking the saved build 57 and 57+18 script profiles on December 6 gives these costs in capped milliseconds per estimated game tick. Each range runs between the two existing sample-weight conventions. These inclusive stack measurements can overlap. [Profile data and capture paths](../../.central-town-private/performance-implementation/round4-patch18-campaign/profile-comparison.json)

| Sampled work | Build 57 | Build 57 + Patch 18 |
|---|---:|---:|
| Targeted name reads | 0.90–1.35 | 0.005–0.007 |
| Whole Advancements scheduler | 4.93–5.78 | 5.24–6.11 |
| All sampled script work | 11.19 | 12.32 |
| Grave key protection | 0.335–0.342 | 0.371–0.379 |

The cache worked. In the offline fixture both builds still made 432 validity, 82 block-type and 12 biome reads, with identical awards. The modeled 1–1.5 ms/tick saving assumed a reduction in total tick time from fewer individual reads. Other criteria and callbacks still ran. In the candidate profile, only 42 samples had any of the four named identity or checked-player helpers on their stack (0.028–0.029 capped ms/tick). This gives little direct evidence that executing those helpers consumed the expected saving. Sampling can miss allocations, garbage collection and unnamed work. [Offline counts](../../.central-town-private/performance-implementation/round4-patch18-review/) · [Patch source and tests](../../.central-town-private/performance-implementation/claude-work/round4/REPORT.md)

The two script profiles came from different sessions and processed about 1,896 and 1,579 ticks. The unprofiled comparison had one run per build in fixed order. The candidate's terrain time and loading trough also worsened. Those observations leave the source of the 4.49 extra tick-thread CPU ms/tick unresolved. No gameplay or cache defect was reproduced. The whole-server result remains inconclusive. [Matched timing](../../.central-town-private/performance-implementation/round4-patch18-campaign/matched-timing.json)

Neither archived script capture contained a sample with `graveCardMessage` on its stack. Key protection did appear in both. Build 57 calls navigation only with `effect99:key` in the selected slot. For each holder it queries three dimensions and examines the persistent grave directory every 20 game ticks. The archived captures cannot quantify that path under active use. [Build 57 grave script](../../.central-town-private/performance-implementation/arms/57-round3/behavior_packs/pack_0db99973-12b3-4c67-abbb-90e4726e73e1/scripts/grave.js)

## View distance, Patch 18 and Grave Card results · December 6, 2026

All 11 local runs passed on the first attempt and the queue finished at 5:04 AM Pacific. Every run joined and settled 50 bots, verified the expected client radius, and achieved 93.5–97.3% TPS probe coverage. The nine timing runs reported zero scripting errors and watchdog warnings. Both script profiling runs logged one high-memory watchdog warning and shut down cleanly. Docker returned to four vCPUs. [Queue and per-run diagnostics](../../.central-town-private/performance-implementation/followup-11/queue.json)

| Comparison | Runs, control → candidate | Steady TPS | Tick-thread CPU ms/tick | Terrain arrival p90 |
|---|---|---:|---:|---:|
| View 10 → 8, 10 ran first | 1 → 2 | 15.17 → 18.13 | 65.86 → 55.10 | 34.08 s → 26.99 s |
| View 10 → 8, 8 ran first | 4 → 3 | 17.29 → 17.89 | 57.79 → 55.86 | 30.10 s → 28.62 s |
| Build 57 → 57+18, view 10 | 4 → 5 | 17.29 → 17.99 | 57.79 → 55.54 | 30.10 s → 29.19 s |
| Build 57 → 57+18, view 10 | 6 → 7 | 17.89 → 18.52 | 55.85 → 53.89 | 29.79 s → 28.61 s |
| Build 57 → 57+18, view 10 | 8 → 9 | 17.88 → 18.03 | 55.89 → 55.42 | 29.75 s → 28.99 s |

**View distance 8** improved steady TPS by **0.60–2.96** and terrain arrival by **1.48–7.08 seconds** across the two orderings. The pair average was **+1.78 TPS**, **−6.34 CPU ms/tick** and **−14.85 MiB** of private memory. The two view-10 controls differed by 2.12 TPS. Treat the direction as replicated in this session and the size as variable. The setting trades two chunks of maximum visible radius for the measured improvement.

**Patch 18** improved every paired observation by **0.16–0.70 TPS** and **0.48–2.25 CPU ms/tick**. The paired average was **+0.50 TPS** and **−1.56 CPU ms/tick**. The three controls ranged from 17.29 to 17.89 TPS, so the mean gain was within the observed control spread. Candidate followed control within all three pairs. This supports qualifying 57+18 as the next candidate. The combined 57+18 at view 8 has no timing receipt, so the two gains should not be added. All eight Patch 18 and four legacy preflight checks passed.

**Grave Card navigation** had zero stack samples with zero holders. With 50 holders, the fixture logged **4,500 refreshes**, and the owner and no-grave messages both matched. The navigation function had **31,680 stack samples**, attributed to about **0.54 ms per game tick** by each capped sample-weight convention. The separate key-protection path measured about 0.33–0.34 ms/tick with zero holders and 0.42–0.45 with 50. The one profiled pair cost 3.33 more total tick-thread CPU ms/tick at 50 holders. The isolated navigation stack accounts for only part of that difference and the pair cannot identify the cause of the remainder. Defer a navigation change unless ordinary holder counts or much larger grave directories show material cost. [Grave attribution and counts](../../.central-town-private/performance-implementation/followup-11/grave-profile-attribution.json)

## Combined candidate at view distance 8 · December 6, 2026

Both local runs passed on the first attempt. Run 210 used the selected build 57. Run 211 used 57+18, with only the six reviewed Advancements files changed. Both started from the same saved world and used the same workload digest, pinned BDS binary, simulation distance 4, Lite off and 75-second steady window. All 50 bots settled into distinct cells and negotiated view radius 8 in both runs. Probe coverage was 96.67% and 96.74%. Both runs had zero scripting errors and watchdog warnings, and Docker returned to four vCPUs at 12:33 PM Pacific. [Queue, fixture check and diagnostics](../../.central-town-private/performance-implementation/combined-view8/queue.json)

| Metric | Build 57 | Build 57 + Patch 18 | Candidate change |
|---|---:|---:|---:|
| Steady TPS | 17.2950 | 18.1654 | +0.8704 |
| Tick-thread CPU ms/tick | 57.7667 | 55.0052 | −2.7615 |
| Terrain arrival p90 | 28.492 s | 26.422 s | −2.070 s |
| Lowest five-second loading TPS | 10.4187 | 10.6098 | +0.1911 |
| Private server memory | 819.26 MiB | 818.69 MiB | −0.57 MiB |

The combined build passed the local workload and the direction agrees with all three recent view-10 pairs. The new control came in below the earlier build-57 view-8 controls of 17.89 and 18.13 TPS. The combined candidate ran about 0.03 TPS above the faster of those two. Treat +0.87 TPS as this pair's observed difference. The fixed order and baseline movement limit how precisely it can estimate the gain at view distance 8. Recommend 57+18 at view 8 for the next candidate, with release selection separate. An in-game visibility check remains pending.

**Owner decision.** Build **57+18 at view distance 8** is the best current build and the baseline for the next integration. The device copy retains simulation distance 4, Lite off, signed-in accounts and the existing allowlist. It booted on private Tailscale at `endpoint-4.example.invalid:19145` with healthy Economy and zero coin discrepancy. NetherNet signaling returned HTTP 200 locally over the Tailscale address. The authenticated join and visibility check are pending. [Private launch receipt](../../.central-town-private/performance-implementation/best-build-device/fixture-receipt.json)

## Build 58 engine comparison follow-up

The updated Build 58 device bundle includes the Server Card color pass, the Start Here HUD settings note and automatic bounty tracking on acceptance. It passed 1,062 gameplay tests and the isolated Bedrock startup. The signed-in device copy runs on port 19148. [Build receipt](../../.central-town-private/performance-implementation/build58-bounty-autotrack/build-receipt.json)

The signed-in BDS copy averaged **20.01 TPS** over **30.04 seconds** with zero players at both ends of the sample. [Live idle sample](../../.central-town-private/performance-implementation/build58-bounty-autotrack/performance/live-idle.json)

The four-vCPU Docker screening attempts for both BDS and Endstone stopped at the existing idle preflight. Background load with the five private device servers online ranged from **0.34 to 0.45 CPU cores**, above the **0.25-core** limit. There is no accepted spread-50 TPS result for this build. The isolated queue is ready for a quiet eight-vCPU window after the owner approves temporarily pausing the device servers. [Screening queue](../../.central-town-private/performance-implementation/build58-bounty-autotrack/performance/queue.json)

Endstone 0.11.15 loaded the published Chunkize 1.1.0 wheel and processed **14,161 chunks** in about **2 minutes 11 seconds**. Chunkize released all temporary ticking areas before the clean stop. The stopped LevelDB contained **239** saved Overworld terrain chunks in the requested square. The starting save contained **237**. A fresh 25-chunk probe at X 704, Z 704 reported completion and saved **zero** terrain chunks there. This build and plugin combination failed the durable pregeneration check, so the Chunkize timing arm has no valid fixture. [Preparation receipt](../../.central-town-private/performance-implementation/build58-bounty-autotrack/performance/chunkize-prep.json) · [Full-region census](../../.central-town-private/performance-implementation/build58-bounty-autotrack/performance/chunkize-disk-census.json) · [Targeted census](../../.central-town-private/performance-implementation/build58-bounty-autotrack/performance/targeted-disk-probe/disk-census.json)

### Isolated 50-bot results · December 6

After owner approval, the five device servers stopped cleanly, and Docker ran with eight vCPUs. Both accepted arms used the same Build 58 fixture, underlying BDS 1.26.60.6 binary, 50-cell spread, view distance 8 and simulation distance 4. Each reached steady play with all 50 bots, zero script errors, clean shutdown and **96.7%** TPS probe coverage. The first BDS attempt was rejected at preflight when foreign load reached 0.27 cores. Chunkize was rejected for the invalid saved fixture described above. [Isolated queue](../../.central-town-private/performance-implementation/build58-bounty-autotrack/performance/queue-isolated.json)

| Metric | Stock BDS | Endstone 0.11.15 |
|---|---:|---:|
| Steady TPS | 18.51 | 19.19 |
| Tick-thread CPU time | 53.80 ms/tick | 45.77 ms/tick |
| Lowest five-second loading TPS | 10.30 | 11.35 |
| Terrain arrival p90 | 28.24 s | 26.79 s |
| Private server memory | 808.74 MiB | 1,047.37 MiB |

Endstone gained **0.68 TPS** and used **238.64 MiB** more memory in this one fixed-order pair. The runs establish the difference observed in this session. Longer-term variation remains unmeasured. Docker returned to four vCPUs and all five device test servers restarted. [BDS diagnostics](../../.central-town-private/performance-implementation/build58-bounty-autotrack/performance/ct-build58-perf-isolated-01-bds-a2/diagnostics.json) · [Endstone diagnostics](../../.central-town-private/performance-implementation/build58-bounty-autotrack/performance/ct-build58-perf-isolated-02-endstone-a1/diagnostics.json)
