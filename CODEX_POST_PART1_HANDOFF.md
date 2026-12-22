# Handoff to Codex: Part 1 done; prepare and run the device session

Written by Claude Code on December 2, after requalification run 194. Target: Bedrock Dedicated Server **1.26.60.6**. Nothing is running: Docker has no containers and no drivers are active. Nothing has been deployed, committed or pushed. The public town is still offline. Read `CODEX_HANDOFF.md` (the December 2 Claude Code entries at the end) and reconcile it with the actual ledger before spending any run.

## Where things are

- **Candidate (authoritative):** `${HOME}/minecraft-native/1.26.60.6/claude-post-device-149/server-framework/1.26.60.6`. Its release review directory is `source/reviews/competitive-survival-2026-10-28`. Its `NATIVE_APPROVAL.operator-local.json` is a symlink to the single shared ledger in the repository at `server-framework/1.26.60.6/source/reviews/client-polish-2026-11-30/native/NATIVE_APPROVAL.operator-local.json`. Keep that one ledger.
- **Snapshots (do not modify):**
  - `claude-post-device-149/qualified-161-snapshot`: the tree as qualified through run 161, before the Part 1 changes.
  - `claude-post-device-149/frozen-requal-170`: the frozen Part 1 source used for requalification.
  - `claude-post-device-149/compat-dists-before-170`: the previous compatibility archives.
- **Integrated patches:** `claude-post-device-149/integrated-agent-{A,C,D}.patch`. Agent B's report is `${HOME}/minecraft-native/1.26.60.6/claude-agent-B/out/RECONCILIATION.md`.
- **The user's repository working tree** is still the frozen pre-device release plus their dirty edits. The candidate has not been reconciled into it yet; that happens after device acceptance.

## What Part 1 changed (owner-approved)

- **Map wall refresh.**
  - Changed tiles are tracked from player break and place and from explosions, Overworld only and surface changes only, and saved in `economy:town_map_dirty_v1`.
  - Changed tiles redraw every :00 and :30. The 05:00 daily full refresh is removed.
  - A run starts at ≥18 TPS averaged over 10 seconds and aborts below 15. Both thresholds are operator-tunable in Map Refresh Status → Change TPS limits (`economy:town_map_tps_v1`).
  - The only pause is the explicit operator switch `bedrock_econ:maintenance_mode`. An uncommissioned bank no longer pauses the map. There are no player-count or evening limits.
  - The surveyor stands at max(300, top block + 3), capped at 319. Operators also get "Redraw changed tiles now".
- **Spawn robustness.** Every `playerSpawn` handler in Economy, Stalkers, Advancements, Grave and the VCMC copies returns quietly when the player has already left.
- **Land Claim.**
  - Any horizontal overlap is refused at both the pre-check and the confirm step. Claims stay full columns.
  - Leaving below the protected depth shows "Leaving 'X' (below protected depth)".
  - A solo owner's label updates after a gamertag rename.
  - The legacy name-only house rule is unchanged (owner decision G1).
- **Weekly fee share** excludes lottery tickets, template purchases and the Crown Auction peek.
- **Part B custom UI.**
  - Built behind the existing operator switch (`economy:shop_grid_v1`, now "Enable custom menus"): general template, confirm, grid and modal frames, plus teller, transfer, stall grid and seller view, request board, bounties and team management.
  - Not built: grave and claim screens (vendor packs need a cross-pack switch design) and profile tiles.
  - The new RP routing (`economy_rp/ui/server_form.json` → `town_ui.json`) is always loaded, even with the switch off.
- **New tests:** four that the reconciliation found missing.

## Verified at handoff

| Area | Evidence |
|---|---|
| Offline (frozen source) | typecheck, validate:pack, core, runtime 31 suites, bank 8/8, gameplay 740, packaging 21/21, compatibility 335. `check.mjs test` stops at `qualification_test.py` until the Economy bundle is rebuilt (stale generated gates). |
| Arena (pre-change) | Runs 150–153 PASS. Superseded by requalification. |
| Mounted wall persistence | 156 PASS. `FULL_WALL_PAIR.operator-local.json`: 64 IDs, pixel hashes and archive identical to 135. 154–155 failed on a restore-fixture artifact; `run.py` now inserts a 200-tick operator settle into the restored bundle (`WALL_RESTORE_FIXTURE_PATCH.operator-local.json`). |
| Changed-tile refresh (flat world) | 165 PASS. `CHANGED_TILES_165.operator-local.json`: a real placement marked tile 14, TNT marked 49, a covered break did not mark 9. Two tiles redrawn in 60 s at y 292–300. Only those two tiles changed pixels; the other 62 are byte-identical and all pixels are opaque. 162–163 were fixture failures. **164 exposed a production defect:** an uncommissioned bank counted as maintenance and blocked the refresh. The controller now uses only the explicit operator switch, fixed before 165. |
| Real terrain | 169 PASS. `TERRAIN_TILE_169.operator-local.json`: fresh default world from seed −9103892851552028103. One level-one tile, 16,384/16,384 pixels, 41.4 s for the `surveyMapTerrain` call only (fixture-area loading and map crafting happened before the timer), including first-time chunk generation. Hostiles within 160 blocks, sampled every 20 ticks: 5 before, peak 5, 0 after. 166–168 were fixture or world-setup failures. |
| Requalification on frozen source | 170–171 auction, 175 bank, 176–177 shelf, 178–179 stall, 180–181 policy, 182–183 counter-logout, 184–189 all five arena formats and restore, 190–194 height (prepare, fault capture/restore, capture, restore): all PASS. 172–174 PASS but superseded (they bound the old compatibility archives). |
| Gates | `generate_competitive_qualification.py --check` passes. Qualified: teamLand, selfServe, arenaHeight, shelf, practice, policy. Closed until the market pair: catalog, cache, staffReserve. Bank gate qualified; the auction gate passed in the driver. |

**Ledger after 194:** 194 attempts, 13,335.66 lifetime charged seconds, `maximumRuns` 202 (cap 199). The release campaign covers slots through attempt 199 and has used 3,148.30 of 6,750 seconds. Recorded allocations: `releaseVerificationCampaign.extensions`, `requalification`, `mountedWallRestart(+History)`, `mapChangedTilesTest(+History)`, `mapTerrainTileTest(+History)`. Owner authorization: "I approve as many release slots and compute u need". Record any new allocation explicitly, with its reason, under the harness lock.

## Pre-device preparation (done December 2, after 194)

- **Economy rebuilt from the frozen source.** `check.mjs build` passed. `check.mjs package` rebuilt `economy/dist` (the November 30 archives were stale) and `verify:dist` passed. `generate_competitive_qualification.py --check` passes. `qualification_test.py` passes when run directly (33 tests OK in 324 s); `check.mjs test`'s fixed 240-second limit for it is too short, and every other suite there passed.
- **18-pack stack prepared fresh.** `prepare_release_stack.py` → `RELEASE_STACK.json` sha256 `569ff770…`. The previous stack was moved to `claude-post-device-149/release-stack-before-170`. Spot checks: the Economy RP includes `ui/town_ui.json`, Economy has "Redraw changed tiles now", Land Claim has the depth notice, and Grave has the spawn guards.
- **Release preflight** (`release_native.py capture`, no `--execute`) stops only on `Missing current native proof for catalog, cache, staffReserve`. That is expected until the market pair.
- **Market bundles** rebuilt (`build_integrated.mjs competitive_market_capture|restore`). **Phone harness dry run passes** with bank backup 175 (`native-paired-backup-competitive-3bfbe12448`), LAN `192.0.2.8` (re-check on the day), `--tester ExultantSiren92` and the device-town allowlist.
- **Docs.** `CLIENT_CHECKLIST.md` gained a dated "Post-Part-1 build" section (switch-off menus first) and agent C's Part B rows. `RECONCILIATION_2026-12-02.md` was added. `AFTER_DEVICE_TESTING_TODO.md` has a status pointer. Existing text is unchanged.

## Next executable steps (phone session)

1. **Owner plus two testers** (one an ordinary non-operator). Start the timed cache capture only when the player is ready:
   `run.py capture --execute --seed-bank-backup <175 backup> --phone-lan <IP> --tester ExultantSiren92 --tester-allowlist <allowlist>`
   Then the three prompted top-face taps after `!cachecheck`, and the matching restore with the capture result.
2. **Regenerate all nine gates** and confirm they qualify. Rebuild (`check.mjs build`, `check.mjs package`), run the packaging suite, and re-run `prepare_release_stack.py` (move the old `release-stack/` aside first).
3. **Final 18-pack** `release_native.py capture --execute`, then the restore with its capture result and paired backup. Inspect startup, content errors, watchdog, finance, UI and pack order on both boots.
4. **Two-player `CLIENT_CHECKLIST.md`** on that build, starting with the Post-Part-1 section.
5. **After acceptance.** Reconcile the candidate sources, evidence, certificates and artifacts into the user's working tree, preserving their edits. Then ask the owner for a deployment decision.

## Gotchas learned this session

- **Every Economy source change re-stales all native evidence.** Results bind roughly 400 input files.
- **The bank bundle embeds the generated gate files**, which are excluded from evidence. Rebuilding it while those gates differ (for example while the bank gate is closed) changes its bytes even with identical inputs and invalidates a passed bank capture. Codex reproduced identical auction-generator output, so the generator is not the cause. `town-requalify-170.py` guards every rebuild once its phase has passed. If a bundle is overwritten, restore it from the run's staging folder (`competitive-2660-*/behavior_packs/economy_probe/scripts/probe.js`), matching the recorded hash, **and** re-pair `SOURCE_<phase>.json` `bundleSha256` with it.
- **Rebuild the compatibility archives** whenever vendor scripts change. The integrated runner refuses stale archives, and results bind them.
- **The run-once rule** in the candidate's `map-surveyor/run.py` now counts from `requalification.afterAttempt`.
- **The test worlds are superflat** (surface around y −60). A fresh seeded world needs the fixture `level.dat` converted (Generator 1, RandomSeed, SpawnY 32767), because experiments (Beta APIs = `gametest`) live in `level.dat`. The `run.py` `--terrain-seed` mode does this.
- **Simulated players spawned and disconnected in one tick** trip other packs' handlers. Fixtures wait 200 ticks.
- **Load chunks before reading the surface** (ticking area). `getTopmostBlock` skips water.
- **Map audits need the amulet environment** at `/private/tmp/town-map-reader`, which is volatile across reboots.

## Open risks and decisions

- **The Part B RP router is always active.** A client JSON-UI failure could affect every form even with the switch off. The fallback is to restore `server_form.json` and `_ui_defs.json` from `qualified-161-snapshot`. The old `ui-spike/prepare.py stage` overlay is stale against `town_ui`.
- **TPS defaults (18/15)** were chosen without data from the final host. The owner said the final host has more memory but no extra vCPUs or headless VM; ask for its OS and CPU. The status screen shows lag-skipped slots.
- **Unverified on a device:** surveyor visibility, night-skip, Spectator mode as an alternative, every custom layout, claim notices on the HUD, and non-operator `scriptevent` from the card button.
- **Repository files changed by Claude Code** (unrelated user edits preserved):
  - `CODEX_HANDOFF.md`, the shared ledger, and the map and mounted-wall `RESULT_*` files 154–169 in the repository review directory.
  - Under `.../native/map-surveyor/`: `run.py`, `full_wall_fixture.js`, `changed_tiles_fixture.js`, `changed_tiles_audit.py`, `terrain_tile.js`, `zoom_audit.py`, `FULL_WALL_PAIR.operator-local.json`, `CHANGED_TILES_165.operator-local.json`, `TERRAIN_TILE_169.operator-local.json`, `WALL_RESTORE_FIXTURE_PATCH.operator-local.json`.
  - Drivers in `claude-post-device-149/`: `town-release-resume-150.py`, `town-exact-mounted-restart-retry.py`, `town-changed-tiles-test.py`, `town-terrain-tile-test.py`, `town-requalify-170.py`.

## Custom-menu off switch (owner decision, December 2)

- **Normal use:** `/economy:admin` → **Use stock menus** (off is the default).
- **Emergency** (menus broken on devices even with the switch off): swap in the stock-UI fallback Economy RP, `~/minecraft-native/1.26.60.6/claude-post-device-149/fallback-stock-ui/` (README there). It is version 1.3.3 with no `ui/` folder.
- **No separate custom-UI pack.** Release step: rebuild the fallback from each release's Economy RP whenever that pack changes (strip `ui/`, bump the version).
- **Follow-up build** (grave recovery grid, claim management, profiles, scoreboard cross-pack switch) is building in `~/minecraft-native/1.26.60.6/claude-agent-E`. Merge it only after the current build is accepted, then requalify and run a short device pass.

## Codex review follow-ups (December 2)

- **Fixed:** `SOURCE_bank_setup_capture.json` now pairs with run 175's executed bundle (`07be258c…`). All 141 manifest inputs were already identical to 175's recorded inputs; only `bundleSha256` was stale. The previous version is in `claude-post-device-149/SOURCE_bank_setup_capture.before-repair.json`. `native_check.py bank_setup_capture` preflight passes; bank and competitive gates are unchanged. No result binds this manifest.
- **Fixed in the repository runner only** (`.../native/map-surveyor/run.py`):
  - `--changed` requires the seed's pinned image to equal the current image and requires a bound wall restore.
  - The terrain allocation requires `--terrain-seed` equal to the allocated seed.
  - The run-once rule counts from `requalification.afterAttempt`.

  The candidate's copy of the runner still has only the run-once change, and the current build is untouched. Use the repository runner for any future map runs.
- **Deferred to the follow-up build** (map source; fixing now would re-stale the evidence): the status screen says "10 s average" although the window is 10 samples of 20 ticks (about 13 s at 15 TPS); the refusal message hard-codes "18+ TPS" instead of the operator's limit.

## Codex build audit (December 2): dispositions

- **Bank manifest:** already repaired; `native_check.py bank_setup_capture` preflight passes.
- **Release runner:** `release_native.py` now also enforces the release campaign's slots (through 199, three reserves kept) and seconds. The file is not a stack input; the preflight is unchanged apart from that and still stops only on the market gates. The previous version is in `claude-post-device-149/release_native.before-budget.py`.
- **Stale certificates:** `RELEASE_STATUS_README.md` next to them states that `RELEASE_VERIFICATION.json` and `CLIENT_ACCEPTANCE_RESULTS.json` describe runs 82–83, not stack `569ff770…`. The files are left in place for the installation tooling, which checks the stack hash.
- **Checklist:** one authoritative copy, identical in the repository and the candidate (no result binds it). Changes:
  - The Advancements switch-off row is corrected.
  - Added: verifying the loaded resource pack (clear cached packs, confirm a custom screen, switch back off), Refresh status opening after both release boots, and the three JPEG-in-PNG textures.
  - The two custom-only display issues are listed as known for this build.
- **Product fixes, all in the follow-up build (agent E, unmerged):** custom request confirm shows the damage and enchantment conditions; archived maps are validated before a tile counts as redrawn; "Customer preview" label in custom mode; accurate map observation prompt; Economy RP version bump to 1.3.3; TPS wording.
- **Follow-up build E** was verified independently before these additions (gameplay 744, compatibility 355, all other suites passing). It is being extended with the fixes above and will be re-verified.

## Follow-up build E (verified December 2; not merged)

- **Patch:** `claude-post-device-149/followup-agent-E.patch` (also at `claude-agent-E/out/agent-E.patch`). It applies cleanly to the current candidate. Independently re-run on a fresh copy: typecheck, validate:pack, core, runtime 31 suites, bank 8/8, gameplay 748, packaging 22/22, compatibility 355.
- **Contents:**
  - Scoreboard cross-pack switch (`economy_ui`/`custom_menus`).
  - Grave recovery grid, Land Claim player screens and profile layout.
  - Fixes from the Codex audit: request confirm conditions, archived-map identity checks, the customer preview mark and the map observation prompt.
  - TPS wording.
  - Economy RP 1.3.3, with the BP dependency updated.
- **At merge:**
  - Set the RP version to [1,3,3] in `world_resource_packs.json` and the release stack.
  - Rebuild the compatibility archives (grave and landclaim changed).
  - Requalify everything (all evidence binds source).
  - Re-check `SELECTED_PACKS.json`'s stale [1,1,0] for the RP.
- **Native-verify at merge:** archive identity uses `ItemStack.isStackableWith`. If BDS reports a held, updated copy as not stackable with its archived original, every refresh fails safe: tiles stay dirty and the operator sees a message. The changed-tile map test must pass before release.
- **Pending owner choice:** Lottery and Crown Auction design (options A/B/C each) and the Colosseum proposal. Mockups: `claude-agent-F/.../mockups` and the comparison page https://claude.ai/artifact/9UwcaE3vcwgFY9LbqGtDNa. Approved designs get built into this follow-up.

## Owner design decisions (December 2)

- **Bank:** the approved teller and transfer design, as built.
- **Lottery:** option B (cards). Its confirm uses option C's left side (ticket card with draw time); the right side shows only "Balance after purchase".
- **Crown Auction:** option C (hero), with option B's peek (three lot cards).
- **Colosseum:** the attendant proposal as drawn.
- **Colosseum hosted lobby:**
  - One lobby at a time, with a 60-second timer. While it is open, the attendant offers only "Join current match".
  - A full lobby starts immediately. FFA starts at the timer if at least 2 have joined.
  - An unfilled lobby is fully refunded and anyone can host again.
  - While a match is being fought, the attendant shows "Match in progress".
  - This changes core arena logic; the follow-up build needs arena requalification.

Being built into follow-up build E (unmerged until the current build is accepted).

## Follow-up build status (December 2, late)

- **Patch v3:** `claude-post-device-149/followup-agent-E.patch`. Verified on a fresh copy: typecheck, validate:pack, core, runtime 31, bank 8/8, gameplay 758, packaging 22/22, compatibility 355.
- **Contents:** the earlier work plus the approved lottery confirm, Crown Auction hero, Colosseum screens, hosted 60-second lobby (core arena change), 5-minute match clock display (draw rule unchanged), and the `hero` layout.
- **Not yet active:** the lottery cards main screen is behind `LOTTERY_GRID_APPROVED=false`.
- **Not built:** the Crown & Lottery chooser.
- **Owner hold:** no further custom-UI building until the owner reviews all screens on https://claude.ai/artifact/9UwcaE3vcwgFY9LbqGtDNa ("Every screen"; 44 screens, all mocked up).

## Collecting winnings (owner decision, December 2)

Players can collect at **both** the teller and each feature's own spot:
- The teller's Ready to collect gains "Collect all" plus a per-row collect, covering sale earnings, recoveries, fulfilled requests, auction winnings, hunting caches and bounty trophies.
- Each spot (auction My winnings, bounty trophies) still collects its own.
- Lottery and Colosseum coins stay automatic (paid to the balance).
- "Collect all" must respect inventory space and leave anything that doesn't fit waiting.

Mockups requested; build on hold until owner review.
- **Colosseum fee display (owner, December 2):** show the fee per player (10% of the pot split per player: 0.5 / 1 / 2.5 coins at 5 / 10 / 25 stakes). Display only; settlement math unchanged (the fee is taken from the pot).

## Transfer to a new Claude chat (December 2)

All 61 mockups are approved by the owner, including the Glory leaderboard and Glory card. The staged follow-up build plan and working rules are in `CLAUDE_FOLLOWUP_HANDOFF.md`.

## OWNER DECISION (December 3): basic Bedrock screens

Every follow-up screen is built with stock Bedrock forms: limited but sufficient text, clear buttons, consistent structure. Custom JSON UI is dropped from this release (it rendered broken on device, and the transfer confirm showed "Cancel" on the confirming button). Details and the new Stage 0 are in `CLAUDE_FOLLOWUP_HANDOFF.md`, "OWNER DECISION (December 3)".
